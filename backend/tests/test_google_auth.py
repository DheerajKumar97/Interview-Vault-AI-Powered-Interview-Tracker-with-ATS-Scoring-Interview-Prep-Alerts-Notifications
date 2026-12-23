"""
Unit tests for backend Google OAuth endpoints (/api/auth/google/url and /api/auth/google/callback).
All external Google HTTP calls and Supabase Admin calls are mocked.
"""
import os
import sys
import time
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch
from urllib.parse import parse_qs, urlparse

import httpx
from fastapi import FastAPI

BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from routers import auth as auth_router  # noqa: E402

TEST_CLIENT_ID = "test-google-client-id.apps.googleusercontent.com"
TEST_CLIENT_SECRET = "test-google-client-secret-value-never-leak"
LOCAL_REDIRECT = "http://localhost:8080/auth/google/callback"
RENDER_REDIRECT = "https://interview-vault-ai-powered-interview-udb7.onrender.com/auth/google/callback"
_REAL_ASYNC_CLIENT = httpx.AsyncClient


def _make_client() -> httpx.AsyncClient:
    app = FastAPI()
    app.include_router(auth_router.router, prefix="/api")
    return _REAL_ASYNC_CLIENT(
        transport=httpx.ASGITransport(app=app),
        base_url="http://test",
    )


def _mock_outbound_httpx_client(
    token_status: int,
    token_json: dict,
    userinfo_status: int = 200,
    userinfo_json: dict | None = None,
):
    token_resp = MagicMock()
    token_resp.status_code = token_status
    token_resp.content = b"{}"
    token_resp.json.return_value = token_json

    userinfo_resp = MagicMock()
    userinfo_resp.status_code = userinfo_status
    userinfo_resp.content = b"{}"
    userinfo_resp.json.return_value = userinfo_json or {}

    outbound_client = MagicMock()
    outbound_client.post = AsyncMock(return_value=token_resp)
    outbound_client.get = AsyncMock(return_value=userinfo_resp)

    cm = MagicMock()
    cm.__aenter__ = AsyncMock(return_value=outbound_client)
    cm.__aexit__ = AsyncMock(return_value=False)
    return cm, outbound_client


