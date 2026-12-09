import pandas as pd
import pytest

from app.services.ai_auto_service import ai_processor


def test_executive_summary_is_rich_and_actionable():
    df = pd.DataFrame(
        {
            "transaction_id": ["t1", "t1", "t2", None],
            "amount": [100.0, 100.0, 250.0, 300.0],
            "status": ["SUCCESS", "SUCCESS", "FAILED", "SUCCESS"],
            "category": ["P2P", "P2P", "MERCHANT", "MERCHANT"],
            "created_at": ["2025-01-01", "2025-01-01", "2025-01-02", "2025-01-03"],
            "notes": [None, None, "retry", None],
        }
    )

    analysis = ai_processor._auto_analyze_data(df)

    # Force fallback (no LLM) summary generation
    summary = ai_processor._build_executive_summary(df, analysis, insights=[], visualizations=[], dataset_name="phonepe_transactions.csv")

    assert isinstance(summary, str)
    # Multi-paragraph / multi-sentence output
    assert "\n\n" in summary
    # Must reference completeness and next steps
    assert "completeness" in summary.lower()
    assert "recommended next steps" in summary.lower()
    # Must mention missingness hotspot or missing values
    assert "missing" in summary.lower()
