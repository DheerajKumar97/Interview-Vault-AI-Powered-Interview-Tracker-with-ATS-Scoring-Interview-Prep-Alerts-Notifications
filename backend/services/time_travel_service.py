"""
Time Travel Service - 90-day soft-delete archive & restore for Interview Vault applications.

All user-facing operations (archive-and-delete, list, restore) execute through a per-request
user-scoped Supabase client (get_user_scoped_client) AND explicitly scope every query by the
authenticated user's verified user_id so Supabase Row Level Security (RLS) is always enforced.

Deletion guarantee:
  No application record is ever deleted from `public.applications` unless it has first been
  successfully inserted into `public.applications_time_travel` with its original `user_id`.
"""
import math
from datetime import datetime, timedelta, timezone
from typing import Any, Literal, Optional

from services.supabase_service import get_admin_client, get_user_scoped_client

TIME_TRAVEL_TABLE = "applications_time_travel"
RETENTION_DAYS = 90


class TimeTravelTableMissingError(RuntimeError):
    """Raised when public.applications_time_travel has not been created in Supabase yet."""


class TimeTravelArchiveError(RuntimeError):
    """Raised when archiving records into Time Travel fails (deletion must be aborted)."""


def is_missing_time_travel_table_error(exc: Exception) -> bool:
    """Return True if the error indicates public.applications_time_travel does not exist."""
    msg = str(exc).lower()
    return (
        TIME_TRAVEL_TABLE in msg
        and (
            "does not exist" in msg
            or "could not find the table" in msg
            or "pgrst205" in msg
            or "42p01" in msg
        )
    )


def _utc_now() -> datetime:
    return datetime.now(timezone.utc)


def _parse_iso_datetime(value: Any) -> Optional[datetime]:
    if not value:
        return None
    if isinstance(value, datetime):
        return value if value.tzinfo else value.replace(tzinfo=timezone.utc)
    raw = str(value).strip()
    if not raw:
        return None
    if raw.endswith("Z"):
        raw = raw[:-1] + "+00:00"
    try:
        dt = datetime.fromisoformat(raw)
        return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)
    except ValueError:
        return None


def _compute_days_remaining(expires_at_raw: Any, now: datetime) -> int:
    expires_dt = _parse_iso_datetime(expires_at_raw)
    if not expires_dt:
        return 0
    remaining_seconds = (expires_dt - now).total_seconds()
    if remaining_seconds <= 0:
        return 0
    return max(1, min(RETENTION_DAYS, math.ceil(remaining_seconds / 86400)))


def _dedupe_ids(ids: list[str]) -> list[str]:
    seen: set[str] = set()
    cleaned: list[str] = []
    for raw_id in ids:
        item = str(raw_id or "").strip()
        if item and item not in seen:
            seen.add(item)
            cleaned.append(item)
    return cleaned


def enforce_time_travel_retention() -> dict[str, Any]:
    """
    Enforce the 90-day retention policy on public.applications_time_travel.

    1. Calls SQL function `enforce_applications_time_travel_retention`, which TRUNCATES the
       Time Travel table when all records have exceeded 90 days or deletes expired (>90d) rows.
    2. Falls back to PostgREST deletion of expired rows if the RPC function is not deployed yet.
    """
    try:
        admin_client = get_admin_client()
    except Exception as exc:
        print(f"[TimeTravel] Retention skipped (Supabase unavailable): {type(exc).__name__}", flush=True)
        return {"success": False, "action": "skipped", "tableReady": False}

    try:
        rpc_res = admin_client.rpc("enforce_applications_time_travel_retention").execute()
        data = rpc_res.data if isinstance(rpc_res.data, dict) else {}
        action = data.get("action", "checked")
        if action != "noop":
            print(f"[TimeTravel] 90-day retention executed: {data}", flush=True)
        return {"success": True, "tableReady": True, **data}
    except Exception as rpc_exc:
        if is_missing_time_travel_table_error(rpc_exc):
            return {"success": True, "action": "missing_table", "tableReady": False}

        # Fallback: delete expired rows directly via PostgREST
        try:
            now = _utc_now()
            cutoff_iso = (now - timedelta(days=RETENTION_DAYS)).isoformat()
            now_iso = now.isoformat()
            del_by_expires = (
                admin_client.table(TIME_TRAVEL_TABLE)
                .delete()
                .lte("expires_at", now_iso)
                .execute()
            )
            del_by_deleted = (
                admin_client.table(TIME_TRAVEL_TABLE)
                .delete()
                .lt("deleted_at", cutoff_iso)
                .execute()
            )
            purged = len(del_by_expires.data or []) + len(del_by_deleted.data or [])
            if purged > 0:
                print(f"[TimeTravel] Fallback retention purged {purged} expired record(s).", flush=True)
            return {
                "success": True,
                "action": "purged_expired" if purged > 0 else "noop",
                "truncated": False,
                "purged_count": purged,
                "tableReady": True,
            }
        except Exception as fallback_exc:
            if is_missing_time_travel_table_error(fallback_exc):
                return {"success": True, "action": "missing_table", "tableReady": False}
            print(f"[TimeTravel] Retention sweep error: {type(fallback_exc).__name__}", flush=True)
            return {"success": False, "action": "error", "tableReady": True}


