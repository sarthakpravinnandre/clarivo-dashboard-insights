"""
AI Auto-Processing API endpoints
"""

from fastapi import APIRouter, HTTPException
from fastapi.responses import FileResponse
from pydantic import BaseModel
from typing import Dict, Any, Optional
import asyncio
import pandas as pd
import logging
from pathlib import Path
from ....services.ai_auto_service import ai_processor
from app.services.gemini_service import gemini_service
from ....services.dataset_service import dataset_service
from app.core.path_safety import safe_path_component

router = APIRouter()
logger = logging.getLogger(__name__)


def _export_dir_for_dataset(dataset_id: str) -> Path:
    from app.core.config import get_writable_dir
    safe_id = safe_path_component(dataset_id, field_name="dataset_id")
    base_dir = get_writable_dir("exports") / "ai_auto"
    out_dir = base_dir / safe_id
    out_dir.mkdir(parents=True, exist_ok=True)
    return out_dir

class ProcessingConfig(BaseModel):
    max_memory_mb: int = 512
    chunk_size: int = 5000
    enable_advanced_analysis: bool = False
    handle_missing_values: bool = True
    remove_duplicates: bool = True
    detect_outliers: bool = True

class ProcessingRequest(BaseModel):
    config: ProcessingConfig


async def _get_dataset_metadata_and_df(dataset_id: str) -> tuple[Dict[str, Any], pd.DataFrame]:
    """Load dataset metadata and a DataFrame for processing/analysis.

    Uses SQLite metadata + DuckDB-backed data retrieval, with an in-memory cache fallback.
    """
    await dataset_service._ensure_initialized()

    metadata: Optional[Dict[str, Any]] = await dataset_service.sqlite_service.get_dataset_metadata(dataset_id)
    if not metadata:
        # Memory cache fallback
        cached = dataset_service.datasets.get(dataset_id)
        if not cached:
            raise HTTPException(status_code=404, detail="Dataset not found")
        metadata = {
            'id': cached.get('id', dataset_id),
            'name': cached.get('name', dataset_id),
            'rows': cached.get('rows', 0),
            'columns': cached.get('columns', 0),
            'status': cached.get('status', 'ready'),
        }
        df = cached.get('dataframe')
        if df is None or df.empty:
            raise HTTPException(status_code=400, detail="Dataset is empty or could not be loaded")
        return metadata, df

    # Ensure the DuckDB-backed table exists (migrate legacy storage if needed).
    try:
        ok = await dataset_service.data_operations._ensure_duckdb_dataset(dataset_id)
        if not ok:
            logger.warning("DuckDB table missing for %s and could not be created", dataset_id)
    except Exception as e:
        logger.warning("Failed ensuring DuckDB dataset for %s: %s", dataset_id, e)

    # Decide whether to load full data or a sample
    rows = int(metadata.get('rows') or 0)
    # Keep full loads reasonable; larger sets will be sampled by row count
    if rows and rows > 100_000:
        df = await dataset_service.data_operations.get_dataset_sample(dataset_id, limit=15000)
    else:
        df = await dataset_service.data_operations.retrieve_dataset(dataset_id)

    if df is None or df.empty:
        # Fallback to memory cache if available
        cached = dataset_service.datasets.get(dataset_id)
        if cached and cached.get('dataframe') is not None:
            df = cached['dataframe']

    if df is None or df.empty:
        raise HTTPException(status_code=400, detail="Dataset is empty or could not be loaded")

    if "_row_id" in df.columns:
        df = df.drop(columns=["_row_id"])

    return metadata, df

