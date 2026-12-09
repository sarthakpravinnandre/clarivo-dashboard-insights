"""
Lightweight preprocessing service shim.

The original project expects an ``app.services.preprocessing_service``
module providing a ``preprocessing_service`` object with three methods:

- ``build_plan_with_ai(df, instructions)``
- ``serialize_plan(plan)``
- ``apply(df, plan)``

The frontend currently only needs preprocessing to not crash when those
endpoints are hit, so this implementation focuses on being robust and
simple rather than feature‑complete.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any, Dict, Optional, Tuple

import pandas as pd


@dataclass
class PreprocessingPlan:
    """Minimal representation of a preprocessing plan."""

    plan: Dict[str, Any]


class PreprocessingService:
    """
    Very small, safe implementation that makes the existing
    ``dataset_service.preprocess_dataset`` code work without
    introducing heavy dependencies.
    """

    async def build_plan_with_ai(
        self, df: pd.DataFrame, instructions: str
    ) -> Optional[PreprocessingPlan]:
        """
        Placeholder AI helper.

        For now we simply return a no‑op plan that keeps the contract
        intact. This can later be wired to a real LLM‑backed planner.
        """
        # Basic schema snapshot so future implementations have context
        columns = [
            {"name": c, "dtype": str(df[c].dtype)} for c in df.columns
        ]
        return PreprocessingPlan(
            plan={
                "schema": columns,
                "ai_summary": f"Auto plan placeholder for instructions: {instructions[:120]}",
                "nulls": {},
                "outliers": {},
                "type_coercion": {},
            }
        )

    def serialize_plan(self, plan: PreprocessingPlan) -> Dict[str, Any]:
        """Turn an internal plan object into a plain dict."""
        if isinstance(plan, PreprocessingPlan):
            return plan.plan
        # If it's already a dict, just return it
        if isinstance(plan, dict):
            return plan
        return {}

    def apply(
        self, df: pd.DataFrame, plan: Dict[str, Any]
    ) -> Tuple[pd.DataFrame, Dict[str, Any]]:
        """
        Apply a preprocessing plan.

        Current behaviour:
        - Returns the original dataframe unchanged.
        - Produces a simple report object compatible with the caller.
        """
        cleaned_df = df.copy()

        report: Dict[str, Any] = {
            "steps": [],
            "rows_before": len(df),
            "rows_after": len(cleaned_df),
            "columns": list(cleaned_df.columns),
        }

        # In future we can inspect ``plan`` and mutate ``cleaned_df`` here.
        return cleaned_df, report


# Global instance used by dataset_service
preprocessing_service = PreprocessingService()


