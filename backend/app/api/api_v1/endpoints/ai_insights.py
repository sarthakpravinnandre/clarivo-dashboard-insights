"""
AI Insights API endpoints with RAG pipeline integration
Provides enhanced insights generation using RAG + OLLAMA
"""
from fastapi import APIRouter, HTTPException
from fastapi.responses import StreamingResponse
from typing import Any, Dict, Optional
import logging
import json
import math
import numpy as np
import pandas as pd
from app.services.lightweight_ai_service import lightweight_ai_processor
from app.services.enhanced_insights_service import enhanced_insights_service
from app.services.rag_service import rag_pipeline
from app.services.data_operations import data_operations
from app.services.sqlite_service import sqlite_service

logger = logging.getLogger(__name__)

router = APIRouter()


def _to_native_python(obj: Any) -> Any:
    """Recursively convert numpy/pandas scalars to native JSON-safe Python types."""
    if isinstance(obj, dict):
        return {str(k): _to_native_python(v) for k, v in obj.items()}
    if isinstance(obj, (list, tuple, set)):
        return [_to_native_python(v) for v in obj]
    if isinstance(obj, np.bool_):
        return bool(obj)
    if isinstance(obj, np.integer):
        return int(obj)
    if isinstance(obj, np.floating):
        val = float(obj)
        return val if math.isfinite(val) else None
    if isinstance(obj, float):
        return obj if math.isfinite(obj) else None
    if isinstance(obj, np.ndarray):
        return [_to_native_python(v) for v in obj.tolist()]
    if isinstance(obj, pd.Timestamp):
        return obj.isoformat()
    if obj is pd.NA:
        return None
    return obj


async def _get_df_for_ai(dataset_id: str):
    """Load a DataFrame for AI endpoints without freezing on large datasets."""
    metadata = await sqlite_service.get_dataset_metadata(dataset_id)
    rows = int((metadata or {}).get('rows') or 0)
    # For large datasets, always sample a bounded slice
    if rows and rows > 100_000:
        df = await data_operations.get_dataset_sample(dataset_id, limit=15_000, offset=0)
    else:
        df = await data_operations.retrieve_dataset(dataset_id)
    if df is not None and "_row_id" in df.columns:
        df = df.drop(columns=["_row_id"])
    return df


@router.post("/{dataset_id}/analyze_patterns")
async def analyze_data_patterns(dataset_id: str):
    """Analyze patterns in the dataset using lightweight AI"""
    try:
        df = await _get_df_for_ai(dataset_id)
        
        if df is None or df.empty:
            raise HTTPException(status_code=404, detail="Dataset not found or empty")
        
        # Analyze patterns
        patterns = await lightweight_ai_processor.analyze_patterns(df)
        
        return _to_native_python({
            "dataset_id": dataset_id,
            "patterns": patterns,
            "analysis_timestamp": "2024-01-01T00:00:00Z"  # Current timestamp would be added
        })
        
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error analyzing patterns for dataset {dataset_id}: {str(e)}")
        raise HTTPException(status_code=500, detail=f"Error analyzing patterns: {str(e)}")


@router.post("/{dataset_id}/find_outliers")
async def find_data_outliers(dataset_id: str, column: Optional[str] = None, method: str = "iqr"):
    """Find outliers in dataset columns using statistical methods"""
    try:
        df = await _get_df_for_ai(dataset_id)
        
        if df is None or df.empty:
            raise HTTPException(status_code=404, detail="Dataset not found or empty")
        
        # Find outliers
        outliers_result = await lightweight_ai_processor.find_outliers(df, column=column, method=method)
        
        return _to_native_python({
            "dataset_id": dataset_id,
            "outliers": outliers_result,
            "method": method,
            "column": column,
            "analysis_timestamp": "2024-01-01T00:00:00Z"
        })
        
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error finding outliers for dataset {dataset_id}: {str(e)}")
        raise HTTPException(status_code=500, detail=f"Error finding outliers: {str(e)}")


