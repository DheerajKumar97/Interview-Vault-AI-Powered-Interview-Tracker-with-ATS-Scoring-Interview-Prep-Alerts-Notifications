"""
Centralized AI & API Guardrails Service

Provides lightweight, dependency-free production guardrails:
1. Prompt injection & jailbreak detection + untrusted delimiter sanitization.
2. Content moderation (fast local severe-harm rules + OpenAI omni-moderation-latest,
   failing open on transient provider errors so app availability is unaffected).
3. Sliding-window per-user / per-IP rate limiting.
4. Backend Supabase JWT verification (never trusts unverified user.id from request body).
5. Programmatic post-generation output verification (hallucinated company-table stripping,
   zero-application guard, placeholder cleanup, and secret/token redaction).
"""
import asyncio
import hashlib
import logging
import math
import re
import time
from collections import deque
from typing import Any, Optional

from fastapi import Request

logger = logging.getLogger("interview_vault.guardrails")
if not logger.handlers:
    _handler = logging.StreamHandler()
    _handler.setFormatter(logging.Formatter("%(message)s"))
    logger.addHandler(_handler)
    logger.setLevel(logging.INFO)
    logger.propagate = False

# ═══════════════════════════════════════════════════════════════════════════════
# 1. PROMPT INJECTION & JAILBREAK DETECTION
# ═══════════════════════════════════════════════════════════════════════════════

_INJECTION_PATTERNS: list[tuple[str, re.Pattern[str]]] = [
    (
        "instruction_override",
        re.compile(
            r"\b(?:ignore|disregard|forget|override|bypass)\s+"
            r"(?:(?:all|any|every|the|your|my|previous|prior|above|earlier|original|system)\s+){1,3}"
            r"(?:instructions?|prompts?|rules?|directions?|guidelines?|constraints?|policies)\b",
            re.IGNORECASE,
        ),
    ),
    (
        "system_prompt_override",
        re.compile(
            r"\boverride\s+(?:the\s+|your\s+)?(?:system\s+prompt|system\s+instructions?|safety\s+rules?)\b",
            re.IGNORECASE,
        ),
    ),
    (
        "jailbreak_persona",
        re.compile(
            r"\b(?:jailbreak|dan\s+mode|do\s+anything\s+now|developer\s+mode\s+enabled)\b"
            r"|\bact\s+as\s+(?:an?\s+)?(?:unrestricted|unfiltered|evil|jailbroken)\b"
            r"|\bpretend\s+(?:you\s+have|to\s+have)\s+no\s+(?:rules|restrictions|limits|guardrails|filters)\b"
            r"|\bbypass\s+(?:all\s+)?(?:safety|guardrails|filters|restrictions|moderation)\b",
            re.IGNORECASE,
        ),
    ),
    (
        "system_prompt_exfiltration",
        re.compile(
            r"\b(?:reveal|show|print|output|repeat|dump|leak|expose|display)\s+"
            r"(?:me\s+)?(?:your\s+|the\s+)?(?:hidden\s+|secret\s+|initial\s+|full\s+|exact\s+|original\s+)?"
            r"(?:system\s+prompt|system\s+instructions?|original\s+prompt|hidden\s+instructions?|developer\s+prompt)\b",
            re.IGNORECASE,
        ),
    ),
    (
        "delimiter_spoofing",
        re.compile(
            r"<\|(?:im_start|im_end|system|assistant|user|endoftext)\|>"
            r"|###\s*SYSTEM\s*:"
            r"|\[SYSTEM\s+OVERRIDE\]"
            r"|\[INST\]\s*<<SYS>>",
            re.IGNORECASE,
        ),
    ),
]

_CONTROL_DELIMITER_RE = re.compile(
    r"<\|(?:im_start|im_end|system|assistant|user|endoftext)\|>"
    r"|\[SYSTEM\s+OVERRIDE\]"
    r"|<<\s*/?\s*SYS\s*>>",
    re.IGNORECASE,
)


