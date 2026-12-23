"""
Configuration module for Interview Vault Python Backend
Loads environment variables with support for both VITE_ and non-prefixed variants
"""
import os
import json
from pathlib import Path
from typing import Optional
from dotenv import load_dotenv

# Load .env from parent directory (project root)
env_path = Path(__file__).parent.parent / '.env'
load_dotenv(env_path)


class ConfigurationError(ValueError):
    """Raised when required backend configuration is missing or invalid."""


def parse_openai_models(raw_value: Optional[str]) -> list[str]:
    """
    Parse and validate the ordered OPEN_AI_MODEL JSON array from environment variables.

    The first element is always the primary model; remaining elements are fallback models
    in their exact configured order.
    """
    if raw_value is None or not raw_value.strip():
        raise ConfigurationError(
            "OPEN_AI_MODEL environment variable is missing or empty. "
            "Expected a non-empty JSON array of model names."
        )

    try:
        parsed = json.loads(raw_value.strip())
    except json.JSONDecodeError as exc:
        raise ConfigurationError(
            f"OPEN_AI_MODEL contains malformed JSON: {exc.msg}"
        ) from exc

    if not isinstance(parsed, list):
        raise ConfigurationError(
            "OPEN_AI_MODEL must be a JSON array of model name strings."
        )

    if len(parsed) == 0:
        raise ConfigurationError(
            "OPEN_AI_MODEL must contain at least one model name."
        )

    models: list[str] = []
    for index, item in enumerate(parsed):
        if not isinstance(item, str) or not item.strip():
            raise ConfigurationError(
                f"OPEN_AI_MODEL entry at index {index} must be a non-empty string."
            )
        models.append(item.strip())

    return models


def parse_embedding_model(raw_value: Optional[str]) -> str:
    """
    Parse and validate OPEN_AI_EMBEDDING_MODEL.
    Defaults to 'text-embedding-3-small' when unset, and rejects explicitly empty values.
    """
    if raw_value is None:
        return "text-embedding-3-small"

    cleaned = raw_value.strip()
    if not cleaned:
        raise ConfigurationError(
            "OPEN_AI_EMBEDDING_MODEL cannot be empty when explicitly configured."
        )
    return cleaned


class Settings:
    """Application settings loaded from environment variables"""

    # Supabase Configuration
    SUPABASE_URL: str = os.getenv('SUPABASE_URL') or os.getenv('VITE_SUPABASE_URL', '')
    SUPABASE_SERVICE_ROLE_KEY: str = os.getenv('SUPABASE_SERVICE_ROLE_KEY') or os.getenv('VITE_SUPABASE_SERVICE_ROLE_KEY', '')
    SUPABASE_PUBLISHABLE_KEY: str = os.getenv('VITE_SUPABASE_PUBLISHABLE_KEY', '')

    # Email Configuration (Brevo)
    BREVO_API_KEY: str = os.getenv('BREVO_API_KEY', '')
    SMTP_USER: str = os.getenv('SMTP_USER', 'interviewvault2026@gmail.com')
    SMTP_PASS: str = os.getenv('SMTP_PASS', '')

    # AI API Keys & Model Configuration
    GEMINI_API_KEY: str = os.getenv('GEMINI_API_KEY', '')
    HUGGINGFACE_API_KEY: str = os.getenv('HUGGINGFACE_API_KEY', '')
    OPENAI_API_KEY: str = os.getenv('OPENAI_API_KEY') or os.getenv('OPEN_API_KEY', '')
    TAVILY_API_KEY: str = os.getenv('TAVILY_API_KEY', '')

    # Google OAuth Configuration (backend-only; never expose secret to frontend)
    GOOGLE_CLIENT_ID: str = os.getenv('GOOGLE_CLIENT_ID', '')
    GOOGLE_CLIENT_SECRET_ID: str = os.getenv('GOOGLE_CLIENT_SECRET_ID') or os.getenv('GOOGLE_CLIENT_SECRET', '')

    OPEN_AI_MODEL_RAW: Optional[str] = os.getenv('OPEN_AI_MODEL')
    OPEN_AI_MODELS: list[str] = []
    OPEN_AI_MODEL_ERROR: Optional[str] = None
    OPENAI_EMBEDDING_MODEL: str = parse_embedding_model(os.getenv('OPEN_AI_EMBEDDING_MODEL'))

    # Application URLs
    FRONTEND_URL: str = os.getenv('FRONTEND_URL', 'https://dheerajkumar-k-interview-vault.netlify.app')
    VITE_APP_URL: str = os.getenv('VITE_APP_URL', 'http://localhost:8080')
    VITE_API_URL: str = os.getenv('VITE_API_URL', '/api')
    RENDER_EXTERNAL_URL: str = os.getenv('RENDER_EXTERNAL_URL', '')

    # Server Configuration
    PORT: int = int(os.getenv('PORT', '3001'))
    NODE_ENV: str = os.getenv('NODE_ENV', 'development')

    @classmethod
    def is_production(cls) -> bool:
        """Check if running in production mode"""
        return cls.NODE_ENV == 'production'

    @classmethod
    def validate_openai_models(cls) -> list[str]:
        """Validate OPEN_AI_MODEL from the environment and raise ConfigurationError if invalid."""
        raw_value = os.getenv('OPEN_AI_MODEL')
        models = parse_openai_models(raw_value)
        cls.OPEN_AI_MODEL_RAW = raw_value
        cls.OPEN_AI_MODELS = models
        cls.OPEN_AI_MODEL_ERROR = None
        return list(models)

    @classmethod
    def get_openai_models(cls) -> list[str]:
        """Return the validated ordered OpenAI chat model list (primary first)."""
        raw_value = os.getenv('OPEN_AI_MODEL')
        if raw_value != cls.OPEN_AI_MODEL_RAW or not cls.OPEN_AI_MODELS:
            return cls.validate_openai_models()
        return list(cls.OPEN_AI_MODELS)

    @classmethod
    def get_primary_openai_model(cls) -> str:
        """Return the primary (first configured) OpenAI chat model."""
        return cls.get_openai_models()[0]

    @classmethod
    def get_embedding_model(cls) -> str:
        """Return the configured OpenAI embedding model."""
        return parse_embedding_model(os.getenv('OPEN_AI_EMBEDDING_MODEL'))

    @classmethod
    def validate(cls) -> dict[str, bool]:
        """Validate that required environment variables are set"""
        try:
            models_valid = bool(cls.get_openai_models())
        except ConfigurationError:
            models_valid = False

        return {
            'SUPABASE_URL': bool(cls.SUPABASE_URL),
            'SUPABASE_SERVICE_ROLE_KEY': bool(cls.SUPABASE_SERVICE_ROLE_KEY),
            'BREVO_API_KEY': bool(cls.BREVO_API_KEY),
            'OPENAI_API_KEY': bool(cls.OPENAI_API_KEY),
            'OPEN_AI_MODEL': models_valid,
            'GOOGLE_CLIENT_ID': bool(cls.GOOGLE_CLIENT_ID),
            'GOOGLE_CLIENT_SECRET_ID': bool(cls.GOOGLE_CLIENT_SECRET_ID),
        }


# Parse OPEN_AI_MODEL on module initialization; store error so startup validation fails deterministically.
try:
    Settings.OPEN_AI_MODELS = parse_openai_models(Settings.OPEN_AI_MODEL_RAW)
except ConfigurationError as _exc:
    Settings.OPEN_AI_MODELS = []
    Settings.OPEN_AI_MODEL_ERROR = str(_exc)


# Singleton instance
settings = Settings()
