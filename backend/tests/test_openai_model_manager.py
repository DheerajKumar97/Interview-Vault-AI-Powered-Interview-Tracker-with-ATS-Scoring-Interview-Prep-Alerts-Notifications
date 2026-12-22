"""
Unit and integration tests for dynamic OpenAI model configuration and automatic fallback.
Covers all scenarios specified in Section 10 of the requirements.
"""
import json
import os
import sys
import unittest
from pathlib import Path
from unittest.mock import AsyncMock, MagicMock, patch

import httpx
import openai

# Ensure backend directory is on sys.path
BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from config import ConfigurationError, parse_embedding_model, parse_openai_models, settings
from main import app
from services.openai_model_manager import (
    USER_FRIENDLY_ALL_MODELS_FAILED,
    AllModelsFailedError,
    ErrorCategory,
    NonRetryableAIError,
    StreamInterruptedError,
    classify_openai_error,
    execute_embedding,
    execute_stream_with_model_fallback,
    execute_with_model_fallback,
    reset_active_model,
    reset_openai_client,
    sanitize_error_text,
)

TEST_MODELS = [
    "gpt-4o-mini",
    "gpt-6-luna",
    "gpt-5.6-luna",
    "gpt-5.4-mini",
    "gpt-5.6-sol",
    "gpt-6.2-sol",
]


def _make_response(status_code: int) -> httpx.Response:
    request = httpx.Request("POST", "https://api.openai.com/v1/chat/completions")
    return httpx.Response(status_code=status_code, request=request)


def _make_status_error(cls, message: str, status_code: int, code: str | None = None):
    body = {"error": {"message": message, "code": code}}
    return cls(message=message, response=_make_response(status_code), body=body)


def _make_chat_completion(content: str):
    msg = MagicMock()
    msg.content = content
    msg.tool_calls = None
    choice = MagicMock()
    choice.message = msg
    resp = MagicMock()
    resp.choices = [choice]
    return resp


class TestOpenAIModelConfiguration(unittest.TestCase):
    """Tests for OPEN_AI_MODEL and OPEN_AI_EMBEDDING_MODEL parsing & validation."""

    def test_valid_ordered_model_list(self):
        raw = json.dumps(TEST_MODELS)
        parsed = parse_openai_models(raw)
        self.assertEqual(parsed, TEST_MODELS)
        self.assertEqual(parsed[0], "gpt-4o-mini")

    def test_trims_whitespace_and_preserves_order(self):
        raw = '["  model-a  ", "model-b", " model-c"]'
        self.assertEqual(parse_openai_models(raw), ["model-a", "model-b", "model-c"])

    def test_empty_model_configuration_fails(self):
        for bad in (None, "", "   ", "[]"):
            with self.subTest(raw=bad):
                with self.assertRaises(ConfigurationError):
                    parse_openai_models(bad)

    def test_malformed_json_configuration_fails(self):
        for bad in ("[bad-json", '{"model": "gpt-4o-mini"}', '[""]', '["ok", 123]', "not-json"):
            with self.subTest(raw=bad):
                with self.assertRaises(ConfigurationError):
                    parse_openai_models(bad)

    def test_embedding_model_validation(self):
        self.assertEqual(parse_embedding_model(None), "text-embedding-3-small")
        self.assertEqual(parse_embedding_model("text-embedding-3-large"), "text-embedding-3-large")
        with self.assertRaises(ConfigurationError):
            parse_embedding_model("   ")

    def test_settings_reads_env_and_rejects_invalid(self):
        with patch.dict(os.environ, {"OPEN_AI_MODEL": json.dumps(TEST_MODELS)}):
            self.assertEqual(settings.get_primary_openai_model(), TEST_MODELS[0])
            self.assertEqual(settings.get_openai_models(), TEST_MODELS)
        with patch.dict(os.environ, {"OPEN_AI_MODEL": ""}):
            with self.assertRaises(ConfigurationError):
                settings.validate_openai_models()

    def test_error_text_sanitization_redacts_keys(self):
        raw = "Authorization Bearer sk-abc123SECRETKEY_999 failed with token sk-proj-XYZ123"
        cleaned = sanitize_error_text(raw)
        self.assertNotIn("sk-abc123SECRETKEY_999", cleaned)
        self.assertNotIn("sk-proj-XYZ123", cleaned)
        self.assertIn("[REDACTED", cleaned)