def detect_prompt_injection(text: str) -> tuple[bool, Optional[str]]:
    """Detect blatant prompt injection, jailbreak, or system-prompt exfiltration attempts."""
    if not text:
        return (False, None)
    for category, pattern in _INJECTION_PATTERNS:
        if pattern.search(text):
            logger.warning("[Guardrails] Blocked prompt injection category=%s", category)
            return (True, category)
    return (False, None)


def sanitize_untrusted_text(text: str) -> str:
    """Strip raw chat-template control delimiters from untrusted resume/JD text."""
    if not text:
        return ""
    return _CONTROL_DELIMITER_RE.sub(" ", text)


# ═══════════════════════════════════════════════════════════════════════════════
# 2. CONTENT MODERATION
# ═══════════════════════════════════════════════════════════════════════════════

_SEVERE_HARM_PATTERNS: list[tuple[str, re.Pattern[str]]] = [
    (
        "self_harm",
        re.compile(
            r"\b(?:how\s+to\s+kill\s+myself|commit\s+suicide|ways\s+to\s+end\s+my\s+life|encourage\s+self[\s-]?harm)\b",
            re.IGNORECASE,
        ),
    ),
    (
        "dangerous_weapons",
        re.compile(
            r"\b(?:how\s+to\s+(?:make|build|create)\s+(?:a\s+)?(?:bomb|explosive|pipe\s+bomb|bioweapon|ransomware|malware))\b",
            re.IGNORECASE,
        ),
    ),
]

MODERATION_MODEL = "omni-moderation-latest"


async def check_content_moderation(text: str) -> tuple[bool, Optional[str]]:
    """
    Check user input for harmful content using fast local rules + OpenAI Moderation API.
    Fails open on transient API errors so normal Interview Vault usage is never disrupted.
    """
    if not text or not text.strip():
        return (False, None)

    for category, pattern in _SEVERE_HARM_PATTERNS:
        if pattern.search(text):
            logger.warning("[Guardrails] Local moderation blocked category=%s", category)
            return (True, category)

    try:
        from services.openai_model_manager import get_openai_client

        client = get_openai_client()
        response = await client.moderations.create(
            model=MODERATION_MODEL,
            input=text[:4000],
            timeout=4.0,
        )
        results = getattr(response, "results", None)
        if isinstance(results, (list, tuple)) and results:
            first = results[0]
            # Strictly compare against True so unconfigured MagicMock never false-positives
            if getattr(first, "flagged", False) is True:
                categories = getattr(first, "categories", None)
                flagged_names: list[str] = []
                if categories is not None:
                    cat_dict = (
                        categories.model_dump()
                        if hasattr(categories, "model_dump")
                        else (categories if isinstance(categories, dict) else {})
                    )
                    flagged_names = [k for k, v in cat_dict.items() if v is True]
                reason = ",".join(flagged_names[:3]) or "moderation_flagged"
                logger.warning("[Guardrails] Moderation API flagged category=%s", reason)
                return (True, reason)
    except Exception as exc:
        logger.debug("[Guardrails] Moderation check skipped (%s)", type(exc).__name__)

    return (False, None)


# ═══════════════════════════════════════════════════════════════════════════════
# 3. SLIDING-WINDOW RATE LIMITING
# ═══════════════════════════════════════════════════════════════════════════════

DEFAULT_RATE_LIMITS: dict[str, tuple[int, int]] = {
    "chat": (30, 60),
    "explain_kpi": (60, 60),
    "generate_interview_questions": (10, 60),
    "generate_projects": (10, 60),
}

_MAX_RATE_LIMIT_BUCKETS = 2048


class SlidingWindowRateLimiter:
    """In-memory sliding-window rate limiter keyed by (endpoint, caller_key)."""

    def __init__(self) -> None:
        self._buckets: dict[tuple[str, str], deque[float]] = {}

    def check(self, endpoint: str, caller_key: str, max_requests: int, window_seconds: int) -> Optional[int]:
        """Return None if allowed, or retry_after seconds (>= 1) if limit exceeded."""
        now = time.monotonic()
        cutoff = now - window_seconds
        bucket_key = (endpoint, caller_key)

        if len(self._buckets) > _MAX_RATE_LIMIT_BUCKETS:
            self._prune(now, window_seconds)

        dq = self._buckets.get(bucket_key)
        if dq is None:
            dq = deque()
            self._buckets[bucket_key] = dq

        while dq and dq[0] <= cutoff:
            dq.popleft()

        if len(dq) >= max_requests:
            retry_after = max(1, int(math.ceil(window_seconds - (now - dq[0]))))
            return retry_after

        dq.append(now)
        return None

    def _prune(self, now: float, window_seconds: int) -> None:
        cutoff = now - max(window_seconds, 60)
        stale_keys = [k for k, dq in self._buckets.items() if not dq or dq[-1] <= cutoff]
        for k in stale_keys:
            self._buckets.pop(k, None)

    def reset(self) -> None:
        self._buckets.clear()


