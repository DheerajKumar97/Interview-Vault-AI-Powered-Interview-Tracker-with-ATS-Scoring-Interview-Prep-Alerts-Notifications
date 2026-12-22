"""
Centralized OpenAI Model Manager

Provides:
- Shared AsyncOpenAI client lifecycle (reused per API key, SDK auto-retry disabled so
  controlled exponential backoff runs centrally).
- Ordered model selection from backend settings (OPEN_AI_MODEL).
- Sequential fallback across configured chat models on deprecation/model compatibility errors
  and persistent transient failures.
- Immediate non-fallback failure for authentication, permission, configuration, and invalid
  request payload errors.
- Controlled retries with exponential backoff for transient errors (429, 500, 502, 503, 504,
  timeouts, connection errors).
- Streaming fallback guard: fallback is allowed ONLY before the first chunk is yielded.
- Separate embedding helper using OPEN_AI_EMBEDDING_MODEL (never mixes chat models with
  /v1/embeddings).
- Sanitized structured backend logging ([AI] ...).
"""
import asyncio
import logging
import re
import time
from dataclasses import dataclass, field
from enum import Enum
from typing import Any, AsyncIterator, Awaitable, Callable, Generic, Optional, Sequence, TypeVar

import httpx
import openai
from openai import AsyncOpenAI

from config import ConfigurationError, settings

T = TypeVar("T")

USER_FRIENDLY_ALL_MODELS_FAILED = "AI service is temporarily unavailable. Please try again later."

# Dedicated logger for AI model selection, retries, and fallback telemetry.
logger = logging.getLogger("interview_vault.ai")
if not logger.handlers:
    _handler = logging.StreamHandler()
    _handler.setFormatter(logging.Formatter("%(message)s"))
    logger.addHandler(_handler)
    logger.setLevel(logging.INFO)
    logger.propagate = False

_API_KEY_PATTERN = re.compile(r"sk-[A-Za-z0-9_-]+")
_BEARER_PATTERN = re.compile(r"(Bearer\s+)\S+", re.IGNORECASE)

_DEPRECATION_KEYWORDS = (
    "deprecated",
    "deprecation",
    "decommissioned",
    "legacy model",
    "model_deprecated",
    "no longer supported",
    "no longer available",
    "has been retired",
    "sunset",
)

_MODEL_ERROR_KEYWORDS = (
    "model_not_found",
    "invalid_model",
    "unsupported_model",
    "model_unavailable",
    "model unavailable",
    "model is not supported",
    "model not supported",
    "does not exist",
    "not found",
    "not a chat model",
    "unavailable for this endpoint",
    "not available on",
    "not available for",
    "not supported by the api",
    "not supported in the",
    "unknown model",
    "invalid model",
    "model does not support",
    "incompatible model",
    "does not have access to model",
    "access to model",
    "not authorized to access model",
)


class ErrorCategory(str, Enum):
    MODEL_DEPRECATED = "MODEL_DEPRECATED"
    MODEL_ERROR = "MODEL_ERROR"
    RATE_LIMIT = "RATE_LIMIT"
    TRANSIENT = "TRANSIENT"
    AUTHENTICATION = "AUTHENTICATION"
    PERMISSION = "PERMISSION"
    INVALID_REQUEST = "INVALID_REQUEST"
    CONFIGURATION = "CONFIGURATION"
    UNKNOWN = "UNKNOWN"


@dataclass(frozen=True)
class ErrorClassification:
    category: ErrorCategory
    status_code: Optional[int]
    should_retry: bool
    should_fallback: bool
    reason: str


@dataclass(frozen=True)
class ModelAttemptRecord:
    operation: str
    model: str
    attempt_number: int
    retry_number: int
    category: ErrorCategory
    status_code: Optional[int]
    duration_ms: int
    fallback_triggered: bool
    error_summary: str


@dataclass(frozen=True)
class ModelExecutionResult(Generic[T]):
    value: T
    model: str
    attempt_number: int
    fallback_triggered: bool
    duration_ms: int
    attempts: list[ModelAttemptRecord] = field(default_factory=list)