class TestErrorClassification(unittest.TestCase):
    """Tests for Rule B/C/D/E error classification."""

    def test_deprecated_model_classified_for_fallback(self):
        err = _make_status_error(
            openai.BadRequestError,
            "The model `gpt-4o-mini` has been deprecated and is no longer supported.",
            400,
            code="model_deprecated",
        )
        cls = classify_openai_error(err)
        self.assertEqual(cls.category, ErrorCategory.MODEL_DEPRECATED)
        self.assertTrue(cls.should_fallback)
        self.assertFalse(cls.should_retry)

    def test_model_not_found_classified_for_fallback(self):
        err = _make_status_error(
            openai.NotFoundError,
            "The model does not exist or you do not have access to it.",
            404,
            code="model_not_found",
        )
        cls = classify_openai_error(err)
        self.assertEqual(cls.category, ErrorCategory.MODEL_ERROR)
        self.assertTrue(cls.should_fallback)

    def test_model_endpoint_incompatibility_triggers_fallback(self):
        err = _make_status_error(
            openai.BadRequestError,
            "This model is not supported in the v1/chat/completions endpoint.",
            400,
            code="unsupported_model",
        )
        cls = classify_openai_error(err)
        self.assertEqual(cls.category, ErrorCategory.MODEL_ERROR)
        self.assertTrue(cls.should_fallback)

    def test_invalid_payload_does_not_fallback(self):
        err = _make_status_error(
            openai.BadRequestError,
            "Invalid value for 'temperature': expected number between 0 and 2.",
            400,
            code="invalid_value",
        )
        cls = classify_openai_error(err)
        self.assertEqual(cls.category, ErrorCategory.INVALID_REQUEST)
        self.assertFalse(cls.should_fallback)
        self.assertFalse(cls.should_retry)

    def test_authentication_error_does_not_fallback(self):
        err = _make_status_error(
            openai.AuthenticationError,
            "Incorrect API key provided: sk-secret123.",
            401,
            code="invalid_api_key",
        )
        cls = classify_openai_error(err)
        self.assertEqual(cls.category, ErrorCategory.AUTHENTICATION)
        self.assertFalse(cls.should_fallback)
        self.assertFalse(cls.should_retry)

    def test_rate_limit_retries_and_falls_back(self):
        err = _make_status_error(openai.RateLimitError, "Rate limit exceeded", 429)
        cls = classify_openai_error(err)
        self.assertEqual(cls.category, ErrorCategory.RATE_LIMIT)
        self.assertTrue(cls.should_retry)
        self.assertTrue(cls.should_fallback)

    def test_transient_server_error_retries_and_falls_back(self):
        err = _make_status_error(openai.InternalServerError, "Service unavailable", 503)
        cls = classify_openai_error(err)
        self.assertEqual(cls.category, ErrorCategory.TRANSIENT)
        self.assertTrue(cls.should_retry)
        self.assertTrue(cls.should_fallback)


