"""
Unit tests for Gmail SMTP primary + automatic Brevo API fallback in email_service.
All SMTP and HTTP calls are mocked (zero live network traffic).
"""
import os
import smtplib
import sys
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

import httpx
from fastapi import FastAPI

BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from routers import email as email_router  # noqa: E402
from services import email_service  # noqa: E402


def _mock_brevo_httpx(message_id: str = "<brevo-msg-123>"):
    mock_resp = MagicMock()
    mock_resp.raise_for_status = MagicMock()
    mock_resp.json.return_value = {"messageId": message_id}

    mock_client = MagicMock()
    mock_client.post = AsyncMock(return_value=mock_resp)

    cm = MagicMock()
    cm.__aenter__ = AsyncMock(return_value=mock_client)
    cm.__aexit__ = AsyncMock(return_value=False)
    return cm, mock_client


class TestEmailServiceTransport(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        email_service._reset_smtp_circuit_breaker()

    def tearDown(self):
        email_service._reset_smtp_circuit_breaker()

    async def test_gmail_smtp_primary_succeeds_and_strips_app_password_spaces(self):
        mock_server = MagicMock()
        smtp_cm = MagicMock()
        smtp_cm.__enter__ = MagicMock(return_value=mock_server)
        smtp_cm.__exit__ = MagicMock(return_value=False)

        with (
            patch.dict(
                os.environ,
                {
                    "SMTP_USER": "sender@gmail.com",
                    "SMTP_PASS": "abcd efgh ijkl mnop",
                    "BREVO_API_KEY": "test-brevo-key",
                },
                clear=False,
            ),
            patch.object(email_service.smtplib, "SMTP_SSL", return_value=smtp_cm) as smtp_cls,
            patch.object(email_service.httpx, "AsyncClient") as httpx_cls,
        ):
            result = await email_service.send_email_via_brevo(
                to_email="user@example.com",
                to_name="Test User",
                subject="Login Alert",
                html_content="<p>Hello</p>",
            )

        self.assertTrue(result["success"])
        self.assertEqual(result["provider"], "gmail_smtp")
        self.assertTrue(result["messageId"])
        smtp_cls.assert_called_once()
        mock_server.login.assert_called_once_with("sender@gmail.com", "abcdefghijklmnop")
        mock_server.send_message.assert_called_once()
        httpx_cls.assert_not_called()

    async def test_falls_back_to_brevo_on_smtp_auth_error(self):
        mock_server = MagicMock()
        mock_server.login.side_effect = smtplib.SMTPAuthenticationError(535, b"bad auth")
        smtp_cm = MagicMock()
        smtp_cm.__enter__ = MagicMock(return_value=mock_server)
        smtp_cm.__exit__ = MagicMock(return_value=False)

        brevo_cm, brevo_client = _mock_brevo_httpx("<brevo-auth-fallback>")

        with (
            patch.dict(
                os.environ,
                {
                    "SMTP_USER": "sender@gmail.com",
                    "SMTP_PASS": "wrong pass word here",
                    "BREVO_API_KEY": "test-brevo-key",
                },
                clear=False,
            ),
            patch.object(email_service.smtplib, "SMTP_SSL", return_value=smtp_cm),
            patch.object(email_service.httpx, "AsyncClient", return_value=brevo_cm),
        ):
            result = await email_service.send_email_via_brevo(
                to_email="user@example.com",
                to_name="Test User",
                subject="Login Alert",
                html_content="<p>Hello</p>",
            )

        self.assertTrue(result["success"])
        self.assertEqual(result["provider"], "brevo")
        self.assertEqual(result["messageId"], "<brevo-auth-fallback>")
        self.assertEqual(email_service._smtp_unreachable_until, 0.0)
        sent_json = brevo_client.post.call_args.kwargs["json"]
        self.assertEqual(sent_json["replyTo"]["email"], "sender@gmail.com")

    async def test_circuit_breaker_trips_on_network_timeout_and_skips_next_smtp_attempt(self):
        brevo_cm, _ = _mock_brevo_httpx("<brevo-timeout-fallback>")

        with (
            patch.dict(
                os.environ,
                {
                    "SMTP_USER": "sender@gmail.com",
                    "SMTP_PASS": "abcd efgh ijkl mnop",
                    "BREVO_API_KEY": "test-brevo-key",
                },
                clear=False,
            ),
            patch.object(
                email_service.smtplib,
                "SMTP_SSL",
                side_effect=TimeoutError("SMTP timed out"),
            ) as smtp_cls,
            patch.object(email_service.httpx, "AsyncClient", return_value=brevo_cm),
        ):
            first = await email_service.send_email_via_brevo(
                to_email="user@example.com",
                to_name="Test User",
                subject="First Alert",
                html_content="<p>1</p>",
            )
            second = await email_service.send_email_via_brevo(
                to_email="user@example.com",
                to_name="Test User",
                subject="Second Alert",
                html_content="<p>2</p>",
            )

        self.assertEqual(first["provider"], "brevo")
        self.assertEqual(second["provider"], "brevo")
        self.assertGreater(email_service._smtp_unreachable_until, 0.0)
        self.assertEqual(smtp_cls.call_count, 1)

    async def test_uses_brevo_directly_when_smtp_pass_missing(self):
        brevo_cm, _ = _mock_brevo_httpx("<brevo-direct>")

        with (
            patch.dict(
                os.environ,
                {
                    "SMTP_USER": "sender@gmail.com",
                    "SMTP_PASS": "",
                    "BREVO_API_KEY": "test-brevo-key",
                },
                clear=False,
            ),
            patch.object(email_service.smtplib, "SMTP_SSL") as smtp_cls,
            patch.object(email_service.httpx, "AsyncClient", return_value=brevo_cm),
        ):
            result = await email_service.send_email_via_brevo(
                to_email="user@example.com",
                to_name="Test User",
                subject="Login Alert",
                html_content="<p>Hello</p>",
            )

        self.assertTrue(result["success"])
        self.assertEqual(result["provider"], "brevo")
        self.assertEqual(result["messageId"], "<brevo-direct>")
        smtp_cls.assert_not_called()

    async def test_raises_when_no_provider_configured(self):
        with (
            patch.dict(
                os.environ,
                {
                    "SMTP_USER": "",
                    "SMTP_PASS": "",
                    "BREVO_API_KEY": "",
                },
                clear=False,
            ),
            self.assertRaises(ValueError),
        ):
            await email_service.send_email_via_brevo(
                to_email="user@example.com",
                to_name="Test User",
                subject="Login Alert",
                html_content="<p>Hello</p>",
            )


def _make_email_client() -> httpx.AsyncClient:
    app = FastAPI()
    app.include_router(email_router.router, prefix="/api")
    return httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app),
        base_url="http://test",
    )