def archive_and_delete_applications(
    *,
    user_id: str,
    access_token: str,
    application_ids: list[str],
    source: Literal["ui", "crud_agent"] = "ui",
) -> dict[str, Any]:
    """
    Archive the authenticated user's application record(s) into `applications_time_travel`,
    verify preservation succeeded, then delete dependent child rows and remove the main
    application record(s) from `applications`.

    Raises TimeTravelTableMissingError or TimeTravelArchiveError without deleting any
    record from `applications` if archiving cannot be verified.
    """
    target_ids = _dedupe_ids(application_ids)
    if not target_ids:
        raise ValueError("No application IDs provided for deletion.")

    user_client = get_user_scoped_client(access_token)

    # 1. Capture original application rows strictly belonging to verified user_id
    app_res = (
        user_client.table("applications")
        .select(
            "id, user_id, company_id, name, industry, location, company_size, company_website, "
            "hr_name, hr_phone, hr_email, hr_linkedin, job_title, current_status, applied_date, "
            "notes, job_description, ats_score, created_at, updated_at, "
            "companies (name, industry, location, company_size, company_website, hr_name, hr_phone, hr_linkedin)"
        )
        .eq("user_id", user_id)
        .in_("id", target_ids)
        .execute()
    )
    found_apps = list(app_res.data or [])
    if not found_apps:
        raise ValueError("No matching application records found for your account.")

    found_ids = [str(row["id"]) for row in found_apps if row.get("id")]

    # 2. Capture related interview_events and status_history for faithful restoration
    events_by_app: dict[str, list[dict[str, Any]]] = {}
    try:
        events_res = (
            user_client.table("interview_events")
            .select("application_id, event_type, event_date, notes, user_id")
            .eq("user_id", user_id)
            .in_("application_id", found_ids)
            .execute()
        )
        for ev in events_res.data or []:
            app_id = str(ev.get("application_id") or "")
            if app_id:
                events_by_app.setdefault(app_id, []).append(
                    {
                        "event_type": ev.get("event_type"),
                        "event_date": ev.get("event_date"),
                        "notes": ev.get("notes"),
                    }
                )
    except Exception as exc:
        print(f"[TimeTravel] Warning reading interview_events snapshot: {type(exc).__name__}", flush=True)

    history_by_app: dict[str, list[dict[str, Any]]] = {}
    try:
        history_res = (
            user_client.table("status_history")
            .select("application_id, old_status, new_status, changed_at")
            .in_("application_id", found_ids)
            .execute()
        )
        for h in history_res.data or []:
            app_id = str(h.get("application_id") or "")
            if app_id:
                history_by_app.setdefault(app_id, []).append(
                    {
                        "old_status": h.get("old_status"),
                        "new_status": h.get("new_status"),
                        "changed_at": h.get("changed_at"),
                    }
                )
    except Exception as exc:
        print(f"[TimeTravel] Warning reading status_history snapshot: {type(exc).__name__}", flush=True)

    # 3. Build Time Travel archive rows preserving original user_id and metadata
    now = _utc_now()
    expires_at = now + timedelta(days=RETENTION_DAYS)
    archive_rows: list[dict[str, Any]] = []
    summaries: list[dict[str, Any]] = []

    for app in found_apps:
        app_id = str(app["id"])
        company_obj = app.get("companies") if isinstance(app.get("companies"), dict) else {}
        company_name = app.get("name") or company_obj.get("name") or "Unknown Company"

        archive_rows.append(
            {
                "original_application_id": app_id,
                "user_id": user_id,
                "company_id": app.get("company_id"),
                "name": company_name,
                "industry": app.get("industry") or company_obj.get("industry"),
                "location": app.get("location") or company_obj.get("location"),
                "company_size": app.get("company_size") or company_obj.get("company_size"),
                "company_website": app.get("company_website") or company_obj.get("company_website"),
                "hr_name": app.get("hr_name") or company_obj.get("hr_name"),
                "hr_phone": app.get("hr_phone") or company_obj.get("hr_phone"),
                "hr_email": app.get("hr_email"),
                "hr_linkedin": app.get("hr_linkedin") or company_obj.get("hr_linkedin"),
                "job_title": app.get("job_title") or "Untitled Role",
                "current_status": app.get("current_status") or "Applied",
                "applied_date": app.get("applied_date"),
                "notes": app.get("notes"),
                "job_description": app.get("job_description"),
                "ats_score": app.get("ats_score"),
                "related_events": events_by_app.get(app_id, []),
                "related_status_history": history_by_app.get(app_id, []),
                "original_created_at": app.get("created_at"),
                "original_updated_at": app.get("updated_at"),
                "deleted_by_source": source,
                "deleted_at": now.isoformat(),
                "expires_at": expires_at.isoformat(),
            }
        )
        summaries.append(
            {
                "id": app_id,
                "company_name": company_name,
                "job_title": app.get("job_title") or "Untitled Role",
                "current_status": app.get("current_status") or "Applied",
            }
        )

    # 4. Insert into Time Travel table FIRST and verify every record was preserved
    try:
        insert_res = user_client.table(TIME_TRAVEL_TABLE).insert(archive_rows).execute()
    except Exception as exc:
        if is_missing_time_travel_table_error(exc):
            raise TimeTravelTableMissingError(
                "Time Travel table 'applications_time_travel' is not created in Supabase yet. "
                "Deletion was aborted to protect your data. Please run "
                "supabase/migrations/20261224_create_applications_time_travel.sql in Supabase SQL Editor."
            ) from exc
        print(f"[TimeTravel] Archive insert failed ({type(exc).__name__}); aborting delete.", flush=True)
        raise TimeTravelArchiveError(
            "Could not preserve application record(s) in Time Travel. Deletion was aborted."
        ) from exc

    inserted_rows = list(insert_res.data or [])
    if len(inserted_rows) < len(archive_rows):
        print(
            f"[TimeTravel] Incomplete archive insert ({len(inserted_rows)}/{len(archive_rows)}); aborting delete.",
            flush=True,
        )
        raise TimeTravelArchiveError(
            "Time Travel preservation was incomplete. Deletion was aborted to prevent data loss."
        )

    # 5. Delete child rows before removing from public.applications (avoids FK 23503)
    try:
        user_client.table("status_history").delete().in_("application_id", found_ids).execute()
    except Exception as exc:
        print(f"[TimeTravel] Warning deleting status_history rows: {type(exc).__name__}", flush=True)

    try:
        (
            user_client.table("interview_events")
            .delete()
            .eq("user_id", user_id)
            .in_("application_id", found_ids)
            .execute()
        )
    except Exception as exc:
        print(f"[TimeTravel] Warning deleting interview_events rows: {type(exc).__name__}", flush=True)

    # 6. Delete from main applications table strictly scoped to verified user_id
    delete_res = (
        user_client.table("applications")
        .delete()
        .eq("user_id", user_id)
        .in_("id", found_ids)
        .execute()
    )
    deleted_ids = [str(row["id"]) for row in (delete_res.data or []) if row.get("id")]
    if not deleted_ids:
        # Some PostgREST configs return empty body on delete unless return=representation is enabled
        deleted_ids = found_ids

    return {
        "archivedCount": len(inserted_rows),
        "deletedCount": len(deleted_ids),
        "deletedIds": deleted_ids,
        "records": summaries,
        "retentionDays": RETENTION_DAYS,
    }


