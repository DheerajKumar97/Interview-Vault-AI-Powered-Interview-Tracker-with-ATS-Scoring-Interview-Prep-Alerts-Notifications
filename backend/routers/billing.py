"""
Billing Router - Manages per-user plan & payment transaction records in Supabase.
"""
import secrets
from datetime import datetime, timezone
from typing import Literal, Optional

from fastapi import APIRouter, Header, HTTPException
from pydantic import BaseModel

from services.supabase_service import get_admin_client

router = APIRouter()

PLAN_PRICES: dict[str, float] = {
    "free": 0.00,
    "pro": 12.00,
    "enterprise": 29.00,
}

TABLE_NAME = "payment_transactions"


class CreateTransactionRequest(BaseModel):
    plan: Literal["free", "pro", "enterprise"]
    payment_method: str = "self_service"


def _require_authenticated_user(authorization: Optional[str]) -> tuple[str, str]:
    """Verify Supabase Bearer JWT and return (user_id, email)."""
    if not authorization or not authorization.lower().startswith("bearer "):
        raise HTTPException(status_code=401, detail="Authentication required.")

    token = authorization.split(" ", 1)[1].strip()
    if not token:
        raise HTTPException(status_code=401, detail="Authentication required.")

    try:
        supabase = get_admin_client()
        user_res = supabase.auth.get_user(token)
        user = getattr(user_res, "user", None)
        if not user or not getattr(user, "id", None):
            raise HTTPException(status_code=401, detail="Invalid or expired session.")
        return str(user.id), str(getattr(user, "email", "") or "")
    except HTTPException:
        raise
    except Exception:
        raise HTTPException(status_code=401, detail="Invalid or expired session.")


def _is_missing_table_error(exc: Exception) -> bool:
    msg = str(exc).lower()
    return (
        "payment_transactions" in msg
        and ("does not exist" in msg or "could not find the table" in msg or "pgrst205" in msg)
    )


def _derive_current_plan(rows: list[dict]) -> str:
    """Latest paid transaction determines the active plan; otherwise 'free'."""
    for row in rows:
        if str(row.get("status", "")).lower() == "paid":
            plan = str(row.get("plan", "free")).lower()
            if plan in PLAN_PRICES:
                return plan
    return "free"


@router.get("/billing/transactions")
async def get_billing_transactions(authorization: Optional[str] = Header(default=None)):
    """Return the authenticated user's payment transactions and derived current plan."""
    user_id, _ = _require_authenticated_user(authorization)

    try:
        supabase = get_admin_client()
        res = (
            supabase.table(TABLE_NAME)
            .select("id, invoice_number, plan, amount, currency, status, payment_method, created_at")
            .eq("user_id", user_id)
            .order("created_at", desc=True)
            .execute()
        )
        rows = res.data or []
        return {
            "success": True,
            "currentPlan": _derive_current_plan(rows),
            "transactions": rows,
            "tableReady": True,
        }
    except Exception as exc:
        if _is_missing_table_error(exc):
            return {
                "success": True,
                "currentPlan": "free",
                "transactions": [],
                "tableReady": False,
            }
        print(f"[Billing] Failed to load transactions: {type(exc).__name__}", flush=True)
        raise HTTPException(status_code=500, detail="Failed to load billing transactions.")


@router.post("/billing/transactions")
async def create_billing_transaction(
    request: CreateTransactionRequest,
    authorization: Optional[str] = Header(default=None),
):
    """Log a plan change / payment transaction for the authenticated user in Supabase."""
    user_id, _ = _require_authenticated_user(authorization)
    amount = PLAN_PRICES[request.plan]
    year = datetime.now(timezone.utc).strftime("%Y")
    invoice_number = f"INV-{year}-{secrets.token_hex(3).upper()}"

    payload = {
        "user_id": user_id,
        "invoice_number": invoice_number,
        "plan": request.plan,
        "amount": amount,
        "currency": "USD",
        "status": "paid",
        "payment_method": (request.payment_method or "self_service").strip()[:40],
    }

    try:
        supabase = get_admin_client()
        res = supabase.table(TABLE_NAME).insert(payload).execute()
        created = (res.data or [payload])[0]
        return {
            "success": True,
            "currentPlan": request.plan,
            "transaction": created,
            "tableReady": True,
        }
    except Exception as exc:
        if _is_missing_table_error(exc):
            raise HTTPException(
                status_code=503,
                detail=(
                    "Billing table 'payment_transactions' is not created in Supabase yet. "
                    "Please run supabase/migrations/20261223_create_payment_transactions.sql in Supabase SQL Editor."
                ),
            )
        print(f"[Billing] Failed to log transaction: {type(exc).__name__}", flush=True)
        raise HTTPException(status_code=500, detail="Failed to record payment transaction.")