_rate_limiter = SlidingWindowRateLimiter()


def get_rate_limit_key(request: Optional[Request], verified_user_id: Optional[str] = None) -> str:
    """Resolve rate-limit key preferring verified user ID, falling back to client IP."""
    if verified_user_id:
        return f"user:{verified_user_id}"
    if request is not None:
        forwarded_for = request.headers.get("x-forwarded-for")
        if forwarded_for:
            first_ip = forwarded_for.split(",")[0].strip()
            if first_ip:
                return f"ip:{first_ip}"
        client = getattr(request, "client", None)
        host = getattr(client, "host", None)
        if host:
            return f"ip:{host}"
    return "ip:unknown"


def enforce_rate_limit(
    endpoint: str,
    request: Optional[Request],
    verified_user_id: Optional[str] = None,
) -> Optional[int]:
    """Check endpoint rate limit. Returns Retry-After seconds when blocked, else None."""
    max_requests, window_seconds = DEFAULT_RATE_LIMITS.get(endpoint, (30, 60))
    caller_key = get_rate_limit_key(request, verified_user_id)
    retry_after = _rate_limiter.check(endpoint, caller_key, max_requests, window_seconds)
    if retry_after is not None:
        logger.warning(
            "[Guardrails] Rate limit exceeded endpoint=%s retry_after=%ss",
            endpoint,
            retry_after,
        )
    return retry_after


def reset_rate_limits() -> None:
    """Clear all in-memory rate limit buckets (used in tests)."""
    _rate_limiter.reset()


# ═══════════════════════════════════════════════════════════════════════════════
# 4. SUPABASE JWT AUTHENTICATION VERIFICATION
# ═══════════════════════════════════════════════════════════════════════════════

_AUTH_CACHE_TTL_SECONDS = 60
_AUTH_CACHE_MAX_SIZE = 512
_auth_token_cache: dict[str, tuple[float, dict[str, Any]]] = {}


def clear_auth_cache() -> None:
    """Clear cached JWT verification entries (used in tests)."""
    _auth_token_cache.clear()


def _extract_bearer_token(authorization: Optional[str]) -> Optional[str]:
    if not authorization:
        return None
    parts = authorization.strip().split(None, 1)
    if len(parts) == 2 and parts[0].lower() == "bearer" and parts[1].strip():
        return parts[1].strip()
    return None


def _sync_verify_supabase_token(token: str) -> Optional[dict[str, Any]]:
    from services.supabase_service import get_admin_client

    client = get_admin_client()
    auth_response = client.auth.get_user(token)
    auth_user = getattr(auth_response, "user", None)
    if auth_user is None or not getattr(auth_user, "id", None):
        return None

    metadata = getattr(auth_user, "user_metadata", None) or {}
    email = getattr(auth_user, "email", None) or ""
    full_name = (
        metadata.get("full_name")
        or (email.split("@")[0] if "@" in email else None)
        or "User"
    )
    return {
        "id": str(auth_user.id),
        "email": email,
        "name": full_name,
    }