@router.post("/{dataset_id}/detect_anomalies")
async def detect_data_anomalies(dataset_id: str):
    """Detect anomalies in the dataset"""
    try:
        df = await _get_df_for_ai(dataset_id)
        
        if df is None or df.empty:
            raise HTTPException(status_code=404, detail="Dataset not found or empty")
        
        # Detect anomalies
        anomalies = await lightweight_ai_processor.detect_anomalies(df)
        
        return _to_native_python({
            "dataset_id": dataset_id,
            "anomalies": anomalies,
            "anomaly_count": len(anomalies),
            "analysis_timestamp": "2024-01-01T00:00:00Z"
        })
        
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error detecting anomalies for dataset {dataset_id}: {str(e)}")
        raise HTTPException(status_code=500, detail=f"Error detecting anomalies: {str(e)}")


@router.post("/{dataset_id}/generate_insights")
async def generate_data_insights(dataset_id: str, use_rag: bool = True, use_ollama: bool = True):
    """Generate human-readable insights about the dataset with RAG pipeline"""
    try:
        df = await _get_df_for_ai(dataset_id)
        
        if df is None or df.empty:
            raise HTTPException(status_code=404, detail="Dataset not found or empty")
        
        if use_rag:
            # Use enhanced RAG-based insights
            insights = await enhanced_insights_service.generate_comprehensive_insights(
                dataset_id=dataset_id,
                df=df,
                use_ollama=use_ollama
            )
        else:
            # Fallback to lightweight insights
            baseline_insights = await lightweight_ai_processor.generate_insights(df)
            insights = {
                "dataset_id": dataset_id,
                "insights": baseline_insights,
                "insight_count": len(baseline_insights),
                "rag_context_used": False
            }
        
        return _to_native_python(insights)
        
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error generating insights for dataset {dataset_id}: {str(e)}")
        raise HTTPException(status_code=500, detail=f"Error generating insights: {str(e)}")


@router.post("/{dataset_id}/suggest_visualizations")
async def suggest_chart_visualizations(dataset_id: str):
    """Suggest appropriate visualizations based on data characteristics"""
    try:
        df = await _get_df_for_ai(dataset_id)
        
        if df is None or df.empty:
            raise HTTPException(status_code=404, detail="Dataset not found or empty")
        
        # Generate visualization suggestions
        suggestions = await lightweight_ai_processor.suggest_visualizations(df)
        
        return _to_native_python({
            "dataset_id": dataset_id,
            "suggestions": suggestions,
            "suggestion_count": len(suggestions),
            "analysis_timestamp": "2024-01-01T00:00:00Z"
        })
        
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error suggesting visualizations for dataset {dataset_id}: {str(e)}")
        raise HTTPException(status_code=500, detail=f"Error suggesting visualizations: {str(e)}")


@router.post("/{dataset_id}/ask_question")
async def ask_data_question(dataset_id: str, question: Dict[str, str]):
    """Answer natural language questions about the dataset"""
    try:
        if "question" not in question:
            raise HTTPException(status_code=400, detail="Question text is required")
        
        # Get dataset from SQLite
        df = await data_operations.retrieve_dataset(dataset_id)
        
        if df is None or df.empty:
            raise HTTPException(status_code=404, detail="Dataset not found or empty")
        
        # Answer the question
        answer = await lightweight_ai_processor.answer_question(df, question["question"])
        
        return {
            "dataset_id": dataset_id,
            "question": question["question"],
            "answer": answer,
            "analysis_timestamp": "2024-01-01T00:00:00Z"
        }
        
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error answering question for dataset {dataset_id}: {str(e)}")
        raise HTTPException(status_code=500, detail=f"Error answering question: {str(e)}")


@router.post("/{dataset_id}/comprehensive_analysis")
async def run_comprehensive_analysis(dataset_id: str):
    """Run comprehensive AI analysis including patterns, anomalies, and insights"""
    try:
        # Get dataset from SQLite
        df = await data_operations.retrieve_dataset(dataset_id)
        
        if df is None or df.empty:
            raise HTTPException(status_code=404, detail="Dataset not found or empty")
        
        # Run all analyses
        patterns = await lightweight_ai_processor.analyze_patterns(df)
        anomalies = await lightweight_ai_processor.detect_anomalies(df)
        insights = await lightweight_ai_processor.generate_insights(df)
        suggestions = await lightweight_ai_processor.suggest_visualizations(df)
        
        return {
            "dataset_id": dataset_id,
            "comprehensive_analysis": {
                "patterns": patterns,
                "anomalies": {
                    "detected_anomalies": anomalies,
                    "anomaly_count": len(anomalies)
                },
                "insights": insights,
                "visualization_suggestions": suggestions
            },
            "analysis_timestamp": "2024-01-01T00:00:00Z"
        }
        
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error running comprehensive analysis for dataset {dataset_id}: {str(e)}")
        raise HTTPException(status_code=500, detail=f"Error running comprehensive analysis: {str(e)}")


