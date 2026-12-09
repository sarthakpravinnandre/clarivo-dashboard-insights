import pandas as pd

from app.services.ai_auto_service import ai_processor


def test_auto_analyze_excludes_binary_from_outliers_and_correlations():
    # 400 rows, continuous + one-hot columns
    n = 400
    df = pd.DataFrame(
        {
            "Age": [30] * (n - 10) + [1000] * 10,
            "TenureMonths": [12] * n,
            "EmploymentStatus_Self-Employed": [0] * 200 + [1] * 200,
            "EmploymentStatus_Unemployed": [1] * 200 + [0] * 200,
        }
    )

    analysis = ai_processor._auto_analyze_data(df)

    # Outlier patterns should reference the continuous column, not the one-hot columns
    patterns = analysis.get("patterns", {}).get("detected_patterns", [])
    titles = [p.get("title", "") for p in patterns if isinstance(p, dict)]
    assert any("Outliers Detected in Age" in t for t in titles)
    assert not any("EmploymentStatus_Self-Employed" in t for t in titles)
    assert not any("EmploymentStatus_Unemployed" in t for t in titles)

    # Correlations are computed only on continuous numeric columns (TenureMonths is constant here)
    corrs = analysis.get("correlations", {}).get("strong_correlations", [])
    assert isinstance(corrs, list)
    assert corrs == []

    # Uniqueness is row-level uniqueness (% distinct rows)
    dq = analysis.get("data_quality", {})
    assert abs(dq.get("uniqueness", 0.0) - dq.get("row_uniqueness", 0.0)) < 1e-9
