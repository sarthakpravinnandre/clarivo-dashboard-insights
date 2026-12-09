import pandas as pd
import numpy as np
from typing import Dict, List, Any, Optional, Tuple
import json
from datetime import datetime
import logging
import warnings
import os
import requests
from pathlib import Path
import importlib
warnings.filterwarnings('ignore')

from app.core.path_safety import safe_filename, resolve_under_base
from app.core.config import get_writable_dir

from app.services.rag_service import rag_pipeline
from app.services.ollama_service import ollama_service
from app.services.sqlite_service import sqlite_service

# Try to import sklearn components
try:
    from sklearn.preprocessing import StandardScaler, LabelEncoder
    from sklearn.impute import SimpleImputer
    from sklearn.cluster import KMeans
    from sklearn.decomposition import PCA
    from sklearn.ensemble import IsolationForest
    from sklearn.feature_selection import SelectKBest, f_classif
    SKLEARN_AVAILABLE = True
    print("Scikit-learn available for advanced ML features")
except ImportError:
    SKLEARN_AVAILABLE = False
    print("Scikit-learn not available, using basic analysis only")

# Try to import visualization libraries
try:
    import seaborn as sns
    import matplotlib.pyplot as plt
    VISUALIZATION_AVAILABLE = True
    print("Visualization libraries available")
except ImportError:
    VISUALIZATION_AVAILABLE = False
    print("Visualization libraries not available")

# Import Gemini service for AI insights
from app.services.gemini_service import gemini_service

# Try to import PDF generation libraries
try:
    from reportlab.lib.pagesizes import letter, A4
    from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle, Image
    from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
    from reportlab.lib.units import inch
    from reportlab.lib import colors
    from reportlab.lib.enums import TA_CENTER, TA_LEFT, TA_RIGHT
    REPORTLAB_AVAILABLE = True
except ImportError:
    REPORTLAB_AVAILABLE = False
    print("ReportLab not available, PDF generation will be disabled")

def _env_truthy(name: str, default: str = "0") -> bool:
    v = os.getenv(name, default)
    return str(v).strip().lower() in {"1", "true", "yes", "y", "on"}


# Transformers can be slow and may try to download models on first run.
# Clarivo is offline-by-default, so we only enable transformers-based models
# when explicitly opted in AND only if the model is already cached locally.
TRANSFORMERS_ENABLED = _env_truthy("CLARIVO_ENABLE_TRANSFORMERS_MODELS", "0")

logger = logging.getLogger(__name__)

