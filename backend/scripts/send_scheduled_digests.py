"""
Scheduled Email Digest Runner (executed via off-peak 10-minute GitHub Actions cron AND
the backend 60-second precision background loop).

Key guarantees:
1. Generous delay catch-up window (-2 min early to +120 min late) so GitHub Actions cron
   jitter/queue delays never cause a user's scheduled slot to be missed.
2. Atomic optimistic slot claim in Supabase (`last_sent_at` compare-and-swap + `sent_slot_keys`)
   so concurrent ticks from the live backend and GitHub Actions never send duplicate emails.
3. Manual `FORCE_SEND=true` runs are non-destructive: they send immediately without overwriting
   `last_sent_at` or polluting `sent_slot_keys` with ad-hoc minute keys.
4. Supports multiple daily time slots (`scheduled_times`), any IANA timezone (`timezone`),
   frequency windows (`daily`, `weekly`, `bi-weekly`, `monthly`, `quarterly`), optional CC/BCC,
   and respects each user's Account Settings `email_alerts_enabled` toggle.
"""
import asyncio
import os
import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Optional
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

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

# Allow firing up to 2 min early or catching up up to 120 min late (handles GitHub cron delays)
EARLY_TOLERANCE_MINUTES = 2
CATCHUP_WINDOW_MINUTES = 120
MAX_STORED_SLOT_KEYS = 40

