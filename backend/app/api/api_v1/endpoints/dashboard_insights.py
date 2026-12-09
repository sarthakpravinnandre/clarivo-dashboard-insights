"""
Dashboard Insights API Endpoints (AI-Powered Filter & Historical Comparison)
"""

from __future__ import annotations

import json
import logging
from pathlib import Path
from typing import Any, Dict, List, Optional

import pandas as pd
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from app.services.dashboard_insights_service import (
    dashboard_insights_service,
    resolve_default_csv_path,
)
from app.services.data_operations import data_operations
from app.services.dataset_service import dataset_service

logger = logging.getLogger(__name__)

router = APIRouter()


class FilterCombinationRequest(BaseModel):
    season: str = Field(..., description="Season filter (e.g. Summer, Winter)")
    cell: str = Field(..., description="Production Cell filter (e.g. Cell A, Cell B)")
    country: str = Field(..., description="Country filter (e.g. India, USA)")
    supplier: str = Field(..., description="Supplier filter (e.g. Supplier 1, Supplier 2)")
    dataset_id: Optional[str] = Field(None, description="Optional uploaded Clarivo dataset ID")
    use_llm: bool = Field(True, description="Attempt LLM enrichment with factuality verification")


class FilterComboItem(BaseModel):
    Season: str
    Cell: str
    Country: str
    Supplier: str


class BatchInsightsRequest(BaseModel):
    filter_combinations: Optional[List[FilterComboItem]] = Field(
        None,
        description="List of filter combinations to process. If omitted, processes all combinations in the dataset.",
    )
    dataset_id: Optional[str] = Field(None, description="Optional uploaded Clarivo dataset ID")
    use_llm: bool = Field(False, description="Attempt LLM enrichment per filter combination")
    export_outputs: bool = Field(False, description="Write batch outputs to exports/dashboard_insights")


async def _load_custom_df(dataset_id: Optional[str]) -> Optional[pd.DataFrame]:
    if not dataset_id:
        return None
    df = await data_operations.retrieve_dataset(dataset_id)
    if df is None or df.empty:
        raise HTTPException(status_code=404, detail=f"Dataset '{dataset_id}' not found or empty")
    return df


@router.get("/filters")
async def get_dashboard_filters(dataset_id: Optional[str] = None) -> Dict[str, Any]:
    """Return available filter values and combinations for dashboard insights."""
    try:
        df = await _load_custom_df(dataset_id)
        return dashboard_insights_service.get_filter_metadata(df=df)
    except HTTPException:
        raise
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except Exception as exc:
        logger.error(f"Error loading dashboard filters: {exc}")
        raise HTTPException(status_code=500, detail=f"Failed to load dashboard filters: {exc}")


@router.post("/analyze")
async def analyze_dashboard_combination(request: FilterCombinationRequest) -> Dict[str, Any]:
    """Generate verified AI-powered insights for one dashboard filter combination."""
    try:
        df = await _load_custom_df(request.dataset_id)
        return await dashboard_insights_service.analyze_filter_combination(
            season=request.season,
            cell=request.cell,
            country=request.country,
            supplier=request.supplier,
            df=df,
            use_llm=request.use_llm,
        )
    except HTTPException:
        raise
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except Exception as exc:
        logger.error(f"Error analyzing dashboard filter combination: {exc}")
        raise HTTPException(status_code=500, detail=f"Error analyzing filter combination: {exc}")


@router.post("/batch")
async def batch_analyze_dashboard(request: BatchInsightsRequest) -> Dict[str, Any]:
    """Run batch insight generation across multiple dashboard filter combinations."""
    try:
        df = await _load_custom_df(request.dataset_id)
        combos = (
            [item.model_dump() for item in request.filter_combinations]
            if request.filter_combinations
            else None
        )
        result = await dashboard_insights_service.analyze_batch(
            filter_combinations=combos,
            df=df,
            use_llm=request.use_llm,
        )

        if request.export_outputs:
            from app.core.config import get_writable_dir
            export_dir = get_writable_dir("exports") / "dashboard_insights"
            export_dir.mkdir(parents=True, exist_ok=True)
            out_json = export_dir / "batch_insights.json"
            out_json.write_text(json.dumps(result, indent=2), encoding="utf-8")
            result["export_path"] = str(out_json)

        return result
    except HTTPException:
        raise
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except Exception as exc:
        logger.error(f"Error running batch dashboard insights: {exc}")
        raise HTTPException(status_code=500, detail=f"Batch insights failed: {exc}")


@router.post("/seed-sample-dataset")
async def seed_sample_dataset() -> Dict[str, Any]:
    """Ensure dashboard_data.csv is registered in Clarivo's SQLite/DuckDB dataset store."""
    try:
        await dataset_service._ensure_initialized()
        existing = await dataset_service.sqlite_service.list_datasets()
        for ds in existing:
            if ds.get("name") == "dashboard_data.csv":
                return {
                    "status": "already_exists",
                    "dataset_id": ds["id"],
                    "name": ds["name"],
                }

        csv_path = resolve_default_csv_path()
        if not csv_path.exists():
            raise HTTPException(status_code=404, detail="Sample dashboard_data.csv not found")

        result = await dataset_service.process_uploaded_file(str(csv_path), "dashboard_data.csv")
        return {
            "status": "seeded",
            "dataset_id": result.get("id") or result.get("dataset_id"),
            "name": "dashboard_data.csv",
            "rows": result.get("rows"),
            "columns": result.get("columns"),
        }
    except HTTPException:
        raise
    except Exception as exc:
        logger.error(f"Failed to seed dashboard_data.csv: {exc}")
        raise HTTPException(status_code=500, detail=f"Failed to seed sample dataset: {exc}")
