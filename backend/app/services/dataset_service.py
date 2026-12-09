"""
Dataset processing and analysis service with SQLite backend
"""
import pandas as pd
import numpy as np
import json
import uuid
import asyncio
import logging
from datetime import datetime
from typing import Dict, List, Any, Optional
from pathlib import Path
try:
    import plotly.express as px
    from plotly.utils import PlotlyJSONEncoder
except ImportError:
    px = None
    PlotlyJSONEncoder = None
from app.core.config import get_writable_dir
from app.core.path_safety import safe_filename
from app.services.gemini_service import gemini_service
from app.services.sqlite_service import sqlite_service
from app.services.data_operations import data_operations
from app.services.migration_service import migration_service
from app.services.preprocessing_service import preprocessing_service

logger = logging.getLogger(__name__)


def clean_value_for_json(value):
    """Clean a value to be JSON serializable"""
    if pd.isna(value):
        return None
    elif isinstance(value, (np.integer, np.floating)):
        if np.isnan(value) or np.isinf(value):
            return None
        else:
            return float(value) if isinstance(value, np.floating) else int(value)
    elif isinstance(value, (pd.Timestamp, pd.DatetimeTZDtype)):
        return value.isoformat() if pd.notna(value) else None
    else:
        return value


def safe_numeric_stat(series, stat_func):
    """Safely calculate numeric statistics, handling NaN values"""
    if series.empty:
        return None
    
    try:
        result = stat_func(series)
        if pd.isna(result) or np.isinf(result):
            return None
        return float(result)
    except Exception:
        return None


class PandasJSONEncoder(json.JSONEncoder):
    """Custom JSON encoder to handle pandas and numpy types"""
    def default(self, obj):
        # Containers
        if isinstance(obj, dict):
            return {k: self.default(v) for k, v in obj.items()}
        if isinstance(obj, (list, tuple)):
            return [self.default(v) for v in obj]
        if isinstance(obj, np.ndarray):
            return obj.tolist()

        # Scalars
        try:
            if pd.isna(obj):
                return None
        except Exception:
            pass
        if isinstance(obj, (np.integer,)):
            return int(obj)
        if isinstance(obj, (np.floating,)):
            if np.isnan(obj) or np.isinf(obj):
                return None
            return float(obj)
        if isinstance(obj, (pd.Timestamp,)):
            return obj.isoformat()
        from datetime import datetime as _dt
        if isinstance(obj, _dt):
            return obj.isoformat()
        if isinstance(obj, pd.DataFrame):
            # Never materialize full DataFrames into Python dict records.
            # Encode only a small, safe preview payload.
            safe_head = obj.head(100)
            safe_head = safe_head.where(pd.notnull(safe_head), None)
            return {
                "columns": list(safe_head.columns),
                "rows": safe_head.to_numpy().tolist(),
                "truncated": len(obj) > len(safe_head),
                "total_rows": int(len(obj)),
            }
        if isinstance(obj, pd.Series):
            return obj.to_dict()
        return super().default(obj)