TIMEZONE_ALIASES: dict[str, str] = {
    "Asia/Calcutta": "Asia/Kolkata",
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


def _resolve_timezone(tz_name: Any) -> ZoneInfo:
    raw = str(tz_name or "Asia/Kolkata").strip()
    normalized = TIMEZONE_ALIASES.get(raw, raw)
    try:
        return ZoneInfo(normalized)
    except (ZoneInfoNotFoundError, ValueError, KeyError):
        return ZoneInfo("UTC")


def _extract_time_slots(pref: dict[str, Any]) -> list[str]:
    """Return sorted unique HH:MM slots from scheduled_times (falling back to scheduled_time)."""
    raw_list = pref.get("scheduled_times")
    candidates: list[str] = []
    if isinstance(raw_list, list) and raw_list:
        candidates = [str(item).strip() for item in raw_list if str(item or "").strip()]
    elif pref.get("scheduled_time"):
        candidates = [str(pref["scheduled_time"]).strip()]
    else:
        candidates = ["06:00:00"]

    seen: set[str] = set()
    slots: list[str] = []
    for raw in candidates:
        parts = raw.split(":")
        if len(parts) < 2:
            continue
        try:
            h = int(parts[0])
            m = int(parts[1])
        except ValueError:
            continue
        if not (0 <= h <= 23 and 0 <= m <= 59):
            continue
        hhmm = f"{h:02d}:{m:02d}"
        if hhmm not in seen:
            seen.add(hhmm)
            slots.append(hhmm)

    slots.sort()
    return slots or ["06:00"]


def _find_due_slot_key(
    pref: dict[str, Any],
    now_utc: datetime,
    force_send: bool,
) -> Optional[str]:
    """
    Determine if any configured local time slot is due within [-EARLY_TOLERANCE_MINUTES,
    +CATCHUP_WINDOW_MINUTES] for the user's configured timezone and frequency.
    Returns the slot key `YYYY-MM-DD@HH:MM` to send, or None if not due.
    """
    tz = _resolve_timezone(pref.get("timezone"))
    local_now = now_utc.astimezone(tz)
    date_str = local_now.date().isoformat()
    slots = _extract_time_slots(pref)

    if force_send:
        return f"{date_str}@{local_now.strftime('%H:%M')}:manual"

    existing_keys = {
        str(k).strip()
        for k in (pref.get("sent_slot_keys") or [])
        if str(k or "").strip()
    }

    frequency = str(pref.get("frequency") or "daily").strip().lower()
    min_days = FREQUENCY_MIN_DAYS.get(frequency, 0)
    last_dt = _parse_iso(pref.get("last_sent_at"))

    # For multi-day frequencies, ensure we are on a due day (unless another slot on the SAME
    # local day still needs to be sent after the first slot already fired today).
    same_day_already_started = any(k.startswith(f"{date_str}@") for k in existing_keys)
    if min_days > 0 and last_dt is not None and not same_day_already_started:
        local_last = last_dt.astimezone(tz)
        if (local_now.date() - local_last.date()).days < min_days:
            return None

    current_minutes = local_now.hour * 60 + local_now.minute
    for slot in slots:
        slot_key = f"{date_str}@{slot}"
        if slot_key in existing_keys:
            continue
        sh, sm = (int(p) for p in slot.split(":"))
        slot_minutes = sh * 60 + sm
        delta = current_minutes - slot_minutes
        if -EARLY_TOLERANCE_MINUTES <= delta <= CATCHUP_WINDOW_MINUTES:
            return slot_key

    return None


def _compute_stats(applications: list[dict[str, Any]]) -> dict[str, Any]:
    status_counts: dict[str, int] = {}
    for app in applications:
        status = str(app.get("current_status") or "Applied")
        status_counts[status] = status_counts.get(status, 0) + 1
    return {
        "totalApplications": len(applications),
        "statusCounts": status_counts,
    }


def _claim_slot(
    supabase: Any,
    user_id: str,
    prev_last_sent_at: Any,
    prev_slot_keys: list[str],
    due_slot_key: str,
    now_iso: str,
) -> tuple[bool, bool]:
    """
    Optimistically claim a due slot in Supabase before sending so concurrent workers
    (backend loop + GitHub Actions) never send duplicate emails.

    Returns (claimed, used_slot_keys_column).
    """
    updated_keys = (prev_slot_keys + [due_slot_key])[-MAX_STORED_SLOT_KEYS:]
    try:
        query = (
            supabase.table("email_digest_preferences")
            .update({"last_sent_at": now_iso, "sent_slot_keys": updated_keys})
            .eq("user_id", user_id)
        )
        if prev_last_sent_at is None:
            query = query.is_("last_sent_at", "null")
        else:
            query = query.eq("last_sent_at", prev_last_sent_at)
        res = query.execute()
        return (bool(res.data), True)
    except Exception:
        # Fallback if sent_slot_keys migration column isn't present yet
        try:
            query = (
                supabase.table("email_digest_preferences")
                .update({"last_sent_at": now_iso})
                .eq("user_id", user_id)
            )
            if prev_last_sent_at is None:
                query = query.is_("last_sent_at", "null")
            else:
                query = query.eq("last_sent_at", prev_last_sent_at)
            res = query.execute()
            return (bool(res.data), False)
        except Exception as exc:
            print(f"[DigestJob] Slot claim failed for user={user_id}: {type(exc).__name__}", flush=True)
            return (False, False)


def _rollback_slot_claim(
    supabase: Any,
    user_id: str,
    prev_last_sent_at: Any,
    prev_slot_keys: list[str],
    used_slot_keys_column: bool,
) -> None:
    """Release a claimed slot if sending failed so the next tick retries cleanly."""
    payload: dict[str, Any] = {"last_sent_at": prev_last_sent_at}
    if used_slot_keys_column:
        payload["sent_slot_keys"] = prev_slot_keys
    try:
        supabase.table("email_digest_preferences").update(payload).eq("user_id", user_id).execute()
    except Exception as exc:
        print(f"[DigestJob] Warning: failed to roll back slot claim ({type(exc).__name__})", flush=True)


async def run_scheduled_digests(
    force_send: Optional[bool] = None,
    quiet_when_idle: bool = False,
) -> int:
    if force_send is None:
        force_send = os.getenv("FORCE_SEND", "false").strip().lower() in ("1", "true", "yes")
    now = datetime.now(timezone.utc)
    now_iso = now.isoformat()

    supabase = get_admin_client()
    prefs_res = (
        supabase.table("email_digest_preferences")
        .select("*")
        .eq("is_active", True)
        .execute()
    )
    prefs = list(prefs_res.data or [])
    if not quiet_when_idle:
        print(
            f"[DigestJob] Found {len(prefs)} active digest preference(s). "
            f"now_utc={now_iso} force_send={force_send}",
            flush=True,
        )

    sent_count = 0
    skipped_count = 0
    error_count = 0

    for pref in prefs:
        user_id = str(pref.get("user_id") or "").strip()
        frequency = str(pref.get("frequency") or "daily").strip().lower()
        tz_raw = str(pref.get("timezone") or "Asia/Kolkata")
        local_now_str = now.astimezone(_resolve_timezone(tz_raw)).strftime("%Y-%m-%d %H:%M")
        slots = _extract_time_slots(pref)
        cc_emails = pref.get("cc_emails") if isinstance(pref.get("cc_emails"), list) else []
        bcc_emails = pref.get("bcc_emails") if isinstance(pref.get("bcc_emails"), list) else []
        prev_last_sent_at = pref.get("last_sent_at")
        prev_slot_keys = [
            str(k).strip()
            for k in (pref.get("sent_slot_keys") or [])
            if str(k or "").strip()
        ]

        if not user_id:
            skipped_count += 1
            continue

        due_slot_key = _find_due_slot_key(pref, now, force_send)
        if not due_slot_key:
            skipped_count += 1
            if not quiet_when_idle:
                print(
                    f"[DigestJob] Skip user={user_id[:8]}… reason=no_slot_in_window "
                    f"tz={tz_raw} local_now={local_now_str} slots={slots}",
                    flush=True,
                )
            continue

        claimed = False
        used_slot_keys_col = False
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
                if not quiet_when_idle:
                    print(
                        f"[DigestJob] Skip user={user_id[:8]}… reason=email_alerts_disabled",
                        flush=True,
                    )
                continue

            # For scheduled runs, atomically claim the slot BEFORE sending to guarantee zero duplicates
            if not force_send:
                claimed, used_slot_keys_col = _claim_slot(
                    supabase=supabase,
                    user_id=user_id,
                    prev_last_sent_at=prev_last_sent_at,
                    prev_slot_keys=prev_slot_keys,
                    due_slot_key=due_slot_key,
                    now_iso=now_iso,
                )
                if not claimed:
                    skipped_count += 1
                    if not quiet_when_idle:
                        print(
                            f"[DigestJob] Skip user={user_id[:8]}… reason=already_claimed slot={due_slot_key}",
                            flush=True,
                        )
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
            recipient_name = (
                str(meta.get("full_name") or meta.get("name") or "User")
                if isinstance(meta, dict)
                else "User"
            )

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
                f"[DigestJob] Sent user={user_id[:8]}… slot={due_slot_key} "
                f"tz={tz_raw} local_now={local_now_str} force={force_send} "
                f"via={result.get('provider', 'unknown')} (cc={len(cc_emails)}, bcc={len(bcc_emails)})",
                flush=True,
            )
        except Exception as exc:
            error_count += 1
            if claimed:
                _rollback_slot_claim(
                    supabase=supabase,
                    user_id=user_id,
                    prev_last_sent_at=prev_last_sent_at,
                    prev_slot_keys=prev_slot_keys,
                    used_slot_keys_column=used_slot_keys_col,
                )
            print(
                f"[DigestJob] Failed user={user_id[:8]}… slot={due_slot_key}: "
                f"{type(exc).__name__}: {exc}",
                flush=True,
            )

    if not quiet_when_idle or sent_count > 0 or error_count > 0:
        print(
            f"[DigestJob] Completed: sent={sent_count}, skipped={skipped_count}, errors={error_count}",
            flush=True,
        )
    return 1 if error_count > 0 and sent_count == 0 else 0


if __name__ == "__main__":
    raise SystemExit(asyncio.run(run_scheduled_digests()))