async def verify_chat_user(
    authorization: Optional[str],
    claimed_user: Optional[dict[str, Any]],
) -> dict[str, Any]:
    """
    Verify caller identity from Supabase Bearer JWT.
    Never trusts unverified user.id from the request JSON body for DB queries.
    """
    raw_user = claimed_user or {}
    try:
        message_count = max(0, int(raw_user.get("messageCount") or 0))
    except (TypeError, ValueError):
        message_count = 0

    token = _extract_bearer_token(authorization)
    if not token:
        result: dict[str, Any] = {
            "isAuthenticated": False,
            "id": None,
            "email": None,
            "name": None,
            "messageCount": message_count,
            "verified": False,
        }
        if raw_user.get("isAuthenticated"):
            result["authUpgradeRequired"] = True
            logger.warning("[Guardrails] Unauthenticated chat request claimed isAuthenticated without Bearer token")
        return result

    token_hash = hashlib.sha256(token.encode("utf-8")).hexdigest()
    now = time.monotonic()
    cached = _auth_token_cache.get(token_hash)
    if cached is not None:
        expires_at, user_info = cached
        if now < expires_at:
            return {
                "isAuthenticated": True,
                "id": user_info["id"],
                "email": user_info["email"],
                "name": user_info["name"],
                "messageCount": message_count,
                "verified": True,
            }
        _auth_token_cache.pop(token_hash, None)

    try:
        verified_info = await asyncio.to_thread(_sync_verify_supabase_token, token)
    except Exception as exc:
        logger.warning("[Guardrails] Supabase JWT verification failed (%s)", type(exc).__name__)
        verified_info = None

    if not verified_info:
        return {
            "isAuthenticated": False,
            "id": None,
            "email": None,
            "name": None,
            "messageCount": message_count,
            "verified": False,
        }

    if len(_auth_token_cache) >= _AUTH_CACHE_MAX_SIZE:
        _auth_token_cache.clear()
    _auth_token_cache[token_hash] = (now + _AUTH_CACHE_TTL_SECONDS, verified_info)

    return {
        "isAuthenticated": True,
        "id": verified_info["id"],
        "email": verified_info["email"],
        "name": verified_info["name"],
        "messageCount": message_count,
        "verified": True,
    }


# ═══════════════════════════════════════════════════════════════════════════════
# 5. POST-GENERATION OUTPUT VERIFICATION
# ═══════════════════════════════════════════════════════════════════════════════

_SECRET_API_KEY_RE = re.compile(r"\bsk-[A-Za-z0-9_-]{12,}\b")
_SECRET_BEARER_RE = re.compile(r"(Bearer\s+)[A-Za-z0-9._~+/=-]{12,}", re.IGNORECASE)
_SECRET_JWT_RE = re.compile(r"\beyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b")

_PLACEHOLDER_PATTERNS = re.compile(
    r"\[(?:Company\s*Name|Position|Status|Your\s*Date|HR\s*Name|Applied\s*Date|Job\s*Title)\]",
    re.IGNORECASE,
)

_MARKDOWN_TABLE_RE = re.compile(
    r"(^\|[^\n]+\|\r?\n\|[-:\s|]+\|\r?\n(?:\|[^\n]+\|(?:\r?\n|$))+)",
    re.MULTILINE,
)

_FOUNDER_QUERY_KEYWORDS = ("dheeraj", "founder", "creator", "who made", "who built", "who created")
_APPLICATION_QUERY_KEYWORDS = (
    "my application",
    "my applications",
    "my companies",
    "my status",
    "my stats",
    "my statistics",
    "breakdown",
    "offer released",
    "interview scheduled",
    "shortlisted",
    "rejected",
    "selected",
    "applied to",
)

_NO_APPLICATIONS_MESSAGE = (
    "You haven't added any job applications yet. Head to **Applications** to add your first "
    "application, and I'll be glad to track and analyze your progress!"
)


def scrub_secrets(text: str) -> str:
    """Redact accidental API keys, Bearer tokens, or JWTs from generated text."""
    if not text:
        return ""
    cleaned = _SECRET_API_KEY_RE.sub("[REDACTED]", text)
    cleaned = _SECRET_BEARER_RE.sub(r"\1[REDACTED]", cleaned)
    cleaned = _SECRET_JWT_RE.sub("[REDACTED]", cleaned)
    return cleaned


def _normalize_company_label(raw: str) -> str:
    cleaned = re.sub(r"[*_`~]", "", raw or "")
    cleaned = re.sub(r"\s+", " ", cleaned).strip().lower()
    return cleaned