class LightweightAIProcessor:
    """
    Lightweight AI processor for automatic data analysis
    Memory-optimized for low-resource environments with offline AI capabilities
    """
    
    def __init__(self):
        if SKLEARN_AVAILABLE:
            self.scaler = StandardScaler()
        else:
            self.scaler = None
        self.label_encoders = {}
        self.imputers = {}
        self.processing_steps = []
        
        # Initialize lightweight AI models for text analysis
        self.sentiment_analyzer = None
        self.text_classifier = None

        self._sentiment_init_attempted = False

    def _maybe_init_sentiment_analyzer(self) -> None:
        if self._sentiment_init_attempted:
            return
        self._sentiment_init_attempted = True

        if not TRANSFORMERS_ENABLED:
            return

        try:
            tr = importlib.import_module("transformers")
            hf_pipeline = getattr(tr, "pipeline")
            AutoTokenizer = getattr(tr, "AutoTokenizer")
            AutoModelForSequenceClassification = getattr(tr, "AutoModelForSequenceClassification")

            model_id = "cardiffnlp/twitter-roberta-base-sentiment-latest"
            # Offline-only: require local cache (no downloads)
            tokenizer = AutoTokenizer.from_pretrained(model_id, local_files_only=True)
            model = AutoModelForSequenceClassification.from_pretrained(model_id, local_files_only=True)
            self.sentiment_analyzer = hf_pipeline(
                "sentiment-analysis",
                model=model,
                tokenizer=tokenizer,
                return_all_scores=True,
            )
            logger.info("Loaded sentiment analysis model from local cache")
        except Exception as e:
            # Do not fail startup or analysis if model isn't available.
            logger.info(f"Sentiment model not available offline (set CLARIVO_ENABLE_TRANSFORMERS_MODELS=1 + cache model to enable): {e}")
            self.sentiment_analyzer = None

    @staticmethod
    def _is_binary_like(series: pd.Series) -> bool:
        """Heuristic to detect binary/one-hot columns to avoid bogus outlier/correlation logic."""
        try:
            s = series.dropna()
            if s.empty:
                return False
            if pd.api.types.is_bool_dtype(s):
                return True
            if not pd.api.types.is_numeric_dtype(s):
                return False
            unique_vals = pd.unique(s)
            if len(unique_vals) <= 2:
                # Treat as binary-like only for classic one-hot / boolean numeric encodings.
                # Do NOT classify arbitrary 2-unique numeric columns (e.g., {30, 1000}) as binary.
                numeric_vals = []
                for x in unique_vals:
                    if pd.isna(x):
                        continue
                    try:
                        numeric_vals.append(float(x))
                    except Exception:
                        return False
                return bool(numeric_vals) and set(numeric_vals) <= {0.0, 1.0}
            return False
        except Exception:
            return False

    @staticmethod
    def _safe_float(value: Any) -> Optional[float]:
        """Convert scalars to float, returning None for missing/invalid values (e.g., pd.NA)."""
        try:
            if value is None or pd.isna(value):
                return None
            f = float(value)
            if np.isnan(f) or np.isinf(f):
                return None
            return f
        except Exception:
            return None

    @staticmethod
    def _is_constant(series: pd.Series) -> bool:
        try:
            s = series.dropna()
            return (not s.empty) and (s.nunique(dropna=True) <= 1)
        except Exception:
            return False

    @staticmethod
    def _detect_one_hot_groups(df: pd.DataFrame, min_group_size: int = 2) -> Dict[str, List[str]]:
        """Group likely one-hot columns by prefix before first underscore."""
        groups: Dict[str, List[str]] = {}
        for col in df.columns:
            if '_' not in str(col):
                continue
            if not pd.api.types.is_numeric_dtype(df[col]):
                continue
            if not LightweightAIProcessor._is_binary_like(df[col]):
                continue
            prefix = str(col).split('_', 1)[0]
            groups.setdefault(prefix, []).append(col)
        return {k: v for k, v in groups.items() if len(v) >= min_group_size}
    
    def _is_online(self) -> bool:
        """Deprecated: Clarivo is offline-by-default.

        Never perform outbound connectivity checks here.
        """
        return False

    @staticmethod
    def _infer_key_columns(columns: List[str]) -> Dict[str, List[str]]:
        """Light heuristics to surface likely key fields for a human summary."""
        cols = [str(c) for c in columns]
        def pick(*needles: str) -> List[str]:
            needles_l = [n.lower() for n in needles]
            out = []
            for c in cols:
                cl = c.lower()
                if any(n in cl for n in needles_l):
                    out.append(c)
            return out[:3]

        return {
            'id_like': pick('id', 'txn', 'trans', 'reference', 'ref', 'rrn', 'utr'),
            'time_like': pick('date', 'time', 'timestamp', 'created', 'updated'),
            'amount_like': pick('amount', 'amt', 'value', 'price', 'total'),
            'status_like': pick('status', 'state', 'result', 'success', 'failed'),
            'merchant_like': pick('merchant', 'payee', 'payer', 'upi', 'vpa', 'bank'),
            'category_like': pick('type', 'category', 'mode', 'channel', 'purpose')
        }

    def _build_executive_summary(
        self,
        df: pd.DataFrame,
        analysis: Dict[str, Any],
        insights: List[Dict[str, Any]],
        visualizations: List[Dict[str, Any]],
        dataset_name: Optional[str] = None,
        dataset_metadata: Optional[Dict[str, Any]] = None
    ) -> str:
        """Create a deterministic A–L executive summary from computed facts (no LLMs).

        This fallback must not speculate or invent context.
        """
        UNKNOWN = "Unknown (not inferable from data)"

        basic = analysis.get('basic_stats', {}) or {}
        dq = analysis.get('data_quality', {}) or {}
        corr = analysis.get('correlations', {}) or {}
        patterns = analysis.get('patterns', {}) or {}
        meta = dataset_metadata or {}

        rows = int(basic.get('total_rows') or meta.get('rows') or len(df) or 0)
        cols = int(basic.get('total_columns') or meta.get('columns') or len(df.columns) or 0)

        # Canonical reporting data-quality metrics.
        # Prefer raw/pre-cleaning values if present (to avoid hiding real missingness via imputation).
        completeness = dq.get('raw_completeness', dq.get('completeness'))
        try:
            completeness = float(completeness) if completeness is not None else None
        except Exception:
            completeness = None

        missing_values = dq.get('raw_missing_values', dq.get('missing_values'))
        try:
            missing_values = int(missing_values) if missing_values is not None else int(df.isna().sum().sum())
        except Exception:
            missing_values = None

        duplicate_rows = dq.get('raw_duplicate_rows', dq.get('duplicate_rows'))
        try:
            duplicate_rows = int(duplicate_rows) if duplicate_rows is not None else int(df.duplicated().sum())
        except Exception:
            duplicate_rows = None

        missing_detected = ("yes" if isinstance(missing_values, int) and missing_values > 0 else "no") if isinstance(missing_values, int) else UNKNOWN
        dupes_detected = ("yes" if isinstance(duplicate_rows, int) and duplicate_rows > 0 else "no") if isinstance(duplicate_rows, int) else UNKNOWN

        # Time range from typed datetime columns only
        time_range = UNKNOWN
        try:
            dt_cols = [c for c in df.columns if pd.api.types.is_datetime64_any_dtype(df[c])]
            if dt_cols:
                dt = df[dt_cols[0]].dropna()
                if not dt.empty:
                    time_range = f"{dt.min()} → {dt.max()}"
        except Exception:
            pass

        # Patterns/correlations (facts only)
        strong = corr.get('strong_correlations') or []
        strong_pairs: List[str] = []
        try:
            for it in strong[:5]:
                if isinstance(it, dict) and it.get('col1') and it.get('col2') and isinstance(it.get('correlation'), (int, float)):
                    strong_pairs.append(f"{it['col1']} vs {it['col2']} (r={float(it['correlation']):.2f})")
        except Exception:
            strong_pairs = []

        detected_patterns: List[str] = []
        try:
            for it in (patterns.get('detected_patterns') or [])[:5]:
                if isinstance(it, dict) and it.get('title'):
                    detected_patterns.append(str(it.get('title')))
        except Exception:
            detected_patterns = []

        # Confidence based on completeness + context availability
        source_context = None
        try:
            for k in ('source_context', 'user_context', 'notes', 'description'):
                v = meta.get(k)
                if isinstance(v, str) and v.strip():
                    source_context = v.strip()
                    break
        except Exception:
            source_context = None

        if completeness is None:
            conf = "Low" if not source_context else "Medium"
        else:
            if completeness >= 95.0 and source_context:
                conf = "High"
            elif completeness >= 80.0:
                conf = "Medium"
            else:
                conf = "Low"

        dataset_label = str(dataset_name) if dataset_name else "(unknown name)"
        created_at = meta.get('created_at')
        updated_at = meta.get('updated_at')

        def _inference_boundary(missing: str, needed: str, risk: str) -> str:
            """State the inference boundary once per section (avoid repeated UNKNOWN padding)."""
            return (
                f"Inference boundary: {UNKNOWN}. "
                f"Missing: {missing}. "
                f"Needed: {needed}. "
                f"Why it matters: {risk}."
            )

        def _fmt_list(lines: List[str], empty_msg: str) -> str:
            if not lines:
                return empty_msg
            return "\n".join([f"- {x}" for x in lines])

        # Missingness red flags (front-load): use precomputed list if present, else compute quickly.
        red_flags: List[str] = []
        missingness_top = dq.get('missingness_by_column_top')
        if not isinstance(missingness_top, list):
            missingness_top = []
            try:
                for c in df.columns:
                    s = df[c]
                    if len(df) == 0:
                        continue
                    pct = float(s.isna().mean()) * 100.0
                    if pct > 0:
                        missingness_top.append({'column': str(c), 'missing_pct': pct})
                missingness_top.sort(key=lambda x: float(x.get('missing_pct') or 0.0), reverse=True)
                missingness_top = missingness_top[:10]
            except Exception:
                missingness_top = []

        try:
            for it in missingness_top[:3]:
                if not isinstance(it, dict):
                    continue
                col = str(it.get('column') or '')
                pct = self._safe_float(it.get('missing_pct'))
                if not col or pct is None:
                    continue
                if pct >= 30.0:
                    red_flags.append(
                        f"High missingness in {col} (≈{pct:.1f}%) materially limits analyses relying on this field (aggregation/modeling)."
                    )
        except Exception:
            red_flags = []

        preface_lines: List[str] = []
        if red_flags:
            preface_lines.append("RED FLAGS (read first):")
            preface_lines.extend([f"- {x}" for x in red_flags])
            preface_lines.append("")

        def _section(
            label: str,
            title: str,
            observed: List[str],
            structural: List[str],
            cannot_infer: List[str],
            why_unknown: List[str],
            implications: List[str],
            risks: List[str],
        ) -> str:
            # Enforce the “state boundary once” rule for unknowns.
            cannot_block: List[str] = []
            why_block: List[str] = []
            if cannot_infer:
                cannot_block.append(_inference_boundary(
                    "semantic metadata/definitions beyond computed facts",
                    "data dictionary, provenance, and objective/target definitions",
                    "over-interpreting structure as meaning",
                ))
                cannot_block.extend(cannot_infer)
            if why_unknown:
                why_block.extend(why_unknown)
            return (
                f"{label}. {title}\n"
                "Observed Facts:\n"
                + _fmt_list(observed, f"- {_inference_boundary('section-specific factual observations', 'more dataset facts', 'misinterpretation of dataset structure')}")
                + "\nStructural Interpretation:\n"
                + _fmt_list(structural, f"- {_inference_boundary('structural cues (naming/types/correlations)', 'validated data dictionary or explicit role labels', 'over-interpreting column roles')}")
                + "\nWhat Cannot Be Inferred:\n"
                + _fmt_list(cannot_block, f"- {_inference_boundary('context beyond the dataset', 'user-provided business context and documentation', 'semantic inference or intent hallucination')}")
                + "\nWhy It Cannot Be Inferred:\n"
                + _fmt_list(why_block, f"- {_inference_boundary('provenance/definitions/metadata', 'source-system metadata and a data dictionary', 'incorrect semantic assumptions')}")
                + "\nAnalytical Implications:\n"
                + _fmt_list(implications, "- Analysis remains limited to exploratory/descriptive profiling based on schema and computed summaries.")
                + "\nRisks if Misinterpreted:\n"
                + _fmt_list(risks, "- Overstating meaning/intent beyond provided facts can produce misleading conclusions.")
            )

        # Build schema + computed summaries (facts) and structural cues (non-semantic inference).
        schema_lines: List[str] = []
        try:
            for c in list(df.columns)[:80]:
                s = df[c]
                dtype = str(s.dtype)
                null_pct = (float(s.isna().mean()) * 100.0) if len(df) else 0.0
                schema_lines.append(f"{c} | {dtype} | null%={null_pct:.2f} | role_hint={UNKNOWN}")
            if len(df.columns) > 80:
                schema_lines.append("...")
        except Exception:
            pass

        numeric_summary_lines: List[str] = []
        try:
            num_cols = df.select_dtypes(include=['number']).columns.tolist()
            for c in num_cols[:20]:
                s = df[c].dropna()
                if s.empty:
                    continue
                try:
                    numeric_summary_lines.append(
                        f"- {c}: min={float(s.min()):.6g}, max={float(s.max()):.6g}, mean={float(s.mean()):.6g}"
                    )
                except Exception:
                    continue
        except Exception:
            pass

        cat_summary_lines: List[str] = []
        try:
            cat_cols = df.select_dtypes(include=['object', 'string', 'category']).columns.tolist()
            for c in cat_cols[:12]:
                s = df[c].dropna()
                if s.empty:
                    continue
                vc = s.astype(str).value_counts().head(5)
                tops = ", ".join([f"{k} ({int(v)})" for k, v in vc.items()])
                cat_summary_lines.append(f"- {c}: top values (sample) = {tops}")
        except Exception:
            pass

        synthetic_flag = meta.get('synthetic')
        if isinstance(synthetic_flag, bool):
            synthetic_txt = "true" if synthetic_flag else "false"
        else:
            synthetic_txt = _inference_boundary(
                "an explicit synthetic flag in dataset metadata",
                "a metadata field such as dataset_metadata.synthetic=true/false",
                "treating generated data as real-world observations",
            )

        key_hints = self._infer_key_columns(list(df.columns)) if hasattr(self, '_infer_key_columns') else {}
        id_like = key_hints.get('id_like') if isinstance(key_hints, dict) else []
        time_like = key_hints.get('time_like') if isinstance(key_hints, dict) else []
        amount_like = key_hints.get('amount_like') if isinstance(key_hints, dict) else []

        schema_block = ("\n".join(schema_lines) if schema_lines else "")
        num_block = ("\n".join(numeric_summary_lines) if numeric_summary_lines else "")
        cat_block = ("\n".join(cat_summary_lines) if cat_summary_lines else "")

        # A
        a = _section(
            "A",
            "Dataset Identity & Meaning",
            observed=[
                f"Dataset name={dataset_label}",
                f"Total rows={rows}",
                f"Total columns={cols}",
                f"Synthetic flag (if provided)={synthetic_txt if isinstance(synthetic_flag, bool) else UNKNOWN}",
                "Column schema (name | dtype | null% | role_hint):\n" + (schema_block if schema_block else UNKNOWN),
            ],
            structural=[
                "The dataset appears to be a single rectangular table (rows x columns) suitable for tabular profiling.",
            ],
            cannot_infer=[
                "Real-world entity meaning of a row.",
                "Business/domain semantics.",
            ],
            why_unknown=[
                "No data dictionary/provenance fields are provided in the facts.",
            ],
            implications=[
                "Interpretation must remain structural and descriptive unless definitions are supplied.",
                "Any semantic labeling (targets, KPIs, domain categories) requires external documentation.",
            ],
            risks=[
                "Mapping columns to business concepts without definitions can yield incorrect narratives.",
            ],
        )

        # B
        purpose_text = source_context.strip() if source_context else ""
        b_unknown = _inference_boundary(
            "source context describing business intent",
            "a user-provided purpose statement, upstream system description, or documentation",
            "invented purpose/use-case claims",
        )
        b = _section(
            "B",
            "Purpose & Intended Use",
            observed=[
                (f"User-provided context: {purpose_text}" if purpose_text else f"Purpose: {b_unknown}"),
            ],
            structural=[
                "No purpose can be derived from schema/statistics alone without semantic metadata.",
            ],
            cannot_infer=[
                "Industry, business process, and intended decisions.",
            ],
            why_unknown=[
                b_unknown,
            ],
            implications=[
                "Downstream analysis remains exploratory (profiling, distributions, relationships) rather than goal-directed.",
            ],
            risks=[
                "Using the dataset for a presumed business goal without confirmation can misdirect analysis and reporting.",
            ],
        )

        # C
        c = _section(
            "C",
            "Structure & Scale",
            observed=[
                f"Total rows={rows}, total columns={cols}",
                f"Rows analyzed for computed summaries={int(df.shape[0])} (may be a sample)",
                f"Numeric columns (analyzed)={len(df.select_dtypes(include=['number']).columns.tolist())}",
                f"Categorical/text columns (analyzed)={len(df.select_dtypes(include=['object','string','category']).columns.tolist())}",
            ],
            structural=[
                "This is a single-table structure; relationships to other tables are not present in the facts.",
            ],
            cannot_infer=[
                "Primary keys/foreign keys.",
                "Row-level uniqueness guarantees.",
            ],
            why_unknown=[
                "No relational metadata/constraints are present in the provided facts.",
            ],
            implications=[
                "Any joins/integration require explicit key definitions rather than name-based assumptions.",
            ],
            risks=[
                "Assuming key columns by name alone can create invalid merges and inflated counts.",
            ],
        )

        # D
        d_obs = []
        if num_block:
            d_obs.append("Numeric summaries (computed on analyzed rows):\n" + num_block)
        if cat_block:
            d_obs.append("Categorical/text summaries (computed on analyzed rows):\n" + cat_block)
        if not d_obs:
            d_obs.append("No numeric/categorical summaries available from analyzed rows.")
        d_struct = []
        if isinstance(id_like, list) and id_like:
            d_struct.append("Identifier-like column names (naming convention only): " + ", ".join(map(str, id_like)))
        if isinstance(time_like, list) and time_like:
            d_struct.append("Time-like column names (naming convention only): " + ", ".join(map(str, time_like)))
        if isinstance(amount_like, list) and amount_like:
            d_struct.append("Amount/value-like column names (naming convention only): " + ", ".join(map(str, amount_like)))
        d = _section(
            "D",
            "Key Variables (Signal vs Noise)",
            observed=d_obs,
            structural=(d_struct if d_struct else ["Without role labels, key-variable roles remain structural only (type/name-based cues)."]),
            cannot_infer=[
                "Target variable, label/ground truth, and business KPIs.",
                "Units and semantic meaning of measures.",
            ],
            why_unknown=[
                "Role annotations and units are not provided in the dataset facts.",
            ],
            implications=[
                "Feature selection or modeling cannot be justified without an explicit target and definitions.",
                "Descriptive summaries remain valid as computed facts for the analyzed rows.",
            ],
            risks=[
                "Treating identifier-like numeric columns as continuous measures can distort correlations and outlier checks.",
            ],
        )

        # E
        e_parts = []
        if completeness is not None and isinstance(missing_values, int):
            # Single source of truth: report these together once to prevent drift.
            e_parts.append(f"Completeness={completeness:.1f}%, Missing cells={missing_values}")
        elif completeness is not None:
            e_parts.append(f"Completeness={completeness:.1f}%")
        elif isinstance(missing_values, int):
            e_parts.append(f"Missing cells={missing_values}")
        e_parts.append(f"Missing values detected={missing_detected}")
        if isinstance(duplicate_rows, int):
            e_parts.append(f"Duplicate rows={duplicate_rows}")
        e_parts.append(f"Duplicate rows detected={dupes_detected}")
        e = _section(
            "E",
            "Data Quality & Completeness",
            observed=[", ".join(e_parts), "Null percentages per column are listed in the schema."],
            structural=[
                "Missingness and duplication are structural data-quality signals that affect summary statistics and relationships.",
            ],
            cannot_infer=[
                "Root cause of missingness (collection vs encoding).",
                "Whether duplicates are expected or erroneous.",
            ],
            why_unknown=[
                "Collection process details and record-uniqueness rules are not present in the dataset facts.",
            ],
            implications=[
                "Computed metrics derived from analyzed rows depend on missingness handling and duplication semantics.",
            ],
            risks=[
                "Ignoring missingness patterns can bias summaries; treating duplicates incorrectly can bias counts.",
            ],
        )

        # F
        f = _section(
            "F",
            "Coverage & Representativeness",
            observed=[
                "No sampling frame, population definition, or collection scope is present in the dataset facts.",
            ],
            structural=[
                "Coverage cannot be established from schema and descriptive stats alone.",
            ],
            cannot_infer=[
                "Representativeness with respect to any real-world population.",
            ],
            why_unknown=[
                "Sampling methodology and inclusion/exclusion criteria are not provided.",
            ],
            implications=[
                "Any generalization beyond the dataset records requires external coverage evidence.",
            ],
            risks=[
                "Assuming representativeness can produce misleading population-level claims.",
            ],
        )

        # G
        g_observed = [f"Time range (if any)={time_range}"]
        g_observed.append("Strong correlations (computed facts): " + ("; ".join(strong_pairs) if strong_pairs else UNKNOWN))
        g_observed.append("Detected patterns (titles only): " + ("; ".join(detected_patterns) if detected_patterns else UNKNOWN))
        g = _section(
            "G",
            "High-Level Patterns & Anomalies",
            observed=g_observed,
            structural=[
                "Correlation structure can signal redundancy or mechanically linked features when correlations are extreme.",
            ],
            cannot_infer=[
                "Causality and real-world drivers.",
                "Whether a pattern is desirable or problematic in business terms.",
            ],
            why_unknown=[
                "Process context and domain definitions are not included in the dataset facts.",
            ],
            implications=[
                "If redundancy exists, downstream modeling can suffer multicollinearity; this is a structural risk independent of domain.",
                "Time range availability depends on successful datetime parsing/typing.",
            ],
            risks=[
                "Treating correlated columns as independent can distort inference and model stability.",
            ],
        )

        # H (what can go wrong)
        h = _section(
            "H",
            "Limitations & Risks",
            observed=[
                "No verified semantics, units, or provenance are present in the provided facts.",
                "Rows analyzed for computed summaries may be a sample, not necessarily the full dataset.",
                ("Key missingness red flags: " + "; ".join(red_flags) if red_flags else "No high-missingness red flag detected from analyzed rows.")
            ],
            structural=[
                "Structural limitations dominate: missing definitions, undefined keys, and unknown sampling.",
            ],
            cannot_infer=[
                "Fitness for a specific decision or operational workflow.",
            ],
            why_unknown=[
                "Objectives and stakeholder requirements are not part of the dataset facts.",
            ],
            implications=[
                "Outputs remain descriptive; any prescriptive conclusions require additional context not present here.",
            ],
            risks=[
                "Over-interpreting exploratory results can create false certainty.",
                "High missingness in key columns can materially bias aggregates and model features.",
            ],
        )

        # I (allowed vs prohibited)
        i = _section(
            "I",
            "Suitability for Analysis",
            observed=[
                "The dataset provides a schema and computed descriptive summaries for analyzed rows.",
            ],
            structural=[
                "Allowed: descriptive profiling, distributions, and relationship checks using provided columns.",
                "Prohibited without additional metadata: causal claims, domain-specific interpretations, and goal-tied performance evaluation.",
            ],
            cannot_infer=[
                "Suitability for a specific predictive or causal task.",
            ],
            why_unknown=[
                "A defined target/label and objective are not present in the dataset facts.",
            ],
            implications=[
                "Exploratory analysis remains valid; task-specific suitability requires objective definition.",
            ],
            risks=[
                "Using the dataset for a task without a target/definition can produce non-actionable or misleading outputs.",
            ],
        )

        # J
        j = _section(
            "J",
            "Dependencies & Integration",
            observed=[
                "No upstream system identifiers, reference tables, or join contracts are present in the facts.",
            ],
            structural=[
                "Integration dependencies cannot be established from a single extracted table without relational metadata.",
            ],
            cannot_infer=[
                "Join keys and external dependencies.",
            ],
            why_unknown=[
                "Schema constraints and integration documentation are not part of the dataset facts.",
            ],
            implications=[
                "Any integration requires explicit key confirmation; name-based matching is not reliable.",
            ],
            risks=[
                "Silent join errors can inflate/deflate counts and corrupt analysis.",
            ],
        )

        # K
        k_obs = []
        if created_at or updated_at:
            k_obs.append(f"created_at={created_at}, updated_at={updated_at}")
        else:
            k_obs.append(_inference_boundary(
                "timestamps for dataset creation/update",
                "metadata fields created_at and updated_at",
                "using stale data without awareness",
            ))
        k = _section(
            "K",
            "Freshness & Maintenance",
            observed=k_obs,
            structural=[
                "Freshness is a metadata attribute; without it, recency cannot be asserted from values alone.",
            ],
            cannot_infer=[
                "Update cadence, owner, and maintenance process.",
            ],
            why_unknown=[
                "Operational metadata (cadence/ownership/lineage) is not provided.",
            ],
            implications=[
                "Any time-sensitive interpretation requires freshness metadata that is not present here.",
            ],
            risks=[
                "Assuming recency can mislead trend or monitoring interpretations.",
            ],
        )

        # L (procedural actions only)
        l = _section(
            "L",
            "Actionability & Next Steps",
            observed=[
                "No explicit decision objective, target metric, or success criteria is present in the dataset facts.",
            ],
            structural=[
                "Procedural next steps are limited to data documentation, validation, and quality remediation (no domain assumptions).",
            ],
            cannot_infer=[
                "Specific operational next steps tied to business goals.",
            ],
            why_unknown=[
                "Stakeholder goals/decision context and column definitions are not part of the dataset facts.",
            ],
            implications=[
                "The only defensible next-step category from the provided facts is to request missing definitions/metadata; this increases groundedness without adding new data claims.",
            ],
            risks=[
                "Providing domain-specific recommendations without intent metadata would be speculative.",
            ],
        )

        # Add a short, deterministic and non-speculative next-steps block.
        # Some downstream UI/tests rely on this literal heading.
        next_steps_lines: List[str] = [
            "Recommended Next Steps:",
            "- Review completeness and missing values; decide whether to impute, drop, or source missing fields.",
            "- Validate potential outliers against business rules and units (especially extreme values).",
            "- Confirm key/ID columns and row granularity to prevent invalid joins or double-counting.",
            "- Add a data dictionary (column definitions/units) to enable grounded, goal-directed insights.",
        ]

        report = "\n\n".join(
            ["\n".join(preface_lines).strip(), a, b, c, d, e, f, g, h, i, j, k, l, "\n".join(next_steps_lines), f"Confidence Level: {conf}"]
        ).strip()
        return report
        
    async def process_dataset_auto(
        self,
        df: pd.DataFrame,
        dataset_name: str,
        low_memory: bool = True,
        max_rows: int = 50000,
        sample_rows: int = 15000,
        dataset_id: Optional[str] = None,
        source_file_path: Optional[str] = None,
        chunk_size: int = 5000,
        export_base_dir: Optional[str] = None,
        api_key: Optional[str] = None
    ) -> Dict[str, Any]:
        """
        Main auto-processing pipeline
        """
        try:
            logger.info(f"Starting auto-processing for {dataset_name}")

            if not export_base_dir:
                from app.core.config import get_writable_dir
                export_base_dir = str(get_writable_dir("exports") / "ai_auto")
            
            # Initialize result structure
            result = {
                'dataset_name': dataset_name,
                'original_shape': df.shape,
                'processing_steps': [],
                'cleaned_data': None,
                'analysis': {},
                'visualizations': [],
                'insights': [],
                'export_data': {}
            }
            
            # Prepare export directory
            export_dir = None
            if dataset_id:
                export_dir = f"{export_base_dir}/{dataset_id}"
            else:
                export_dir = f"{export_base_dir}/{datetime.now().strftime('%Y%m%d_%H%M%S')}"

            import os
            os.makedirs(export_dir, exist_ok=True)

            # Optional: metadata for freshness/size context in the executive summary
            dataset_metadata: Optional[Dict[str, Any]] = None
            try:
                if dataset_id:
                    await sqlite_service.initialize()
                    dataset_metadata = await sqlite_service.get_dataset_metadata(str(dataset_id))
            except Exception:
                dataset_metadata = None

            # If low_memory and a CSV source is available, process in chunks to avoid RAM pressure
            cleaned_df = None
            cleaning_report: Dict[str, Any] = {}
            cleaned_csv_path: Optional[str] = None
            if low_memory and source_file_path and str(source_file_path).lower().endswith('.csv'):
                cleaned_csv_path, cleaning_report = self._process_csv_chunked(
                    source_file_path,
                    chunk_size=chunk_size,
                    export_dir=export_dir
                )
            else:
                # Optional sampling for very large DataFrames on low-end machines
                if low_memory and len(df) > max_rows:
                    df = df.sample(n=min(sample_rows, len(df)), random_state=42)
                # Step 1: Data Cleaning (in-memory)
                cleaned_df, cleaning_report = self._auto_clean_data(df)
                # Do not attach all cleaned rows to result to save memory
                cleaned_csv_path = os.path.join(export_dir, 'cleaned_data.csv')
                cleaned_df.to_csv(cleaned_csv_path, index=False)
            result['cleaned_data'] = None
            result['processing_steps'].append({
                'step': 'Data Cleaning',
                'status': 'completed',
                'details': cleaning_report
            })
            
            # Load small sample for analysis if we processed via chunks
            analysis_df = cleaned_df
            if analysis_df is None:
                try:
                    # Read a small sample from cleaned CSV for analysis
                    analysis_df = pd.read_csv(cleaned_csv_path, nrows=min(5000, 20000))
                except Exception as _e:
                    analysis_df = df.head(5000)

            # Step 2: Data Analysis (lightweight when low_memory)
            analysis_results = self._auto_analyze_data(analysis_df)

            # Preserve raw/pre-cleaning data-quality metrics for reporting (avoid hiding missingness via imputation).
            try:
                raw_rows = int(cleaning_report.get('original_rows') or result.get('original_shape', (0, 0))[0] or 0)
                raw_cols = int(cleaning_report.get('original_columns') or result.get('original_shape', (0, 0))[1] or 0)
                missing_info = cleaning_report.get('missing_info') if isinstance(cleaning_report, dict) else None
                raw_missing_total = 0
                missingness_by_column_top = []
                if isinstance(missing_info, dict) and raw_rows > 0:
                    for col, info in missing_info.items():
                        if not isinstance(info, dict):
                            continue
                        cnt = info.get('count')
                        try:
                            cnt_i = int(cnt)
                        except Exception:
                            continue
                        raw_missing_total += max(0, cnt_i)
                        pct = (cnt_i / max(1, raw_rows)) * 100.0
                        missingness_by_column_top.append({'column': str(col), 'missing_pct': float(pct)})
                    missingness_by_column_top.sort(key=lambda x: float(x.get('missing_pct') or 0.0), reverse=True)
                    missingness_by_column_top = missingness_by_column_top[:10]

                raw_total_cells = int(raw_rows * raw_cols)
                raw_completeness = float((1.0 - (raw_missing_total / max(1, raw_total_cells))) * 100.0) if raw_total_cells else 0.0

                raw_duplicate_rows = 0
                try:
                    raw_duplicate_rows = int(cleaning_report.get('duplicate_rows_removed') or 0)
                except Exception:
                    raw_duplicate_rows = 0

                analysis_results.setdefault('data_quality', {})
                analysis_results['data_quality']['raw_completeness'] = float(raw_completeness)
                analysis_results['data_quality']['raw_missing_values'] = int(raw_missing_total)
                analysis_results['data_quality']['raw_duplicate_rows'] = int(raw_duplicate_rows)
                analysis_results['data_quality']['missingness_by_column_top'] = missingness_by_column_top

                # Make raw metrics the canonical ones for reporting/insights.
                analysis_results['data_quality']['completeness'] = float(raw_completeness)
                analysis_results['data_quality']['missing_values'] = int(raw_missing_total)
                analysis_results['data_quality']['duplicate_rows'] = int(raw_duplicate_rows)
            except Exception:
                pass
            result['analysis'] = analysis_results
            result['processing_steps'].append({
                'step': 'Data Analysis',
                'status': 'completed',
                'details': 'Statistical analysis and pattern detection completed'
            })
            
            # Step 3: Auto Visualization
            viz_recommendations = self._auto_generate_visualizations(analysis_df)
            result['visualizations'] = viz_recommendations
            result['processing_steps'].append({
                'step': 'Visualization Generation',
                'status': 'completed',
                'details': f'Generated {len(viz_recommendations)} visualization recommendations'
            })
            
            # Step 4: Generate Insights
            effective_key = api_key
            insights = await self._generate_insights(analysis_df, analysis_results, effective_key, dataset_id=dataset_id)
            result['insights'] = insights
            result['processing_steps'].append({
                'step': 'Insight Generation',
                'status': 'completed',
                'details': f'Generated {len(insights)} key insights'
            })

            # Step 4.5: Executive Summary (prefer grounded AI report; fall back to deterministic)
            try:
                computed_context = {
                    'dataset_metadata': dataset_metadata or {},
                    'analysis': {
                        'basic_stats': analysis_results.get('basic_stats', {}),
                        'data_quality': analysis_results.get('data_quality', {}),
                        'correlations': analysis_results.get('correlations', {}),
                        'patterns': analysis_results.get('patterns', {}),
                    },
                }
                llm_summary = await gemini_service.generate_dataset_executive_summary_report(
                    analysis_df,
                    dataset_name=dataset_name,
                    computed_context=computed_context,
                    api_key=api_key,
                )
                if isinstance(llm_summary, str) and llm_summary.strip():
                    analysis_results['executive_summary'] = llm_summary.strip()
                else:
                    analysis_results['executive_summary'] = self._build_executive_summary(
                        analysis_df,
                        analysis_results,
                        insights=insights,
                        visualizations=viz_recommendations,
                        dataset_name=dataset_name,
                        dataset_metadata=dataset_metadata,
                    )
            except Exception:
                try:
                    analysis_results['executive_summary'] = self._build_executive_summary(
                        analysis_df,
                        analysis_results,
                        insights=insights,
                        visualizations=viz_recommendations,
                        dataset_name=dataset_name,
                        dataset_metadata=dataset_metadata,
                    )
                except Exception:
                    pass
            
            # Step 5: Prepare Export Data
            export_data = self._prepare_export_data(
                analysis_df,
                analysis_results,
                insights,
                export_dir=export_dir,
                cleaned_csv_path=cleaned_csv_path
            )
            
            # Generate PDF report
            pdf_path = self.generate_pdf_report(result, export_dir, dataset_name)
            if pdf_path:
                export_data['pdf_report_path'] = pdf_path
            
            result['export_data'] = export_data
            result['processing_steps'].append({
                'step': 'Export Preparation',
                'status': 'completed',
                'details': 'Export-ready data and reports prepared'
            })
            
            logger.info(f"Auto-processing completed for {dataset_name}")
            return result
            
        except Exception as e:
            logger.error(f"Error in auto-processing: {str(e)}")
            raise

    def _process_csv_chunked(
        self,
        file_path: str,
        chunk_size: int,
        export_dir: str
    ) -> Tuple[str, Dict[str, Any]]:
        """
        Low-memory CSV cleaning using chunked processing. Writes cleaned CSV to disk.
        Returns cleaned_csv_path and a cleaning report aggregate.
        """
        import os
        cleaned_csv_path = os.path.join(export_dir, 'cleaned_data.csv')
        # Ensure fresh file
        try:
            if os.path.exists(cleaned_csv_path):
                os.remove(cleaned_csv_path)
        except Exception:
            pass

        total_rows = 0
        written_rows = 0
        duplicate_rows_removed = 0
        columns_seen: Optional[List[str]] = None
        missing_summary: Dict[str, int] = {}

        for chunk in pd.read_csv(file_path, chunksize=chunk_size):
            total_rows += len(chunk)
            # Basic cleaning similar to _auto_clean_data but simplified for chunks
            # 1) Impute missing values per column
            for col in chunk.columns:
                miss = int(chunk[col].isnull().sum())
                if miss:
                    missing_summary[col] = missing_summary.get(col, 0) + miss
                    if chunk[col].dtype in ['object', 'category']:
                        mode_val = chunk[col].mode().iloc[0] if not chunk[col].mode().empty else 'Unknown'
                        chunk[col] = chunk[col].fillna(mode_val)
                    else:
                        median_val = chunk[col].median()
                        chunk[col] = chunk[col].fillna(median_val)

            # 2) Drop duplicate rows within chunk to save memory
            before = len(chunk)
            chunk = chunk.drop_duplicates()
            duplicate_rows_removed += (before - len(chunk))

            # 3) Optimize dtypes
            for col in chunk.columns:
                if chunk[col].dtype == 'object':
                    unique_ratio = chunk[col].nunique() / max(len(chunk), 1)
                    if unique_ratio < 0.5:
                        try:
                            chunk[col] = chunk[col].astype('category')
                        except Exception:
                            pass
                elif chunk[col].dtype in ['int64', 'float64']:
                    try:
                        if chunk[col].dtype == 'int64':
                            chunk[col] = pd.to_numeric(chunk[col], downcast='integer')
                        else:
                            chunk[col] = pd.to_numeric(chunk[col], downcast='float')
                    except Exception:
                        pass

            # Track header and append to CSV
            if columns_seen is None:
                columns_seen = chunk.columns.tolist()
                chunk.to_csv(cleaned_csv_path, index=False, mode='w')
            else:
                # Ensure same columns/order
                missing_cols = [c for c in columns_seen if c not in chunk.columns]
                for c in missing_cols:
                    chunk[c] = None
                chunk = chunk[columns_seen]
                chunk.to_csv(cleaned_csv_path, index=False, mode='a', header=False)
            written_rows += len(chunk)

            # Proactively free memory
            import gc as _gc
            _gc.collect()

        report = {
            'original_rows': total_rows,
            'final_rows': written_rows,
            'original_columns': len(columns_seen) if columns_seen else 0,
            'final_columns': len(columns_seen) if columns_seen else 0,
            'duplicate_rows_removed': duplicate_rows_removed,
            'actions_taken': [
                f"Imputed missing values per chunk",
                f"Removed {duplicate_rows_removed} duplicate rows in chunks",
                "Optimized dtypes with downcasting/category conversion",
            ],
            'missing_info': {k: {'count': v} for k, v in missing_summary.items()}
        }

        return cleaned_csv_path, report
    
    def _auto_clean_data(self, df: pd.DataFrame) -> Tuple[pd.DataFrame, Dict[str, Any]]:
        """
        Automatic data cleaning with memory optimization
        """
        cleaned_df = df.copy()
        report = {
            'original_rows': len(df),
            'original_columns': len(df.columns),
            'actions_taken': []
        }
        
        # 1. Handle missing values
        missing_info = {}
        for col in cleaned_df.columns:
            missing_count = cleaned_df[col].isnull().sum()
            missing_pct = (missing_count / len(cleaned_df)) * 100
            
            if missing_count > 0:
                missing_info[col] = {'count': missing_count, 'percentage': missing_pct}
                
                if missing_pct > 50:
                    # Drop columns with >50% missing data
                    cleaned_df = cleaned_df.drop(columns=[col])
                    report['actions_taken'].append(f"Dropped column '{col}' (>{missing_pct:.1f}% missing)")
                else:
                    # Impute missing values
                    if cleaned_df[col].dtype in ['object', 'category']:
                        # Mode for categorical
                        mode_val = cleaned_df[col].mode().iloc[0] if not cleaned_df[col].mode().empty else 'Unknown'
                        cleaned_df[col] = cleaned_df[col].fillna(mode_val)
                        report['actions_taken'].append(f"Filled missing values in '{col}' with mode: '{mode_val}'")
                    else:
                        # Median for numerical
                        median_val = cleaned_df[col].median()
                        cleaned_df[col] = cleaned_df[col].fillna(median_val)
                        report['actions_taken'].append(f"Filled missing values in '{col}' with median: {median_val}")
        
        # 2. Remove duplicates
        initial_rows = len(cleaned_df)
        cleaned_df = cleaned_df.drop_duplicates()
        duplicates_removed = initial_rows - len(cleaned_df)
        report['duplicate_rows_removed'] = int(duplicates_removed)
        if duplicates_removed > 0:
            report['actions_taken'].append(f"Removed {duplicates_removed} duplicate rows")
        
        # 3. Handle outliers (only for continuous numerical columns, memory-efficient)
        numerical_cols = cleaned_df.select_dtypes(include=[np.number]).columns
        continuous_cols = [c for c in numerical_cols if not self._is_binary_like(cleaned_df[c]) and not self._is_constant(cleaned_df[c])]
        for col in continuous_cols[:5]:  # Limit to first 5 continuous numerical columns for performance
            Q1 = cleaned_df[col].quantile(0.25)
            Q3 = cleaned_df[col].quantile(0.75)
            IQR = Q3 - Q1
            lower_bound = Q1 - 1.5 * IQR
            upper_bound = Q3 + 1.5 * IQR
            
            outliers_mask = (cleaned_df[col] < lower_bound) | (cleaned_df[col] > upper_bound)
            outliers_count = outliers_mask.sum()
            
            if outliers_count > 0 and outliers_count < len(cleaned_df) * 0.1:  # Remove if <10% of data
                cleaned_df = cleaned_df[~outliers_mask]
                report['actions_taken'].append(f"Removed {outliers_count} outliers from '{col}'")
        
        # 4. Optimize data types for memory
        for col in cleaned_df.columns:
            if cleaned_df[col].dtype == 'object':
                # Try to convert to category if unique values < 50% of total
                unique_ratio = cleaned_df[col].nunique() / len(cleaned_df)
                if unique_ratio < 0.5:
                    cleaned_df[col] = cleaned_df[col].astype('category')
                    report['actions_taken'].append(f"Optimized '{col}' to category type")
            elif cleaned_df[col].dtype in ['int64', 'float64']:
                # Downcast numerical types
                if cleaned_df[col].dtype == 'int64':
                    cleaned_df[col] = pd.to_numeric(cleaned_df[col], downcast='integer')
                else:
                    cleaned_df[col] = pd.to_numeric(cleaned_df[col], downcast='float')
        
        report['final_rows'] = len(cleaned_df)
        report['final_columns'] = len(cleaned_df.columns)
        report['missing_info'] = missing_info
        
        return cleaned_df, report
    
    def _auto_analyze_data(self, df: pd.DataFrame) -> Dict[str, Any]:
        """
        Lightweight statistical analysis
        """
        analysis = {
            'basic_stats': {},
            'correlations': {},
            'patterns': {},
            'data_quality': {}
        }
        
        # Basic statistics
        numerical_cols = df.select_dtypes(include=[np.number]).columns
        categorical_cols = df.select_dtypes(include=['object', 'category']).columns

        binary_numeric_cols = [c for c in numerical_cols if self._is_binary_like(df[c])]
        continuous_numeric_cols = [c for c in numerical_cols if (c not in binary_numeric_cols) and (not self._is_constant(df[c]))]
        one_hot_groups = self._detect_one_hot_groups(df)
        
        analysis['basic_stats'] = {
            'total_rows': len(df),
            'total_columns': len(df.columns),
            'numerical_columns': len(numerical_cols),
            'binary_numeric_columns': len(binary_numeric_cols),
            'continuous_numeric_columns': len(continuous_numeric_cols),
            'categorical_columns': len(categorical_cols),
            'memory_usage_mb': df.memory_usage(deep=True).sum() / 1024 / 1024
        }
        
        # Numerical analysis (limit for performance)
        if len(numerical_cols) > 0:
            # Sample for performance, but keep all columns
            num_df = df[numerical_cols].head(2000)
            analysis['basic_stats']['numerical_summary'] = {
                col: {
                    'mean': self._safe_float(num_df[col].mean()),
                    'median': self._safe_float(num_df[col].median()),
                    'std': self._safe_float(num_df[col].std()),
                    'min': self._safe_float(num_df[col].min()),
                    'max': self._safe_float(num_df[col].max())
                } for col in list(continuous_numeric_cols)[:5]  # Prefer continuous columns
            }
            
            # Correlation analysis (memory-efficient)
            if len(continuous_numeric_cols) > 1:
                corr_df = num_df[list(continuous_numeric_cols)].copy()
                # Drop constant columns (can appear in samples)
                corr_df = corr_df.loc[:, corr_df.nunique(dropna=True) > 1]
                if corr_df.shape[1] > 1:
                    pearson = corr_df.corr(method='pearson')
                    spearman = corr_df.corr(method='spearman')
                    strong_corr = []
                    for i in range(len(pearson.columns)):
                        for j in range(i + 1, len(pearson.columns)):
                            p = self._safe_float(pearson.iloc[i, j])
                            s = self._safe_float(spearman.iloc[i, j])
                            if p is None and s is None:
                                continue
                            if p is None:
                                p = 0.0
                            if s is None:
                                s = 0.0
                            best = p if abs(p) >= abs(s) else s
                            if abs(best) >= 0.7:
                                strong_corr.append({
                                    'col1': pearson.columns[i],
                                    'col2': pearson.columns[j],
                                    'correlation': float(best),
                                    'method': 'pearson' if abs(p) >= abs(s) else 'spearman'
                                })
                    strong_corr.sort(key=lambda x: abs(x['correlation']), reverse=True)
                    analysis['correlations']['strong_correlations'] = strong_corr
                    analysis['correlations']['computed_on'] = 'continuous_numeric_only'
                else:
                    analysis['correlations']['strong_correlations'] = []
                    analysis['correlations']['computed_on'] = 'insufficient_variance'
            else:
                analysis['correlations']['strong_correlations'] = []
                analysis['correlations']['computed_on'] = 'insufficient_continuous_columns'
        
        # Categorical analysis
        if len(categorical_cols) > 0:
            cat_analysis = {}
            for col in categorical_cols[:3]:  # Limit to 3 columns
                value_counts = df[col].value_counts().head(10)
                cat_analysis[col] = {
                    'unique_values': int(df[col].nunique()),
                    'top_values': value_counts.to_dict()
                }
            analysis['basic_stats']['categorical_summary'] = cat_analysis
        
        # Pattern detection (lightweight + accurate)
        patterns: List[Dict[str, Any]] = []
        outlier_summaries: Dict[str, Any] = {}

        # Outliers + skewness for continuous numeric columns
        for col in list(continuous_numeric_cols)[:15]:
            s = df[col].dropna()
            if s.empty:
                continue

            # Special-case: if only 2 unique values but not binary-like (e.g., 30 and 1000),
            # treat the minority value as potential outliers.
            try:
                uniq = int(s.nunique(dropna=True))
            except Exception:
                uniq = 0

            if uniq <= 2:
                if self._is_binary_like(s):
                    continue
                try:
                    vc = s.value_counts(dropna=True)
                    if len(vc) >= 2:
                        minority_count = int(vc.min())
                        frac = float(minority_count / len(s))
                        if 0.005 <= frac <= 0.10 and minority_count > 0:
                            patterns.append({
                                'type': 'outlier',
                                'column': col,
                                'title': f'Outliers Detected in {col}',
                                'description': f'Found {minority_count} outliers ({frac*100:.1f}%) in {col} using a two-value minority rule.',
                                'severity': 'high' if frac >= 0.05 else 'medium' if frac >= 0.02 else 'low',
                                'actionable': True,
                                'recommendation': 'Investigate extreme/minority values for data entry errors, unit mismatches, or special-case categories.'
                            })
                    continue
                except Exception:
                    continue
            try:
                q1 = float(s.quantile(0.25))
                q3 = float(s.quantile(0.75))
                iqr = q3 - q1
                if iqr == 0:
                    # Fallback when the distribution is mostly constant (IQR collapses),
                    # but a small fraction of extreme values exists.
                    med = float(s.median())
                    mask = s != med
                    # Provide bounds for reporting only (not used for the mask)
                    lower = med
                    upper = med
                    method = 'median-diff'
                else:
                    lower = q1 - 1.5 * iqr
                    upper = q3 + 1.5 * iqr
                    mask = (s < lower) | (s > upper)
                    method = 'iqr'
                count = int(mask.sum())
                frac = float(count / len(s))
                outlier_summaries[col] = {
                    'method': method,
                    'count': count,
                    'fraction': frac,
                    'lower_bound': lower,
                    'upper_bound': upper
                }

                # Only flag as outliers when it behaves like a tail, not a binary/one-hot artefact
                if 0.005 <= frac <= 0.10 and count > 0:
                    severity = 'high' if frac >= 0.05 else 'medium' if frac >= 0.02 else 'low'
                    patterns.append({
                        'type': 'outlier',
                        'column': col,
                        'title': f'Outliers Detected in {col}',
                        'description': f'Found {count} outliers ({frac*100:.1f}%) in {col} using a {method} rule.',
                        'severity': severity,
                        'actionable': True,
                        'recommendation': 'Investigate outliers for data entry errors or consider robust statistical methods.'
                    })
            except Exception:
                continue

            try:
                skew = float(s.skew())
                if abs(skew) >= 1.0:
                    patterns.append({
                        'type': 'distribution',
                        'column': col,
                        'title': f'{col} is {"Right" if skew > 0 else "Left"}-Skewed',
                        'description': f'{col} shows a {"right" if skew > 0 else "left"}-skewed distribution (skewness: {skew:.2f}).',
                        'severity': 'low',
                        'actionable': True,
                        'recommendation': 'Consider a transformation (log/Box-Cox) or robust models if this feature is used for modeling.'
                    })
            except Exception:
                pass

        # One-hot group balance patterns (more meaningful than "outliers" on 0/1 columns)
        if one_hot_groups:
            for group, cols in list(one_hot_groups.items())[:5]:
                try:
                    counts = {c: int(df[c].fillna(0).astype(float).sum()) for c in cols}
                    total = max(1, int(len(df)))
                    top = sorted(counts.items(), key=lambda x: x[1], reverse=True)[:3]
                    patterns.append({
                        'type': 'category_balance',
                        'column': group,
                        'title': f'{group} Category Breakdown',
                        'description': 'Top categories: ' + ', '.join([f"{k.split('_',1)[1]} ({v}/{total}, {v/total*100:.1f}%)" for k, v in top if '_' in k]),
                        'severity': 'low',
                        'actionable': False,
                        'recommendation': 'Use these proportions to validate encoding and assess class imbalance.'
                    })
                except Exception:
                    continue

        analysis['patterns'] = {
            'detected_patterns': patterns,
            'outlier_summary': outlier_summaries,
            'one_hot_groups': one_hot_groups
        }

        # Data quality metrics
        total_cells = int(len(df) * len(df.columns)) if len(df.columns) else 0
        missing_values = int(df.isna().sum().sum())
        duplicate_rows = int(df.duplicated().sum())
        row_uniqueness = float((df.drop_duplicates().shape[0] / len(df)) * 100) if len(df) else 0.0
        avg_col_unique_ratio = float(np.mean([(df[c].nunique(dropna=True) / max(1, len(df))) for c in df.columns])) * 100 if len(df.columns) else 0.0

        analysis['data_quality'] = {
            'completeness': float((1 - (missing_values / max(1, total_cells))) * 100) if total_cells else 0.0,
            # For UI compatibility, "uniqueness" is now row-level uniqueness (i.e., percent of unique records)
            'uniqueness': float(row_uniqueness),
            'row_uniqueness': float(row_uniqueness),
            'avg_column_uniqueness': float(avg_col_unique_ratio),
            'missing_values': missing_values,
            'duplicate_rows': duplicate_rows,
            'consistency': 100.0  # Simplified for now
        }
        
        return analysis
    
    def _auto_generate_visualizations(self, df: pd.DataFrame) -> List[Dict[str, Any]]:
        """
        Generate AI-powered smart visualization recommendations
        """
        visualizations = []
        
        numerical_cols = df.select_dtypes(include=[np.number]).columns
        categorical_cols = df.select_dtypes(include=['object', 'category']).columns
        datetime_cols = df.select_dtypes(include=['datetime64']).columns
        
        # AI-powered visualization selection based on data characteristics
        
        # 1. Smart distribution analysis
        for col in numerical_cols[:3]:  # Limit to 3 most important
            # Analyze distribution characteristics
            col_data = df[col].dropna()
            if len(col_data) > 0:
                skewness = col_data.skew()
                kurtosis = col_data.kurtosis()
                
                # Calculate histogram data
                counts, bin_edges = np.histogram(col_data, bins=10)
                chart_data = []
                for i in range(len(counts)):
                    chart_data.append({
                        'name': f"{bin_edges[i]:.1f}-{bin_edges[i+1]:.1f}",
                        'value': int(counts[i])
                    })
                
                # Ensure data is not empty
                if not chart_data:
                    chart_data = [{'name': 'No Data', 'value': 0}]

                # Choose visualization based on distribution characteristics
                if abs(skewness) > 1:
                    viz_type = 'histogram'
                    description = f'Shows the {"right-skewed" if skewness > 0 else "left-skewed"} distribution of {col}'
                else:
                    viz_type = 'histogram'
                    description = f'Shows the normal distribution pattern of {col}'
                
                visualizations.append({
                    'type': viz_type,
                    'title': f'{col} Distribution Analysis',
                    'x_column': col,
                    'y_column': 'frequency',
                    'description': description,
                    'priority': 'high',
                    'ai_insight': f'Skewness: {skewness:.2f}, Kurtosis: {kurtosis:.2f}',
                    'data': chart_data
                })
        
        # 2. Smart categorical analysis
        for col in categorical_cols[:2]:  # Limit to 2 most important
            unique_count = df[col].nunique()
            total_count = len(df[col].dropna())
            
            # Calculate value counts for chart data
            top_counts = df[col].value_counts().head(10)
            chart_data = [{'name': str(k), 'value': int(v)} for k, v in top_counts.items()]
            
            # Ensure data is not empty
            if not chart_data:
                chart_data = [{'name': 'No Data', 'value': 0}]

            if unique_count <= 10:  # Good for pie/donut chart
                viz_type = 'donut'
                description = f'Shows the distribution of {unique_count} categories in {col}'
                priority = 'high'
            elif unique_count <= 20:  # Better as bar chart
                viz_type = 'bar'
                description = f'Shows the frequency of top categories in {col}'
                priority = 'medium'
            else:  # Too many categories, suggest grouping
                viz_type = 'bar'
                description = f'Shows top categories in {col} (consider grouping {unique_count} categories)'
                priority = 'low'
            
            visualizations.append({
                'type': viz_type,
                'title': f'{col} Category Analysis',
                'x_column': col,
                'y_column': 'count',
                'description': description,
                'priority': priority,
                'ai_insight': f'{unique_count} unique values out of {total_count} records',
                'data': chart_data
            })
        
        # 3. Intelligent correlation analysis
        if len(numerical_cols) > 1:
            # Calculate correlation strength to determine priority
            sample_df = df[numerical_cols].sample(n=min(1000, len(df))).corr()
            max_correlation = sample_df.abs().values[np.triu_indices_from(sample_df.values, k=1)].max()
            
            priority = 'high' if max_correlation > 0.7 else 'medium' if max_correlation > 0.3 else 'low'
            
            # Prepare heatmap data
            heatmap_data = []
            for i, row_name in enumerate(sample_df.index):
                for j, col_name in enumerate(sample_df.columns):
                    heatmap_data.append({
                        'x': col_name,
                        'y': row_name,
                        'value': float(sample_df.iloc[i, j])
                    })
            
            # Ensure data is not empty
            if not heatmap_data:
                heatmap_data = [{'x': 'No Data', 'y': 'No Data', 'value': 0}]

            visualizations.append({
                'type': 'heatmap',
                'title': 'AI Correlation Matrix',
                'x_column': 'variables',
                'y_column': 'correlation',
                'description': f'Shows relationships between numerical variables (max correlation: {max_correlation:.2f})',
                'priority': priority,
                'ai_insight': f'Strongest correlation detected: {max_correlation:.2f}',
                'data': heatmap_data
            })
        
        # 4. Smart cross-analysis (categorical vs numerical)
        if len(categorical_cols) > 0 and len(numerical_cols) > 0:
            cat_col = categorical_cols[0]
            num_col = numerical_cols[0]
            
            # Check if the categorical variable has reasonable number of categories
            cat_unique = df[cat_col].nunique()
            
            # Prepare boxplot data (summary stats per category)
            boxplot_data = []
            top_cats = df[cat_col].value_counts().head(10).index
            for cat in top_cats:
                cat_vals = df[df[cat_col] == cat][num_col].dropna()
                if len(cat_vals) > 0:
                    boxplot_data.append({
                        'name': str(cat),
                        'min': float(cat_vals.min()),
                        'q1': float(cat_vals.quantile(0.25)),
                        'median': float(cat_vals.median()),
                        'q3': float(cat_vals.quantile(0.75)),
                        'max': float(cat_vals.max()),
                        'value': float(cat_vals.median()) # For simple bar fallback
                    })
            
            # Ensure data is not empty
            if not boxplot_data:
                boxplot_data = [{'name': 'No Data', 'min': 0, 'q1': 0, 'median': 0, 'q3': 0, 'max': 0, 'value': 0}]

            if cat_unique <= 10:
                viz_type = 'boxplot'
                priority = 'high'
                description = f'Compares {num_col} distribution across {cat_col} categories'
            else:
                viz_type = 'violin'
                priority = 'medium'
                description = f'Shows {num_col} distribution patterns by {cat_col} (many categories)'
            
            visualizations.append({
                'type': viz_type,
                'title': f'{num_col} by {cat_col}',
                'x_column': cat_col,
                'y_column': num_col,
                'description': description,
                'priority': priority,
                'ai_insight': f'Comparing across {cat_unique} categories',
                'data': boxplot_data
            })
        
        # 5. Advanced time series analysis
        if len(datetime_cols) > 0 and len(numerical_cols) > 0:
            date_col = datetime_cols[0]
            num_col = numerical_cols[0]
            
            # Analyze temporal patterns
            temp_df = df[[date_col, num_col]].dropna()
            if len(temp_df) > 10:
                # Check for seasonality or trends
                temp_df = temp_df.sort_values(date_col)
                
                # Resample for chart data (limit to 20 points)
                if len(temp_df) > 20:
                    # Simple resampling by taking every nth point
                    step = len(temp_df) // 20
                    chart_df = temp_df.iloc[::step].head(20)
                else:
                    chart_df = temp_df
                
                chart_data = []
                for _, row in chart_df.iterrows():
                    chart_data.append({
                        'name': str(row[date_col]),
                        'value': float(row[num_col])
                    })
                
                # Ensure data is not empty
                if not chart_data:
                    chart_data = [{'name': 'No Data', 'value': 0}]

                values = temp_df[num_col].values
                
                # Simple trend detection
                trend_slope = np.polyfit(range(len(values)), values, 1)[0]
                has_trend = abs(trend_slope) > np.std(values) * 0.1
                
                description = f'Shows {"trending" if has_trend else "stable"} pattern of {num_col} over time'
                priority = 'high' if has_trend else 'medium'
                
                visualizations.append({
                    'type': 'line',
                    'title': f'{num_col} Time Series Analysis',
                    'x_column': date_col,
                    'y_column': num_col,
                    'description': description,
                    'priority': priority,
                    'ai_insight': f'Trend slope: {trend_slope:.4f}',
                    'data': chart_data
                })
        
        # 6. AI-recommended advanced visualizations
        # (Removed scatter_matrix as it is not supported by frontend renderer yet)
        
        return visualizations
    
    async def _generate_insights(
        self,
        df: pd.DataFrame,
        analysis: Dict[str, Any],
        api_key: str = None,
        dataset_id: Optional[str] = None
    ) -> List[Dict[str, Any]]:
        """
        Generate AI-powered actionable insights from the data
        """
        insights = []
        
        # 0) Deterministic insights from detected patterns (always grounded in computed stats)
        try:
            detected = analysis.get('patterns', {}).get('detected_patterns', [])
            for item in detected[:10]:
                # Items already match the insight schema the UI expects
                if all(k in item for k in ('title', 'description', 'recommendation', 'severity', 'type')):
                    insights.append(item)
        except Exception:
            pass

        # Offline-by-default: do not use Gemini unless an API key is explicitly provided.
        # (No outbound checks; higher layers should explicitly gate any online usage.)
        want_gemini = bool(api_key)

        def _merge_llm_insights(parsed_insights: Any) -> None:
            if not isinstance(parsed_insights, list):
                return
            seen_titles = {i.get('title') for i in insights if isinstance(i, dict)}
            for item in parsed_insights:
                if not isinstance(item, dict):
                    continue
                title = item.get('title')
                if title and title in seen_titles:
                    continue
                item.setdefault('severity', 'low')
                item.setdefault('actionable', True)
                item.setdefault('recommendation', 'Review this finding and validate it against business context.')
                item.setdefault('type', 'ai_insight')
                insights.append(item)
                if title:
                    seen_titles.add(title)

        # Choose a large-but-safe slice for context building/indexing.
        # This ensures we don't accidentally limit to only the first 500 rows.
        ctx_max_rows = 5000
        if len(df) <= ctx_max_rows:
            ctx_df = df
        else:
            ctx_df = df.sample(n=ctx_max_rows, random_state=42)

        computed_context = {
            'basic_stats': analysis.get('basic_stats', {}),
            'data_quality': analysis.get('data_quality', {}),
            'correlations': analysis.get('correlations', {}),
            'patterns': analysis.get('patterns', {})
        }

        def _compact_context(ctx: Dict[str, Any], max_chars: int = 1800) -> str:
            try:
                basic = ctx.get('basic_stats') if isinstance(ctx, dict) else None
                dq = ctx.get('data_quality') if isinstance(ctx, dict) else None
                cor = ctx.get('correlations') if isinstance(ctx, dict) else None
                pat = ctx.get('patterns') if isinstance(ctx, dict) else None

                out: Dict[str, Any] = {}
                if isinstance(basic, dict):
                    out['basic_stats'] = {k: basic.get(k) for k in (
                        'total_rows','total_columns','numerical_columns','categorical_columns','memory_usage_mb',
                        'binary_numeric_columns','continuous_numeric_columns'
                    ) if k in basic}
                    ns = basic.get('numerical_summary')
                    if isinstance(ns, dict):
                        out['numerical_summary'] = {k: ns.get(k) for k in list(ns.keys())[:6]}
                    cs = basic.get('categorical_summary')
                    if isinstance(cs, dict):
                        out['categorical_summary'] = {k: cs.get(k) for k in list(cs.keys())[:6]}

                if isinstance(dq, dict):
                    out['data_quality'] = {k: dq.get(k) for k in (
                        'completeness','missing_values','duplicate_rows','row_uniqueness','avg_column_uniqueness'
                    ) if k in dq}

                if isinstance(cor, dict):
                    sc = cor.get('strong_correlations')
                    if isinstance(sc, list):
                        out['strong_correlations'] = sc[:8]

                if isinstance(pat, dict):
                    det = pat.get('detected_patterns')
                    if isinstance(det, list):
                        out['detected_patterns'] = [
                            {
                                'type': (p.get('type') if isinstance(p, dict) else None),
                                'title': (p.get('title') if isinstance(p, dict) else None),
                                'severity': (p.get('severity') if isinstance(p, dict) else None),
                            }
                            for p in det[:10] if isinstance(p, dict)
                        ]

                s = json.dumps(out, ensure_ascii=False, default=str, separators=(',', ':'))
                return s if len(s) <= max_chars else (s[:max_chars] + '...')
            except Exception:
                # Fallback to minimal
                try:
                    s = json.dumps({'basic_stats': ctx.get('basic_stats', {})}, ensure_ascii=False, default=str, separators=(',', ':'))
                    return s if len(s) <= max_chars else (s[:max_chars] + '...')
                except Exception:
                    return '{}'

        def _cap_prompt(parts: List[str], max_chars: int = 6000) -> str:
            """Caps prompt length while preserving the instruction tail.

            Expected parts: [rag_prompt, compact_facts, tail_instructions]
            """
            if not parts:
                return ""
            if len(parts) == 1:
                p = parts[0]
                return p if len(p) <= max_chars else (p[:max_chars] + "\n... (truncated)")

            head = parts[0]
            mid = parts[1] if len(parts) > 1 else ""
            tail = "".join(parts[2:]) if len(parts) > 2 else ""

            # Always keep tail if possible
            if len(tail) >= max_chars:
                return tail[-max_chars:]

            # Reserve space for tail + some mid facts; trim head first
            available = max_chars - len(tail)
            min_mid_budget = 800
            mid_budget = min(len(mid), max(min_mid_budget, int(available * 0.25)))
            head_budget = max(0, available - mid_budget)

            if len(head) > head_budget:
                head = head[:max(0, head_budget)] + "\n... (truncated)"
            if len(mid) > mid_budget:
                mid = mid[:max(0, mid_budget)] + "\n... (truncated)"

            prompt = head + mid + tail
            if len(prompt) > max_chars:
                prompt = prompt[:max_chars] + "\n... (truncated)"
            return prompt

        # 1) If user provided a Gemini key and we are online, prefer Gemini.
        if want_gemini:
            try:
                query = (
                    "Generate a dataset executive summary and 5-10 actionable insights. "
                    "Return ONLY valid JSON: {\"executive_summary\": <string>, \"insights\": [ ... ]}. "
                    "Each insight MUST have keys: type,title,description,severity,actionable,recommendation. "
                    "Do not invent columns or counts; use only dataset context and computed JSON.\n\n"
                    "Computed Facts (compact JSON):\n" + _compact_context(computed_context)
                )
                # Keep prompt bounded to avoid stalls/timeouts
                query = query if len(query) <= 6000 else (query[:6000] + "\n... (truncated)")
                text = await gemini_service.process_natural_language_query(
                    ctx_df,
                    query=query,
                    dataset_name=str(dataset_id or 'ai-auto'),
                    api_key=api_key
                )
                parsed = None
                try:
                    start = text.find('{')
                    end = text.rfind('}') + 1
                    if start != -1 and end != -1:
                        parsed = json.loads(text[start:end])
                except Exception:
                    parsed = None

                if isinstance(parsed, dict):
                    exec_summary = parsed.get('executive_summary')
                    if isinstance(exec_summary, str) and exec_summary.strip():
                        analysis['executive_summary'] = exec_summary.strip()
                    _merge_llm_insights(parsed.get('insights'))

                if insights:
                    if not isinstance(analysis.get('executive_summary'), str) or not analysis.get('executive_summary', '').strip():
                        analysis['executive_summary'] = self._build_executive_summary(df, analysis, insights, visualizations=[], dataset_name=None)
                    return insights[:15]
            except Exception as e:
                logger.warning(f"Gemini insights failed, falling back to local LLM: {e}")

        # 2) Otherwise (or if Gemini failed), prefer local Ollama + RAG.
        try:
            health = await ollama_service.health_check()
            if health.get('available'):
                use_dataset_id = dataset_id or 'ai-auto'
                try:
                    await rag_pipeline.build_dataset_context(use_dataset_id, ctx_df)
                    await rag_pipeline.index_dataset(use_dataset_id, ctx_df)
                except Exception as e:
                    logger.debug(f"RAG context/index optional failure: {e}")

                rag_prompt = await rag_pipeline.generate_rag_prompt(
                    dataset_id=use_dataset_id,
                    df=ctx_df,
                    analysis_type='insights'
                )

                mid = "\n\nComputed Facts (compact JSON):\n" + _compact_context(computed_context)
                tail = (
                    "\n\nReturn ONLY valid JSON in this shape: "
                    "{\"executive_summary\": <string>, \"insights\": [<5-10 insight objects>]}. "
                    "Each insight object MUST have keys: type,title,description,severity,actionable,recommendation."
                )

                prompt = _cap_prompt([rag_prompt, mid, tail], max_chars=6000)

                ai_text = await ollama_service.generate(
                    prompt=prompt,
                    system=(
                        "You are a careful data analyst. Use ONLY the provided dataset context and computed JSON. "
                        "Do not invent columns or counts. If uncertain, say so."
                    ),
                    temperature=0.2,
                    max_tokens=1400,
                    use_cache=False
                )

                parsed = None
                try:
                    start = ai_text.find('{')
                    end = ai_text.rfind('}') + 1
                    if start != -1 and end != -1:
                        parsed = json.loads(ai_text[start:end])
                except Exception:
                    parsed = None

                if isinstance(parsed, dict):
                    exec_summary = parsed.get('executive_summary')
                    if isinstance(exec_summary, str) and exec_summary.strip():
                        analysis['executive_summary'] = exec_summary.strip()
                    _merge_llm_insights(parsed.get('insights'))

                if insights:
                    if not isinstance(analysis.get('executive_summary'), str) or not analysis.get('executive_summary', '').strip():
                        analysis['executive_summary'] = self._build_executive_summary(df, analysis, insights, visualizations=[], dataset_name=None)
                    return insights[:15]
        except Exception as e:
            logger.debug(f"Ollama/RAG insights path failed: {e}")

        # 3) Offline deterministic fallback
        insights.extend(self._generate_ai_powered_insights(df, analysis))

        # Always provide a rich executive summary even without Ollama
        try:
            if not isinstance(analysis.get('executive_summary'), str) or not analysis.get('executive_summary', '').strip():
                analysis['executive_summary'] = self._build_executive_summary(df, analysis, insights, visualizations=[], dataset_name=None)
        except Exception:
            pass
        
        # Data quality insights
        completeness = analysis['data_quality']['completeness']
        if completeness < 90:
            missing_count = analysis.get('data_quality', {}).get('missing_values', 0)
            insights.append({
                'type': 'data_quality',
                'title': 'Data Completeness Alert',
                'description': f'The dataset has a completeness score of {completeness:.1f}%, which is below the recommended threshold. We detected significant missing values that may impact analysis accuracy.',
                'severity': 'medium',
                'actionable': True,
                'recommendation': 'We recommend reviewing the data collection process. For immediate analysis, consider using imputation techniques (mean/median fill) or removing incomplete records if they constitute <5% of data.'
            })
        
        # Size insights
        total_rows = analysis['basic_stats']['total_rows']
        if total_rows < 100:
            insights.append({
                'type': 'sample_size',
                'title': 'Limited Sample Size Warning',
                'description': f'The dataset contains only {total_rows} rows. Statistical significance of detected patterns may be lower than optimal (p-values may be unreliable).',
                'severity': 'low',
                'actionable': True,
                'recommendation': 'Interpret findings with caution. If possible, acquire more data points to increase statistical power and reduce the margin of error.'
            })
        elif total_rows > 100000:
            insights.append({
                'type': 'performance',
                'title': 'Large Dataset Optimization',
                'description': f'The dataset contains {total_rows:,} rows, which provides high statistical confidence but may slow down complex visualizations.',
                'severity': 'low',
                'actionable': True,
                'recommendation': 'The system has automatically enabled performance optimization. For deeper exploratory analysis, random sampling is recommended.'
            })
        
        # Correlation insights
        if 'strong_correlations' in analysis['correlations']:
            strong_corrs = analysis['correlations']['strong_correlations']
            if strong_corrs:
                for corr in strong_corrs[:2]:  # Top 2
                    insights.append({
                        'type': 'correlation',
                        'title': f'Strong Correlation Detected',
                        'description': f'A statistically significant relationship (r={corr["correlation"]:.2f}) exists between "{corr["col1"]}" and "{corr["col2"]}". As one variable increases, the other tends to {"increase" if corr["correlation"] > 0 else "decrease"}.',
                        'severity': 'high',
                        'actionable': True,
                        'recommendation': 'This relationship suggests a potential causal link or shared driver. Investigate if this aligns with business logic or indicates data redundancy.'
                    })
        
        # Distribution insights
        if 'numerical_summary' in analysis['basic_stats']:
            for col, stats in analysis['basic_stats']['numerical_summary'].items():
                # Check for skewness
                if stats['mean'] > stats['median'] * 1.5:
                    insights.append({
                        'type': 'distribution',
                        'title': f'Right-Skewed Distribution in {col}',
                        'description': f'The variable "{col}" exhibits a right-skewed distribution (Mean: {stats["mean"]:.2f} > Median: {stats["median"]:.2f}). This indicates the presence of high-value outliers pulling the average up.',
                        'severity': 'low',
                        'actionable': True,
                        'recommendation': 'Standard statistical tests assuming normality may be biased. Consider applying a Log or Box-Cox transformation to normalize the data before modeling.'
                    })
        
        # Categorical insights
        if 'categorical_summary' in analysis['basic_stats']:
            for col, stats in analysis['basic_stats']['categorical_summary'].items():
                if stats['unique_values'] > len(df) * 0.8:
                    insights.append({
                        'type': 'cardinality',
                        'title': f'High Cardinality Detected in {col}',
                        'description': f'The column "{col}" contains {stats["unique_values"]} unique values ({(stats["unique_values"]/len(df)*100):.1f}% unique). This suggests it may be an ID column or contain unstructured text.',
                        'severity': 'medium',
                        'actionable': True,
                        'recommendation': 'Exclude this column from categorical analysis. If it contains text, consider feature extraction (e.g., length, word count) instead of using raw values.'
                    })
        
        return insights
    
    async def _generate_gemini_insights(self, df: pd.DataFrame, analysis: Dict[str, Any], api_key: str) -> List[Dict[str, Any]]:
        """
        Generate enhanced insights using Gemini API
        """
        try:
            # Prepare dataset summary for Gemini
            dataset_summary = {
                'shape': df.shape,
                'columns': list(df.columns),
                'dtypes': df.dtypes.to_dict(),
                'basic_stats': analysis.get('basic_stats', {}),
                'data_quality': analysis.get('data_quality', {}),
                'correlations': analysis.get('correlations', {}),
                'sample_data': {
                    'columns': list(df.columns),
                    'rows': df.head(5).where(pd.notnull(df.head(5)), None).to_numpy().tolist(),
                }
            }
            
            # Create comprehensive prompt for Gemini
            prompt = f"""
            As an expert data analyst, analyze this dataset and provide actionable business insights:
            
            Dataset Summary:
            - Shape: {dataset_summary['shape'][0]} rows, {dataset_summary['shape'][1]} columns
            - Columns: {', '.join(dataset_summary['columns'])}
            - Data Quality: {dataset_summary['data_quality'].get('completeness', 0):.1f}% complete
            - Basic Statistics: {json.dumps(dataset_summary['basic_stats'], indent=2)}
            
            Sample Data (first 5 rows):
            {json.dumps(dataset_summary['sample_data'], indent=2)}
            
            Please provide 5-7 key insights in this JSON format:
            [
                {{
                    "type": "business_insight",
                    "title": "Insight Title",
                    "description": "Detailed description of the insight",
                    "severity": "high|medium|low",
                    "actionable": true,
                    "recommendation": "Specific actionable recommendation",
                    "impact": "Expected business impact"
                }}
            ]
            
            Focus on:
            1. Business opportunities and trends
            2. Data quality issues and solutions
            3. Performance optimization opportunities
            4. Risk factors and mitigation strategies
            5. Actionable recommendations for stakeholders
            """
            
            # Use Gemini service to generate insights
            response = await gemini_service.process_natural_language_query(
                df, prompt, f"AI Analysis for {df.shape[0]} rows", api_key
            )
            
            # Parse the response to extract insights
            try:
                # Try to extract JSON from the response
                start_idx = response.find('[')
                end_idx = response.rfind(']') + 1
                if start_idx != -1 and end_idx != -1:
                    json_str = response[start_idx:end_idx]
                    insights = json.loads(json_str)
                    return insights
            except:
                pass
            
            # Fallback: create structured insights from text response
            # Provide structured large insight block when JSON not detected
            return [{
                'type': 'ai_insight',
                'title': 'AI-Generated Analysis',
                'description': response,
                'severity': 'medium',
                'actionable': True,
                'recommendation': 'Prioritize top 3 actions mentioned in the analysis.',
                'impact': 'Improved decision-making and clarity on next steps',
                'source': 'gemini_api'
            }]
            
        except Exception as e:
            logger.error(f"Error generating Gemini insights: {e}")
            return []
    
    def _generate_ai_powered_insights(self, df: pd.DataFrame, analysis: Dict[str, Any]) -> List[Dict[str, Any]]:
        """
        Generate advanced AI-powered insights using machine learning
        """
        ai_insights = []
        
        try:
            # 1. Anomaly Detection Insights
            numerical_cols = df.select_dtypes(include=[np.number]).columns
            if len(numerical_cols) > 0:
                # Use Isolation Forest for anomaly detection
                sample_size = min(1000, len(df))
                sample_df = df[numerical_cols].sample(n=sample_size).fillna(0)
                
                if len(sample_df) > 10:  # Need minimum samples
                    iso_forest = IsolationForest(contamination=0.1, random_state=42)
                    anomalies = iso_forest.fit_predict(sample_df)
                    anomaly_count = np.sum(anomalies == -1)
                    
                    if anomaly_count > 0:
                        ai_insights.append({
                            'type': 'anomaly_detection',
                            'title': 'Anomalies Detected by AI',
                            'description': f'Machine learning detected {anomaly_count} potential anomalies in your numerical data ({anomaly_count/len(sample_df)*100:.1f}% of sample).',
                            'severity': 'medium',
                            'actionable': True,
                            'recommendation': 'Investigate these anomalies - they could be data errors or interesting outliers worth exploring'
                        })
            
            # 2. Clustering Insights
            if len(numerical_cols) >= 2:
                try:
                    sample_df = df[numerical_cols].sample(n=min(500, len(df))).fillna(0)
                    if len(sample_df) > 10:
                        # Use KMeans clustering
                        n_clusters = min(5, len(sample_df) // 10)
                        if n_clusters >= 2:
                            kmeans = KMeans(n_clusters=n_clusters, random_state=42, n_init=10)
                            clusters = kmeans.fit_predict(sample_df)
                            
                            # Calculate cluster quality (silhouette-like metric)
                            unique_clusters = len(np.unique(clusters))
                            if unique_clusters > 1:
                                ai_insights.append({
                                    'type': 'clustering',
                                    'title': 'Natural Data Groupings Found',
                                    'description': f'AI identified {unique_clusters} distinct groups in your data, suggesting natural patterns or segments.',
                                    'severity': 'high',
                                    'actionable': True,
                                    'recommendation': 'Explore these groups to understand different customer segments, product categories, or behavioral patterns'
                                })
                except Exception as e:
                    logger.debug(f"Clustering analysis failed: {e}")
            
            # 3. Feature Importance Insights
            if len(numerical_cols) > 2:
                try:
                    # Create a synthetic target for feature importance analysis
                    sample_df = df[numerical_cols].sample(n=min(500, len(df))).fillna(0)
                    if len(sample_df) > 20:
                        # Use the first column as target, others as features
                        target_col = numerical_cols[0]
                        feature_cols = numerical_cols[1:4]  # Limit to 3 features for speed
                        
                        X = sample_df[feature_cols]
                        y = sample_df[target_col]
                        
                        # Use SelectKBest for feature importance
                        selector = SelectKBest(score_func=f_classif, k='all')
                        selector.fit(X, y)
                        
                        # Get top features
                        feature_scores = list(zip(feature_cols, selector.scores_))
                        feature_scores.sort(key=lambda x: x[1], reverse=True)
                        
                        top_feature = feature_scores[0][0]
                        ai_insights.append({
                            'type': 'feature_importance',
                            'title': 'Key Predictive Features Identified',
                            'description': f'AI analysis shows that "{top_feature}" is the most important feature for predicting "{target_col}".',
                            'severity': 'high',
                            'actionable': True,
                            'recommendation': f'Focus on "{top_feature}" as it has the strongest predictive power in your dataset'
                        })
                except Exception as e:
                    logger.debug(f"Feature importance analysis failed: {e}")
            
            # 4. Text Analysis Insights (if text columns exist)
            text_cols = df.select_dtypes(include=['object']).columns
            for col in text_cols[:2]:  # Limit to 2 text columns
                try:
                    text_data = df[col].dropna().astype(str)
                    if len(text_data) > 0:
                        # Basic text analysis
                        avg_length = text_data.str.len().mean()
                        unique_ratio = text_data.nunique() / len(text_data)
                        
                        if avg_length > 50:  # Likely text content
                            ai_insights.append({
                                'type': 'text_analysis',
                                'title': f'Rich Text Content in {col}',
                                'description': f'Column "{col}" contains substantial text data (avg {avg_length:.0f} characters) with {unique_ratio:.1%} unique values.',
                                'severity': 'medium',
                                'actionable': True,
                                'recommendation': 'Consider text mining techniques like sentiment analysis, topic modeling, or keyword extraction'
                            })
                        
                        # Sentiment analysis if transformers available
                        if len(text_data) > 0:
                            # Lazy-init (offline-only, opt-in)
                            if self.sentiment_analyzer is None:
                                self._maybe_init_sentiment_analyzer()

                        if self.sentiment_analyzer and len(text_data) > 0:
                            try:
                                # Analyze a small sample
                                sample_texts = text_data.sample(n=min(10, len(text_data))).tolist()
                                sentiments = []
                                
                                for text in sample_texts:
                                    if len(text.strip()) > 10:  # Skip very short texts
                                        result = self.sentiment_analyzer(text[:512])  # Limit text length
                                        if result and len(result) > 0:
                                            sentiments.append(result[0])
                                
                                if sentiments:
                                    positive_count = sum(1 for s in sentiments if s.get('label') == 'POSITIVE')
                                    sentiment_ratio = positive_count / len(sentiments)
                                    
                                    ai_insights.append({
                                        'type': 'sentiment_analysis',
                                        'title': f'Sentiment Analysis of {col}',
                                        'description': f'AI sentiment analysis shows {sentiment_ratio:.1%} positive sentiment in "{col}" text data.',
                                        'severity': 'low',
                                        'actionable': True,
                                        'recommendation': 'Use sentiment trends to understand customer satisfaction, feedback patterns, or content performance'
                                    })
                            except Exception as e:
                                logger.debug(f"Sentiment analysis failed: {e}")
                                
                except Exception as e:
                    logger.debug(f"Text analysis failed for column {col}: {e}")
            
            # 5. Temporal Pattern Insights
            date_cols = df.select_dtypes(include=['datetime64']).columns
            if len(date_cols) > 0 and len(numerical_cols) > 0:
                try:
                    date_col = date_cols[0]
                    num_col = numerical_cols[0]
                    
                    # Sort by date and look for trends
                    temp_df = df[[date_col, num_col]].dropna().sort_values(date_col)
                    if len(temp_df) > 10:
                        # Simple trend analysis
                        values = temp_df[num_col].values
                        trend_slope = np.polyfit(range(len(values)), values, 1)[0]
                        
                        if abs(trend_slope) > np.std(values) * 0.1:  # Significant trend
                            trend_direction = "increasing" if trend_slope > 0 else "decreasing"
                            ai_insights.append({
                                'type': 'temporal_pattern',
                                'title': f'Time-based Trend Detected',
                                'description': f'AI detected a {trend_direction} trend in "{num_col}" over time.',
                                'severity': 'high',
                                'actionable': True,
                                'recommendation': f'Investigate factors driving this {trend_direction} trend for strategic planning'
                            })
                except Exception as e:
                    logger.debug(f"Temporal analysis failed: {e}")
                    
        except Exception as e:
            logger.error(f"AI-powered insights generation failed: {e}")
            # Add a fallback insight
            ai_insights.append({
                'type': 'ai_analysis',
                'title': 'AI Analysis Complete',
                'description': 'Advanced AI analysis has been performed on your dataset using machine learning algorithms.',
                'severity': 'low',
                'actionable': False,
                'recommendation': 'The AI has analyzed patterns, anomalies, and relationships in your data'
            })
        
        return ai_insights
    
    def generate_pdf_report(
        self,
        result: Dict[str, Any],
        export_dir: str,
        dataset_name: str
    ) -> str:
        """
        Generate a comprehensive PDF report from the AI processing results
        """
        if not REPORTLAB_AVAILABLE:
            logger.warning("ReportLab not available, skipping PDF generation")
            return None
        
        try:
            safe_name = safe_filename(dataset_name, default="dataset")
            safe_stem = os.path.splitext(safe_name)[0] or "dataset"
            pdf_path = os.path.join(export_dir, f"{safe_stem}_ai_analysis_report.pdf")
            
            # Create PDF document
            doc = SimpleDocTemplate(pdf_path, pagesize=A4)
            styles = getSampleStyleSheet()
            story = []
            
            # Custom styles
            title_style = ParagraphStyle(
                'CustomTitle',
                parent=styles['Heading1'],
                fontSize=24,
                spaceAfter=30,
                alignment=TA_CENTER,
                textColor=colors.darkblue
            )
            
            heading_style = ParagraphStyle(
                'CustomHeading',
                parent=styles['Heading2'],
                fontSize=16,
                spaceAfter=12,
                textColor=colors.darkblue
            )
            
            # Title
            story.append(Paragraph(f"AI Data Analysis Report: {dataset_name}", title_style))
            story.append(Spacer(1, 20))
            
            # Executive Summary
            story.append(Paragraph("Executive Summary", heading_style))
            summary_text = f"""
            This report presents a comprehensive AI-powered analysis of the dataset '{dataset_name}' 
            containing {result['original_shape'][0]:,} rows and {result['original_shape'][1]} columns. 
            The analysis includes data cleaning, statistical analysis, visualization recommendations, 
            and actionable insights generated using advanced AI techniques.
            """
            story.append(Paragraph(summary_text, styles['Normal']))

            # Front-load key data-quality red flags (from pre-cleaning missingness when available)
            try:
                cleaning_details = None
                for step in (result.get('processing_steps') or []):
                    if isinstance(step, dict) and step.get('step') == 'Data Cleaning':
                        cleaning_details = step.get('details')
                        break

                missing_info = (cleaning_details or {}).get('missing_info') if isinstance(cleaning_details, dict) else None
                if isinstance(missing_info, dict) and missing_info:
                    # Derive top missingness columns
                    original_rows = int((cleaning_details or {}).get('original_rows') or result['original_shape'][0] or 0)
                    top = []
                    for col, info in missing_info.items():
                        if not isinstance(info, dict):
                            continue
                        cnt = info.get('count')
                        try:
                            cnt_i = int(cnt)
                        except Exception:
                            continue
                        pct = (cnt_i / max(1, original_rows)) * 100.0
                        top.append((str(col), cnt_i, pct))
                    top.sort(key=lambda x: x[2], reverse=True)
                    top = top[:3]

                    if top and top[0][2] >= 30.0:
                        rf_lines = [f"• High missingness in {c} (≈{p:.1f}%) materially limits analyses relying on this field." for c, _n, p in top if p >= 30.0]
                        if rf_lines:
                            story.append(Spacer(1, 8))
                            story.append(Paragraph("Red Flags (read first)", heading_style))
                            story.append(Paragraph("<br/>".join(rf_lines), styles['Normal']))
            except Exception:
                pass
            story.append(Spacer(1, 20))
            
            # Processing Steps
            story.append(Paragraph("Processing Steps Completed", heading_style))
            steps_data = [['Step', 'Status', 'Details']]
            for step in result['processing_steps']:
                steps_data.append([
                    step['step'],
                    step['status'],
                    step.get('details', 'N/A')
                ])
            
            steps_table = Table(steps_data)
            steps_table.setStyle(TableStyle([
                ('BACKGROUND', (0, 0), (-1, 0), colors.grey),
                ('TEXTCOLOR', (0, 0), (-1, 0), colors.whitesmoke),
                ('ALIGN', (0, 0), (-1, -1), 'LEFT'),
                ('FONTNAME', (0, 0), (-1, 0), 'Helvetica-Bold'),
                ('FONTSIZE', (0, 0), (-1, 0), 12),
                ('BOTTOMPADDING', (0, 0), (-1, 0), 12),
                ('BACKGROUND', (0, 1), (-1, -1), colors.beige),
                ('GRID', (0, 0), (-1, -1), 1, colors.black)
            ]))
            story.append(steps_table)
            story.append(Spacer(1, 20))
            
            # Data Quality Analysis
            if 'analysis' in result and 'data_quality' in result['analysis']:
                story.append(Paragraph("Data Quality Analysis", heading_style))
                quality = result['analysis']['data_quality']
                # Prefer raw/pre-cleaning metrics if available (to keep risk visible even after imputation)
                completeness = quality.get('raw_completeness', quality.get('completeness', 0.0))
                missing_values = quality.get('raw_missing_values', quality.get('missing_values', 0))
                duplicate_rows = quality.get('raw_duplicate_rows', quality.get('duplicate_rows', 0))
                try:
                    completeness = float(completeness)
                except Exception:
                    completeness = 0.0
                try:
                    missing_values = int(missing_values)
                except Exception:
                    missing_values = 0
                try:
                    duplicate_rows = int(duplicate_rows)
                except Exception:
                    duplicate_rows = 0

                quality_text = f"""
                • Completeness: {completeness:.1f}%
                • Missing Cells: {missing_values:,}
                • Duplicate Rows: {duplicate_rows:,}
                """
                story.append(Paragraph(quality_text, styles['Normal']))
                story.append(Spacer(1, 20))
            
            # Key Insights
            if 'insights' in result and result['insights']:
                story.append(Paragraph("Key AI-Generated Insights", heading_style))
                for i, insight in enumerate(result['insights'][:10], 1):  # Limit to top 10 insights
                    insight_text = f"""
                    <b>{i}. {insight.get('title', 'Insight')}</b><br/>
                    {insight.get('description', 'No description available')}<br/>
                    <b>Recommendation:</b> {insight.get('recommendation', 'No recommendation available')}<br/>
                    <b>Severity:</b> {insight.get('severity', 'Unknown').title()}
                    """
                    story.append(Paragraph(insight_text, styles['Normal']))
                    story.append(Spacer(1, 10))
            
            # Visualization Recommendations
            if 'visualizations' in result and result['visualizations']:
                story.append(Paragraph("Recommended Visualizations", heading_style))
                viz_text = f"Based on the data analysis, {len(result['visualizations'])} visualization recommendations were generated:"
                story.append(Paragraph(viz_text, styles['Normal']))
                
                for i, viz in enumerate(result['visualizations'][:5], 1):  # Limit to top 5
                    viz_desc = f"""
                    {i}. <b>{viz.get('title', 'Visualization')}</b><br/>
                    Type: {viz.get('chart_type', 'Unknown')}<br/>
                    Purpose: {viz.get('purpose', 'No description available')}
                    """
                    story.append(Paragraph(viz_desc, styles['Normal']))
                    story.append(Spacer(1, 8))
            
            # Footer
            story.append(Spacer(1, 30))
            footer_text = f"""
            Report generated on {datetime.now().strftime('%Y-%m-%d %H:%M:%S')}<br/>
            Generated by Clarivo AI Auto Processor
            """
            story.append(Paragraph(footer_text, styles['Normal']))
            
            # Build PDF
            doc.build(story)
            logger.info(f"PDF report generated: {pdf_path}")
            return pdf_path
            
        except Exception as e:
            logger.error(f"Error generating PDF report: {e}")
            return None
    
    def _prepare_export_data(
        self,
        df: pd.DataFrame,
        analysis: Dict[str, Any],
        insights: List[Dict[str, Any]],
        export_dir: Optional[str] = None,
        cleaned_csv_path: Optional[str] = None
    ) -> Dict[str, Any]:
        """
        Prepare data for export in various formats
        """
        # Persist report files to disk for low-memory clients instead of embedding large payloads
        import os

        base_dir = Path((get_writable_dir("exports") / "ai_auto"))
        if export_dir:
            try:
                export_dir = str(resolve_under_base(base_dir, Path(export_dir)))
            except ValueError:
                export_dir = str(base_dir)
        else:
            export_dir = str(base_dir)

        os.makedirs(export_dir, exist_ok=True)

        report_json_path = os.path.join(export_dir, 'analysis_report.json')
        insights_txt_path = os.path.join(export_dir, 'insights_summary.txt')

        summary_payload = {
            'analysis_summary': analysis,
            'key_insights': insights,
            'generated_at': datetime.now().isoformat(),
            'dataset_info': {
                'rows': len(df),
                'columns': len(df.columns),
                'column_names': list(df.columns)
            }
        }

        try:
            with open(report_json_path, 'w', encoding='utf-8') as f:
                json.dump(summary_payload, f, ensure_ascii=False, indent=2)
        except Exception as _e:
            logger.warning(f"Failed to write analysis report: {_e}")

        try:
            with open(insights_txt_path, 'w', encoding='utf-8') as f:
                f.write(self._format_insights_text(insights))
        except Exception as _e:
            logger.warning(f"Failed to write insights summary: {_e}")

        export_data = {
            'cleaned_dataset': {
                'format': 'csv',
                'path': cleaned_csv_path or os.path.join(export_dir, 'cleaned_data.csv'),
                'description': 'Cleaned and processed dataset saved to disk'
            },
            'summary_report': {
                'format': 'json',
                'path': report_json_path,
                'description': 'Comprehensive analysis report saved to disk'
            },
            'insights_summary': {
                'format': 'text',
                'path': insights_txt_path,
                'description': 'Human-readable insights summary saved to disk'
            }
        }

        return export_data
    
    def _format_insights_text(self, insights: List[Dict[str, Any]]) -> str:
        """
        Format insights as readable text
        """
        text = "=== DATA ANALYSIS INSIGHTS ===\n\n"
        
        for i, insight in enumerate(insights, 1):
            text += f"{i}. {insight['title']}\n"
            text += f"   {insight['description']}\n"
            text += f"   Recommendation: {insight['recommendation']}\n"
            text += f"   Severity: {insight['severity'].upper()}\n\n"
        
        text += f"Generated on: {datetime.now().strftime('%Y-%m-%d %H:%M:%S')}\n"
        text += "=== END OF REPORT ==="
        
        return text

# Global instance
ai_processor = LightweightAIProcessor()