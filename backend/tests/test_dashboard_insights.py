import pandas as pd
import pytest
from fastapi.testclient import TestClient

from app.services.dashboard_insights_service import DashboardInsightsService
from main import app


@pytest.fixture
def service() -> DashboardInsightsService:
    return DashboardInsightsService()


@pytest.mark.asyncio
async def test_exact_filter_association_and_polarity(service: DashboardInsightsService):
    df = pd.DataFrame(
        [
            {
                "Season": "Summer",
                "Cell": "Cell A",
                "Country": "India",
                "Supplier": "Supplier 1",
                "Period": "Previous",
                "Total Production": "12000",
                "Total Revenue": "480000",
                "Defect Rate": "3.4",
                "Production Efficiency": "84.2",
                "Supplier Performance": "82.0",
            },
            {
                "Season": "Summer",
                "Cell": "Cell A",
                "Country": "India",
                "Supplier": "Supplier 1",
                "Period": "Current",
                "Total Production": "14220",
                "Total Revenue": "586080",
                "Defect Rate": "1.9",
                "Production Efficiency": "90.0",
                "Supplier Performance": "89.0",
            },
            {
                "Season": "Winter",
                "Cell": "Cell B",
                "Country": "USA",
                "Supplier": "Supplier 2",
                "Period": "Previous",
                "Total Production": "1000",
                "Total Revenue": "50000",
                "Defect Rate": "2.0",
                "Production Efficiency": "80.0",
                "Supplier Performance": "85.0",
            },
            {
                "Season": "Winter",
                "Cell": "Cell B",
                "Country": "USA",
                "Supplier": "Supplier 2",
                "Period": "Current",
                "Total Production": "700",
                "Total Revenue": "30000",
                "Defect Rate": "7.5",
                "Production Efficiency": "70.0",
                "Supplier Performance": "65.0",
            },
        ]
    )

    summer_res = await service.analyze_filter_combination(
        "Summer", "Cell A", "India", "Supplier 1", df=df, use_llm=False
    )
    assert summer_res["filter_key"] == "Summer | Cell A | India | Supplier 1"
    assert summer_res["health_status"] == "healthy"
    # Defect rate decreased -> improvement
    assert summer_res["comparisons"]["Defect Rate"]["outcome"] == "improvement"
    assert summer_res["comparisons"]["Total Production"]["percent_change"] == 18.5
    assert "Winter" not in summer_res["insights"]["ai_narrative"]

    winter_res = await service.analyze_filter_combination(
        "Winter", "Cell B", "USA", "Supplier 2", df=df, use_llm=False
    )
    assert winter_res["health_status"] == "critical"
    assert winter_res["comparisons"]["Defect Rate"]["outcome"] == "concern"
    assert winter_res["comparisons"]["Supplier Performance"]["outcome"] == "concern"


@pytest.mark.asyncio
async def test_missing_and_invalid_values_handled_safely(service: DashboardInsightsService):
    df = pd.DataFrame(
        [
            {
                "Season": "  summer ",
                "Cell": "cell a",
                "Country": "usa",
                "Supplier": "supplier 2",
                "Period": "Previous",
                "Total Production": "-450",
                "Total Revenue": "510000",
                "Defect Rate": "3.1",
                "Production Efficiency": "85.0",
                "Supplier Performance": "err",
            },
            {
                "Season": "Summer",
                "Cell": "Cell A",
                "Country": "USA",
                "Supplier": "Supplier 2",
                "Period": "Current",
                "Total Production": "10900",
                "Total Revenue": "534100",
                "Defect Rate": "112.5",
                "Production Efficiency": "N/A",
                "Supplier Performance": "81.0",
            },
        ]
    )

    res = await service.analyze_filter_combination(
        "Summer", "Cell A", "USA", "Supplier 2", df=df, use_llm=False
    )
    assert res["found"] is True
    # Invalid negative production and >100% defect rate must be excluded (None), not averaged or compared
    assert res["comparisons"]["Total Production"]["previous"] is None
    assert res["comparisons"]["Total Production"]["outcome"] == "incomplete"
    assert res["comparisons"]["Defect Rate"]["current"] is None
    assert res["comparisons"]["Production Efficiency"]["current"] is None
    assert res["comparisons"]["Supplier Performance"]["previous"] is None
    # Valid Total Revenue still compared accurately
    assert res["comparisons"]["Total Revenue"]["outcome"] == "improvement"
    issue_types = {i["type"] for i in res["data_quality_issues"]}
    assert "invalid_out_of_range" in issue_types
    assert "invalid_non_numeric" in issue_types
    assert "missing_value" in issue_types
    assert "normalized_label" in issue_types


