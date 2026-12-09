"""
AI-Powered Dashboard Insights Generation Service

Processes dashboard business metrics across filter combinations
(Season, Cell, Country, Supplier) comparing Current vs. Previous
reporting periods, handling missing/invalid data, detecting significant
operational patterns, verifying AI-generated narratives against ground-truth
numbers, and supporting efficient batch processing.
"""

from __future__ import annotations

import asyncio
import hashlib
import io
import json
import logging
import math
import re
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

import numpy as np
import pandas as pd

logger = logging.getLogger(__name__)

FILTER_COLUMNS: Tuple[str, ...] = ("Season", "Cell", "Country", "Supplier")
PERIOD_COLUMN = "Period"
METRIC_COLUMNS: Tuple[str, ...] = (
    "Total Production",
    "Total Revenue",
    "Defect Rate",
    "Production Efficiency",
    "Supplier Performance",
)

MISSING_TOKENS = {"", "na", "n/a", "null", "none", "nan", "-", "--"}


@dataclass(frozen=True)
class MetricSpec:
    name: str
    unit: str
    polarity: str  # "higher_is_better" | "lower_is_better"
    min_value: float
    max_value: Optional[float]
    sig_pct_threshold: float
    crit_pct_threshold: float
    sig_abs_threshold: Optional[float] = None
    crit_abs_threshold: Optional[float] = None
    stable_pct_band: float = 2.0
    stable_abs_band: Optional[float] = None


METRIC_SPECS: Dict[str, MetricSpec] = {
    "Total Production": MetricSpec(
        name="Total Production",
        unit="units",
        polarity="higher_is_better",
        min_value=0.0,
        max_value=None,
        sig_pct_threshold=10.0,
        crit_pct_threshold=20.0,
        stable_pct_band=2.0,
    ),
    "Total Revenue": MetricSpec(
        name="Total Revenue",
        unit="$",
        polarity="higher_is_better",
        min_value=0.0,
        max_value=None,
        sig_pct_threshold=10.0,
        crit_pct_threshold=20.0,
        stable_pct_band=2.0,
    ),
    "Defect Rate": MetricSpec(
        name="Defect Rate",
        unit="%",
        polarity="lower_is_better",
        min_value=0.0,
        max_value=100.0,
        sig_pct_threshold=20.0,
        crit_pct_threshold=50.0,
        sig_abs_threshold=1.0,
        crit_abs_threshold=2.5,
        stable_pct_band=5.0,
        stable_abs_band=0.3,
    ),
    "Production Efficiency": MetricSpec(
        name="Production Efficiency",
        unit="%",
        polarity="higher_is_better",
        min_value=0.0,
        max_value=100.0,
        sig_pct_threshold=5.0,
        crit_pct_threshold=10.0,
        sig_abs_threshold=3.0,
        crit_abs_threshold=6.0,
        stable_pct_band=1.5,
        stable_abs_band=1.0,
    ),
    "Supplier Performance": MetricSpec(
        name="Supplier Performance",
        unit="pts",
        polarity="higher_is_better",
        min_value=0.0,
        max_value=100.0,
        sig_pct_threshold=5.0,
        crit_pct_threshold=12.0,
        sig_abs_threshold=4.0,
        crit_abs_threshold=8.0,
        stable_pct_band=1.5,
        stable_abs_band=1.0,
    ),
}


def resolve_default_csv_path() -> Path:
    """Locate dashboard_data.csv in project root or backend/data."""
    service_path = Path(__file__).resolve()
    candidates = [
        service_path.parents[3] / "dashboard_data.csv",  # repo root
        service_path.parents[2] / "data" / "dashboard_data.csv",  # backend/data
        Path.cwd() / "dashboard_data.csv",
        Path.cwd().parent / "dashboard_data.csv",
    ]
    for path in candidates:
        if path.exists() and path.is_file():
            return path
    return candidates[0]


def canonicalize_filter_value(column: str, value: Any) -> str:
    """Normalize filter labels while preserving domain conventions (e.g., USA, Cell A)."""
    if value is None or (isinstance(value, float) and math.isnan(value)):
        return ""
    text = re.sub(r"\s+", " ", str(value).strip())
    if not text:
        return ""

    low = text.lower()
    if column == "Country":
        if low in {"usa", "us", "u.s.a", "u.s.", "united states"}:
            return "USA"
        if low in {"uk", "u.k."}:
            return "UK"
        return text.title()
    if column == "Cell":
        # e.g., "cell a" -> "Cell A"
        m = re.match(r"^cell\s*([a-z0-9]+)$", low)
        if m:
            return f"Cell {m.group(1).upper()}"
        return text.title()
    if column == "Supplier":
        m = re.match(r"^supplier\s*([a-z0-9]+)$", low)
        if m:
            return f"Supplier {m.group(1).upper()}"
        return text.title()
    if column == "Season":
        return text.title()
    if column == PERIOD_COLUMN:
        if low in {"curr", "current", "present", "now"}:
            return "Current"
        if low in {"prev", "previous", "prior", "historical", "history"}:
            return "Previous"
        return text.title()
    return text


def make_filter_key(filters: Dict[str, str]) -> str:
    """Canonical composite string key for a filter combination."""
    return " | ".join(filters.get(col, "") for col in FILTER_COLUMNS)


def _format_metric(metric_name: str, value: Optional[float]) -> str:
    if value is None:
        return "N/A"
    if metric_name == "Total Revenue":
        return f"${value:,.0f}"
    if metric_name == "Total Production":
        return f"{value:,.0f} units"
    if metric_name in {"Defect Rate", "Production Efficiency"}:
        return f"{value:.1f}%"
    return f"{value:.1f} pts"