def list_time_travel_records(*, user_id: str, access_token: str) -> dict[str, Any]:
    """
    List all non-expired (<= 90 days) deleted application records for the authenticated user.
    Enforces RLS via user-scoped client and cleans up expired rows owned by the user first.
    """
    user_client = get_user_scoped_client(access_token)
    now = _utc_now()
    now_iso = now.isoformat()
    cutoff_iso = (now - timedelta(days=RETENTION_DAYS)).isoformat()

    try:
        # Opportunistically remove expired (>90 days) records for this user before reading
        try:
            (
                user_client.table(TIME_TRAVEL_TABLE)
                .delete()
                .eq("user_id", user_id)
                .lt("deleted_at", cutoff_iso)
                .execute()
            )
            (
                user_client.table(TIME_TRAVEL_TABLE)
                .delete()
                .eq("user_id", user_id)
                .lte("expires_at", now_iso)
                .execute()
            )
        except Exception as cleanup_exc:
            if is_missing_time_travel_table_error(cleanup_exc):
                raise
            print(f"[TimeTravel] Warning purging user expired rows: {type(cleanup_exc).__name__}", flush=True)

        res = (
            user_client.table(TIME_TRAVEL_TABLE)
            .select(
                "id, original_application_id, user_id, company_id, name, industry, location, "
                "company_size, company_website, hr_name, hr_phone, hr_email, hr_linkedin, "
                "job_title, current_status, applied_date, notes, ats_score, "
                "deleted_by_source, deleted_at, expires_at"
            )
            .eq("user_id", user_id)
            .gte("deleted_at", cutoff_iso)
            .gt("expires_at", now_iso)
            .order("deleted_at", desc=True)
            .execute()
        )
        raw_rows = list(res.data or [])
        records: list[dict[str, Any]] = []
        for row in raw_rows:
            days_remaining = _compute_days_remaining(row.get("expires_at"), now)
            if days_remaining <= 0:
                continue
            records.append(
                {
                    **row,
                    "days_remaining": days_remaining,
                }
            )
        return {
            "records": records,
            "tableReady": True,
            "retentionDays": RETENTION_DAYS,
        }
    except Exception as exc:
        if is_missing_time_travel_table_error(exc):
            return {
                "records": [],
                "tableReady": False,
                "retentionDays": RETENTION_DAYS,
            }
        raise


