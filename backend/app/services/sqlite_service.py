"""
SQLite service for local data storage and management
"""
import pandas as pd
import numpy as np
import json
from datetime import datetime
from typing import Dict, List, Any, Optional
from pathlib import Path
import logging
from contextlib import asynccontextmanager
import aiosqlite

logger = logging.getLogger(__name__)


class SQLiteService:
    """SQLite service for managing dataset storage and operations"""

    # Safety caps to prevent UI-triggered full table loads
    DEFAULT_QUERY_LIMIT = 10_000
    MAX_QUERY_LIMIT = 10_000
    
    def __init__(self, db_path: str = "data/clarivo.db"):
        from app.core.config import get_writable_dir, is_serverless

        if is_serverless() and db_path == "data/clarivo.db":
            self.db_path = get_writable_dir("data") / "clarivo.db"
        else:
            self.db_path = Path(db_path)
            self.db_path.parent.mkdir(parents=True, exist_ok=True)
        self._connection_pool = {}
        self._initialized = False
    
    async def initialize(self):
        """Initialize the SQLite database and create necessary tables"""
        if self._initialized:
            return
        
        try:
            async with aiosqlite.connect(self.db_path) as db:
                # Enable foreign keys
                await db.execute("PRAGMA foreign_keys = ON")

                # Performance pragmas (safe defaults for app workloads)
                await db.execute("PRAGMA journal_mode = WAL")
                await db.execute("PRAGMA synchronous = NORMAL")
                await db.execute("PRAGMA temp_store = MEMORY")
                
                # Create datasets metadata table
                await db.execute("""
                    CREATE TABLE IF NOT EXISTS datasets (
                        id TEXT PRIMARY KEY,
                        name TEXT NOT NULL,
                        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                        rows INTEGER,
                        columns INTEGER,
                        size_bytes INTEGER,
                        status TEXT DEFAULT 'ready',
                        column_info JSON,
                        summary JSON,
                        data_quality JSON,
                        ai_insights JSON
                    )
                """)
                
                # Create charts metadata table
                await db.execute("""
                    CREATE TABLE IF NOT EXISTS charts (
                        id TEXT PRIMARY KEY,
                        dataset_id TEXT NOT NULL,
                        chart_type TEXT NOT NULL,
                        title TEXT,
                        config JSON,
                        data JSON,
                        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                        FOREIGN KEY (dataset_id) REFERENCES datasets (id) ON DELETE CASCADE
                    )
                """)
                
                # Create dashboard configurations table
                await db.execute("""
                    CREATE TABLE IF NOT EXISTS dashboard_configs (
                        id TEXT PRIMARY KEY,
                        dataset_id TEXT NOT NULL,
                        layout JSON,
                        theme JSON,
                        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                        FOREIGN KEY (dataset_id) REFERENCES datasets (id) ON DELETE CASCADE
                    )
                """)
                
                await db.commit()
                logger.info(f"SQLite database initialized at {self.db_path}")
                
        except Exception as e:
            logger.error(f"Error initializing SQLite database: {e}")
            raise
        
        self._initialized = True
    
    @asynccontextmanager
    async def get_connection(self):
        """Get a database connection with proper error handling"""
        if not self._initialized:
            await self.initialize()
        
        conn = None
        try:
            conn = await aiosqlite.connect(self.db_path)
            conn.row_factory = aiosqlite.Row
            await conn.execute("PRAGMA foreign_keys = ON")

            # Keep pragma defaults consistent per-connection
            await conn.execute("PRAGMA synchronous = NORMAL")
            await conn.execute("PRAGMA temp_store = MEMORY")
            yield conn
        except Exception as e:
            logger.error(f"Database connection error: {e}")
            raise
        finally:
            if conn:
                await conn.close()
    
    def _pandas_to_sqlite_type(self, dtype) -> str:
        """Convert pandas dtype to SQLite type"""
        if pd.api.types.is_integer_dtype(dtype):
            return "INTEGER"
        elif pd.api.types.is_float_dtype(dtype):
            return "REAL"
        elif pd.api.types.is_bool_dtype(dtype):
            return "INTEGER"
        elif pd.api.types.is_datetime64_any_dtype(dtype):
            return "TIMESTAMP"
        else:
            return "TEXT"
    
    async def create_dataset_table(self, dataset_id: str, df: pd.DataFrame) -> bool:
        """Create a table for storing dataset data"""
        try:
            table_name = f"dataset_{dataset_id.replace('-', '_')}"
            
            # Generate column definitions
            columns = []
            for col_name, dtype in df.dtypes.items():
                sqlite_type = self._pandas_to_sqlite_type(dtype)
                # Sanitize column name for SQL
                safe_col_name = col_name.replace(' ', '_').replace('-', '_').replace('.', '_')
                columns.append(f'"{safe_col_name}" {sqlite_type}')
            
            create_sql = f"""
                CREATE TABLE IF NOT EXISTS "{table_name}" (
                    _row_id INTEGER PRIMARY KEY AUTOINCREMENT,
                    {', '.join(columns)}
                )
            """
            
            async with self.get_connection() as conn:
                await conn.execute(create_sql)
                await conn.commit()
                logger.info(f"Created table {table_name} for dataset {dataset_id}")
                return True
                
        except Exception as e:
            logger.error(f"Error creating dataset table for {dataset_id}: {e}")
            return False
    
    async def insert_dataset_data(self, dataset_id: str, df: pd.DataFrame) -> bool:
        """Insert DataFrame data into the dataset table"""
        try:
            table_name = f"dataset_{dataset_id.replace('-', '_')}"
            
            # Prepare data for insertion
            df_clean = df.copy()
            
            # Handle NaN values
            df_clean = df_clean.where(pd.notnull(df_clean), None)
            
            # Sanitize column names
            df_clean.columns = [col.replace(' ', '_').replace('-', '_').replace('.', '_') 
                              for col in df_clean.columns]
            
            # Generate insert SQL
            columns = list(df_clean.columns)
            placeholders = ', '.join(['?' for _ in columns])
            column_names = ', '.join([f'"{col}"' for col in columns])
            
            insert_sql = f'INSERT INTO "{table_name}" ({column_names}) VALUES ({placeholders})'
            
            async with self.get_connection() as conn:
                # Insert data in batches for better performance
                total_rows = len(df_clean)
                if total_rows == 0:
                    logger.warning(f"No data to insert for dataset {dataset_id}")
                    return True

                # IMPORTANT: avoid df.to_dict('records') (explodes memory on large datasets)
                batch_size = 5000
                for start in range(0, total_rows, batch_size):
                    chunk = df_clean.iloc[start:start + batch_size]
                    values = list(chunk.itertuples(index=False, name=None))
                    await conn.executemany(insert_sql, values)
                
                await conn.commit()
                logger.info(f"Inserted {total_rows} rows into {table_name}")
                return True
                
        except Exception as e:
            logger.error(f"Error inserting data for dataset {dataset_id}: {e}")
            return False
    
    async def query_dataset_data(
        self,
        dataset_id: str,
        query: str = None,
        limit: int = None,
        offset: int = 0,
        include_row_id: bool = False,
    ) -> pd.DataFrame:
        """Query data from a dataset table.

        IMPORTANT: Interactive/user-triggered requests must always be paged.
        If limit is None, reject to prevent accidental full table loads.
        """
        try:
            table_name = f"dataset_{dataset_id.replace('-', '_')}"

            if limit is None:
                raise ValueError("limit is required for dataset queries")

            # Enforce hard cap
            limit = int(limit)
            offset = int(offset or 0)
            if limit <= 0:
                raise ValueError("limit must be > 0")
            if limit > self.MAX_QUERY_LIMIT:
                raise ValueError(f"limit exceeds maximum ({self.MAX_QUERY_LIMIT})")
            if offset < 0:
                raise ValueError("offset must be >= 0")

            if query:
                # Use provided query (caller responsibility). Still capped by fetch size below.
                sql = query
                params = None
            else:
                select_cols = '*' if include_row_id else '*'
                # NOTE: we always SELECT * for simplicity; caller can drop _row_id if they don't want it.
                sql = f'SELECT {select_cols} FROM "{table_name}" LIMIT ? OFFSET ?'
                params = (limit, offset)
            
            async with self.get_connection() as conn:
                cursor = await conn.execute(sql, params) if params else await conn.execute(sql)

                # Never fetch unbounded; fetchmany respects our limit cap.
                rows = await cursor.fetchmany(limit)
                
                if not rows:
                    return pd.DataFrame()
                
                # Convert to DataFrame
                columns = [description[0] for description in cursor.description]
                data = [dict(row) for row in rows]
                df = pd.DataFrame(data, columns=columns)
                
                # Remove internal _row_id column unless explicitly requested
                if (not include_row_id) and ('_row_id' in df.columns):
                    df = df.drop('_row_id', axis=1)
                
                return df
                
        except Exception as e:
            logger.error(f"Error querying dataset {dataset_id}: {e}")
            return pd.DataFrame()

    async def apply_cell_patches(self, dataset_id: str, patches: List[Dict[str, Any]]) -> int:
        """Apply cell-level patches to a legacy SQLite dataset table.

        Expects patches as dicts with: {row_id: int, column: str, value: Any}
        Uses the internal SQLite `_row_id` PRIMARY KEY.
        """
        try:
            if not patches:
                return 0

            table_name = f"dataset_{dataset_id.replace('-', '_')}"

            # Group patches per row_id
            by_row: Dict[int, List[Dict[str, Any]]] = {}
            for p in patches:
                if not p:
                    continue
                rid = p.get('row_id')
                col = p.get('column')
                if rid is None or col is None:
                    continue
                try:
                    rid_int = int(rid)
                except Exception:
                    continue
                by_row.setdefault(rid_int, []).append(p)

            if not by_row:
                return 0

            async with self.get_connection() as conn:
                # Validate columns once
                cursor = await conn.execute(f'PRAGMA table_info("{table_name}")')
                rows = await cursor.fetchall()
                valid_cols = {r[1] for r in (rows or [])}  # PRAGMA table_info: (cid, name, type, ...)
                if '_row_id' not in valid_cols:
                    raise ValueError('Dataset table is missing internal _row_id column')

                applied_rows = 0
                for row_id, items in by_row.items():
                    set_parts: List[str] = []
                    values: List[Any] = []
                    for item in items:
                        col = str(item.get('column'))
                        if col not in valid_cols or col == '_row_id':
                            continue
                        set_parts.append(f'"{col}" = ?')
                        values.append(item.get('value'))

                    if not set_parts:
                        continue

                    values.append(row_id)
                    sql = f'UPDATE "{table_name}" SET {", ".join(set_parts)} WHERE _row_id = ?'
                    await conn.execute(sql, values)
                    applied_rows += 1

                await conn.commit()
                return applied_rows
        except Exception as e:
            logger.error(f"Error applying SQLite patches for {dataset_id}: {e}")
            raise
    
    async def save_dataset_metadata(self, dataset_id: str, metadata: Dict[str, Any]) -> bool:
        """Save dataset metadata to the datasets table"""
        try:
            # Helper to sanitize complex/numpy/pandas types for JSON
            def _sanitize_for_json(value):
                if isinstance(value, dict):
                    return {str(k): _sanitize_for_json(v) for k, v in value.items()}
                if isinstance(value, list):
                    return [_sanitize_for_json(v) for v in value]
                if isinstance(value, tuple):
                    return [_sanitize_for_json(v) for v in value]
                try:
                    if isinstance(value, (np.integer,)):
                        return int(value)
                    if isinstance(value, (np.floating,)):
                        return None if np.isnan(value) or np.isinf(value) else float(value)
                    if isinstance(value, (np.bool_,)):
                        return bool(value)
                    if isinstance(value, (np.ndarray,)):
                        return value.tolist()
                except Exception:
                    pass
                try:
                    import pandas as _pd
                    if isinstance(value, (_pd.Timestamp,)):
                        return value.isoformat()
                    # pandas NA scalar
                    if value is _pd.NA:
                        return None
                except Exception:
                    pass
                if isinstance(value, datetime):
                    return value.isoformat()
                return value

            # Pre-sanitize JSON payload fields and numeric scalars
            rows_val = metadata.get('rows')
            cols_val = metadata.get('columns')
            size_val = metadata.get('size_bytes')
            try:
                rows_val = int(rows_val) if rows_val is not None else None
            except Exception:
                rows_val = None
            try:
                cols_val = int(cols_val) if cols_val is not None else None
            except Exception:
                cols_val = None
            try:
                size_val = int(size_val) if size_val is not None else None
            except Exception:
                size_val = None

            # Ensure JSON dumps always succeed by providing a default
            # JSON encoder that understands numpy/pandas
            class _NpEncoder(json.JSONEncoder):
                def default(self, o):  # type: ignore[override]
                    try:
                        if isinstance(o, (np.integer,)):
                            return int(o)
                        if isinstance(o, (np.floating,)):
                            return None if np.isnan(o) or np.isinf(o) else float(o)
                        if isinstance(o, (np.bool_,)):
                            return bool(o)
                    except Exception:
                        pass
                    try:
                        import pandas as _pd
                        if isinstance(o, (_pd.Timestamp,)):
                            return o.isoformat()
                        if o is _pd.NA:
                            return None
                    except Exception:
                        pass
                    if isinstance(o, datetime):
                        return o.isoformat()
                    return super().default(o)

            def _json_dumps_safe(obj: Any) -> str:
                try:
                    return json.dumps(_sanitize_for_json(obj), cls=_NpEncoder)
                except Exception:
                    return json.dumps({})

            # HARDEN: store minimal JSON to avoid any serialization issues
            empty_json = json.dumps({})
            column_info_json = empty_json
            summary_json = empty_json
            data_quality_json = empty_json
            ai_insights_json = empty_json
            status_val = metadata.get('status', 'ready')
            name_val = metadata.get('name')

            async with self.get_connection() as conn:
                try:
                    # Check if dataset exists
                    cursor = await conn.execute(
                        "SELECT id FROM datasets WHERE id = ?", (dataset_id,)
                    )
                    exists = await cursor.fetchone()

                    if exists:
                        # Update existing dataset
                        await conn.execute("""
                            UPDATE datasets SET 
                                name = ?, updated_at = CURRENT_TIMESTAMP, rows = ?, 
                                columns = ?, size_bytes = ?, status = ?, 
                                column_info = ?, summary = ?, data_quality = ?, ai_insights = ?
                            WHERE id = ?
                        """, (
                            name_val,
                            rows_val,
                            cols_val,
                            size_val,
                            status_val,
                            column_info_json,
                            summary_json,
                            data_quality_json,
                            ai_insights_json,
                            dataset_id
                        ))
                    else:
                        # Insert new dataset
                        await conn.execute("""
                            INSERT INTO datasets 
                            (id, name, rows, columns, size_bytes, status, column_info, summary, data_quality, ai_insights)
                            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                        """, (
                            dataset_id,
                            name_val,
                            rows_val,
                            cols_val,
                            size_val,
                            status_val,
                            column_info_json,
                            summary_json,
                            data_quality_json,
                            ai_insights_json
                        ))
                    await conn.commit()
                    return True
                except Exception as e:
                    # Fallback: store minimal metadata with empty JSON to avoid blocking uploads
                    logger.warning(f"Primary metadata save failed for {dataset_id}, retrying with minimal JSON: {e}")
                    empty_json = json.dumps({})
                    try:
                        # Retry insert/update with minimal JSON payloads
                        cursor = await conn.execute(
                            "SELECT id FROM datasets WHERE id = ?", (dataset_id,)
                        )
                        exists2 = await cursor.fetchone()
                        if exists2:
                            await conn.execute("""
                                UPDATE datasets SET 
                                    name = ?, updated_at = CURRENT_TIMESTAMP, rows = ?, 
                                    columns = ?, size_bytes = ?, status = ?, 
                                    column_info = ?, summary = ?, data_quality = ?, ai_insights = ?
                                WHERE id = ?
                            """, (
                                name_val,
                                rows_val,
                                cols_val,
                                size_val,
                                status_val,
                                empty_json,
                                empty_json,
                                empty_json,
                                empty_json,
                                dataset_id
                            ))
                        else:
                            await conn.execute("""
                                INSERT INTO datasets 
                                (id, name, rows, columns, size_bytes, status, column_info, summary, data_quality, ai_insights)
                                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                            """, (
                                dataset_id,
                                name_val,
                                rows_val,
                                cols_val,
                                size_val,
                                status_val,
                                empty_json,
                                empty_json,
                                empty_json,
                                empty_json
                            ))
                        await conn.commit()
                        return True
                    except Exception as e2:
                        logger.warning(f"Secondary fallback failed for {dataset_id}: {e2}. Inserting minimal row.")
                        try:
                            # Final minimal insert with only id, name, status
                            cursor = await conn.execute(
                                "SELECT id FROM datasets WHERE id = ?", (dataset_id,)
                            )
                            exists3 = await cursor.fetchone()
                            if exists3:
                                await conn.execute(
                                    "UPDATE datasets SET name = ?, status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?",
                                    (name_val, status_val, dataset_id)
                                )
                            else:
                                await conn.execute(
                                    "INSERT INTO datasets (id, name, status) VALUES (?, ?, ?)",
                                    (dataset_id, name_val, status_val)
                                )
                            await conn.commit()
                            return True
                        except Exception as e3:
                            logger.error(f"Minimal metadata save failed for dataset {dataset_id}: {e3}")
                            return False
                
        except Exception as e:
            logger.error(f"Error saving metadata for dataset {dataset_id}: {e}")
            return False
    
    async def get_dataset_metadata(self, dataset_id: str) -> Optional[Dict[str, Any]]:
        """Get dataset metadata from the datasets table"""
        try:
            async with self.get_connection() as conn:
                cursor = await conn.execute(
                    "SELECT * FROM datasets WHERE id = ?", (dataset_id,)
                )
                row = await cursor.fetchone()
                
                if not row:
                    return None
                
                metadata = dict(row)
                
                # Parse JSON fields
                for field in ['column_info', 'summary', 'data_quality', 'ai_insights']:
                    if metadata.get(field):
                        try:
                            metadata[field] = json.loads(metadata[field])
                        except json.JSONDecodeError:
                            metadata[field] = {}
                
                return metadata
                
        except Exception as e:
            logger.error(f"Error getting metadata for dataset {dataset_id}: {e}")
            return None
    
    async def list_datasets(self) -> List[Dict[str, Any]]:
        """List all datasets with their metadata"""
        try:
            async with self.get_connection() as conn:
                cursor = await conn.execute("SELECT * FROM datasets ORDER BY created_at DESC")
                rows = await cursor.fetchall()
                
                datasets = []
                for row in rows:
                    metadata = dict(row)
                    
                    # Parse JSON fields
                    for field in ['column_info', 'summary', 'data_quality', 'ai_insights']:
                        if metadata.get(field):
                            try:
                                metadata[field] = json.loads(metadata[field])
                            except json.JSONDecodeError:
                                metadata[field] = {}
                    
                    datasets.append(metadata)
                
                return datasets
                
        except Exception as e:
            logger.error(f"Error listing datasets: {e}")
            return []
    
    async def delete_dataset_metadata(self, dataset_id: str) -> bool:
        """Delete dataset metadata from SQLite"""
        try:
            async with self.get_connection() as conn:
                await conn.execute(
                    "DELETE FROM datasets WHERE id = ?",
                    (dataset_id,)
                )
                await conn.commit()
                logger.info(f"Deleted metadata for dataset {dataset_id}")
                return True
        except Exception as e:
            logger.error(f"Error deleting dataset metadata {dataset_id}: {e}")
            return False
    
    async def save_chart(self, chart_id: str, dataset_id: str, chart_data: Dict[str, Any]) -> bool:
        """Save chart configuration and data"""
        try:
            async with self.get_connection() as conn:
                # Check if chart exists
                cursor = await conn.execute(
                    "SELECT id FROM charts WHERE id = ?", (chart_id,)
                )
                exists = await cursor.fetchone()
                
                if exists:
                    # Update existing chart
                    await conn.execute("""
                        UPDATE charts SET 
                            chart_type = ?, title = ?, config = ?, data = ?, 
                            updated_at = CURRENT_TIMESTAMP
                        WHERE id = ?
                    """, (
                        chart_data.get('chart_type'),
                        chart_data.get('title'),
                        json.dumps(chart_data.get('config', {})),
                        json.dumps(chart_data.get('data', {})),
                        chart_id
                    ))
                else:
                    # Insert new chart
                    await conn.execute("""
                        INSERT INTO charts 
                        (id, dataset_id, chart_type, title, config, data)
                        VALUES (?, ?, ?, ?, ?, ?)
                    """, (
                        chart_id,
                        dataset_id,
                        chart_data.get('chart_type'),
                        chart_data.get('title'),
                        json.dumps(chart_data.get('config', {})),
                        json.dumps(chart_data.get('data', {}))
                    ))
                
                await conn.commit()
                return True
                
        except Exception as e:
            logger.error(f"Error saving chart {chart_id}: {e}")
            return False
    
    async def get_dataset_charts(self, dataset_id: str) -> List[Dict[str, Any]]:
        """Get all charts for a dataset"""
        try:
            async with self.get_connection() as conn:
                cursor = await conn.execute(
                    "SELECT * FROM charts WHERE dataset_id = ? ORDER BY created_at DESC", 
                    (dataset_id,)
                )
                rows = await cursor.fetchall()
                
                charts = []
                for row in rows:
                    chart = dict(row)
                    
                    # Parse JSON fields
                    for field in ['config', 'data']:
                        if chart.get(field):
                            try:
                                chart[field] = json.loads(chart[field])
                            except json.JSONDecodeError:
                                chart[field] = {}
                    
                    charts.append(chart)
                
                return charts
                
        except Exception as e:
            logger.error(f"Error getting charts for dataset {dataset_id}: {e}")
            return []


# Global SQLite service instance
sqlite_service = SQLiteService()