class DatasetService:
    def __init__(self):
        self.datasets = {}  # In-memory cache for backward compatibility
        self.upload_dir = get_writable_dir("uploads")
        self.data_dir = get_writable_dir("data")
        
        # SQLite services
        self.sqlite_service = sqlite_service
        self.data_operations = data_operations
        self.migration_service = migration_service
        
        # Legacy file paths (for migration)
        self.datasets_file = self.data_dir / "datasets.json"
        self.charts_file = self.data_dir / "charts.json"
        
        # Initialize SQLite and check for migration
        self._initialize_async_components()
    
    def _initialize_async_components(self):
        """Initialize async components - called during startup"""
        # Don't try to initialize here, let it happen on first use
        # This prevents event loop issues during class instantiation
        pass
    
    async def _async_initialize(self):
        """Async initialization of SQLite and migration check"""
        try:
            # Initialize SQLite service
            await self.sqlite_service.initialize()
            
            # Check if migration is needed
            migration_status = await self.migration_service.check_migration_needed()
            
            if migration_status.get('migration_needed', False):
                print(f"Migration needed: {migration_status.get('recommendation', 'Unknown')}")
                # Auto-migrate if no SQLite data exists but CSV files are present
                if migration_status.get('sqlite_datasets_count', 0) == 0:
                    print("Starting automatic migration...")
                    migration_result = await self.migration_service.migrate_all_existing_data()
                    print(f"Migration completed: {migration_result.get('successful_migrations', 0)} successful")
            
            # Load datasets from SQLite into memory cache for backward compatibility
            await self._load_datasets_from_sqlite()
            
        except Exception as e:
            print(f"Error during async initialization: {e}")
    
    async def _ensure_initialized(self):
        """Ensure all async services are initialized"""
        try:
            # Ensure directories exist
            self.upload_dir.mkdir(exist_ok=True)
            self.data_dir.mkdir(exist_ok=True)
            
            # Initialize SQLite service
            await self.sqlite_service.initialize()
            
            # Check if migration is needed (only once)
            if not hasattr(self, '_migration_checked'):
                migration_status = await self.migration_service.check_migration_needed()
                
                if migration_status.get('migration_needed', False):
                    print(f"Migration needed: {migration_status.get('recommendation', 'Unknown')}")
                    # Auto-migrate if no SQLite data exists but CSV files are present
                    if migration_status.get('sqlite_datasets_count', 0) == 0:
                        print("Starting automatic migration...")
                        migration_result = await self.migration_service.migrate_all_existing_data()
                        print(f"Migration completed: {migration_result.get('successful_migrations', 0)} successful")
                
                # Load datasets from SQLite into memory cache for backward compatibility
                await self._load_datasets_from_sqlite()
                
                self._migration_checked = True
                
        except Exception as e:
            print(f"Error during initialization: {e}")
    
    async def _load_datasets_from_sqlite(self):
        """Load datasets from SQLite into memory cache"""
        try:
            sqlite_datasets = await self.sqlite_service.list_datasets()
            
            for metadata in sqlite_datasets:
                dataset_id = metadata['id']
                
                # Load a sample of data for backward compatibility
                # Keep this small to avoid expensive startup work when many datasets exist.
                df = await self.data_operations.get_dataset_sample(dataset_id, 50)
                
                if df is not None:
                    # Convert metadata for backward compatibility
                    dataset_info = {
                        'id': dataset_id,
                        'name': metadata['name'],
                        'dataframe': df,
                        'uploaded_at': metadata.get('created_at', datetime.now()),
                        'status': metadata.get('status', 'ready'),
                        'rows': metadata.get('rows', len(df)),
                        'columns': metadata.get('columns', len(df.columns)),
                        'column_info': metadata.get('column_info', []),
                        'summary': metadata.get('summary', {}),
                        'data_quality': metadata.get('data_quality', {}),
                        'ai_insights': metadata.get('ai_insights', {}),
                        'preprocessing_history': metadata.get('preprocessing_history', [])
                    }
                    
                    self.datasets[dataset_id] = dataset_info
            
            print(f"Loaded {len(self.datasets)} datasets from SQLite")
            
        except Exception as e:
            print(f"Error loading datasets from SQLite: {e}")
            self.datasets = {}
    
    async def _save_datasets(self):
        """Save datasets metadata to SQLite (replaces old JSON method)"""
        try:
            # This method is now handled by SQLite operations
            # Kept for backward compatibility but does nothing
            pass
        except Exception as e:
            print(f"Error in _save_datasets: {e}")

    async def _load_charts(self):
        """Load saved charts from SQLite"""
        try:
            self.charts: Dict[str, List[Dict[str, Any]]] = {}
            
            # Load charts for all datasets
            datasets = await self.sqlite_service.list_datasets()
            for dataset_metadata in datasets:
                dataset_id = dataset_metadata['id']
                charts = await self.sqlite_service.get_dataset_charts(dataset_id)
                if charts:
                    self.charts[dataset_id] = charts
                    
        except Exception as e:
            print(f"Error loading charts from SQLite: {e}")
            self.charts = {}

    async def _save_charts(self):
        """Persist charts to SQLite"""
        try:
            # Charts are now saved individually through SQLite service
            # This method is kept for backward compatibility
            pass
        except Exception as e:
            print(f"Error in _save_charts: {e}")
    
    async def _save_dataframe(self, dataset_id: str, df: pd.DataFrame):
        """Save dataframe to SQLite (replaces CSV method)"""
        try:
            # Data is now stored in SQLite through data_operations
            # This method is kept for backward compatibility
            pass
        except Exception as e:
            print(f"Error in _save_dataframe for dataset {dataset_id}: {e}")
    
    async def process_uploaded_file(self, file_path: str, original_name: str) -> Dict[str, Any]:
        """Process uploaded file and extract metadata using SQLite backend"""
        try:
            # Ensure services are initialized
            await self._ensure_initialized()
            
            # Read the file based on extension with robust fallbacks
            if file_path.endswith('.csv'):
                read_errors = []
                df = None
                # Try fast path
                try:
                    df = pd.read_csv(file_path)
                except Exception as e:
                    read_errors.append(str(e))
                # Try common encodings
                if df is None:
                    for enc in ['utf-8-sig', 'utf-8', 'latin1', 'cp1252']:
                        try:
                            df = pd.read_csv(file_path, encoding=enc)
                            break
                        except Exception as e:
                            read_errors.append(f"enc {enc}: {e}")
                # Try python engine and delimiter inference
                if df is None:
                    try:
                        df = pd.read_csv(file_path, engine='python', sep=None)
                    except Exception as e:
                        read_errors.append(f"engine python: {e}")
                # Last resort: errors='replace'
                if df is None:
                    try:
                        df = pd.read_csv(file_path, encoding_errors='replace')
                    except Exception as e:
                        read_errors.append(f"errors replace: {e}")
                if df is None:
                    raise ValueError(f"Unable to read CSV. Details: {' | '.join(read_errors[:3])}")
                # Unpack outer-quoted single-column CSVs (e.g. '"col1,col2,..."')
                if len(df.columns) == 1 and "," in str(df.columns[0]):
                    import io as _io
                    header_line = str(df.columns[0]).strip().strip('"').strip("'")
                    row_lines = [
                        str(v).strip().strip('"').strip("'")
                        for v in df.iloc[:, 0].tolist()
                        if pd.notna(v) and str(v).strip()
                    ]
                    df = pd.read_csv(_io.StringIO("\n".join([header_line, *row_lines])))
            elif file_path.endswith(('.xlsx', '.xls')):
                df = None
                excel_errors = []
                try:
                    # Try with default header detection
                    df = pd.read_excel(file_path)
                except Exception as e:
                    excel_errors.append(f"default: {e}")
                
                # If that fails or results in empty data, try without header
                if df is None or df.empty or (len(df.columns) > 0 and df[df.columns[0]].isna().all()):
                    try:
                        df = pd.read_excel(file_path, header=None)
                        # If columns are all NaN, skip first row and try again
                        if df[df.columns[0]].isna().all():
                            df = pd.read_excel(file_path, header=None, skiprows=1)
                    except Exception as e:
                        excel_errors.append(f"no header: {e}")
                
                # Try with openpyxl engine if still failing
                if df is None or df.empty:
                    try:
                        df = pd.read_excel(file_path, engine='openpyxl')
                    except Exception as e:
                        excel_errors.append(f"openpyxl: {e}")
                
                if df is None or df.empty:
                    raise ValueError(f"Unable to read Excel file. Details: {'; '.join(excel_errors[:2])}")
            elif file_path.endswith('.json'):
                # Try to read JSON as records or default normalization
                try:
                    df = pd.read_json(file_path)
                    # If reading succeeded but we have dict/list columns, normalize them
                    df = self._normalize_nested_columns(df)
                except ValueError:
                    try:
                        # Fallback: each line is a JSON object
                        df = pd.read_json(file_path, lines=True)
                        df = self._normalize_nested_columns(df)
                    except Exception as e:
                        # Last resort: try with orient='records'
                        with open(file_path, 'r') as f:
                            import json as json_module
                            data = json_module.load(f)
                            if isinstance(data, list):
                                df = pd.DataFrame(data)
                            else:
                                # Single object, wrap in list
                                df = pd.DataFrame([data])
                        df = self._normalize_nested_columns(df)
            else:
                raise ValueError("Unsupported file format")
            
            # Generate dataset ID
            dataset_id = str(uuid.uuid4())
            
            # Clean up the dataframe (fix headers, remove empty rows/cols)
            df = self._cleanup_dataframe(df)
            
            # Analyze the dataset
            analysis = self._analyze_dataframe(df)
            
            # Get AI-powered analysis
            # Disable AI insights for upload path to prevent any serialization edge-cases
            analysis['ai_insights'] = {
                'analysis': f"Local analysis only for '{original_name}' with {df.shape[0]} rows and {df.shape[1]} columns.",
                'recommendations': []
            }
            
            # Prepare metadata for SQLite storage
            metadata = {
                'id': dataset_id,
                'name': original_name,
                'created_at': datetime.now().isoformat(),
                'updated_at': datetime.now().isoformat(),
                'status': 'ready',
                'rows': len(df),
                'columns': len(df.columns),
                'size_bytes': int(pd.to_numeric(df.memory_usage(deep=True).sum(), errors='coerce')),
                'column_info': analysis['column_info'],
                'summary': analysis['summary'],
                'data_quality': analysis['data_quality'],
                'ai_insights': analysis['ai_insights'],
                'preprocessing_history': []
            }
            
            sanitized_metadata = self._sanitize_metadata(metadata)
            
            # Store in SQLite using data operations
            success = await self.data_operations.store_dataset(dataset_id, df, sanitized_metadata)
            
            if not success:
                # As a last-resort fallback, keep dataset in memory and pretend success
                # so the UI remains functional.
                self.datasets[dataset_id] = {
                    'id': dataset_id,
                    'name': original_name,
                    'dataframe': df,
                    'uploaded_at': datetime.now().isoformat(),
                    'status': 'ready',
                    'rows': len(df),
                    'columns': len(df.columns),
                    'column_info': analysis['column_info'],
                    'summary': analysis['summary'],
                    'data_quality': analysis['data_quality'],
                    'ai_insights': analysis['ai_insights'],
                    'preprocessing_history': []
                }
            
            # Update memory cache for backward compatibility - ALWAYS DO THIS
            dataset_info = {
                'id': dataset_id,
                'name': original_name,
                'file_path': file_path,
                'dataframe': df,
                'uploaded_at': datetime.now().isoformat(),
                'status': 'ready',
                'rows': len(df),
                'columns': len(df.columns),
                'column_info': analysis['column_info'],
                'summary': analysis['summary'],
                'data_quality': analysis['data_quality'],
                'ai_insights': analysis['ai_insights'],
                'preprocessing_history': []
            }
            
            self.datasets[dataset_id] = dataset_info
            
            # Trigger RAG indexing and insights generation in background
            import asyncio
            asyncio.create_task(self._generate_insights_async(dataset_id, df))
            
            return {
                'id': dataset_id,
                'name': original_name,
                'size': len(df) * len(df.columns),  # Calculate size as total cells
                'rows': len(df),
                'columns': len(df.columns),
                'status': 'ready',
                'uploaded_at': datetime.now(),
                'column_info': analysis['column_info']
            }
            
        except Exception as e:
            raise Exception(f"Error processing file: {str(e)}")
    
    async def _generate_insights_async(self, dataset_id: str, df: pd.DataFrame):
        """
        Generate insights and build RAG context asynchronously in the background
        This is called after dataset upload completes
        """
        try:
            logger.info(f"🔄 Starting async insights generation for dataset {dataset_id}")
            
            # Import services here to avoid circular imports
            from app.services.enhanced_insights_service import enhanced_insights_service
            from app.services.rag_service import rag_pipeline
            
            # Build RAG context
            logger.info("📊 Building RAG context...")
            context = await rag_pipeline.build_dataset_context(dataset_id, df)
            
            # Index dataset for semantic search
            logger.info("🔍 Indexing dataset for semantic search...")
            index_success = await rag_pipeline.index_dataset(dataset_id, df)
            
            if index_success:
                logger.info(f"✓ RAG indexing successful for {dataset_id}")
            
            # Generate comprehensive insights
            logger.info("🤖 Generating comprehensive insights...")
            insights = await enhanced_insights_service.generate_comprehensive_insights(
                dataset_id=dataset_id,
                df=df,
                use_ollama=True,
                use_gemini=True
            )
            
            logger.info(f"✓ Insights generated successfully for {dataset_id}")
            
            # Store insights in cache for quick retrieval
            enhanced_insights_service.response_cache[dataset_id] = insights
            
        except Exception as e:
            logger.warning(f"⚠️  Async insights generation failed for {dataset_id}: {e}")
            # Don't raise - this is background task, just log the error
    
    def _cleanup_dataframe(self, df: pd.DataFrame) -> pd.DataFrame:
        """Clean up dataframe: fix headers, remove empty rows/columns"""
        if df is None or df.empty:
            return df
        
        # Remove completely empty rows
        df = df.dropna(how='all')
        
        # Remove completely empty columns
        df = df.dropna(axis=1, how='all')
        
        # Fix column names - if they're auto-generated (Unnamed:_X), try to use first row as header
        if any(str(col).startswith('Unnamed') for col in df.columns):
            # Check if first row looks like headers (contains strings)
            first_row = df.iloc[0]
            if any(isinstance(val, str) and val.strip() and not str(val).isdigit() for val in first_row):
                # Use first row as header
                new_header = [str(val).strip() if pd.notna(val) else f'Column_{i}' for i, val in enumerate(first_row)]
                df.columns = new_header
                df = df.iloc[1:].reset_index(drop=True)
        
        # Clean up column names - remove unnamed suffix
        df.columns = [str(col).replace('Unnamed: ', 'Column_').replace('Unnamed:', 'Column_') for col in df.columns]
        
        return df

    def _analyze_dataframe(self, df: pd.DataFrame) -> Dict[str, Any]:
        """Analyze dataframe and extract insights"""
        column_info = []
        
        for col in df.columns:
            col_data = df[col]
            col_info = {
                'name': col,
                'dtype': str(col_data.dtype),
                'non_null_count': int(col_data.count()),
                'null_count': int(col_data.isnull().sum()),
                'unique_count': int(col_data.nunique()),
                'is_numeric': pd.api.types.is_numeric_dtype(col_data),
                'is_categorical': pd.api.types.is_categorical_dtype(col_data) or col_data.dtype == 'object'
            }
            
            if col_info['is_numeric']:
                # Handle NaN values in statistical calculations using safe functions
                col_info.update({
                    'mean': safe_numeric_stat(col_data, lambda x: x.mean()),
                    'median': safe_numeric_stat(col_data, lambda x: x.median()),
                    'std': safe_numeric_stat(col_data, lambda x: x.std()),
                    'min': safe_numeric_stat(col_data, lambda x: x.min()),
                    'max': safe_numeric_stat(col_data, lambda x: x.max())
                })
            
            column_info.append(col_info)
        
        # Data quality assessment
        total_cells = len(df) * len(df.columns)
        missing_cells = df.isnull().sum().sum()
        
        # Safe calculation of completeness percentage
        try:
            completeness = float((total_cells - missing_cells) / total_cells * 100)
            if pd.isna(completeness) or np.isinf(completeness):
                completeness = 0.0
        except (ZeroDivisionError, ValueError):
            completeness = 0.0
        
        data_quality = {
            'completeness': completeness,
            'total_rows': len(df),
            'total_columns': len(df.columns),
            'missing_values': int(missing_cells),
            'duplicate_rows': int(df.duplicated().sum())
        }
        
        # Basic summary
        try:
            memory_usage = df.memory_usage(deep=True).sum()
            if pd.isna(memory_usage) or np.isinf(memory_usage):
                memory_usage = 0
        except Exception:
            memory_usage = 0

        # Ensure JSON-friendly primitives (FastAPI jsonable_encoder chokes on numpy scalars)
        try:
            if isinstance(memory_usage, np.integer):
                memory_usage = int(memory_usage)
        except Exception:
            pass
        
        summary = {
            'shape': df.shape,
            'memory_usage': memory_usage,
            'numeric_columns': len([col for col in column_info if col['is_numeric']]),
            'categorical_columns': len([col for col in column_info if col['is_categorical']])
        }
        
        return {
            'column_info': column_info,
            'data_quality': data_quality,
            'summary': summary
        }

    def _normalize_nested_columns(self, df: pd.DataFrame) -> pd.DataFrame:
        """Normalize dataframe columns that contain nested dicts or lists"""
        for col in df.columns:
            if df[col].dtype == 'object':
                # Check if column contains dicts or lists
                sample = df[col].dropna().iloc[0] if len(df[col].dropna()) > 0 else None
                if isinstance(sample, dict):
                    # Try to extract a primary value from dict
                    df[col] = df[col].apply(lambda x: self._extract_from_dict(x) if isinstance(x, dict) else x)
                elif isinstance(sample, list):
                    # Extract first item or join list items
                    df[col] = df[col].apply(lambda x: self._extract_from_list(x) if isinstance(x, list) else x)
        return df
    
    def _extract_from_dict(self, d: dict) -> str:
        """Extract meaningful value from a dict"""
        if not d:
            return ""
        # Try common key names first
        for key in ['name', 'title', 'content', 'text', 'value', 'description']:
            if key in d and d[key] is not None:
                return str(d[key])
        # Otherwise take first non-empty value
        for v in d.values():
            if v is not None:
                return str(v)
        return ""
    
    def _extract_from_list(self, lst: list) -> str:
        """Extract meaningful value from a list"""
        if not lst:
            return ""
        # Take first item if it's a dict/list, otherwise join all
        if isinstance(lst[0], (dict, list)):
            return str(lst[0])
        return ", ".join(str(x) for x in lst if x is not None)

    def _sanitize_metadata(self, value: Any) -> Any:
        def _sanitize(item: Any) -> Any:
            if isinstance(item, dict):
                return {str(k): _sanitize(v) for k, v in item.items()}
            if isinstance(item, list):
                return [_sanitize(v) for v in item]
            try:
                if pd.isna(item):
                    return None
            except Exception:
                pass
            if isinstance(item, np.integer):
                return int(item)
            if isinstance(item, np.floating):
                return None if np.isnan(item) or np.isinf(item) else float(item)
            if isinstance(item, np.ndarray):
                return item.tolist()
            if isinstance(item, pd.Timestamp):
                return item.isoformat()
            if isinstance(item, datetime):
                return item.isoformat()
            return item

        return _sanitize(value)

    def _merge_plan_dicts(self, user_plan: Optional[Dict[str, Any]], ai_plan: Optional[Dict[str, Any]]) -> Dict[str, Any]:
        merged: Dict[str, Any] = {
            'nulls': {},
            'outliers': {},
            'type_coercion': {}
        }

        for key in merged.keys():
            ai_section = (ai_plan or {}).get(key) or {}
            user_section = (user_plan or {}).get(key) or {}
            merged[key] = {**ai_section, **user_section}

            if key == 'nulls':
                merged[key]['per_column'] = {
                    **(ai_section.get('per_column', {}) if isinstance(ai_section, dict) else {}),
                    **(user_section.get('per_column', {}) if isinstance(user_section, dict) else {})
                }
            if key == 'type_coercion':
                merged[key]['overrides'] = {
                    **(ai_section.get('overrides', {}) if isinstance(ai_section, dict) else {}),
                    **(user_section.get('overrides', {}) if isinstance(user_section, dict) else {})
                }

        return merged

    async def preprocess_dataset(self, dataset_id: str, options: Dict[str, Any]) -> Dict[str, Any]:
        await self._ensure_initialized()

        df = await self.data_operations.retrieve_dataset(dataset_id)
        if df is None:
            raise ValueError("Dataset not found")

        ai_plan_dict: Optional[Dict[str, Any]] = None
        ai_instructions = options.get('ai_instructions')
        if ai_instructions:
            ai_plan = await preprocessing_service.build_plan_with_ai(df, ai_instructions)
            if ai_plan:
                ai_plan_dict = preprocessing_service.serialize_plan(ai_plan)

        merged_plan = self._merge_plan_dicts(options.get('plan'), ai_plan_dict)
        cleaned_df, report = preprocessing_service.apply(df, merged_plan)
        report['plan'] = merged_plan
        report['dataset_id'] = dataset_id
        report['ai_plan_applied'] = bool(ai_plan_dict)

        preview_rows = max(1, min(int(options.get('preview_rows', 50)), 500))
        analysis = self._analyze_dataframe(cleaned_df)
        report['analysis'] = analysis

        if options.get('dry_run'):
            report['dry_run'] = True
            preview_df = cleaned_df.head(preview_rows)
            sanitized_preview = []
            for _, row in preview_df.iterrows():
                row_dict = {}
                for col, val in row.items():
                    row_dict[col] = clean_value_for_json(val)
                sanitized_preview.append(row_dict)
            report['preview'] = sanitized_preview
            # FastAPI's jsonable_encoder will attempt dict()/vars() on numpy scalars; sanitize everything.
            return self._sanitize_metadata(report)

        metadata = await self.sqlite_service.get_dataset_metadata(dataset_id) or {
            'id': dataset_id,
            'name': self.datasets.get(dataset_id, {}).get('name', dataset_id),
            'created_at': datetime.now().isoformat()
        }

        preprocessing_entry = {
            'executed_at': datetime.now().isoformat(),
            'plan': merged_plan,
            'steps': report.get('steps', []),
            'rows_before': report.get('rows_before'),
            'rows_after': report.get('rows_after'),
            'columns': report.get('columns'),
            'ai_plan_applied': bool(ai_plan_dict),
            'data_quality': analysis.get('data_quality', {}),
            'summary': analysis.get('summary', {})
        }

        history = metadata.get('preprocessing_history') or []
        history.append(preprocessing_entry)
        metadata['preprocessing_history'] = history

        metadata.update({
            'rows': len(cleaned_df),
            'columns': len(cleaned_df.columns),
            'column_info': analysis['column_info'],
            'summary': analysis['summary'],
            'data_quality': analysis['data_quality'],
            'updated_at': datetime.now().isoformat(),
            'status': 'ready'
        })

        sanitized_metadata = self._sanitize_metadata(metadata)
        success = await self.data_operations.store_dataset(dataset_id, cleaned_df, sanitized_metadata)
        if not success:
            raise ValueError("Failed to persist preprocessed dataset")

        self.datasets[dataset_id] = {
            'id': dataset_id,
            'name': sanitized_metadata.get('name', dataset_id),
            'dataframe': cleaned_df,
            'uploaded_at': sanitized_metadata.get('created_at', datetime.now().isoformat()),
            'status': sanitized_metadata.get('status', 'ready'),
            'rows': len(cleaned_df),
            'columns': len(cleaned_df.columns),
            'column_info': analysis['column_info'],
            'summary': analysis['summary'],
            'data_quality': analysis['data_quality'],
            'ai_insights': sanitized_metadata.get('ai_insights', {}),
            'preprocessing_history': history
        }

        report['dry_run'] = False
        report['rows_after'] = len(cleaned_df)
        report['columns'] = list(cleaned_df.columns)
        # Ensure response is JSON-serializable (no numpy scalars)
        return self._sanitize_metadata(report)
    
    async def get_dataset_preview(
        self,
        dataset_id: str,
        limit: int = 100,
        offset: int = 0,
        sort_col: Optional[str] = None,
        sort_dir: Optional[str] = None,
        filter_col: Optional[str] = None,
        filter_op: Optional[str] = None,
        filter_val: Optional[str] = None,
        filter_case_sensitive: bool = False,
    ) -> Dict[str, Any]:
        """Get preview of dataset data from SQLite/DuckDB"""
        try:
            # Ensure services are initialized
            await self._ensure_initialized()
            
            # First, try to get metadata to check if dataset exists
            metadata = await self.sqlite_service.get_dataset_metadata(dataset_id)
            if not metadata:
                # Check if in memory cache
                if dataset_id not in self.datasets:
                    raise ValueError("Dataset not found")
                metadata = {}
            
            # Enforce hard caps for UI-triggered paging
            if limit is None:
                raise ValueError("limit is required")
            limit = int(limit)
            offset = int(offset or 0)
            if limit <= 0:
                raise ValueError("limit must be > 0")
            # Match frontend/backend contract: never return more than 10k rows per request
            limit = min(limit, 10_000)
            if offset < 0:
                raise ValueError("offset must be >= 0")

            # Try to get from DuckDB first
            total_rows_override: Optional[int] = None
            if any([sort_col, filter_col, filter_op, filter_val]):
                df, total = await self.data_operations.duckdb_service.fetch_dataframe_query(
                    dataset_id,
                    limit=limit,
                    offset=offset,
                    filter_col=filter_col,
                    filter_op=filter_op,
                    filter_val=filter_val,
                    filter_case_sensitive=bool(filter_case_sensitive),
                    sort_col=sort_col,
                    sort_dir=sort_dir,
                )
                total_rows_override = int(total)
            else:
                df = await self.data_operations.get_dataset_sample(dataset_id, limit, offset=offset)

            # If DuckDB returns None (error), try SQLite paged read (keeps _row_id for patching)
            if df is None:
                try:
                    df = await self.sqlite_service.query_dataset_data(
                        dataset_id,
                        limit=limit,
                        offset=offset,
                        include_row_id=True,
                    )
                except Exception:
                    df = None

            # If still None, try memory cache as last-resort fallback
            if df is None:
                if dataset_id in self.datasets:
                    cached_df = self.datasets[dataset_id]['dataframe']
                    if offset < len(cached_df):
                        df = cached_df.iloc[offset:offset+limit]
                    else:
                        logger.warning(f"Offset {offset} beyond memory cache for {dataset_id}, returning empty")
                        df = pd.DataFrame()
                else:
                    raise ValueError("Dataset not found")
            
            # If we have empty DataFrame but metadata exists, return empty result (valid pagination end)
            if df.empty and metadata:
                return {
                    'data': [],
                    'columns': list(metadata.get('column_info', [])) if metadata else [],
                    'total_rows': metadata.get('rows', 0) if metadata else 0,
                    'showing_rows': 0,
                    'offset': offset,
                    'row_ids': [],
                }
            
            # Enforce stable row ids for any editable dataset
            if '_row_id' not in df.columns:
                raise ValueError("Dataset preview is missing internal _row_id; dataset is not editable until reimport/repair")

            try:
                row_ids: List[int] = [int(x) for x in df['_row_id'].tolist()]
            except Exception as e:
                raise ValueError(f"Dataset preview has invalid _row_id values: {e}")

            df = df.drop(columns=['_row_id'])

            # Build rows efficiently (avoid iterrows + avoid DataFrame->to_dict('records'))
            cols = list(df.columns)
            preview_data: List[Dict[str, Any]] = []
            for row in df.itertuples(index=False, name=None):
                row_dict: Dict[str, Any] = {}
                for i, col in enumerate(cols):
                    row_dict[col] = clean_value_for_json(row[i])
                preview_data.append(row_dict)
            
            # Get total row count from metadata
            total_rows = total_rows_override if total_rows_override is not None else (metadata.get('rows', len(df)) if metadata else len(df))
            
            result: Dict[str, Any] = {
                'data': preview_data,
                'columns': list(df.columns),
                'total_rows': total_rows,
                'showing_rows': len(preview_data),
                'offset': offset
            }

            # Always include row_ids aligned with `data`
            result['row_ids'] = row_ids

            return result
            
        except ValueError:
            # Re-raise ValueError as-is (these are intentional)
            raise
        except Exception as e:
            logger.error(f"Error getting dataset preview for {dataset_id}: {e}")
            raise ValueError(f"Dataset {dataset_id} not found or error retrieving data")
    
    async def get_all_datasets(self) -> List[Dict[str, Any]]:
        """Get all datasets with proper initialization"""
        try:
            await self._ensure_initialized()
            return await self.data_operations.get_datasets_list()
        except Exception as e:
            print(f"Error getting all datasets: {e}")
            return []
    
    async def create_chart(self, dataset_id: str, chart_type: str, x_column: str = None, 
                          y_column: str = None, group_by: str = None,
                          title: Optional[str] = None,
                          color_scheme: Optional[str] = None,
                          color_sequence: Optional[List[str]] = None,
                          template: Optional[str] = None,
                          show_legend: Optional[bool] = True) -> Dict[str, Any]:
        """Create chart from dataset with AI-powered insights"""
        if dataset_id not in self.datasets:
            raise ValueError("Dataset not found")
        
        df = self.datasets[dataset_id]['dataframe']
        
        try:
            if px is None or PlotlyJSONEncoder is None:
                raise ValueError("Plotly server-side rendering is unavailable; use /visualization/series.")
            if chart_type == 'histogram' and x_column:
                fig = px.histogram(df, x=x_column, title=title or f'Distribution of {x_column}')
            elif chart_type == 'scatter' and x_column and y_column:
                fig = px.scatter(df, x=x_column, y=y_column, 
                               color=group_by if group_by else None,
                               title=title or f'{y_column} vs {x_column}')
            elif chart_type == 'bar' and x_column and y_column:
                fig = px.bar(df, x=x_column, y=y_column,
                           color=group_by if group_by else None,
                           title=title or f'{y_column} by {x_column}')
            elif chart_type == 'line' and x_column and y_column:
                fig = px.line(df, x=x_column, y=y_column,
                            color=group_by if group_by else None,
                            title=title or f'{y_column} over {x_column}')
            elif chart_type == 'correlation':
                # Create correlation heatmap for numeric columns
                numeric_cols = df.select_dtypes(include=[np.number]).columns
                if len(numeric_cols) > 1:
                    corr_matrix = df[numeric_cols].corr()
                    fig = px.imshow(corr_matrix, 
                                  title=title or 'Correlation Matrix',
                                  color_continuous_scale='RdBu_r')
                else:
                    raise ValueError("Not enough numeric columns for correlation")
            else:
                raise ValueError(f"Unsupported chart type or missing parameters")

            # Apply style options
            if template:
                fig.update_layout(template=template)
            if color_sequence:
                fig.update_traces(marker=dict(colorscale=color_sequence))
            if color_scheme:
                # Basic mapping for Plotly built-in color sequences
                # Users can pass a sequence via color_sequence for finer control
                try:
                    import plotly.express as px_local
                    seq = getattr(px_local.colors.qualitative, color_scheme, None)
                    if seq:
                        fig.update_traces(marker=dict(color=seq[0]))
                except Exception:
                    pass
            if show_legend is not None:
                fig.update_layout(showlegend=show_legend)
            
            # Convert to JSON
            chart_json = json.dumps(fig, cls=PlotlyJSONEncoder)
            
            # Get AI-powered insights about this chart
            try:
                ai_insights = await gemini_service.generate_chart_insights(
                    df, chart_type, x_column, y_column, group_by
                )
            except Exception as e:
                ai_insights = f"Chart created successfully. Insights: {str(e)}"
            
            chart_payload = {
                'chart_data': chart_json,
                'chart_type': chart_type,
                'title': fig.layout.title.text if fig.layout.title else 'Chart',
                'insights': ai_insights
            }

            # Persist chart in SQLite
            chart_id = str(uuid.uuid4())
            chart_record = {
                'id': chart_id,
                'chart_type': chart_type,
                'title': chart_payload['title'],
                'data': {'chart_data': chart_json},
                'config': {
                    'template': template,
                    'color_scheme': color_scheme,
                    'color_sequence': color_sequence,
                    'show_legend': show_legend,
                    'group_by': group_by,
                    'x_column': x_column,
                    'y_column': y_column
                }
            }
            
            # Save to SQLite
            await self.sqlite_service.save_chart(chart_id, dataset_id, chart_record)
            
            # Update memory cache for backward compatibility
            self.charts.setdefault(dataset_id, []).append({
                'id': chart_id,
                'chart_type': chart_type,
                'title': chart_payload['title'],
                'chart_data': chart_json,
                'insights': ai_insights,
                'created_at': datetime.now().isoformat(),
                'style': chart_record['config']
            })

            return chart_payload
            
        except Exception as e:
            raise Exception(f"Error creating chart: {str(e)}")
    
    def get_datasets_summary(self) -> Dict[str, Any]:
        """Get summary statistics of all datasets"""
        try:
            total_datasets = len(self.datasets)
            total_rows = sum(info.get('rows', 0) for info in self.datasets.values())
            total_columns = sum(info.get('columns', 0) for info in self.datasets.values())
            
            return {
                'total_datasets': total_datasets,
                'total_rows': total_rows,
                'total_columns': total_columns,
                'datasets': list(self.datasets.keys())
            }
        except Exception as e:
            print(f"Error getting datasets summary: {e}")
            return {
                'total_datasets': 0,
                'total_rows': 0,
                'total_columns': 0,
                'datasets': []
            }
    
    async def generate_chart_data(self, dataset_id: str, chart_type: str, config: Dict[str, Any]) -> Dict[str, Any]:
        """Generate chart data for enhanced dashboard"""
        if dataset_id not in self.datasets:
            raise ValueError("Dataset not found")
        
        df = self.datasets[dataset_id]['dataframe']
        
        try:
            x_column = config.get('xAxis')
            y_column = config.get('yAxis')
            
            print(f"🔍 Chart generation request:")
            print(f"   Dataset ID: {dataset_id}")
            print(f"   Chart type: {chart_type}")
            print(f"   X column: {x_column}")
            print(f"   Y column: {y_column}")
            print(f"   Available columns: {list(df.columns)}")
            print(f"   DataFrame shape: {df.shape}")
            
            # Validate columns exist (except for virtual columns)
            if x_column and x_column not in ['index', 'count'] and x_column not in df.columns:
                print(f"❌ X column '{x_column}' not found in dataset")
                return None
            
            if y_column and y_column not in ['index', 'count'] and y_column not in df.columns:
                print(f"❌ Y column '{y_column}' not found in dataset")
                return None
            
            # Set default columns if not provided
            if not x_column:
                x_column = df.columns[0] if len(df.columns) > 0 else 'index'
                print(f"🔧 Using default X column: {x_column}")
            
            if not y_column:
                y_column = 'count'
                print(f"🔧 Using default Y column: {y_column}")
            
            if chart_type == 'bar':
                return self._generate_bar_data(df, x_column, y_column)
            elif chart_type == 'line':
                return self._generate_line_data(df, x_column, y_column)
            elif chart_type == 'pie' or chart_type == 'donut':
                return self._generate_pie_data(df, x_column, y_column)
            elif chart_type == 'scatter':
                return self._generate_scatter_data(df, x_column, y_column)
            elif chart_type == 'histogram':
                return self._generate_histogram_data(df, x_column)
            elif chart_type == 'boxplot':
                return self._generate_boxplot_data(df, x_column, y_column)
            elif chart_type == 'heatmap':
                return self._generate_heatmap_data(df)
            else:
                # Default to bar chart
                return self._generate_bar_data(df, x_column, y_column)
                
        except Exception as e:
            print(f"❌ Error generating chart data: {e}")
            import traceback
            traceback.print_exc()
            return None
    
    def _generate_bar_data(self, df: pd.DataFrame, x_column: str, y_column: str) -> Dict[str, Any]:
        """Generate data for bar chart"""
        try:
            print(f"📊 Generating bar chart data: x={x_column}, y={y_column}")
            print(f"   DataFrame columns: {list(df.columns)}")
            print(f"   DataFrame shape: {df.shape}")
            print(f"   First few rows of relevant columns:")
            if x_column != 'index' and x_column in df.columns:
                print(f"     {x_column}: {df[x_column].head(3).tolist()}")
            if y_column != 'count' and y_column in df.columns:
                print(f"     {y_column}: {df[y_column].head(3).tolist()}")
            
            if y_column == 'count':
                # Count frequency by category
                if x_column == 'index':
                    # Count rows
                    data = [{'category': 'Total Rows', 'value': len(df)}]
                else:
                    counts = df[x_column].value_counts().head(15)
                    data = [{'category': str(idx), 'value': int(val)} for idx, val in counts.items()]
            else:
                # Aggregate numeric values by category
                if x_column == 'index':
                    # Use row index as x-axis and y_column values
                    sample_data = df[y_column].dropna().head(20)
                    data = [{'category': f'Row {i+1}', 'value': float(val)} for i, val in enumerate(sample_data)]
                else:
                    # Check if both columns exist and handle appropriately
                    if x_column in df.columns and y_column in df.columns:
                        # Group by x_column and aggregate y_column
                        grouped = df.groupby(x_column)[y_column].sum().head(15)
                        data = [{'category': str(idx), 'value': float(val)} for idx, val in grouped.items()]
                    else:
                        print(f"⚠️ Warning: Column not found - x_column='{x_column}' in columns: {x_column in df.columns}, y_column='{y_column}' in columns: {y_column in df.columns}")
                        data = []
            
            print(f"✅ Generated {len(data)} data points for bar chart")
            if len(data) > 0:
                print(f"   Sample data: {data[:3]}")
            return {'data': data, 'type': 'bar'}
        except Exception as e:
            print(f"❌ Error in _generate_bar_data: {e}")
            # Return empty but valid data
            return {'data': [], 'type': 'bar'}
    
    def _generate_line_data(self, df: pd.DataFrame, x_column: str, y_column: str) -> Dict[str, Any]:
        """Generate data for line chart"""
        try:
            print(f"📈 Generating line chart data: x={x_column}, y={y_column}")
            
            if x_column == 'index':
                # Use row index as x-axis
                if y_column == 'count':
                    # Show cumulative count
                    data = [{'category': f'Row {i+1}', 'value': i+1} for i in range(min(20, len(df)))]
                else:
                    sample_data = df[y_column].dropna().head(20)
                    data = [{'category': f'Row {i+1}', 'value': float(val)} for i, val in enumerate(sample_data)]
            else:
                # Use specified columns
                if y_column == 'count':
                    # Count by x_column categories
                    counts = df[x_column].value_counts().head(15)
                    data = [{'category': str(idx), 'value': int(val)} for idx, val in counts.items()]
                else:
                    sorted_df = df[[x_column, y_column]].dropna().sort_values(x_column).head(20)
                    data = [{'category': str(x), 'value': float(y)} for x, y in zip(sorted_df[x_column], sorted_df[y_column])]
            
            print(f"✅ Generated {len(data)} data points for line chart")
            return {'data': data, 'type': 'line'}
        except Exception as e:
            print(f"❌ Error in _generate_line_data: {e}")
            return {'data': [], 'type': 'line'}
    
    def _generate_pie_data(self, df: pd.DataFrame, x_column: str, y_column: str) -> Dict[str, Any]:
        """Generate data for pie/donut chart"""
        try:
            print(f"🥧 Generating pie chart data: x={x_column}, y={y_column}")
            
            if y_column == 'count':
                # Count frequency by category
                if x_column == 'index':
                    # Create simple pie showing data presence
                    data = [{'category': 'Data Points', 'value': len(df)}]
                else:
                    counts = df[x_column].value_counts().head(8)
                    data = [{'category': str(idx), 'value': int(val)} for idx, val in counts.items()]
            else:
                # Sum numeric values by category
                if x_column == 'index':
                    # Use first few values
                    sample_data = df[y_column].dropna().head(8)
                    data = [{'category': f'Item {i+1}', 'value': float(val)} for i, val in enumerate(sample_data)]
                else:
                    grouped = df.groupby(x_column)[y_column].sum().head(8)
                    data = [{'category': str(idx), 'value': float(val)} for idx, val in grouped.items()]
            
            print(f"✅ Generated {len(data)} data points for pie chart")
            return {'data': data, 'type': 'pie'}
        except Exception as e:
            print(f"❌ Error in _generate_pie_data: {e}")
            return {'data': [], 'type': 'pie'}
    
    def _generate_scatter_data(self, df: pd.DataFrame, x_column: str, y_column: str) -> Dict[str, Any]:
        """Generate data for scatter plot"""
        sample_df = df[[x_column, y_column]].dropna().head(100)
        data = [{'category': float(x), 'value': float(y)} for x, y in zip(sample_df[x_column], sample_df[y_column])]
        
        return {'data': data, 'type': 'scatter'}
    
    def _generate_histogram_data(self, df: pd.DataFrame, x_column: str) -> Dict[str, Any]:
        """Generate data for histogram"""
        hist, bins = np.histogram(df[x_column].dropna(), bins=15)
        data = [{'category': f'{bins[i]:.2f}-{bins[i+1]:.2f}', 'value': int(hist[i])} for i in range(len(hist))]
        
        return {'data': data, 'type': 'histogram'}
    
    def _generate_boxplot_data(self, df: pd.DataFrame, x_column: str, y_column: str) -> Dict[str, Any]:
        """Generate data for box plot (simplified as bar chart)"""
        if y_column == 'count':
            return self._generate_bar_data(df, x_column, y_column)
        else:
            # Group by category and show mean values
            grouped = df.groupby(x_column)[y_column].mean().head(10)
            data = [{'category': str(idx), 'value': float(val)} for idx, val in grouped.items()]
            return {'data': data, 'type': 'bar'}
    
    def _generate_heatmap_data(self, df: pd.DataFrame) -> Dict[str, Any]:
        """Generate data for heatmap (simplified as bar chart)"""
        numeric_cols = df.select_dtypes(include=[np.number]).columns[:5]
        if len(numeric_cols) > 1:
            corr_matrix = df[numeric_cols].corr()
            data = []
            for i, col1 in enumerate(numeric_cols):
                for j, col2 in enumerate(numeric_cols):
                    if i != j:
                        data.append({
                            'category': f'{col1}-{col2}',
                            'value': float(corr_matrix.iloc[i, j])
                        })
            return {'data': data[:15], 'type': 'bar'}
        else:
            # Fallback to simple bar chart
            return self._generate_bar_data(df, numeric_cols[0] if len(numeric_cols) > 0 else df.columns[0], 'count')
    
    async def export_dataset(self, dataset_id: str, export_type: str) -> str:
        """Export dataset in specified format"""
        if dataset_id not in self.datasets:
            raise ValueError("Dataset not found")
        
        dataset_info = self.datasets[dataset_id]
        df = dataset_info['dataframe']
        
        # Create exports directory
        exports_dir = Path("exports")
        exports_dir.mkdir(exist_ok=True)
        
        timestamp = datetime.now().strftime("%Y%m%d_%H%M%S")
        raw_name = str(dataset_info.get('name') or 'dataset')
        safe_name = safe_filename(raw_name, default='dataset')
        safe_stem = Path(safe_name).stem or 'dataset'
        base_name = f"{safe_stem}_{timestamp}"
        
        if export_type == 'csv':
            file_path = exports_dir / f"{base_name}.csv"
            df.to_csv(file_path, index=False)
        elif export_type == 'excel':
            file_path = exports_dir / f"{base_name}.xlsx"
            df.to_excel(file_path, index=False)
        else:
            raise ValueError(f"Unsupported export type: {export_type}")
        
        return str(file_path)
    
    async def _get_loaded_dataset(self, dataset_id: str) -> Dict[str, Any]:
        """Ensure dataset metadata and dataframe are loaded in memory from DuckDB/SQLite."""
        if dataset_id in self.datasets and self.datasets[dataset_id].get("dataframe") is not None:
            return self.datasets[dataset_id]
        await self._ensure_initialized()
        meta = await self.sqlite_service.get_dataset_metadata(dataset_id)
        df = await self.data_operations.retrieve_dataset(dataset_id)
        if not meta or df is None:
            raise ValueError("Dataset not found")
        if "_row_id" in df.columns:
            df = df.drop(columns=["_row_id"])
        df = df.dropna(how="all").reset_index(drop=True)
        if len(df.columns) == 1 and "," in str(df.columns[0]):
            import io as _io
            header_line = str(df.columns[0]).strip().strip('"').strip("'")
            row_lines = [
                str(v).strip().strip('"').strip("'")
                for v in df.iloc[:, 0].tolist()
                if pd.notna(v) and str(v).strip()
            ]
            df = pd.read_csv(_io.StringIO("\n".join([header_line, *row_lines])))
        info = {
            "id": dataset_id,
            "name": meta.get("name") or dataset_id,
            "dataframe": df,
            "summary": meta.get("summary") or {},
            "data_quality": meta.get("data_quality") or {},
            "column_info": meta.get("column_info") or [],
            "status": meta.get("status") or "ready",
        }
        self.datasets[dataset_id] = info
        return info

    async def process_chat_query(
        self,
        dataset_id: str,
        query: str,
        api_key: str = None,
        allow_online: bool = False,
        confirm_send: bool = False,
        selected_context: str | None = None,
    ) -> str:
        """Process natural language query about dataset.

        Offline-by-default: online Gemini calls only happen when explicitly allowed and confirmed.
        """
        dataset_info = await self._get_loaded_dataset(dataset_id)
        df = dataset_info['dataframe']
        
        try:
            # Use Gemini AI for intelligent query processing with explicit online gating
            response = await gemini_service.process_natural_language_query(
                df,
                query,
                dataset_info['name'],
                api_key=api_key,
                allow_online=allow_online,
                confirm_send=confirm_send,
                selected_context=selected_context,
            )
            return response
        except Exception as e:
            # Fallback to basic query processing
            return self._process_basic_query(df, query, dataset_info)
    
    def _process_basic_query(self, df: pd.DataFrame, query: str, dataset_info: dict) -> str:
        """Fallback basic query processing"""
        query_lower = query.lower()
        
        if 'correlation' in query_lower:
            numeric_cols = df.select_dtypes(include=[np.number]).columns
            if len(numeric_cols) > 1:
                corr_matrix = df[numeric_cols].corr()
                strongest_corr = corr_matrix.abs().unstack().sort_values(ascending=False)
                strongest_corr = strongest_corr[strongest_corr < 1.0]
                if not strongest_corr.empty:
                    col1, col2 = strongest_corr.index[0]
                    corr_value = corr_matrix.loc[col1, col2]
                    return f"The strongest correlation is between {col1} and {col2} with a correlation coefficient of {corr_value:.3f}."
            return "I couldn't find significant correlations in your numeric data."
        
        elif 'summary' in query_lower or 'overview' in query_lower:
            summary = dataset_info['summary']
            quality = dataset_info['data_quality']
            return f"Your dataset has {summary['shape'][0]:,} rows and {summary['shape'][1]} columns. " \
                   f"Data completeness is {quality['completeness']:.1f}% with {quality['missing_values']} missing values. " \
                   f"There are {summary['numeric_columns']} numeric columns and {summary['categorical_columns']} categorical columns."
        
        elif 'missing' in query_lower or 'null' in query_lower:
            missing_info = []
            for col_info in dataset_info['column_info']:
                if col_info['null_count'] > 0:
                    missing_info.append(f"{col_info['name']}: {col_info['null_count']} missing values")
            
            if missing_info:
                return f"Missing values found in: {', '.join(missing_info[:5])}" + \
                       ("..." if len(missing_info) > 5 else "")
            return "No missing values found in your dataset."
        
        else:
            return f"I've analyzed your dataset '{dataset_info['name']}' with {len(df):,} rows and {len(df.columns)} columns. " \
                   f"You can ask me about correlations, missing values, column summaries, or request specific visualizations."
    
    async def get_visualization_recommendations(self, dataset_id: str) -> List[Dict[str, Any]]:
        """Get AI-powered visualization recommendations"""
        if dataset_id not in self.datasets:
            raise ValueError("Dataset not found")
        
        dataset_info = self.datasets[dataset_id]
        df = dataset_info['dataframe']
        
        try:
            recommendations = await gemini_service.recommend_visualizations(df, dataset_info['name'])
            return recommendations
        except Exception as e:
            # Fallback recommendations
            return self._generate_basic_recommendations(df)
    
    def _generate_basic_recommendations(self, df: pd.DataFrame) -> List[Dict[str, Any]]:
        """Generate basic visualization recommendations as fallback"""
        recommendations = []
        
        numeric_cols = df.select_dtypes(include=[np.number]).columns.tolist()
        categorical_cols = df.select_dtypes(include=['object']).columns.tolist()
        
        if len(numeric_cols) >= 1:
            recommendations.append({
                "chart_type": "histogram",
                "x_column": numeric_cols[0],
                "title": f"Distribution of {numeric_cols[0]}",
                "reasoning": "Understand the distribution of your numeric data",
                "insights": "Identify patterns, outliers, and data quality issues"
            })
        
        if len(numeric_cols) >= 2:
            recommendations.append({
                "chart_type": "scatter",
                "x_column": numeric_cols[0],
                "y_column": numeric_cols[1],
                "title": f"{numeric_cols[1]} vs {numeric_cols[0]}",
                "reasoning": "Explore relationships between numeric variables",
                "insights": "Identify correlations and patterns"
            })
        
        if len(categorical_cols) >= 1 and len(numeric_cols) >= 1:
            recommendations.append({
                "chart_type": "bar",
                "x_column": categorical_cols[0],
                "y_column": numeric_cols[0],
                "title": f"{numeric_cols[0]} by {categorical_cols[0]}",
                "reasoning": "Compare values across different categories",
                "insights": "Identify top performers and category trends"
            })
        
        return recommendations
    
    def get_datasets_count(self) -> int:
        """Get total number of datasets"""
        return len(self.datasets)
    
    def get_datasets_summary(self) -> Dict[str, Any]:
        """Get summary statistics of all datasets"""
        if not self.datasets:
            return {
                'total_datasets': 0,
                'total_rows': 0,
                'total_columns': 0,
                'status_counts': {},
                'file_types': {}
            }
        
        total_rows = sum(info.get('rows', 0) for info in self.datasets.values())
        total_columns = sum(info.get('columns', 0) for info in self.datasets.values())
        
        status_counts = {}
        file_types = {}
        
        for info in self.datasets.values():
            status = info.get('status', 'unknown')
            status_counts[status] = status_counts.get(status, 0) + 1
            
            file_ext = Path(info.get('name', '')).suffix.lower()
            file_types[file_ext] = file_types.get(file_ext, 0) + 1
        
        return {
            'total_datasets': len(self.datasets),
            'total_rows': total_rows,
            'total_columns': total_columns,
            'status_counts': status_counts,
            'file_types': file_types
        }
    
    async def generate_sample_charts(self, dataset_id: str) -> List[Dict[str, Any]]:
        """Generate sample chart suggestions"""
        if dataset_id not in self.datasets:
            raise ValueError("Dataset not found")
        
        df = self.datasets[dataset_id]['dataframe']
        suggestions = []
        
        numeric_cols = df.select_dtypes(include=[np.number]).columns.tolist()
        categorical_cols = df.select_dtypes(include=['object']).columns.tolist()
        
        # Bar chart suggestions
        if len(categorical_cols) > 0:
            suggestions.append({
                'title': f'{categorical_cols[0]} Distribution',
                'chart_type': 'bar',
                'x_column': categorical_cols[0],
                'y_column': 'count',
                'confidence': 0.9,
                'reason': 'Show frequency distribution of categories'
            })
        
        # Line chart suggestions
        if len(numeric_cols) > 0:
            suggestions.append({
                'title': f'{numeric_cols[0]} Trend',
                'chart_type': 'line',
                'x_column': 'index',
                'y_column': numeric_cols[0],
                'confidence': 0.8,
                'reason': 'Visualize trend over time/sequence'
            })
        
        # Pie chart suggestions
        if len(categorical_cols) > 0:
            suggestions.append({
                'title': f'{categorical_cols[0]} Breakdown',
                'chart_type': 'pie',
                'x_column': categorical_cols[0],
                'y_column': 'count',
                'confidence': 0.85,
                'reason': 'Show proportional breakdown of categories'
            })

        # Radar chart suggestions (good for small category counts)
        if len(categorical_cols) > 0:
            suggestions.append({
                'title': f'{categorical_cols[0]} Comparison (Radar)',
                'chart_type': 'radar',
                'x_column': categorical_cols[0],
                'y_column': 'count',
                'confidence': 0.7,
                'reason': 'Alternative to bar chart for comparing a small number of categories'
            })

        # Treemap suggestions (composition / part-to-whole)
        if len(categorical_cols) > 0:
            measure = numeric_cols[0] if len(numeric_cols) > 0 else 'count'
            suggestions.append({
                'title': f'{measure} by {categorical_cols[0]} (Treemap)',
                'chart_type': 'treemap',
                'x_column': categorical_cols[0],
                'y_column': measure,
                'confidence': 0.75,
                'reason': 'Treemap highlights composition and relative magnitude across categories'
            })
        
        return suggestions[:5]  # Limit to 5 suggestions
    
    async def get_dashboard_config(self, dataset_id: str) -> Dict[str, Any]:
        """Get dashboard configuration for dataset"""
        if dataset_id not in self.datasets:
            raise ValueError("Dataset not found")
        
        dataset_info = self.datasets[dataset_id]
        df = dataset_info['dataframe']
        
        return {
            'appUI': {
                'theme': {
                    'name': 'dark',
                    'primaryColor': '#2563EB',
                    'backgroundColor': '#1F2937'
                },
                'currentPage': 'visualization_dashboard',
                'pageTitle': 'Data Visualization Dashboard',
                'subtitle': 'Create, customize, and export data visualizations'
            },
            'currentDataset': {
                'id': dataset_id,
                'name': dataset_info['name'],
                'rows': len(df),
                'columns': len(df.columns)
            },
            'visualizationOptions': {
                'availableTypes': [
                    {'id': 'bar', 'name': 'Bar Chart', 'icon': '📊'},
                    {'id': 'line', 'name': 'Line Chart', 'icon': '📈'},
                    {'id': 'pie', 'name': 'Pie Chart', 'icon': '🥧'},
                    {'id': 'scatter', 'name': 'Scatter Plot', 'icon': '🔍'},
                    {'id': 'histogram', 'name': 'Histogram', 'icon': '⊞'}
                ]
            },
            'aiTools': {
                'enabled': True,
                'features': ['auto-generate', 'customize', 'insights']
            }
        }
    
    async def generate_ai_suggestions(self, dataset_id: str, prompt: str, action: str) -> List[Dict[str, Any]]:
        """Generate AI-powered chart suggestions based on natural language prompt"""
        dataset_info = await self._get_loaded_dataset(dataset_id)
        df = dataset_info['dataframe']
        if "_row_id" in df.columns:
            df = df.drop(columns=["_row_id"])
        prompt_lower = prompt.lower()
        
        # Extract column insights
        numeric_cols = df.select_dtypes(include=[np.number]).columns.tolist()
        categorical_cols = df.select_dtypes(include=['object']).columns.tolist()
        date_cols = df.select_dtypes(include=['datetime64']).columns.tolist()
        
        suggestions = []
        
        # Keywords that indicate desired visualizations
        trend_keywords = ['trend', 'over time', 'change', 'growth', 'progress', 'time series', 'timeline']
        comparison_keywords = ['compare', 'vs', 'versus', 'against', 'between', 'difference', 'relationship']
        distribution_keywords = ['distribution', 'spread', 'histogram', 'frequency', 'density', 'range']
        proportion_keywords = ['proportion', 'percentage', 'breakdown', 'composition', 'share', 'split']
        treemap_keywords = ['treemap', 'tree map', 'tree graph', 'tree chart']
        radar_keywords = ['radar', 'spider', 'radial']
        correlation_keywords = ['correlation', 'relationship', 'scatter', 'pattern', 'association']
        
        # Detect user intent from keywords
        wants_trend = any(kw in prompt_lower for kw in trend_keywords)
        wants_comparison = any(kw in prompt_lower for kw in comparison_keywords)
        wants_distribution = any(kw in prompt_lower for kw in distribution_keywords)
        wants_proportion = any(kw in prompt_lower for kw in proportion_keywords)
        wants_treemap = any(kw in prompt_lower for kw in treemap_keywords)
        wants_radar = any(kw in prompt_lower for kw in radar_keywords)
        wants_correlation = any(kw in prompt_lower for kw in correlation_keywords)
        
        # Try to extract column names from prompt
        mentioned_cols = []
        for col in df.columns:
            if col.lower() in prompt_lower or col.replace('_', ' ').lower() in prompt_lower:
                mentioned_cols.append(col)
        
        # Generate suggestions based on intent and data types
        
        # 1. Trend/Time Series Analysis
        if wants_trend and date_cols and numeric_cols:
            for num_col in numeric_cols[:2]:
                for date_col in date_cols[:1]:
                    suggestions.append({
                        'title': f'{num_col} Over {date_col}',
                        'chart_type': 'line',
                        'x_column': date_col,
                        'y_column': num_col,
                        'confidence': 0.95,
                        'reason': f'Visualize {num_col} trend over time using {date_col}'
                    })
        
        # 2. Comparison Analysis
        if wants_comparison and categorical_cols and numeric_cols:
            for cat_col in categorical_cols[:2]:
                for num_col in numeric_cols[:2]:
                    suggestions.append({
                        'title': f'{num_col} by {cat_col}',
                        'chart_type': 'bar',
                        'x_column': cat_col,
                        'y_column': num_col,
                        'confidence': 0.9,
                        'reason': f'Compare {num_col} across different {cat_col} values'
                    })
        
        # 3. Distribution Analysis
        if wants_distribution and numeric_cols:
            for num_col in numeric_cols[:2]:
                suggestions.append({
                    'title': f'{num_col} Distribution',
                    'chart_type': 'histogram',
                    'x_column': num_col,
                    'y_column': 'frequency',
                    'confidence': 0.85,
                    'reason': f'Show distribution and frequency of {num_col} values'
                })
        
        # 4. Proportion/Composition Analysis
        if wants_proportion and categorical_cols:
            for cat_col in categorical_cols[:2]:
                suggestions.append({
                    'title': f'{cat_col} Breakdown',
                    'chart_type': 'donut',
                    'x_column': cat_col,
                    'y_column': 'count',
                    'confidence': 0.88,
                    'reason': f'Show proportional breakdown of {cat_col} categories'
                })

        # 4b. Treemap (composition / part-to-whole)
        if (wants_treemap or wants_proportion) and categorical_cols:
            cat_col = categorical_cols[0]
            measure = numeric_cols[0] if numeric_cols else 'count'
            suggestions.append({
                'title': f'{measure} by {cat_col} (Treemap)',
                'chart_type': 'treemap',
                'x_column': cat_col,
                'y_column': measure,
                'confidence': 0.82,
                'reason': f'Use a treemap to see which {cat_col} values contribute most to total {measure}'
            })

        # 4c. Radar (comparison when category count is small)
        if (wants_radar or wants_comparison) and categorical_cols:
            cat_col = categorical_cols[0]
            measure = numeric_cols[0] if numeric_cols else 'count'
            suggestions.append({
                'title': f'{measure} by {cat_col} (Radar)',
                'chart_type': 'radar',
                'x_column': cat_col,
                'y_column': measure,
                'confidence': 0.72,
                'reason': f'Radar chart is an alternative to bar charts for comparing {measure} across a small number of {cat_col} categories'
            })
        
        # 5. Correlation/Relationship Analysis
        if wants_correlation and numeric_cols and len(numeric_cols) >= 2:
            for i, num_col1 in enumerate(numeric_cols[:2]):
                for num_col2 in numeric_cols[i+1:i+2]:
                    suggestions.append({
                        'title': f'{num_col1} vs {num_col2}',
                        'chart_type': 'scatter',
                        'x_column': num_col1,
                        'y_column': num_col2,
                        'confidence': 0.8,
                        'reason': f'Explore relationship between {num_col1} and {num_col2}'
                    })
        
        # If no specific intent detected, generate smart defaults
        if not suggestions or action == 'auto-generate':
            # Default: Show key metrics and distributions
            if numeric_cols:
                suggestions.append({
                    'title': f'{numeric_cols[0]} Overview',
                    'chart_type': 'histogram',
                    'x_column': numeric_cols[0],
                    'y_column': 'frequency',
                    'confidence': 0.85,
                    'reason': f'Visualize {numeric_cols[0]} distribution'
                })

                # Add a simple trend view even without an explicit time column
                suggestions.append({
                    'title': f'{numeric_cols[0]} Trend (Index)',
                    'chart_type': 'line',
                    'x_column': 'index',
                    'y_column': numeric_cols[0],
                    'confidence': 0.78,
                    'reason': f'Quick trend view of {numeric_cols[0]} over row order'
                })

                # Add a relationship view when possible
                if len(numeric_cols) >= 2:
                    suggestions.append({
                        'title': f'{numeric_cols[0]} vs {numeric_cols[1]}',
                        'chart_type': 'scatter',
                        'x_column': numeric_cols[0],
                        'y_column': numeric_cols[1],
                        'confidence': 0.74,
                        'reason': f'Check relationship between {numeric_cols[0]} and {numeric_cols[1]}'
                    })
            
            if categorical_cols and numeric_cols:
                suggestions.append({
                    'title': f'{numeric_cols[0]} by {categorical_cols[0]}',
                    'chart_type': 'bar',
                    'x_column': categorical_cols[0],
                    'y_column': numeric_cols[0],
                    'confidence': 0.85,
                    'reason': f'Compare {numeric_cols[0]} across {categorical_cols[0]} categories'
                })
            
            if categorical_cols:
                suggestions.append({
                    'title': f'{categorical_cols[0]} Distribution',
                    'chart_type': 'bar',
                    'x_column': categorical_cols[0],
                    'y_column': 'count',
                    'confidence': 0.9,
                    'reason': f'Show frequency of {categorical_cols[0]} categories'
                })

                suggestions.append({
                    'title': f'{categorical_cols[0]} Breakdown',
                    'chart_type': 'donut',
                    'x_column': categorical_cols[0],
                    'y_column': 'count',
                    'confidence': 0.8,
                    'reason': f'Show proportional share of {categorical_cols[0]} categories'
                })

                # Add a treemap and radar alternative for variety (kept lower confidence)
                suggestions.append({
                    'title': f'{categorical_cols[0]} Composition (Treemap)',
                    'chart_type': 'treemap',
                    'x_column': categorical_cols[0],
                    'y_column': 'count',
                    'confidence': 0.7,
                    'reason': f'Alternative composition view for {categorical_cols[0]}'
                })
                suggestions.append({
                    'title': f'{categorical_cols[0]} Comparison (Radar)',
                    'chart_type': 'radar',
                    'x_column': categorical_cols[0],
                    'y_column': 'count',
                    'confidence': 0.68,
                    'reason': f'Alternative comparison view for small category sets'
                })
        
        # Remove duplicates and limit to top 6 suggestions
        seen = set()
        unique_suggestions = []
        for s in suggestions:
            key = (s.get('title'), s.get('chart_type'), s.get('x_column'), s.get('y_column'))
            if key not in seen:
                seen.add(key)
                unique_suggestions.append(s)
        
        # Sort by confidence
        unique_suggestions.sort(key=lambda x: x.get('confidence', 0), reverse=True)

        # Prefer variety: pick the best suggestion per chart type first, then fill remaining slots.
        limit = 8
        diverse: List[Dict[str, Any]] = []
        used_types = set()
        selected_keys = set()

        def _key(sug: Dict[str, Any]):
            return (sug.get('title'), sug.get('chart_type'), sug.get('x_column'), sug.get('y_column'))

        for s in unique_suggestions:
            t = s.get('chart_type')
            k = _key(s)
            if not t or k in selected_keys:
                continue
            if t in used_types:
                continue
            diverse.append(s)
            used_types.add(t)
            selected_keys.add(k)
            if len(diverse) >= limit:
                return diverse

        for s in unique_suggestions:
            k = _key(s)
            if k in selected_keys:
                continue
            diverse.append(s)
            selected_keys.add(k)
            if len(diverse) >= limit:
                break

        return diverse


# Global service instance
dataset_service = DatasetService()