class TestFallbackManagerExecution(unittest.IsolatedAsyncioTestCase):
    """Tests for sequential fallback, exponential backoff, and streaming protection."""

    async def test_primary_model_succeeds(self):
        called_models: list[str] = []

        async def fn(model: str):
            called_models.append(model)
            return f"ok:{model}"

        result = await execute_with_model_fallback(fn, operation="test_primary", models=TEST_MODELS)
        self.assertEqual(result.value, "ok:gpt-4o-mini")
        self.assertEqual(result.model, "gpt-4o-mini")
        self.assertEqual(result.attempt_number, 1)
        self.assertFalse(result.fallback_triggered)
        self.assertEqual(called_models, ["gpt-4o-mini"])

    async def test_primary_deprecated_second_succeeds(self):
        called_models: list[str] = []

        async def fn(model: str):
            called_models.append(model)
            if model == "gpt-4o-mini":
                raise _make_status_error(
                    openai.BadRequestError,
                    "Model deprecated",
                    400,
                    code="model_deprecated",
                )
            return f"ok:{model}"

        result = await execute_with_model_fallback(fn, operation="test_second", models=TEST_MODELS)
        self.assertEqual(result.value, "ok:gpt-6-luna")
        self.assertEqual(result.model, "gpt-6-luna")
        self.assertEqual(result.attempt_number, 2)
        self.assertTrue(result.fallback_triggered)
        self.assertEqual(called_models, ["gpt-4o-mini", "gpt-6-luna"])

    async def test_first_three_fail_fourth_succeeds(self):
        called_models: list[str] = []
        fail_set = {"gpt-4o-mini", "gpt-6-luna", "gpt-5.6-luna"}

        async def fn(model: str):
            called_models.append(model)
            if model in fail_set:
                raise _make_status_error(
                    openai.NotFoundError,
                    f"Model {model} not available",
                    404,
                    code="model_not_found",
                )
            return f"ok:{model}"

        result = await execute_with_model_fallback(fn, operation="test_fourth", models=TEST_MODELS)
        self.assertEqual(result.value, "ok:gpt-5.4-mini")
        self.assertEqual(result.model, "gpt-5.4-mini")
        self.assertEqual(result.attempt_number, 4)
        self.assertEqual(called_models, TEST_MODELS[:4])

    async def test_all_models_fail_returns_clean_error(self):
        called_models: list[str] = []

        async def fn(model: str):
            called_models.append(model)
            raise _make_status_error(
                openai.NotFoundError,
                f"Model {model} deprecated",
                404,
                code="model_deprecated",
            )

        with self.assertRaises(AllModelsFailedError) as ctx:
            await execute_with_model_fallback(fn, operation="test_exhausted", models=TEST_MODELS)

        self.assertEqual(called_models, TEST_MODELS)
        self.assertEqual(len(ctx.exception.attempts), len(TEST_MODELS))
        payload = ctx.exception.to_api_response()
        self.assertEqual(
            payload,
            {
                "success": False,
                "message": USER_FRIENDLY_ALL_MODELS_FAILED,
                "error": USER_FRIENDLY_ALL_MODELS_FAILED,
                "code": "ALL_MODELS_FAILED",
            },
        )

    async def test_invalid_api_key_does_not_fallback(self):
        called_models: list[str] = []

        async def fn(model: str):
            called_models.append(model)
            raise _make_status_error(
                openai.AuthenticationError,
                "Incorrect API key sk-should-not-leak",
                401,
                code="invalid_api_key",
            )

        with self.assertRaises(NonRetryableAIError) as ctx:
            await execute_with_model_fallback(fn, operation="test_auth", models=TEST_MODELS)

        self.assertEqual(called_models, ["gpt-4o-mini"])
        self.assertEqual(ctx.exception.category, ErrorCategory.AUTHENTICATION)
        self.assertTrue(ctx.exception.requires_key)
        self.assertNotIn("sk-should-not-leak", ctx.exception.user_message)

    async def test_invalid_payload_does_not_fallback(self):
        called_models: list[str] = []

        async def fn(model: str):
            called_models.append(model)
            raise _make_status_error(
                openai.BadRequestError,
                "messages is required",
                400,
                code="invalid_request_error",
            )

        with self.assertRaises(NonRetryableAIError) as ctx:
            await execute_with_model_fallback(fn, operation="test_invalid_payload", models=TEST_MODELS)

        self.assertEqual(called_models, ["gpt-4o-mini"])
        self.assertEqual(ctx.exception.category, ErrorCategory.INVALID_REQUEST)

    async def test_rate_limit_applies_exponential_backoff_then_succeeds(self):
        delays: list[float] = []
        calls = 0

        async def fake_sleep(delay: float):
            delays.append(delay)

        async def fn(model: str):
            nonlocal calls
            calls += 1
            if calls <= 2:
                raise _make_status_error(openai.RateLimitError, "Too many requests", 429)
            return f"ok:{model}"

        result = await execute_with_model_fallback(
            fn,
            operation="test_rate_limit",
            models=TEST_MODELS,
            max_transient_retries=2,
            base_backoff_seconds=0.5,
            backoff_multiplier=2.0,
            sleep_fn=fake_sleep,
        )
        self.assertEqual(result.model, "gpt-4o-mini")
        self.assertEqual(calls, 3)
        self.assertEqual(delays, [0.5, 1.0])

    async def test_temporary_server_error_retries_then_falls_back(self):
        delays: list[float] = []
        called_models: list[str] = []

        async def fake_sleep(delay: float):
            delays.append(delay)

        async def fn(model: str):
            called_models.append(model)
            if model == "gpt-4o-mini":
                raise _make_status_error(openai.InternalServerError, "Server overloaded", 503)
            return f"ok:{model}"

        result = await execute_with_model_fallback(
            fn,
            operation="test_server_error",
            models=TEST_MODELS,
            max_transient_retries=2,
            base_backoff_seconds=0.25,
            backoff_multiplier=2.0,
            sleep_fn=fake_sleep,
        )
        self.assertEqual(result.model, "gpt-6-luna")
        self.assertTrue(result.fallback_triggered)
        self.assertEqual(delays, [0.25, 0.5])
        self.assertEqual(called_models, ["gpt-4o-mini", "gpt-4o-mini", "gpt-4o-mini", "gpt-6-luna"])

    async def test_stream_failure_before_output_allows_fallback(self):
        called_models: list[str] = []

        async def stream_factory(model: str):
            called_models.append(model)
            if model == "gpt-4o-mini":
                raise _make_status_error(
                    openai.NotFoundError,
                    "Model deprecated before stream",
                    404,
                    code="model_deprecated",
                )

            async def _gen():
                yield "hello "
                yield "world"

            return _gen()

        chunks = [
            c
            async for c in execute_stream_with_model_fallback(
                stream_factory, operation="test_stream_fallback", models=TEST_MODELS
            )
        ]
        self.assertEqual("".join(chunks), "hello world")
        self.assertEqual(called_models, ["gpt-4o-mini", "gpt-6-luna"])

    async def test_stream_failure_after_output_does_not_restart(self):
        called_models: list[str] = []

        async def stream_factory(model: str):
            called_models.append(model)

            async def _gen():
                yield "partial-"
                raise _make_status_error(openai.InternalServerError, "Mid-stream drop", 500)

            return _gen()

        received: list[str] = []
        with self.assertRaises(StreamInterruptedError):
            async for chunk in execute_stream_with_model_fallback(
                stream_factory, operation="test_stream_mid_error", models=TEST_MODELS
            ):
                received.append(chunk)

        self.assertEqual(received, ["partial-"])
        self.assertEqual(called_models, ["gpt-4o-mini"])

    async def test_embedding_uses_dedicated_embedding_model_not_chat_models(self):
        reset_openai_client()
        mock_client = MagicMock()
        mock_client.embeddings.create = AsyncMock(return_value={"data": []})

        with patch("services.openai_model_manager.get_openai_client", return_value=mock_client):
            with patch.dict(
                os.environ,
                {
                    "OPEN_AI_MODEL": json.dumps(TEST_MODELS),
                    "OPEN_AI_EMBEDDING_MODEL": "text-embedding-3-small",
                },
            ):
                await execute_embedding(input_data="sample text", operation="test_embed")

        mock_client.embeddings.create.assert_awaited_once()
        called_kwargs = mock_client.embeddings.create.call_args.kwargs
        self.assertEqual(called_kwargs["model"], "text-embedding-3-small")
        self.assertNotIn(called_kwargs["model"], TEST_MODELS)