class AllModelsFailedError(RuntimeError):
    """Raised only after all configured fallback models have been exhausted."""

    def __init__(
        self,
        operation: str,
        attempts: Sequence[ModelAttemptRecord],
        message: str = USER_FRIENDLY_ALL_MODELS_FAILED,
    ):
        super().__init__(message)
        self.operation = operation
        self.attempts = list(attempts)
        self.code = "ALL_MODELS_FAILED"
        self.user_message = message

    def to_api_response(self) -> dict[str, Any]:
        return {
            "success": False,
            "message": self.user_message,
            "error": self.user_message,
            "code": self.code,
        }


class NonRetryableAIError(RuntimeError):
    """Raised when an error cannot be resolved by retrying or switching models."""

    def __init__(
        self,
        operation: str,
        category: ErrorCategory,
        status_code: Optional[int],
        user_message: str,
        code: str,
        requires_key: bool = False,
    ):
        super().__init__(user_message)
        self.operation = operation
        self.category = category
        self.status_code = status_code
        self.user_message = user_message
        self.code = code
        self.requires_key = requires_key

    def to_api_response(self) -> dict[str, Any]:
        payload: dict[str, Any] = {
            "success": False,
            "message": self.user_message,
            "error": self.user_message,
            "code": self.code,
        }
        if self.requires_key:
            payload["requiresKey"] = True
        return payload


class StreamInterruptedError(RuntimeError):
    """Raised when a streaming response fails after output has already started."""

    def __init__(
        self,
        operation: str,
        model: str,
        message: str = "AI response stream was interrupted. Please try again.",
    ):
        super().__init__(message)
        self.operation = operation
        self.model = model
        self.code = "STREAM_INTERRUPTED"
        self.user_message = message


def sanitize_error_text(text: str, max_length: int = 240) -> str:
    """Remove sensitive tokens/keys from error text before logging."""
    if not text:
        return ""
    sanitized = _API_KEY_PATTERN.sub("[REDACTED_KEY]", str(text))
    sanitized = _BEARER_PATTERN.sub(r"\1[REDACTED]", sanitized)
    sanitized = " ".join(sanitized.split())
    if len(sanitized) > max_length:
        return sanitized[:max_length] + "..."
    return sanitized


def _extract_status_code(exc: Exception) -> Optional[int]:
    status_code = getattr(exc, "status_code", None)
    if isinstance(status_code, int):
        return status_code
    response = getattr(exc, "response", None)
    resp_status = getattr(response, "status_code", None)
    if isinstance(resp_status, int):
        return resp_status
    return None


def _extract_error_code(exc: Exception) -> str:
    code = getattr(exc, "code", None)
    if isinstance(code, str) and code:
        return code.lower()
    body = getattr(exc, "body", None)
    if isinstance(body, dict):
        nested = body.get("error")
        if isinstance(nested, dict) and isinstance(nested.get("code"), str):
            return nested["code"].lower()
        if isinstance(body.get("code"), str):
            return body["code"].lower()
    return ""


def _extract_error_message(exc: Exception) -> str:
    parts: list[str] = [str(exc)]
    body = getattr(exc, "body", None)
    if isinstance(body, dict):
        nested = body.get("error")
        if isinstance(nested, dict) and isinstance(nested.get("message"), str):
            parts.append(nested["message"])
        elif isinstance(body.get("message"), str):
            parts.append(body["message"])
    return " ".join(parts).lower()


def _matches_any(haystack: str, keywords: tuple[str, ...]) -> bool:
    return any(keyword in haystack for keyword in keywords)


