"""
Auth Router - Handles authentication-related API endpoints (OTP verification, password reset, Google OAuth)
"""
import base64
import hashlib
import hmac
import json
import os
import secrets
import time
from urllib.parse import urlencode, urlparse

import httpx
from fastapi import APIRouter, HTTPException, Query
from pydantic import BaseModel, EmailStr

from config import settings
from services.supabase_service import get_admin_client

router = APIRouter()

GOOGLE_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth"
GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token"
GOOGLE_USERINFO_URL = "https://www.googleapis.com/oauth2/v3/userinfo"
GOOGLE_CALLBACK_PATH = "/auth/google/callback"
OAUTH_STATE_TTL_SECONDS = 600
_DEFAULT_ALLOWED_OAUTH_ORIGINS = {
    "http://localhost:8080",
    "http://127.0.0.1:8080",
    "http://localhost:5173",
    "http://127.0.0.1:5173",
    "https://interview-vault-ai-powered-interview-udb7.onrender.com",
}


# Request models
class VerifyOTPRequest(BaseModel):
    email: EmailStr
    otp: str
    token: dict  # Contains hash and expiresAt


class ResetPasswordRequest(BaseModel):
    email: EmailStr
    otp: str
    newPassword: str
    token: dict  # Contains hash and expiresAt


class GoogleCallbackRequest(BaseModel):
    code: str
    state: str
    redirect_uri: str


def _get_google_credentials() -> tuple[str, str]:
    """Read Google OAuth credentials from environment/settings without exposing secrets."""
    client_id = (os.getenv("GOOGLE_CLIENT_ID") or settings.GOOGLE_CLIENT_ID or "").strip()
    client_secret = (
        os.getenv("GOOGLE_CLIENT_SECRET_ID")
        or os.getenv("GOOGLE_CLIENT_SECRET")
        or settings.GOOGLE_CLIENT_SECRET_ID
        or ""
    ).strip()
    if not client_id or not client_secret:
        raise HTTPException(
            status_code=503,
            detail="Google Sign-In is not configured on the server.",
        )
    return client_id, client_secret


def _extract_origin(raw_url: str) -> str:
    """Return scheme://netloc for a valid http(s) URL, or empty string."""
    if not raw_url:
        return ""
    parsed = urlparse(raw_url.strip())
    if parsed.scheme in ("http", "https") and parsed.netloc:
        return f"{parsed.scheme}://{parsed.netloc}"
    return ""


def _get_allowed_oauth_origins() -> set[str]:
    """Compute trusted frontend origins allowed for Google OAuth callbacks."""
    origins = set(_DEFAULT_ALLOWED_OAUTH_ORIGINS)
    for configured in (
        settings.FRONTEND_URL,
        settings.VITE_APP_URL,
        settings.RENDER_EXTERNAL_URL,
    ):
        origin = _extract_origin(configured)
        if origin:
            origins.add(origin)

    extra_origins = os.getenv("ALLOWED_OAUTH_ORIGINS", "")
    for item in extra_origins.split(","):
        origin = _extract_origin(item)
        if origin:
            origins.add(origin)

    return origins


def _validate_redirect_uri(redirect_uri: str) -> str:
    """Ensure the redirect URI points to a trusted origin and the exact callback route."""
    cleaned = (redirect_uri or "").strip()
    parsed = urlparse(cleaned)
    if (
        parsed.scheme not in ("http", "https")
        or not parsed.netloc
        or parsed.path != GOOGLE_CALLBACK_PATH
        or parsed.query
        or parsed.fragment
    ):
        raise HTTPException(
            status_code=400,
            detail="Invalid OAuth redirect URI.",
        )

    origin = f"{parsed.scheme}://{parsed.netloc}"
    if origin not in _get_allowed_oauth_origins():
        raise HTTPException(
            status_code=400,
            detail="Unauthorized OAuth redirect origin.",
        )

    return f"{origin}{parsed.path}"