class TestFastAPIEndpointsNoIntermediateErrors(unittest.IsolatedAsyncioTestCase):
    """Verify FastAPI AI endpoints hide intermediate fallback failures and return clean final errors."""

    async def test_generate_interview_questions_hides_intermediate_errors(self):
        mock_client = MagicMock()
        expected_json = json.dumps([{"number": 1, "type": "conceptual", "question": "Q", "answer": "A"}])

        async def fake_create(**kwargs):
            if kwargs["model"] in ("gpt-4o-mini", "gpt-6-luna"):
                raise _make_status_error(
                    openai.BadRequestError,
                    f"Model {kwargs['model']} is deprecated",
                    400,
                    code="model_deprecated",
                )
            return _make_chat_completion(expected_json)

        mock_client.chat.completions.create = AsyncMock(side_effect=fake_create)

        with patch("services.openai_model_manager.get_openai_client", return_value=mock_client):
            with patch.dict(os.environ, {"OPEN_AI_MODEL": json.dumps(TEST_MODELS)}):
                async with httpx.AsyncClient(
                    transport=httpx.ASGITransport(app=app), base_url="http://test"
                ) as client:
                    response = await client.post(
                        "/api/generate-interview-questions",
                        json={
                            "resumeText": "Python developer with 5 years experience",
                            "jobDescription": "Senior Python Engineer",
                            "companyName": "Acme",
                            "jobTitle": "Senior Python Engineer",
                        },
                    )

        self.assertEqual(response.status_code, 200)
        body = response.json()
        self.assertTrue(body["success"])
        self.assertEqual(body["model"], "gpt-5.6-luna")
        self.assertNotIn("deprecated", json.dumps(body).lower())
        self.assertNotIn("error", body)

    async def test_generate_projects_all_models_failed_clean_response(self):
        mock_client = MagicMock()
        mock_client.chat.completions.create = AsyncMock(
            side_effect=_make_status_error(
                openai.NotFoundError,
                "Model not found sk-secret999",
                404,
                code="model_not_found",
            )
        )

        with patch("services.openai_model_manager.get_openai_client", return_value=mock_client):
            with patch.dict(os.environ, {"OPEN_AI_MODEL": json.dumps(TEST_MODELS)}):
                async with httpx.AsyncClient(
                    transport=httpx.ASGITransport(app=app), base_url="http://test"
                ) as client:
                    response = await client.post(
                        "/api/generate-projects",
                        json={
                            "jobDescription": "Data Engineer role",
                            "companyName": "Acme",
                            "jobTitle": "Data Engineer",
                        },
                    )

        self.assertEqual(response.status_code, 503)
        body = response.json()
        self.assertEqual(body["success"], False)
        self.assertEqual(body["code"], "ALL_MODELS_FAILED")
        self.assertEqual(body["message"], USER_FRIENDLY_ALL_MODELS_FAILED)
        self.assertNotIn("sk-secret999", json.dumps(body))
        self.assertEqual(mock_client.chat.completions.create.await_count, len(TEST_MODELS))

    async def test_chat_hides_intermediate_errors_on_fallback_success(self):
        mock_client = MagicMock()

        async def fake_create(**kwargs):
            if kwargs["model"] == "gpt-4o-mini":
                raise _make_status_error(
                    openai.NotFoundError,
                    "gpt-4o-mini deprecated",
                    404,
                    code="model_deprecated",
                )
            return _make_chat_completion("Interview Vault helps track your job applications.")

        mock_client.chat.completions.create = AsyncMock(side_effect=fake_create)

        with patch("services.openai_model_manager.get_openai_client", return_value=mock_client):
            with patch.dict(os.environ, {"OPEN_AI_MODEL": json.dumps(TEST_MODELS)}):
                async with httpx.AsyncClient(
                    transport=httpx.ASGITransport(app=app), base_url="http://test"
                ) as client:
                    response = await client.post(
                        "/api/chat",
                        json={"message": "What is Interview Vault?", "user": {"isAuthenticated": False}},
                    )

        self.assertEqual(response.status_code, 200)
        body = response.json()
        self.assertTrue(body["success"])
        self.assertEqual(body["queryType"], "llm_powered")
        self.assertIn("Interview Vault helps track your job applications.", body["response"])
        self.assertNotIn("deprecated", body["response"].lower())

    async def test_get_ai_model_returns_primary_and_updates_on_fallback(self):
        reset_active_model()
        with patch.dict(os.environ, {"OPEN_AI_MODEL": json.dumps(TEST_MODELS)}):
            async with httpx.AsyncClient(
                transport=httpx.ASGITransport(app=app), base_url="http://test"
            ) as client:
                initial_resp = await client.get("/api/ai-model")

            self.assertEqual(initial_resp.status_code, 200)
            initial_body = initial_resp.json()
            self.assertEqual(
                initial_body,
                {"success": True, "model": "gpt-4o-mini", "status": "Active"},
            )
            # Ensure fallback list and sensitive details are never exposed
            self.assertNotIn("gpt-6-luna", json.dumps(initial_body))

            async def fn(model: str):
                if model in ("gpt-4o-mini", "gpt-6-luna"):
                    raise _make_status_error(
                        openai.NotFoundError,
                        "Model deprecated",
                        404,
                        code="model_deprecated",
                    )
                return f"ok:{model}"

            await execute_with_model_fallback(fn, operation="test_active_model_update", models=TEST_MODELS)

            async with httpx.AsyncClient(
                transport=httpx.ASGITransport(app=app), base_url="http://test"
            ) as client:
                updated_resp = await client.get("/api/ai-model")

            self.assertEqual(updated_resp.status_code, 200)
            updated_body = updated_resp.json()
            self.assertEqual(
                updated_body,
                {"success": True, "model": "gpt-5.6-luna", "status": "Active"},
            )
            self.assertNotIn("gpt-4o-mini", json.dumps(updated_body))

            # Verify status transitions to 'Error' when all models fail
            async def always_fail(model: str):
                raise _make_status_error(
                    openai.NotFoundError,
                    f"Model {model} unavailable",
                    404,
                    code="model_not_found",
                )

            with self.assertRaises(AllModelsFailedError):
                await execute_with_model_fallback(always_fail, operation="test_error_status", models=TEST_MODELS)

            async with httpx.AsyncClient(
                transport=httpx.ASGITransport(app=app), base_url="http://test"
            ) as client:
                error_resp = await client.get("/api/ai-model")

            self.assertEqual(error_resp.status_code, 200)
            self.assertEqual(error_resp.json()["status"], "Error")

            # Verify status recovers to 'Active' on subsequent success
            async def succeed_primary(model: str):
                return f"ok:{model}"

            await execute_with_model_fallback(succeed_primary, operation="test_recover_status", models=TEST_MODELS)

            async with httpx.AsyncClient(
                transport=httpx.ASGITransport(app=app), base_url="http://test"
            ) as client:
                recovered_resp = await client.get("/api/ai-model")

            self.assertEqual(recovered_resp.status_code, 200)
            self.assertEqual(
                recovered_resp.json(),
                {"success": True, "model": "gpt-4o-mini", "status": "Active"},
            )

    async def test_explain_kpi_fallback_and_cache(self):
        from routers.ai import _clear_kpi_explain_cache

        _clear_kpi_explain_cache()
        mock_client = MagicMock()

        async def fake_create(**kwargs):
            if kwargs["model"] == "gpt-4o-mini":
                raise _make_status_error(
                    openai.NotFoundError,
                    "Model deprecated",
                    404,
                    code="model_deprecated",
                )
            return _make_chat_completion(
                json.dumps(
                    {
                        "explanation": "You progressed to HR screening or beyond on 40% of your applications.",
                        "formula": "(8 / 20) × 100 = 40.0%",
                        "breakdown": [
                            "8 = applications that reached HR Screening or later",
                            "20 = total applications submitted",
                            "× 100 converts the ratio into a percentage (%)",
                        ],
                    }
                )
            )

        mock_client.chat.completions.create = AsyncMock(side_effect=fake_create)

        payload = {
            "metricKey": "conv_response_rate",
            "title": "Response Rate",
            "value": "40%",
            "formulaHint": "(Progressed / Applied) × 100 = (8 / 20) × 100 = 40%",
            "context": {"numerator": 8, "denominator": 20},
        }

        with patch("services.openai_model_manager.get_openai_client", return_value=mock_client):
            with patch.dict(os.environ, {"OPEN_AI_MODEL": json.dumps(TEST_MODELS)}):
                async with httpx.AsyncClient(
                    transport=httpx.ASGITransport(app=app), base_url="http://test"
                ) as client:
                    first = await client.post("/api/explain-kpi", json=payload)
                    second = await client.post("/api/explain-kpi", json=payload)

        self.assertEqual(first.status_code, 200)
        first_body = first.json()
        self.assertTrue(first_body["success"])
        self.assertFalse(first_body["cached"])
        self.assertEqual(first_body["model"], "gpt-6-luna")
        self.assertNotIn("deprecated", json.dumps(first_body).lower())
        self.assertIn("40%", first_body["explanation"])
        # Guardrail preserves named variable formula even when model omits names
        self.assertEqual(first_body["formula"], payload["formulaHint"])
        self.assertEqual(len(first_body["breakdown"]), 3)

        # Second identical request hits in-memory cache without another OpenAI call
        self.assertEqual(second.status_code, 200)
        self.assertTrue(second.json()["cached"])
        self.assertEqual(mock_client.chat.completions.create.await_count, 2)

    async def test_explain_kpi_all_models_failed_clean_503(self):
        from routers.ai import _clear_kpi_explain_cache

        _clear_kpi_explain_cache()
        mock_client = MagicMock()
        mock_client.chat.completions.create = AsyncMock(
            side_effect=_make_status_error(
                openai.NotFoundError,
                "Model unavailable",
                404,
                code="model_not_found",
            )
        )

        payload = {
            "metricKey": "kpi_total_applications",
            "title": "Total Applications",
            "value": 12,
            "formulaHint": "COUNT(applications) = 12",
        }

        with patch("services.openai_model_manager.get_openai_client", return_value=mock_client):
            with patch.dict(os.environ, {"OPEN_AI_MODEL": json.dumps(TEST_MODELS)}):
                async with httpx.AsyncClient(
                    transport=httpx.ASGITransport(app=app), base_url="http://test"
                ) as client:
                    resp = await client.post("/api/explain-kpi", json=payload)

        self.assertEqual(resp.status_code, 503)
        body = resp.json()
        self.assertEqual(body["code"], "ALL_MODELS_FAILED")
        self.assertEqual(body["message"], USER_FRIENDLY_ALL_MODELS_FAILED)


if __name__ == "__main__":
    unittest.main()