def classify_openai_error(exc: Exception) -> ErrorClassification:
    """Classify an OpenAI or transport exception into retry/fallback policy."""
    if isinstance(exc, ConfigurationError):
        return ErrorClassification(
            category=ErrorCategory.CONFIGURATION,
            status_code=500,
            should_retry=False,
            should_fallback=False,
            reason="Configuration error",
        )

    status_code = _extract_status_code(exc)
    error_code = _extract_error_code(exc)
    message = _extract_error_message(exc)
    combined = f"{error_code} {message}"

    # Rule E: Authentication errors never trigger fallback
    if isinstance(exc, openai.AuthenticationError) or status_code == 401:
        return ErrorClassification(
            category=ErrorCategory.AUTHENTICATION,
            status_code=status_code or 401,
            should_retry=False,
            should_fallback=False,
            reason="Authentication failed",
        )

    # Permission errors: fallback only when specifically denied access to the model
    if isinstance(exc, openai.PermissionDeniedError) or status_code == 403:
        if _matches_any(combined, _DEPRECATION_KEYWORDS):
            return ErrorClassification(
                category=ErrorCategory.MODEL_DEPRECATED,
                status_code=status_code or 403,
                should_retry=False,
                should_fallback=True,
                reason="Model deprecated",
            )
        if _matches_any(combined, _MODEL_ERROR_KEYWORDS):
            return ErrorClassification(
                category=ErrorCategory.MODEL_ERROR,
                status_code=status_code or 403,
                should_retry=False,
                should_fallback=True,
                reason="Model access unavailable",
            )
        return ErrorClassification(
            category=ErrorCategory.PERMISSION,
            status_code=status_code or 403,
            should_retry=False,
            should_fallback=False,
            reason="Insufficient permissions",
        )

    # Rule B & C: Explicit 404 model errors trigger fallback immediately
    if isinstance(exc, openai.NotFoundError) or status_code == 404:
        if _matches_any(combined, _DEPRECATION_KEYWORDS):
            return ErrorClassification(
                category=ErrorCategory.MODEL_DEPRECATED,
                status_code=status_code or 404,
                should_retry=False,
                should_fallback=True,
                reason="Model deprecated",
            )
        return ErrorClassification(
            category=ErrorCategory.MODEL_ERROR,
            status_code=status_code or 404,
            should_retry=False,
            should_fallback=True,
            reason="Model not found or unavailable",
        )

    # 400 / 422: Distinguish model compatibility/deprecation errors from bad request payloads
    if (
        isinstance(exc, (openai.BadRequestError, openai.UnprocessableEntityError))
        or status_code in (400, 422)
    ):
        if _matches_any(combined, _DEPRECATION_KEYWORDS):
            return ErrorClassification(
                category=ErrorCategory.MODEL_DEPRECATED,
                status_code=status_code or 400,
                should_retry=False,
                should_fallback=True,
                reason="Model deprecated",
            )
        if _matches_any(combined, _MODEL_ERROR_KEYWORDS):
            return ErrorClassification(
                category=ErrorCategory.MODEL_ERROR,
                status_code=status_code or 400,
                should_retry=False,
                should_fallback=True,
                reason="Model incompatible or unsupported",
            )
        return ErrorClassification(
            category=ErrorCategory.INVALID_REQUEST,
            status_code=status_code or 400,
            should_retry=False,
            should_fallback=False,
            reason="Invalid request payload",
        )

    # Rule D: Rate limits and transient server/connection/timeout failures
    if isinstance(exc, openai.RateLimitError) or status_code == 429:
        return ErrorClassification(
            category=ErrorCategory.RATE_LIMIT,
            status_code=status_code or 429,
            should_retry=True,
            should_fallback=True,
            reason="Rate limit exceeded",
        )

    if (
        isinstance(
            exc,
            (
                openai.InternalServerError,
                openai.APIConnectionError,
                openai.APITimeoutError,
                asyncio.TimeoutError,
                TimeoutError,
                httpx.TimeoutException,
                httpx.ConnectError,
            ),
        )
        or status_code in (500, 502, 503, 504)
    ):
        return ErrorClassification(
            category=ErrorCategory.TRANSIENT,
            status_code=status_code,
            should_retry=True,
            should_fallback=True,
            reason="Temporary service or network error",
        )

    # Catch-all for other OpenAI APIStatusError carrying model compatibility signals
    if isinstance(exc, openai.APIStatusError):
        if _matches_any(combined, _DEPRECATION_KEYWORDS):
            return ErrorClassification(
                category=ErrorCategory.MODEL_DEPRECATED,
                status_code=status_code,
                should_retry=False,
                should_fallback=True,
                reason="Model deprecated",
            )
        if _matches_any(combined, _MODEL_ERROR_KEYWORDS):
            return ErrorClassification(
                category=ErrorCategory.MODEL_ERROR,
                status_code=status_code,
                should_retry=False,
                should_fallback=True,
                reason="Model unavailable",
            )

    return ErrorClassification(
        category=ErrorCategory.UNKNOWN,
        status_code=status_code,
        should_retry=False,
        should_fallback=False,
        reason="Unexpected error",
    )


