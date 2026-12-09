"""
Dataset API endpoints
"""
from fastapi import APIRouter, UploadFile, File, HTTPException, Query
from typing import List, Optional, Dict, Any, Literal
import tempfile
from pathlib import Path
from datetime import datetime
import uuid
import logging
import pandas as pd
import numpy as np
from pydantic import BaseModel
from fastapi.responses import Response, FileResponse
import io

from app.models.dataset import (
    DatasetResponse, ChatMessage, ChatResponse, ChartRequest, ChartInfo,
    GenerateChartRequest, ExportChartRequest, AIGenerateRequest, DashboardConfig, ChartConfig, ChartStatus
)
from app.models.dataset import (
    GeminiPreviewRequest,
    GeminiPreviewResponse,
)
from app.services.security.online_policy import validate_gemini_online_request
from app.services.security.redaction import redact_text
from app.services.security.secret_store import get_gemini_api_key

from app.core.path_safety import safe_filename

# Import the dataset service (was missing, causing NameError at runtime)
from app.services.dataset_service import dataset_service
# Import discovery service for finding existing datasets
from app.services.dataset_discovery_service import dataset_discovery_service


def safe_json_serialize(obj):
    """Safely serialize an object for JSON, handling pandas/numpy types and containers"""
    # Containers first
    if isinstance(obj, dict):
        return {k: safe_json_serialize(v) for k, v in obj.items()}
    if isinstance(obj, (list, tuple)):
        return [safe_json_serialize(v) for v in obj]
    if isinstance(obj, np.ndarray):
        return obj.tolist()

    # Scalar-like values
    try:
        # pd.isna returns a scalar bool for scalars; avoid arrays (handled above)
        if pd.isna(obj):
            return None
    except Exception:
        pass

    if isinstance(obj, (pd.Timestamp,)):
        return obj.isoformat()
    # Handle plain datetime
    from datetime import datetime as _dt
    if isinstance(obj, _dt):
        return obj.isoformat()
    if isinstance(obj, (np.integer,)):
        return int(obj)
    if isinstance(obj, (np.floating,)):
        if np.isnan(obj) or np.isinf(obj):
            return None
        return float(obj)
    return obj

# Set up logging
logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

router = APIRouter()

# --- NEW ENDPOINTS ---


class CellPatch(BaseModel):
    dataset_id: str
    row_id: int
    column: str
    value: Any = None


class PatchDataRequest(BaseModel):
    dataset_id: str
    patches: List[CellPatch]


class CleaningOperation(BaseModel):
    op: Literal[
        'fill_missing',
        'drop_empty_columns',
        'drop_columns',
        'rename_columns',
        'cast_columns',
        'auto_cast_numeric_like',
        'find_replace',
        'standardize_strings',
        'round_numbers',
        'drop_duplicates',
        'split_column',
        'remove_outliers_iqr',
    ]
    params: Dict[str, Any] = {}


class CleaningExecuteRequest(BaseModel):
    dataset_id: str
    operations: List[CleaningOperation]


class NullHandlingConfig(BaseModel):
    strategy: Optional[str] = None
    fill_value: Optional[float] = None
    per_column: Optional[Dict[str, str]] = None


class OutlierConfig(BaseModel):
    enabled: Optional[bool] = None
    method: Optional[str] = None
    threshold: Optional[float] = None
    columns: Optional[List[str]] = None


class TypeCoercionConfig(BaseModel):
    overrides: Optional[Dict[str, str]] = None


class PreprocessPlanConfig(BaseModel):
    nulls: Optional[NullHandlingConfig] = None
    outliers: Optional[OutlierConfig] = None
    type_coercion: Optional[TypeCoercionConfig] = None


class DatasetPreprocessRequest(BaseModel):
    plan: Optional[PreprocessPlanConfig] = None
    ai_instructions: Optional[str] = None
    dry_run: bool = False
    preview_rows: int = 50


class AutoCleanV1PlanRequest(BaseModel):
    preview_rows: int = 50
    case_mode: Optional[Literal['lower', 'upper']] = 'lower'
    iqr_factor: float = 1.5
    null_likes: Optional[List[str]] = None


class AutoCleanV1ApplyRequest(BaseModel):
    case_mode: Optional[Literal['lower', 'upper']] = 'lower'
    iqr_factor: float = 1.5
    null_likes: Optional[List[str]] = None


class VisualizationSeriesRequest(BaseModel):
    chart_type: str
    x_column: str
    y_column: Optional[str] = None
    z_column: Optional[str] = None
    aggregation: Optional[str] = 'avg'
    top_n: Optional[int] = 50
    max_points: Optional[int] = 500
    bins: Optional[int] = 20

@router.patch("/{dataset_id}/data/patch")
async def patch_dataset_data(dataset_id: str, request: PatchDataRequest):
    """Apply cell-level patches to a dataset without uploading full data.

    This relies on the internal `_row_id` column in DuckDB.
    """
    try:
        await dataset_service._ensure_initialized()

        if request.dataset_id != dataset_id:
            raise HTTPException(status_code=400, detail="dataset_id mismatch")

        patches = [p.dict() for p in (request.patches or [])]
        if not patches:
            return {"status": "success", "applied_rows": 0}

        # Enforce immutable patch shape
        for p in patches:
            if p.get('dataset_id') != dataset_id:
                raise HTTPException(status_code=400, detail="dataset_id mismatch in patches")

        # Prefer DuckDB when available; otherwise fall back to legacy SQLite.
        duckdb_exists = await dataset_service.data_operations.duckdb_service.table_exists(dataset_id)
        if duckdb_exists:
            applied = await dataset_service.data_operations.duckdb_service.apply_cell_patches(dataset_id, patches)
            return {"status": "success", "applied_rows": applied}

        applied = await dataset_service.sqlite_service.apply_cell_patches(dataset_id, patches)
        return {"status": "success", "applied_rows": applied}

    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except Exception as e:
        logger.error(f"Error patching dataset {dataset_id}: {str(e)}")
        raise HTTPException(status_code=500, detail=str(e))


class AddRowRequest(BaseModel):
    dataset_id: str
    row_data: Dict[str, Any]


class AddColumnRequest(BaseModel):
    dataset_id: str
    column_name: str
    column_type: Optional[str] = "VARCHAR"