@router.post("/process/{dataset_id}")
async def auto_process_dataset(
    dataset_id: str,
    request: ProcessingRequest
) -> Dict[str, Any]:
    """
    Automatically process a dataset with AI
    """
    try:
        dataset_info, df = await _get_dataset_metadata_and_df(dataset_id)
        
        # Check memory constraints (limit to reasonable size for 4-8GB RAM)
        memory_usage_mb = df.memory_usage(deep=True).sum() / 1024 / 1024
        if memory_usage_mb > 500:  # 500MB limit
            # Sample the data for processing
            sample_size = min(10000, len(df))
            df = df.sample(n=sample_size, random_state=42)
            logger.info(f"Dataset too large ({memory_usage_mb:.1f}MB), sampled to {sample_size} rows")
        
        # Process with AI (low-memory, chunked when possible)
        source_path = dataset_info.get('file_path') if isinstance(dataset_info, dict) else None
        result = await ai_processor.process_dataset_auto(
            df,
            dataset_info['name'],
            low_memory=True,
            dataset_id=dataset_id,
            source_file_path=source_path,
            chunk_size=max(1000, min(20000, request.config.chunk_size))
        )
        
        # Store results (you might want to save this to database)
        result['dataset_id'] = dataset_id
        result['processing_timestamp'] = pd.Timestamp.now().isoformat()
        
        return {
            'success': True,
            'message': 'Dataset processed successfully with AI',
            'result': result
        }
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error in auto-processing dataset {dataset_id}: {str(e)}")
        raise HTTPException(status_code=500, detail=f"Processing failed: {str(e)}")

@router.get("/status/{dataset_id}")
async def get_processing_status(dataset_id: str) -> Dict[str, Any]:
    """
    Get the status of AI processing for a dataset
    """
    try:
        # In a real implementation, you'd check a job queue or database
        # For now, we'll return a simple status
        return {
            'dataset_id': dataset_id,
            'status': 'ready',
            'message': 'Ready for processing'
        }
    except Exception as e:
        logger.error(f"Error getting status for dataset {dataset_id}: {str(e)}")
        raise HTTPException(status_code=500, detail=str(e))

@router.post("/export/{dataset_id}")
async def export_ai_results(
    dataset_id: str,
    export_format: str = "all"
) -> Dict[str, Any]:
    """
    Export AI processing results
    """
    try:
        # This would typically retrieve stored results
        # For now, return a placeholder
        return {
            'success': True,
            'message': f'Export prepared in {export_format} format',
            'download_links': {
                'cleaned_data_csv': f'/api/v1/ai-auto/download/{dataset_id}/cleaned_data.csv',
                'cleaned_data_xlsx': f'/api/v1/ai-auto/download/{dataset_id}/cleaned_data.xlsx',
                'analysis_report': f'/api/v1/ai-auto/download/{dataset_id}/analysis_report.json',
                'insights_summary': f'/api/v1/ai-auto/download/{dataset_id}/insights_summary.txt'
            }
        }
    except Exception as e:
        logger.error(f"Error exporting results for dataset {dataset_id}: {str(e)}")
        raise HTTPException(status_code=500, detail=str(e))


@router.get("/download/{dataset_id}/cleaned_data.csv")
async def download_cleaned_data_csv(dataset_id: str) -> FileResponse:
    """Download the cleaned dataset as CSV (Safe Auto-Clean v1 logic, no mutation)."""
    try:
        await dataset_service._ensure_initialized()

        ok = await dataset_service.data_operations._ensure_duckdb_dataset(dataset_id)
        if not ok:
            raise HTTPException(status_code=404, detail="DuckDB dataset table not found")

        out_dir = _export_dir_for_dataset(dataset_id)
        out_path = out_dir / "cleaned_data.csv"
        await dataset_service.data_operations.duckdb_service.export_safe_auto_clean_v1_csv(
            dataset_id,
            out_path=str(out_path),
        )
        return FileResponse(
            path=str(out_path),
            media_type="text/csv",
            filename=f"{dataset_id}_cleaned_data.csv",
        )
    except HTTPException:
        raise
    except Exception as e:
        logger.error("Error exporting cleaned CSV for %s", dataset_id, exc_info=True)
        msg = str(e)
        if len(msg) > 300:
            msg = msg[:300] + "..."
        raise HTTPException(status_code=500, detail=f"Failed to export cleaned CSV: {msg}")


