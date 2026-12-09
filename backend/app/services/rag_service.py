"""
Robust RAG (Retrieval-Augmented Generation) Pipeline for Enhanced Insights
Provides semantic search, vector embeddings, and context retrieval for data analysis
"""

import pandas as pd
import numpy as np
import json
import logging
from typing import Dict, List, Any, Optional, Tuple
from datetime import datetime
import hashlib
from pathlib import Path
import sqlite3
import os
import importlib

# Optional heavy dependencies
# IMPORTANT: use dynamic imports so PyInstaller doesn't bundle large ML stacks (torch/tensorflow)
# unless explicitly enabled.
def _env_truthy(name: str, default: str = "0") -> bool:
    v = os.getenv(name, default)
    return str(v).strip().lower() in {"1", "true", "yes", "y", "on"}


EMBEDDINGS_ENABLED = _env_truthy("CLARIVO_ENABLE_EMBEDDINGS", "0")
FAISS_ENABLED = _env_truthy("CLARIVO_ENABLE_FAISS", "1")

logger = logging.getLogger(__name__)

class RAGPipeline:
    """
    Robust RAG Pipeline for dataset analysis
    Provides:
    - Vector embeddings for semantic search
    - Context retrieval for insights generation
    - Caching and optimization
    - RAG-enhanced prompt generation
    """
    
    def __init__(self, embedding_model: str = "all-MiniLM-L6-v2"):
        """Initialize RAG pipeline with lightweight embedding model"""
        self.embedding_model_name = embedding_model
        self.embeddings_model = None
        self.faiss_indices = {}  # Store FAISS indices per dataset
        self.embedding_cache = {}  # Cache embeddings
        self.dataset_metadata = {}  # Store dataset context
        
        # Try to load embedding model (optional)
        if EMBEDDINGS_ENABLED:
            try:
                st = importlib.import_module("sentence_transformers")
                SentenceTransformer = getattr(st, "SentenceTransformer")
                self.embeddings_model = SentenceTransformer(embedding_model)
                logger.info(f"✓ Loaded embedding model: {embedding_model}")
            except Exception as e:
                logger.warning(f"Embeddings not available ({e}). Using fallback mode.")
                self.embeddings_model = None
        else:
            logger.info("Embeddings disabled (set CLARIVO_ENABLE_EMBEDDINGS=1 to enable)")

        # FAISS is optional as well; load lazily when creating/searching indices.
    
    async def generate_embeddings(self, texts: List[str]) -> Optional[np.ndarray]:
        """Generate embeddings for a list of texts"""
        if not self.embeddings_model or not texts:
            return None
        
        try:
            embeddings = self.embeddings_model.encode(texts, convert_to_numpy=True)
            return embeddings
        except Exception as e:
            logger.error(f"Error generating embeddings: {e}")
            return None
    
    async def build_dataset_context(self, dataset_id: str, df: pd.DataFrame) -> Dict[str, Any]:
        """Build comprehensive context for a dataset"""
        try:
            # Generate basic statistics
            numeric_cols = df.select_dtypes(include=[np.number]).columns.tolist()
            categorical_cols = df.select_dtypes(include=['object', 'category']).columns.tolist()
            
            context = {
                "dataset_id": dataset_id,
                "shape": {"rows": len(df), "columns": len(df.columns)},
                "column_info": {},
                "statistical_summary": {},
                "data_quality": {},
                "key_patterns": [],
                "timestamp": datetime.now().isoformat()
            }
            
            # Column-level context
            for col in df.columns:
                col_data = df[col]
                context["column_info"][col] = {
                    "type": str(col_data.dtype),
                    "non_null_count": int(col_data.notna().sum()),
                    "null_count": int(col_data.isna().sum()),
                    "null_percentage": float(col_data.isna().sum() / len(df) * 100)
                }
                
                if col in numeric_cols:
                    stats = {
                        "mean": float(col_data.mean()),
                        "median": float(col_data.median()),
                        "std": float(col_data.std()),
                        "min": float(col_data.min()),
                        "max": float(col_data.max()),
                        "q25": float(col_data.quantile(0.25)),
                        "q75": float(col_data.quantile(0.75))
                    }
                    context["statistical_summary"][col] = stats
                    context["column_info"][col]["stats"] = stats
                
                elif col in categorical_cols:
                    value_counts = col_data.value_counts()
                    context["column_info"][col]["unique_values"] = int(value_counts.shape[0])
                    context["column_info"][col]["top_values"] = value_counts.head(5).to_dict()
            
            # Data quality assessment
            context["data_quality"] = {
                "completeness": float((df.notna().sum().sum() / (len(df) * len(df.columns))) * 100),
                "duplicate_rows": int(df.duplicated().sum()),
                "duplicate_percentage": float(df.duplicated().sum() / len(df) * 100),
                "missing_columns": [col for col in df.columns if df[col].isna().any()]
            }
            
            # Store metadata
            self.dataset_metadata[dataset_id] = context
            
            return context
        except Exception as e:
            logger.error(f"Error building dataset context: {e}")
            return {}
    
    async def index_dataset(self, dataset_id: str, df: pd.DataFrame) -> bool:
        """Create FAISS index for semantic search on dataset"""
        try:
            if not FAISS_ENABLED or not self.embeddings_model:
                logger.warning("FAISS or embeddings model not available")
                return False

            try:
                faiss = importlib.import_module("faiss")
            except Exception as e:
                logger.warning(f"FAISS not available ({e})")
                return False
            
            # Generate text representations of each row
            texts = []
            for idx, row in df.iterrows():
                row_text = " ".join([
                    f"{col}: {str(val)}" 
                    for col, val in row.items() 
                    if pd.notna(val)
                ])
                texts.append(row_text)
            
            if not texts:
                return False
            
            # Generate embeddings
            embeddings = await self.generate_embeddings(texts)
            if embeddings is None:
                return False
            
            # Create FAISS index
            dimension = embeddings.shape[1]
            index = faiss.IndexFlatL2(dimension)
            index.add(embeddings.astype('float32'))
            
            # Store index and metadata
            self.faiss_indices[dataset_id] = {
                "index": index,
                "embeddings": embeddings,
                "texts": texts,
                "row_indices": list(range(len(texts)))
            }
            
            logger.info(f"✓ Indexed dataset {dataset_id} with {len(texts)} rows")
            return True
        
        except Exception as e:
            logger.error(f"Error indexing dataset: {e}")
            return False
    
    async def retrieve_relevant_context(
        self, 
        dataset_id: str, 
        query: str, 
        top_k: int = 5
    ) -> List[Dict[str, Any]]:
        """Retrieve most relevant data context for a query"""
        try:
            if not FAISS_ENABLED:
                return []
            if dataset_id not in self.faiss_indices or not self.embeddings_model:
                return []
            
            # Generate query embedding
            query_embedding = await self.generate_embeddings([query])
            if query_embedding is None:
                return []
            
            # Search in FAISS index
            index_data = self.faiss_indices[dataset_id]
            distances, indices = index_data["index"].search(
                query_embedding.astype('float32'), 
                min(top_k, len(index_data["texts"]))
            )
            
            results = []
            for dist, idx in zip(distances[0], indices):
                if idx >= 0:  # Valid index
                    results.append({
                        "relevance_score": float(1 / (1 + dist)),  # Convert distance to similarity
                        "text": index_data["texts"][idx],
                        "row_index": int(index_data["row_indices"][idx]),
                        "distance": float(dist)
                    })
            
            return results
        
        except Exception as e:
            logger.error(f"Error retrieving context: {e}")
            return []
    
    async def generate_rag_prompt(
        self,
        dataset_id: str,
        df: pd.DataFrame,
        analysis_type: str = "general",
        question: Optional[str] = None
    ) -> str:
        """Generate enriched prompt with RAG context"""
        try:
            # Get dataset context
            if dataset_id not in self.dataset_metadata:
                await self.build_dataset_context(dataset_id, df)
            
            context = self.dataset_metadata[dataset_id]
            
            # Retrieve relevant rows if question provided
            relevant_context = ""
            if question and dataset_id in self.faiss_indices:
                relevant_rows = await self.retrieve_relevant_context(dataset_id, question, top_k=3)
                if relevant_rows:
                    relevant_context = "\n\nMost Relevant Data Samples:\n"
                    for row in relevant_rows:
                        relevant_context += f"- {row['text']} (relevance: {row['relevance_score']:.2f})\n"
            
            # Build comprehensive prompt
            prompt = f"""
You are a data analysis expert. Analyze the following dataset and provide comprehensive insights.

**Dataset Overview:**
- Shape: {context['shape']['rows']} rows × {context['shape']['columns']} columns
- Data Quality: {context['data_quality']['completeness']:.1f}% complete
- Duplicates: {context['data_quality']['duplicate_rows']} rows ({context['data_quality']['duplicate_percentage']:.1f}%)

**Column Information:**
"""
            
            # Add column details
            for col, info in context['column_info'].items():
                prompt += f"\n- **{col}**: {info['type']}"
                if col in context['statistical_summary']:
                    stats = context['statistical_summary'][col]
                    prompt += f" (mean: {stats['mean']:.2f}, std: {stats['std']:.2f}, range: [{stats['min']:.2f}, {stats['max']:.2f}])"
                else:
                    prompt += f" (unique: {info.get('unique_values', 'N/A')})"
            
            prompt += f"\n\n**Data Quality Issues:**"
            if context['data_quality']['missing_columns']:
                prompt += f"\n- Columns with missing values: {', '.join(context['data_quality']['missing_columns'])}"
            
            prompt += relevant_context
            
            # Add analysis-specific instructions
            if analysis_type == "insights":
                prompt += """

**Please provide:**
1. Key statistical insights about the data
2. Notable patterns and correlations
3. Data quality issues and recommendations
4. Potential business insights
5. Suggested next steps for analysis
"""
            elif analysis_type == "anomalies":
                prompt += "\n**Focus on identifying anomalies, outliers, and unusual patterns.**"
            elif analysis_type == "summary":
                prompt += "\n**Provide a concise executive summary of the dataset.**"
            
            return prompt
        
        except Exception as e:
            logger.error(f"Error generating RAG prompt: {e}")
            return "Unable to generate analysis prompt."
    
    async def get_cached_insights(self, dataset_id: str) -> Optional[Dict[str, Any]]:
        """Retrieve cached insights for a dataset"""
        try:
            if dataset_id in self.dataset_metadata:
                cached = self.dataset_metadata[dataset_id].copy()
                cached['cached'] = True
                return cached
            return None
        except Exception as e:
            logger.error(f"Error retrieving cached insights: {e}")
            return None
    
    def clear_cache(self, dataset_id: Optional[str] = None):
        """Clear RAG cache"""
        try:
            if dataset_id:
                self.faiss_indices.pop(dataset_id, None)
                self.dataset_metadata.pop(dataset_id, None)
                logger.info(f"Cleared cache for dataset {dataset_id}")
            else:
                self.faiss_indices.clear()
                self.dataset_metadata.clear()
                logger.info("Cleared all RAG cache")
        except Exception as e:
            logger.error(f"Error clearing cache: {e}")


# Global RAG pipeline instance
rag_pipeline = RAGPipeline()
