"""
Time Travel Router - REST endpoints for 90-day soft-delete archive & restoration.
All endpoints require a verified Supabase Bearer JWT and enforce user-level RLS isolation.
"""
from typing import Literal, Optional

from fastapi import APIRouter, Header, HTTPException
from pydantic import BaseModel, Field

from services.supabase_service import require_authenticated_user
from services.time_travel_service import (
    TimeTravelArchiveError,
    TimeTravelTableMissingError,
    archive_and_delete_applications,
    list_time_travel_records,
    restore_time_travel_records,
)

router = APIRouter()


class ArchiveAndDeleteRequest(BaseModel):
    applicationIds: list[str] = Field(..., min_length=1)
    source: Literal["ui", "crud_agent"] = "ui"


class RestoreRecordsRequest(BaseModel):
    timeTravelIds: list[str] = Field(..., min_length=1)


@router.get("/time-travel/records")
async def get_time_travel_records(authorization: Optional[str] = Header(default=None)):
    """Fetch non-expired (<= 90 days) deleted application records for the authenticated user."""
    user_id, _, access_token = require_authenticated_user(authorization)

    try:
        result = list_time_travel_records(user_id=user_id, access_token=access_token)
        return {"success": True, **result}
    except Exception as exc:
        print(f"[TimeTravel] Failed to fetch deleted records: {type(exc).__name__}", flush=True)
        raise HTTPException(status_code=500, detail="Failed to fetch deleted application records.")


@router.post("/time-travel/archive-and-delete")
async def archive_and_delete(
    request: ArchiveAndDeleteRequest,
    authorization: Optional[str] = Header(default=None),
):
    """
    Archive the authenticated user's selected application(s) into `applications_time_travel`
    BEFORE deleting them from `applications`. Used by both UI deletion and CRUD Agent.
    """
    user_id, _, access_token = require_authenticated_user(authorization)

    try:
        result = archive_and_delete_applications(
            user_id=user_id,
            access_token=access_token,
            application_ids=request.applicationIds,
            source=request.source,
        )
        return {"success": True, **result}
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except TimeTravelTableMissingError as exc:
        raise HTTPException(status_code=503, detail=str(exc))
    except TimeTravelArchiveError as exc:
        raise HTTPException(status_code=500, detail=str(exc))
    except Exception as exc:
        print(f"[TimeTravel] Archive-and-delete failed: {type(exc).__name__}", flush=True)
        raise HTTPException(status_code=500, detail="Failed to delete application record(s).")


@router.post("/time-travel/restore")
async def restore_records(
    request: RestoreRecordsRequest,
    authorization: Optional[str] = Header(default=None),
):
    """Restore ONLY the selected deleted records belonging to the authenticated user."""
    user_id, _, access_token = require_authenticated_user(authorization)

    try:
        result = restore_time_travel_records(
            user_id=user_id,
            access_token=access_token,
            time_travel_ids=request.timeTravelIds,
        )
        return {"success": True, **result}
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except TimeTravelTableMissingError as exc:
        raise HTTPException(status_code=503, detail=str(exc))
    except Exception as exc:
        print(f"[TimeTravel] Restore failed: {type(exc).__name__}", flush=True)
        raise HTTPException(status_code=500, detail="Failed to restore selected application record(s).")
