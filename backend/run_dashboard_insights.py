"""
Standalone CLI Runner for AI-Powered Dashboard Insights Generation

Demonstrates:
1. Single & multi-combination insight generation (>= 3 filter combinations).
2. Full batch processing across all dashboard filter combinations.
3. Missing/invalid data detection, historical comparison, and factuality verification.
4. Exporting structured JSON, CSV, and Markdown deliverables into ../outputs/.
"""

from __future__ import annotations

import argparse
import asyncio
import csv
import json
from pathlib import Path
from typing import Any, Dict, List

from app.services.dashboard_insights_service import (
    METRIC_COLUMNS,
    dashboard_insights_service,
    resolve_default_csv_path,
)


SAMPLE_THREE_COMBINATIONS: List[Dict[str, str]] = [
    {"Season": "Summer", "Cell": "Cell A", "Country": "India", "Supplier": "Supplier 1"},
    {"Season": "Summer", "Cell": "Cell A", "Country": "India", "Supplier": "Supplier 2"},
    {"Season": "Summer", "Cell": "Cell A", "Country": "USA", "Supplier": "Supplier 2"},
    {"Season": "Summer", "Cell": "Cell B", "Country": "India", "Supplier": "Supplier 1"},
]


def _render_markdown_report(
    sample_results: List[Dict[str, Any]],
    batch_result: Dict[str, Any],
) -> str:
    lines: List[str] = [
        "# AI-Powered Dashboard Insights Report",
        "",
        f"- **Generated At:** {batch_result['batch_metadata']['generated_at']}",
        f"- **Dataset Rows Processed:** {batch_result['batch_metadata']['dataset_rows']}",
        f"- **Filter Combinations Processed:** {batch_result['batch_metadata']['total_processed']}",
        "",
        "## Batch Executive Summary",
        "",
        f"- **Health Breakdown:** {json.dumps(batch_result['batch_summary']['status_counts'])}",
        f"- **Total Data Quality Alerts:** {batch_result['batch_summary']['total_data_quality_issues']}",
        "",
        "### Top Performing Combinations",
    ]
    for top in batch_result["batch_summary"]["top_performing"]:
        lines.append(
            f"- **{top['filter_key']}** (Score: {top['health_score']}/100) — {top['summary']}"
        )

    lines.append("")
    lines.append("### Highest Risk Combinations")
    for risk in batch_result["batch_summary"]["highest_risk"]:
        lines.append(
            f"- **{risk['filter_key']}** (Score: {risk['health_score']}/100) — {risk['summary']}"
        )

    lines.extend(["", "## Sample Filter Combination Insights (Highlighted Scenarios)", ""])
    for item in sample_results:
        lines.append(f"### {item['filter_key']} — `{item['health_status'].upper()}` ({item['health_score']}/100)")
        lines.append(f"- **Executive Summary:** {item['insights']['executive_summary']}")
        lines.append(f"- **Verification Mode:** `{item['verification']['mode']}` (passed={item['verification']['passed']})")
        if item["data_quality_issues"]:
            lines.append("- **Data Quality Alerts:**")
            for issue in item["data_quality_issues"]:
                lines.append(f"  - `[{issue['type']}]` {issue['message']}")
        lines.append("- **Metric Comparison (Previous vs. Current):**")
        for m in METRIC_COLUMNS:
            c = item["comparisons"][m]
            lines.append(
                f"  - **{m}:** {c['previous_formatted']} -> {c['current_formatted']} | Delta: {c['delta_formatted']} | Outcome: `{c['outcome']}` ({c['significance']})"
            )
        if item["patterns"]:
            lines.append("- **Detected Patterns:**")
            for p in item["patterns"]:
                lines.append(f"  - **{p['pattern']}:** {p['detail']}")
        if item["insights"]["recommended_actions"]:
            lines.append("- **Recommended Actions:**")
            for act in item["insights"]["recommended_actions"]:
                lines.append(f"  - {act}")
        lines.append("")

    return "\n".join(lines)


def _write_batch_csv(batch_result: Dict[str, Any], out_csv: Path) -> None:
    headers = [
        "filter_key",
        "Season",
        "Cell",
        "Country",
        "Supplier",
        "health_status",
        "health_score",
        "has_current",
        "has_previous",
        "data_quality_issues_count",
        "verification_mode",
        "Total Production_delta_pct",
        "Total Revenue_delta_pct",
        "Defect Rate_delta_pct",
        "Production Efficiency_delta_pct",
        "Supplier Performance_delta_pct",
        "executive_summary",
    ]
    with out_csv.open("w", newline="", encoding="utf-8") as fh:
        writer = csv.writer(fh)
        writer.writerow(headers)
        for item in batch_result["results"]:
            comps = item["comparisons"]
            writer.writerow(
                [
                    item["filter_key"],
                    item["filters"]["Season"],
                    item["filters"]["Cell"],
                    item["filters"]["Country"],
                    item["filters"]["Supplier"],
                    item["health_status"],
                    item["health_score"],
                    item["has_current"],
                    item["has_previous"],
                    len(item["data_quality_issues"]),
                    item["verification"]["mode"],
                    comps["Total Production"]["percent_change"],
                    comps["Total Revenue"]["percent_change"],
                    comps["Defect Rate"]["percent_change"],
                    comps["Production Efficiency"]["percent_change"],
                    comps["Supplier Performance"]["percent_change"],
                    item["insights"]["executive_summary"],
                ]
            )


async def main() -> None:
    parser = argparse.ArgumentParser(description="Run AI-Powered Dashboard Insights Generator")
    parser.add_argument(
        "--csv",
        type=Path,
        default=resolve_default_csv_path(),
        help="Path to dashboard_data.csv",
    )
    parser.add_argument(
        "--output-dir",
        type=Path,
        default=Path(__file__).resolve().parent.parent / "outputs",
        help="Directory for generated insight deliverables",
    )
    parser.add_argument(
        "--use-llm",
        action="store_true",
        help="Attempt LLM narrative enrichment via Ollama/Gemini (with factuality guardrails)",
    )
    args = parser.parse_args()

    df = dashboard_insights_service.load_csv(args.csv)
    args.output_dir.mkdir(parents=True, exist_ok=True)

    # 1. Generate insights for highlighted sample filter combinations (>= 3)
    sample_batch = await dashboard_insights_service.analyze_batch(
        filter_combinations=SAMPLE_THREE_COMBINATIONS,
        df=df,
        use_llm=args.use_llm,
    )

    # 2. Full batch processing across all filter combinations in the dataset
    full_batch = await dashboard_insights_service.analyze_batch(
        filter_combinations=None,
        df=df,
        use_llm=args.use_llm,
    )

    (args.output_dir / "sample_insights_combinations.json").write_text(
        json.dumps(sample_batch, indent=2), encoding="utf-8"
    )
    (args.output_dir / "batch_insights_all.json").write_text(
        json.dumps(full_batch, indent=2), encoding="utf-8"
    )
    _write_batch_csv(full_batch, args.output_dir / "batch_insights_summary.csv")
    (args.output_dir / "insights_report.md").write_text(
        _render_markdown_report(sample_batch["results"], full_batch), encoding="utf-8"
    )

    print(f"Loaded dataset: {args.csv} ({len(df)} rows)")
    print(f"Processed {full_batch['batch_metadata']['total_processed']} filter combinations.")
    print(f"Health summary: {full_batch['batch_summary']['status_counts']}")
    print(f"Outputs written to: {args.output_dir}")


if __name__ == "__main__":
    asyncio.run(main())
