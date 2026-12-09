"""Security/Secrets endpoints.

These endpoints are local-only in normal Clarivo deployments (FastAPI bound to 127.0.0.1).
They intentionally never return secret values.
"""

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from app.services.security.secret_store import (
    delete_gemini_api_key,
    delete_openrouter_api_key,
    get_openrouter_api_key,
    get_secret_store_status,
    set_gemini_api_key,
    set_openrouter_api_key,
)

router = APIRouter()


class GeminiKeySetRequest(BaseModel):
    api_key: str


class OpenRouterKeySetRequest(BaseModel):
    api_key: str


@router.get("/gemini-key/status")
async def gemini_key_status():
    status = get_secret_store_status()
    return {
        "available": status.available,
        "configured": status.configured,
        "backend": status.backend,
        "reason": status.reason,
    }


@router.post("/gemini-key")
async def set_gemini_key(req: GeminiKeySetRequest):
    ok = set_gemini_api_key(req.api_key)
    if not ok:
        raise HTTPException(
            status_code=400,
            detail="Failed to store Gemini API key. Ensure keyring is installed and OS credential store is available.",
        )
    return {"success": True}


@router.get("/openrouter-key/status")
async def openrouter_key_status():
    from app.core.config import settings
    return {
        "available": True,
        "configured": bool(get_openrouter_api_key()),
        "model": settings.OPENROUTER_MODEL,
    }


@router.post("/openrouter-key")
async def set_openrouter_key(req: OpenRouterKeySetRequest):
    ok = set_openrouter_api_key(req.api_key)
    if not ok:
        raise HTTPException(status_code=400, detail="Invalid OpenRouter API key.")
    return {"success": True}


@router.delete("/openrouter-key")
async def forget_openrouter_key():
    delete_openrouter_api_key()
    return {"success": True}


@router.delete("/gemini-key")
async def forget_gemini_key():
    ok = delete_gemini_api_key()
    if not ok:
        raise HTTPException(
            status_code=400,
            detail="Failed to delete Gemini API key from credential store.",
        )
    return {"success": True}


@router.get("/openrouter-key/status")
async def openrouter_key_status():
    from app.core.config import settings
    return {
        "available": True,
        "configured": bool(get_openrouter_api_key()),
        "model": settings.OPENROUTER_MODEL,
    }


@router.post("/openrouter-key")
async def set_openrouter_key(req: OpenRouterKeySetRequest):
    ok = set_openrouter_api_key(req.api_key)
    if not ok:
        raise HTTPException(status_code=400, detail="Invalid OpenRouter API key.")
    return {"success": True}


@router.delete("/openrouter-key")
async def forget_openrouter_key():
    delete_openrouter_api_key()
    return {"success": True}