@router.post("/{dataset_id}/comprehensive_analysis")
async def run_comprehensive_analysis(dataset_id: str):
    """Run comprehensive AI analysis including patterns, anomalies, and insights"""
    try:
        # Get dataset from SQLite
        df = await data_operations.retrieve_dataset(dataset_id)
        
        if df is None or df.empty:
            raise HTTPException(status_code=404, detail="Dataset not found or empty")
        
        # Run all analyses
        patterns = await lightweight_ai_processor.analyze_patterns(df)
        anomalies = await lightweight_ai_processor.detect_anomalies(df)
        insights = await lightweight_ai_processor.generate_insights(df)
        suggestions = await lightweight_ai_processor.suggest_visualizations(df)
        
        return {
            "dataset_id": dataset_id,
            "comprehensive_analysis": {
                "patterns": patterns,
                "anomalies": {
                    "detected_anomalies": anomalies,
                    "anomaly_count": len(anomalies)
                },
                "insights": insights,
                "visualization_suggestions": suggestions
            },
            "analysis_timestamp": "2024-01-01T00:00:00Z"
        }
        
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error running comprehensive analysis for dataset {dataset_id}: {str(e)}")
        raise HTTPException(status_code=500, detail=f"Error running comprehensive analysis: {str(e)}")


# ========== NEW RAG-BASED ENDPOINTS ==========

@router.post("/{dataset_id}/generate_insights_streaming")
async def generate_streaming_insights(dataset_id: str, question: Optional[str] = None):
    """Generate insights with streaming for better UX"""
    try:
        df = await data_operations.retrieve_dataset(dataset_id)
        
        if df is None or df.empty:
            raise HTTPException(status_code=404, detail="Dataset not found or empty")
        
        async def event_generator():
            async for event in enhanced_insights_service.generate_streaming_insights(
                dataset_id=dataset_id,
                df=df,
                question=question
            ):
                yield f"data: {json.dumps(event)}\n\n"
        
        return StreamingResponse(event_generator(), media_type="text/event-stream")
    
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error in streaming insights: {e}")
        raise HTTPException(status_code=500, detail=f"Streaming error: {str(e)}")


@router.post("/{dataset_id}/ask_question")
async def ask_dataset_question(dataset_id: str, question: Dict[str, str]):
    """Answer specific questions about a dataset using RAG"""
    try:
        if "question" not in question:
            raise HTTPException(status_code=400, detail="Question text is required")
        
        df = await data_operations.retrieve_dataset(dataset_id)
        
        if df is None or df.empty:
            raise HTTPException(status_code=404, detail="Dataset not found or empty")
        
        # Answer using RAG
        answer = await enhanced_insights_service.answer_dataset_question(
            dataset_id=dataset_id,
            df=df,
            question=question["question"]
        )
        
        return answer
        
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error answering question: {e}")
        raise HTTPException(status_code=500, detail=f"Error answering question: {str(e)}")


@router.post("/{dataset_id}/build_rag_context")
async def build_rag_context(dataset_id: str):
    """Build RAG context and index for a dataset"""
    try:
        df = await data_operations.retrieve_dataset(dataset_id)
        
        if df is None or df.empty:
            raise HTTPException(status_code=404, detail="Dataset not found or empty")
        
        # Build context
        context = await rag_pipeline.build_dataset_context(dataset_id, df)
        
        # Index dataset
        index_success = await rag_pipeline.index_dataset(dataset_id, df)
        
        return {
            "dataset_id": dataset_id,
            "context_built": bool(context),
            "indexed": index_success,
            "context": context,
            "message": "✓ RAG context built and dataset indexed for semantic search"
        }
        
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error building RAG context: {e}")
        raise HTTPException(status_code=500, detail=f"Error: {str(e)}")