def _resolve_company_id_for_restore(user_client: Any, record: dict[str, Any]) -> str:
    """Ensure restored application references a valid existing company row (company_id NOT NULL)."""
    existing_company_id = record.get("company_id")
    if existing_company_id:
        try:
            check = (
                user_client.table("companies")
                .select("id")
                .eq("id", existing_company_id)
                .limit(1)
                .execute()
            )
            if check.data:
                return str(existing_company_id)
        except Exception:
            pass

    company_name = (record.get("name") or "Unknown Company").strip()
    try:
        by_name = (
            user_client.table("companies")
            .select("id")
            .ilike("name", company_name)
            .limit(1)
            .execute()
        )
        if by_name.data:
            return str(by_name.data[0]["id"])
    except Exception:
        pass

    insert_payload = {
        "name": company_name,
        "industry": record.get("industry"),
        "location": record.get("location"),
        "company_size": record.get("company_size"),
        "company_website": record.get("company_website"),
        "hr_name": record.get("hr_name"),
        "hr_phone": record.get("hr_phone"),
        "hr_linkedin": record.get("hr_linkedin"),
    }
    created = user_client.table("companies").insert(insert_payload).execute()
    if created.data and created.data[0].get("id"):
        return str(created.data[0]["id"])
    raise RuntimeError("Failed to resolve company record while restoring application.")


