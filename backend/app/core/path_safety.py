from __future__ import annotations

import re
from pathlib import Path

_SAFE_COMPONENT_RE = re.compile(r"^[A-Za-z0-9_-]+$")


def safe_path_component(value: str, *, field_name: str = "value", max_length: int = 128) -> str:
    """Validate a single path component (no slashes, no traversal).

    Allows only ASCII letters, numbers, underscore, and dash.
    """
    if value is None:
        raise ValueError(f"{field_name} is required")

    value_str = str(value)
    if not value_str or len(value_str) > max_length:
        raise ValueError(f"Invalid {field_name}")

    if not _SAFE_COMPONENT_RE.match(value_str):
        raise ValueError(
            f"Invalid {field_name}: only letters, numbers, '_' and '-' are allowed"
        )

    return value_str


def safe_filename(filename: str, *, default: str = "file", max_length: int = 200) -> str:
    """Sanitize an untrusted filename.

    - Drops any directory components (keeps basename)
    - Replaces unsafe characters with '_'
    - Prevents '.', '..', empty, and NUL issues
    """
    raw = "" if filename is None else str(filename)
    name = Path(raw).name.replace("\x00", "")

    if not name or name in {".", ".."}:
        name = default

    name = re.sub(r"[^A-Za-z0-9._-]+", "_", name)
    name = name.strip("._") or default

    if len(name) > max_length:
        suffix = Path(name).suffix
        stem = Path(name).stem
        keep = max(1, max_length - len(suffix))
        name = stem[:keep] + suffix

    return name


def resolve_under_base(base_dir: Path, candidate: Path) -> Path:
    """Resolve candidate and ensure it stays within base_dir."""
    base_dir = Path(base_dir)
    candidate = Path(candidate)

    base_abs = (Path.cwd() / base_dir).resolve()
    cand_abs = candidate.resolve() if candidate.is_absolute() else (Path.cwd() / candidate).resolve()

    try:
        cand_abs.relative_to(base_abs)
    except ValueError as e:
        raise ValueError("Path escapes base directory") from e

    return cand_abs