def _to_non_retryable_error(operation: str, classification: ErrorClassification) -> NonRetryableAIError:
    if classification.category == ErrorCategory.AUTHENTICATION:
        return NonRetryableAIError(
            operation=operation,
            category=classification.category,
            status_code=401,
            user_message="AI authentication failed. Please verify the API key configuration.",
            code="AI_AUTHENTICATION_ERROR",
            requires_key=True,
        )
    if classification.category == ErrorCategory.PERMISSION:
        return NonRetryableAIError(
            operation=operation,
            category=classification.category,
            status_code=403,
            user_message="AI service access is denied for the current account configuration.",
            code="AI_PERMISSION_ERROR",
        )
    if classification.category == ErrorCategory.INVALID_REQUEST:
        return NonRetryableAIError(
            operation=operation,
            category=classification.category,
            status_code=400,
            user_message="The AI request could not be processed due to invalid input.",
            code="AI_INVALID_REQUEST",
        )
    if classification.category == ErrorCategory.CONFIGURATION:
        return NonRetryableAIError(
            operation=operation,
            category=classification.category,
            status_code=500,
            user_message=USER_FRIENDLY_ALL_MODELS_FAILED,
            code="AI_CONFIGURATION_ERROR",
        )
    return NonRetryableAIError(
        operation=operation,
        category=classification.category,
        status_code=500,
        user_message=USER_FRIENDLY_ALL_MODELS_FAILED,
        code="AI_REQUEST_FAILED",
    )


# Shared OpenAI client cache keyed by API key
_shared_client: Optional[AsyncOpenAI] = None
_shared_client_key: Optional[str] = None
_last_active_model: Optional[str] = None
_model_status: str = "Active"


def get_current_active_model() -> str:
    """
    Return the currently active OpenAI chat model.
    Defaults to the primary configured model and updates when a fallback model succeeds.
    """
    models = settings.get_openai_models()
    if _last_active_model and _last_active_model in models:
        return _last_active_model
    return models[0]


def get_current_model_status() -> dict[str, Any]:
    """Return the active model name and current status ('Active' | 'Switching' | 'Error')."""
    model = get_current_active_model()
    return {"model": model, "status": _model_status}


def reset_active_model() -> None:
    """Reset the tracked active model and status (useful in tests)."""
    global _last_active_model, _model_status
    _last_active_model = None
    _model_status = "Active"


def get_openai_client(api_key: Optional[str] = None) -> AsyncOpenAI:
    """
    Return a reusable AsyncOpenAI client instance keyed by API key.
    Uses max_retries=0 so controlled exponential backoff runs in this manager.
    """
    global _shared_client, _shared_client_key

    resolved_key = (api_key or settings.OPENAI_API_KEY or "").strip()
    if not resolved_key:
        raise ConfigurationError("No OPENAI_API_KEY found in environment")

    if _shared_client is None or _shared_client_key != resolved_key:
        _shared_client = AsyncOpenAI(api_key=resolved_key, max_retries=0)
        _shared_client_key = resolved_key

    return _shared_client


def reset_openai_client() -> None:
    """Reset the cached OpenAI client (useful in tests or key rotation)."""
    global _shared_client, _shared_client_key
    _shared_client = None
    _shared_client_key = None


def _resolve_models(models: Optional[Sequence[str]]) -> list[str]:
    if models is not None:
        resolved = [m.strip() for m in models if isinstance(m, str) and m.strip()]
        if not resolved:
            raise ConfigurationError("No valid OpenAI models provided for execution.")
        return resolved
    return settings.get_openai_models()


def _log_attempt_start(operation: str, attempt_number: int, total_models: int, model: str, retry_number: int) -> None:
    retry_suffix = f" (retry {retry_number})" if retry_number > 0 else ""
    logger.info(f"[AI] [{operation}] Attempt {attempt_number}/{total_models}: {model}{retry_suffix}")


def _log_attempt_success(operation: str, model: str, attempt_number: int, duration_ms: int, fallback_triggered: bool) -> None:
    fallback_note = " (fallback)" if fallback_triggered else ""
    logger.info(
        f"[AI] [{operation}] Request successful | model={model} | attempt={attempt_number} "
        f"| duration_ms={duration_ms} | fallback_triggered={fallback_triggered}{fallback_note}"
    )
    logger.info(f"[AI] [{operation}] Final response generated successfully.")


def _log_attempt_failure(
    operation: str,
    model: str,
    attempt_number: int,
    classification: ErrorClassification,
    duration_ms: int,
    action: str,
    error_summary: str,
) -> None:
    status_part = f"status={classification.status_code}" if classification.status_code is not None else "status=N/A"
    logger.warning(
        f"[AI] [{operation}] {classification.reason}. {action} | model={model} | attempt={attempt_number} "
        f"| category={classification.category.value} | {status_part} | duration_ms={duration_ms} "
        f"| detail={error_summary}"
    )