@router.get("/download/{dataset_id}/cleaned_data.xlsx")
async def download_cleaned_data_xlsx(dataset_id: str) -> FileResponse:
    """Download the cleaned dataset as XLSX (Safe Auto-Clean v1 logic, no mutation)."""
    try:
        await dataset_service._ensure_initialized()

        ok = await dataset_service.data_operations._ensure_duckdb_dataset(dataset_id)
        if not ok:
            raise HTTPException(status_code=404, detail="DuckDB dataset table not found")

        out_dir = _export_dir_for_dataset(dataset_id)
        out_path = out_dir / "cleaned_data.xlsx"
        await dataset_service.data_operations.duckdb_service.export_safe_auto_clean_v1_xlsx(
            dataset_id,
            out_path=str(out_path),
        )
        return FileResponse(
            path=str(out_path),
            media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            filename=f"{dataset_id}_cleaned_data.xlsx",
        )
    except HTTPException:
        raise
    except Exception as e:
        logger.error("Error exporting cleaned XLSX for %s: %s", dataset_id, e)
        raise HTTPException(status_code=500, detail="Failed to export cleaned XLSX")

@router.get("/insights/{dataset_id}")
async def get_ai_insights(dataset_id: str) -> Dict[str, Any]:
    """
    Get AI-generated insights for a dataset
    """
    try:
        # This would retrieve stored insights
        # For demo purposes, return sample insights
        sample_insights = [
            {
                'type': 'data_quality',
                'title': 'Data Quality Assessment',
                'description': 'Your dataset shows good overall quality with minimal missing values.',
                'severity': 'low',
                'actionable': False,
                'recommendation': 'Continue with current data collection practices'
            },
            {
                'type': 'pattern',
                'title': 'Interesting Pattern Detected',
                'description': 'Strong correlation found between key variables.',
                'severity': 'high',
                'actionable': True,
                'recommendation': 'Investigate this relationship for business insights'
            }
        ]
        
        return {
            'dataset_id': dataset_id,
            'insights': sample_insights,
            'generated_at': pd.Timestamp.now().isoformat()
        }
    except Exception as e:
        logger.error(f"Error getting insights for dataset {dataset_id}: {str(e)}")
        raise HTTPException(status_code=500, detail=str(e))