@router.post("/{dataset_id}/data/add-row")
async def add_dataset_row(dataset_id: str, request: AddRowRequest):
    """Add a new row to a dataset."""
    try:
        await dataset_service._ensure_initialized()

        if request.dataset_id != dataset_id:
            raise HTTPException(status_code=400, detail="dataset_id mismatch")

        # Prefer DuckDB when available
        duckdb_exists = await dataset_service.data_operations.duckdb_service.table_exists(dataset_id)
        if duckdb_exists:
            new_row_id = await dataset_service.data_operations.duckdb_service.add_row(dataset_id, request.row_data)
            return {"status": "success", "row_id": new_row_id}

        raise HTTPException(status_code=400, detail="Dataset not found or not using DuckDB storage")

    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except Exception as e:
        logger.error(f"Error adding row to dataset {dataset_id}: {str(e)}")
        raise HTTPException(status_code=500, detail=str(e))


@router.delete("/{dataset_id}/data/delete-row/{row_id}")
async def delete_dataset_row(dataset_id: str, row_id: int):
    """Delete a row from a dataset by row_id."""
    try:
        await dataset_service._ensure_initialized()

        # Prefer DuckDB when available
        duckdb_exists = await dataset_service.data_operations.duckdb_service.table_exists(dataset_id)
        if duckdb_exists:
            deleted = await dataset_service.data_operations.duckdb_service.delete_row(dataset_id, row_id)
            if not deleted:
                raise HTTPException(status_code=404, detail="Row not found")
            return {"status": "success"}

        raise HTTPException(status_code=400, detail="Dataset not found or not using DuckDB storage")

    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except Exception as e:
        logger.error(f"Error deleting row from dataset {dataset_id}: {str(e)}")
        raise HTTPException(status_code=500, detail=str(e))


@router.post("/{dataset_id}/data/add-column")
async def add_dataset_column(dataset_id: str, request: AddColumnRequest):
    """Add a new column to a dataset."""
    try:
        await dataset_service._ensure_initialized()

        if request.dataset_id != dataset_id:
            raise HTTPException(status_code=400, detail="dataset_id mismatch")

        # Prefer DuckDB when available
        duckdb_exists = await dataset_service.data_operations.duckdb_service.table_exists(dataset_id)
        if duckdb_exists:
            added = await dataset_service.data_operations.duckdb_service.add_column(
                dataset_id, request.column_name, request.column_type or "VARCHAR"
            )
            if added:
                return {"status": "success"}
            else:
                raise HTTPException(status_code=500, detail="Failed to add column")

        raise HTTPException(status_code=400, detail="Dataset not found or not using DuckDB storage")

    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except Exception as e:
        logger.error(f"Error adding column to dataset {dataset_id}: {str(e)}")
        raise HTTPException(status_code=500, detail=str(e))


@router.delete("/{dataset_id}/data/delete-column/{column_name}")
async def delete_dataset_column(dataset_id: str, column_name: str):
    """Delete a column from a dataset."""
    try:
        await dataset_service._ensure_initialized()

        # Prefer DuckDB when available
        duckdb_exists = await dataset_service.data_operations.duckdb_service.table_exists(dataset_id)
        if duckdb_exists:
            deleted = await dataset_service.data_operations.duckdb_service.delete_column(dataset_id, column_name)
            if deleted:
                return {"status": "success"}
            else:
                raise HTTPException(status_code=500, detail="Failed to delete column")

        raise HTTPException(status_code=400, detail="Dataset not found or not using DuckDB storage")

    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except Exception as e:
        logger.error(f"Error deleting column from dataset {dataset_id}: {str(e)}")
        raise HTTPException(status_code=500, detail=str(e))


@router.post("/{dataset_id}/clean/execute")
async def execute_cleaning_operations(dataset_id: str, request: CleaningExecuteRequest):
    """Execute server-side cleaning operations (SQL ops only) against DuckDB.

    UI should treat this as the only way to modify large datasets from Cleaning.
    """
    try:
        await dataset_service._ensure_initialized()

        if request.dataset_id != dataset_id:
            raise HTTPException(status_code=400, detail="dataset_id mismatch")

        ops = [o.dict() for o in (request.operations or [])]
        if not ops:
            return {"status": "success", "applied_ops": 0}

        duckdb_exists = await dataset_service.data_operations.duckdb_service.table_exists(dataset_id)
        if not duckdb_exists:
            raise HTTPException(status_code=404, detail="DuckDB dataset table not found")

        applied = await dataset_service.data_operations.duckdb_service.apply_cleaning_operations(dataset_id, ops)

        # Refresh SQLite metadata counts after destructive operations
        try:
            row_count = await dataset_service.data_operations.duckdb_service.get_row_count(dataset_id)
            cols = await dataset_service.data_operations.duckdb_service.get_visible_columns(dataset_id)
            await dataset_service.data_operations.update_dataset_metadata(dataset_id, {
                'rows': int(row_count),
                'columns': int(len(cols)),
            })
        except Exception as meta_exc:
            logger.warning("Cleaning applied but failed to refresh metadata for %s: %s", dataset_id, meta_exc)

        return {"status": "success", "applied_ops": applied}
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except HTTPException:
        raise
    except Exception as e:
        logger.error("Error executing cleaning ops for %s: %s", dataset_id, e)
        raise HTTPException(status_code=500, detail=str(e))


@router.post("/{dataset_id}/preprocess")
async def preprocess_dataset(dataset_id: str, request: DatasetPreprocessRequest):
    """Apply preprocessing steps (optionally AI-assisted) to an existing dataset."""
    try:
        logger.info(f"Preprocessing dataset {dataset_id}")
        plan_dict = request.plan.dict(exclude_unset=True) if request.plan else {}
        payload = {
            'plan': plan_dict,
            'ai_instructions': request.ai_instructions,
            'dry_run': request.dry_run,
            'preview_rows': request.preview_rows
        }
        result = await dataset_service.preprocess_dataset(dataset_id, payload)
        return result
    except ValueError as e:
        detail = str(e)
        status = 404 if "not found" in detail.lower() else 400
        raise HTTPException(status_code=status, detail=detail)
    except Exception as e:
        logger.error(f"Error preprocessing dataset {dataset_id}: {str(e)}")
        raise HTTPException(status_code=500, detail="Failed to preprocess dataset")


