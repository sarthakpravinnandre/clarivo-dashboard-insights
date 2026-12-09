"""Regression tests for path traversal / unsafe file writes."""

from __future__ import annotations

from datetime import datetime
from pathlib import Path

from fastapi.testclient import TestClient

from main import app
from app.services.dataset_service import dataset_service


def test_upload_sanitizes_filename_and_stays_in_upload_dir(monkeypatch, tmp_path):
    """Uploading with a traversal filename must not escape upload_dir."""

    client = TestClient(app)

    # Snapshot the endpoints package __init__.py to ensure it's not overwritten.
    endpoints_init = (
        Path(__file__).resolve().parents[1]
        / "app"
        / "api"
        / "api_v1"
        / "endpoints"
        / "__init__.py"
    )
    before = endpoints_init.read_text(encoding="utf-8")

    upload_dir = tmp_path / "uploads"
    upload_dir.mkdir(parents=True, exist_ok=True)

    # Redirect uploads to temp dir for the test.
    dataset_service.upload_dir = upload_dir

    async def fake_ensure_initialized():
        dataset_service.upload_dir.mkdir(parents=True, exist_ok=True)

    async def fake_process_uploaded_file(file_path: str, filename: str):
        # Ensure saved file stays under the configured upload_dir.
        saved_path = Path(file_path)
        assert saved_path.parent.resolve() == upload_dir.resolve()
        # Filename should be sanitized to a safe basename (no traversal, no separators).
        assert filename.endswith(".csv")
        assert ".." not in filename
        assert "/" not in filename
        assert "\\" not in filename
        return {
            "id": "test-ds",
            "name": filename,
            "size": 123,
            "uploaded_at": datetime.utcnow().isoformat(),
            "status": "ready",
            "rows": 0,
            "columns": 0,
            "column_info": [],
        }

    monkeypatch.setattr(dataset_service, "_ensure_initialized", fake_ensure_initialized)
    monkeypatch.setattr(dataset_service, "process_uploaded_file", fake_process_uploaded_file)

    # Use a valid extension (csv) but with a traversal-like filename.
    files = {
        "file": (
            "..\\..\\app\\api\\api_v1\\endpoints\\__init__.csv",
            b"a,b\n1,2\n",
            "text/csv",
        )
    }

    resp = client.post("/api/v1/datasets/upload", files=files)
    assert resp.status_code == 200
    payload = resp.json()
    assert payload["id"] == "test-ds"
    assert payload["name"].endswith(".csv")
    assert ".." not in payload["name"]

    # Upload temp file should be cleaned up by the endpoint.
    assert list(upload_dir.glob("*")) == []

    after = endpoints_init.read_text(encoding="utf-8")
    assert after == before