class TestEmailAlertsToggleEnforcement(unittest.IsolatedAsyncioTestCase):
    def _mock_supabase_with_user(self, user_metadata: dict, user_id: str = "u-1", email: str = "user@example.com"):
        user = SimpleNamespace(id=user_id, email=email, user_metadata=user_metadata)
        sb = MagicMock()
        sb.auth.admin.list_users.return_value = [user]
        sb.auth.admin.get_user_by_id.return_value = SimpleNamespace(user=user)
        return sb

    async def test_signin_email_sends_by_default_when_setting_unset(self):
        mock_sb = self._mock_supabase_with_user(user_metadata={})
        mock_send = AsyncMock(return_value={"success": True, "messageId": "<m1>", "provider": "gmail_smtp"})
        with (
            patch.object(email_router, "get_admin_client", return_value=mock_sb),
            patch.object(email_router, "send_email_via_brevo", mock_send),
        ):
            async with _make_email_client() as client:
                res = await client.post("/api/send-signin-email", json={"email": "user@example.com", "fullName": "User"})
        self.assertEqual(res.status_code, 200)
        self.assertTrue(res.json()["success"])
        self.assertFalse(res.json().get("skipped", False))
        mock_send.assert_awaited_once()

    async def test_signin_email_skipped_when_email_alerts_disabled(self):
        mock_sb = self._mock_supabase_with_user(user_metadata={"email_alerts_enabled": False})
        mock_send = AsyncMock()
        with (
            patch.object(email_router, "get_admin_client", return_value=mock_sb),
            patch.object(email_router, "send_email_via_brevo", mock_send),
        ):
            async with _make_email_client() as client:
                res = await client.post("/api/send-signin-email", json={"email": "user@example.com", "fullName": "User"})
        self.assertEqual(res.status_code, 200)
        body = res.json()
        self.assertTrue(body["success"])
        self.assertTrue(body["skipped"])
        self.assertEqual(body["reason"], "email_alerts_disabled")
        mock_send.assert_not_awaited()

    async def test_signup_email_skipped_when_email_alerts_disabled(self):
        mock_sb = self._mock_supabase_with_user(user_metadata={"email_alerts_enabled": False})
        mock_send = AsyncMock()
        with (
            patch.object(email_router, "get_admin_client", return_value=mock_sb),
            patch.object(email_router, "send_email_via_brevo", mock_send),
        ):
            async with _make_email_client() as client:
                res = await client.post("/api/send-signup-email", json={"email": "user@example.com", "fullName": "User"})
        self.assertEqual(res.status_code, 200)
        body = res.json()
        self.assertTrue(body["success"])
        self.assertTrue(body["skipped"])
        mock_send.assert_not_awaited()

    async def test_digest_email_skipped_when_email_alerts_disabled_by_user_id(self):
        mock_sb = self._mock_supabase_with_user(
            user_metadata={"email_alerts_enabled": False},
            user_id="digest-user-99",
            email="user@example.com",
        )
        mock_send = AsyncMock()
        with (
            patch.object(email_router, "get_admin_client", return_value=mock_sb),
            patch.object(email_router, "send_email_via_brevo", mock_send),
        ):
            async with _make_email_client() as client:
                res = await client.post(
                    "/api/send-digest-email",
                    json={"email": "user@example.com", "userId": "digest-user-99", "frequency": "weekly"},
                )
        self.assertEqual(res.status_code, 200)
        body = res.json()
        self.assertTrue(body["success"])
        self.assertTrue(body["skipped"])
        mock_sb.auth.admin.get_user_by_id.assert_called_once_with("digest-user-99")
        mock_send.assert_not_awaited()

    async def test_otp_email_blocked_when_email_alerts_disabled(self):
        mock_sb = self._mock_supabase_with_user(user_metadata={"email_alerts_enabled": False})
        mock_send = AsyncMock()
        with (
            patch.object(email_router, "get_admin_client", return_value=mock_sb),
            patch.object(email_router, "send_email_via_brevo", mock_send),
        ):
            async with _make_email_client() as client:
                res = await client.post("/api/send-otp-email", json={"email": "user@example.com"})
        self.assertEqual(res.status_code, 403)
        self.assertIn("Email alerts", res.json()["detail"])
        mock_send.assert_not_awaited()

    async def test_support_email_requires_auth(self):
        async with _make_email_client() as client:
            res = await client.post(
                "/api/send-support-email",
                json={"query": "Need help", "description": "Details here"},
            )
        self.assertEqual(res.status_code, 401)

    async def test_support_email_forwards_to_support_inbox_with_required_fields(self):
        mock_send = AsyncMock(
            return_value={"success": True, "messageId": "<sup-1>", "provider": "gmail_smtp"}
        )
        with (
            patch.object(
                email_router,
                "require_authenticated_user",
                return_value=("u-123", "dheeraj@example.com", "tok-123"),
            ),
            patch.object(email_router, "send_email_via_brevo", mock_send),
        ):
            async with _make_email_client() as client:
                res = await client.post(
                    "/api/send-support-email",
                    headers={"Authorization": "Bearer tok-123"},
                    json={
                        "userName": "Dheeraj Kumar",
                        "userEmail": "dheeraj@example.com",
                        "query": "Restore button issue",
                        "description": "Line 1\nLine 2 <script>alert(1)</script>",
                        "sentTime": "Dec 24, 2026, 10:01:00 AM (Asia/Kolkata)",
                    },
                )

        self.assertEqual(res.status_code, 200)
        body = res.json()
        self.assertTrue(body["success"])
        self.assertEqual(body["to"], "interviewvault.2026@gmail.com")

        mock_send.assert_awaited_once()
        kwargs = mock_send.await_args.kwargs
        self.assertEqual(kwargs["to_email"], "interviewvault.2026@gmail.com")
        self.assertEqual(kwargs["reply_to_email"], "dheeraj@example.com")
        self.assertEqual(kwargs["reply_to_name"], "Dheeraj Kumar")
        html_body = kwargs["html_content"]
        self.assertIn("User Name", html_body)
        self.assertIn("Dheeraj Kumar", html_body)
        self.assertIn("Query", html_body)
        self.assertIn("Restore button issue", html_body)
        self.assertIn("Description", html_body)
        self.assertIn("Line 1<br>Line 2 &lt;script&gt;alert(1)&lt;/script&gt;", html_body)
        self.assertIn("Query Sent Time", html_body)
        self.assertIn("Dec 24, 2026, 10:01:00 AM (Asia/Kolkata)", html_body)

    async def test_digest_email_forwards_cc_and_bcc(self):
        mock_sb = self._mock_supabase_with_user(user_metadata={"email_alerts_enabled": True})
        mock_send = AsyncMock(
            return_value={"success": True, "messageId": "<dig-1>", "provider": "gmail_smtp"}
        )
        with (
            patch.object(email_router, "get_admin_client", return_value=mock_sb),
            patch.object(email_router, "send_email_via_brevo", mock_send),
        ):
            async with _make_email_client() as client:
                res = await client.post(
                    "/api/send-digest-email",
                    json={
                        "email": "user@example.com",
                        "frequency": "daily",
                        "ccEmails": ["cc1@example.com", "cc2@example.com"],
                        "bccEmails": ["bcc1@example.com"],
                    },
                )
        self.assertEqual(res.status_code, 200)
        kwargs = mock_send.await_args.kwargs
        self.assertEqual(kwargs["cc_emails"], ["cc1@example.com", "cc2@example.com"])
        self.assertEqual(kwargs["bcc_emails"], ["bcc1@example.com"])

    async def test_brevo_transport_includes_cc_and_bcc_arrays(self):
        brevo_cm, brevo_client = _mock_brevo_httpx("<brevo-cc-bcc>")
        with (
            patch.dict(
                os.environ,
                {"SMTP_USER": "sender@gmail.com", "SMTP_PASS": "", "BREVO_API_KEY": "test-key"},
                clear=False,
            ),
            patch.object(email_service.httpx, "AsyncClient", return_value=brevo_cm),
        ):
            result = await email_service.send_email_via_brevo(
                to_email="user@example.com",
                to_name="Test User",
                subject="Digest",
                html_content="<p>Hi</p>",
                cc_emails=["cc@example.com", "CC@example.com"],
                bcc_emails=["bcc@example.com"],
            )
        self.assertTrue(result["success"])
        sent_json = brevo_client.post.call_args.kwargs["json"]
        self.assertEqual(sent_json["cc"], [{"email": "cc@example.com"}])
        self.assertEqual(sent_json["bcc"], [{"email": "bcc@example.com"}])

    async def test_gmail_smtp_sets_multiple_cc_and_bcc_headers(self):
        mock_server = MagicMock()
        smtp_cm = MagicMock()
        smtp_cm.__enter__ = MagicMock(return_value=mock_server)
        smtp_cm.__exit__ = MagicMock(return_value=False)

        with (
            patch.dict(
                os.environ,
                {"SMTP_USER": "sender@gmail.com", "SMTP_PASS": "abcd efgh ijkl mnop", "BREVO_API_KEY": ""},
                clear=False,
            ),
            patch.object(email_service.smtplib, "SMTP_SSL", return_value=smtp_cm),
        ):
            result = await email_service.send_email_via_brevo(
                to_email="owner@example.com",
                to_name="Owner",
                subject="Digest",
                html_content="<p>Summary</p>",
                cc_emails=["cc1@example.com", "cc2@example.com", "CC1@example.com"],
                bcc_emails=["bcc1@example.com", "bcc2@example.com"],
            )

        self.assertTrue(result["success"])
        self.assertEqual(result["provider"], "gmail_smtp")
        sent_msg = mock_server.send_message.call_args.args[0]
        self.assertEqual(sent_msg["Cc"], "cc1@example.com, cc2@example.com")
        self.assertEqual(sent_msg["Bcc"], "bcc1@example.com, bcc2@example.com")