def _format_delta(metric_name: str, abs_change: Optional[float], pct_change: Optional[float]) -> str:
    if abs_change is None:
        return "N/A"
    sign = "+" if abs_change > 0 else ""
    if metric_name == "Total Revenue":
        abs_str = f"{sign}${abs_change:,.0f}" if abs_change >= 0 else f"-${abs(abs_change):,.0f}"
    elif metric_name == "Total Production":
        abs_str = f"{sign}{abs_change:,.0f} units"
    elif metric_name in {"Defect Rate", "Production Efficiency"}:
        abs_str = f"{sign}{abs_change:.2f} pp"
    else:
        abs_str = f"{sign}{abs_change:.2f} pts"

    if pct_change is not None:
        pct_sign = "+" if pct_change > 0 else ""
        return f"{abs_str} ({pct_sign}{pct_change:.1f}%)"
    return abs_str


CANONICAL_COLUMN_ALIASES: Dict[str, str] = {
    "season": "Season",
    "cell": "Cell",
    "country": "Country",
    "supplier": "Supplier",
    "period": "Period",
    "total_production": "Total Production",
    "totalproduction": "Total Production",
    "total_revenue": "Total Revenue",
    "totalrevenue": "Total Revenue",
    "defect_rate": "Defect Rate",
    "defectrate": "Defect Rate",
    "production_efficiency": "Production Efficiency",
    "productionefficiency": "Production Efficiency",
    "supplier_performance": "Supplier Performance",
    "supplierperformance": "Supplier Performance",
}


def normalize_dashboard_dataframe(df: pd.DataFrame) -> pd.DataFrame:
    """
    Unpack single-column comma-delimited DataFrames (from outer-quoted CSV exports)
    and normalize snake_case / lowercase column names to canonical dashboard headers.
    """
    work = df.copy()
    if "_row_id" in work.columns:
        work = work.drop(columns=["_row_id"])

    # Unpack outer-quoted single-column CSV (e.g. col0 = 'season,cell,country,...')
    if len(work.columns) == 1 and "," in str(work.columns[0]):
        header_line = str(work.columns[0]).strip().strip('"').strip("'")
        row_lines = [
            str(val).strip().strip('"').strip("'")
            for val in work.iloc[:, 0].tolist()
            if pd.notna(val) and str(val).strip()
        ]
        csv_text = "\n".join([header_line, *row_lines])
        work = pd.read_csv(io.StringIO(csv_text), dtype=str, keep_default_na=False)

    rename_map: Dict[str, str] = {}
    for col in work.columns:
        norm = re.sub(r"[^a-z0-9]+", "_", str(col).strip().lower()).strip("_")
        if norm in CANONICAL_COLUMN_ALIASES:
            rename_map[col] = CANONICAL_COLUMN_ALIASES[norm]
        else:
            no_sep = norm.replace("_", "")
            if no_sep in CANONICAL_COLUMN_ALIASES:
                rename_map[col] = CANONICAL_COLUMN_ALIASES[no_sep]

    if rename_map:
        work = work.rename(columns=rename_map)

    return work