@pytest.mark.asyncio
async def test_missing_historical_period_handled(service: DashboardInsightsService):
    df = pd.DataFrame(
        [
            {
                "Season": "Summer",
                "Cell": "Cell B",
                "Country": "India",
                "Supplier": "Supplier 1",
                "Period": "Current",
                "Total Production": "9800",
                "Total Revenue": "392000",
                "Defect Rate": "2.5",
                "Production Efficiency": "87.2",
                "Supplier Performance": "86.0",
            }
        ]
    )

    res = await service.analyze_filter_combination(
        "Summer", "Cell B", "India", "Supplier 1", df=df, use_llm=False
    )
    assert res["has_current"] is True
    assert res["has_previous"] is False
    assert res["health_status"] == "incomplete"
    assert any(i["type"] == "missing_historical_period" for i in res["data_quality_issues"])


def test_verifier_rejects_hallucinated_and_leaked_insights(service: DashboardInsightsService):
    filters = {"Season": "Summer", "Cell": "Cell A", "Country": "India", "Supplier": "Supplier 1"}
    comparisons = {
        "Total Production": {
            "current": 14220.0,
            "previous": 12000.0,
            "absolute_change": 2220.0,
            "percent_change": 18.5,
            "outcome": "improvement",
        },
        "Defect Rate": {
            "current": 6.4,
            "previous": 2.8,
            "absolute_change": 3.6,
            "percent_change": 128.57,
            "outcome": "concern",
        },
    }
    options = {
        "Season": ["Summer", "Winter"],
        "Cell": ["Cell A", "Cell B"],
        "Country": ["India", "USA"],
        "Supplier": ["Supplier 1", "Supplier 2"],
    }

    bad_narrative = (
        "In Winter for Cell A, India, Supplier 1, Total Production surged 99.9% and "
        "Defect Rate improved significantly."
    )
    check = service.verify_ai_insight(bad_narrative, filters, comparisons, options)
    assert check["passed"] is False
    failed = {c["check"] for c in check["checks"] if not c["passed"]}
    assert "filter_association" in failed
    assert "metric_polarity" in failed
    assert "numeric_grounding" in failed


@pytest.mark.asyncio
async def test_batch_processing_default_dataset(service: DashboardInsightsService):
    batch = await service.analyze_batch(use_llm=False)
    assert batch["batch_metadata"]["total_processed"] == 16
    assert "Summer | Cell A | India | Supplier 1" in batch["results_by_filter_key"]
    assert "Winter | Cell B | USA | Supplier 2" in batch["results_by_filter_key"]
    for key, item in batch["results_by_filter_key"].items():
        assert item["filter_key"] == key
        assert item["verification"]["passed"] is True