@router.post("/{dataset_id}/auto-clean/v1/plan")
async def safe_auto_clean_v1_plan(dataset_id: str, request: AutoCleanV1PlanRequest):
    """Build a deterministic Safe Auto-Clean v1 plan + preview (no mutation)."""
    try:
        await dataset_service._ensure_initialized()

        # Ensure DuckDB table exists (migrate legacy SQLite table if needed)
        ok = await dataset_service.data_operations._ensure_duckdb_dataset(dataset_id)
        if not ok:
            raise HTTPException(status_code=404, detail="DuckDB dataset table not found")

        plan = await dataset_service.data_operations.duckdb_service.safe_auto_clean_v1_plan(
            dataset_id,
            preview_rows=request.preview_rows,
            case_mode=request.case_mode or 'lower',
            iqr_factor=request.iqr_factor,
            null_likes=request.null_likes,
        )
        return safe_json_serialize(plan)
    except HTTPException:
        raise
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except Exception as e:
        logger.error("Error building auto-clean v1 plan for %s: %s", dataset_id, e)
        raise HTTPException(status_code=500, detail="Failed to build auto-clean plan")


@router.post("/{dataset_id}/auto-clean/v1/apply")
async def safe_auto_clean_v1_apply(dataset_id: str, request: AutoCleanV1ApplyRequest):
    """Apply Safe Auto-Clean v1 by creating a new dataset (original preserved)."""
    try:
        await dataset_service._ensure_initialized()

        ok = await dataset_service.data_operations._ensure_duckdb_dataset(dataset_id)
        if not ok:
            raise HTTPException(status_code=404, detail="DuckDB dataset table not found")

        new_dataset_id = str(uuid.uuid4())
        result = await dataset_service.data_operations.duckdb_service.safe_auto_clean_v1_apply(
            dataset_id,
            new_dataset_id=new_dataset_id,
            case_mode=request.case_mode or 'lower',
            iqr_factor=request.iqr_factor,
            null_likes=request.null_likes,
        )

        # Persist minimal metadata for the new dataset so it shows up in lists.
        src_meta = await dataset_service.sqlite_service.get_dataset_metadata(dataset_id) or {}
        src_name = src_meta.get('name') or f"Dataset {dataset_id}"
        new_name = f"{src_name} (Auto-Clean v1)"

        rows_after = await dataset_service.data_operations.duckdb_service.get_row_count(new_dataset_id)
        visible_cols = await dataset_service.data_operations.duckdb_service.get_visible_columns(new_dataset_id)

        await dataset_service.sqlite_service.save_dataset_metadata(
            new_dataset_id,
            {
                'id': new_dataset_id,
                'name': new_name,
                'rows': int(rows_after),
                'columns': int(len(visible_cols)),
                'size_bytes': int(src_meta.get('size_bytes') or 0),
                'status': 'ready',
            },
        )

        return safe_json_serialize({
            'status': 'success',
            'source_dataset_id': dataset_id,
            **result,
            'new_dataset_name': new_name,
        })
    except HTTPException:
        raise
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except Exception as e:
        logger.error("Error applying auto-clean v1 for %s: %s", dataset_id, e)
        raise HTTPException(status_code=500, detail="Failed to apply auto-clean")


@router.post("/{dataset_id}/visualization/series")
async def visualization_series(dataset_id: str, request: VisualizationSeriesRequest):
    """Return chart-ready series computed over the full dataset in DuckDB."""
    try:
        await dataset_service._ensure_initialized()

        ok = await dataset_service.data_operations._ensure_duckdb_dataset(dataset_id)
        if not ok:
            raise HTTPException(status_code=404, detail="DuckDB dataset table not found")

        result = await dataset_service.data_operations.duckdb_service.visualization_series(
            dataset_id=dataset_id,
            chart_type=request.chart_type,
            x_column=request.x_column,
            y_column=request.y_column,
            z_column=request.z_column,
            aggregation=request.aggregation or 'avg',
            top_n=request.top_n or 50,
            max_points=request.max_points or 500,
            bins=request.bins or 20,
        )
        return safe_json_serialize(result)
    except HTTPException:
        raise
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except Exception as e:
        logger.error("Error building visualization series for %s: %s", dataset_id, e)
        raise HTTPException(status_code=500, detail="Failed to build visualization series")

@router.get("/{dataset_id}/export")
async def export_dataset(dataset_id: str, format: str = "csv"):
    """Export dataset in specified format"""
    try:
        logger.info(f"Exporting dataset {dataset_id} as {format}")
        
        # Ensure services are initialized
        await dataset_service._ensure_initialized()
        
        # Get the dataset data
        df = await dataset_service.data_operations.get_dataset(dataset_id)
        
        if df is None:
            raise HTTPException(status_code=404, detail="Dataset not found")
            
        # Create a temporary file
        with tempfile.NamedTemporaryFile(delete=False, suffix=f".{format}") as tmp:
            file_path = tmp.name
            
        if format.lower() == 'csv':
            df.to_csv(file_path, index=False)
            media_type = "text/csv"
        elif format.lower() == 'xlsx':
            df.to_excel(file_path, index=False)
            media_type = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        elif format.lower() == 'json':
            df.to_json(file_path, orient='records')
            media_type = "application/json"
        else:
            raise HTTPException(status_code=400, detail=f"Unsupported format: {format}")
            
        # Return as downloadable file
        filename = f"export_{dataset_id}.{format}"
        
        return FileResponse(
            path=file_path, 
            filename=filename, 
            media_type=media_type
        )
    except Exception as e:
        logger.error(f"Error exporting dataset: {str(e)}")
        raise HTTPException(status_code=500, detail=str(e))

# --- END NEW ENDPOINTS ---

