"""
Scheduled Email Digest Runner (executed daily at 6:00 AM IST / 00:30 UTC via GitHub Actions).

Loads active rows from `public.email_digest_preferences`, respects each user's
`email_alerts_enabled` setting and frequency (`daily`, `weekly`, `bi-weekly`, `monthly`,
`quarterly`), builds the digest HTML using the backend email template, and sends it
to the user's account email with any configured CC/BCC recipients.
"""
import asyncio
import os
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Optional

BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from routers.email import _build_digest_email_html  # noqa: E402
from services.email_service import send_email_via_brevo  # noqa: E402
from services.supabase_service import get_admin_client  # noqa: E402

FREQUENCY_LABELS: dict[str, str] = {
    "daily": "Daily",
    "weekly": "Weekly",
    "bi-weekly": "Bi-Weekly",
    "monthly": "Monthly",
    "quarterly": "Quarterly",
}

FREQUENCY_MIN_DAYS: dict[str, int] = {
    "daily": 0,
    "weekly": 7,
    "bi-weekly": 14,
    "monthly": 28,
    "quarterly": 88,
}


def _parse_iso(raw: Any) -> Optional[datetime]:
    if not raw:
        return None
    text = str(raw).strip()
    if not text:
        return None
    if text.endswith("Z"):
        text = text[:-1] + "+00:00"
    try:
        dt = datetime.fromisoformat(text)
        return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)
    except ValueError:
        return None


def _is_due(frequency: str, last_sent_at: Any, now: datetime, force_send: bool) -> bool:
    if force_send:
        return True
    freq = (frequency or "daily").strip().lower()
    min_days = FREQUENCY_MIN_DAYS.get(freq, 0)
    if min_days == 0:
        return True
    last_dt = _parse_iso(last_sent_at)
    if last_dt is None:
        return True
    return (now - last_dt) >= timedelta(days=min_days)


def _compute_stats(applications: list[dict[str, Any]]) -> dict[str, Any]:
    status_counts: dict[str, int] = {}
    for app in applications:
        status = str(app.get("current_status") or "Applied")
        status_counts[status] = status_counts.get(status, 0) + 1
    return {
        "totalApplications": len(applications),
        "statusCounts": status_counts,
    }


async def run_scheduled_digests() -> int:
    force_send = os.getenv("FORCE_SEND", "false").strip().lower() in ("1", "true", "yes")
    now = datetime.now(timezone.utc)

    supabase = get_admin_client()
    prefs_res = (
        supabase.table("email_digest_preferences")
        .select("*")
        .eq("is_active", True)
        .execute()
    )
    prefs = list(prefs_res.data or [])
    print(f"[DigestJob] Found {len(prefs)} active digest preference(s). force_send={force_send}", flush=True)

    sent_count = 0
    skipped_count = 0
    error_count = 0

    for pref in prefs:
        user_id = str(pref.get("user_id") or "").strip()
        frequency = str(pref.get("frequency") or "daily").strip().lower()
        last_sent_at = pref.get("last_sent_at")
        cc_emails = pref.get("cc_emails") if isinstance(pref.get("cc_emails"), list) else []
        bcc_emails = pref.get("bcc_emails") if isinstance(pref.get("bcc_emails"), list) else []

        if not user_id:
            skipped_count += 1
            continue

        if not _is_due(frequency, last_sent_at, now, force_send):
            skipped_count += 1
            print(f"[DigestJob] Skipping user={user_id} (frequency={frequency} not due yet).", flush=True)
            continue

        try:
            user_res = supabase.auth.admin.get_user_by_id(user_id)
            user_obj = getattr(user_res, "user", user_res)
            email = str(getattr(user_obj, "email", "") or "").strip()
            meta = getattr(user_obj, "user_metadata", None) or {}
            if not email:
                skipped_count += 1
                continue
            if isinstance(meta, dict) and meta.get("email_alerts_enabled") is False:
                skipped_count += 1
                print(f"[DigestJob] Skipping user={user_id} (email_alerts_enabled=False).", flush=True)
                continue

            apps_res = (
                supabase.table("applications")
                .select("id, job_title, current_status, applied_date, name, companies (name)")
                .eq("user_id", user_id)
                .order("applied_date", desc=True)
                .execute()
            )
            apps = list(apps_res.data or [])
            stats = _compute_stats(apps)
            label = FREQUENCY_LABELS.get(frequency, "Scheduled")
            html_content = _build_digest_email_html(
                frequency=label,
                stats=stats,
                recent_apps=apps[:10],
            )
            recipient_name = str(meta.get("full_name") or meta.get("name") or "User") if isinstance(meta, dict) else "User"

            result = await send_email_via_brevo(
                to_email=email,
                to_name=recipient_name,
                subject=f"Your {label} Interview Vault Digest",
                html_content=html_content,
                cc_emails=cc_emails,
                bcc_emails=bcc_emails,
            )
            sent_count += 1
            print(
                f"[DigestJob] Sent digest to user={user_id} via {result.get('provider', 'unknown')} "
                f"(cc={len(cc_emails)}, bcc={len(bcc_emails)}).",
                flush=True,
            )

            try:
                supabase.table("email_digest_preferences").update(
                    {"last_sent_at": now.isoformat()}
                ).eq("user_id", user_id).execute()
            except Exception as upd_exc:
                print(
                    f"[DigestJob] Warning: could not update last_sent_at ({type(upd_exc).__name__}).",
                    flush=True,
                )
        except Exception as exc:
            error_count += 1
            print(f"[DigestJob] Failed for user={user_id}: {type(exc).__name__}: {exc}", flush=True)

    print(
        f"[DigestJob] Completed: sent={sent_count}, skipped={skipped_count}, errors={error_count}",
        flush=True,
    )
    return 1 if error_count > 0 and sent_count == 0 else 0


if __name__ == "__main__":
    raise SystemExit(asyncio.run(run_scheduled_digests()))
