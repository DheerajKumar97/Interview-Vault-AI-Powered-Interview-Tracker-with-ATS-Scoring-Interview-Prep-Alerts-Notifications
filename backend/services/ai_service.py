"""
AI Service - Handles AI API calls through the centralized OpenAI model manager
"""
from typing import Optional
from services.openai_model_manager import (
    ModelExecutionResult,
    execute_chat_completion,
)


async def call_openai_api_with_metadata(
    prompt: str,
    system_prompt: Optional[str] = None,
    model: Optional[str] = None,
    temperature: float = 0.7,
    max_tokens: int = 4000,
    timeout: float = 60.0,
    json_mode: bool = False,
    operation: str = "openai_chat",
) -> ModelExecutionResult[str]:
    """
    Call OpenAI Chat Completions API via centralized fallback manager and return
    both the generated text and execution metadata (resolved model, attempts, etc.).

    When `model` is None (default), uses the ordered OPEN_AI_MODEL list from settings.
    """
    messages = []
    if system_prompt:
        messages.append({"role": "system", "content": system_prompt})
    messages.append({"role": "user", "content": prompt})

    response_format = {"type": "json_object"} if json_mode else None
    models = [model] if model else None

    result = await execute_chat_completion(
        messages=messages,
        operation=operation,
        temperature=temperature,
        max_tokens=max_tokens,
        timeout=timeout,
        response_format=response_format,
        models=models,
    )

    content = result.value.choices[0].message.content or ""
    return ModelExecutionResult(
        value=content,
        model=result.model,
        attempt_number=result.attempt_number,
        fallback_triggered=result.fallback_triggered,
        duration_ms=result.duration_ms,
        attempts=result.attempts,
    )


async def call_openai_api(
    prompt: str,
    system_prompt: Optional[str] = None,
    model: Optional[str] = None,
    temperature: float = 0.7,
    max_tokens: int = 4000,
    timeout: float = 60.0,
    json_mode: bool = False,
    operation: str = "openai_chat",
) -> str:
    """
    Call OpenAI Chat Completions API using the centralized fallback manager
    and return the generated text content.
    """
    result = await call_openai_api_with_metadata(
        prompt=prompt,
        system_prompt=system_prompt,
        model=model,
        temperature=temperature,
        max_tokens=max_tokens,
        timeout=timeout,
        json_mode=json_mode,
        operation=operation,
    )
    return result.value


def truncate_text(text: str, max_chars: int = 1500) -> str:
    """Truncate text to reduce token count"""
    if not text:
        return ""
    return text[:max_chars] + "..." if len(text) > max_chars else text
