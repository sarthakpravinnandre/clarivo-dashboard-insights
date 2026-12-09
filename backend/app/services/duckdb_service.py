"""DuckDB service powering analytical storage and queries."""

from __future__ import annotations

import asyncio
import json
import logging
from collections.abc import Iterable, Sequence
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

import duckdb
import pandas as pd


logger = logging.getLogger(__name__)


class DuckDBService:
    """Columnar analytics engine built on DuckDB"""

    def __init__(self, db_path: str = "data/clarivo.duckdb"):
        from app.core.config import get_writable_dir, is_serverless

        if is_serverless() and db_path == "data/clarivo.duckdb":
            self.db_path = get_writable_dir("data") / "clarivo.duckdb"
        else:
            self.db_path = Path(db_path)
            self.db_path.parent.mkdir(parents=True, exist_ok=True)
        self._lock = asyncio.Lock()
        self._initialized = False

    async def initialize(self) -> None:
        if self._initialized:
            return

        async with self._lock:
            if self._initialized:
                return

            def _touch_db() -> None:
                conn = duckdb.connect(str(self.db_path), read_only=False)
                conn.close()

            await asyncio.to_thread(_touch_db)
            self._initialized = True
            logger.info("DuckDB initialized at %s", self.db_path)

    def _table_name(self, dataset_id: str) -> str:
        return f"dataset_{dataset_id.replace('-', '_')}"

    def _quote(self, identifier: str) -> str:
        return "\"" + identifier.replace("\"", "\"\"") + "\""

    def _connect(self) -> duckdb.DuckDBPyConnection:
        """Create a DuckDB connection with a consistent configuration.

        DuckDB disallows opening the same database file with different connection
        configurations (e.g., mixing read-only and read-write). Keeping this consistent
        prevents intermittent "different configuration" connection errors.
        """
        return duckdb.connect(str(self.db_path), read_only=False)

    def _is_string_type(self, t: str) -> bool:
        tu = (t or '').upper()
        return any(k in tu for k in ('CHAR', 'VARCHAR', 'TEXT'))

    def _is_numeric_type(self, t: str) -> bool:
        tu = (t or '').upper()
        return any(
            k in tu
            for k in (
                'DOUBLE',
                'FLOAT',
                'REAL',
                'DECIMAL',
                'NUMERIC',
                'INT',
                'BIGINT',
                'INTEGER',
                'SMALLINT',
                'TINYINT',
                'HUGEINT',
                'UBIGINT',
                'UINTEGER',
                'USMALLINT',
                'UTINYINT',
            )
        )

    def _is_date_type(self, t: str) -> bool:
        tu = (t or '').upper()
        return any(k in tu for k in ('DATE', 'TIMESTAMP', 'DATETIME', 'TIME'))

    def _sanitize_jsonable(self, value: Any) -> Any:
        """Convert DuckDB/pandas scalar-ish values into JSON-friendly primitives."""
        # Avoid importing numpy here; DuckDB often returns Python primitives already.
        if isinstance(value, dict):
            return {str(k): self._sanitize_jsonable(v) for k, v in value.items()}
        if isinstance(value, list):
            return [self._sanitize_jsonable(v) for v in value]
        if isinstance(value, tuple):
            return [self._sanitize_jsonable(v) for v in value]
        try:
            import pandas as _pd

            if _pd.isna(value):
                return None
            if isinstance(value, _pd.Timestamp):
                return value.isoformat()
        except Exception:
            pass

        # duckdb may return Decimal
        try:
            from decimal import Decimal

            if isinstance(value, Decimal):
                return float(value)
        except Exception:
            pass

        return value

    def _build_safe_auto_clean_v1_select(
        self,
        dataset_id: str,
        case_mode: str = 'lower',
        iqr_factor: float = 1.5,
        null_likes: Optional[List[str]] = None,
    ) -> Tuple[str, Dict[str, Any]]:
        """Return (select_sql, meta) for deterministic Safe Auto-Clean v1.

        This never mutates the source table; it is intended to be used as a subquery
        for previews and for CREATE TABLE AS SELECT during apply.
        """
        case_mode = (case_mode or 'lower').lower()
        if case_mode not in ('lower', 'upper'):
            case_mode = 'lower'

        try:
            iqr_factor_f = float(iqr_factor)
        except Exception:
            iqr_factor_f = 1.5

        null_like_list = [
            '',
            'null',
            'na',
            'n/a',
            'undefined',
        ]
        if isinstance(null_likes, list) and null_likes:
            null_like_list = [str(x).strip().lower() for x in null_likes if str(x).strip()]
            if '' not in null_like_list:
                null_like_list.insert(0, '')

        table_name = self._table_name(dataset_id)
        src = self._quote(table_name)

        # We need column types to drive which ops are applied.
        # NOTE: this reads schema only.
        conn = self._connect()
        try:
            col_types = self._get_table_column_types(conn, table_name)
        finally:
            conn.close()

        if '_row_id' not in col_types:
            raise ValueError('Dataset table is missing internal _row_id column')

        visible_cols = [c for c in col_types.keys() if c != '_row_id']
        string_cols = [c for c in visible_cols if self._is_string_type(col_types.get(c, ''))]
        numeric_cols = [c for c in visible_cols if self._is_numeric_type(col_types.get(c, ''))]

        # Hygiene expressions.
        in_list = ', '.join(["'" + v.replace("'", "''") + "'" for v in null_like_list])
        exprs: List[str] = [f"{self._quote('_row_id')} AS {self._quote('__src_row_id')}"]
        for c in visible_cols:
            qc = self._quote(c)
            if c in string_cols:
                base = f"trim({qc})"
                lowered = f"lower({base})"
                normalized = lowered if case_mode == 'lower' else f"upper({base})"
                # Convert null-likes to NULL, otherwise normalize case.
                exprs.append(
                    f"CASE WHEN {lowered} IN ({in_list}) THEN NULL ELSE {normalized} END AS {qc}"
                )
            else:
                # Type-safe missing values: leave NULL; no fills.
                exprs.append(f"{qc} AS {qc}")

        hygiene_select = "\n    , ".join(exprs)

        # Duplicate removal across the cleaned row values.
        # Keep first occurrence by original _row_id ordering.
        partition_cols = ', '.join([self._quote(c) for c in visible_cols])

        stats_exprs: List[str] = []
        for c in numeric_cols:
            qc = self._quote(c)
            stats_exprs.append(f"quantile_cont({qc}, 0.25) AS {self._quote(c + '__q1')}")
            stats_exprs.append(f"quantile_cont({qc}, 0.75) AS {self._quote(c + '__q3')}")
        stats_select = ', '.join(stats_exprs) if stats_exprs else '1 AS _dummy'

        outlier_terms: List[str] = []
        for c in numeric_cols:
            qc = self._quote(c)
            q1 = f"s.{self._quote(c + '__q1')}"
            q3 = f"s.{self._quote(c + '__q3')}"
            iqr = f"({q3} - {q1})"
            lo = f"({q1} - {iqr_factor_f} * {iqr})"
            hi = f"({q3} + {iqr_factor_f} * {iqr})"
            outlier_terms.append(f"(d.{qc} IS NOT NULL AND (d.{qc} < {lo} OR d.{qc} > {hi}))")
        outlier_expr = ' OR '.join(outlier_terms) if outlier_terms else 'FALSE'

        dedupe_sql = f"""
WITH base AS (
  SELECT * FROM {src}
),
hygiene AS (
  SELECT
    {hygiene_select}
  FROM base
),
dedup AS (
  SELECT * EXCLUDE (rn)
  FROM (
    SELECT
      *,
      row_number() OVER (PARTITION BY {partition_cols} ORDER BY {self._quote('__src_row_id')}) AS rn
    FROM hygiene
  ) t
  WHERE rn = 1
),
stats AS (
  SELECT
        {stats_select}
  FROM dedup
),
flagged AS (
  SELECT
    d.*,
        ({outlier_expr}) AS {self._quote('_is_outlier')}
  FROM dedup d
  CROSS JOIN stats s
)
SELECT
  CAST(row_number() OVER () AS BIGINT) AS {self._quote('_row_id')},
  {', '.join([f"{self._quote(c)}" for c in visible_cols])},
  {self._quote('_is_outlier')}
FROM flagged
""".strip()

        meta = {
            'profile': 'safe_auto_clean_v1',
            'case_mode': case_mode,
            'iqr_factor': iqr_factor_f,
            'null_likes': null_like_list,
            'string_columns': string_cols,
            'numeric_columns': numeric_cols,
            'columns': visible_cols + ['_is_outlier'],
        }
        return dedupe_sql, meta

    async def safe_auto_clean_v1_plan(
        self,
        dataset_id: str,
        preview_rows: int = 50,
        case_mode: str = 'lower',
        iqr_factor: float = 1.5,
        null_likes: Optional[List[str]] = None,
    ) -> Dict[str, Any]:
        """Build a deterministic plan + preview for Safe Auto-Clean v1 (no mutation)."""
        await self.initialize()

        # DuckDB file access on Windows can throw sharing violations if multiple
        # connections are opened concurrently. Serialize using the service lock.
        async with self._lock:
            preview_rows_i = max(1, min(int(preview_rows or 50), 200))
            select_sql, meta = self._build_safe_auto_clean_v1_select(
                dataset_id,
                case_mode=case_mode,
                iqr_factor=iqr_factor,
                null_likes=null_likes,
            )

            def _plan() -> Dict[str, Any]:
                conn = self._connect()
                try:
                    table_name = self._table_name(dataset_id)
                    src = self._quote(table_name)
                    col_types = self._get_table_column_types(conn, table_name)
                    visible_cols = [c for c in col_types.keys() if c != '_row_id']
                    string_cols = [c for c in visible_cols if self._is_string_type(col_types.get(c, ''))]

                    # Row counts
                    rows_before = int(conn.execute(f"SELECT COUNT(*) FROM {src}").fetchone()[0])
                    rows_after = int(conn.execute(f"SELECT COUNT(*) FROM ({select_sql}) t").fetchone()[0])
                    duplicates_removed = max(0, rows_before - rows_after)

                    # Null-like cells to NULL (string columns only)
                    null_like_total = 0
                    if string_cols:
                        in_list = ', '.join(["'" + v.replace("'", "''") + "'" for v in meta['null_likes']])
                        parts = [
                            f"SUM(CASE WHEN {self._quote(c)} IS NOT NULL AND lower(trim({self._quote(c)})) IN ({in_list}) THEN 1 ELSE 0 END)"
                            for c in string_cols
                        ]
                        null_like_total = int(
                            conn.execute(f"SELECT ({' + '.join(parts)}) AS n FROM {src}").fetchone()[0]
                            or 0
                        )

                    outliers_flagged = int(
                        conn.execute(f"SELECT COUNT(*) FROM ({select_sql}) t WHERE {self._quote('_is_outlier')} = TRUE")
                        .fetchone()[0]
                    )

                    preview_df = conn.execute(
                        f"SELECT * FROM ({select_sql}) t LIMIT ?",
                        [preview_rows_i],
                    ).fetchdf()
                    preview: List[Dict[str, Any]] = []
                    if preview_df is not None and not preview_df.empty:
                        for _, r in preview_df.iterrows():
                            row_dict: Dict[str, Any] = {}
                            for col, val in r.items():
                                row_dict[str(col)] = self._sanitize_jsonable(val)
                            preview.append(row_dict)

                    plan = {
                        'profile': meta['profile'],
                        'operations': [
                            {'op': 'string_hygiene', 'notes': 'trim + normalize case + null-likes → NULL (string cols only)'},
                            {'op': 'type_safe_missing_values', 'notes': 'leave NULLs; no fills'},
                            {'op': 'remove_exact_row_duplicates', 'notes': 'keep first (by _row_id)'},
                            {'op': 'type_validation', 'notes': 'no coercion; incompatible → NULL (implicit via DuckDB types)'},
                            {'op': 'outlier_flagging_iqr', 'notes': 'adds boolean _is_outlier; no deletion'},
                        ],
                        'stats': {
                            'rows_before': rows_before,
                            'rows_after': rows_after,
                            'duplicates_removed': duplicates_removed,
                            'null_like_cells_to_null': null_like_total,
                            'outliers_flagged_rows': outliers_flagged,
                        },
                        'sql': {
                            'select_sql': select_sql,
                        },
                        'preview': preview,
                        'meta': meta,
                    }
                    return plan
                finally:
                    conn.close()

            return await asyncio.to_thread(_plan)

    async def safe_auto_clean_v1_apply(
        self,
        dataset_id: str,
        new_dataset_id: str,
        case_mode: str = 'lower',
        iqr_factor: float = 1.5,
        null_likes: Optional[List[str]] = None,
    ) -> Dict[str, Any]:
        """Apply Safe Auto-Clean v1 by creating a new DuckDB table (original preserved)."""
        await self.initialize()

        select_sql, meta = self._build_safe_auto_clean_v1_select(
            dataset_id,
            case_mode=case_mode,
            iqr_factor=iqr_factor,
            null_likes=null_likes,
        )
        new_table_name = self._table_name(new_dataset_id)
        new_table = self._quote(new_table_name)

        async with self._lock:
            def _apply() -> Dict[str, Any]:
                conn = self._connect()
                try:
                    conn.execute(f"DROP TABLE IF EXISTS {new_table}")
                    conn.execute(f"CREATE TABLE {new_table} AS {select_sql}")

                    rows_after = int(conn.execute(f"SELECT COUNT(*) FROM {new_table}").fetchone()[0])
                    outliers_flagged = int(
                        conn.execute(
                            f"SELECT COUNT(*) FROM {new_table} WHERE {self._quote('_is_outlier')} = TRUE"
                        ).fetchone()[0]
                    )
                    return {
                        'new_dataset_id': new_dataset_id,
                        'new_table_name': new_table_name,
                        'rows_after': rows_after,
                        'outliers_flagged_rows': outliers_flagged,
                        'sql': {
                            'create_table_sql': f"CREATE TABLE {new_table} AS {select_sql}",
                        },
                        'meta': meta,
                    }
                finally:
                    conn.close()

            return await asyncio.to_thread(_apply)

        async def safe_auto_clean_v1_select_sql(
            self,
            dataset_id: str,
            case_mode: str = 'lower',
            iqr_factor: float = 1.5,
            null_likes: Optional[List[str]] = None,
        ) -> str:
            """Return the Safe Auto-Clean v1 SELECT SQL (no mutation).

            This corresponds to the hygiene + dedup + IQR outlier-flagging logic.
            """
            await self.initialize()
            async with self._lock:
                select_sql, _meta = self._build_safe_auto_clean_v1_select(
                    dataset_id,
                    case_mode=case_mode,
                    iqr_factor=iqr_factor,
                    null_likes=null_likes,
                )
                return select_sql

        async def export_safe_auto_clean_v1_csv(
            self,
            dataset_id: str,
            out_path: str,
            case_mode: str = 'lower',
            iqr_factor: float = 1.5,
            null_likes: Optional[List[str]] = None,
        ) -> str:
            """Export the Safe Auto-Clean v1 cleaned view to CSV and return the path."""
            await self.initialize()
            out = Path(out_path)
            out.parent.mkdir(parents=True, exist_ok=True)

            select_sql = await self.safe_auto_clean_v1_select_sql(
                dataset_id,
                case_mode=case_mode,
                iqr_factor=iqr_factor,
                null_likes=null_likes,
            )

            def _export() -> str:
                conn = self._connect()
                try:
                    # DuckDB COPY is efficient and avoids loading the full dataset into Python memory.
                    # NOTE: DuckDB COPY TO often does NOT accept parameter binding for the file path.
                    # Use a literal path string and normalize to forward slashes for Windows.

                    tmp_out = out.with_suffix(out.suffix + ".tmp")
                    try:
                        if tmp_out.exists():
                            tmp_out.unlink()
                    except Exception:
                        pass

                    out_literal = str(tmp_out.resolve()).replace('\\', '/')
                    out_literal = out_literal.replace("'", "''")

                    sql = (
                        "COPY (" + select_sql + ") TO '" + out_literal + "' "
                        "(HEADER, DELIMITER ',', QUOTE '"'"'"', ESCAPE '"'"'"')"
                    )
                    conn.execute(sql)

                    # Atomic-ish replace to avoid half-written files when multiple exports happen.
                    tmp_out.replace(out)
                    return str(out)
                finally:
                    conn.close()

            async with self._lock:
                return await asyncio.to_thread(_export)

        async def export_safe_auto_clean_v1_xlsx(
            self,
            dataset_id: str,
            out_path: str,
            case_mode: str = 'lower',
            iqr_factor: float = 1.5,
            null_likes: Optional[List[str]] = None,
            fetch_batch_size: int = 5000,
        ) -> str:
            """Export the Safe Auto-Clean v1 cleaned view to XLSX and return the path.

            Uses openpyxl write-only mode to avoid holding the entire workbook in memory.
            """
            await self.initialize()
            out = Path(out_path)
            out.parent.mkdir(parents=True, exist_ok=True)

            select_sql = await self.safe_auto_clean_v1_select_sql(
                dataset_id,
                case_mode=case_mode,
                iqr_factor=iqr_factor,
                null_likes=null_likes,
            )

            def _excel_cell(v: Any) -> Any:
                if v is None:
                    return None
                if isinstance(v, (str, int, float, bool)):
                    return v
                try:
                    from decimal import Decimal

                    if isinstance(v, Decimal):
                        return float(v)
                except Exception:
                    pass
                try:
                    import pandas as _pd

                    if isinstance(v, _pd.Timestamp):
                        return v.to_pydatetime()
                except Exception:
                    pass
                if isinstance(v, (dict, list, tuple)):
                    try:
                        return json.dumps(v, ensure_ascii=False)
                    except Exception:
                        return str(v)
                return str(v)

            def _export() -> str:
                from openpyxl import Workbook

                wb = Workbook(write_only=True)
                ws = wb.create_sheet(title='cleaned_data')
                conn = self._connect()
                try:
                    cur = conn.execute(select_sql)
                    cols = [d[0] for d in (cur.description or [])]
                    ws.append([str(c) for c in cols])

                    batch = cur.fetchmany(fetch_batch_size)
                    while batch:
                        for row in batch:
                            ws.append([_excel_cell(x) for x in row])
                        batch = cur.fetchmany(fetch_batch_size)
                finally:
                    conn.close()

                wb.save(str(out))
                return str(out)

            async with self._lock:
                return await asyncio.to_thread(_export)

    async def visualization_series(
        self,
        dataset_id: str,
        chart_type: str,
        x_column: str,
        y_column: Optional[str] = None,
        z_column: Optional[str] = None,
        aggregation: str = 'avg',
        top_n: int = 50,
        max_points: int = 500,
        bins: int = 20,
    ) -> Dict[str, Any]:
        """Return chart-ready data computed against the full DuckDB dataset.

        Frontend should not download full datasets. This endpoint returns:
        - Categorical charts: top-N categories with COUNT() or aggregation(y)
        - Line/area: bucketed average across whole dataset (bounded points)
        - Scatter/bubble: deterministic sample across whole dataset (bounded points)
        - Histogram: pre-binned counts (bounded bins)
        - Boxplot: quartiles computed in DuckDB (single box or per top category)
        """
        await self.initialize()

        chart_type_n = (chart_type or '').strip().lower()
        supported = {
            'bar', 'pie', 'donut', 'line', 'area', 'scatter', 'bubble', 'histogram', 'boxplot',
            'heatmap', 'radar', 'treemap',
            'kpi',
        }
        if chart_type_n not in supported:
            raise ValueError(f"Unsupported chart_type: {chart_type}")

        aggregation_n = (aggregation or 'avg').strip().lower()
        if aggregation_n not in {'avg', 'sum', 'min', 'max'}:
            aggregation_n = 'avg'

        top_n_i = max(1, min(int(top_n or 50), 200))
        max_points_i = max(10, min(int(max_points or 500), 5000))
        bins_i = max(5, min(int(bins or 20), 200))

        table_name = self._table_name(dataset_id)
        table_q = self._quote(table_name)

        def _query() -> Dict[str, Any]:
            conn = self._connect()
            try:
                col_types = self._get_table_column_types(conn, table_name)
                if '_row_id' not in col_types:
                    raise ValueError('Dataset table is missing internal _row_id column')

                visible_cols = [c for c in col_types.keys() if c != '_row_id']
                if x_column not in ('index', 'category') and x_column not in visible_cols:
                    raise ValueError(f"Unknown x_column: {x_column}")
                if y_column and y_column not in ('count', 'frequency') and y_column not in visible_cols:
                    raise ValueError(f"Unknown y_column: {y_column}")
                if z_column and z_column not in visible_cols:
                    raise ValueError(f"Unknown z_column: {z_column}")

                total_rows = int(conn.execute(f"SELECT COUNT(*) FROM {table_q}").fetchone()[0] or 0)

                xq = self._quote(x_column) if x_column not in ('index', 'category') else None
                yq = self._quote(y_column) if y_column and y_column not in ('count', 'frequency') else None
                zq = self._quote(z_column) if z_column else None

                def _is_numeric_col(col_name: str, col_q_ident: Optional[str]) -> bool:
                    if self._is_numeric_type(col_types.get(col_name, '')):
                        return True
                    if not col_q_ident:
                        return False
                    cnt = conn.execute(
                        f"SELECT COUNT(*) FROM {table_q} WHERE TRY_CAST({col_q_ident} AS DOUBLE) IS NOT NULL"
                    ).fetchone()[0]
                    return bool(cnt and int(cnt) > 0)

                data: List[Dict[str, Any]] = []

                if chart_type_n == 'kpi':
                    # KPI cards: sum/avg/min/max for a single numeric column across the full dataset.
                    if x_column in ('index', 'category'):
                        raise ValueError('kpi requires a real numeric column')
                    if not _is_numeric_col(x_column, xq):
                        raise ValueError('kpi requires a numeric column')

                    x_num = f"TRY_CAST({xq} AS DOUBLE)"
                    df = conn.execute(
                        f"""
                        SELECT
                          SUM({x_num}) AS sum,
                          AVG({x_num}) AS avg,
                          MIN({x_num}) AS min,
                          MAX({x_num}) AS max
                        FROM {table_q}
                        WHERE {x_num} IS NOT NULL
                        """
                    ).fetchdf()

                    if df is not None and not df.empty:
                        r = df.iloc[0].to_dict()
                        data.append({'metric': 'sum', 'value': self._sanitize_jsonable(r.get('sum'))})
                        data.append({'metric': 'avg', 'value': self._sanitize_jsonable(r.get('avg'))})
                        data.append({'metric': 'min', 'value': self._sanitize_jsonable(r.get('min'))})
                        data.append({'metric': 'max', 'value': self._sanitize_jsonable(r.get('max'))})

                elif chart_type_n in {'bar', 'pie', 'donut', 'radar', 'treemap'}:
                    if x_column in ('index', 'category'):
                        raise ValueError(f"{chart_type_n} requires a real categorical x_column")

                    if (y_column or 'count') in ('count', 'frequency'):
                        df = conn.execute(
                            f"""
                            SELECT
                              COALESCE(CAST({xq} AS VARCHAR), 'Unknown') AS category,
                              COUNT(*)::BIGINT AS value
                            FROM {table_q}
                            GROUP BY 1
                            ORDER BY value DESC
                            LIMIT {top_n_i}
                            """
                        ).fetchdf()
                    else:
                        agg_fn = aggregation_n.upper()
                        y_num = f"TRY_CAST({yq} AS DOUBLE)"
                        df = conn.execute(
                            f"""
                            SELECT
                              COALESCE(CAST({xq} AS VARCHAR), 'Unknown') AS category,
                              {agg_fn}({y_num}) AS value
                            FROM {table_q}
                            WHERE {y_num} IS NOT NULL
                            GROUP BY 1
                            ORDER BY value DESC NULLS LAST
                            LIMIT {top_n_i}
                            """
                        ).fetchdf()

                    if df is not None and not df.empty:
                        for _, r in df.iterrows():
                            cat = self._sanitize_jsonable(r.get('category'))
                            val = self._sanitize_jsonable(r.get('value'))
                            data.append({'category': cat, 'value': val, x_column: cat, y_column or 'count': val})

                elif chart_type_n == 'heatmap':
                    # Current frontend heatmap renders a 1D series; return either top categories or binned numeric x.
                    if x_column in ('index', 'category'):
                        raise ValueError('heatmap requires a real x_column')

                    if (
                        y_column
                        and y_column not in ('count', 'frequency')
                        and _is_numeric_col(x_column, xq)
                        and _is_numeric_col(y_column, yq)
                    ):
                        x_num = f"TRY_CAST({xq} AS DOUBLE)"
                        y_num = f"TRY_CAST({yq} AS DOUBLE)"
                        df = conn.execute(
                            f"""
                            WITH stats AS (
                              SELECT MIN({x_num}) AS mn, MAX({x_num}) AS mx
                              FROM {table_q}
                              WHERE {x_num} IS NOT NULL
                            ),
                            bucketed AS (
                              SELECT
                                CASE
                                  WHEN s.mn IS NULL OR s.mx IS NULL OR s.mn = s.mx THEN 1
                                  ELSE LEAST({bins_i}, GREATEST(1, CAST(FLOOR((({x_num} - s.mn) / (s.mx - s.mn)) * {bins_i}) + 1 AS INTEGER)))
                                END AS b,
                                AVG({y_num}) AS value,
                                s.mn AS mn,
                                s.mx AS mx
                              FROM {table_q} t
                              CROSS JOIN stats s
                              WHERE {x_num} IS NOT NULL AND {y_num} IS NOT NULL
                              GROUP BY b, s.mn, s.mx
                            )
                            SELECT b, value, mn, mx
                            FROM bucketed
                            ORDER BY b
                            """
                        ).fetchdf()

                        if df is not None and not df.empty:
                            mn = float(df['mn'].iloc[0]) if df['mn'].iloc[0] is not None else None
                            mx = float(df['mx'].iloc[0]) if df['mx'].iloc[0] is not None else None
                            if mn is not None and mx is not None:
                                width = (mx - mn) / float(bins_i) if mx != mn else 0.0
                                for _, r in df.iterrows():
                                    b = int(r.get('b') or 1)
                                    val = self._sanitize_jsonable(r.get('value'))
                                    start = mn if width == 0.0 else (mn + (b - 1) * width)
                                    end = mx if width == 0.0 else (mn + b * width)
                                    cat = f"{start:.3g}-{end:.3g}"
                                    data.append({'category': cat, 'value': val, x_column: cat, y_column: val})
                    else:
                        # Treat like categorical top-N
                        if (y_column or 'count') in ('count', 'frequency'):
                            df = conn.execute(
                                f"""
                                SELECT
                                  COALESCE(CAST({xq} AS VARCHAR), 'Unknown') AS category,
                                  COUNT(*)::BIGINT AS value
                                FROM {table_q}
                                GROUP BY 1
                                ORDER BY value DESC
                                LIMIT {top_n_i}
                                """
                            ).fetchdf()
                        else:
                            agg_fn = aggregation_n.upper()
                            y_num = f"TRY_CAST({yq} AS DOUBLE)"
                            df = conn.execute(
                                f"""
                                SELECT
                                  COALESCE(CAST({xq} AS VARCHAR), 'Unknown') AS category,
                                  {agg_fn}({y_num}) AS value
                                FROM {table_q}
                                WHERE {y_num} IS NOT NULL
                                GROUP BY 1
                                ORDER BY value DESC NULLS LAST
                                LIMIT {top_n_i}
                                """
                            ).fetchdf()

                        if df is not None and not df.empty:
                            for _, r in df.iterrows():
                                cat = self._sanitize_jsonable(r.get('category'))
                                val = self._sanitize_jsonable(r.get('value'))
                                data.append({'category': cat, 'value': val, x_column: cat, y_column or 'count': val})

                elif chart_type_n in {'line', 'area'}:
                    if not y_column or y_column in ('count', 'frequency'):
                        raise ValueError('line/area require a numeric y_column')

                    y_num = f"TRY_CAST({yq} AS DOUBLE)"

                    bucket_size = max(1, (total_rows + max_points_i - 1) // max_points_i) if total_rows > 0 else 1

                    if x_column == 'index':
                        df = conn.execute(
                            f"""
                            WITH bucketed AS (
                              SELECT
                                CAST(FLOOR((_row_id - 1) / {bucket_size}) + 1 AS BIGINT) AS bucket,
                                                                AVG({y_num}) AS value
                              FROM {table_q}
                                                            WHERE {y_num} IS NOT NULL
                              GROUP BY 1
                            )
                            SELECT CAST(bucket AS BIGINT) AS category, value
                            FROM bucketed
                            ORDER BY bucket
                            LIMIT {max_points_i}
                            """
                        ).fetchdf()
                    else:
                        df = conn.execute(
                            f"""
                            WITH ordered AS (
                              SELECT
                                {xq} AS xval,
                                                                {y_num} AS yval,
                                row_number() OVER (ORDER BY {xq}) AS rn
                              FROM {table_q}
                                                            WHERE {xq} IS NOT NULL AND {y_num} IS NOT NULL
                            ),
                            bucketed AS (
                              SELECT
                                CAST(FLOOR((rn - 1) / {bucket_size}) + 1 AS BIGINT) AS bucket,
                                MIN(CAST(xval AS VARCHAR)) AS category,
                                AVG(yval) AS value
                              FROM ordered
                              GROUP BY 1
                            )
                            SELECT category, value
                            FROM bucketed
                            ORDER BY bucket
                            LIMIT {max_points_i}
                            """
                        ).fetchdf()

                    if df is not None and not df.empty:
                        for _, r in df.iterrows():
                            cat = self._sanitize_jsonable(r.get('category'))
                            val = self._sanitize_jsonable(r.get('value'))
                            data.append({'category': cat, 'value': val, x_column: cat, y_column: val})

                elif chart_type_n in {'scatter', 'bubble'}:
                    if x_column in ('index', 'category'):
                        raise ValueError('scatter/bubble require a real x_column')
                    if not y_column or y_column in ('count', 'frequency'):
                        raise ValueError('scatter/bubble require a numeric y_column')

                    step = max(1, total_rows // max_points_i) if total_rows > 0 else 1
                    x_num = f"TRY_CAST({xq} AS DOUBLE)"
                    y_num = f"TRY_CAST({yq} AS DOUBLE)"
                    size_expr = f"TRY_CAST({zq} AS DOUBLE)" if zq else "NULL"
                    df = conn.execute(
                        f"""
                        SELECT
                          {x_num} AS x,
                          {y_num} AS y,
                          {size_expr} AS size,
                          {x_num} AS category,
                          {y_num} AS value
                        FROM {table_q}
                        WHERE {x_num} IS NOT NULL AND {y_num} IS NOT NULL
                          AND (_row_id % {step}) = 0
                        ORDER BY _row_id
                        LIMIT {max_points_i}
                        """
                    ).fetchdf()
                    if df is not None and not df.empty:
                        for _, r in df.iterrows():
                            data.append({
                                'category': self._sanitize_jsonable(r.get('category')),
                                'value': self._sanitize_jsonable(r.get('value')),
                                'x': self._sanitize_jsonable(r.get('x')),
                                'y': self._sanitize_jsonable(r.get('y')),
                                'size': self._sanitize_jsonable(r.get('size')),
                            })

                elif chart_type_n == 'histogram':
                    if x_column in ('index', 'category'):
                        raise ValueError('histogram requires a real numeric x_column')
                    if not _is_numeric_col(x_column, xq):
                        raise ValueError('histogram requires a numeric x_column')

                    x_num = f"TRY_CAST({xq} AS DOUBLE)"

                    df = conn.execute(
                        f"""
                        WITH stats AS (
                                                    SELECT MIN({x_num}) AS mn, MAX({x_num}) AS mx
                          FROM {table_q}
                                                    WHERE {x_num} IS NOT NULL
                        ),
                        binned AS (
                          SELECT
                            CASE
                              WHEN s.mn IS NULL OR s.mx IS NULL OR s.mn = s.mx THEN 1
                                                            ELSE LEAST({bins_i}, GREATEST(1, CAST(FLOOR((({x_num} - s.mn) / (s.mx - s.mn)) * {bins_i}) + 1 AS INTEGER)))
                            END AS b,
                            COUNT(*)::BIGINT AS cnt,
                            s.mn AS mn,
                            s.mx AS mx
                          FROM {table_q} t
                          CROSS JOIN stats s
                                                    WHERE {x_num} IS NOT NULL
                          GROUP BY b, s.mn, s.mx
                        )
                        SELECT b, cnt, mn, mx
                        FROM binned
                        ORDER BY b
                        """
                    ).fetchdf()
                    if df is not None and not df.empty:
                        mn = float(df['mn'].iloc[0]) if df['mn'].iloc[0] is not None else None
                        mx = float(df['mx'].iloc[0]) if df['mx'].iloc[0] is not None else None
                        if mn is not None and mx is not None:
                            width = (mx - mn) / float(bins_i) if mx != mn else 0.0
                            for _, r in df.iterrows():
                                b = int(r.get('b') or 1)
                                cnt = int(r.get('cnt') or 0)
                                start = mn if width == 0.0 else (mn + (b - 1) * width)
                                end = mx if width == 0.0 else (mn + b * width)
                                data.append({
                                    'category': f"{start:.3g}-{end:.3g}",
                                    'value': cnt,
                                    'binStart': start,
                                    'binEnd': end,
                                })

                elif chart_type_n == 'boxplot':
                    if not y_column or y_column in ('count', 'frequency'):
                        raise ValueError('boxplot requires a numeric y_column')
                    if not _is_numeric_col(y_column, yq):
                        raise ValueError('boxplot requires a numeric y_column')

                    y_num = f"TRY_CAST({yq} AS DOUBLE)"

                    if x_column in ('index', 'category'):
                        df = conn.execute(
                            f"""
                            SELECT
                                                            MIN({y_num}) AS min,
                                                            quantile_cont({y_num}, 0.25) AS q1,
                                                            quantile_cont({y_num}, 0.5) AS median,
                                                            quantile_cont({y_num}, 0.75) AS q3,
                                                            MAX({y_num}) AS max
                            FROM {table_q}
                                                        WHERE {y_num} IS NOT NULL
                            """
                        ).fetchdf()
                        if df is not None and not df.empty:
                            r = df.iloc[0].to_dict()
                            data.append({
                                'category': 'Data',
                                'value': self._sanitize_jsonable(r.get('median')),
                                'min': self._sanitize_jsonable(r.get('min')),
                                'q1': self._sanitize_jsonable(r.get('q1')),
                                'median': self._sanitize_jsonable(r.get('median')),
                                'q3': self._sanitize_jsonable(r.get('q3')),
                                'max': self._sanitize_jsonable(r.get('max')),
                            })
                    else:
                        df = conn.execute(
                            f"""
                            WITH topcats AS (
                              SELECT
                                COALESCE(CAST({xq} AS VARCHAR), 'Unknown') AS cat,
                                COUNT(*) AS n
                              FROM {table_q}
                                                            WHERE {xq} IS NOT NULL AND {y_num} IS NOT NULL
                              GROUP BY 1
                              ORDER BY n DESC
                              LIMIT {top_n_i}
                            )
                            SELECT
                              tc.cat AS category,
                                                            MIN({y_num}) AS min,
                                                            quantile_cont({y_num}, 0.25) AS q1,
                                                            quantile_cont({y_num}, 0.5) AS median,
                                                            quantile_cont({y_num}, 0.75) AS q3,
                                                            MAX({y_num}) AS max
                            FROM {table_q} t
                            JOIN topcats tc ON COALESCE(CAST(t.{xq} AS VARCHAR), 'Unknown') = tc.cat
                                                        WHERE {y_num} IS NOT NULL
                            GROUP BY 1
                            ORDER BY category
                            """
                        ).fetchdf()
                        if df is not None and not df.empty:
                            for _, r in df.iterrows():
                                data.append({
                                    'category': self._sanitize_jsonable(r.get('category')),
                                    'value': self._sanitize_jsonable(r.get('median')),
                                    'min': self._sanitize_jsonable(r.get('min')),
                                    'q1': self._sanitize_jsonable(r.get('q1')),
                                    'median': self._sanitize_jsonable(r.get('median')),
                                    'q3': self._sanitize_jsonable(r.get('q3')),
                                    'max': self._sanitize_jsonable(r.get('max')),
                                })

                return {
                    'chart_type': chart_type_n,
                    'x_column': x_column,
                    'y_column': y_column,
                    'z_column': z_column,
                    'meta': {
                        'total_rows': total_rows,
                        'top_n': top_n_i,
                        'max_points': max_points_i,
                        'bins': bins_i,
                        'aggregation': aggregation_n,
                    },
                    'data': data,
                }
            finally:
                conn.close()

        return await asyncio.to_thread(_query)

    async def table_exists(self, dataset_id: str) -> bool:
        await self.initialize()

        def _exists() -> bool:
            conn = self._connect()
            try:
                result = conn.execute(
                    "SELECT COUNT(*) FROM information_schema.tables WHERE table_name = ?",
                    [self._table_name(dataset_id).lower()],
                ).fetchone()
                return bool(result and result[0])
            finally:
                conn.close()

        return await asyncio.to_thread(_exists)

    async def store_dataframe(self, dataset_id: str, df: pd.DataFrame) -> bool:
        await self.initialize()

        async with self._lock:
            def _store() -> bool:
                try:
                    conn = self._connect()
                    table = self._quote(self._table_name(dataset_id))
                    conn.execute(f"DROP TABLE IF EXISTS {table}")
                    conn.register("tmp_df", df)
                    # Add a stable internal row id for paging/editing.
                    # SQLite tables use _row_id as an INTEGER PRIMARY KEY; we mirror that here.
                    # NOTE: _row_id starts at 1 (DuckDB row_number()) and is stable until the table is rewritten.
                    conn.execute(
                        f"CREATE TABLE {table} AS SELECT CAST(row_number() OVER () AS BIGINT) AS _row_id, * FROM tmp_df"
                    )
                    conn.unregister("tmp_df")
                    conn.close()
                    return True
                except Exception as exc:
                    logger.error("DuckDB store failed for %s: %s", dataset_id, exc)
                    return False

            return await asyncio.to_thread(_store)

    async def fetch_dataframe(self, dataset_id: str, limit: Optional[int] = None, offset: int = 0) -> pd.DataFrame:
        await self.initialize()
        table = self._quote(self._table_name(dataset_id))
        
        # Build SQL query - offset comes before limit in proper SQL
        limit_clause = f" LIMIT {int(limit)}" if limit is not None else ""
        offset_clause = f" OFFSET {int(offset)}" if offset > 0 else ""

        def _fetch() -> pd.DataFrame:
            try:
                # IMPORTANT: keep connection options consistent across the process.
                # Mixing read_only=True and default connections against the same file
                # can trigger: "Can't open a connection to same database file with a different configuration".
                conn = self._connect()
                try:
                    # Ensure a stable internal row id exists for paging/editing.
                    # Older datasets may lack _row_id because they were stored before this was added.
                    table_name = self._table_name(dataset_id)
                    cols_rows = conn.execute(
                        "SELECT column_name FROM information_schema.columns WHERE table_name = ?",
                        [table_name.lower()],
                    ).fetchall()
                    valid_cols = {r[0] for r in (cols_rows or [])}
                    if '_row_id' not in valid_cols:
                        tmp = self._quote(f"{table_name}__with_row_id")
                        src = self._quote(table_name)
                        logger.info("DuckDB dataset %s missing _row_id; rebuilding table to add it", dataset_id)
                        conn.execute(f"DROP TABLE IF EXISTS {tmp}")
                        conn.execute(f"CREATE TABLE {tmp} AS SELECT CAST(row_number() OVER () AS BIGINT) AS _row_id, * FROM {src}")
                        conn.execute(f"DROP TABLE {src}")
                        conn.execute(f"ALTER TABLE {tmp} RENAME TO {src}")

                    # Execute query with proper LIMIT/OFFSET clause order
                    query = f"SELECT * FROM {table}{limit_clause}{offset_clause}"
                    logger.debug("DuckDB query: %s", query)
                    result = conn.execute(query).fetchdf()
                    logger.debug(
                        "DuckDB returned %s rows for offset=%s",
                        (len(result) if result is not None else 0),
                        offset,
                    )
                    
                    # Return empty DataFrame if no results instead of None
                    return result if result is not None else pd.DataFrame()
                finally:
                    conn.close()
            except Exception as e:
                logger.error(f"DUCKDB ERROR for {dataset_id} with limit={limit}, offset={offset}: {e}")
                logger.error(f"Query was: SELECT * FROM {table}{limit_clause}{offset_clause}")
                import traceback
                logger.error(f"Traceback: {traceback.format_exc()}")
                # Return empty DataFrame on error instead of failing
                return pd.DataFrame()

        # Serialize file access to avoid Windows sharing violations.
        async with self._lock:
            return await asyncio.to_thread(_fetch)

    def _build_filter_where(
        self,
        col_types: Dict[str, str],
        filter_col: Optional[str],
        filter_op: Optional[str],
        filter_val: Optional[str],
        case_sensitive: bool = False,
    ) -> Tuple[str, List[Any]]:
        if not filter_col or not filter_op:
            return "", []

        col = str(filter_col)
        if col not in col_types or col == '_row_id':
            raise ValueError(f"Invalid filter column: {col}")

        op = str(filter_op)
        val = '' if filter_val is None else str(filter_val)
        qc = self._quote(col)
        col_t = (col_types.get(col) or '').upper()

        if op in ('contains', 'equals', 'startsWith', 'endsWith'):
            if any(k in col_t for k in ('CHAR', 'VARCHAR', 'TEXT')):
                left = qc if case_sensitive else f"lower({qc})"
                bound = val if case_sensitive else val.lower()

                if op == 'contains':
                    return f"WHERE {left} LIKE '%' || ? || '%'", [bound]
                if op == 'startsWith':
                    return f"WHERE {left} LIKE ? || '%'", [bound]
                if op == 'endsWith':
                    return f"WHERE {left} LIKE '%' || ?", [bound]
                return f"WHERE {left} = ?", [bound]

            if op != 'equals':
                raise ValueError(f"Filter op '{op}' is not supported for non-string column '{col}'")
            coerced = self._coerce_value_for_duckdb_type(val, col_t)
            return f"WHERE {qc} = ?", [coerced]

        if op in ('greater', 'less'):
            cmp = '>' if op == 'greater' else '<'
            if any(k in col_t for k in ('DOUBLE', 'FLOAT', 'REAL', 'DECIMAL', 'NUMERIC', 'INT', 'BIGINT', 'INTEGER', 'SMALLINT', 'TINYINT')):
                coerced = self._coerce_value_for_duckdb_type(val, col_t)
                return f"WHERE {qc} {cmp} ?", [coerced]

            try:
                fval = float(val)
            except Exception:
                raise ValueError(f"Filter value must be numeric for op '{op}'")
            return f"WHERE try_cast({qc} AS DOUBLE) {cmp} ?", [fval]

        raise ValueError(f"Invalid filter op: {op}")

    def _build_order_by(self, col_types: Dict[str, str], sort_col: Optional[str], sort_dir: Optional[str]) -> str:
        if not sort_col:
            return ""
        col = str(sort_col)
        if col not in col_types or col == '_row_id':
            raise ValueError(f"Invalid sort column: {col}")
        direction = str(sort_dir or 'asc').lower()
        if direction not in ('asc', 'desc'):
            raise ValueError("sort_dir must be 'asc' or 'desc'")
        return f"ORDER BY {self._quote(col)} {direction.upper()}"

    async def fetch_dataframe_query(
        self,
        dataset_id: str,
        limit: Optional[int] = None,
        offset: int = 0,
        filter_col: Optional[str] = None,
        filter_op: Optional[str] = None,
        filter_val: Optional[str] = None,
        filter_case_sensitive: bool = False,
        sort_col: Optional[str] = None,
        sort_dir: Optional[str] = None,
    ) -> Tuple[pd.DataFrame, int]:
        """Fetch a page with optional filter/sort and return (dataframe, total_rows_for_query)."""
        await self.initialize()

        def _fetch() -> Tuple[pd.DataFrame, int]:
            conn = self._connect()
            try:
                table_name = self._table_name(dataset_id)
                table = self._quote(table_name)

                # Ensure _row_id exists (editable invariant)
                cols_rows = conn.execute(
                    "SELECT column_name FROM information_schema.columns WHERE table_name = ?",
                    [table_name.lower()],
                ).fetchall()
                valid_cols = {r[0] for r in (cols_rows or [])}
                if '_row_id' not in valid_cols:
                    tmp = self._quote(f"{table_name}__with_row_id")
                    src = self._quote(table_name)
                    logger.info("DuckDB dataset %s missing _row_id; rebuilding table to add it", dataset_id)
                    conn.execute(f"DROP TABLE IF EXISTS {tmp}")
                    conn.execute(f"CREATE TABLE {tmp} AS SELECT CAST(row_number() OVER () AS BIGINT) AS _row_id, * FROM {src}")
                    conn.execute(f"DROP TABLE {src}")
                    conn.execute(f"ALTER TABLE {tmp} RENAME TO {src}")

                col_types = self._get_table_column_types(conn, table_name)
                if '_row_id' not in col_types:
                    raise ValueError("Dataset table is missing internal _row_id column")

                where_sql, where_params = self._build_filter_where(
                    col_types,
                    filter_col=filter_col,
                    filter_op=filter_op,
                    filter_val=filter_val,
                    case_sensitive=bool(filter_case_sensitive),
                )
                order_sql = self._build_order_by(col_types, sort_col=sort_col, sort_dir=sort_dir)

                count_q = f"SELECT COUNT(*) FROM {table} {where_sql}".strip()
                total_row = conn.execute(count_q, where_params).fetchone()
                total = int(total_row[0] or 0) if total_row else 0

                limit_clause = f" LIMIT {int(limit)}" if limit is not None else ""
                offset_clause = f" OFFSET {int(offset)}" if offset and int(offset) > 0 else ""
                q = f"SELECT * FROM {table} {where_sql} {order_sql}{limit_clause}{offset_clause}".strip()
                df = conn.execute(q, where_params).fetchdf()
                return (df if df is not None else pd.DataFrame(), total)
            finally:
                conn.close()

        # Serialize file access to avoid Windows sharing violations.
        async with self._lock:
            return await asyncio.to_thread(_fetch)

    async def apply_cell_patches(self, dataset_id: str, patches: Iterable[Dict[str, Any]]) -> int:
        """Apply cell-level updates to a dataset table.

        Patches are dicts with: {row_id: int, column: str, value: Any}

        Notes:
        - Requires the dataset table to have the internal `_row_id` column.
        - This updates DuckDB only; callers should update metadata separately if needed.
        """
        await self.initialize()

        patch_list: List[Dict[str, Any]] = [p for p in patches if p]
        if not patch_list:
            return 0

        async with self._lock:
            def _apply() -> int:
                conn = self._connect()
                try:
                    table_name = self._table_name(dataset_id)
                    table = self._quote(table_name)

                    col_types = self._get_table_column_types(conn, table_name)

                    # Validate columns once
                    cols_rows = conn.execute(
                        "SELECT column_name FROM information_schema.columns WHERE table_name = ?",
                        [table_name.lower()],
                    ).fetchall()
                    valid_cols = {r[0] for r in (cols_rows or [])}
                    if '_row_id' not in valid_cols:
                        # Legacy dataset: rebuild table to add stable _row_id
                        tmp = self._quote(f"{table_name}__with_row_id")
                        src = self._quote(table_name)
                        logger.info("DuckDB dataset %s missing _row_id; rebuilding table to add it", dataset_id)
                        conn.execute(f"DROP TABLE IF EXISTS {tmp}")
                        conn.execute(f"CREATE TABLE {tmp} AS SELECT CAST(row_number() OVER () AS BIGINT) AS _row_id, * FROM {src}")
                        conn.execute(f"DROP TABLE {src}")
                        conn.execute(f"ALTER TABLE {tmp} RENAME TO {src}")

                        cols_rows = conn.execute(
                            "SELECT column_name FROM information_schema.columns WHERE table_name = ?",
                            [table_name.lower()],
                        ).fetchall()
                        valid_cols = {r[0] for r in (cols_rows or [])}
                        if '_row_id' not in valid_cols:
                            raise ValueError("Dataset table is missing internal _row_id column")

                        col_types = self._get_table_column_types(conn, table_name)

                    # Group patches by row_id so we can do 1 UPDATE per row
                    grouped: Dict[int, List[Tuple[str, Any]]] = {}
                    for p in patch_list:
                        row_id = p.get('row_id')
                        col = p.get('column')
                        if row_id is None or col is None:
                            continue
                        try:
                            row_id_int = int(row_id)
                        except Exception:
                            continue
                        col_str = str(col)
                        if col_str == '_row_id':
                            continue
                        if col_str not in valid_cols:
                            continue
                        grouped.setdefault(row_id_int, []).append((col_str, p.get('value')))

                    applied = 0
                    for row_id_int, changes in grouped.items():
                        # Deduplicate: last write wins for a given column
                        last_by_col: Dict[str, Any] = {}
                        for col_str, value in changes:
                            last_by_col[col_str] = value
                        if not last_by_col:
                            continue

                        set_parts: List[str] = []
                        params: List[Any] = []
                        for col_str, value in last_by_col.items():
                            target_type = col_types.get(col_str)
                            try:
                                value = self._coerce_value_for_duckdb_type(value, target_type)
                            except ValueError as ve:
                                raise ValueError(
                                    f"Invalid value for column '{col_str}' (type {target_type}) at row_id={row_id_int}: {ve}"
                                )
                            set_parts.append(f"{self._quote(col_str)} = ?")
                            params.append(value)
                        params.append(row_id_int)

                        sql = f"UPDATE {table} SET {', '.join(set_parts)} WHERE _row_id = ?"
                        try:
                            conn.execute(sql, params)
                        except Exception as exc:
                            # Convert DB conversion errors to a client-readable validation error.
                            raise ValueError(str(exc))
                        applied += 1

                    return applied
                finally:
                    conn.close()

            return await asyncio.to_thread(_apply)

    def _get_table_column_types(self, conn: duckdb.DuckDBPyConnection, table_name: str) -> Dict[str, str]:
        rows = conn.execute(
            "SELECT column_name, data_type FROM information_schema.columns WHERE table_name = ?",
            [table_name.lower()],
        ).fetchall()
        return {str(r[0]): str(r[1]) for r in (rows or [])}

    def _coerce_value_for_duckdb_type(self, value: Any, duckdb_type: Optional[str]) -> Any:
        if value is None:
            return None
        t = (duckdb_type or "").upper()

        # Treat empty string as NULL for non-string types
        if isinstance(value, str) and value.strip() == "" and not ("CHAR" in t or "VARCHAR" in t or "TEXT" in t):
            return None

        if "BOOL" in t:
            if isinstance(value, bool):
                return value
            s = str(value).strip().lower()
            if s in ("true", "1", "yes", "y", "t"):
                return True
            if s in ("false", "0", "no", "n", "f"):
                return False
            raise ValueError(f"expected boolean, got {value!r}")

        if any(k in t for k in ("TINYINT", "SMALLINT", "INTEGER", "INT", "BIGINT", "UBIGINT")):
            if isinstance(value, (int,)) and not isinstance(value, bool):
                return int(value)
            try:
                return int(str(value).strip())
            except Exception:
                raise ValueError(f"expected integer, got {value!r}")

        if any(k in t for k in ("DOUBLE", "FLOAT", "REAL", "DECIMAL", "NUMERIC")):
            if isinstance(value, (int, float)) and not isinstance(value, bool):
                return float(value)
            try:
                return float(str(value).strip())
            except Exception:
                raise ValueError(f"expected number, got {value!r}")

        # Dates/timestamps: let DuckDB parse from string, but reject dict/object
        if any(k in t for k in ("DATE", "TIMESTAMP")):
            if isinstance(value, (dict, list)):
                raise ValueError(f"expected date/time string, got {type(value).__name__}")
            return str(value)

        # Strings
        if any(k in t for k in ("CHAR", "VARCHAR", "TEXT")):
            return "" if value is None else str(value)

        # Fallback: pass through
        return value

    async def get_row_count(self, dataset_id: str) -> int:
        await self.initialize()

        def _count() -> int:
            conn = self._connect()
            try:
                table = self._quote(self._table_name(dataset_id))
                r = conn.execute(f"SELECT COUNT(*) FROM {table}").fetchone()
                return int(r[0]) if r else 0
            finally:
                conn.close()

        async with self._lock:
            return await asyncio.to_thread(_count)

    async def get_visible_columns(self, dataset_id: str) -> List[str]:
        await self.initialize()

        def _cols() -> List[str]:
            conn = self._connect()
            try:
                table_name = self._table_name(dataset_id)
                rows = conn.execute(
                    "SELECT column_name FROM information_schema.columns WHERE table_name = ? ORDER BY ordinal_position",
                    [table_name.lower()],
                ).fetchall()
                cols = [str(r[0]) for r in (rows or [])]
                return [c for c in cols if c != '_row_id']
            finally:
                conn.close()

        async with self._lock:
            return await asyncio.to_thread(_cols)

    async def apply_cleaning_operations(self, dataset_id: str, operations: List[Dict[str, Any]]) -> int:
        """Apply SQL-only cleaning operations while preserving stable _row_id."""
        await self.initialize()
        if not operations:
            return 0

        async with self._lock:
            def _apply_ops() -> int:
                conn = self._connect()
                try:
                    table_name = self._table_name(dataset_id)
                    table = self._quote(table_name)
                    col_types = self._get_table_column_types(conn, table_name)
                    valid_cols = set(col_types.keys())
                    if '_row_id' not in valid_cols:
                        raise ValueError("Dataset table is missing internal _row_id column")

                    applied = 0
                    for op in operations:
                        name = op.get('op')
                        params = op.get('params') or {}

                        if name == 'drop_empty_columns':
                            threshold_pct = float(params.get('thresholdPct') or params.get('threshold_pct') or 100)
                            # Drop columns whose missing percentage >= threshold across full dataset.
                            # Strings treat '' as missing too.
                            total_row = conn.execute(f"SELECT COUNT(*) FROM {table}").fetchone()
                            total = int(total_row[0]) if total_row else 0
                            if total <= 0:
                                applied += 1
                                continue

                            to_drop: List[str] = []
                            for c, t in list(col_types.items()):
                                if c == '_row_id':
                                    continue
                                qc = self._quote(c)
                                tu = (t or '').upper()
                                if any(k in tu for k in ('CHAR', 'VARCHAR', 'TEXT')):
                                    miss_row = conn.execute(
                                        f"SELECT SUM(CASE WHEN {qc} IS NULL OR {qc} = '' THEN 1 ELSE 0 END) FROM {table}"
                                    ).fetchone()
                                else:
                                    miss_row = conn.execute(
                                        f"SELECT SUM(CASE WHEN {qc} IS NULL THEN 1 ELSE 0 END) FROM {table}"
                                    ).fetchone()
                                miss = int(miss_row[0] or 0) if miss_row else 0
                                pct = (miss / total) * 100.0
                                if pct >= threshold_pct:
                                    to_drop.append(c)

                            for c in to_drop:
                                conn.execute(f"ALTER TABLE {table} DROP COLUMN {self._quote(c)}")
                                valid_cols.discard(c)
                                col_types.pop(c, None)

                            applied += 1
                            continue

                        if name == 'drop_columns':
                            cols = params.get('columns') or []
                            for c in cols:
                                c = str(c)
                                if c == '_row_id':
                                    continue
                                if c not in valid_cols:
                                    continue
                                conn.execute(f"ALTER TABLE {table} DROP COLUMN {self._quote(c)}")
                                valid_cols.discard(c)
                                col_types.pop(c, None)
                            applied += 1
                            continue

                        if name == 'rename_columns':
                            rename_map = params.get('renameMap') or params.get('rename_map') or {}
                            if not isinstance(rename_map, dict):
                                raise ValueError('renameMap must be an object')
                            for old, new in rename_map.items():
                                old_s = str(old)
                                new_s = str(new)
                                if not new_s or old_s == '_row_id':
                                    continue
                                if old_s not in valid_cols:
                                    continue
                                if new_s in valid_cols:
                                    raise ValueError(f"target column already exists: {new_s}")
                                conn.execute(f"ALTER TABLE {table} RENAME COLUMN {self._quote(old_s)} TO {self._quote(new_s)}")
                                valid_cols.discard(old_s)
                                valid_cols.add(new_s)
                                col_types[new_s] = col_types.pop(old_s, 'VARCHAR')
                            applied += 1
                            continue

                        if name == 'fill_missing':
                            fill = params.get('fill', '')
                            cols = params.get('columns')
                            target_cols = [str(c) for c in cols] if isinstance(cols, list) else [c for c in valid_cols if c != '_row_id']
                            for c in target_cols:
                                if c == '_row_id' or c not in valid_cols:
                                    continue
                                t = (col_types.get(c) or '').upper()
                                qc = self._quote(c)
                                if any(k in t for k in ('CHAR', 'VARCHAR', 'TEXT')):
                                    conn.execute(
                                        f"UPDATE {table} SET {qc} = ? WHERE {qc} IS NULL OR {qc} = ''",
                                        [str(fill)],
                                    )
                                else:
                                    try:
                                        coerced = self._coerce_value_for_duckdb_type(fill, t)
                                    except ValueError:
                                        # Common UX case: filling with a string like "N/A".
                                        # Do not error the whole operation; leave non-string columns unchanged.
                                        continue
                                    conn.execute(
                                        f"UPDATE {table} SET {qc} = ? WHERE {qc} IS NULL",
                                        [coerced],
                                    )
                            applied += 1
                            continue

                        if name == 'standardize_strings':
                            mode = str(params.get('mode') or 'lower').lower()
                            for c, t in list(col_types.items()):
                                if c == '_row_id':
                                    continue
                                tu = (t or '').upper()
                                if not any(k in tu for k in ('CHAR', 'VARCHAR', 'TEXT')):
                                    continue
                                qc = self._quote(c)
                                if mode == 'upper':
                                    expr = f"upper(trim(regexp_replace({qc}, '\\s+', ' ', 'g')))"
                                elif mode == 'title':
                                    # DuckDB builds may not ship initcap(); use a portable "capitalize first letter".
                                    base = f"trim(regexp_replace({qc}, '\\s+', ' ', 'g'))"
                                    expr = f"CASE WHEN length({base}) = 0 THEN {base} ELSE upper(substr({base}, 1, 1)) || lower(substr({base}, 2)) END"
                                else:
                                    expr = f"lower(trim(regexp_replace({qc}, '\\s+', ' ', 'g')))"
                                conn.execute(f"UPDATE {table} SET {qc} = {expr} WHERE {qc} IS NOT NULL")
                            applied += 1
                            continue

                        if name == 'round_numbers':
                            decimals = int(params.get('decimals') or 2)
                            for c, t in list(col_types.items()):
                                if c == '_row_id':
                                    continue
                                tu = (t or '').upper()
                                if any(k in tu for k in ('DOUBLE', 'FLOAT', 'REAL', 'DECIMAL', 'NUMERIC', 'INT', 'BIGINT', 'INTEGER', 'SMALLINT', 'TINYINT')):
                                    qc = self._quote(c)
                                    conn.execute(f"UPDATE {table} SET {qc} = round({qc}, ?) WHERE {qc} IS NOT NULL", [decimals])
                            applied += 1
                            continue

                        if name == 'find_replace':
                            find_text = str(params.get('findText') or params.get('find') or '')
                            replace_text = str(params.get('replaceText') or params.get('replace') or '')
                            if not find_text:
                                continue
                            match_case = bool(params.get('matchCase') or False)
                            col = params.get('column') or params.get('col')
                            cols = [str(col)] if col else [c for c, t in col_types.items() if c != '_row_id' and any(k in (t or '').upper() for k in ('CHAR','VARCHAR','TEXT'))]
                            for c in cols:
                                if c not in valid_cols or c == '_row_id':
                                    continue
                                tu = (col_types.get(c) or '').upper()
                                if not any(k in tu for k in ('CHAR','VARCHAR','TEXT')):
                                    continue
                                qc = self._quote(c)
                                if match_case:
                                    conn.execute(f"UPDATE {table} SET {qc} = replace({qc}, ?, ?) WHERE {qc} IS NOT NULL", [find_text, replace_text])
                                else:
                                    # Case-insensitive global replace
                                    conn.execute(
                                        f"UPDATE {table} SET {qc} = regexp_replace({qc}, '(?i)' || ?, ?, 'g') WHERE {qc} IS NOT NULL",
                                        [find_text, replace_text],
                                    )
                            applied += 1
                            continue

                        if name == 'cast_columns':
                            edits = params.get('typeEdits') or params.get('type_edits') or {}
                            if not isinstance(edits, dict):
                                raise ValueError('typeEdits must be an object')
                            for c, t in edits.items():
                                c = str(c)
                                if c == '_row_id' or c not in valid_cols:
                                    continue
                                tgt = str(t).lower()
                                if tgt == 'number':
                                    duck_t = 'DOUBLE'
                                elif tgt == 'boolean':
                                    duck_t = 'BOOLEAN'
                                elif tgt == 'date':
                                    duck_t = 'TIMESTAMP'
                                else:
                                    duck_t = 'VARCHAR'
                                qc = self._quote(c)
                                conn.execute(
                                    f"ALTER TABLE {table} ALTER COLUMN {qc} SET DATA TYPE {duck_t} USING try_cast({qc} AS {duck_t})"
                                )
                                col_types[c] = duck_t
                            applied += 1
                            continue

                        if name == 'auto_cast_numeric_like':
                            threshold = float(params.get('threshold') or 0.8)
                            # For string columns with >= threshold numeric-like values, cast to DOUBLE.
                            for c, t in list(col_types.items()):
                                if c == '_row_id':
                                    continue
                                tu = (t or '').upper()
                                if not any(k in tu for k in ('CHAR', 'VARCHAR', 'TEXT')):
                                    continue
                                qc = self._quote(c)
                                ratio_row = conn.execute(
                                    f"SELECT CASE WHEN COUNT(*) = 0 THEN 0 ELSE SUM(CASE WHEN try_cast({qc} AS DOUBLE) IS NOT NULL THEN 1 ELSE 0 END) * 1.0 / COUNT(*) END FROM {table} WHERE {qc} IS NOT NULL AND {qc} <> ''"
                                ).fetchone()
                                ratio = float(ratio_row[0] or 0.0) if ratio_row else 0.0
                                if ratio >= threshold:
                                    conn.execute(
                                        f"ALTER TABLE {table} ALTER COLUMN {qc} SET DATA TYPE DOUBLE USING try_cast({qc} AS DOUBLE)"
                                    )
                                    col_types[c] = 'DOUBLE'
                            applied += 1
                            continue

                        if name == 'drop_duplicates':
                            keys = params.get('keys') or []
                            keys = [str(k) for k in keys if k and str(k) in valid_cols and str(k) != '_row_id']
                            if not keys:
                                continue
                            parts = ', '.join([self._quote(k) for k in keys])
                            conn.execute(
                                f"DELETE FROM {table} USING (SELECT _row_id FROM (SELECT _row_id, row_number() OVER (PARTITION BY {parts} ORDER BY _row_id) AS rn FROM {table}) t WHERE rn > 1) d WHERE {table}._row_id = d._row_id"
                            )
                            applied += 1
                            continue

                        if name == 'split_column':
                            src_col = str(params.get('column') or '')
                            delim = str(params.get('delimiter') or ',')
                            prefix = str(params.get('prefix') or 'part')
                            if not src_col or src_col not in valid_cols:
                                continue
                            # Determine max parts if not supplied
                            parts_count = params.get('partsCount')
                            if parts_count is None:
                                qc = self._quote(src_col)
                                r = conn.execute(
                                    f"SELECT max(array_length(string_split(COALESCE({qc}, ''), ?))) FROM {table}",
                                    [delim],
                                ).fetchone()
                                parts_count = int(r[0] or 0) if r else 0
                            parts_count = int(parts_count or 0)
                            if parts_count <= 0:
                                continue
                            for i in range(parts_count):
                                new_col = f"{prefix}_{i+1}"
                                if new_col in valid_cols:
                                    continue
                                conn.execute(f"ALTER TABLE {table} ADD COLUMN {self._quote(new_col)} VARCHAR")
                                valid_cols.add(new_col)
                                col_types[new_col] = 'VARCHAR'
                                qc_new = self._quote(new_col)
                                qc_src = self._quote(src_col)
                                conn.execute(
                                    f"UPDATE {table} SET {qc_new} = trim(split_part(COALESCE({qc_src}, ''), ?, {i+1}))",
                                    [delim],
                                )
                            applied += 1
                            continue

                        if name == 'remove_outliers_iqr':
                            col = str(params.get('column') or '')
                            factor = float(params.get('iqr_factor') or params.get('iqrFactor') or 1.5)
                            if not col or col not in valid_cols or col == '_row_id':
                                continue
                            qc = self._quote(col)
                            # Compute bounds and delete rows outside
                            bounds = conn.execute(
                                f"SELECT quantile_cont({qc}, 0.25), quantile_cont({qc}, 0.75) FROM {table} WHERE {qc} IS NOT NULL"
                            ).fetchone()
                            if not bounds or bounds[0] is None or bounds[1] is None:
                                continue
                            q1, q3 = float(bounds[0]), float(bounds[1])
                            iqr = q3 - q1
                            lo = q1 - factor * iqr
                            hi = q3 + factor * iqr
                            conn.execute(
                                f"DELETE FROM {table} WHERE {qc} IS NOT NULL AND ({qc} < ? OR {qc} > ?)",
                                [lo, hi],
                            )
                            applied += 1
                            continue

                        raise ValueError(f"Unsupported cleaning op: {name}")

                    return applied
                finally:
                    conn.close()

            return await asyncio.to_thread(_apply_ops)

    async def query_with_filters(self, dataset_id: str, filters: Dict[str, Any]) -> pd.DataFrame:
        await self.initialize()
        table = self._quote(self._table_name(dataset_id))
        where_clauses: List[str] = []
        params: List[Any] = []

        for column, config in filters.items():
            col = self._quote(column)
            if isinstance(config, dict):
                if "min" in config and "max" in config:
                    where_clauses.append(f"{col} BETWEEN ? AND ?")
                    params.extend([config["min"], config["max"]])
                elif "values" in config and isinstance(config["values"], Sequence):
                    values = list(config["values"])
                    if values:
                        placeholders = ",".join(["?"] * len(values))
                        where_clauses.append(f"{col} IN ({placeholders})")
                        params.extend(values)
            else:
                where_clauses.append(f"{col} = ?")
                params.append(config)

        where_sql = f" WHERE {' AND '.join(where_clauses)}" if where_clauses else ""

        def _query() -> pd.DataFrame:
            conn = self._connect()
            try:
                return conn.execute(f"SELECT * FROM {table}{where_sql}", params).fetchdf()
            finally:
                conn.close()

        async with self._lock:
            return await asyncio.to_thread(_query)

    async def column_statistics(self, dataset_id: str, column_name: str) -> Optional[Dict[str, Any]]:
        await self.initialize()
        table = self._quote(self._table_name(dataset_id))
        column = self._quote(column_name)

        stats_sql = f"""
            SELECT
                COUNT(*) AS total_count,
                COUNT({column}) AS non_null_count,
                COUNT(DISTINCT {column}) AS unique_count,
                MIN({column}) AS min_value,
                MAX({column}) AS max_value,
                AVG({column}) AS mean_value,
                STDDEV_POP({column}) AS std_value
            FROM {table}
        """

        def _fetch_stats() -> Optional[Dict[str, Any]]:
            conn = self._connect()
            try:
                row = conn.execute(stats_sql).fetchone()
                if row is None:
                    return None
                stats = {
                    "total_count": row[0],
                    "non_null_count": row[1],
                    "unique_count": row[2],
                    "min_value": row[3],
                    "max_value": row[4],
                    "mean_value": row[5],
                    "std_value": row[6],
                }
                median_row = conn.execute(
                    f"SELECT median({column}) FROM {table} WHERE {column} IS NOT NULL"
                ).fetchone()
                stats["median_value"] = median_row[0] if median_row else None
                freq_rows = conn.execute(
                    f"SELECT {column} AS value, COUNT(*) AS frequency FROM {table}"
                    f" WHERE {column} IS NOT NULL GROUP BY {column} ORDER BY frequency DESC LIMIT 10"
                ).fetchall()
                stats["top_values"] = [dict(zip(["value", "frequency"], r)) for r in freq_rows]
                return stats
            finally:
                conn.close()

        return await asyncio.to_thread(_fetch_stats)

    async def add_row(self, dataset_id: str, row_data: Dict[str, Any]) -> int:
        """Add a new row to the dataset. Returns the new row_id."""
        await self.initialize()

        async with self._lock:
            def _add() -> int:
                conn = self._connect()
                try:
                    table_name = self._table_name(dataset_id)
                    table = self._quote(table_name)

                    # Get column info
                    cols_rows = conn.execute(
                        "SELECT column_name FROM information_schema.columns WHERE table_name = ? AND column_name != '_row_id'",
                        [table_name.lower()],
                    ).fetchall()
                    valid_cols = [r[0] for r in (cols_rows or [])]

                    # Get next row_id
                    max_row_id_result = conn.execute(f"SELECT MAX(_row_id) FROM {table}").fetchone()
                    next_row_id = (max_row_id_result[0] or 0) + 1

                    # Prepare insert data
                    insert_cols = ['_row_id'] + valid_cols
                    insert_values = [next_row_id]

                    col_types = self._get_table_column_types(conn, table_name)

                    for col in valid_cols:
                        value = row_data.get(col)
                        target_type = col_types.get(col)
                        try:
                            coerced_value = self._coerce_value_for_duckdb_type(value, target_type)
                        except ValueError:
                            coerced_value = None
                        insert_values.append(coerced_value)

                    # Build INSERT statement
                    placeholders = ', '.join(['?' for _ in insert_cols])
                    col_list = ', '.join([self._quote(c) for c in insert_cols])
                    sql = f"INSERT INTO {table} ({col_list}) VALUES ({placeholders})"

                    conn.execute(sql, insert_values)
                    return next_row_id

                finally:
                    conn.close()

            return await asyncio.to_thread(_add)

    async def delete_row(self, dataset_id: str, row_id: int) -> bool:
        """Delete a row by row_id. Returns True if row was deleted."""
        await self.initialize()

        async with self._lock:
            def _delete() -> bool:
                conn = self._connect()
                try:
                    table_name = self._table_name(dataset_id)
                    table = self._quote(table_name)

                    result = conn.execute(f"DELETE FROM {table} WHERE _row_id = ?", [row_id])
                    return result.rowcount > 0

                finally:
                    conn.close()

            return await asyncio.to_thread(_delete)

    async def add_column(self, dataset_id: str, column_name: str, column_type: str = "VARCHAR") -> bool:
        """Add a new column to the dataset."""
        await self.initialize()

        async with self._lock:
            def _add_col() -> bool:
                conn = self._connect()
                try:
                    table_name = self._table_name(dataset_id)
                    table = self._quote(table_name)

                    # Validate column name
                    if not column_name or column_name == '_row_id':
                        raise ValueError("Invalid column name")

                    # Check if column already exists
                    cols_rows = conn.execute(
                        "SELECT column_name FROM information_schema.columns WHERE table_name = ?",
                        [table_name.lower()],
                    ).fetchall()
                    existing_cols = {r[0] for r in (cols_rows or [])}
                    
                    if column_name in existing_cols:
                        raise ValueError(f"Column '{column_name}' already exists")

                    # Add column
                    sql = f"ALTER TABLE {table} ADD COLUMN {self._quote(column_name)} {column_type}"
                    conn.execute(sql)
                    return True

                finally:
                    conn.close()

            return await asyncio.to_thread(_add_col)

    async def delete_column(self, dataset_id: str, column_name: str) -> bool:
        """Delete a column from the dataset."""
        await self.initialize()

        async with self._lock:
            def _delete_col() -> bool:
                conn = self._connect()
                try:
                    table_name = self._table_name(dataset_id)
                    table = self._quote(table_name)

                    # Prevent deleting _row_id
                    if column_name == '_row_id':
                        raise ValueError("Cannot delete internal _row_id column")

                    # Check if column exists
                    cols_rows = conn.execute(
                        "SELECT column_name FROM information_schema.columns WHERE table_name = ?",
                        [table_name.lower()],
                    ).fetchall()
                    existing_cols = {r[0] for r in (cols_rows or [])}
                    
                    if column_name not in existing_cols:
                        raise ValueError(f"Column '{column_name}' does not exist")

                    # Drop column
                    sql = f"ALTER TABLE {table} DROP COLUMN {self._quote(column_name)}"
                    conn.execute(sql)
                    return True

                finally:
                    conn.close()

            return await asyncio.to_thread(_delete_col)

    async def optimize(self) -> None:
        await self.initialize()

        def _optimize() -> None:
            conn = self._connect()
            conn.execute("VACUUM")
            conn.close()

        async with self._lock:
            await asyncio.to_thread(_optimize)

    async def get_existing_tables(self) -> List[str]:
        """Get list of all tables in DuckDB that match dataset pattern"""
        await self.initialize()

        def _get_tables() -> List[str]:
            conn = self._connect()
            try:
                result = conn.execute(
                    "SELECT table_name FROM information_schema.tables WHERE table_schema='main'"
                ).fetchall()
                return [row[0] for row in result]
            finally:
                conn.close()

        async with self._lock:
            return await asyncio.to_thread(_get_tables)


duckdb_service = DuckDBService()