@router.post("/upload", response_model=DatasetResponse)
async def upload_dataset(file: UploadFile = File(...)):
    """Upload and process a dataset file"""
    try:
        logger.info(f"Starting upload for file: {file.filename}")
        
        # Validate file type
        allowed_extensions = ['.csv', '.xlsx', '.xls', '.json']
        file_extension = Path(file.filename).suffix.lower()
        
        if file_extension not in allowed_extensions:
            raise HTTPException(
                status_code=400, 
                detail=f"Unsupported file type. Allowed types: {', '.join(allowed_extensions)}"
            )
        
        # Ensure services are initialized
        await dataset_service._ensure_initialized()
        logger.info("Dataset service initialized")
        
        # Save uploaded file safely.
        # Never trust user-provided filenames for filesystem paths.
        original_filename = safe_filename(file.filename, default=f"upload{file_extension}")

        # Use a generated filename to avoid traversal and collisions.
        temp_filename = f"{uuid.uuid4().hex}{file_extension}"
        file_path = dataset_service.upload_dir / temp_filename
        
        try:
            with open(file_path, "wb") as buffer:
                content = await file.read()
                buffer.write(content)
            
            logger.info(f"File saved to: {file_path}")
            
            # Process the file
            result = await dataset_service.process_uploaded_file(str(file_path), original_filename)
            logger.info(f"File processed successfully: {result.get('id', 'unknown')}")
            
            return DatasetResponse(**result)
            
        except Exception as e:
            logger.error(f"Error processing file {file.filename}: {str(e)}")
            raise HTTPException(status_code=500, detail=f"Error processing file: {str(e)}")
        
        finally:
            # Clean up uploaded file
            if file_path.exists():
                try:
                    file_path.unlink()
                    logger.info(f"Cleaned up temporary file: {file_path}")
                except Exception as e:
                    logger.warning(f"Could not clean up file {file_path}: {e}")
        
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Unexpected error uploading dataset: {str(e)}")
        raise HTTPException(status_code=500, detail=f"Server error: {str(e)}")


@router.get("", response_model=List[DatasetResponse], include_in_schema=False)
@router.get("/", response_model=List[DatasetResponse])
async def list_datasets():
    """Get list of all datasets"""
    try:
        # Try to get from SQLite first
        sqlite_datasets = await dataset_service.get_all_datasets()

        # If SQLite has datasets, normalize them to DatasetResponse
        if sqlite_datasets:
            normalized: List[DatasetResponse] = []
            stale_dataset_ids: List[str] = []
            
            # Get existing DuckDB tables once for validation
            from app.services.duckdb_service import duckdb_service
            existing_tables = await duckdb_service.get_existing_tables()
            
            for item in sqlite_datasets:
                try:
                    dataset_id = item.get('id')
                    
                    # Validate that the dataset actually has a table in DuckDB
                    # If not, skip it (stale metadata) and mark for cleanup
                    table_name = f"dataset_{dataset_id.replace('-', '_')}"
                    if table_name not in existing_tables:
                        logger.warning(f"Skipping dataset {dataset_id} - DuckDB table {table_name} does not exist (stale metadata)")
                        stale_dataset_ids.append(dataset_id)
                        continue
                    
                    rows = item.get('rows') or 0
                    columns = item.get('columns') or 0
                    size_val = (
                        item.get('size')
                        or item.get('size_bytes')
                        or (rows * columns)
                        or 0
                    )
                    payload = {
                        'id': item.get('id'),
                        'name': item.get('name'),
                        'size': int(size_val) if isinstance(size_val, (int, float)) else 0,
                        'uploaded_at': item.get('uploaded_at') or item.get('created_at') or datetime.now().isoformat(),
                        'status': item.get('status', 'ready'),
                        'rows': rows,
                        'columns': columns,
                        # Hardcode column_info empty to avoid any serialization issues in the list endpoint
                        'column_info': []
                    }
                    normalized.append(DatasetResponse(**payload))
                except Exception as e:
                    logger.warning(f"Error normalizing dataset metadata for {item.get('id')}: {e}")
                    continue

            # Clean up stale dataset metadata from SQLite
            if stale_dataset_ids:
                try:
                    for stale_id in stale_dataset_ids:
                        await dataset_service.sqlite_service.delete_dataset_metadata(stale_id)
                        logger.info(f"Cleaned up stale dataset metadata: {stale_id}")
                except Exception as e:
                    logger.warning(f"Error cleaning up stale datasets: {e}")

            logger.info(f"Returning {len(normalized)} datasets")
            return normalized

        # Fallback to in-memory cache if SQLite empty
        memory_responses: List[DatasetResponse] = []
        for dataset_id, info in dataset_service.datasets.items():
            try:
                cleaned_info = {}
                for key, value in info.items():
                    if key != 'dataframe':
                        cleaned_info[key] = safe_json_serialize(value)

                rows = cleaned_info.get('rows') or (len(info['dataframe']) if 'dataframe' in info else 0)
                columns = cleaned_info.get('columns') or (len(info['dataframe'].columns) if 'dataframe' in info else 0)
                size_fallback = rows * columns

                memory_responses.append(DatasetResponse(
                    id=cleaned_info['id'],
                    name=cleaned_info['name'],
                    size=cleaned_info.get('size', size_fallback),
                    uploaded_at=cleaned_info['uploaded_at'],
                    status=cleaned_info.get('status', 'ready'),
                    rows=rows,
                    columns=columns,
                    column_info=cleaned_info.get('column_info', [])
                ))
            except Exception as e:
                logger.warning(f"Error processing in-memory dataset {dataset_id}: {e}")
                continue

        logger.info(f"Returning {len(memory_responses)} datasets (memory fallback)")
        return memory_responses
    
    except Exception as e:
        logger.error(f"Error listing datasets: {str(e)}")
        raise HTTPException(status_code=500, detail="Error retrieving datasets")


@router.get("/summary")
async def get_datasets_summary():
    """Get summary statistics of all datasets"""
    try:
        summary = dataset_service.get_datasets_summary()
        return summary
    except Exception as e:
        logger.error(f"Error getting datasets summary: {str(e)}")
        raise HTTPException(status_code=500, detail="Error retrieving datasets summary")


@router.get("/status")
async def status_check():
    """Status check endpoint - alternative to health"""
    try:
        # Test SQLite connection
        await dataset_service._ensure_initialized()
        
        # Get basic stats
        datasets = await dataset_service.get_all_datasets()
        
        return {
            "status": "healthy", 
            "service": "datasets",
            "sqlite_initialized": True,
            "datasets_count": len(datasets),
            "backend_type": "sqlite",
            "timestamp": "2024-12-19T10:30:00Z",
            "route_working": True
        }
    except Exception as e:
        logger.error(f"Status check failed: {str(e)}")
        return {
            "status": "degraded", 
            "service": "datasets",
            "error": str(e),
            "sqlite_initialized": False,
            "timestamp": "2024-12-19T10:30:00Z",
            "route_working": True
        }

