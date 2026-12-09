"""
Gemini AI service for enhanced data analysis and visualization recommendations

Note: This service targets online Gemini usage. It gracefully no-ops when
no API key is provided. Uses the Gemini 2.5 Flash model for speed and quality.
"""
try:
    import google.generativeai as genai
except Exception:  # keep offline friendly
    genai = None
import pandas as pd
import json
import logging
from typing import Dict, List, Any, Optional, Tuple

logger = logging.getLogger(__name__)
from app.core.config import settings
from app.services.ollama_service import ollama_service
from app.services.security.audit import log_online_event
from app.services.security.online_policy import validate_gemini_online_request
from app.services.security.redaction import redact_text
from app.services.security.secret_store import get_gemini_api_key

class GeminiService:
    def __init__(self):
        # Make AI optional: if no API key, operate in fallback mode
        self.model = None
        self.current_api_key = None
        try:
            if settings.GEMINI_API_KEY and genai is not None:
                genai.configure(api_key=settings.GEMINI_API_KEY)
                # Use the latest fast model
                self.model = genai.GenerativeModel('gemini-2.5-flash')
                self.current_api_key = settings.GEMINI_API_KEY
        except Exception:
            self.model = None
            self.current_api_key = None
    
    def _configure_api_key(self, api_key: str) -> bool:
        """Configure Gemini with a new API key"""
        if not api_key or not genai:
            return False
        
        try:
            if api_key != self.current_api_key:
                genai.configure(api_key=api_key)
                self.model = genai.GenerativeModel('gemini-2.5-flash')
                self.current_api_key = api_key
            return True
        except Exception as e:
            print(f"Failed to configure Gemini API key: {e}")
            return False

    def _generate_with_retry(self, prompt: str, max_retries: int = 4, base_delay: float = 0.75) -> Optional[str]:
        """Call Gemini with exponential backoff on transient errors (e.g., 503)."""
        if self.model is None:
            return None
        import time
        last_error: Optional[Exception] = None
        for attempt in range(max_retries + 1):
            try:
                resp = self.model.generate_content(prompt)
                if resp and getattr(resp, 'text', None):
                    return resp.text
                # Empty response, treat as retryable once
                last_error = RuntimeError("Empty response from model")
            except Exception as e:  # google api client raises generic exceptions with .message
                last_error = e
                # Check for transient overload/unavailable
                msg = str(e).lower()
                if not ("503" in msg or "unavailable" in msg or "overloaded" in msg or "try again" in msg):
                    break
            # Backoff before next try
            if attempt < max_retries:
                delay = base_delay * (2 ** attempt)
                time.sleep(delay)
        # Exhausted
        return None
    
    async def analyze_dataset(self, df: pd.DataFrame, dataset_name: str) -> Dict[str, Any]:
        """Get comprehensive dataset analysis using Gemini or a local LLM fallback."""
        # Prepare dataset summary for either remote or local models (limit content to avoid overflows)
        dataset_info = self._prepare_dataset_summary(df, dataset_name)

        prompt = f"""
        As a data analyst, analyze this dataset and provide insights:

        Dataset: {dataset_name}
        Shape: {df.shape[0]} rows, {df.shape[1]} columns
        
        Column Information:
        {dataset_info['column_summary']}
        
        Data Sample (first 5 rows):
        {df.head(5).to_string()[:3000]}
        
        Statistical Summary:
        {df.describe().to_string() if len(df.select_dtypes(include=['number']).columns) > 0 else 'No numeric columns'}
        
        Please provide:
        1. Key insights about the data
        2. Data quality assessment
        3. Interesting patterns or anomalies
        4. Recommended visualizations
        5. Potential business questions this data could answer
        
        Format your response as a structured analysis that would be helpful for a business user.
        """
        # If Gemini is configured, prefer it; otherwise fall back to a local Ollama model.
        try:
            text: Optional[str] = None
            if self.model is not None:
                text = self._generate_with_retry(prompt)
            if not text:
                # Local lightweight LLM path – designed to work offline via Ollama.
                try:
                    # Check if Ollama is available first
                    ollama_health = await ollama_service.health_check()
                    if not ollama_health["available"]:
                        return {
                            'analysis': f"AI analysis unavailable: Ollama service not running. Please start Ollama for offline AI features.\n\nBasic info: Dataset '{dataset_name}' has {df.shape[0]} rows and {df.shape[1]} columns.",
                            'recommendations': ["Start Ollama service: ollama serve"],
                            'error': 'ollama_not_running'
                        }
                    elif not ollama_health["model_available"]:
                        return {
                            'analysis': f"AI analysis unavailable: Ollama model '{ollama_service.model}' not found. Please pull the model.\n\nBasic info: Dataset '{dataset_name}' has {df.shape[0]} rows and {df.shape[1]} columns.",
                            'recommendations': [f"Pull model: ollama pull {ollama_service.model}"],
                            'error': 'model_not_available'
                        }
                    
                    text = await ollama_service.generate(prompt, temperature=0.2, max_tokens=640)
                except Exception as ollama_error:
                    print(f"Ollama fallback error in analyze_dataset: {ollama_error}")
                    return {
                        'analysis': f"AI analysis failed: {str(ollama_error)}\n\nBasic info: Dataset '{dataset_name}' has {df.shape[0]} rows and {df.shape[1]} columns.",
                        'recommendations': ["Check Ollama service status", "Ensure model is properly installed"],
                        'error': 'ollama_error'
                    }

            if text:
                return {
                    'analysis': text,
                    'recommendations': self._extract_recommendations(text)
                }
            return {
                'analysis': f"AI analysis temporarily unavailable. Dataset '{dataset_name}' has {df.shape[0]} rows and {df.shape[1]} columns.",
                'recommendations': []
            }
        except Exception as e:
            print(f"Gemini/Ollama AI Error: {str(e)}")
            return {
                'analysis': f"AI analysis temporarily unavailable. Error: {str(e)}",
                'recommendations': []
            }
    
    async def process_natural_language_query(
        self,
        df: pd.DataFrame,
        query: str,
        dataset_name: str,
        api_key: str = None,
        *,
        allow_online: bool = False,
        confirm_send: bool = False,
        selected_context: Optional[str] = None,
    ) -> str:
        """
        Process natural language queries about the dataset.

        Priority:
        1. Use Gemini when a valid API key is configured.
        2. Otherwise fall back to a lightweight local LLM via Ollama (offline mode).
        """
        # Use provided API key, then OS credential store, then .env config.
        # Note: offline-by-default gating decides whether we actually use Gemini.
        current_api_key = api_key or get_gemini_api_key() or settings.GEMINI_API_KEY

        gate = validate_gemini_online_request(
            allow_online=allow_online,
            api_key=current_api_key,
            confirm_send=confirm_send,
            selected_context=selected_context,
        )

        dataset_info = self._prepare_dataset_summary(df, dataset_name)

        # Strong grounding rules to avoid hallucinations
        system_rules = (
            "You are an expert data analyst. Answer ONLY using the dataset context provided. "
            "If the answer cannot be derived from the context (columns, samples, stats), reply: 'I don't have enough information from the dataset provided.' "
            "Use concise language. Prefer short bullet points where helpful."
        )

        columns_list = list(df.columns)

        # Offline prompt can include more context because it never leaves the machine.
        safe_head = df.head(5).to_dict(orient='records')
        numeric_cols = df.select_dtypes(include=['number']).columns
        stats_text = df.describe().to_string() if len(numeric_cols) > 0 else 'No numeric columns available'

        offline_prompt = f"""
        SYSTEM:
        {system_rules}

        DATASET NAME: {dataset_name}
        SHAPE: {df.shape[0]} rows x {df.shape[1]} columns
        COLUMNS: {columns_list}
        COLUMN DETAILS:
        {dataset_info['column_summary']}
        SAMPLE ROWS (first 5, JSON): {json.dumps(safe_head)[:4000]}
        SUMMARY (numeric only): {stats_text[:4000]}

        USER QUESTION: {query}
        """

        # Online prompt is *schema + user-selected context only* (no implicit row samples).
        redacted_context = None
        redactions = []
        if selected_context is not None:
            redacted_context, redactions = redact_text(selected_context)

        online_prompt = f"""
        SYSTEM:
        {system_rules}

        DATASET NAME: {dataset_name}
        SHAPE: {df.shape[0]} rows x {df.shape[1]} columns
        COLUMNS: {columns_list}
        COLUMN DETAILS:
        {dataset_info['column_summary']}

        USER-SELECTED CONTEXT (redacted):
        {redacted_context or ''}

        USER QUESTION: {query}
        """

        try:
            text: Optional[str] = None
            # Online Gemini path only when explicitly allowed + confirmed.
            if gate.allowed and current_api_key and genai is not None:
                # Configure API key if provided and different from current
                if api_key and not self._configure_api_key(api_key):
                    return "Invalid Gemini API key provided. Please check your key and try again."

                if self.model is None:
                    # Try to configure once more with the effective key
                    if not self._configure_api_key(current_api_key):
                        # If we can't configure Gemini, fall back to local LLM
                        print("Gemini unavailable, falling back to Ollama for chat.")
                    else:
                        # reconfigured successfully
                        pass

                if self.model is not None:
                    log_online_event(
                        "gemini_call",
                        details={
                            "dataset": str(dataset_name),
                            "selected_chars": len(selected_context or ""),
                            "redactions": [{"kind": r.kind, "count": r.count} for r in (redactions or [])],
                        },
                    )
                    text = self._generate_with_retry(online_prompt)

            # If user tried to go online but did not meet the gate, be explicit.
            if allow_online and not gate.allowed:
                return (
                    "Online Gemini is disabled by default. To use Gemini, you must provide an API key, "
                    "select the exact text/snippet to send, and confirm sending it. "
                    f"(Blocked: {gate.reason})"
                )

            # OpenRouter LLM path when configured
            if not text:
                try:
                    from app.services.openrouter_service import openrouter_service

                    if openrouter_service.is_configured():
                        clean_q = (query or "").split("\n\nPREVIOUS CONVERSATION:")[0].split("\n\nDATASET CONTEXT:")[0].strip()
                        grounded_context = await self._offline_chat_fallback(df, query, dataset_name)
                        sample_rows_json = json.dumps(df.head(50).to_dict(orient="records"), default=str)[:6000]
                        or_prompt = (
                            f"DATASET: {dataset_name} ({df.shape[0]} rows x {df.shape[1]} columns)\n"
                            f"COLUMNS: {columns_list}\n"
                            f"DATASET ROWS (up to 50): {sample_rows_json}\n"
                            f"NUMERIC STATS:\n{stats_text[:2000]}\n"
                            f"COMPUTED ANALYTICAL FACTS:\n{grounded_context[:4000]}\n\n"
                            f"USER QUESTION: {clean_q}\n\n"
                            "Answer the user's question clearly and concisely using ONLY the dataset facts above. "
                            "Include relevant column or dataset names and exact metrics."
                        )
                        text = await openrouter_service.generate_completion(
                            or_prompt,
                            system=system_rules,
                            max_tokens=600,
                            temperature=0.2,
                        )
                except Exception as or_error:
                    logger.warning(f"OpenRouter fallback error in chat: {or_error}")
                    text = None

            # Local offline LLM path via Ollama when Gemini/OpenRouter is not available or failed
            if not text:
                try:
                    text = await ollama_service.generate(
                        offline_prompt,
                        system=system_rules,
                        temperature=0.25,
                        max_tokens=768,
                    )
                except Exception as ollama_error:
                    print(f"Ollama fallback error in chat: {ollama_error}")
                    text = None

            if not text:
                return await self._offline_chat_fallback(df, query, dataset_name)

            # If the model explicitly says it cannot answer from the dataset, keep that
            # answer (turned into a helpful, conversational reply) instead of replacing
            # it with an unrelated dashboard batch summary. This is what made greetings
            # and general questions look like the chatbot was broken.
            if self._is_insufficient_answer(text):
                return self._build_conversational_fallback(
                    query, dataset_name, df, columns_list
                )

            # Validate grounding: ensure at least one column name or dataset name is
            # referenced. Normalize separators so answers that say "Total Revenue"
            # still match a column stored as "total_revenue".
            lowered = self._normalize_grounding_text(text)
            dataset_stem = str(dataset_name).rsplit(".", 1)[0]
            grounded = (
                self._normalize_grounding_text(dataset_name) in lowered
                or self._normalize_grounding_text(dataset_stem) in lowered
                or any(
                    self._normalize_grounding_text(c) in lowered
                    for c in columns_list
                    if str(c).strip()
                )
            )
            if not grounded:
                return self._build_conversational_fallback(
                    query, dataset_name, df, columns_list
                )
            return text
        except Exception as e:
            print(f"Gemini/Ollama Error in chat: {str(e)}")
            return await self._offline_chat_fallback(df, query, dataset_name)

    @staticmethod
    def _normalize_grounding_text(value: Any) -> str:
        """Lowercase and normalize separators for loose grounding checks."""
        return " ".join(str(value).lower().replace("_", " ").replace("-", " ").split())

    @staticmethod
    def _is_insufficient_answer(text: str) -> bool:
        """Detect the model's explicit 'cannot answer from the dataset' reply."""
        lowered = (text or "").lower()
        markers = (
            "don't have enough information",
            "do not have enough information",
            "not enough information",
            "cannot answer",
            "can't answer",
            "unable to answer",
            "no information available",
        )
        return any(marker in lowered for marker in markers)

    def _build_conversational_fallback(
        self,
        query: str,
        dataset_name: str,
        df: pd.DataFrame,
        columns_list: List[str],
    ) -> str:
        """Friendly reply for greetings / questions not derivable from the dataset.

        Keeps the assistant on-topic and avoids dumping an unrelated dashboard
        batch report when the user says "hi" or asks something off-topic.
        """
        import re

        clean_query = (
            (query or "")
            .split("\n\nPREVIOUS CONVERSATION:")[0]
            .split("\n\nDATASET CONTEXT:")[0]
            .strip()
        )
        preview_cols = ", ".join(map(str, columns_list[:8]))
        suggestions = (
            "You can ask me things like:\n"
            "- \"What are the key trends?\"\n"
            "- \"Summarize the main findings\"\n"
            "- \"Find outliers or correlations\"\n"
            "- \"Compare Summer Cell A India Supplier 1\"\n"
            "- \"What is the average defect rate?\""
        )

        if re.fullmatch(r"(hi|hello|hey|yo|hola|namaste|good (morning|afternoon|evening))[!.\s]*",
                        clean_query.lower()):
            return (
                f"Hello! I'm **Clarivo AI**, analyzing **`{dataset_name}`** "
                f"({df.shape[0]:,} rows × {df.shape[1]} columns).\n\n"
                f"Columns I can work with: {preview_cols}.\n\n{suggestions}"
            )

        return (
            f"I couldn't find an answer to that in **`{dataset_name}`**.\n\n"
            f"I can only answer using this dataset's columns: {preview_cols}.\n\n"
            f"Try asking about a specific column, trend, correlation, outlier, or filter "
            f"combination.\n\n{suggestions}"
        )

    async def _offline_chat_fallback(self, df: pd.DataFrame, query: str, dataset_name: str) -> str:
        """
        Smart offline chat responder for AI Insights when Gemini/Ollama is not active.
        Supports dashboard filter/historical Q&A as well as general statistical Q&A.
        """
        import re
        from app.services.lightweight_ai_service import lightweight_ai_processor

        clean_query = (query or "").split("\n\nPREVIOUS CONVERSATION:")[0].split("\n\nDATASET CONTEXT:")[0].strip()
        q_low = clean_query.lower()

        # Check if dataset matches the Dashboard Insights schema (handles Title Case, snake_case, and single-col CSVs)
        dashboard_cols = {"Season", "Cell", "Country", "Supplier", "Period", "Total Production", "Total Revenue", "Defect Rate"}
        from app.services.dashboard_insights_service import (
            FILTER_COLUMNS,
            METRIC_COLUMNS,
            dashboard_insights_service,
            normalize_dashboard_dataframe,
        )

        work_df = normalize_dashboard_dataframe(df)
        if dashboard_cols.issubset(set(work_df.columns)):
            try:
                index = dashboard_insights_service.build_index(work_df)
                matched_filters: Dict[str, str] = {}
                for col in FILTER_COLUMNS:
                    for opt in index.filter_options.get(col, []):
                        if re.search(rf"\b{re.escape(opt.lower())}\b", q_low):
                            matched_filters[col] = opt
                            break

                # If user specified all 4 filter dimensions, return exact filter analysis
                if len(matched_filters) == 4:
                    res = await dashboard_insights_service.analyze_filter_combination(
                        season=matched_filters["Season"],
                        cell=matched_filters["Cell"],
                        country=matched_filters["Country"],
                        supplier=matched_filters["Supplier"],
                        df=work_df,
                        use_llm=False,
                    )
                    lines = [
                        f"**Dashboard Insights — {res['filter_key']}** (`{res['health_status'].upper()}`, Score: {res['health_score']}/100)",
                        "",
                        res["insights"]["executive_summary"],
                        "",
                        "**Current vs. Previous Metrics:**",
                    ]
                    for m in METRIC_COLUMNS:
                        c = res["comparisons"].get(m)
                        if c:
                            lines.append(f"* **{m}:** {c['previous_formatted']} -> {c['current_formatted']} ({c['delta_formatted']})")
                    if res["patterns"]:
                        lines.append("")
                        lines.append("**Detected Patterns:**")
                        for p in res["patterns"]:
                            lines.append(f"* **{p['pattern']}:** {p['detail']}")
                    if res["data_quality_issues"]:
                        lines.append("")
                        lines.append(f"**Data Quality Alerts ({len(res['data_quality_issues'])}):**")
                        for iss in res["data_quality_issues"][:4]:
                            lines.append(f"* {iss['message']}")
                    if res["insights"]["recommended_actions"]:
                        lines.append("")
                        lines.append("**Recommended Actions:**")
                        for act in res["insights"]["recommended_actions"]:
                            lines.append(f"* {act}")
                    return "\n".join(lines)

                # Route correlation/outlier/distribution queries to lightweight statistical analyzer
                stat_keywords = ("correlation", "relationship", "outlier", "anomaly", "anomalies", "statistic", "distribution")
                if not any(kw in q_low for kw in stat_keywords):
                    batch = await dashboard_insights_service.analyze_batch(df=work_df, use_llm=False)
                    meta = batch["batch_metadata"]
                    summary = batch["batch_summary"]
                    top = summary["top_performing"][:3]
                    risk = summary["highest_risk"][:3]
                    lines = [
                        f"**Clarivo Local AI Insights — `{dataset_name}`**",
                        f"Analyzed **{meta['dataset_rows']} rows** across **{meta['total_processed']} filter combinations** (`{summary['status_counts']}`).",
                        "",
                        "**Top Performing Combinations:**",
                    ]
                    for item in top:
                        lines.append(f"* **{item['filter_key']}** ({item['health_score']}/100): {item['summary']}")
                    lines.append("")
                    lines.append("**Highest Operational Risk:**")
                    for item in risk:
                        lines.append(f"* **{item['filter_key']}** ({item['health_score']}/100): {item['summary']}")
                    if summary["total_data_quality_issues"]:
                        lines.append("")
                        lines.append(f"**Data Quality Alerts:** {summary['total_data_quality_issues']} missing/invalid/normalized entries detected across filter slices.")
                    lines.append("")
                    lines.append("**Try asking:** *\"Analyze Summer Cell A India Supplier 1\"*, *\"Compare Winter Cell A USA Supplier 2\"*, or *\"Show correlations\"*.")
                    return "\n".join(lines)
            except Exception as dash_err:
                logger.warning(f"Dashboard chat fallback error: {dash_err}")

        # General statistical & analytical Q&A fallback
        if re.fullmatch(r"(hi|hello|hey|yo|hola|namaste)[!.\s]*", q_low):
            cols_preview = ", ".join(map(str, list(df.columns)[:10]))
            return (
                f"Hello! I'm **Clarivo Local AI** analyzing **`{dataset_name}`** ({df.shape[0]:,} rows × {df.shape[1]} columns: {cols_preview}).\n\n"
                "* Ask for an **\"overview\"** or **\"statistics\"** for dataset metrics.\n"
                "* Ask about **\"correlations\"**, **\"outliers\"**, or **\"data quality\"**.\n"
                "* Or open **Dashboard Insights** for interactive filter-by-filter & batch comparison."
            )

        try:
            return await lightweight_ai_processor.answer_question(df, clean_query or "overview")
        except Exception:
            return (
                f"Dataset '{dataset_name}' has {df.shape[0]:,} rows and {df.shape[1]} columns. "
                f"Columns: {', '.join(map(str, list(df.columns)[:10]))}."
            )

    async def generate_dataset_executive_summary_report(
        self,
        df: pd.DataFrame,
        dataset_name: str,
        computed_context: Optional[Dict[str, Any]] = None,
        api_key: str = None,
    ) -> Optional[str]:
        """Generate a long-form, A–L Dataset Executive Summary.

        This is intentionally structured and *grounded*: the model must
        only use the dataset facts provided (no external knowledge).
        Anything not derivable must be marked as: "Unknown (not inferable from data)".
        """
        # Use provided API key or fall back to configured key
        current_api_key = api_key or settings.GEMINI_API_KEY

        UNKNOWN = "Unknown (not inferable from data)"
        columns_list = list(df.columns)

        # Pull any durable metadata from computed_context (preferred over sampled df)
        meta = {}
        try:
            if isinstance(computed_context, dict):
                meta = computed_context.get('dataset_metadata') or computed_context.get('metadata') or {}
        except Exception:
            meta = {}

        # Prefer full dataset counts from metadata if available
        row_count = None
        col_count = None
        try:
            if isinstance(meta, dict):
                if meta.get('rows') is not None:
                    row_count = int(meta.get('rows'))
                if meta.get('columns') is not None:
                    col_count = int(meta.get('columns'))
        except Exception:
            row_count = None
            col_count = None
        if row_count is None:
            row_count = int(df.shape[0])
        if col_count is None:
            col_count = int(df.shape[1])

        # Data quality (prefer computed_context; fallback to df-derived)
        dq = {}
        try:
            if isinstance(computed_context, dict):
                analysis_ctx = computed_context.get('analysis')
                if isinstance(analysis_ctx, dict):
                    dq = analysis_ctx.get('data_quality') or {}
        except Exception:
            dq = {}

        expected_completeness: Optional[float] = None
        expected_missing_cells: Optional[int] = None
        try:
            if isinstance(dq, dict):
                c = dq.get('raw_completeness', dq.get('completeness'))
                if isinstance(c, (int, float)):
                    expected_completeness = float(c)
                mv = dq.get('raw_missing_values', dq.get('missing_values'))
                if isinstance(mv, (int, float)):
                    expected_missing_cells = int(mv)
        except Exception:
            expected_completeness = None
            expected_missing_cells = None

        missing_yes_no = "Unknown (not inferable from data)"
        dupes_yes_no = "Unknown (not inferable from data)"
        try:
            mv = dq.get('missing_values')
            if isinstance(mv, (int, float)):
                missing_yes_no = "yes" if int(mv) > 0 else "no"
        except Exception:
            pass
        try:
            dr = dq.get('duplicate_rows')
            if isinstance(dr, (int, float)):
                dupes_yes_no = "yes" if int(dr) > 0 else "no"
        except Exception:
            pass

        # Synthetic flag (only if explicitly provided in metadata)
        synthetic_flag: str
        try:
            if isinstance(meta, dict) and isinstance(meta.get('synthetic'), bool):
                synthetic_flag = "true" if meta.get('synthetic') else "false"
            elif isinstance(meta, dict) and isinstance(meta.get('is_synthetic'), bool):
                synthetic_flag = "true" if meta.get('is_synthetic') else "false"
            else:
                synthetic_flag = UNKNOWN
        except Exception:
            synthetic_flag = UNKNOWN

        # Source context from user (only if present in metadata)
        source_context = "None"
        try:
            if isinstance(meta, dict):
                for k in ('source_context', 'user_context', 'notes', 'description'):
                    v = meta.get(k)
                    if isinstance(v, str) and v.strip():
                        source_context = v.strip()
                        break
        except Exception:
            source_context = "None"
        if len(source_context) > 800:
            source_context = source_context[:800] + "..."

        # Time range (only if inferable from typed datetime columns)
        start_date = UNKNOWN
        end_date = UNKNOWN
        try:
            dt_cols = [c for c in df.columns if pd.api.types.is_datetime64_any_dtype(df[c])]
            if dt_cols:
                dt = df[dt_cols[0]].dropna()
                if not dt.empty:
                    mn = dt.min()
                    mx = dt.max()
                    start_date = str(mn)
                    end_date = str(mx)
        except Exception:
            pass

        # If no typed datetime was found, try parsing a clearly date/time-named column deterministically.
        # This remains facts-only: we only emit a range when parsing succeeds at high rate.
        if start_date == UNKNOWN and end_date == UNKNOWN:
            try:
                cand = None
                for c in df.columns:
                    cl = str(c).lower()
                    if 'date' in cl or 'time' in cl or 'timestamp' in cl:
                        cand = c
                        break
                if cand is not None:
                    s = df[cand].dropna()
                    if not s.empty:
                        parsed = pd.to_datetime(s.astype(str), errors='coerce', utc=False)
                        ok_rate = float(parsed.notna().mean())
                        if ok_rate >= 0.95:
                            start_date = str(parsed.min())
                            end_date = str(parsed.max())
            except Exception:
                pass

        def _build_column_schema(max_cols: int = 80) -> str:
            lines: List[str] = []
            cols = list(df.columns)
            for c in cols[:max_cols]:
                try:
                    s = df[c]
                    dtype = str(s.dtype)
                    null_pct = (float(s.isna().mean()) * 100.0) if len(df) else 0.0
                    # role_hint must not be inferred; keep unknown unless explicitly provided.
                    role_hint = UNKNOWN
                    lines.append(f"{c} | {dtype} | {null_pct:.2f}% | {role_hint}")
                except Exception:
                    lines.append(f"{c} | Unknown | Unknown | {UNKNOWN}")
            if len(cols) > max_cols:
                lines.append("...")
            return "\n".join(lines)

        column_schema = _build_column_schema(max_cols=80)

        def _split_sections(text: str) -> Dict[str, str]:
            """Return mapping A..L -> section text (without the label)."""
            out: Dict[str, str] = {}
            if not text:
                return out
            # Normalize line endings
            t = str(text).replace('\r\n', '\n').replace('\r', '\n')
            # Find headings like "A." at line start
            import re
            pattern = re.compile(r"(?m)^(?P<k>[A-L])\.(?P<rest>.*)$")
            matches = list(pattern.finditer(t))
            if not matches:
                return out
            for i, m in enumerate(matches):
                k = m.group('k')
                start = m.end()
                end = matches[i + 1].start() if i + 1 < len(matches) else len(t)
                body = (m.group('rest') + "\n" + t[start:end]).strip()
                out[k] = body.strip()
            return out

        def _contains_forbidden_language(lowered: str) -> bool:
            # Ban speculative/advisory/marketing wording. This is intentionally strict.
            forbidden = [
                "likely", "probably", "suggest", "we suggest", "recommend", "should", "could", "may want",
                "best practice", "optimize", "improve", "increase", "decrease", "reduce", "strategy",
                "actionable", "business implication", "roi", "kpi", "marketing", "advisory",
            ]
            return any(f in lowered for f in forbidden)

        def _validate_deterministic_report(text: str) -> Tuple[bool, List[str]]:
            reasons: List[str] = []
            cleaned = str(text or '').strip()
            if not cleaned:
                return False, ["empty"]

            lowered = cleaned.lower()

            # Must contain all A–L labels
            for ch in "abcdefghijkl":
                if f"{ch}." not in lowered:
                    reasons.append(f"missing {ch}.")
                    break

            # Must be at least 1000 characters (user requirement). Length must come from structure, not new facts.
            # Use a whitespace-collapsed length to avoid counting formatting padding.
            import re
            collapsed = re.sub(r"\s+", " ", cleaned).strip()
            if len(collapsed) < 1000:
                reasons.append("too short (<1000 characters)")

            # Must have Confidence Level line
            if "confidence level:" not in lowered:
                reasons.append("missing confidence level")
            elif not any(x in lowered for x in ("confidence level: low", "confidence level: medium", "confidence level: high")):
                reasons.append("invalid confidence level")

            # Must use the exact unknown phrase when unknown is stated (avoid legacy phrasing)
            if "not available from the data alone" in lowered:
                reasons.append("uses legacy unknown phrase")

            # Enforce the structural template that produces length without speculation.
            required_subheads = [
                "observed facts",
                "structural interpretation",
                "what cannot be inferred",
                "why it cannot be inferred",
                "analytical implications",
                "risks if misinterpreted",
            ]

            # No speculative/advisory language
            if _contains_forbidden_language(lowered):
                reasons.append("contains speculative/advisory language")

            # If synthetic explicitly true, must mention synthetic
            if synthetic_flag == "true" and "synthetic" not in lowered:
                reasons.append("synthetic flag true but not mentioned")

            # If no user source context, Purpose section must be Unknown
            sections = _split_sections(cleaned)
            if len(sections) < 12:
                reasons.append("could not parse all sections")
            else:
                # Each section must include the required subheadings.
                for k in "ABCDEFGHIJKL":
                    body = (sections.get(k) or "").lower()
                    for sub in required_subheads:
                        if sub not in body:
                            reasons.append(f"missing subheading '{sub}' in section {k}")
                            break
                    if reasons:
                        break

                # Never allow a bare Unknown: if Unknown appears, it must be accompanied by an explanation.
                # Operationally: require an "absence/missing/because/due to" justification in the same section.
                if not reasons:
                    for k in "ABCDEFGHIJKL":
                        body = (sections.get(k) or "")
                        body_l = body.lower()
                        if UNKNOWN.lower() in body_l:
                            # If Unknown appears, enforce explanation markers.
                            if not any(x in body_l for x in ("due to", "because", "absence", "missing", "not provided", "not present")):
                                reasons.append(f"unknown without explanation in section {k}")
                                break

                if source_context == "None":
                    b = sections.get('B', '')
                    if UNKNOWN.lower() not in b.lower():
                        reasons.append("B section must be Unknown without source context")

            # Verify row/col mentions match facts (if present)
            import re
            for m in re.finditer(r"(\d[\d,]*)\s+rows", lowered):
                n = int(m.group(1).replace(',', ''))
                if n != int(row_count):
                    reasons.append("row count mismatch")
                    break
            for m in re.finditer(r"(\d[\d,]*)\s+columns", lowered):
                n = int(m.group(1).replace(',', ''))
                if n != int(col_count):
                    reasons.append("column count mismatch")
                    break

            # Completeness: must not contradict itself. If mentioned more than once, all values must match.
            try:
                comp_vals: List[float] = []
                for m in re.finditer(r"completeness[^0-9]{0,24}(\d+(?:\.\d+)?)\s*%", lowered):
                    comp_vals.append(float(m.group(1)))
                # Also catch variants like "Completeness Score: 98%"
                for m in re.finditer(r"completeness\s+score[^0-9]{0,24}(\d+(?:\.\d+)?)\s*%", lowered):
                    comp_vals.append(float(m.group(1)))
                if comp_vals:
                    rounded = {round(v, 2) for v in comp_vals}
                    if len(rounded) > 1:
                        reasons.append("completeness contradicts itself")
                    # If an expected completeness is available, enforce that the reported value matches.
                    if expected_completeness is not None:
                        if abs(float(comp_vals[0]) - float(expected_completeness)) > 0.25:
                            reasons.append("completeness mismatch vs computed facts")
            except Exception:
                pass

            # Missing cells/values: must not contradict itself, and must match computed facts if present.
            try:
                miss_vals: List[int] = []
                for m in re.finditer(r"missing\s+cells[^0-9]{0,24}(\d[\d,]*)", lowered):
                    miss_vals.append(int(m.group(1).replace(',', '')))
                for m in re.finditer(r"missing\s+values[^0-9]{0,24}(\d[\d,]*)", lowered):
                    # Only treat as a global count if it looks like a scalar count (not a percent list)
                    miss_vals.append(int(m.group(1).replace(',', '')))
                if miss_vals:
                    if len(set(miss_vals)) > 1:
                        reasons.append("missing cells contradict themselves")
                    if expected_missing_cells is not None and miss_vals[0] != int(expected_missing_cells):
                        reasons.append("missing cells mismatch vs computed facts")
            except Exception:
                pass

            # If any quoted/backticked identifiers appear, ensure they are known columns (to prevent invented columns)
            allowed = {str(c) for c in columns_list}
            for m in re.finditer(r"[`\"']([^`\"']{1,80})[`\"']", cleaned):
                token = m.group(1).strip()
                if not token:
                    continue
                # Allow dataset name and the Unknown phrase
                if token == dataset_name or token.lower() == UNKNOWN.lower():
                    continue
                if token in allowed:
                    continue
                # Otherwise consider it a likely invented identifier.
                reasons.append(f"unknown quoted identifier: {token}")
                break

            return (len(reasons) == 0), reasons

        def _compact_computed_context(ctx: Optional[Dict[str, Any]], max_chars: int = 1800) -> str:
            if not ctx:
                return ""
            try:
                # Keep only high-signal parts; avoid large pattern dumps.
                basic = ctx.get('basic_stats') if isinstance(ctx, dict) else None
                dq = ctx.get('data_quality') if isinstance(ctx, dict) else None
                cor = ctx.get('correlations') if isinstance(ctx, dict) else None
                pat = ctx.get('patterns') if isinstance(ctx, dict) else None

                out: Dict[str, Any] = {}
                if isinstance(basic, dict):
                    out['basic_stats'] = {
                        k: basic.get(k) for k in (
                            'total_rows','total_columns','numerical_columns','categorical_columns','memory_usage_mb',
                            'binary_numeric_columns','continuous_numeric_columns'
                        ) if k in basic
                    }
                    ns = basic.get('numerical_summary')
                    if isinstance(ns, dict):
                        # keep only first few columns
                        out['numerical_summary'] = {k: ns.get(k) for k in list(ns.keys())[:6]}
                    cs = basic.get('categorical_summary')
                    if isinstance(cs, dict):
                        out['categorical_summary'] = {k: cs.get(k) for k in list(cs.keys())[:6]}

                if isinstance(dq, dict):
                    out['data_quality'] = {
                        k: dq.get(k) for k in (
                            'completeness','missing_values','duplicate_rows','row_uniqueness','avg_column_uniqueness'
                        ) if k in dq
                    }
                    mt = dq.get('missingness_by_column_top')
                    if isinstance(mt, list):
                        out['missingness_by_column_top'] = mt[:10]

                if isinstance(cor, dict):
                    sc = cor.get('strong_correlations')
                    if isinstance(sc, list):
                        out['strong_correlations'] = sc[:8]

                if isinstance(pat, dict):
                    det = pat.get('detected_patterns')
                    if isinstance(det, list):
                        # keep titles only to avoid huge descriptions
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
                return ""

        def _build_exec_summary_prompt(max_chars: int = 6000) -> str:
            # Deterministic rubric (trimmed but semantically identical to the user's spec)
            system_block = (
                "You are a deterministic data analysis engine.\n\n"
                "Your task is to generate a Dataset Executive Summary strictly from the provided dataset facts.\n\n"
                "ABSOLUTE RULES (do not violate):\n"
                "1. You may ONLY reference columns, row counts, and metadata explicitly provided.\n"
                "2. You must NOT invent sectors, industries, business purposes, or real-world context.\n"
                f"3. If information is not present, respond with: \"{UNKNOWN}.\" AND explain why it is unknown and what would be required to resolve it.\n"
                "4. Do NOT speculate, infer intent, or assume future applicability.\n"
                "5. Do NOT use marketing or advisory language.\n"
                "6. Prefer precision over completeness.\n"
                "7. Minimum length requirement: the full report must be at least 1000 characters (not words).\n"
                "8. If the dataset is synthetic, explicitly state that and restrict conclusions accordingly.\n"
                "9. If numeric facts (row count, column count) are provided, they must match exactly.\n"
                "10. Never contradict earlier statements within the same response.\n\n"
                "Failure to follow these rules is considered an incorrect response.\n"
            )

            # Callers pass a wrapper object: {dataset_metadata, analysis:{...}}.
            # For the prompt, we want the nested analysis payload as authoritative computed facts.
            computed_analysis = None
            try:
                if isinstance(computed_context, dict) and isinstance(computed_context.get('analysis'), dict):
                    computed_analysis = computed_context.get('analysis')
                else:
                    computed_analysis = computed_context
            except Exception:
                computed_analysis = computed_context

            computed_small = _compact_computed_context(computed_analysis, max_chars=1800)

            facts_block = (
                "DATASET FACTS:\n"
                f"- Dataset name: {dataset_name}\n"
                f"- Synthetic: {synthetic_flag}\n"
                f"- Rows (total): {row_count}\n"
                f"- Columns (total): {col_count}\n"
                f"- Rows analyzed for computed summaries (may be a sample): {int(df.shape[0])}\n"
                "- Column schema:\n"
                + column_schema
                + "\n"
                f"- Time range (if any): {start_date} → {end_date}\n"
            )

            facts_block += (
                f"- Missing values detected: {missing_yes_no}\n"
                f"- Duplicate rows detected: {dupes_yes_no}\n"
                f"- Source context provided by user: {source_context if source_context else 'None'}\n"
            )

            if computed_small:
                facts_block += "- Computed facts (compact JSON; authoritative within this request):\n" + computed_small + "\n"

            task_block = (
                "Generate a Dataset Executive Summary using the dataset facts above.\n\n"
                "Start the output with a short front-loaded block before section A labeled exactly:\n"
                "RED FLAGS (read first):\n"
                "- If any column has missingness >= 30% (see missingness_by_column_top in computed facts), list up to 3 such columns as red flags and state why it matters.\n"
                "- If no such columns exist in the facts, write: 'None detected from analyzed rows.'\n\n"
                "Follow this structure exactly for EVERY section A–L (these subheadings are mandatory and create length without new facts):\n"
                "- Observed Facts\n"
                "- Structural Interpretation (allowed: naming conventions, data types, missingness, correlation structure; forbidden: business intent/industry)\n"
                "- What Cannot Be Inferred\n"
                "- Why It Cannot Be Inferred\n"
                "- Analytical Implications\n"
                "- Risks if Misinterpreted\n\n"
                "UNKNOWN HANDLING (avoid repetition):\n"
                f"- You may use the exact phrase '{UNKNOWN}.' at most ONCE per section.\n"
                "- When multiple items are unknown, state the inference boundary once, then list items without repeating the phrase verbatim.\n\n"
                "NUMERIC CONSISTENCY (single source of truth):\n"
                "- If you report completeness, you MUST report it only in section E and only using the computed facts.\n"
                "- Do NOT recompute completeness from other numbers.\n\n"
                "SECTIONS (include every label A. through L.):\n"
                "A. Dataset Identity & Meaning\n"
                "B. Purpose & Intended Use\n"
                "C. Structure & Scale\n"
                "D. Key Variables (Signal vs Noise)\n"
                "E. Data Quality & Completeness\n"
                "F. Coverage & Representativeness\n"
                "G. High-Level Patterns & Anomalies\n"
                "H. Limitations & Risks (what can go wrong)\n"
                "I. Suitability for Analysis (allowed vs prohibited)\n"
                "J. Dependencies & Integration\n"
                "K. Freshness & Maintenance\n"
                "L. Actionability & Next Steps (procedural actions only; no repeating H/I)\n\n"
                "CONSTRAINTS:\n"
                "- Use only the provided dataset facts.\n"
                f"- If a section cannot be supported by the data, include: '{UNKNOWN}.' AND explain why it is unknown and what information would be required to resolve it.\n"
                "- Do not invent domain meaning or business intent.\n"
                "- Use factual, neutral language.\n\n"
                "LENGTH:\n"
                "- The total report MUST be at least 1000 characters.\n"
                "- Increase length ONLY by: separating facts from interpretation, explaining uncertainty, describing analytical implications and risks, and stating what additional information is required.\n\n"
                "End the report with:\n"
                "\"Confidence Level: Low / Medium / High\"\n"
                "based solely on data completeness and context availability.\n\n"
                "Before answering, internally verify:\n"
                "- All mentioned columns exist.\n"
                "- All numeric claims match dataset facts.\n"
                "- No external knowledge was used.\n\n"
                "If verification fails, output:\n"
                "\"Error: Insufficient or conflicting dataset facts.\"\n"
            )

            prompt = system_block + "\n" + facts_block + "\n" + task_block

            # Hard cap prompt: preserve rules + task; trim schema first.
            if len(prompt) > max_chars:
                # shrink schema
                shrink_schema = _build_column_schema(max_cols=40)
                prompt = prompt.replace(column_schema, shrink_schema)
            if len(prompt) > max_chars:
                # shrink source context
                if source_context and len(source_context) > 200:
                    prompt = prompt.replace(source_context, source_context[:200] + "...")
            if len(prompt) > max_chars and computed_small:
                # shrink computed facts
                prompt = prompt.replace(computed_small, computed_small[:900] + "...")
            if len(prompt) > max_chars:
                prompt = prompt[:max_chars] + "\n...(truncated to fit prompt cap)"

            return prompt

        system_rules = (
            "You are a deterministic data analysis engine. "
            f"If information is not present, respond with: {UNKNOWN}. "
            "Do NOT speculate. Do NOT use marketing/advisory language."
        )

        prompt = _build_exec_summary_prompt(max_chars=6000)

        def _validate_report(text: str) -> bool:
            ok, _reasons = _validate_deterministic_report(text)
            return ok

        try:
            async def _call_ai(prompt_text: str) -> Optional[str]:
                text: Optional[str] = None

                # Online Gemini path
                if current_api_key and genai is not None:
                    if api_key and not self._configure_api_key(api_key):
                        return None

                    if self.model is None:
                        if not self._configure_api_key(current_api_key):
                            print("Gemini unavailable, falling back to Ollama for executive summary.")

                    if self.model is not None:
                        text = self._generate_with_retry(prompt_text)

                # Local offline LLM path via Ollama
                if not text:
                    try:
                        text = await ollama_service.generate(
                            prompt_text,
                            system=system_rules,
                            temperature=0.0,
                            max_tokens=2600,
                            use_cache=False,
                        )
                    except Exception as ollama_error:
                        print(f"Ollama executive summary generation error: {ollama_error}")
                        text = None

                return str(text).strip() if text else None

            # Attempt 1
            first = await _call_ai(prompt)
            if first and _validate_report(first):
                return first

            # Attempt 2: stricter, explicitly forbid speculation/advice and require Unknown() when unsupported
            strict_prompt = (
                prompt
                + "\n\nSTRICT OUTPUT REQUIREMENTS (must follow):\n"
                + "- Output MUST include every section label A. through L.\n"
                + "- Output MUST be at least 1000 characters total.\n"
                + "- Every section MUST include all 6 mandatory subheadings (Observed Facts, Structural Interpretation, What Cannot Be Inferred, Why It Cannot Be Inferred, Analytical Implications, Risks if Misinterpreted).\n"
                + f"- Never output a bare '{UNKNOWN}'. If Unknown is used, it MUST be followed by an explanation (why unknown, what is missing, what would be needed).\n"
                + "- Do NOT use words: likely/probably/suggest/recommend/should/could/optimize/improve/strategy/actionable.\n"
                + "- End with exactly one line: 'Confidence Level: Low' or 'Confidence Level: Medium' or 'Confidence Level: High'.\n"
                + "- If you cannot comply, output exactly: 'Error: Insufficient or conflicting dataset facts.'\n"
            )

            second = await _call_ai(strict_prompt)
            if second and _validate_report(second):
                return second

            return None
        except Exception as e:
            print(f"Gemini/Ollama Error in executive summary: {str(e)}")
            return None

    async def suggest_preprocessing_plan(self, df: pd.DataFrame, instructions: str) -> Optional[Dict[str, Any]]:
        """Return a structured JSON plan for preprocessing given free-form instructions."""
        if not instructions:
            return None
        if self.model is None:
            return None

        dataset_info = self._prepare_dataset_summary(df, "active dataset")
        prompt = f"""
You are a data cleaning assistant. Based on the dataset profile and the user's goals,
produce a compact JSON plan describing how to clean the data.

Dataset columns: {dataset_info['column_summary']}
Missingness summary (first 10 columns): {df.isnull().sum().head(10).to_dict()}
User intent: {instructions}

Respond with JSON ONLY using this schema:
{{
  "nulls": {{
    "strategy": "none|drop_rows|fill_mean|fill_median|fill_zero|fill_mode|fill_constant",
    "fill_value": <number or null>,
    "per_column": {{"column_name": "strategy"}}
  }},
  "outliers": {{
    "enabled": true|false,
    "method": "zscore",
    "threshold": 3.0,
    "columns": ["optional list of column names"]
  }},
  "type_coercion": {{
    "overrides": {{"column_name": "numeric|integer|datetime|string"}}
  }}
}}
"""

        text = self._generate_with_retry(prompt)
        if not text:
            return None
        parsed = self._extract_json(text)
        return parsed

    def _extract_json(self, text: str) -> Optional[Dict[str, Any]]:
        """Try to parse JSON even if wrapped in prose."""
        if not text:
            return None
        try:
            return json.loads(text)
        except Exception:
            pass
        start = text.find('{')
        end = text.rfind('}')
        if start == -1 or end == -1 or end <= start:
            return None
        try:
            return json.loads(text[start:end + 1])
        except Exception:
            return None
    
    async def recommend_visualizations(self, df: pd.DataFrame, dataset_name: str) -> List[Dict[str, Any]]:
        """Get AI-powered visualization recommendations"""
        if self.model is None:
            return self._generate_fallback_recommendations(df)
        dataset_info = self._prepare_dataset_summary(df, dataset_name)
        
        prompt = f"""
        As a data visualization expert, recommend the best charts for this dataset:

        Dataset: {dataset_name}
        Shape: {df.shape[0]} rows, {df.shape[1]} columns
        
        Columns and Types:
        {dataset_info['column_summary']}
        
        Data Sample:
        {df.head(3).to_string()[:2000]}
        
        Please recommend 3-5 specific visualizations that would be most insightful for this data.
        For each recommendation, provide:
        1. Chart type (histogram, scatter, bar, line, heatmap, etc.)
        2. Which columns to use (x-axis, y-axis, color grouping)
        3. Why this visualization would be valuable
        4. What insights it might reveal
        
        Format your response as a JSON array with this structure:
        [
            {
                "chart_type": "scatter",
                "x_column": "column_name",
                "y_column": "column_name", 
                "group_by": "optional_column_name",
                "title": "Descriptive title",
                "reasoning": "Why this chart is recommended",
                "insights": "What insights this might reveal"
            }
        ]
        
        Only recommend visualizations that make sense for the actual columns in this dataset.
        """
        
        try:
            response_text = self._generate_with_retry(prompt) or ""
            
            # Find JSON array in the response
            start_idx = response_text.find('[')
            end_idx = response_text.rfind(']') + 1
            
            if start_idx != -1 and end_idx != -1:
                json_str = response_text[start_idx:end_idx]
                recommendations = json.loads(json_str)
                return recommendations
            else:
                # Fallback: parse text response into structured format
                return self._parse_text_recommendations(response_text)
                
        except Exception as e:
            # Fallback recommendations based on data types
            return self._generate_fallback_recommendations(df)
    
    async def generate_chart_insights(self, df: pd.DataFrame, chart_type: str, 
                                    x_column: str = None, y_column: str = None, 
                                    group_by: str = None) -> str:
        """Generate insights about a specific chart"""
        if self.model is None:
            return "Local insight: chart generated successfully."
        # Calculate relevant statistics for the chart
        chart_data_summary = self._get_chart_data_summary(df, chart_type, x_column, y_column, group_by)
        
        prompt = f"""
        Analyze this chart and provide insights:
        
        Chart Type: {chart_type}
        X-axis: {x_column or 'N/A'}
        Y-axis: {y_column or 'N/A'}
        Grouping: {group_by or 'N/A'}
        
        Data Summary for this chart:
        {chart_data_summary}
        
        Please provide:
        1. What this chart shows
        2. Key patterns or trends visible
        3. Notable outliers or anomalies
        4. Business implications or actionable insights
        5. Recommendations for further analysis
        
        Keep the response concise but insightful, suitable for a business audience.
        """
        
        try:
            response = self.model.generate_content(prompt)
            return response.text
        except Exception as e:
            return f"Chart created successfully. Analysis unavailable: {str(e)}"
    
    def _prepare_dataset_summary(self, df: pd.DataFrame, dataset_name: str) -> Dict[str, Any]:
        """Prepare a comprehensive dataset summary for Gemini"""
        
        column_summary = []
        for col in df.columns:
            col_data = df[col]
            summary = {
                'name': col,
                'type': str(col_data.dtype),
                'non_null': int(col_data.count()),
                'null_count': int(col_data.isnull().sum()),
                'unique_values': int(col_data.nunique())
            }
            
            if pd.api.types.is_numeric_dtype(col_data):
                summary.update({
                    'mean': float(col_data.mean()) if not col_data.empty else None,
                    'min': float(col_data.min()) if not col_data.empty else None,
                    'max': float(col_data.max()) if not col_data.empty else None
                })
            elif col_data.dtype == 'object':
                # Get top values for categorical data
                top_values = col_data.value_counts().head(3).to_dict()
                summary['top_values'] = {str(k): int(v) for k, v in top_values.items()}
            
            column_summary.append(summary)
        
        return {
            'column_summary': '\n'.join([
                f"- {col['name']} ({col['type']}): {col['non_null']} non-null, {col['unique_values']} unique"
                + (f", mean: {col.get('mean', 'N/A')}" if 'mean' in col else "")
                + (f", top values: {col.get('top_values', {})}" if 'top_values' in col else "")
                for col in column_summary
            ])
        }
    
    def _extract_recommendations(self, analysis_text: str) -> List[str]:
        """Extract actionable recommendations from analysis text"""
        # Simple extraction - look for numbered lists or bullet points
        lines = analysis_text.split('\n')
        recommendations = []
        
        for line in lines:
            line = line.strip()
            if (line.startswith(('•', '-', '*')) or 
                any(line.startswith(f"{i}.") for i in range(1, 10))):
                recommendations.append(line)
        
        return recommendations[:5]  # Limit to top 5 recommendations
    
    def _parse_text_recommendations(self, text: str) -> List[Dict[str, Any]]:
        """Parse text recommendations into structured format"""
        # Fallback parsing for when JSON extraction fails
        return [
            {
                "chart_type": "histogram",
                "title": "Data Distribution Analysis",
                "reasoning": "Understand the distribution of your numeric variables",
                "insights": "Identify patterns, outliers, and data quality issues"
            }
        ]
    
    def _generate_fallback_recommendations(self, df: pd.DataFrame) -> List[Dict[str, Any]]:
        """Generate basic recommendations when AI analysis fails"""
        recommendations = []
        
        numeric_cols = df.select_dtypes(include=['number']).columns.tolist()
        categorical_cols = df.select_dtypes(include=['object']).columns.tolist()
        
        if len(numeric_cols) >= 2:
            recommendations.append({
                "chart_type": "scatter",
                "x_column": numeric_cols[0],
                "y_column": numeric_cols[1],
                "title": f"{numeric_cols[1]} vs {numeric_cols[0]}",
                "reasoning": "Explore relationship between numeric variables",
                "insights": "Identify correlations and patterns"
            })
        
        if len(numeric_cols) >= 1:
            recommendations.append({
                "chart_type": "histogram",
                "x_column": numeric_cols[0],
                "title": f"Distribution of {numeric_cols[0]}",
                "reasoning": "Understand data distribution",
                "insights": "Identify outliers and data patterns"
            })
        
        if len(categorical_cols) >= 1 and len(numeric_cols) >= 1:
            recommendations.append({
                "chart_type": "bar",
                "x_column": categorical_cols[0],
                "y_column": numeric_cols[0],
                "title": f"{numeric_cols[0]} by {categorical_cols[0]}",
                "reasoning": "Compare values across categories",
                "insights": "Identify top performers and trends"
            })
        
        return recommendations
    
    def _get_chart_data_summary(self, df: pd.DataFrame, chart_type: str, 
                               x_column: str = None, y_column: str = None, 
                               group_by: str = None) -> str:
        """Get relevant data summary for chart analysis"""
        
        summary_parts = []
        
        if x_column and x_column in df.columns:
            x_data = df[x_column]
            summary_parts.append(f"X-axis ({x_column}): {x_data.count()} values, {x_data.nunique()} unique")
            
            if pd.api.types.is_numeric_dtype(x_data):
                summary_parts.append(f"  Range: {x_data.min():.2f} to {x_data.max():.2f}")
        
        if y_column and y_column in df.columns:
            y_data = df[y_column]
            summary_parts.append(f"Y-axis ({y_column}): {y_data.count()} values, {y_data.nunique()} unique")
            
            if pd.api.types.is_numeric_dtype(y_data):
                summary_parts.append(f"  Range: {y_data.min():.2f} to {y_data.max():.2f}")
        
        if group_by and group_by in df.columns:
            group_data = df[group_by]
            summary_parts.append(f"Grouping ({group_by}): {group_data.nunique()} categories")
        
        return '\n'.join(summary_parts) if summary_parts else "No specific data summary available"


# Global service instance
gemini_service = GeminiService()