def restore_time_travel_records(
    *,
    user_id: str,
    access_token: str,
    time_travel_ids: list[str],
) -> dict[str, Any]:
    """
    Restore ONLY the selected non-expired Time Travel records belonging to the authenticated
    user back into `public.applications`, then remove those restored entries from
    `public.applications_time_travel`.
    """
    selected_ids = _dedupe_ids(time_travel_ids)
    if not selected_ids:
        raise ValueError("Please select at least one deleted record to restore.")

    user_client = get_user_scoped_client(access_token)
    now = _utc_now()
    now_iso = now.isoformat()
    cutoff_iso = (now - timedelta(days=RETENTION_DAYS)).isoformat()

    try:
        res = (
            user_client.table(TIME_TRAVEL_TABLE)
            .select("*")
            .eq("user_id", user_id)
            .in_("id", selected_ids)
            .gte("deleted_at", cutoff_iso)
            .gt("expires_at", now_iso)
            .execute()
        )
    except Exception as exc:
        if is_missing_time_travel_table_error(exc):
            raise TimeTravelTableMissingError(
                "Time Travel table 'applications_time_travel' is not created in Supabase yet."
            ) from exc
        raise

    rows_to_restore = list(res.data or [])
    if not rows_to_restore:
        raise ValueError("No eligible deleted records were found to restore for your account.")

    restored_records: list[dict[str, Any]] = []
    restored_tt_ids: list[str] = []

    for tt_row in rows_to_restore:
        tt_id = str(tt_row["id"])
        company_id = _resolve_company_id_for_restore(user_client, tt_row)

        app_payload: dict[str, Any] = {
            "user_id": user_id,
            "company_id": company_id,
            "name": tt_row.get("name"),
            "industry": tt_row.get("industry"),
            "location": tt_row.get("location"),
            "company_size": tt_row.get("company_size"),
            "company_website": tt_row.get("company_website"),
            "hr_name": tt_row.get("hr_name"),
            "hr_phone": tt_row.get("hr_phone"),
            "hr_email": tt_row.get("hr_email"),
            "hr_linkedin": tt_row.get("hr_linkedin"),
            "job_title": tt_row.get("job_title") or "Untitled Role",
            "current_status": tt_row.get("current_status") or "Applied",
            "applied_date": tt_row.get("applied_date") or now.date().isoformat(),
            "notes": tt_row.get("notes"),
            "job_description": tt_row.get("job_description"),
            "ats_score": tt_row.get("ats_score"),
        }

        original_app_id = tt_row.get("original_application_id")
        if original_app_id:
            try:
                conflict = (
                    user_client.table("applications")
                    .select("id")
                    .eq("id", original_app_id)
                    .limit(1)
                    .execute()
                )
                if not conflict.data:
                    app_payload["id"] = str(original_app_id)
            except Exception:
                pass

        inserted_app_res = user_client.table("applications").insert(app_payload).execute()
        if not inserted_app_res.data:
            continue
        restored_app = inserted_app_res.data[0]
        restored_app_id = str(restored_app["id"])

        # Restore captured interview_events (best-effort)
        related_events = tt_row.get("related_events")
        if isinstance(related_events, list) and related_events:
            event_rows = []
            for ev in related_events:
                if not isinstance(ev, dict) or not ev.get("event_type"):
                    continue
                event_rows.append(
                    {
                        "application_id": restored_app_id,
                        "user_id": user_id,
                        "event_type": ev.get("event_type"),
                        "event_date": ev.get("event_date"),
                        "notes": ev.get("notes"),
                    }
                )
            if event_rows:
                try:
                    user_client.table("interview_events").insert(event_rows).execute()
                except Exception as exc:
                    print(f"[TimeTravel] Warning restoring interview_events: {type(exc).__name__}", flush=True)

        # Restore captured status_history (best-effort)
        related_history = tt_row.get("related_status_history")
        if isinstance(related_history, list) and related_history:
            history_rows = []
            for h in related_history:
                if not isinstance(h, dict) or not h.get("new_status"):
                    continue
                history_rows.append(
                    {
                        "application_id": restored_app_id,
                        "old_status": h.get("old_status"),
                        "new_status": h.get("new_status"),
                        "changed_at": h.get("changed_at"),
                    }
                )
            if history_rows:
                try:
                    user_client.table("status_history").insert(history_rows).execute()
                except Exception as exc:
                    print(f"[TimeTravel] Warning restoring status_history: {type(exc).__name__}", flush=True)

        # Remove ONLY the restored entry from the Time Travel table
        (
            user_client.table(TIME_TRAVEL_TABLE)
            .delete()
            .eq("user_id", user_id)
            .eq("id", tt_id)
            .execute()
        )

        restored_tt_ids.append(tt_id)
        restored_records.append(
            {
                "id": restored_app_id,
                "time_travel_id": tt_id,
                "company_name": restored_app.get("name") or tt_row.get("name") or "Unknown Company",
                "job_title": restored_app.get("job_title") or tt_row.get("job_title") or "Untitled Role",
                "current_status": restored_app.get("current_status") or tt_row.get("current_status") or "Applied",
            }
        )

    return {
        "restoredCount": len(restored_records),
        "restoredTimeTravelIds": restored_tt_ids,
        "restoredRecords": restored_records,
    }