@router.get("/{dataset_id}/retrieve_context")
async def retrieve_context(dataset_id: str, query: str, top_k: int = 5):
    """Retrieve relevant context for a query using semantic search"""
    try:
        relevant = await rag_pipeline.retrieve_relevant_context(dataset_id, query, top_k=top_k)
        
        return {
            "dataset_id": dataset_id,
            "query": query,
            "relevant_samples": relevant,
            "sample_count": len(relevant)
        }
        
    except Exception as e:
        logger.error(f"Error retrieving context: {e}")
        raise HTTPException(status_code=500, detail=f"Error: {str(e)}")


@router.delete("/{dataset_id}/clear_cache")
async def clear_insights_cache(dataset_id: Optional[str] = None):
    """Clear cached insights for a dataset or all datasets"""
    try:
        enhanced_insights_service.clear_cache(dataset_id)
        
        return {
            "message": f"Cache cleared for {dataset_id or 'all datasets'}",
            "cleared_for": dataset_id or "all"
        }
    
    except Exception as e:
        logger.error(f"Error clearing cache: {e}")
        raise HTTPException(status_code=500, detail=f"Error: {str(e)}")


@router.post("/setup-ollama")
async def setup_ollama():
    """Help users set up Ollama for AI features"""
    from app.services.ollama_service import ollama_service

    try:
        health = await ollama_service.health_check()

        if health["available"]:
            if health["model_available"]:
                return {
                    "status": "ready",
                    "message": f"🎉 Ollama is fully configured with model {ollama_service.model}!",
                    "capabilities": [
                        "Natural language data analysis",
                        "Comprehensive insights generation",
                        "Advanced question answering",
                        "Long-form AI responses"
                    ],
                    "health": health
                }
            else:
                return {
                    "status": "model_needed",
                    "message": f"⚠️ Ollama is running but model {ollama_service.model} is not available.",
                    "instructions": [
                        f"Open Command Prompt or PowerShell as Administrator",
                        f"Run: ollama pull {ollama_service.model}",
                        "Wait for the download to complete (may take several minutes)",
                        "Restart Clarivo application"
                    ],
                    "health": health
                }
        else:
            return {
                "status": "ollama_needed",
                "message": "❌ Ollama is not installed or not running. This is required for offline AI features.",
                "installation_steps": [
                    "📥 Download Ollama from: https://ollama.ai/download",
                    "💾 Run the installer (ollama-setup.exe)",
                    "🔄 Restart your computer if prompted",
                    "▶️ Start Ollama: Open Command Prompt and run 'ollama serve'",
                    f"📦 Pull the AI model: Run 'ollama pull {ollama_service.model}'",
                    "🚀 Restart Clarivo application"
                ],
                "why_needed": [
                    "Provides completely offline AI analysis",
                    "No internet connection required",
                    "Fast responses with local processing",
                    "Privacy-focused - data stays on your computer",
                    "Long-form, comprehensive AI answers"
                ],
                "health": health
            }

    except Exception as e:
        logger.error(f"Error in Ollama setup check: {e}")
        return {
            "status": "error",
            "message": f"Error checking Ollama setup: {str(e)}",
            "troubleshooting": [
                "Ensure Ollama is installed from https://ollama.ai/download",
                "Try running 'ollama serve' in a separate Command Prompt",
                "Check that port 11434 is not blocked by firewall",
                "Try restarting the Ollama service"
            ]
        }
@router.get("/health")
async def ai_insights_health_check():
    """Health check for AI insights service"""
    try:
        from app.services.ollama_service import ollama_service
        
        # Check Ollama availability
        ollama_health = await ollama_service.health_check()
        
        # Check if Gemini or OpenRouter is configured
        from app.services.gemini_service import gemini_service
        from app.services.openrouter_service import openrouter_service
        gemini_available = gemini_service.model is not None
        openrouter_health = await openrouter_service.health_check()
        
        ai_status = "limited"
        if ollama_health["available"] and ollama_health["model_available"]:
            ai_status = "full"
        elif openrouter_health["configured"] or gemini_available:
            ai_status = "online_only"
        
        return {
            "status": "healthy",
            "service": "ai_insights",
            "message": "AI insights service is operational",
            "ai_capabilities": {
                "ollama": ollama_health,
                "openrouter": openrouter_health,
                "gemini": gemini_available,
                "status": ai_status
            },
            "max_memory_mb": lightweight_ai_processor.max_memory_mb
        }
    except Exception as e:
        logger.error(f"AI insights service health check failed: {str(e)}")
        raise HTTPException(status_code=500, detail="AI insights service unavailable")