@router.get("/health")
async def health_check():
    """Health check endpoint"""
    try:
        # Test SQLite connection
        await dataset_service._ensure_initialized()
        
        # Get basic stats
        datasets = await dataset_service.get_all_datasets()
        
        return {
            "status": "healthy", 
            "service": "datasets",
            "sqlite_initialized": True,
            "datasets_count": len(datasets),
            "backend_type": "sqlite",
            "timestamp": "2024-12-19T10:30:00Z"  # Added to verify route is working
        }
    except Exception as e:
        logger.error(f"Health check failed: {str(e)}")
        return {
            "status": "degraded", 
            "service": "datasets",
            "error": str(e),
            "sqlite_initialized": False,
            "timestamp": "2024-12-19T10:30:00Z"
        }


@router.get("/discover/scan")
async def discover_datasets_endpoint(scan_depth: int = Query(3, ge=1, le=5)):
    """
    Discover existing dataset files on the device
    Scans common folders (Downloads, Documents, Desktop, etc.)
    
    Query Parameters:
        scan_depth: How deep to scan subdirectories (1-5, default 3)
    
    Returns:
        List of discovered dataset files with metadata
    """
    try:
        logger.info(f"Starting dataset discovery with scan_depth={scan_depth}")
        
        # Run the discovery service
        discovered = dataset_discovery_service.discover_datasets(scan_depth=scan_depth)
        
        logger.info(f"Found {len(discovered)} dataset files")
        
        return {
            "status": "success",
            "discovered_count": len(discovered),
            "datasets": discovered
        }
    
    except Exception as e:
        logger.error(f"Error discovering datasets: {str(e)}")
        raise HTTPException(status_code=500, detail=f"Error discovering datasets: {str(e)}")


@router.post("/discover/import")
async def import_discovered_dataset(file_path: str = Query(...)):
    """
    Import a discovered dataset file into the system
    
    Query Parameters:
        file_path: Full path to the dataset file to import
    
    Returns:
        Imported dataset info
    """
    try:
        logger.info(f"Importing discovered dataset from: {file_path}")
        
        # Ensure services are initialized
        await dataset_service._ensure_initialized()
        
        # Import the dataset
        result = await dataset_discovery_service.import_discovered_dataset(
            file_path,
            dataset_service
        )
        
        logger.info(f"Successfully imported dataset: {result.get('id')}")
        
        return DatasetResponse(**result)
    
    except FileNotFoundError as e:
        logger.error(f"File not found: {str(e)}")
        raise HTTPException(status_code=404, detail=str(e))
    
    except Exception as e:
        logger.error(f"Error importing discovered dataset: {str(e)}")
        raise HTTPException(status_code=500, detail=f"Error importing dataset: {str(e)}")


@router.get("/discover/list")
async def list_discovered_datasets():
    """
    Get list of discovered datasets from recent scans
    
    Returns:
        List of discovered datasets
    """
    try:
        return {
            "status": "success",
            "discovered_datasets": dataset_discovery_service.discovered_datasets
        }
    
    except Exception as e:
        logger.error(f"Error listing discovered datasets: {str(e)}")
        raise HTTPException(status_code=500, detail=str(e))


@router.get("/{dataset_id}/preview")
async def get_dataset_preview(
    dataset_id: str,
    limit: int = Query(500, ge=1, le=10000),
    offset: int = Query(0, ge=0),
    sort_col: Optional[str] = Query(None),
    sort_dir: Optional[str] = Query(None),
    filter_col: Optional[str] = Query(None),
    filter_op: Optional[str] = Query(None),
    filter_val: Optional[str] = Query(None),
    filter_case_sensitive: bool = Query(False),
):
    """Get preview of dataset data"""
    try:
        # First, try to get from SQLite/DuckDB
        preview = await dataset_service.get_dataset_preview(
            dataset_id,
            limit=limit,
            offset=offset,
            sort_col=sort_col,
            sort_dir=sort_dir,
            filter_col=filter_col,
            filter_op=filter_op,
            filter_val=filter_val,
            filter_case_sensitive=filter_case_sensitive,
        )
        
        # Additional safety check for JSON serialization
        try:
            # Test JSON serialization to catch any remaining issues
            import json
            json.dumps(preview)
        except (TypeError, ValueError) as json_error:
            logger.error(f"JSON serialization error in preview for dataset {dataset_id}: {json_error}")
            # Return a sanitized version
            sanitized_preview = {
                'data': [],
                'columns': preview.get('columns', []),
                'total_rows': preview.get('total_rows', 0),
                'showing_rows': 0,
                'row_ids': [],
                'error': 'Data contains non-serializable values'
            }
            return sanitized_preview
        
        return preview
    
    except HTTPException:
        raise
    except ValueError as e:
        raise HTTPException(status_code=404, detail=str(e))
    except Exception as e:
        logger.error(f"Error getting preview for dataset {dataset_id}: {str(e)}")
        raise HTTPException(status_code=500, detail=f"Error getting preview: {str(e)}")


@router.get("/{dataset_id}/full-data")
async def get_full_dataset_data(
    dataset_id: str,
    limit: int = Query(10000, ge=1, le=10000),
    offset: int = Query(0, ge=0),
    sort_col: Optional[str] = Query(None),
    sort_dir: Optional[str] = Query(None),
    filter_col: Optional[str] = Query(None),
    filter_op: Optional[str] = Query(None),
    filter_val: Optional[str] = Query(None),
    filter_case_sensitive: bool = Query(False),
):
    """Get full dataset data with pagination for large datasets"""
    try:
        # Try to load dataset directly from SQLite/DuckDB (no memory cache check needed)
        data = await dataset_service.get_dataset_preview(
            dataset_id,
            limit=limit,
            offset=offset,
            sort_col=sort_col,
            sort_dir=sort_dir,
            filter_col=filter_col,
            filter_op=filter_op,
            filter_val=filter_val,
            filter_case_sensitive=filter_case_sensitive,
        )
        
        # Ensure JSON serializability
        try:
            import json
            json.dumps(data)
        except (TypeError, ValueError) as json_error:
            logger.error(f"JSON serialization error for full data of {dataset_id}: {json_error}")
            # Return sanitized version
            return {
                'data': [],
                'columns': data.get('columns', []),
                'total_rows': data.get('total_rows', 0),
                'showing_rows': 0,
                'offset': offset,
                'limit': limit,
                'row_ids': [],
                'error': 'Data contains non-serializable values'
            }
        
        return data
    
    except HTTPException:
        raise
    except ValueError as e:
        raise HTTPException(status_code=404, detail=str(e))
    except Exception as e:
        logger.error(f"Error getting full data for dataset {dataset_id}: {str(e)}")
        raise HTTPException(status_code=500, detail=f"Error getting full data: {str(e)}")


