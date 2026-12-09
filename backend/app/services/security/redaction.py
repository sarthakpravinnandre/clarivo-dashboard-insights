from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Iterable, List, Tuple


@dataclass(frozen=True)
class Redaction:
    kind: str
    count: int


_REDACTION_PATTERNS: list[tuple[str, re.Pattern[str]]] = [
    # Common API key formats
    ("google_api_key", re.compile(r"\bAIza[0-9A-Za-z\-_]{30,}\b")),
    ("bearer_token", re.compile(r"\bBearer\s+[A-Za-z0-9\-\._~\+/]+=*\b", re.IGNORECASE)),
    ("private_key_block", re.compile(r"-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----")),
    # PII-ish patterns
    ("email", re.compile(r"\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b", re.IGNORECASE)),
    ("phone", re.compile(r"\b(?:\+?\d{1,3}[-.\s]?)?(?:\(?\d{2,4}\)?[-.\s]?)?\d{3,4}[-.\s]?\d{4}\b")),
    # Credential-ish querystring / config patterns
    ("password_assignment", re.compile(r"(?i)\b(password|passwd|pwd)\s*[:=]\s*[^\s,;\"]+")),
    ("api_key_assignment", re.compile(r"(?i)\b(api[_-]?key|token|secret)\s*[:=]\s*[^\s,;\"]+")),
]


def redact_text(text: str, *, placeholder_prefix: str = "[REDACTED") -> tuple[str, List[Redaction]]:
    """Redact common secrets/PII patterns from text.

    Returns (redacted_text, redactions).

    Note: This is a heuristic redactor meant to reduce accidental leakage; it is not a
    perfect PII detector.
    """
    if not text:
        return text, []

    redactions: List[Redaction] = []
    redacted = text

    for kind, pattern in _REDACTION_PATTERNS:
        matches = list(pattern.finditer(redacted))
        if not matches:
            continue
        redactions.append(Redaction(kind=kind, count=len(matches)))
        redacted = pattern.sub(f"{placeholder_prefix}:{kind}]", redacted)

    return redacted, redactions
