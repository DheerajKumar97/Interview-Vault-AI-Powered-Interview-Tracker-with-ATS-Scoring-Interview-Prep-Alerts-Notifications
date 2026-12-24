"""
Supabase Service - Python client for Supabase operations
"""
from typing import Optional

from fastapi import HTTPException
from supabase import Client, ClientOptions, create_client
from config import settings


def get_supabase_client() -> Client:
    """Get Supabase client with service role key for admin operations"""
    if not settings.SUPABASE_URL or not settings.SUPABASE_SERVICE_ROLE_KEY:
        raise ValueError("Supabase URL and Service Role Key are required")

    return create_client(
        settings.SUPABASE_URL,
        settings.SUPABASE_SERVICE_ROLE_KEY
    )


def get_supabase_anon_client() -> Client:
    """Get Supabase client with publishable key for public operations"""
    if not settings.SUPABASE_URL or not settings.SUPABASE_PUBLISHABLE_KEY:
        raise ValueError("Supabase URL and Publishable Key are required")

    return create_client(
        settings.SUPABASE_URL,
        settings.SUPABASE_PUBLISHABLE_KEY
    )


def get_user_scoped_client(access_token: str) -> Client:
    """
    Create a per-request Supabase client scoped to the authenticated user's JWT.
    All database queries executed via this client enforce Supabase Row Level Security (RLS)
    using auth.uid() and never bypass RLS policies with the service role key.
    """
    token = (access_token or "").strip()
    if not token:
        raise ValueError("A valid user access token is required for RLS-scoped queries")
    if not settings.SUPABASE_URL or not settings.SUPABASE_PUBLISHABLE_KEY:
        raise ValueError("Supabase URL and Publishable Key are required")

    client = create_client(
        settings.SUPABASE_URL,
        settings.SUPABASE_PUBLISHABLE_KEY,
        options=ClientOptions(
            headers={"Authorization": f"Bearer {token}"},
            auto_refresh_token=False,
            persist_session=False,
        ),
    )
    client.postgrest.auth(token)
    return client


def extract_bearer_token(authorization: Optional[str]) -> Optional[str]:
    """Extract raw Bearer token from an Authorization header if present."""
    if not authorization or not isinstance(authorization, str):
        return None
    parts = authorization.strip().split(" ", 1)
    if len(parts) != 2 or parts[0].lower() != "bearer":
        return None
    token = parts[1].strip()
    return token or None


def require_authenticated_user(authorization: Optional[str]) -> tuple[str, str, str]:
    """
    Verify Supabase Bearer JWT and return (user_id, email, access_token).
    Raises HTTPException(401) if missing, invalid, or expired.
    """
    token = extract_bearer_token(authorization)
    if not token:
        raise HTTPException(status_code=401, detail="Authentication required.")

    try:
        supabase = get_admin_client()
        user_res = supabase.auth.get_user(token)
        user = getattr(user_res, "user", None)
        if not user or not getattr(user, "id", None):
            raise HTTPException(status_code=401, detail="Invalid or expired session.")
        return str(user.id), str(getattr(user, "email", "") or ""), token
    except HTTPException:
        raise
    except Exception:
        raise HTTPException(status_code=401, detail="Invalid or expired session.")


# Singleton instances
_admin_client: Client | None = None
_anon_client: Client | None = None


def get_admin_client() -> Client:
    """Get or create admin Supabase client (singleton)"""
    global _admin_client
    if _admin_client is None:
        _admin_client = get_supabase_client()
    return _admin_client


def get_anon_client() -> Client:
    """Get or create anonymous Supabase client (singleton)"""
    global _anon_client
    if _anon_client is None:
        _anon_client = get_supabase_anon_client()
    return _anon_client