class TestGoogleOAuth(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.env_patcher = patch.dict(
            os.environ,
            {
                "GOOGLE_CLIENT_ID": TEST_CLIENT_ID,
                "GOOGLE_CLIENT_SECRET_ID": TEST_CLIENT_SECRET,
            },
            clear=False,
        )
        self.env_patcher.start()

    def tearDown(self):
        self.env_patcher.stop()

    async def _get_valid_state(self, client: httpx.AsyncClient, redirect_uri: str = LOCAL_REDIRECT) -> str:
        res = await client.get("/api/auth/google/url", params={"redirect_uri": redirect_uri})
        self.assertEqual(res.status_code, 200)
        parsed = urlparse(res.json()["url"])
        qs = parse_qs(parsed.query)
        return qs["state"][0]

    async def test_auth_url_returns_503_when_credentials_missing(self):
        with (
            patch.dict(
                os.environ,
                {"GOOGLE_CLIENT_ID": "", "GOOGLE_CLIENT_SECRET_ID": "", "GOOGLE_CLIENT_SECRET": ""},
                clear=False,
            ),
            patch.object(auth_router.settings, "GOOGLE_CLIENT_ID", ""),
            patch.object(auth_router.settings, "GOOGLE_CLIENT_SECRET_ID", ""),
        ):
            async with _make_client() as client:
                res = await client.get("/api/auth/google/url", params={"redirect_uri": LOCAL_REDIRECT})
            self.assertEqual(res.status_code, 503)

    async def test_auth_url_rejects_untrusted_origin_and_wrong_path(self):
        async with _make_client() as client:
            bad_origin = await client.get(
                "/api/auth/google/url",
                params={"redirect_uri": "https://evil.example/auth/google/callback"},
            )
            self.assertEqual(bad_origin.status_code, 400)

            wrong_path = await client.get(
                "/api/auth/google/url",
                params={"redirect_uri": "http://localhost:8080/wrong"},
            )
            self.assertEqual(wrong_path.status_code, 400)

    async def test_auth_url_succeeds_for_localhost_and_render(self):
        async with _make_client() as client:
            for redirect_uri in (LOCAL_REDIRECT, RENDER_REDIRECT):
                res = await client.get("/api/auth/google/url", params={"redirect_uri": redirect_uri})
                self.assertEqual(res.status_code, 200)
                body = res.json()
                self.assertTrue(body["success"])
                parsed = urlparse(body["url"])
                self.assertEqual(parsed.scheme, "https")
                self.assertEqual(parsed.netloc, "accounts.google.com")
                qs = parse_qs(parsed.query)
                self.assertEqual(qs["client_id"][0], TEST_CLIENT_ID)
                self.assertEqual(qs["redirect_uri"][0], redirect_uri)
                self.assertEqual(qs["response_type"][0], "code")
                self.assertEqual(qs["scope"][0], "openid email profile")
                self.assertTrue(qs["state"][0])
                self.assertNotIn(TEST_CLIENT_SECRET, body["url"])

    async def test_callback_rejects_tampered_expired_and_mismatched_state(self):
        async with _make_client() as client:
            valid_state = await self._get_valid_state(client, LOCAL_REDIRECT)

            # Tampered state signature
            tampered_res = await client.post(
                "/api/auth/google/callback",
                json={
                    "code": "abc",
                    "state": valid_state[:-1] + ("0" if valid_state[-1] != "0" else "1"),
                    "redirect_uri": LOCAL_REDIRECT,
                },
            )
            self.assertEqual(tampered_res.status_code, 400)

            # Mismatched redirect URI
            mismatch_res = await client.post(
                "/api/auth/google/callback",
                json={"code": "abc", "state": valid_state, "redirect_uri": RENDER_REDIRECT},
            )
            self.assertEqual(mismatch_res.status_code, 400)

            # Expired state
            with patch.object(auth_router.time, "time", return_value=time.time() - 3600):
                expired_state = auth_router._create_oauth_state(LOCAL_REDIRECT, TEST_CLIENT_SECRET)
            expired_res = await client.post(
                "/api/auth/google/callback",
                json={"code": "abc", "state": expired_state, "redirect_uri": LOCAL_REDIRECT},
            )
            self.assertEqual(expired_res.status_code, 400)

    async def test_callback_rejects_unverified_google_email(self):
        cm, _ = _mock_outbound_httpx_client(
            token_status=200,
            token_json={"access_token": "google-access-token"},
            userinfo_status=200,
            userinfo_json={"email": "user@example.com", "email_verified": False, "name": "Test User"},
        )
        async with _make_client() as client:
            state = await self._get_valid_state(client, LOCAL_REDIRECT)
            with patch.object(auth_router.httpx, "AsyncClient", return_value=cm):
                res = await client.post(
                    "/api/auth/google/callback",
                    json={"code": "google-code", "state": state, "redirect_uri": LOCAL_REDIRECT},
                )
        self.assertEqual(res.status_code, 400)
        self.assertIn("verify", res.json()["detail"].lower())

    async def test_callback_existing_user_happy_path(self):
        cm, outbound_client = _mock_outbound_httpx_client(
            token_status=200,
            token_json={"access_token": "google-access-token"},
            userinfo_status=200,
            userinfo_json={
                "email": "Existing.User@Example.com",
                "email_verified": True,
                "name": "Existing User",
                "picture": "https://example.com/avatar.png",
            },
        )

        existing_user = SimpleNamespace(
            id="user-123",
            email="existing.user@example.com",
            user_metadata={"full_name": "Existing User", "avatar_url": "https://example.com/old.png"},
        )
        mock_supabase = MagicMock()
        mock_supabase.auth.admin.list_users.return_value = [existing_user]
        mock_supabase.auth.admin.generate_link.return_value = SimpleNamespace(
            properties=SimpleNamespace(hashed_token="hashed-otp-token-existing")
        )

        async with _make_client() as client:
            state = await self._get_valid_state(client, LOCAL_REDIRECT)
            with (
                patch.object(auth_router.httpx, "AsyncClient", return_value=cm),
                patch.object(auth_router, "get_admin_client", return_value=mock_supabase),
            ):
                res = await client.post(
                    "/api/auth/google/callback",
                    json={"code": "google-code-123", "state": state, "redirect_uri": LOCAL_REDIRECT},
                )

        self.assertEqual(res.status_code, 200)
        body = res.json()
        self.assertTrue(body["success"])
        self.assertEqual(body["token_hash"], "hashed-otp-token-existing")
        self.assertEqual(body["verification_type"], "magiclink")
        self.assertEqual(body["email"], "existing.user@example.com")
        self.assertFalse(body["is_new_user"])
        self.assertNotIn(TEST_CLIENT_SECRET, res.text)

        mock_supabase.auth.admin.create_user.assert_not_called()
        mock_supabase.auth.admin.generate_link.assert_called_once_with(
            {"type": "magiclink", "email": "existing.user@example.com"}
        )

        # Confirm code exchange used backend client_id and client_secret
        sent_data = outbound_client.post.call_args.kwargs["data"]
        self.assertEqual(sent_data["client_id"], TEST_CLIENT_ID)
        self.assertEqual(sent_data["client_secret"], TEST_CLIENT_SECRET)
        self.assertEqual(sent_data["code"], "google-code-123")
        self.assertEqual(sent_data["redirect_uri"], LOCAL_REDIRECT)

    async def test_callback_new_user_happy_path(self):
        cm, _ = _mock_outbound_httpx_client(
            token_status=200,
            token_json={"access_token": "google-access-token"},
            userinfo_status=200,
            userinfo_json={
                "email": "new.user@example.com",
                "email_verified": True,
                "name": "New User",
                "picture": "https://example.com/new.png",
            },
        )

        mock_supabase = MagicMock()
        mock_supabase.auth.admin.list_users.return_value = []
        mock_supabase.auth.admin.create_user.return_value = SimpleNamespace(
            user=SimpleNamespace(id="new-user-456")
        )
        mock_supabase.auth.admin.generate_link.return_value = SimpleNamespace(
            properties=SimpleNamespace(hashed_token="hashed-otp-token-new")
        )

        async with _make_client() as client:
            state = await self._get_valid_state(client, LOCAL_REDIRECT)
            with (
                patch.object(auth_router.httpx, "AsyncClient", return_value=cm),
                patch.object(auth_router, "get_admin_client", return_value=mock_supabase),
            ):
                res = await client.post(
                    "/api/auth/google/callback",
                    json={"code": "google-code-456", "state": state, "redirect_uri": LOCAL_REDIRECT},
                )

        self.assertEqual(res.status_code, 200)
        body = res.json()
        self.assertTrue(body["success"])
        self.assertEqual(body["token_hash"], "hashed-otp-token-new")
        self.assertEqual(body["email"], "new.user@example.com")
        self.assertEqual(body["full_name"], "New User")
        self.assertTrue(body["is_new_user"])

        mock_supabase.auth.admin.create_user.assert_called_once_with(
            {
                "email": "new.user@example.com",
                "email_confirm": True,
                "user_metadata": {
                    "full_name": "New User",
                    "avatar_url": "https://example.com/new.png",
                    "provider": "google",
                },
            }
        )
        mock_supabase.table.assert_called_once_with("user_emails")
        mock_supabase.table.return_value.insert.assert_called_once_with(
            {"user_id": "new-user-456", "email": "new.user@example.com"}
        )

    async def test_callback_handles_token_exchange_error_without_leaking_secret(self):
        cm, _ = _mock_outbound_httpx_client(
            token_status=400,
            token_json={
                "error": "invalid_grant",
                "error_description": f"Bad request for {TEST_CLIENT_SECRET}",
            },
        )
        async with _make_client() as client:
            state = await self._get_valid_state(client, LOCAL_REDIRECT)
            with patch.object(auth_router.httpx, "AsyncClient", return_value=cm):
                res = await client.post(
                    "/api/auth/google/callback",
                    json={"code": "bad-code", "state": state, "redirect_uri": LOCAL_REDIRECT},
                )
        self.assertEqual(res.status_code, 400)
        self.assertNotIn(TEST_CLIENT_SECRET, res.text)
        self.assertNotIn("invalid_grant", res.text)


if __name__ == "__main__":
    unittest.main()