@router.post("/analyze/{dataset_id}")
async def analyze_dataset(dataset_id: str, api_key: Optional[str] = None) -> Dict[str, Any]:
    """
    Analyze a dataset (Frontend compatibility endpoint): read-only analysis and recommendations.
    This endpoint returns profiling, analysis, visualization recommendations, and insights without applying any cleaning.
    """
    try:
        dataset_info, df = await _get_dataset_metadata_and_df(dataset_id)

        # Prefer analyzing the cleaned view (Safe Auto-Clean v1) so the processing
        # matches the requested hygiene+dedup+IQR outlier flagging logic.
        try:
            ok = await dataset_service.data_operations._ensure_duckdb_dataset(dataset_id)
            if ok:
                select_sql = await dataset_service.data_operations.duckdb_service.safe_auto_clean_v1_select_sql(dataset_id)

                # Pull a bounded cleaned sample for analysis.
                # This avoids loading the full cleaned dataset into memory.
                cleaned_limit = 50000
                llm_limit = 20000

                async def _fetch_cleaned(limit: int) -> pd.DataFrame:
                    def _q() -> pd.DataFrame:
                        conn = dataset_service.data_operations.duckdb_service._connect()
                        try:
                            return conn.execute(f"SELECT * FROM ({select_sql}) t LIMIT {int(limit)}").fetchdf()
                        finally:
                            conn.close()

                    # Use the DuckDB service lock to serialize DB file access.
                    async with dataset_service.data_operations.duckdb_service._lock:
                        return await asyncio.to_thread(_q)

                df_cleaned = await _fetch_cleaned(cleaned_limit)
                if df_cleaned is not None and not df_cleaned.empty:
                    df = df_cleaned
                    # Use cleaned counts if available
                    try:
                        async def _count_cleaned() -> int:
                            def _c() -> int:
                                conn = dataset_service.data_operations.duckdb_service._connect()
                                try:
                                    r = conn.execute(f"SELECT COUNT(*) FROM ({select_sql}) t").fetchone()
                                    return int(r[0] or 0) if r else 0
                                finally:
                                    conn.close()
                            async with dataset_service.data_operations.duckdb_service._lock:
                                return await asyncio.to_thread(_c)
                        cleaned_total = await _count_cleaned()
                        dataset_info = dict(dataset_info or {})
                        dataset_info['rows_cleaned'] = cleaned_total
                    except Exception:
                        pass
        except Exception as e:
            logger.warning("Cleaned-view analysis failed for %s; falling back to raw data: %s", dataset_id, e)

        # Respect memory constraints and sample if needed for performance (for profiling)
        max_rows = 50000
        sample_rows = 15000
        if df.memory_usage(deep=True).sum() / 1024 / 1024 > 500:
            df_sample = df.sample(n=min(sample_rows, len(df)), random_state=42)
        else:
            df_sample = df if len(df) <= max_rows else df.sample(n=min(sample_rows, len(df)), random_state=42)

        # Use the largest reasonable slice for LLM/RAG narrative generation.
        # For small/medium datasets this will be the full dataset.
        llm_max_rows = 20000
        df_llm = df if len(df) <= llm_max_rows else df.sample(n=llm_max_rows, random_state=42)

        # Read-only analysis
        analysis_results = ai_processor._auto_analyze_data(df_sample)

        # Attach missingness-by-column (top) for executive-summary red flags.
        try:
            miss_list = []
            if len(df_sample) > 0:
                for c in df_sample.columns:
                    s = df_sample[c]
                    try:
                        pct = float(s.isna().mean()) * 100.0
                    except Exception:
                        continue
                    if pct > 0:
                        miss_list.append({'column': str(c), 'missing_pct': float(pct)})
                miss_list.sort(key=lambda x: float(x.get('missing_pct') or 0.0), reverse=True)
                miss_list = miss_list[:10]
            analysis_results.setdefault('data_quality', {})
            analysis_results['data_quality']['missingness_by_column_top'] = miss_list
            analysis_results['data_quality']['computed_on_rows'] = int(len(df_sample))
            analysis_results['data_quality']['computed_on_scope'] = 'sample'
        except Exception:
            pass
        # Ensure basic counts reflect the full dataset, not the sample.
        analysis_results.setdefault('basic_stats', {})
        analysis_results['basic_stats']['total_rows'] = int(len(df))
        analysis_results['basic_stats']['total_columns'] = int(len(df.columns))
        viz_recommendations = ai_processor._auto_generate_visualizations(df_sample)
        insights = await ai_processor._generate_insights(df_llm, analysis_results, api_key or None, dataset_id=dataset_id)

        # Executive summary: prefer grounded LLM A–L report; fall back to deterministic summary.
        try:
            dataset_name = str(dataset_info.get('name') or dataset_info.get('filename') or dataset_id)
            computed_context = {
                'dataset_metadata': dataset_info or {},
                'analysis': {
                    'basic_stats': analysis_results.get('basic_stats', {}),
                    'data_quality': analysis_results.get('data_quality', {}),
                    'correlations': analysis_results.get('correlations', {}),
                    'patterns': analysis_results.get('patterns', {}),
                },
            }
            llm_summary = await gemini_service.generate_dataset_executive_summary_report(
                df_sample,
                dataset_name=dataset_name,
                computed_context=computed_context,
                api_key=api_key,
            )
            if isinstance(llm_summary, str) and llm_summary.strip():
                analysis_results['executive_summary'] = llm_summary.strip()
            else:
                analysis_results['executive_summary'] = ai_processor._build_executive_summary(
                    df_sample,
                    analysis_results,
                    insights=insights,
                    visualizations=viz_recommendations,
                    dataset_name=dataset_name,
                    dataset_metadata=dataset_info,
                )
        except Exception:
            try:
                analysis_results['executive_summary'] = ai_processor._build_executive_summary(
                    df_sample,
                    analysis_results,
                    insights=insights,
                    visualizations=viz_recommendations,
                    dataset_name=str(dataset_info.get('name') or dataset_id),
                    dataset_metadata=dataset_info,
                )
            except Exception:
                pass

        export_dir = _export_dir_for_dataset(dataset_id)
        export_data = ai_processor._prepare_export_data(
            df_sample,
            analysis_results,
            insights,
            export_dir=str(export_dir),
            cleaned_csv_path=None,
        )

        return {
            'success': True,
            'message': 'Dataset analyzed (read-only) with AI',
            'result': {
                'dataset_id': dataset_id,
                'analysis': analysis_results,
                'visualizations': viz_recommendations,
                'insights': insights,
                'export_data': export_data
            }
        }
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error analyzing dataset {dataset_id}: {str(e)}")
        raise HTTPException(status_code=500, detail=f"Analysis failed: {str(e)}")