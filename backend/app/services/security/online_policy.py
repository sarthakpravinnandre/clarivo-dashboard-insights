from __future__ import annotations

from dataclasses import dataclass
from typing import Optional


@dataclass(frozen=True)
class OnlineGateDecision:
    allowed: bool
    reason: Optional[str] = None


def validate_gemini_online_request(
    *,
    allow_online: bool,
    api_key: Optional[str],
    confirm_send: bool,
    selected_context: Optional[str],
) -> OnlineGateDecision:
    """Validate that an online Gemini request is explicitly allowed.

    Policy:
    - Default is offline (allow_online=False)
    - To go online: require api_key, selected_context, and explicit confirmation.
    """
    if not allow_online:
        return OnlineGateDecision(allowed=False, reason="offline_default")

    if not api_key:
        return OnlineGateDecision(allowed=False, reason="missing_api_key")

    if not selected_context or not selected_context.strip():
        return OnlineGateDecision(allowed=False, reason="missing_selected_context")

    if not confirm_send:
        return OnlineGateDecision(allowed=False, reason="missing_user_confirmation")

    return OnlineGateDecision(allowed=True)