def _create_oauth_state(redirect_uri: str, secret: str) -> str:
    """Create a stateless HMAC-SHA256 signed OAuth CSRF state token."""
    payload = {
        "nonce": secrets.token_urlsafe(16),
        "redirect_uri": redirect_uri,
        "exp": int(time.time()) + OAUTH_STATE_TTL_SECONDS,
    }
    encoded = (
        base64.urlsafe_b64encode(json.dumps(payload, separators=(",", ":")).encode())
        .decode()
        .rstrip("=")
    )
    signature = hmac.new(secret.encode(), encoded.encode(), hashlib.sha256).hexdigest()
    return f"{encoded}.{signature}"


def _verify_oauth_state(state: str, expected_redirect_uri: str, secret: str) -> None:
    """Verify OAuth CSRF state signature, expiration, and redirect URI binding."""
    if not state or state.count(".") != 1:
        raise HTTPException(status_code=400, detail="Invalid OAuth state parameter.")

    encoded, received_sig = state.split(".", 1)
    expected_sig = hmac.new(secret.encode(), encoded.encode(), hashlib.sha256).hexdigest()
    if not hmac.compare_digest(received_sig, expected_sig):
        raise HTTPException(status_code=400, detail="Invalid OAuth state signature.")

    try:
        padding = "=" * (-len(encoded) % 4)
        payload = json.loads(base64.urlsafe_b64decode(encoded + padding).decode())
    except Exception:
        raise HTTPException(status_code=400, detail="Malformed OAuth state parameter.")

    if not isinstance(payload, dict):
        raise HTTPException(status_code=400, detail="Malformed OAuth state parameter.")

    if int(payload.get("exp", 0)) < int(time.time()):
        raise HTTPException(status_code=400, detail="OAuth session expired. Please try again.")

    if payload.get("redirect_uri") != expected_redirect_uri:
        raise HTTPException(status_code=400, detail="OAuth redirect URI mismatch.")


def _find_supabase_user_by_email(supabase, email: str):
    """Find an existing Supabase Auth user by email (case-insensitive), paginating if supported."""
    target = email.strip().lower()
    page = 1
    per_page = 1000

    while True:
        used_fallback = False
        try:
            response = supabase.auth.admin.list_users(page=page, per_page=per_page)
        except TypeError:
            response = supabase.auth.admin.list_users()
            used_fallback = True

        users = response if isinstance(response, list) else getattr(response, "users", [])
        if not users:
            return None

        for user in users:
            user_email = (getattr(user, "email", None) or "").strip().lower()
            if user_email == target:
                return user

        if used_fallback or len(users) < per_page:
            return None
        page += 1


def sign_otp(email: str, otp: str, expires_at: int) -> str:
    """Generate HMAC signature for OTP verification"""
    data = f"{email}.{otp}.{expires_at}"
    return hmac.new(
        settings.SUPABASE_SERVICE_ROLE_KEY.encode(),
        data.encode(),
        hashlib.sha256
    ).hexdigest()


@router.post("/verify-otp")
async def verify_otp(request: VerifyOTPRequest):
    """Verify OTP code"""
    try:
        otp_hash = request.token.get("hash")
        expires_at = request.token.get("expiresAt")
        
        if not otp_hash or not expires_at:
            raise HTTPException(status_code=400, detail="Invalid token format")
        
        # Check expiration
        current_time = int(time.time() * 1000)
        if current_time > expires_at:
            raise HTTPException(status_code=400, detail="OTP has expired")
        
        # Verify hash
        expected_hash = sign_otp(request.email, request.otp, expires_at)
        
        if otp_hash != expected_hash:
            raise HTTPException(status_code=400, detail="Invalid OTP")
        
        return {"success": True, "message": "OTP verified successfully"}
        
    except HTTPException:
        raise
    except Exception as e:
        print(f" Error verifying OTP: {str(e)}")
        raise HTTPException(status_code=500, detail=f"Failed to verify OTP: {str(e)}")