class TestScheduledDigestSlotsAndTimezones(unittest.TestCase):
    def test_ist_multiple_slots_and_deduplication(self):
        from datetime import datetime, timezone
        from scripts import send_scheduled_digests as digest_script

        pref = {
            "frequency": "daily",
            "timezone": "Asia/Kolkata",
            "scheduled_times": ["06:00:00", "18:30:00"],
            "sent_slot_keys": [],
            "last_sent_at": None,
        }
        # 00:35 UTC == 06:05 AM IST -> matches 06:00 slot
        morning_utc = datetime(2026, 12, 24, 0, 35, tzinfo=timezone.utc)
        self.assertEqual(
            digest_script._find_due_slot_key(pref, morning_utc, force_send=False),
            "2026-12-24@06:00",
        )
        # Already sent -> skipped
        pref["sent_slot_keys"] = ["2026-12-24@06:00"]
        self.assertIsNone(
            digest_script._find_due_slot_key(pref, morning_utc, force_send=False)
        )
        # 13:05 UTC == 18:35 IST -> matches second slot on the same day
        evening_utc = datetime(2026, 12, 24, 13, 5, tzinfo=timezone.utc)
        self.assertEqual(
            digest_script._find_due_slot_key(pref, evening_utc, force_send=False),
            "2026-12-24@18:30",
        )

    def test_new_york_timezone_slot_matching(self):
        from datetime import datetime, timezone
        from scripts import send_scheduled_digests as digest_script

        pref = {
            "frequency": "weekly",
            "timezone": "America/New_York",
            "scheduled_times": ["09:00:00"],
            "sent_slot_keys": [],
            "last_sent_at": "2026-12-10T14:00:00+00:00",
        }
        # 14:10 UTC == 09:10 EST on 2026-12-24 -> due
        due_utc = datetime(2026, 12, 24, 14, 10, tzinfo=timezone.utc)
        self.assertEqual(
            digest_script._find_due_slot_key(pref, due_utc, force_send=False),
            "2026-12-24@09:00",
        )
        # Wrong hour -> not due
        off_utc = datetime(2026, 12, 24, 16, 10, tzinfo=timezone.utc)
        self.assertIsNone(
            digest_script._find_due_slot_key(pref, off_utc, force_send=False)
        )

    def test_delayed_github_cron_and_early_tolerance(self):
        from datetime import datetime, timezone
        from scripts import send_scheduled_digests as digest_script

        pref = {
            "frequency": "daily",
            "timezone": "Asia/Calcutta",
            "scheduled_times": ["06:00:00", "15:00:00"],
            "sent_slot_keys": [],
            "last_sent_at": None,
        }
        # Delayed +45 min (15:45 IST == 10:15 UTC) still catches the 15:00 slot
        delayed_utc = datetime(2026, 12, 24, 10, 15, tzinfo=timezone.utc)
        self.assertEqual(
            digest_script._find_due_slot_key(pref, delayed_utc, force_send=False),
            "2026-12-24@15:00",
        )
        # Early -1 min (14:59 IST == 09:29 UTC) also matches 15:00 slot
        early_utc = datetime(2026, 12, 24, 9, 29, tzinfo=timezone.utc)
        self.assertEqual(
            digest_script._find_due_slot_key(pref, early_utc, force_send=False),
            "2026-12-24@15:00",
        )
        # Already sent 15:00 slot -> never re-sent; 06:00 (>120 min ago) is NOT fired
        pref["sent_slot_keys"] = ["2026-12-24@15:00"]
        self.assertIsNone(
            digest_script._find_due_slot_key(pref, delayed_utc, force_send=False)
        )
        # Past 120-min catchup window (17:05 IST == 11:35 UTC) -> not fired
        too_late_utc = datetime(2026, 12, 24, 11, 35, tzinfo=timezone.utc)
        pref["sent_slot_keys"] = []
        self.assertIsNone(
            digest_script._find_due_slot_key(pref, too_late_utc, force_send=False)
        )

    def test_manual_force_send_uses_non_polluting_slot_key(self):
        from datetime import datetime, timezone
        from scripts import send_scheduled_digests as digest_script

        pref = {
            "frequency": "daily",
            "timezone": "Asia/Kolkata",
            "scheduled_times": ["15:00:00"],
            "sent_slot_keys": [],
            "last_sent_at": None,
        }
        now_utc = datetime(2026, 12, 24, 9, 37, tzinfo=timezone.utc)
        key = digest_script._find_due_slot_key(pref, now_utc, force_send=True)
        self.assertEqual(key, "2026-12-24@15:07:manual")


if __name__ == "__main__":
    unittest.main()