class DashboardDatasetIndex:
    """
    Cleaned, validated, O(1)-indexed representation of dashboard_data.csv.
    Ensures strict isolation between filter combinations and records all
    missing/invalid/normalized data issues per filter combination.
    """

    def __init__(self, df: pd.DataFrame):
        normalized_df = normalize_dashboard_dataframe(df)
        self.raw_row_count = int(len(normalized_df))
        self.records: Dict[Tuple[str, str, str, str], Dict[str, Any]] = {}
        self.filter_options: Dict[str, List[str]] = {c: [] for c in FILTER_COLUMNS}
        self.all_combinations: List[Dict[str, str]] = []
        self.global_issues: List[Dict[str, Any]] = []
        self._fingerprint = self._compute_fingerprint(normalized_df)
        self._build_index(normalized_df)

    @staticmethod
    def _compute_fingerprint(df: pd.DataFrame) -> str:
        raw = f"{len(df)}|{list(df.columns)}|{df.head(50).to_json(default_handler=str)}"
        return hashlib.sha1(raw.encode("utf-8", errors="ignore")).hexdigest()[:16]

    def _build_index(self, raw_df: pd.DataFrame) -> None:
        missing_cols = [
            c for c in (*FILTER_COLUMNS, PERIOD_COLUMN, *METRIC_COLUMNS) if c not in raw_df.columns
        ]
        if missing_cols:
            raise ValueError(f"Dataset is missing required columns: {', '.join(missing_cols)}")

        option_sets: Dict[str, set] = {c: set() for c in FILTER_COLUMNS}

        for row_idx, raw_row in raw_df.iterrows():
            row_num = int(row_idx) + 1 if isinstance(row_idx, (int, np.integer)) else str(row_idx)
            row_issues: List[Dict[str, Any]] = []

            filters: Dict[str, str] = {}
            missing_filter = False
            for col in FILTER_COLUMNS:
                raw_val = raw_row.get(col)
                norm_val = canonicalize_filter_value(col, raw_val)
                if not norm_val:
                    missing_filter = True
                    row_issues.append(
                        {
                            "type": "missing_filter",
                            "column": col,
                            "row": row_num,
                            "message": f"Row {row_num} has missing filter column '{col}'.",
                        }
                    )
                elif isinstance(raw_val, str) and raw_val != norm_val:
                    row_issues.append(
                        {
                            "type": "normalized_label",
                            "column": col,
                            "row": row_num,
                            "raw": raw_val,
                            "normalized": norm_val,
                            "message": f"Normalized '{col}' value '{raw_val}' -> '{norm_val}'.",
                        }
                    )
                filters[col] = norm_val

            period = canonicalize_filter_value(PERIOD_COLUMN, raw_row.get(PERIOD_COLUMN))
            if period not in {"Current", "Previous"}:
                row_issues.append(
                    {
                        "type": "invalid_period",
                        "column": PERIOD_COLUMN,
                        "row": row_num,
                        "raw": str(raw_row.get(PERIOD_COLUMN)),
                        "message": f"Row {row_num} has unrecognized Period '{raw_row.get(PERIOD_COLUMN)}' (expected Current or Previous).",
                    }
                )
                self.global_issues.extend(row_issues)
                continue

            if missing_filter:
                self.global_issues.extend(row_issues)
                continue

            key = tuple(filters[col] for col in FILTER_COLUMNS)
            for col in FILTER_COLUMNS:
                option_sets[col].add(filters[col])

            cleaned_metrics: Dict[str, Optional[float]] = {}
            non_null_metric_count = 0
            for metric_col in METRIC_COLUMNS:
                spec = METRIC_SPECS[metric_col]
                raw_val = raw_row.get(metric_col)
                parsed_val, issue = self._validate_metric(metric_col, spec, raw_val, period, row_num)
                cleaned_metrics[metric_col] = parsed_val
                if parsed_val is not None:
                    non_null_metric_count += 1
                if issue:
                    row_issues.append(issue)

            if key not in self.records:
                self.records[key] = {
                    "filters": filters,
                    "filter_key": make_filter_key(filters),
                    "Current": None,
                    "Previous": None,
                    "issues": [],
                    "_completeness": {"Current": -1, "Previous": -1},
                }

            bucket = self.records[key]
            bucket["issues"].extend(row_issues)

            existing = bucket[period]
            if existing is not None:
                bucket["issues"].append(
                    {
                        "type": "duplicate_period",
                        "period": period,
                        "row": row_num,
                        "message": (
                            f"Duplicate '{period}' record found at row {row_num} for "
                            f"{bucket['filter_key']}; retained the more complete record."
                        ),
                    }
                )
                if non_null_metric_count <= bucket["_completeness"][period]:
                    continue

            bucket[period] = cleaned_metrics
            bucket["_completeness"][period] = non_null_metric_count

        for col in FILTER_COLUMNS:
            self.filter_options[col] = sorted(option_sets[col])

        self.all_combinations = [
            self.records[k]["filters"] for k in sorted(self.records.keys())
        ]

    @staticmethod
    def _validate_metric(
        col: str,
        spec: MetricSpec,
        raw_val: Any,
        period: str,
        row_num: Any,
    ) -> Tuple[Optional[float], Optional[Dict[str, Any]]]:
        if raw_val is None or (isinstance(raw_val, float) and math.isnan(raw_val)):
            return None, {
                "type": "missing_value",
                "column": col,
                "period": period,
                "row": row_num,
                "message": f"Missing '{col}' value in {period} period (row {row_num}).",
            }

        if isinstance(raw_val, str) and raw_val.strip().lower() in MISSING_TOKENS:
            return None, {
                "type": "missing_value",
                "column": col,
                "period": period,
                "row": row_num,
                "raw": raw_val,
                "message": f"Missing '{col}' value ('{raw_val}') in {period} period (row {row_num}).",
            }

        try:
            numeric = float(str(raw_val).replace(",", "").replace("$", "").replace("%", "").strip())
            if not math.isfinite(numeric):
                raise ValueError("Non-finite value")
        except (TypeError, ValueError):
            return None, {
                "type": "invalid_non_numeric",
                "column": col,
                "period": period,
                "row": row_num,
                "raw": str(raw_val),
                "message": f"Invalid non-numeric '{col}' value '{raw_val}' in {period} period (row {row_num}); excluded from calculation.",
            }

        if numeric < spec.min_value:
            return None, {
                "type": "invalid_out_of_range",
                "column": col,
                "period": period,
                "row": row_num,
                "raw": numeric,
                "message": (
                    f"Invalid negative/out-of-range '{col}' value ({numeric}) in {period} period "
                    f"(row {row_num}, expected >= {spec.min_value}); excluded from calculation."
                ),
            }

        if spec.max_value is not None and numeric > spec.max_value:
            return None, {
                "type": "invalid_out_of_range",
                "column": col,
                "period": period,
                "row": row_num,
                "raw": numeric,
                "message": (
                    f"Invalid out-of-range '{col}' value ({numeric}) in {period} period "
                    f"(row {row_num}, expected <= {spec.max_value}); excluded from calculation."
                ),
            }

        return round(numeric, 4), None