async def execute_with_model_fallback(
    fn: Callable[[str], Awaitable[T]],
    *,
    operation: str = "chat_completion",
    models: Optional[Sequence[str]] = None,
    max_transient_retries: int = 2,
    base_backoff_seconds: float = 0.5,
    backoff_multiplier: float = 2.0,
    sleep_fn: Callable[[float], Awaitable[Any]] = asyncio.sleep,
) -> ModelExecutionResult[T]:
    """
    Execute an async OpenAI operation sequentially across configured models.

    - Starts with the primary model (index 0).
    - Retries transient errors (429/5xx/timeouts/connection errors) with exponential backoff.
    - Moves to the next configured model for model deprecation/compatibility errors or
      persistent transient failures.
    - Fails immediately without fallback on authentication, permission, configuration, or
      invalid request payload errors.
    """
    model_list = _resolve_models(models)
    total_models = len(model_list)
    attempts: list[ModelAttemptRecord] = []
    global _last_active_model, _model_status

    for idx, model in enumerate(model_list):
        attempt_number = idx + 1
        has_next_model = idx < total_models - 1
        retry_number = 0

        if idx > 0:
            _model_status = "Switching"

        while True:
            _log_attempt_start(operation, attempt_number, total_models, model, retry_number)
            started_at = time.perf_counter()

            try:
                value = await fn(model)
                duration_ms = int((time.perf_counter() - started_at) * 1000)
                fallback_triggered = idx > 0
                _last_active_model = model
                _model_status = "Active"
                _log_attempt_success(operation, model, attempt_number, duration_ms, fallback_triggered)
                return ModelExecutionResult(
                    value=value,
                    model=model,
                    attempt_number=attempt_number,
                    fallback_triggered=fallback_triggered,
                    duration_ms=duration_ms,
                    attempts=attempts,
                )
            except Exception as exc:
                duration_ms = int((time.perf_counter() - started_at) * 1000)
                classification = classify_openai_error(exc)
                error_summary = sanitize_error_text(str(exc))

                if classification.should_retry and retry_number < max_transient_retries:
                    delay = base_backoff_seconds * (backoff_multiplier ** retry_number)
                    attempts.append(
                        ModelAttemptRecord(
                            operation=operation,
                            model=model,
                            attempt_number=attempt_number,
                            retry_number=retry_number,
                            category=classification.category,
                            status_code=classification.status_code,
                            duration_ms=duration_ms,
                            fallback_triggered=False,
                            error_summary=error_summary,
                        )
                    )
                    _log_attempt_failure(
                        operation,
                        model,
                        attempt_number,
                        classification,
                        duration_ms,
                        f"Retrying in {delay:.2f}s.",
                        error_summary,
                    )
                    retry_number += 1
                    await sleep_fn(delay)
                    continue

                if classification.should_fallback:
                    action = "Moving to fallback." if has_next_model else "No fallback models remaining."
                    if has_next_model:
                        _model_status = "Switching"
                    attempts.append(
                        ModelAttemptRecord(
                            operation=operation,
                            model=model,
                            attempt_number=attempt_number,
                            retry_number=retry_number,
                            category=classification.category,
                            status_code=classification.status_code,
                            duration_ms=duration_ms,
                            fallback_triggered=has_next_model,
                            error_summary=error_summary,
                        )
                    )
                    _log_attempt_failure(
                        operation,
                        model,
                        attempt_number,
                        classification,
                        duration_ms,
                        action,
                        error_summary,
                    )
                    break

                # Non-retryable / non-fallback error
                _model_status = "Active"
                attempts.append(
                    ModelAttemptRecord(
                        operation=operation,
                        model=model,
                        attempt_number=attempt_number,
                        retry_number=retry_number,
                        category=classification.category,
                        status_code=classification.status_code,
                        duration_ms=duration_ms,
                        fallback_triggered=False,
                        error_summary=error_summary,
                    )
                )
                _log_attempt_failure(
                    operation,
                    model,
                    attempt_number,
                    classification,
                    duration_ms,
                    "Aborting without fallback.",
                    error_summary,
                )
                raise _to_non_retryable_error(operation, classification) from exc

    _model_status = "Error"
    logger.error(
        f"[AI] [{operation}] All {total_models} configured models failed. "
        f"attempts={len(attempts)}"
    )
    raise AllModelsFailedError(operation=operation, attempts=attempts)


