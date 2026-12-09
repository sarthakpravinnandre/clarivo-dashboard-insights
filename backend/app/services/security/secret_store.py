from __future__ import annotations

from dataclasses import dataclass
from typing import Optional


_SERVICE_NAME = "clarivo"
_GEMINI_USERNAME = "gemini_api_key"
_OPENROUTER_USERNAME = "openrouter_api_key"
_RUNTIME_OPENROUTER_OVERRIDE: Optional[str] = None
_RUNTIME_OPENROUTER_CLEARED: bool = False


@dataclass(frozen=True)
class SecretStoreStatus:
    available: bool
    configured: bool
    backend: Optional[str] = None
    reason: Optional[str] = None


def _get_keyring():
    try:
        import keyring  # type: ignore
        return keyring
    except Exception:
        return None


def get_gemini_api_key() -> Optional[str]:
    """Return the stored Gemini API key, if present.

    Uses the OS credential store when available. Never raises.
    """
    keyring = _get_keyring()
    if not keyring:
        return None

    try:
        value = keyring.get_password(_SERVICE_NAME, _GEMINI_USERNAME)
        return value or None
    except Exception:
        return None


def set_gemini_api_key(api_key: str) -> bool:
    """Store Gemini API key in OS credential store.

    Returns True on success; never raises.
    """
    if not api_key or not api_key.strip():
        return False

    keyring = _get_keyring()
    if not keyring:
        return False

    try:
        keyring.set_password(_SERVICE_NAME, _GEMINI_USERNAME, api_key.strip())
        return True
    except Exception:
        return False


def delete_gemini_api_key() -> bool:
    """Delete stored Gemini API key.

    Returns True if deleted or not present; never raises.
    """
    keyring = _get_keyring()
    if not keyring:
        return False

    try:
        # keyring raises if missing; treat missing as success
        keyring.delete_password(_SERVICE_NAME, _GEMINI_USERNAME)
        return True
    except Exception:
        # If it's already missing or backend can't delete, we treat as False
        return False


def get_secret_store_status() -> SecretStoreStatus:
    keyring = _get_keyring()
    if not keyring:
        return SecretStoreStatus(
            available=False,
            configured=False,
            backend=None,
            reason="keyring_not_installed",
        )

    backend_name = None
    try:
        kr = keyring.get_keyring()
        backend_name = kr.__class__.__name__ if kr else None
    except Exception:
        backend_name = None

    configured = bool(get_gemini_api_key())
    return SecretStoreStatus(
        available=True,
        configured=configured,
        backend=backend_name,
        reason=None,
    )


def get_openrouter_api_key() -> Optional[str]:
    """Return the stored OpenRouter API key from runtime/keyring/env, if present."""
    global _RUNTIME_OPENROUTER_OVERRIDE, _RUNTIME_OPENROUTER_CLEARED
    if _RUNTIME_OPENROUTER_CLEARED:
        return None
    if _RUNTIME_OPENROUTER_OVERRIDE:
        return _RUNTIME_OPENROUTER_OVERRIDE

    keyring = _get_keyring()
    if keyring:
        try:
            value = keyring.get_password(_SERVICE_NAME, _OPENROUTER_USERNAME)
            if value and value.strip():
                return value.strip()
        except Exception:
            pass

    try:
        from app.core.config import settings
        if settings.OPENROUTER_API_KEY and settings.OPENROUTER_API_KEY.strip():
            return settings.OPENROUTER_API_KEY.strip()
    except Exception:
        pass
    return None


def set_openrouter_api_key(api_key: str) -> bool:
    """Store OpenRouter API key in OS keyring (and runtime cache)."""
    global _RUNTIME_OPENROUTER_OVERRIDE, _RUNTIME_OPENROUTER_CLEARED
    if not api_key or not api_key.strip():
        return False
    cleaned = api_key.strip()
    _RUNTIME_OPENROUTER_OVERRIDE = cleaned
    _RUNTIME_OPENROUTER_CLEARED = False

    keyring = _get_keyring()
    if keyring:
        try:
            keyring.set_password(_SERVICE_NAME, _OPENROUTER_USERNAME, cleaned)
        except Exception:
            pass
    return True


def delete_openrouter_api_key() -> bool:
    """Delete stored OpenRouter API key."""
    global _RUNTIME_OPENROUTER_OVERRIDE, _RUNTIME_OPENROUTER_CLEARED
    _RUNTIME_OPENROUTER_OVERRIDE = None
    _RUNTIME_OPENROUTER_CLEARED = True

    keyring = _get_keyring()
    if keyring:
        try:
            keyring.delete_password(_SERVICE_NAME, _OPENROUTER_USERNAME)
        except Exception:
            pass
    return True