class DashboardInsightsService:
    """
    Core analytical & AI-grounded insight generation service for dashboard filters.
    """

    def __init__(self):
        self._index_cache: Dict[str, DashboardDatasetIndex] = {}

    def load_csv(self, csv_path: Optional[Path] = None) -> pd.DataFrame:
        path = Path(csv_path) if csv_path else resolve_default_csv_path()
        if not path.exists():
            raise FileNotFoundError(f"Dashboard dataset not found at: {path}")
        return pd.read_csv(path, dtype=str, keep_default_na=False)

    def build_index(self, df: pd.DataFrame, cache_key: Optional[str] = None) -> DashboardDatasetIndex:
        idx = DashboardDatasetIndex(df)
        if cache_key:
            self._index_cache[cache_key] = idx
        return idx

    def get_default_index(self) -> Tuple[DashboardDatasetIndex, Path]:
        path = resolve_default_csv_path()
        stat = path.stat()
        cache_key = f"{path}:{stat.st_mtime_ns}:{stat.st_size}"
        if cache_key not in self._index_cache:
            df = self.load_csv(path)
            self._index_cache[cache_key] = DashboardDatasetIndex(df)
        return self._index_cache[cache_key], path

    def get_filter_metadata(self, df: Optional[pd.DataFrame] = None) -> Dict[str, Any]:
        if df is not None:
            index = self.build_index(df)
            source = "custom_dataset"
        else:
            index, path = self.get_default_index()
            source = str(path)

        return {
            "source": source,
            "total_rows": index.raw_row_count,
            "total_combinations": len(index.all_combinations),
            "filter_options": index.filter_options,
            "combinations": index.all_combinations,
            "metrics": list(METRIC_COLUMNS),
        }

    def _compare_metric(
        self,
        metric_name: str,
        current_val: Optional[float],
        previous_val: Optional[float],
    ) -> Dict[str, Any]:
        spec = METRIC_SPECS[metric_name]

        if current_val is None or previous_val is None:
            missing_in = []
            if current_val is None:
                missing_in.append("Current")
            if previous_val is None:
                missing_in.append("Previous")
            return {
                "metric": metric_name,
                "unit": spec.unit,
                "polarity": spec.polarity,
                "current": current_val,
                "previous": previous_val,
                "current_formatted": _format_metric(metric_name, current_val),
                "previous_formatted": _format_metric(metric_name, previous_val),
                "absolute_change": None,
                "percent_change": None,
                "delta_formatted": "N/A (incomplete data)",
                "direction": "unavailable",
                "outcome": "incomplete",
                "significance": "unavailable",
                "missing_periods": missing_in,
            }

        abs_change = round(current_val - previous_val, 4)
        if previous_val != 0:
            pct_change = round((abs_change / abs(previous_val)) * 100.0, 2)
        else:
            pct_change = None if abs_change == 0 else (100.0 if abs_change > 0 else -100.0)

        if abs_change > 0:
            direction = "increased"
        elif abs_change < 0:
            direction = "decreased"
        else:
            direction = "unchanged"

        # Determine stability vs improvement vs concern
        abs_mag = abs(abs_change)
        pct_mag = abs(pct_change) if pct_change is not None else 0.0

        is_stable = pct_mag < spec.stable_pct_band and (
            spec.stable_abs_band is None or abs_mag < spec.stable_abs_band
        )

        if is_stable or abs_change == 0:
            outcome = "stable"
        elif spec.polarity == "higher_is_better":
            outcome = "improvement" if abs_change > 0 else "concern"
        else:  # lower_is_better (e.g., Defect Rate)
            outcome = "improvement" if abs_change < 0 else "concern"

        # Significance tier
        is_crit = pct_mag >= spec.crit_pct_threshold or (
            spec.crit_abs_threshold is not None and abs_mag >= spec.crit_abs_threshold
        )
        is_sig = pct_mag >= spec.sig_pct_threshold or (
            spec.sig_abs_threshold is not None and abs_mag >= spec.sig_abs_threshold
        )
        if is_crit:
            significance = "critical"
        elif is_sig:
            significance = "significant"
        elif not is_stable:
            significance = "moderate"
        else:
            significance = "minor"

        return {
            "metric": metric_name,
            "unit": spec.unit,
            "polarity": spec.polarity,
            "current": current_val,
            "previous": previous_val,
            "current_formatted": _format_metric(metric_name, current_val),
            "previous_formatted": _format_metric(metric_name, previous_val),
            "absolute_change": abs_change,
            "percent_change": pct_change,
            "delta_formatted": _format_delta(metric_name, abs_change, pct_change),
            "direction": direction,
            "outcome": outcome,
            "significance": significance,
            "missing_periods": [],
        }

    @staticmethod
    def _detect_patterns(comparisons: Dict[str, Dict[str, Any]]) -> List[Dict[str, str]]:
        patterns: List[Dict[str, str]] = []
        prod = comparisons["Total Production"]
        rev = comparisons["Total Revenue"]
        defect = comparisons["Defect Rate"]
        eff = comparisons["Production Efficiency"]
        supp = comparisons["Supplier Performance"]

        # 1. Volume vs Quality trade-off
        if (
            prod["outcome"] == "improvement"
            and prod["significance"] in {"significant", "critical"}
            and (defect["outcome"] == "concern" or eff["outcome"] == "concern")
        ):
            patterns.append(
                {
                    "pattern": "Volume-Quality Trade-off",
                    "severity": "warning",
                    "detail": (
                        f"Production expanded ({prod['delta_formatted']}), but quality/efficiency degraded "
                        f"(Defect Rate: {defect['delta_formatted']}, Efficiency: {eff['delta_formatted']}). "
                        "Scaling output may be straining line capacity or QA checks."
                    ),
                }
            )

        # 2. Revenue-per-unit compression
        if (
            prod["outcome"] == "improvement"
            and rev["outcome"] == "concern"
            and prod["absolute_change"] is not None
            and rev["absolute_change"] is not None
        ):
            patterns.append(
                {
                    "pattern": "Revenue-per-Unit Compression",
                    "severity": "warning",
                    "detail": (
                        f"Total Production rose ({prod['delta_formatted']}) while Total Revenue declined "
                        f"({rev['delta_formatted']}), indicating potential pricing pressure, product-mix shift, or discounting."
                    ),
                }
            )

        # 3. Supplier-driven quality risk
        if (
            supp["outcome"] == "concern"
            and supp["significance"] in {"significant", "critical"}
            and defect["outcome"] == "concern"
        ):
            patterns.append(
                {
                    "pattern": "Supplier-Driven Quality Risk",
                    "severity": "critical",
                    "detail": (
                        f"Supplier Performance declined ({supp['delta_formatted']}) alongside rising Defect Rate "
                        f"({defect['delta_formatted']}), pointing toward upstream raw-material or vendor SLAs."
                    ),
                }
            )

        # 4. Broad operational turnaround / excellence
        complete_outcomes = [c["outcome"] for c in comparisons.values() if c["outcome"] != "incomplete"]
        if len(complete_outcomes) >= 4 and all(o in {"improvement", "stable"} for o in complete_outcomes):
            imp_count = sum(1 for o in complete_outcomes if o == "improvement")
            if imp_count >= 3:
                patterns.append(
                    {
                        "pattern": "Broad Operational Excellence",
                        "severity": "positive",
                        "detail": (
                            f"{imp_count} tracked metrics improved with zero regressions, reflecting balanced gains across "
                            "throughput, commercial value, quality, and vendor execution."
                        ),
                    }
                )

        # 5. Broad multi-metric deterioration
        concern_count = sum(1 for o in complete_outcomes if o == "concern")
        if concern_count >= 4:
            patterns.append(
                {
                    "pattern": "Systemic Performance Decline",
                    "severity": "critical",
                    "detail": (
                        f"{concern_count} of {len(complete_outcomes)} comparable metrics deteriorated simultaneously, "
                        "warranting immediate root-cause investigation across cell operations and supplier inputs."
                    ),
                }
            )

        return patterns

    @staticmethod
    def _classify_health(
        comparisons: Dict[str, Dict[str, Any]],
        has_previous: bool,
        has_current: bool,
        issues: List[Dict[str, Any]],
    ) -> Tuple[str, float]:
        if not has_current or not has_previous:
            return "incomplete", 50.0

        comparable = [c for c in comparisons.values() if c["outcome"] != "incomplete"]
        if not comparable:
            return "incomplete", 50.0

        score = 70.0
        crit_concerns = 0
        concerns = 0
        for c in comparable:
            if c["outcome"] == "improvement":
                score += 10.0 if c["significance"] in {"significant", "critical"} else 5.0
            elif c["outcome"] == "concern":
                concerns += 1
                if c["significance"] == "critical":
                    crit_concerns += 1
                    score -= 18.0
                elif c["significance"] == "significant":
                    score -= 12.0
                else:
                    score -= 6.0

        severe_data_issues = sum(
            1 for i in issues if i.get("type") in {"invalid_out_of_range", "invalid_non_numeric", "missing_value"}
        )
        score = max(0.0, min(100.0, round(score - severe_data_issues * 2.0, 1)))

        if crit_concerns >= 1 or concerns >= 3 or score < 50:
            return "critical", score
        if concerns >= 1 or severe_data_issues > 0 or score < 72:
            return "watch", score
        return "healthy", score

    @staticmethod
    def _build_deterministic_narrative(
        filters: Dict[str, str],
        comparisons: Dict[str, Dict[str, Any]],
        patterns: List[Dict[str, str]],
        issues: List[Dict[str, Any]],
        health_status: str,
        has_current: bool,
        has_previous: bool,
    ) -> Dict[str, Any]:
        label = make_filter_key(filters)
        improvements: List[str] = []
        concerns: List[str] = []
        stable_notes: List[str] = []
        incomplete_notes: List[str] = []
        recommendations: List[str] = []

        for metric_name in METRIC_COLUMNS:
            comp = comparisons[metric_name]
            if comp["outcome"] == "incomplete":
                incomplete_notes.append(
                    f"{metric_name}: Current={comp['current_formatted']}, Previous={comp['previous_formatted']} "
                    f"(comparison unavailable due to missing {', '.join(comp['missing_periods'])} data)."
                )
            elif comp["outcome"] == "improvement":
                improvements.append(
                    f"{metric_name} improved from {comp['previous_formatted']} to {comp['current_formatted']} "
                    f"({comp['delta_formatted']}, {comp['significance']})."
                )
            elif comp["outcome"] == "concern":
                concerns.append(
                    f"{metric_name} worsened from {comp['previous_formatted']} to {comp['current_formatted']} "
                    f"({comp['delta_formatted']}, {comp['significance']})."
                )
            else:
                stable_notes.append(
                    f"{metric_name} remained stable ({comp['previous_formatted']} -> {comp['current_formatted']}, {comp['delta_formatted']})."
                )

        if not has_previous:
            exec_summary = (
                f"For {label}, only Current period metrics are available; historical comparison cannot be completed "
                "until Previous period records are supplied."
            )
        elif not has_current:
            exec_summary = (
                f"For {label}, only Previous period metrics exist; Current reporting period data is missing."
            )
        else:
            status_phrase = {
                "healthy": "strong positive momentum",
                "watch": "mixed performance requiring targeted attention",
                "critical": "significant operational concerns requiring immediate intervention",
                "incomplete": "partial performance visibility due to missing/invalid metric values",
            }.get(health_status, "measured performance")
            exec_summary = (
                f"For {label}, current vs. historical performance reflects {status_phrase}: "
                f"{len(improvements)} improvement(s), {len(concerns)} concern(s), and {len(stable_notes)} stable metric(s)."
            )

        # Actionable recommendations
        if comparisons["Defect Rate"]["outcome"] == "concern":
            recommendations.append(
                f"Audit quality control checkpoints in {filters['Cell']} ({filters['Country']}) and inspect incoming batches from {filters['Supplier']} to curb the Defect Rate increase ({comparisons['Defect Rate']['delta_formatted']})."
            )
        if comparisons["Supplier Performance"]["outcome"] == "concern":
            recommendations.append(
                f"Initiate a vendor performance review with {filters['Supplier']} for {filters['Season']} ({filters['Country']}) addressing the {comparisons['Supplier Performance']['delta_formatted']} score drop."
            )
        if comparisons["Production Efficiency"]["outcome"] == "concern":
            recommendations.append(
                f"Review line downtime, changeover times, and staffing utilization in {filters['Cell']} to recover Production Efficiency ({comparisons['Production Efficiency']['delta_formatted']})."
            )
        if comparisons["Total Revenue"]["outcome"] == "concern" and comparisons["Total Production"]["outcome"] != "concern":
            recommendations.append(
                "Evaluate realized unit pricing, order mix, and discount leakage since output held steady or grew while Total Revenue contracted."
            )
        if any(i["type"] in {"missing_value", "invalid_out_of_range", "invalid_non_numeric"} for i in issues):
            recommendations.append(
                f"Remediate {len(issues)} data quality issue(s) flagged for {label} in upstream ETL pipelines before executive sign-off."
            )
        if not recommendations and improvements:
            recommendations.append(
                f"Document and replicate best practices from {label} across peer cells and suppliers."
            )

        key_insights: List[str] = [exec_summary]
        key_insights.extend(improvements[:3])
        key_insights.extend(concerns[:3])
        for p in patterns:
            key_insights.append(f"[{p['pattern']}] {p['detail']}")
        if incomplete_notes:
            key_insights.append(incomplete_notes[0])

        return {
            "executive_summary": exec_summary,
            "key_insights": key_insights,
            "improvements": improvements,
            "concerns": concerns,
            "stable_metrics": stable_notes,
            "incomplete_metrics": incomplete_notes,
            "recommended_actions": recommendations,
        }

    @staticmethod
    def verify_ai_insight(
        narrative: str,
        filters: Dict[str, str],
        comparisons: Dict[str, Dict[str, Any]],
        all_known_options: Dict[str, List[str]],
    ) -> Dict[str, Any]:
        """
        Guardrail against incorrect or unsupported AI-generated insights:
        1) Filter binding check: narrative must reference the requested filters and must NOT
           mention competing filter values (cross-filter contamination).
        2) Polarity check: must not claim a worsening metric 'improved' or vice-versa.
        3) Numeric grounding check: every numeric token mentioned in the narrative must match
           an observed metric value or delta within tolerance.
        """
        checks: List[Dict[str, Any]] = []
        low_text = (narrative or "").lower()

        # Check 1: Filter binding & no cross-filter leakage
        missing_filters = [
            f"{col}={val}" for col, val in filters.items() if val and val.lower() not in low_text
        ]
        leaked_filters: List[str] = []
        for col, options in all_known_options.items():
            selected = filters.get(col, "")
            for opt in options:
                if opt and opt.lower() != selected.lower():
                    # Match whole word/phrase to avoid substring false positives
                    if re.search(rf"\b{re.escape(opt.lower())}\b", low_text):
                        leaked_filters.append(f"{col}={opt}")

        filter_ok = len(missing_filters) == 0 and len(leaked_filters) == 0
        checks.append(
            {
                "check": "filter_association",
                "passed": filter_ok,
                "detail": (
                    "Exact filter match confirmed."
                    if filter_ok
                    else f"Missing filters: {missing_filters}; conflicting filter mentions: {leaked_filters}"
                ),
            }
        )

        # Check 2: Polarity consistency for significant changes
        polarity_errors: List[str] = []
        for metric_name, comp in comparisons.items():
            if comp["outcome"] not in {"improvement", "concern"}:
                continue
            m_low = metric_name.lower()
            for sentence in re.split(r"[.!?\n]+", low_text):
                if m_low in sentence:
                    if comp["outcome"] == "concern" and any(
                        w in sentence for w in ("improved", "favorable", "positive gain")
                    ):
                        polarity_errors.append(
                            f"Narrative described worsening '{metric_name}' as improved."
                        )
                    if comp["outcome"] == "improvement" and any(
                        w in sentence for w in ("worsened", "deteriorated", "declined sharply")
                    ):
                        polarity_errors.append(
                            f"Narrative described improving '{metric_name}' as deteriorated."
                        )

        polarity_ok = len(polarity_errors) == 0
        checks.append(
            {
                "check": "metric_polarity",
                "passed": polarity_ok,
                "detail": "Metric directions match ground truth." if polarity_ok else "; ".join(polarity_errors),
            }
        )

        # Check 3: Numeric grounding
        allowed_numbers: List[float] = []
        for comp in comparisons.values():
            for field in ("current", "previous", "absolute_change", "percent_change"):
                val = comp.get(field)
                if isinstance(val, (int, float)) and math.isfinite(val):
                    allowed_numbers.append(float(val))
                    allowed_numbers.append(abs(float(val)))

        extracted_nums: List[float] = []
        for raw_num in re.findall(r"(?<![A-Za-z])-?\d[\d,]*(?:\.\d+)?", narrative or ""):
            try:
                num = float(raw_num.replace(",", ""))
                # Ignore small ordinal counts (e.g. 1..5 in bullet counts or "Supplier 1/2")
                if abs(num) <= 5 and f"supplier {int(num)}" in low_text:
                    continue
                extracted_nums.append(num)
            except ValueError:
                continue

        ungrounded: List[float] = []
        for num in extracted_nums:
            # Allow integer bullet indices / counts up to total metrics (0-5)
            if float(num).is_integer() and 0 <= num <= 5:
                continue
            matched = any(
                abs(num - ref) <= max(0.25, abs(ref) * 0.02)
                for ref in allowed_numbers
            )
            if not matched:
                ungrounded.append(num)

        numeric_ok = len(ungrounded) == 0
        checks.append(
            {
                "check": "numeric_grounding",
                "passed": numeric_ok,
                "detail": (
                    f"All {len(extracted_nums)} cited numeric values verified against dataset."
                    if numeric_ok
                    else f"Unsupported numeric values detected: {ungrounded[:5]}"
                ),
            }
        )

        all_passed = all(c["passed"] for c in checks)
        return {
            "passed": all_passed,
            "checks": checks,
            "mode": "verified" if all_passed else "rejected",
        }

    async def _try_generate_llm_narrative(
        self,
        filters: Dict[str, str],
        comparisons: Dict[str, Dict[str, Any]],
        patterns: List[Dict[str, str]],
        issues: List[Dict[str, Any]],
    ) -> Tuple[Optional[str], str]:
        """
        Optionally enrich insight narrative using Clarivo's Ollama or Gemini service
        when available, returning (text, provider_name). Never fails if offline.
        """
        ground_truth = {
            "filters": filters,
            "metrics": {
                name: {
                    "previous": c["previous"],
                    "current": c["current"],
                    "absolute_change": c["absolute_change"],
                    "percent_change": c["percent_change"],
                    "outcome": c["outcome"],
                    "significance": c["significance"],
                }
                for name, c in comparisons.items()
            },
            "patterns": patterns,
            "data_quality_issues_count": len(issues),
        }

        prompt = (
            "You are a manufacturing and supply-chain data analyst.\n"
            "Write a concise 3-4 sentence executive business insight strictly for the filter combination below.\n"
            "RULES:\n"
            f"1. Explicitly include the exact tokens: {filters['Season']}, {filters['Cell']}, {filters['Country']}, {filters['Supplier']}.\n"
            "2. ONLY cite numeric values present in GROUND TRUTH JSON (previous, current, absolute_change, percent_change). Do NOT invent, round differently, or extrapolate numbers.\n"
            "3. Remember: Defect Rate increasing is unfavorable (concern/worsened); decreasing is favorable (improvement).\n"
            "4. Never mention any other Season, Cell, Country, or Supplier.\n\n"
            f"GROUND TRUTH JSON:\n{json.dumps(ground_truth, indent=2)}\n"
        )

        # Try OpenRouter if configured
        try:
            from app.services.openrouter_service import openrouter_service

            if openrouter_service.is_configured():
                text = await openrouter_service.generate_completion(
                    prompt,
                    system="You are a precise data analyst. Never fabricate numbers or reference outside filters.",
                    max_tokens=260,
                    temperature=0.1,
                )
                if text and text.strip():
                    return text.strip(), "openrouter"
        except Exception as exc:
            logger.debug(f"OpenRouter unavailable for dashboard insights: {exc}")

        # Try Gemini if configured
        try:
            from app.services.gemini_service import gemini_service

            if gemini_service.model is not None:
                text = await asyncio.to_thread(gemini_service._generate_with_retry, prompt, 1, 0.5)
                if text and text.strip():
                    return text.strip(), "gemini"
        except Exception as exc:
            logger.debug(f"Gemini unavailable for dashboard insights: {exc}")

        # Try Ollama if running locally
        try:
            from app.services.ollama_service import ollama_service

            health = await ollama_service.health_check()
            if health.get("available") and health.get("model_available"):
                resp = await ollama_service.generate_response(prompt, max_tokens=240, temperature=0.1)
                if resp and resp.strip():
                    return resp.strip(), "ollama"
        except Exception as exc:
            logger.debug(f"Ollama unavailable for dashboard insights: {exc}")

        return None, "deterministic"

    @staticmethod
    def _missing_record_response(filters: Dict[str, str], filter_key: str) -> Dict[str, Any]:
        return {
            "filter_key": filter_key,
            "filters": filters,
            "found": False,
            "has_current": False,
            "has_previous": False,
            "health_status": "missing",
            "health_score": 0.0,
            "comparisons": {},
            "patterns": [],
            "data_quality_issues": [
                {
                    "type": "missing_filter_combination",
                    "message": f"No records found for filter combination: {filter_key}.",
                }
            ],
            "insights": {
                "executive_summary": f"No dashboard records found for {filter_key}.",
                "ai_narrative": f"No dashboard records found for {filter_key}.",
                "key_insights": [f"No dashboard records found for {filter_key}."],
                "improvements": [],
                "concerns": [],
                "stable_metrics": [],
                "incomplete_metrics": [],
                "recommended_actions": ["Verify filter selection or upload records for this combination."],
            },
            "verification": {
                "passed": True,
                "mode": "verified_empty",
                "provider": "deterministic",
                "checks": [],
                "llm_attempted": False,
            },
            "provider": "deterministic",
            "generated_at": datetime.now(timezone.utc).isoformat(),
        }

    async def _analyze_with_index(
        self,
        index: DashboardDatasetIndex,
        season: str,
        cell: str,
        country: str,
        supplier: str,
        *,
        use_llm: bool = True,
    ) -> Dict[str, Any]:
        filters = {
            "Season": canonicalize_filter_value("Season", season),
            "Cell": canonicalize_filter_value("Cell", cell),
            "Country": canonicalize_filter_value("Country", country),
            "Supplier": canonicalize_filter_value("Supplier", supplier),
        }
        key = tuple(filters[c] for c in FILTER_COLUMNS)
        filter_key = make_filter_key(filters)

        record = index.records.get(key)
        if record is None:
            return self._missing_record_response(filters, filter_key)

        current_metrics = record["Current"] or {}
        previous_metrics = record["Previous"] or {}
        has_current = record["Current"] is not None
        has_previous = record["Previous"] is not None
        issues = list(record["issues"])

        if not has_previous:
            issues.append(
                {
                    "type": "missing_historical_period",
                    "period": "Previous",
                    "message": f"Missing 'Previous' historical record for {filter_key}.",
                }
            )
        if not has_current:
            issues.append(
                {
                    "type": "missing_current_period",
                    "period": "Current",
                    "message": f"Missing 'Current' reporting record for {filter_key}.",
                }
            )

        comparisons = {
            metric_name: self._compare_metric(
                metric_name,
                current_metrics.get(metric_name) if has_current else None,
                previous_metrics.get(metric_name) if has_previous else None,
            )
            for metric_name in METRIC_COLUMNS
        }

        patterns = self._detect_patterns(comparisons)
        health_status, health_score = self._classify_health(comparisons, has_previous, has_current, issues)
        deterministic = self._build_deterministic_narrative(
            filters, comparisons, patterns, issues, health_status, has_current, has_previous
        )

        det_check = self.verify_ai_insight(
            " ".join(deterministic["key_insights"]),
            filters,
            comparisons,
            index.filter_options,
        )

        ai_narrative = deterministic["executive_summary"]
        provider = "deterministic"
        verification_result = {
            "passed": det_check["passed"],
            "mode": "verified_deterministic",
            "provider": "deterministic",
            "checks": det_check["checks"],
            "llm_attempted": False,
        }

        if use_llm and has_current and has_previous:
            llm_text, llm_provider = await self._try_generate_llm_narrative(
                filters, comparisons, patterns, issues
            )
            if llm_text:
                llm_check = self.verify_ai_insight(
                    llm_text, filters, comparisons, index.filter_options
                )
                if llm_check["passed"]:
                    ai_narrative = llm_text
                    provider = llm_provider
                    verification_result = {
                        "passed": True,
                        "mode": f"verified_{llm_provider}",
                        "provider": llm_provider,
                        "checks": llm_check["checks"],
                        "llm_attempted": True,
                    }
                else:
                    verification_result = {
                        "passed": True,
                        "mode": "llm_rejected_verified_fallback",
                        "provider": "deterministic",
                        "rejected_provider": llm_provider,
                        "rejected_checks": llm_check["checks"],
                        "checks": det_check["checks"],
                        "llm_attempted": True,
                    }

        insights_payload = dict(deterministic)
        insights_payload["ai_narrative"] = ai_narrative

        return {
            "filter_key": filter_key,
            "filters": filters,
            "found": True,
            "has_current": has_current,
            "has_previous": has_previous,
            "health_status": health_status,
            "health_score": health_score,
            "comparisons": comparisons,
            "patterns": patterns,
            "data_quality_issues": issues,
            "insights": insights_payload,
            "verification": verification_result,
            "provider": provider,
            "generated_at": datetime.now(timezone.utc).isoformat(),
        }

    async def analyze_filter_combination(
        self,
        season: str,
        cell: str,
        country: str,
        supplier: str,
        *,
        df: Optional[pd.DataFrame] = None,
        use_llm: bool = True,
    ) -> Dict[str, Any]:
        """Analyze a single dashboard filter combination against its exact historical slice."""
        index = self.build_index(df) if df is not None else self.get_default_index()[0]
        return await self._analyze_with_index(
            index, season, cell, country, supplier, use_llm=use_llm
        )

    async def analyze_batch(
        self,
        filter_combinations: Optional[List[Dict[str, str]]] = None,
        *,
        df: Optional[pd.DataFrame] = None,
        use_llm: bool = False,
        max_concurrency: int = 4,
    ) -> Dict[str, Any]:
        """
        Efficiently process multiple filter combinations in batch while preserving strict
        association between each generated insight and its corresponding filters.
        """
        index = self.build_index(df) if df is not None else self.get_default_index()[0]
        targets = filter_combinations if filter_combinations else index.all_combinations
        semaphore = asyncio.Semaphore(max(1, max_concurrency))

        async def _run_one(combo: Dict[str, str]) -> Dict[str, Any]:
            async with semaphore:
                return await self._analyze_with_index(
                    index,
                    combo.get("Season", ""),
                    combo.get("Cell", ""),
                    combo.get("Country", ""),
                    combo.get("Supplier", ""),
                    use_llm=use_llm,
                )

        results = await asyncio.gather(*(_run_one(c) for c in targets))
        results_by_filter_key = {item["filter_key"]: item for item in results}

        status_counts = {"healthy": 0, "watch": 0, "critical": 0, "incomplete": 0, "missing": 0}
        total_issues = 0
        for item in results:
            status = item.get("health_status", "incomplete")
            status_counts[status] = status_counts.get(status, 0) + 1
            total_issues += len(item.get("data_quality_issues", []))

        scored = [r for r in results if r.get("found") and r.get("health_status") != "incomplete"]
        top_performing = sorted(scored, key=lambda r: r["health_score"], reverse=True)[:3]
        highest_risk = sorted(scored, key=lambda r: r["health_score"])[:3]

        return {
            "batch_metadata": {
                "total_requested": len(targets),
                "total_processed": len(results),
                "dataset_rows": index.raw_row_count,
                "generated_at": datetime.now(timezone.utc).isoformat(),
                "use_llm": use_llm,
            },
            "batch_summary": {
                "status_counts": status_counts,
                "total_data_quality_issues": total_issues,
                "top_performing": [
                    {
                        "filter_key": r["filter_key"],
                        "filters": r["filters"],
                        "health_score": r["health_score"],
                        "summary": r["insights"]["executive_summary"],
                    }
                    for r in top_performing
                ],
                "highest_risk": [
                    {
                        "filter_key": r["filter_key"],
                        "filters": r["filters"],
                        "health_score": r["health_score"],
                        "summary": r["insights"]["executive_summary"],
                    }
                    for r in highest_risk
                ],
            },
            "results": results,
            "results_by_filter_key": results_by_filter_key,
        }


dashboard_insights_service = DashboardInsightsService()