async def execute_stream_with_model_fallback(
    stream_factory: Callable[[str], Awaitable[AsyncIterator[T]]],
    *,
    operation: str = "chat_completion_stream",
    models: Optional[Sequence[str]] = None,
    max_transient_retries: int = 2,
    base_backoff_seconds: float = 0.5,
    backoff_multiplier: float = 2.0,
    sleep_fn: Callable[[float], Awaitable[Any]] = asyncio.sleep,
) -> AsyncIterator[T]:
    """
    Execute a streaming OpenAI operation with fallback protection.

    Fallback/retry is permitted ONLY before the first chunk is yielded.
    Once output starts streaming to the caller, any subsequent error raises
    StreamInterruptedError immediately without switching models or concatenating output.
    """
    model_list = _resolve_models(models)
    total_models = len(model_list)
    attempts: list[ModelAttemptRecord] = []
    global _last_active_model, _model_status

    for idx, model in enumerate(model_list):
        attempt_number = idx + 1
        has_next_model = idx < total_models - 1
        retry_number = 0

        if idx > 0:
            _model_status = "Switching"

        while True:
            _log_attempt_start(operation, attempt_number, total_models, model, retry_number)
            started_at = time.perf_counter()
            output_started = False

            try:
                stream = await stream_factory(model)
                async for chunk in stream:
                    if not output_started:
                        output_started = True
                        duration_ms = int((time.perf_counter() - started_at) * 1000)
                        _last_active_model = model
                        _model_status = "Active"
                        _log_attempt_success(
                            operation, model, attempt_number, duration_ms, fallback_triggered=idx > 0
                        )
                    yield chunk
                return
            except Exception as exc:
                duration_ms = int((time.perf_counter() - started_at) * 1000)
                error_summary = sanitize_error_text(str(exc))

                if output_started:
                    logger.error(
                        f"[AI] [{operation}] Stream failed after output started; not restarting or falling back. "
                        f"| model={model} | attempt={attempt_number} | duration_ms={duration_ms} "
                        f"| detail={error_summary}"
                    )
                    raise StreamInterruptedError(operation=operation, model=model) from exc

                classification = classify_openai_error(exc)

                if classification.should_retry and retry_number < max_transient_retries:
                    delay = base_backoff_seconds * (backoff_multiplier ** retry_number)
                    attempts.append(
                        ModelAttemptRecord(
                            operation=operation,
                            model=model,
                            attempt_number=attempt_number,
                            retry_number=retry_number,
                            category=classification.category,
                            status_code=classification.status_code,
                            duration_ms=duration_ms,
                            fallback_triggered=False,
                            error_summary=error_summary,
                        )
                    )
                    _log_attempt_failure(
                        operation,
                        model,
                        attempt_number,
                        classification,
                        duration_ms,
                        f"Retrying stream in {delay:.2f}s.",
                        error_summary,
                    )
                    retry_number += 1
                    await sleep_fn(delay)
                    continue

                if classification.should_fallback:
                    action = "Moving to fallback." if has_next_model else "No fallback models remaining."
                    if has_next_model:
                        _model_status = "Switching"
                    attempts.append(
                        ModelAttemptRecord(
                            operation=operation,
                            model=model,
                            attempt_number=attempt_number,
                            retry_number=retry_number,
                            category=classification.category,
                            status_code=classification.status_code,
                            duration_ms=duration_ms,
                            fallback_triggered=has_next_model,
                            error_summary=error_summary,
                        )
                    )
                    _log_attempt_failure(
                        operation,
                        model,
                        attempt_number,
                        classification,
                        duration_ms,
                        action,
                        error_summary,
                    )
                    break

                attempts.append(
                    ModelAttemptRecord(
                        operation=operation,
                        model=model,
                        attempt_number=attempt_number,
                        retry_number=retry_number,
                        category=classification.category,
                        status_code=classification.status_code,
                        duration_ms=duration_ms,
                        fallback_triggered=False,
                        error_summary=error_summary,
                    )
                )
                _log_attempt_failure(
                    operation,
                    model,
                    attempt_number,
                    classification,
                    duration_ms,
                    "Aborting stream without fallback.",
                    error_summary,
                )
                raise _to_non_retryable_error(operation, classification) from exc

    _model_status = "Error"
    logger.error(
        f"[AI] [{operation}] All {total_models} configured models failed for stream. "
        f"attempts={len(attempts)}"
    )
    raise AllModelsFailedError(operation=operation, attempts=attempts)