def test_api_endpoints_work():
    client = TestClient(app)

    resp = client.get("/api/v1/dashboard-insights/filters")
    assert resp.status_code == 200
    meta = resp.json()
    assert meta["total_combinations"] == 16
    assert "Summer" in meta["filter_options"]["Season"]

    resp_single = client.post(
        "/api/v1/dashboard-insights/analyze",
        json={
            "season": "Summer",
            "cell": "Cell A",
            "country": "India",
            "supplier": "Supplier 1",
            "use_llm": False,
        },
    )
    assert resp_single.status_code == 200
    data = resp_single.json()
    assert data["filter_key"] == "Summer | Cell A | India | Supplier 1"
    assert data["health_status"] == "healthy"
    assert data["verification"]["passed"] is True

    resp_batch = client.post(
        "/api/v1/dashboard-insights/batch",
        json={
            "filter_combinations": [
                {"Season": "Summer", "Cell": "Cell A", "Country": "India", "Supplier": "Supplier 1"},
                {"Season": "Summer", "Cell": "Cell A", "Country": "India", "Supplier": "Supplier 2"},
                {"Season": "Winter", "Cell": "Cell A", "Country": "USA", "Supplier": "Supplier 2"},
            ],
            "use_llm": False,
        },
    )
    assert resp_batch.status_code == 200
    batch_data = resp_batch.json()
    assert batch_data["batch_metadata"]["total_processed"] == 3


def test_ai_insights_chat_works_offline(monkeypatch):
    from app.services.openrouter_service import openrouter_service

    monkeypatch.setattr(openrouter_service, "is_configured", lambda override=None: False)
    client = TestClient(app)
    seed_resp = client.post("/api/v1/dashboard-insights/seed-sample-dataset")
    assert seed_resp.status_code == 200
    dataset_id = seed_resp.json()["dataset_id"]

    # Greeting / general insights query
    chat_hi = client.post(
        f"/api/v1/datasets/{dataset_id}/chat",
        json={"dataset_id": dataset_id, "query": "hi"},
    )
    assert chat_hi.status_code == 200
    hi_text = chat_hi.json()["response"]
    assert "AI service is currently unavailable" not in hi_text
    assert "Top Performing Combinations" in hi_text

    # Specific filter combination query in AI Insights chat
    chat_filter = client.post(
        f"/api/v1/datasets/{dataset_id}/chat",
        json={"dataset_id": dataset_id, "query": "Analyze Summer Cell A India Supplier 1"},
    )
    assert chat_filter.status_code == 200
    filter_text = chat_filter.json()["response"]
    assert "Summer | Cell A | India | Supplier 1" in filter_text
    assert "14,220 units" in filter_text
    assert "1.9%" in filter_text


def test_openrouter_configured_and_health():
    client = TestClient(app)
    status_resp = client.get("/api/v1/security/openrouter-key/status")
    assert status_resp.status_code == 200
    assert status_resp.json()["configured"] is True

    health_resp = client.get("/api/v1/ai-insights/health")
    assert health_resp.status_code == 200
    caps = health_resp.json()["ai_capabilities"]
    assert caps["openrouter"]["configured"] is True
    assert caps["status"] in {"online_only", "full"}


@pytest.mark.asyncio
async def test_single_column_snake_case_csv_supported(service: DashboardInsightsService):
    df_packed = pd.DataFrame(
        {
            "season,cell,country,supplier,period,total_production,total_revenue,defect_rate,production_efficiency,supplier_performance": [
                "Summer,Cell A,India,Supplier 1,Previous,10000,800000,2.5,87,85",
                "Summer,Cell A,India,Supplier 1,Current,12000,850000,3.5,92,87",
                "Winter,Cell B,India,Supplier 1,Previous,8000,600000,,78,79",
                "Winter,Cell B,India,Supplier 1,Current,10000,750000,3.8,84,85",
            ]
        }
    )
    batch = await service.analyze_batch(df=df_packed, use_llm=False)
    assert batch["batch_metadata"]["total_processed"] == 2
    s1 = batch["results_by_filter_key"]["Summer | Cell A | India | Supplier 1"]
    assert s1["comparisons"]["Total Production"]["percent_change"] == 20.0
    assert s1["comparisons"]["Defect Rate"]["outcome"] == "concern"
    w1 = batch["results_by_filter_key"]["Winter | Cell B | India | Supplier 1"]
    assert w1["comparisons"]["Defect Rate"]["outcome"] == "incomplete"