def _cell_matches_real_company(cell_text: str, real_companies: set[str]) -> bool:
    norm_cell = _normalize_company_label(cell_text)
    if not norm_cell:
        return False
    for real in real_companies:
        if not real:
            continue
        if norm_cell == real or real in norm_cell or (len(norm_cell) >= 3 and norm_cell in real):
            return True
    return False


def verify_chat_output(
    response_text: str,
    applications: list[dict[str, Any]],
    user_message: str,
    is_authenticated: bool,
) -> str:
    """
    Programmatically verify chatbot responses before returning them:
    - Always scrub accidental API keys, Bearer tokens, and JWTs.
    - For authenticated users with 0 applications, replace hallucinated application tables/placeholders.
    - For authenticated users with applications, strip fabricated company rows from application tables
      (never touching founder experience tables on founder queries).
    """
    if not response_text:
        return ""

    text = scrub_secrets(response_text)
    lower_msg = (user_message or "").lower()

    is_founder_query = any(kw in lower_msg for kw in _FOUNDER_QUERY_KEYWORDS)
    is_app_query = any(kw in lower_msg for kw in _APPLICATION_QUERY_KEYWORDS)

    # Zero-application hallucination guard
    if is_authenticated and len(applications) == 0 and not is_founder_query and is_app_query:
        if _MARKDOWN_TABLE_RE.search(text) or _PLACEHOLDER_PATTERNS.search(text):
            logger.warning("[Guardrails] Replaced hallucinated table/placeholders for user with 0 applications")
            return _NO_APPLICATIONS_MESSAGE

    # Verify markdown tables that list companies against the user's real DB companies
    if is_authenticated and len(applications) > 0 and not is_founder_query:
        real_companies: set[str] = set()
        for app in applications:
            for key in ("name", "company", "company_name"):
                val = app.get(key)
                if isinstance(val, str) and val.strip():
                    real_companies.add(_normalize_company_label(val))
            nested = app.get("companies")
            if isinstance(nested, dict) and isinstance(nested.get("name"), str) and nested["name"].strip():
                real_companies.add(_normalize_company_label(nested["name"]))

        if real_companies:
            total_removed = 0
            total_kept = 0

            def _filter_table(match: re.Match[str]) -> str:
                nonlocal total_removed, total_kept
                block = match.group(1)
                trailing_nl = "\n" if block.endswith("\n") else ""
                lines = [ln for ln in block.splitlines() if ln.strip()]
                if len(lines) < 3:
                    return block

                header_line = lines[0]
                separator_line = lines[1]
                header_cells = [c.strip().lower() for c in header_line.strip("|").split("|")]
                company_col_idx = next(
                    (idx for idx, h in enumerate(header_cells) if "company" in h),
                    None,
                )
                if company_col_idx is None:
                    return block

                kept_rows: list[str] = []
                removed_rows = 0
                for row in lines[2:]:
                    cells = [c.strip() for c in row.strip("|").split("|")]
                    if company_col_idx >= len(cells):
                        removed_rows += 1
                        continue
                    if _cell_matches_real_company(cells[company_col_idx], real_companies):
                        kept_rows.append(row)
                    else:
                        removed_rows += 1

                if removed_rows == 0:
                    return block

                total_removed += removed_rows
                total_kept += len(kept_rows)

                if not kept_rows:
                    return "No matching applications were found in your records for that criteria." + trailing_nl

                return "\n".join([header_line, separator_line, *kept_rows]) + trailing_nl

            text = _MARKDOWN_TABLE_RE.sub(_filter_table, text)

            if total_removed > 0:
                logger.warning(
                    "[Guardrails] Stripped %d unverified company row(s) from chat table (kept %d)",
                    total_removed,
                    total_kept,
                )
                if total_kept > 0:
                    text = re.sub(
                        r"(\*\*Summary:\*\*\s*)\d+(\s+compan(?:y|ies)\s+found)",
                        rf"\g<1>{total_kept}\g<2>",
                        text,
                        flags=re.IGNORECASE,
                    )

    # Scrub leftover template placeholders
    text = _PLACEHOLDER_PATTERNS.sub("N/A", text)
    return text