async def execute_chat_completion(
    *,
    messages: list[dict[str, Any]],
    operation: str = "chat_completion",
    temperature: float = 0.7,
    max_tokens: int = 2000,
    timeout: float = 60.0,
    response_format: Optional[dict[str, Any]] = None,
    tools: Optional[list[dict[str, Any]]] = None,
    tool_choice: Optional[Any] = None,
    models: Optional[Sequence[str]] = None,
    max_transient_retries: int = 2,
    base_backoff_seconds: float = 0.5,
    backoff_multiplier: float = 2.0,
    sleep_fn: Callable[[float], Awaitable[Any]] = asyncio.sleep,
) -> ModelExecutionResult[Any]:
    """Execute client.chat.completions.create using centralized model fallback."""
    client = get_openai_client()

    async def _invoke(model: str) -> Any:
        kwargs: dict[str, Any] = {
            "model": model,
            "messages": messages,
            "temperature": temperature,
            "max_tokens": max_tokens,
            "timeout": timeout,
        }
        if response_format is not None:
            kwargs["response_format"] = response_format
        if tools is not None:
            kwargs["tools"] = tools
        if tool_choice is not None:
            kwargs["tool_choice"] = tool_choice
        return await client.chat.completions.create(**kwargs)

    return await execute_with_model_fallback(
        _invoke,
        operation=operation,
        models=models,
        max_transient_retries=max_transient_retries,
        base_backoff_seconds=base_backoff_seconds,
        backoff_multiplier=backoff_multiplier,
        sleep_fn=sleep_fn,
    )


async def execute_embedding(
    *,
    input_data: Any,
    operation: str = "embeddings",
    timeout: float = 30.0,
    max_transient_retries: int = 2,
    base_backoff_seconds: float = 0.5,
    backoff_multiplier: float = 2.0,
    sleep_fn: Callable[[float], Awaitable[Any]] = asyncio.sleep,
) -> Any:
    """
    Execute client.embeddings.create using the dedicated OPEN_AI_EMBEDDING_MODEL.

    Intentionally does NOT fall back to OPEN_AI_MODEL chat models because chat models
    are incompatible with the /v1/embeddings endpoint and FAISS vector dimensions.
    """
    embedding_model = settings.get_embedding_model()
    client = get_openai_client()

    retry_number = 0
    while True:
        _log_attempt_start(operation, 1, 1, embedding_model, retry_number)
        started_at = time.perf_counter()
        try:
            response = await client.embeddings.create(
                model=embedding_model,
                input=input_data,
                timeout=timeout,
            )
            duration_ms = int((time.perf_counter() - started_at) * 1000)
            _log_attempt_success(operation, embedding_model, 1, duration_ms, fallback_triggered=False)
            return response
        except Exception as exc:
            duration_ms = int((time.perf_counter() - started_at) * 1000)
            classification = classify_openai_error(exc)
            error_summary = sanitize_error_text(str(exc))

            if classification.should_retry and retry_number < max_transient_retries:
                delay = base_backoff_seconds * (backoff_multiplier ** retry_number)
                _log_attempt_failure(
                    operation,
                    embedding_model,
                    1,
                    classification,
                    duration_ms,
                    f"Retrying embedding in {delay:.2f}s.",
                    error_summary,
                )
                retry_number += 1
                await sleep_fn(delay)
                continue

            _log_attempt_failure(
                operation,
                embedding_model,
                1,
                classification,
                duration_ms,
                "Aborting embedding request.",
                error_summary,
            )
            if not classification.should_fallback:
                raise _to_non_retryable_error(operation, classification) from exc
            raise AllModelsFailedError(
                operation=operation,
                attempts=[
                    ModelAttemptRecord(
                        operation=operation,
                        model=embedding_model,
                        attempt_number=1,
                        retry_number=retry_number,
                        category=classification.category,
                        status_code=classification.status_code,
                        duration_ms=duration_ms,
                        fallback_triggered=False,
                        error_summary=error_summary,
                    )
                ],
            ) from exc
