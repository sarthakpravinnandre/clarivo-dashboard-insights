"""Regression tests for Safe Auto-Clean v1 endpoints.

These tests ensure the deterministic plan/apply flow does not crash, does not
mutate the original dataset, and produces a new dataset containing `_is_outlier`.
"""

import io

from fastapi.testclient import TestClient

from main import app


client = TestClient(app)


def _upload_small_csv() -> str:
    csv_bytes = (
        "name,value\n"
        " Alice ,1\n"
        "alice,1\n"
        "Bob,1000\n"  # likely outlier
        "NULL,2\n"  # null-like string
    ).encode("utf-8")

    resp = client.post(
        "/api/v1/datasets/upload",
        files={"file": ("test.csv", io.BytesIO(csv_bytes), "text/csv")},
    )
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert "id" in body
    return body["id"]


def test_auto_clean_v1_plan_and_apply_creates_new_dataset_and_preserves_original():
    dataset_id = _upload_small_csv()

    # Original should not have _is_outlier column
    original_preview = client.get(f"/api/v1/datasets/{dataset_id}/preview", params={"limit": 10})
    assert original_preview.status_code == 200, original_preview.text
    original_cols = original_preview.json().get("columns") or []
    assert "_is_outlier" not in original_cols

    # Plan
    plan_resp = client.post(
        f"/api/v1/datasets/{dataset_id}/auto-clean/v1/plan",
        json={"preview_rows": 5},
    )
    assert plan_resp.status_code == 200, plan_resp.text
    plan = plan_resp.json()
    assert plan.get("profile") == "safe_auto_clean_v1"
    assert "sql" in plan and "select_sql" in (plan.get("sql") or {})
    assert isinstance(plan.get("preview"), list)

    # Apply creates a new dataset
    apply_resp = client.post(
        f"/api/v1/datasets/{dataset_id}/auto-clean/v1/apply",
        json={},
    )
    assert apply_resp.status_code == 200, apply_resp.text
    applied = apply_resp.json()
    assert applied.get("status") == "success"
    new_id = applied.get("new_dataset_id")
    assert new_id and isinstance(new_id, str)
    assert new_id != dataset_id

    # New dataset preview should include _is_outlier
    new_preview = client.get(f"/api/v1/datasets/{new_id}/preview", params={"limit": 10})
    assert new_preview.status_code == 200, new_preview.text
    new_body = new_preview.json()
    new_cols = new_body.get("columns") or []
    assert "_is_outlier" in new_cols

    # Original should still not have _is_outlier (no mutation)
    original_preview2 = client.get(f"/api/v1/datasets/{dataset_id}/preview", params={"limit": 10})
    assert original_preview2.status_code == 200, original_preview2.text
    original_cols2 = original_preview2.json().get("columns") or []
    assert "_is_outlier" not in original_cols2
