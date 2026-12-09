"""
Enhanced AI Insights Service with RAG Integration
Generates comprehensive insights using RAG-augmented prompts and OLLAMA
"""

import pandas as pd
import numpy as np
import logging
from typing import Dict, List, Any, Optional
import asyncio
from datetime import datetime
import hashlib
import time

from app.services.rag_service import rag_pipeline
from app.services.ollama_service import ollama_service
from app.services.gemini_service import gemini_service
from app.services.lightweight_ai_service import lightweight_ai_processor

logger = logging.getLogger(__name__)


class EnhancedInsightsService:
    """
    Enhanced insights generation with RAG pipeline and streaming responses
    """
    
    def __init__(self):
        self.rag_pipeline = rag_pipeline
        self.response_cache = {}
        self._cache_ttl_sec = 5 * 60

    def _dataset_fingerprint(self, df: pd.DataFrame) -> str:
        """Cheap fingerprint to detect dataset changes without hashing full data."""
        try:
            head = df.head(50)
            payload = {
                "rows": int(len(df)),
                "cols": int(len(df.columns)),
                "columns": list(map(str, df.columns.tolist())),
                "head": head.to_json(orient="split", default_handler=str),
            }
            raw = (str(payload)).encode("utf-8", errors="ignore")
            return hashlib.sha1(raw).hexdigest()
        except Exception:
            return f"rows={len(df)}|cols={len(df.columns)}|cols={','.join(map(str, df.columns.tolist()))}"

    def _get_cached(self, dataset_id: str, fingerprint: str, *, options: Optional[Dict[str, Any]] = None) -> Optional[Dict[str, Any]]:
        cached = self.response_cache.get(dataset_id)
        if not cached:
            return None
        cached_at = float((cached.get("metadata") or {}).get("cached_at", 0.0) or 0.0)
        if not cached_at or (time.time() - cached_at) > self._cache_ttl_sec:
            return None
        if ((cached.get("metadata") or {}).get("dataset_fingerprint") or "") != fingerprint:
            return None
        if options is not None:
            cached_opts = (cached.get("metadata") or {}).get("options") or {}
            if dict(cached_opts) != dict(options):
                return None
        cached["metadata"] = dict(cached.get("metadata") or {})
        cached["metadata"]["cached"] = True
        return cached

    def _build_fast_profile(
        self,
        df: pd.DataFrame,
        max_numeric_cols: int = 10,
        max_categorical_cols: int = 10,
        top_values: int = 5,
    ) -> Dict[str, Any]:
        """Build a compact dataset profile for LLM prompts (fast + bounded)."""
        numeric_cols = df.select_dtypes(include=[np.number]).columns.tolist()
        categorical_cols = df.select_dtypes(include=["object", "category", "bool"]).columns.tolist()

        # Keep prompts bounded even for wide tables.
        numeric_cols = numeric_cols[:max_numeric_cols]
        categorical_cols = categorical_cols[:max_categorical_cols]

        profile: Dict[str, Any] = {
            "shape": {"rows": int(len(df)), "columns": int(len(df.columns))},
            "columns": {
                "numeric": numeric_cols,
                "categorical": categorical_cols,
                "total": int(len(df.columns)),
            },
            "quality": {
                "missing_values": int(df.isna().sum().sum()),
                "missing_percentage": float((df.isna().sum().sum() / max(1, (len(df) * len(df.columns)))) * 100),
                "duplicate_rows": int(df.duplicated().sum()) if len(df) else 0,
            },
            "numeric_summary": {},
            "categorical_top_values": {},
        }

        if numeric_cols:
            try:
                desc = df[numeric_cols].describe(percentiles=[0.25, 0.5, 0.75]).to_dict()
                for col in numeric_cols:
                    profile["numeric_summary"][col] = {
                        "min": float(desc.get(col, {}).get("min", np.nan)),
                        "p25": float(desc.get(col, {}).get("25%", np.nan)),
                        "median": float(desc.get(col, {}).get("50%", np.nan)),
                        "mean": float(desc.get(col, {}).get("mean", np.nan)),
                        "p75": float(desc.get(col, {}).get("75%", np.nan)),
                        "max": float(desc.get(col, {}).get("max", np.nan)),
                        "std": float(desc.get(col, {}).get("std", np.nan)),
                        "count": int(desc.get(col, {}).get("count", 0) or 0),
                    }
            except Exception:
                pass

        for col in categorical_cols:
            try:
                vc = df[col].astype(str).value_counts(dropna=False).head(top_values)
                profile["categorical_top_values"][col] = {str(k): int(v) for k, v in vc.to_dict().items()}
            except Exception:
                continue

        return profile

    def _generate_simple_prompt(self, df: pd.DataFrame) -> str:
        profile = self._build_fast_profile(df)
        return (
            "Analyze this dataset profile and provide concise business insights.\n\n"
            f"Profile JSON:\n{profile}\n\n"
            "Return 5-7 insights as bullet points. Each insight: short title + 1-2 sentences."
        )

    def _generate_insights_prompt(self, dataset_id: str, df: pd.DataFrame) -> str:
        profile = self._build_fast_profile(df)
        return (
            "You are a senior data analyst helping a business user. "
            "Use only the provided dataset profile; do not invent values.\n\n"
            f"Dataset ID: {dataset_id}\n"
            f"Dataset Profile (JSON):\n{profile}\n\n"
            "Output format:\n"
            "- 5 to 7 numbered insights (1., 2., ...)\n"
            "- Each insight must have a short title and a concise, actionable description\n"
            "- Prefer insights about: key metrics ranges, skews/outliers hints, missing data risks, segmentation, next analyses\n"
            "- Keep total response under ~500 words."
        )
    
    async def generate_comprehensive_insights(
        self,
        dataset_id: str,
        df: pd.DataFrame,
        use_ollama: bool = True,
        use_gemini: bool = False
    ) -> Dict[str, Any]:
        """
        Generate comprehensive insights using RAG + AI
        Gracefully falls back if AI services unavailable
        """
        try:
            fingerprint = self._dataset_fingerprint(df)
            cache_opts = {"use_ollama": bool(use_ollama), "use_gemini": bool(use_gemini)}
            cached = self._get_cached(dataset_id, fingerprint, options=cache_opts)
            if cached is not None:
                return cached

            # Get baseline insights from lightweight processor (always works)
            baseline_insights = await lightweight_ai_processor.generate_insights(df)
            
            # RAG context is optional; do not rebuild repeatedly.
            rag_context_built = dataset_id in getattr(self.rag_pipeline, "dataset_metadata", {})
            if use_ollama and use_gemini:
                # No-op: params kept for API compatibility.
                pass

            if not rag_context_built:
                try:
                    await self.rag_pipeline.build_dataset_context(dataset_id, df)
                    rag_context_built = True
                    logger.info(f"✓ RAG context built for {dataset_id}")
                except Exception as e:
                    logger.warning(f"RAG context building failed (optional): {e}")
            
            # Build a compact, bounded prompt (avoid huge prompts for wide tables)
            ai_insights: List[Dict[str, Any]] = []
            ai_response: Optional[str] = None
            ai_model_used: Optional[str] = None

            prompt = self._generate_insights_prompt(dataset_id, df)
            
            # Try OLLAMA first (even if RAG isn't available)
            if use_ollama and prompt:
                try:
                    health = await ollama_service.health_check()
                    if health.get("available"):
                        ai_response = await ollama_service.generate(
                            prompt=prompt,
                            system="You are an expert data analyst. Provide detailed, actionable insights about datasets. "
                                   "Focus on patterns, anomalies, and business value. Be specific and data-driven.",
                            temperature=0.3,
                            max_tokens=700
                        )
                        if ai_response:
                            ai_insights = self._parse_insights_from_text(ai_response)
                            ai_model_used = "ollama"
                            logger.info(f"✓ Generated insights with OLLAMA for {dataset_id}")
                    else:
                        logger.warning(f"OLLAMA not available: {health.get('error', 'unknown')}")
                except Exception as e:
                    logger.warning(f"OLLAMA generation failed: {e}")
            
            # Fallback to Gemini if OLLAMA not available/failed
            if not ai_response and use_gemini:
                try:
                    simple_prompt = self._generate_simple_prompt(df)
                    ai_response = gemini_service._generate_with_retry(simple_prompt)
                    if ai_response:
                        ai_insights = self._parse_insights_from_text(ai_response)
                        ai_model_used = "gemini"
                        logger.info(f"✓ Generated insights with Gemini for {dataset_id}")
                except Exception as e:
                    logger.warning(f"Gemini fallback also failed: {e}")
            
            # Combine insights - ALWAYS return something
            combined_insights = {
                "dataset_id": dataset_id,
                "timestamp": datetime.now().isoformat(),
                "baseline_insights": baseline_insights,
                "ai_insights": ai_insights,
                "ai_response": ai_response,
                "metadata": {
                    "rows": len(df),
                    "columns": len(df.columns),
                    "data_quality": await self._assess_data_quality(df),
                    "ai_model": ai_model_used or "lightweight",
                    "ai_available": bool(ai_response),
                    "cached_at": time.time(),
                    "dataset_fingerprint": fingerprint,
                    "options": cache_opts,
                },
                "rag_context_used": rag_context_built,
                "status": "success" if baseline_insights else "warning"
            }
            
            # Cache the insights
            self.response_cache[dataset_id] = combined_insights
            
            logger.info(f"✓ Insights generated for {dataset_id} (model: {ai_model_used or 'baseline only'})")
            return combined_insights
        
        except Exception as e:
            logger.error(f"Error generating comprehensive insights: {e}", exc_info=True)
            # Absolute fallback - get baseline insights
            try:
                baseline = await lightweight_ai_processor.generate_insights(df)
            except:
                baseline = []
            
            return {
                "dataset_id": dataset_id,
                "baseline_insights": baseline,
                "ai_insights": [],
                "ai_response": None,
                "metadata": {
                    "rows": len(df),
                    "columns": len(df.columns),
                    "ai_model": "none",
                    "ai_available": False
                },
                "status": "warning",
                "warning": str(e)
            }
    
    async def generate_streaming_insights(
        self,
        dataset_id: str,
        df: pd.DataFrame,
        question: Optional[str] = None
    ):
        """
        Generate insights with streaming response for better UX
        Yields insights as they are generated
        """
        try:
            fingerprint = self._dataset_fingerprint(df)
            cached = self._get_cached(dataset_id, fingerprint, options={"use_ollama": True, "use_gemini": False})
            if cached is not None:
                # Stream cached results immediately
                yield {
                    "type": "baseline_insights",
                    "data": cached.get("baseline_insights") or [],
                    "timestamp": datetime.now().isoformat(),
                    "cached": True,
                }
                if cached.get("ai_insights"):
                    yield {
                        "type": "ai_insights",
                        "data": cached.get("ai_insights") or [],
                        "raw_response": cached.get("ai_response"),
                        "timestamp": datetime.now().isoformat(),
                        "cached": True,
                    }
                yield {
                    "type": "complete",
                    "message": "Insights generation complete",
                    "timestamp": datetime.now().isoformat(),
                    "cached": True,
                }
                return

            # Build RAG context only if missing; keep it non-blocking for wide tables.
            if dataset_id not in getattr(self.rag_pipeline, "dataset_metadata", {}):
                try:
                    await self.rag_pipeline.build_dataset_context(dataset_id, df)
                except Exception as e:
                    logger.warning(f"RAG context build skipped/failed: {e}")
            
            # Generate initial baseline insights
            baseline_insights = await lightweight_ai_processor.generate_insights(df)
            yield {
                "type": "baseline_insights",
                "data": baseline_insights,
                "timestamp": datetime.now().isoformat()
            }

            # Build a compact prompt; optionally focus on the user's question.
            prompt = self._generate_insights_prompt(dataset_id, df)
            if question:
                prompt += f"\n\nUser focus question: {question}\nPrioritize insights that directly help answer this question."
            
            yield {
                "type": "status",
                "message": "Generating AI insights...",
                "timestamp": datetime.now().isoformat()
            }
            
            # Get AI response (bounded for speed)
            ai_response = await ollama_service.generate(
                prompt=prompt,
                system="You are a data analyst. Provide concise, high-signal insights for a business audience.",
                temperature=0.2,
                max_tokens=700
            )
            
            if ai_response:
                ai_insights = self._parse_insights_from_text(ai_response)
                yield {
                    "type": "ai_insights",
                    "data": ai_insights,
                    "raw_response": ai_response,
                    "timestamp": datetime.now().isoformat()
                }

                # Cache combined result for subsequent requests
                self.response_cache[dataset_id] = {
                    "dataset_id": dataset_id,
                    "timestamp": datetime.now().isoformat(),
                    "baseline_insights": baseline_insights,
                    "ai_insights": ai_insights,
                    "ai_response": ai_response,
                    "metadata": {
                        "rows": len(df),
                        "columns": len(df.columns),
                        "cached_at": time.time(),
                        "dataset_fingerprint": fingerprint,
                        "options": {"use_ollama": True, "use_gemini": False},
                    },
                    "rag_context_used": dataset_id in getattr(self.rag_pipeline, "dataset_metadata", {}),
                    "status": "success",
                }
            
            yield {
                "type": "complete",
                "message": "Insights generation complete",
                "timestamp": datetime.now().isoformat()
            }
        
        except Exception as e:
            logger.error(f"Error in streaming insights: {e}")
            yield {
                "type": "error",
                "error": str(e),
                "timestamp": datetime.now().isoformat()
            }
    
    async def answer_dataset_question(
        self,
        dataset_id: str,
        df: pd.DataFrame,
        question: str
    ) -> Dict[str, Any]:
        """
        Answer specific questions about a dataset using RAG
        """
        try:
            # Retrieve relevant context
            relevant_rows = await self.rag_pipeline.retrieve_relevant_context(
                dataset_id, question, top_k=5
            )
            
            # Build context-aware prompt
            context_text = ""
            if relevant_rows:
                context_text = "\n\nRelevant Data:\n"
                for row in relevant_rows:
                    context_text += f"- {row['text']}\n"
            
            prompt = f"""
Dataset Analysis Question:
{question}

Dataset Context:
- Total rows: {len(df)}
- Total columns: {len(df.columns)}
- Column names: {', '.join(df.columns.tolist())}
{context_text}

Please provide a direct, data-driven answer to the question. Focus on facts from the data.
"""
            
            # Get answer
            answer = await ollama_service.generate(
                prompt=prompt,
                system="You are a data analyst. Answer questions about datasets directly and concisely.",
                temperature=0.2,  # Very focused for Q&A
                max_tokens=500
            )
            
            return {
                "question": question,
                "answer": answer,
                "relevant_samples": relevant_rows,
                "timestamp": datetime.now().isoformat()
            }
        
        except Exception as e:
            logger.error(f"Error answering question: {e}")
            return {
                "question": question,
                "error": str(e),
                "answer": "Unable to generate answer at this time."
            }
    
    def _parse_insights_from_text(self, text: str) -> List[Dict[str, Any]]:
        """Parse AI-generated text into structured insights"""
        try:
            insights = []
            
            # Split by common delimiters
            lines = text.split('\n')
            current_insight = None
            
            for line in lines:
                line = line.strip()
                if not line:
                    continue
                
                # Detect insight headers (numbered or bulleted)
                if any(line.startswith(prefix) for prefix in ['1.', '2.', '3.', '4.', '5.', '•', '-', '*']):
                    if current_insight:
                        insights.append(current_insight)
                    
                    current_insight = {
                        "title": line.lstrip('0123456789.•-* '),
                        "description": "",
                        "type": "ai_generated",
                        "priority": "medium"
                    }
                elif current_insight:
                    current_insight["description"] += line + " "
            
            # Add last insight
            if current_insight:
                insights.append(current_insight)
            
            return insights[:10]  # Limit to 10 insights
        
        except Exception as e:
            logger.warning(f"Error parsing insights: {e}")
            return []
    
    async def _assess_data_quality(self, df: pd.DataFrame) -> Dict[str, Any]:
        """Assess data quality metrics"""
        try:
            return {
                "completeness_percentage": float((df.notna().sum().sum() / (len(df) * len(df.columns))) * 100),
                "duplicate_rows": int(df.duplicated().sum()),
                "missing_values": int(df.isna().sum().sum()),
                "unique_columns": len(df.columns),
                "total_rows": len(df)
            }
        except Exception as e:
            logger.error(f"Error assessing data quality: {e}")
            return {}
    
    def get_cached_insights(self, dataset_id: str) -> Optional[Dict[str, Any]]:
        """Retrieve cached insights"""
        return self.response_cache.get(dataset_id)
    
    def clear_cache(self, dataset_id: Optional[str] = None):
        """Clear cached insights"""
        if dataset_id:
            self.response_cache.pop(dataset_id, None)
            self.rag_pipeline.clear_cache(dataset_id)
        else:
            self.response_cache.clear()
            self.rag_pipeline.clear_cache()


# Global instance
enhanced_insights_service = EnhancedInsightsService()