@router.post("/reset-password")
async def reset_password(request: ResetPasswordRequest):
    """Reset user password after OTP verification"""
    try:
        otp_hash = request.token.get("hash")
        expires_at = request.token.get("expiresAt")
        
        if not otp_hash or not expires_at:
            raise HTTPException(status_code=400, detail="Invalid token format")
        
        # Check expiration
        current_time = int(time.time() * 1000)
        if current_time > expires_at:
            raise HTTPException(status_code=400, detail="OTP has expired")
        
        # Verify hash
        expected_hash = sign_otp(request.email, request.otp, expires_at)
        
        if otp_hash != expected_hash:
            raise HTTPException(status_code=400, detail="Invalid OTP")
        
        print(f" OTP Verified for: {request.email}")
        
        # Get Supabase admin client
        supabase = get_admin_client()
        
        # List all users to find the one with matching email
        users_response = supabase.auth.admin.list_users()
        
        user = None
        for u in users_response:
            if hasattr(u, 'email') and u.email == request.email:
                user = u
                break
        
        if not user:
            raise HTTPException(status_code=404, detail="User not found")
        
        # Update password
        supabase.auth.admin.update_user_by_id(
            user.id,
            {"password": request.newPassword}
        )
        
        print(f" Password reset successfully for: {request.email}")
        return {"success": True, "message": "Password reset successfully"}
        
    except HTTPException:
        raise
    except Exception as e:
        print(f" Error resetting password: {str(e)}")
        raise HTTPException(status_code=500, detail=f"Failed to reset password: {str(e)}")


@router.get("/auth/google/url")
async def get_google_auth_url(redirect_uri: str = Query(..., description="Frontend OAuth callback URL")):
    """Build a Google OAuth 2.0 authorization URL using backend .env credentials."""
    client_id, client_secret = _get_google_credentials()
    validated_redirect = _validate_redirect_uri(redirect_uri)
    state = _create_oauth_state(validated_redirect, client_secret)

    params = {
        "client_id": client_id,
        "redirect_uri": validated_redirect,
        "response_type": "code",
        "scope": "openid email profile",
        "state": state,
        "access_type": "online",
        "prompt": "select_account",
    }
    return {
        "success": True,
        "url": f"{GOOGLE_AUTH_URL}?{urlencode(params)}",
    }


