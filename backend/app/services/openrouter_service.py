"""
OpenRouter LLM Service

Provides OpenAI-compatible chat completions via OpenRouter when an
OPENROUTER_API_KEY is configured in .env or the credential store.
Gracefully returns None when unconfigured or unreachable so callers can
fall back to deterministic grounded insights.
"""

from __future__ import annotations

import logging
from typing import Any, Dict, List, Optional

import httpx

from app.core.config import settings
from app.services.security.secret_store import get_openrouter_api_key

logger = logging.getLogger(__name__)


class OpenRouterService:
    """Async client for OpenRouter chat completions."""

    def __init__(self) -> None:
        self.base_url = settings.OPENROUTER_BASE_URL.rstrip("/")
        self.default_model = settings.OPENROUTER_MODEL

    def get_api_key(self, override: Optional[str] = None) -> Optional[str]:
        if override and override.strip():
            return override.strip()
        return get_openrouter_api_key()

    def is_configured(self, override: Optional[str] = None) -> bool:
        return bool(self.get_api_key(override))

    async def generate_completion(
        self,
        prompt: str,
        *,
        system: Optional[str] = None,
        model: Optional[str] = None,
        max_tokens: int = 512,
        temperature: float = 0.2,
        api_key: Optional[str] = None,
        timeout_sec: float = 20.0,
    ) -> Optional[str]:
        key = self.get_api_key(api_key)
        if not key:
            return None

        messages: List[Dict[str, str]] = []
        if system:
            messages.append({"role": "system", "content": system})
        messages.append({"role": "user", "content": prompt})

        payload: Dict[str, Any] = {
            "model": model or self.default_model,
            "messages": messages,
            "max_tokens": max_tokens,
            "temperature": temperature,
        }

        headers = {
            "Authorization": f"Bearer {key}",
            "Content-Type": "application/json",
            "HTTP-Referer": "http://localhost:3000",
            "X-Title": "Clarivo Analytics",
        }

        try:
            async with httpx.AsyncClient(timeout=timeout_sec) as client:
                resp = await client.post(
                    f"{self.base_url}/chat/completions",
                    headers=headers,
                    json=payload,
                )
                if resp.status_code != 200:
                    logger.warning(
                        f"OpenRouter returned HTTP {resp.status_code}: {resp.text[:250]}"
                    )
                    return None
                data = resp.json()
                choices = data.get("choices") or []
                if not choices:
                    return None
                content = (choices[0].get("message") or {}).get("content")
                return content.strip() if isinstance(content, str) and content.strip() else None
        except Exception as exc:
            logger.warning(f"OpenRouter request failed: {exc}")
            return None

    async def health_check(self) -> Dict[str, Any]:
        return {
            "configured": self.is_configured(),
            "model": self.default_model,
            "base_url": self.base_url,
        }


openrouter_service = OpenRouterService()