@router.post("/{dataset_id}/chat", response_model=ChatResponse)
async def chat_with_dataset(dataset_id: str, message: ChatMessage):
    """Chat with dataset using natural language"""
    try:
        # Check if dataset exists in metadata (don't require memory cache)
        await dataset_service._ensure_initialized()
        metadata = await dataset_service.sqlite_service.get_dataset_metadata(dataset_id)
        
        if not metadata:
            # Fallback: check memory cache for backward compatibility
            if dataset_id not in dataset_service.datasets:
                raise HTTPException(status_code=404, detail="Dataset not found")
            info = dataset_service.datasets[dataset_id]
            if info.get('status') == 'error':
                raise HTTPException(status_code=400, detail=f"Dataset has errors: {info.get('error_message', 'Unknown error')}")
        else:
            # Check status from metadata
            if metadata.get('status') == 'error':
                raise HTTPException(status_code=400, detail=f"Dataset has errors: {metadata.get('error_message', 'Unknown error')}")
        
        response = await dataset_service.process_chat_query(
            dataset_id,
            message.query,
            api_key=message.api_key,
            allow_online=bool(getattr(message, 'allow_online', False)),
            confirm_send=bool(getattr(message, 'confirm_send', False)),
            selected_context=getattr(message, 'selected_context', None),
        )
        return ChatResponse(
            response=response,
            timestamp=datetime.now()
        )
    
    except HTTPException:
        raise
    except ValueError as e:
        raise HTTPException(status_code=404, detail=str(e))
    except Exception as e:
        logger.error(f"Error processing chat query for dataset {dataset_id}: {str(e)}")
        raise HTTPException(status_code=500, detail=f"Error processing query: {str(e)}")

@router.post("/{dataset_id}/chat/preview", response_model=GeminiPreviewResponse)
async def preview_chat_payload(dataset_id: str, request: GeminiPreviewRequest):
    """Preview what would be sent to Gemini (redaction + allow/deny decision).

    This endpoint never performs outbound network calls.
    """
    if dataset_id != request.dataset_id:
        raise HTTPException(status_code=400, detail="dataset_id mismatch")

    # Determine whether online Gemini would be allowed if the user confirms.
    effective_key = request.api_key or get_gemini_api_key()

    gate = validate_gemini_online_request(
        allow_online=request.allow_online,
        api_key=effective_key,
        confirm_send=True,  # preview is pre-confirmation; this is a structural check
        selected_context=request.selected_context,
    )

    redacted, redactions = redact_text(request.selected_context)
    return GeminiPreviewResponse(
        allowed=gate.allowed,
        reason=gate.reason,
        selected_chars=len(request.selected_context or ""),
        redacted_context=redacted,
        redactions=[{"kind": r.kind, "count": r.count} for r in redactions],
    )


@router.post("/{dataset_id}/chart")
async def create_chart(dataset_id: str, chart_request: ChartRequest):
    """Create a chart from dataset"""
    try:
        if dataset_id not in dataset_service.datasets:
            raise HTTPException(status_code=404, detail="Dataset not found")
        
        info = dataset_service.datasets[dataset_id]
        if info.get('status') == 'error':
            raise HTTPException(status_code=400, detail=f"Dataset has errors: {info.get('error_message', 'Unknown error')}")
        
        chart = await dataset_service.create_chart(
            dataset_id=dataset_id,
            chart_type=chart_request.chart_type,
            x_column=chart_request.x_column,
            y_column=chart_request.y_column,
            group_by=chart_request.group_by,
            title=chart_request.title,
            color_scheme=chart_request.color_scheme,
            color_sequence=chart_request.color_sequence,
            template=chart_request.template,
            show_legend=chart_request.show_legend
        )
        return chart
    except HTTPException:
        raise
    except ValueError as e:
        raise HTTPException(status_code=404, detail=str(e))
    except Exception as e:
        logger.error(f"Error creating chart for dataset {dataset_id}: {str(e)}")
        raise HTTPException(status_code=500, detail=f"Error creating chart: {str(e)}")

@router.get("/{dataset_id}/charts", response_model=List[ChartInfo])
async def list_charts(dataset_id: str):
    """List saved charts for a dataset"""
    try:
        if dataset_id not in dataset_service.datasets:
            raise HTTPException(status_code=404, detail="Dataset not found")

        charts = dataset_service.charts.get(dataset_id, [])
        return charts
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error listing charts for dataset {dataset_id}: {str(e)}")
        raise HTTPException(status_code=500, detail=f"Error listing charts: {str(e)}")


@router.delete("/{dataset_id}/charts/{chart_id}")
async def delete_chart(dataset_id: str, chart_id: str):
    """Delete a saved chart for a dataset"""
    try:
        if dataset_id not in dataset_service.datasets:
            raise HTTPException(status_code=404, detail="Dataset not found")

        charts = dataset_service.charts.get(dataset_id, [])
        new_list = [c for c in charts if c.get('id') != chart_id]
        if len(new_list) == len(charts):
            raise HTTPException(status_code=404, detail="Chart not found")
        dataset_service.charts[dataset_id] = new_list
        dataset_service._save_charts()
        return {"message": "Chart deleted"}
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error deleting chart {chart_id} for dataset {dataset_id}: {str(e)}")
        raise HTTPException(status_code=500, detail=f"Error deleting chart: {str(e)}")