@router.post("/auth/google/callback")
async def google_oauth_callback(request: GoogleCallbackRequest):
    """Exchange Google authorization code for a Supabase Auth magiclink verification token."""
    client_id, client_secret = _get_google_credentials()
    validated_redirect = _validate_redirect_uri(request.redirect_uri)
    _verify_oauth_state(request.state, validated_redirect, client_secret)

    code = (request.code or "").strip()
    if not code:
        raise HTTPException(status_code=400, detail="Missing Google authorization code.")

    try:
        async with httpx.AsyncClient(timeout=15.0) as client:
            token_response = await client.post(
                GOOGLE_TOKEN_URL,
                data={
                    "code": code,
                    "client_id": client_id,
                    "client_secret": client_secret,
                    "redirect_uri": validated_redirect,
                    "grant_type": "authorization_code",
                },
                headers={"Accept": "application/json"},
            )

            token_data = token_response.json() if token_response.content else {}
            if token_response.status_code != 200 or not token_data.get("access_token"):
                error_code = str(token_data.get("error") or "token_exchange_failed")
                print(f"[Auth] Google token exchange failed: error={error_code}", flush=True)
                if error_code == "redirect_uri_mismatch":
                    raise HTTPException(
                        status_code=400,
                        detail=(
                            "Google OAuth redirect URI mismatch. "
                            "Add this callback URL to Authorized redirect URIs in Google Cloud Console."
                        ),
                    )
                raise HTTPException(
                    status_code=400,
                    detail="Failed to verify Google sign-in code. Please try again.",
                )

            access_token = token_data["access_token"]
            userinfo_response = await client.get(
                GOOGLE_USERINFO_URL,
                headers={"Authorization": f"Bearer {access_token}"},
            )
    except HTTPException:
        raise
    except httpx.HTTPError:
        print("[Auth] Google OAuth network error during token/profile exchange.", flush=True)
        raise HTTPException(
            status_code=502,
            detail="Unable to reach Google authentication service. Please try again.",
        )

    if userinfo_response.status_code != 200:
        print(
            f"[Auth] Google userinfo request failed: status={userinfo_response.status_code}",
            flush=True,
        )
        raise HTTPException(
            status_code=400,
            detail="Failed to retrieve Google account profile.",
        )

    userinfo = userinfo_response.json() if userinfo_response.content else {}
    raw_email = (userinfo.get("email") or "").strip().lower()
    if not raw_email:
        raise HTTPException(
            status_code=400,
            detail="Google account did not provide an email address.",
        )
    if userinfo.get("email_verified") is False:
        raise HTTPException(
            status_code=400,
            detail="Please verify your Google email address before signing in.",
        )

    full_name = (userinfo.get("name") or raw_email.split("@")[0]).strip()
    avatar_url = (userinfo.get("picture") or "").strip()

    try:
        supabase = get_admin_client()
        existing_user = _find_supabase_user_by_email(supabase, raw_email)
        is_new_user = existing_user is None

        if is_new_user:
            create_res = supabase.auth.admin.create_user(
                {
                    "email": raw_email,
                    "email_confirm": True,
                    "user_metadata": {
                        "full_name": full_name,
                        "avatar_url": avatar_url,
                        "provider": "google",
                    },
                }
            )
            created_user = getattr(create_res, "user", create_res)
            user_id = getattr(created_user, "id", None)
            if user_id:
                try:
                    supabase.table("user_emails").insert(
                        {"user_id": user_id, "email": raw_email}
                    ).execute()
                except Exception as db_exc:
                    print(
                        f"[Auth] Non-fatal user_emails sync skipped: {type(db_exc).__name__}",
                        flush=True,
                    )
        else:
            current_meta = getattr(existing_user, "user_metadata", None)
            if not isinstance(current_meta, dict):
                current_meta = {}
            needs_update = False
            merged_meta = dict(current_meta)
            if not merged_meta.get("full_name") and full_name:
                merged_meta["full_name"] = full_name
                needs_update = True
            if not merged_meta.get("avatar_url") and avatar_url:
                merged_meta["avatar_url"] = avatar_url
                needs_update = True
            if needs_update:
                try:
                    supabase.auth.admin.update_user_by_id(
                        existing_user.id,
                        {"user_metadata": merged_meta},
                    )
                except Exception as meta_exc:
                    print(
                        f"[Auth] Non-fatal metadata update skipped: {type(meta_exc).__name__}",
                        flush=True,
                    )

        link_res = supabase.auth.admin.generate_link(
            {
                "type": "magiclink",
                "email": raw_email,
            }
        )
        properties = getattr(link_res, "properties", None)
        token_hash = getattr(properties, "hashed_token", None)
        if not token_hash:
            raise HTTPException(
                status_code=500,
                detail="Failed to initialize user session.",
            )

        print(f"[Auth] Google OAuth sign-in succeeded (new_user={is_new_user})", flush=True)
        return {
            "success": True,
            "token_hash": token_hash,
            "verification_type": "magiclink",
            "email": raw_email,
            "full_name": full_name,
            "is_new_user": is_new_user,
        }
    except HTTPException:
        raise
    except Exception as exc:
        print(f"[Auth] Google OAuth session provisioning failed: {type(exc).__name__}", flush=True)
        raise HTTPException(
            status_code=500,
            detail="Unable to complete Google sign-in right now. Please try again.",
        )
