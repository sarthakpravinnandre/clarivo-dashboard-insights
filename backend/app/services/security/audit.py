from __future__ import annotations

import json
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, Optional


def _audit_log_path() -> Path:
    from app.core.config import get_writable_dir, is_serverless
    if is_serverless():
        return get_writable_dir("logs") / "online_audit.log"
    # .../backend/app/services/security/audit.py -> parents[3] == .../backend
    backend_root = Path(__file__).resolve().parents[3]
    return backend_root / "logs" / "online_audit.log"


def log_online_event(event: str, *, details: Optional[Dict[str, Any]] = None) -> None:
    """Append a minimal JSONL audit record for online actions.

    Intentionally avoids storing full payload content.
    """
    try:
        p = _audit_log_path()
        p.parent.mkdir(parents=True, exist_ok=True)

        record: Dict[str, Any] = {
            "ts": datetime.now(timezone.utc).isoformat(),
            "event": event,
        }
        if details:
            record["details"] = details

        with p.open("a", encoding="utf-8") as f:
            f.write(json.dumps(record, ensure_ascii=False) + "\n")
    except Exception:
        # Audit logging must never break app functionality.
        return