@router.post("/{dataset_id}/export")
async def export_dataset(dataset_id: str, format: str = "csv"):
    """Export dataset"""
    try:
        df = await dataset_service.data_operations.retrieve_dataset(dataset_id)
        if df is None:
            raise HTTPException(status_code=404, detail="Dataset not found")
            
        if format.lower() == 'csv':
            content = df.to_csv(index=False)
            return Response(content=content, media_type="text/csv", headers={"Content-Disposition": f"attachment; filename=dataset_{dataset_id}.csv"})
        elif format.lower() == 'excel':
            output = io.BytesIO()
            with pd.ExcelWriter(output, engine='xlsxwriter') as writer:
                df.to_excel(writer, index=False)
            content = output.getvalue()
            return Response(content=content, media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", headers={"Content-Disposition": f"attachment; filename=dataset_{dataset_id}.xlsx"})
        else:
            raise HTTPException(status_code=400, detail="Unsupported format")
    except Exception as e:
        logger.error(f"Error exporting dataset {dataset_id}: {str(e)}")
        raise HTTPException(status_code=500, detail=str(e))


@router.get("/{dataset_id}/recommendations")
async def get_visualization_recommendations(dataset_id: str):
    """Get AI-powered visualization recommendations"""
    try:
        if dataset_id not in dataset_service.datasets:
            raise HTTPException(status_code=404, detail="Dataset not found")
        
        info = dataset_service.datasets[dataset_id]
        if info.get('status') == 'error':
            raise HTTPException(status_code=400, detail=f"Dataset has errors: {info.get('error_message', 'Unknown error')}")
        
        recommendations = await dataset_service.get_visualization_recommendations(dataset_id)
        return {"recommendations": recommendations}
    
    except HTTPException:
        raise
    except ValueError as e:
        raise HTTPException(status_code=404, detail=str(e))
    except Exception as e:
        logger.error(f"Error getting recommendations for dataset {dataset_id}: {str(e)}")
        raise HTTPException(status_code=500, detail=f"Error getting recommendations: {str(e)}")


@router.get("/test/connection")
async def test_connection():
    """Test API connection"""
    try:
        summary = dataset_service.get_datasets_summary()
        return {
            "status": "connected",
            "message": "Clarivo API is working",
            "datasets_count": summary['total_datasets'],
            "total_rows": summary['total_rows'],
            "total_columns": summary['total_columns']
        }
    except Exception as e:
        logger.error(f"Error in connection test: {str(e)}")
        return {
            "status": "connected",
            "message": "Clarivo API is working",
            "datasets_count": 0,
            "error": "Could not retrieve dataset summary"
        }


@router.post("/{dataset_id}/generate_chart")
async def generate_chart(dataset_id: str, request: GenerateChartRequest):
    """Generate a chart with enhanced configuration"""
    try:
        if dataset_id not in dataset_service.datasets:
            raise HTTPException(status_code=404, detail="Dataset not found")
        
        info = dataset_service.datasets[dataset_id]
        if info.get('status') == 'error':
            raise HTTPException(status_code=400, detail=f"Dataset has errors: {info.get('error_message', 'Unknown error')}")
        
        # Create chart configuration
        chart_config = ChartConfig(
            id=f"chart-{len(dataset_service.charts.get(dataset_id, [])) + 1:03d}",
            title=request.title or f"{request.chart_type.value.title()} Chart",
            type=request.chart_type,
            status=ChartStatus.LOADING,
            config=request.config
        )
        
        # Generate chart data
        chart_data = await dataset_service.generate_chart_data(
            dataset_id=dataset_id,
            chart_type=request.chart_type.value,
            config=request.config
        )
        
        if chart_data:
            chart_config.status = ChartStatus.READY
            chart_config.data = chart_data
        else:
            chart_config.status = ChartStatus.NO_DATA
            chart_config.message = "No data available. Check your column selections."
        
        chart_config.updated_at = datetime.now()
        
        # Save chart to dataset
        if dataset_id not in dataset_service.charts:
            dataset_service.charts[dataset_id] = []
        dataset_service.charts[dataset_id].append(chart_config.dict())
        dataset_service._save_charts()
        
        return chart_config
        
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error generating chart for dataset {dataset_id}: {str(e)}")
        raise HTTPException(status_code=500, detail=f"Error generating chart: {str(e)}")


@router.post("/{dataset_id}/ai_generate")
async def ai_generate_charts(dataset_id: str, request: AIGenerateRequest):
    """Generate charts using AI based on natural language prompt"""
    try:
        try:
            await dataset_service._get_loaded_dataset(dataset_id)
        except ValueError:
            raise HTTPException(status_code=404, detail="Dataset not found")
        
        # Use AI service to generate chart suggestions
        suggestions = await dataset_service.generate_ai_suggestions(
            dataset_id=dataset_id,
            prompt=request.prompt,
            action=request.action
        )
        
        return {
            "suggestions": suggestions,
            "generated_at": datetime.now()
        }
        
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error generating AI suggestions for dataset {dataset_id}: {str(e)}")
        raise HTTPException(status_code=500, detail=f"Error generating AI suggestions: {str(e)}")


@router.post("/{dataset_id}/export_chart_png")
async def export_chart_png(dataset_id: str, request: ExportChartRequest):
    """Export chart as PNG image"""
    try:
        if dataset_id not in dataset_service.datasets:
            raise HTTPException(status_code=404, detail="Dataset not found")
        
        # Find the chart
        charts = dataset_service.charts.get(dataset_id, [])
        chart = next((c for c in charts if c.get('id') == request.chart_id), None)
        
        if not chart:
            raise HTTPException(status_code=404, detail="Chart not found")
        
        # Generate PNG export
        png_data = await dataset_service.export_chart_as_png(
            dataset_id=dataset_id,
            chart_config=chart
        )
        
        return {
            "chart_id": request.chart_id,
            "format": "PNG",
            "data": png_data,
            "exported_at": datetime.now()
        }
        
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error exporting chart {request.chart_id} as PNG: {str(e)}")
        raise HTTPException(status_code=500, detail=f"Error exporting chart: {str(e)}")


@router.post("/{dataset_id}/export_chart_svg")
async def export_chart_svg(dataset_id: str, request: ExportChartRequest):
    """Export chart as SVG image"""
    try:
        if dataset_id not in dataset_service.datasets:
            raise HTTPException(status_code=404, detail="Dataset not found")
        
        # Find the chart
        charts = dataset_service.charts.get(dataset_id, [])
        chart = next((c for c in charts if c.get('id') == request.chart_id), None)
        
        if not chart:
            raise HTTPException(status_code=404, detail="Chart not found")
        
        # Generate SVG export
        svg_data = await dataset_service.export_chart_as_svg(
            dataset_id=dataset_id,
            chart_config=chart
        )
        
        return {
            "chart_id": request.chart_id,
            "format": "SVG",
            "data": svg_data,
            "exported_at": datetime.now()
        }
        
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error exporting chart {request.chart_id} as SVG: {str(e)}")
        raise HTTPException(status_code=500, detail=f"Error exporting chart: {str(e)}")


@router.post("/{dataset_id}/export_chart_data")
async def export_chart_data(dataset_id: str, request: ExportChartRequest):
    """Export chart data as JSON"""
    try:
        if dataset_id not in dataset_service.datasets:
            raise HTTPException(status_code=404, detail="Dataset not found")
        
        # Find the chart
        charts = dataset_service.charts.get(dataset_id, [])
        chart = next((c for c in charts if c.get('id') == request.chart_id), None)
        
        if not chart:
            raise HTTPException(status_code=404, detail="Chart not found")
        
        return {
            "chart_id": request.chart_id,
            "format": "JSON",
            "data": chart.get('data', {}),
            "config": chart.get('config', {}),
            "exported_at": datetime.now()
        }
        
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error exporting chart {request.chart_id} data: {str(e)}")
        raise HTTPException(status_code=500, detail=f"Error exporting chart data: {str(e)}")


@router.post("/{dataset_id}/export_chart_data_csv")
async def export_chart_data_csv(dataset_id: str, request: ExportChartRequest):
    """Export chart data as CSV"""
    try:
        if dataset_id not in dataset_service.datasets:
            raise HTTPException(status_code=404, detail="Dataset not found")
        
        # Find the chart
        charts = dataset_service.charts.get(dataset_id, [])
        chart = next((c for c in charts if c.get('id') == request.chart_id), None)
        
        if not chart:
            raise HTTPException(status_code=404, detail="Chart not found")
        
        # Generate CSV export
        csv_data = await dataset_service.export_chart_as_csv(
            dataset_id=dataset_id,
            chart_config=chart
        )
        
        return {
            "chart_id": request.chart_id,
            "format": "CSV",
            "data": csv_data,
            "exported_at": datetime.now()
        }
        
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error exporting chart {request.chart_id} as CSV: {str(e)}")
        raise HTTPException(status_code=500, detail=f"Error exporting chart as CSV: {str(e)}")


@router.get("/{dataset_id}/get_sample_charts")
async def get_sample_charts(dataset_id: str):
    """Get sample chart suggestions based on dataset analysis"""
    try:
        if dataset_id not in dataset_service.datasets:
            raise HTTPException(status_code=404, detail="Dataset not found")
        
        suggestions = await dataset_service.generate_sample_charts(dataset_id)
        
        return {
            "dataset_id": dataset_id,
            "suggestions": suggestions,
            "generated_at": datetime.now()
        }
        
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error generating sample charts for dataset {dataset_id}: {str(e)}")
        raise HTTPException(status_code=500, detail=f"Error generating sample charts: {str(e)}")


@router.get("/{dataset_id}/dashboard_config")
async def get_dashboard_config(dataset_id: str):
    """Get dashboard configuration for a dataset"""
    try:
        if dataset_id not in dataset_service.datasets:
            raise HTTPException(status_code=404, detail="Dataset not found")
        
        config = await dataset_service.get_dashboard_config(dataset_id)
        return config
        
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error getting dashboard config for dataset {dataset_id}: {str(e)}")
        raise HTTPException(status_code=500, detail=f"Error getting dashboard config: {str(e)}")


@router.post("/{dataset_id}/dashboard_config")
async def update_dashboard_config(dataset_id: str, config: DashboardConfig):
    """Update dashboard configuration for a dataset"""
    try:
        if dataset_id not in dataset_service.datasets:
            raise HTTPException(status_code=404, detail="Dataset not found")
        
        success = await dataset_service.update_dashboard_config(dataset_id, config)
        return {"success": success}
        
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error updating dashboard config for dataset {dataset_id}: {str(e)}")
        raise HTTPException(status_code=500, detail=f"Error updating dashboard config: {str(e)}")


# --- CATCH-ALL ROUTE (MUST BE LAST) ---

@router.get("/{dataset_id}")
async def get_dataset(dataset_id: str):
    """Get dataset details"""
    try:
        await dataset_service._ensure_initialized()

        metadata = await dataset_service.sqlite_service.get_dataset_metadata(dataset_id)
        info = dataset_service.datasets.get(dataset_id)

        if not metadata and not info:
            raise HTTPException(status_code=404, detail="Dataset not found")

        combined = metadata.copy() if metadata else {}

        if info:
            if info.get('status') == 'error':
                return {
                    'id': info['id'],
                    'name': info['name'],
                    'status': 'error',
                    'error_message': info.get('error_message', 'Unknown error'),
                    'uploaded_at': info['uploaded_at']
                }

            combined = {
                'id': info.get('id', dataset_id),
                'name': info.get('name', combined.get('name', 'Dataset')),
                'rows': info.get('rows', combined.get('rows')),
                'columns': info.get('columns', combined.get('columns')),
                'status': info.get('status', combined.get('status', 'ready')),
                'uploaded_at': info.get('uploaded_at', combined.get('created_at')),
                'column_info': info.get('column_info', combined.get('column_info', [])),
                'summary': info.get('summary', combined.get('summary', {})),
                'data_quality': info.get('data_quality', combined.get('data_quality', {})),
                'preprocessing_history': info.get('preprocessing_history', combined.get('preprocessing_history', [])),
                **combined
            }

        response = {
            'id': combined.get('id', dataset_id),
            'name': combined.get('name', 'Dataset'),
            'rows': combined.get('rows', 0),
            'columns': combined.get('columns', 0),
            'status': combined.get('status', 'ready'),
            'uploaded_at': combined.get('uploaded_at') or combined.get('created_at'),
            'column_info': combined.get('column_info', []),
            'summary': combined.get('summary', {}),
            'data_quality': combined.get('data_quality', {}),
            'preprocessing_history': combined.get('preprocessing_history', [])
        }

        return response
    
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error getting dataset {dataset_id}: {str(e)}")
        raise HTTPException(status_code=500, detail="Error retrieving dataset")
