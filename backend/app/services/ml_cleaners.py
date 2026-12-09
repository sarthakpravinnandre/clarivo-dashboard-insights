"""
ML/Heuristic Cleaners Module
Implements type inference, fuzzy deduplication, entity recognition, value imputation, and normalization models
"""

import asyncio
import logging
import pickle
from datetime import datetime
from typing import Any, Dict, List, Optional, Tuple, Union
import uuid
import warnings

import numpy as np
import pandas as pd
from sklearn.ensemble import RandomForestClassifier, IsolationForest
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.metrics.pairwise import cosine_similarity
from sklearn.preprocessing import StandardScaler, LabelEncoder
from sklearn.impute import KNNImputer
from sklearn.cluster import DBSCAN
import lightgbm as lgb
import xgboost as xgb
from fuzzywuzzy import fuzz, process
import recordlinkage as rl
import spacy
from sentence_transformers import SentenceTransformer
from pydantic import BaseModel, Field

logger = logging.getLogger(__name__)
warnings.filterwarnings('ignore')

class TypeInferenceResult(BaseModel):
    """Result of type inference"""
    column: str
    predicted_type: str
    confidence: float
    semantic_type: str
    recommendations: List[str]
    evidence: Dict[str, Any]

class DeduplicationResult(BaseModel):
    """Result of fuzzy deduplication"""
    column: str
    duplicate_groups: List[List[int]]
    total_duplicates: int
    duplicate_percentage: float
    canonical_values: Dict[str, str]
    confidence_scores: Dict[str, float]

class ImputationResult(BaseModel):
    """Result of value imputation"""
    column: str
    imputed_count: int
    imputation_method: str
    confidence: float
    quality_score: float
    imputed_values: Dict[int, Any]

class EntityRecognitionResult(BaseModel):
    """Result of entity recognition"""
    column: str
    entities: List[Dict[str, Any]]
    entity_types: Dict[str, int]
    confidence: float
    standardized_values: Dict[str, str]

class MLHeuristicCleaners:
    """Advanced ML-powered data cleaning service"""
    
    def __init__(self):
        self.type_inference_model = None
        self.sentence_transformer = None
        self.nlp_model = None
        self.imputation_models = {}
        self._initialize_models()
    
    def _initialize_models(self):
        """Initialize ML models"""
        try:
            # Load sentence transformer for semantic similarity
            self.sentence_transformer = SentenceTransformer('all-MiniLM-L6-v2')
            
            # Load spaCy model for NER
            try:
                self.nlp_model = spacy.load("en_core_web_sm")
            except OSError:
                logger.warning("spaCy model not found. NER functionality will be limited.")
                self.nlp_model = None
                
        except Exception as e:
            logger.error(f"Error initializing ML models: {str(e)}")
    
    async def infer_types(self, df: pd.DataFrame, 
                         columns: Optional[List[str]] = None) -> List[TypeInferenceResult]:
        """Advanced type inference using ML and heuristics"""
        
        if columns is None:
            columns = df.columns.tolist()
        
        results = []
        
        for column in columns:
            try:
                result = await self._infer_column_type(df, column)
                results.append(result)
            except Exception as e:
                logger.error(f"Type inference failed for column {column}: {str(e)}")
        
        return results
    
    async def _infer_column_type(self, df: pd.DataFrame, column: str) -> TypeInferenceResult:
        """Infer type for single column using ML and heuristics"""
        
        series = df[column]
        clean_series = series.dropna()
        
        if len(clean_series) == 0:
            return TypeInferenceResult(
                column=column,
                predicted_type="unknown",
                confidence=0.0,
                semantic_type="empty",
                recommendations=["Column is empty"],
                evidence={}
            )
        
        # Feature extraction
        features = self._extract_type_features(clean_series)
        
        # Rule-based classification
        rule_based_type, rule_confidence = self._rule_based_type_inference(clean_series, features)
        
        # ML-based classification (if model available)
        ml_type, ml_confidence = await self._ml_based_type_inference(clean_series, features)
        
        # Combine results
        if ml_confidence > 0.8 and ml_confidence > rule_confidence:
            predicted_type = ml_type
            confidence = ml_confidence
        else:
            predicted_type = rule_based_type
            confidence = rule_confidence
        
        # Generate recommendations
        recommendations = self._generate_type_recommendations(predicted_type, features)
        
        return TypeInferenceResult(
            column=column,
            predicted_type=predicted_type,
            confidence=confidence,
            semantic_type=predicted_type,
            recommendations=recommendations,
            evidence=features
        )
    
    def _extract_type_features(self, series: pd.Series) -> Dict[str, Any]:
        """Extract features for type inference"""
        
        str_series = series.astype(str)
        features = {
            'length_mean': str_series.str.len().mean(),
            'length_std': str_series.str.len().std(),
            'unique_ratio': series.nunique() / len(series),
            'null_ratio': series.isnull().sum() / len(series),
        }
        
        # Pattern-based features
        features['has_digits'] = str_series.str.contains(r'\d').mean()
        features['has_letters'] = str_series.str.contains(r'[a-zA-Z]').mean()
        features['has_special'] = str_series.str.contains(r'[^a-zA-Z0-9\s]').mean()
        features['has_spaces'] = str_series.str.contains(r'\s').mean()
        
        # Specific pattern matches
        features['email_pattern'] = str_series.str.match(r'^[^@]+@[^@]+\.[^@]+$').mean()
        features['phone_pattern'] = str_series.str.match(r'^[\+]?[1-9][\d]{0,15}$').mean()
        features['date_pattern'] = str_series.str.match(r'^\d{4}-\d{2}-\d{2}$').mean()
        
        # Numeric features
        try:
            numeric_series = pd.to_numeric(series, errors='coerce')
            features['numeric_ratio'] = numeric_series.notna().sum() / len(series)
            if features['numeric_ratio'] > 0.5:
                features['numeric_mean'] = numeric_series.mean()
                features['numeric_std'] = numeric_series.std()
        except:
            features['numeric_ratio'] = 0.0
        
        return features
    
    def _rule_based_type_inference(self, series: pd.Series, features: Dict[str, Any]) -> Tuple[str, float]:
        """Rule-based type inference"""
        
        # Email detection
        if features['email_pattern'] > 0.8:
            return 'email', 0.95
        
        # Phone detection
        if features['phone_pattern'] > 0.7:
            return 'phone', 0.9
        
        # Date detection
        if features['date_pattern'] > 0.8:
            return 'date', 0.9
        
        # Numeric detection
        if features['numeric_ratio'] > 0.9:
            if features['unique_ratio'] > 0.95:
                return 'identifier', 0.85
            else:
                return 'numeric', 0.8
        
        # Categorical detection
        if features['unique_ratio'] < 0.1:
            return 'category', 0.8
        
        # Text detection
        if features['has_letters'] > 0.8:
            if features['length_mean'] > 100:
                return 'long_text', 0.7
            else:
                return 'short_text', 0.7
        
        return 'unknown', 0.5
    
    async def _ml_based_type_inference(self, series: pd.Series, features: Dict[str, Any]) -> Tuple[str, float]:
        """ML-based type inference (placeholder for trained model)"""
        # This would use a pre-trained model in production
        return 'unknown', 0.0
    
    def _generate_type_recommendations(self, predicted_type: str, features: Dict[str, Any]) -> List[str]:
        """Generate recommendations based on inferred type"""
        
        recommendations = []
        
        if predicted_type == 'email':
            recommendations.append("Validate and normalize email addresses")
            recommendations.append("Consider lowercase normalization")
        
        elif predicted_type == 'phone':
            recommendations.append("Standardize phone number format")
            recommendations.append("Consider international format (E.164)")
        
        elif predicted_type == 'date':
            recommendations.append("Standardize date format (ISO 8601)")
            recommendations.append("Validate date ranges")
        
        elif predicted_type == 'numeric':
            recommendations.append("Check for outliers")
            recommendations.append("Consider data type optimization")
        
        elif predicted_type == 'category':
            recommendations.append("Standardize categorical values")
            recommendations.append("Consider encoding for ML models")
        
        return recommendations
    
    async def fuzzy_deduplicate(self, df: pd.DataFrame, 
                               columns: Optional[List[str]] = None,
                               threshold: float = 0.8) -> List[DeduplicationResult]:
        """Advanced fuzzy deduplication"""
        
        if columns is None:
            columns = [col for col in df.columns if df[col].dtype == 'object']
        
        results = []
        
        for column in columns:
            try:
                result = await self._deduplicate_column(df, column, threshold)
                results.append(result)
            except Exception as e:
                logger.error(f"Deduplication failed for column {column}: {str(e)}")
        
        return results
    
    async def _deduplicate_column(self, df: pd.DataFrame, column: str, 
                                threshold: float) -> DeduplicationResult:
        """Deduplicate single column using multiple methods"""
        
        series = df[column].dropna()
        unique_values = series.unique()
        
        # Use different similarity methods
        duplicate_groups = []
        canonical_values = {}
        confidence_scores = {}
        
        # Method 1: String similarity (Levenshtein-based)
        string_groups = self._find_string_duplicates(unique_values, threshold)
        
        # Method 2: Semantic similarity (if sentence transformer available)
        if self.sentence_transformer:
            semantic_groups = await self._find_semantic_duplicates(unique_values, threshold)
            # Merge with string groups
            string_groups = self._merge_duplicate_groups(string_groups, semantic_groups)
        
        # Convert to index-based groups and create canonical mappings
        for group in string_groups:
            if len(group) > 1:
                # Use most frequent value as canonical
                value_counts = series.value_counts()
                canonical = max(group, key=lambda x: value_counts.get(x, 0))
                
                canonical_values[canonical] = canonical
                for value in group:
                    if value != canonical:
                        canonical_values[value] = canonical
                        confidence_scores[value] = self._calculate_similarity_confidence(value, canonical)
                
                # Get row indices for this group
                group_indices = []
                for value in group:
                    indices = series[series == value].index.tolist()
                    group_indices.extend(indices)
                duplicate_groups.append(group_indices)
        
        total_duplicates = sum(len(group) - 1 for group in duplicate_groups)
        duplicate_percentage = (total_duplicates / len(series)) * 100 if len(series) > 0 else 0
        
        return DeduplicationResult(
            column=column,
            duplicate_groups=duplicate_groups,
            total_duplicates=total_duplicates,
            duplicate_percentage=duplicate_percentage,
            canonical_values=canonical_values,
            confidence_scores=confidence_scores
        )
    
    def _find_string_duplicates(self, values: np.ndarray, threshold: float) -> List[List[str]]:
        """Find string duplicates using fuzzy matching"""
        
        groups = []
        processed = set()
        
        for value in values:
            if value in processed:
                continue
            
            # Find similar values
            similar_values = [value]
            for other_value in values:
                if other_value != value and other_value not in processed:
                    similarity = fuzz.ratio(str(value), str(other_value)) / 100.0
                    if similarity >= threshold:
                        similar_values.append(other_value)
            
            if len(similar_values) > 1:
                groups.append(similar_values)
                processed.update(similar_values)
            else:
                processed.add(value)
        
        return groups
    
    async def _find_semantic_duplicates(self, values: np.ndarray, threshold: float) -> List[List[str]]:
        """Find semantic duplicates using sentence embeddings"""
        
        if not self.sentence_transformer:
            return []
        
        try:
            # Generate embeddings
            embeddings = self.sentence_transformer.encode([str(v) for v in values])
            
            # Calculate similarity matrix
            similarity_matrix = cosine_similarity(embeddings)
            
            # Find groups based on similarity
            groups = []
            processed = set()
            
            for i, value in enumerate(values):
                if i in processed:
                    continue
                
                similar_indices = np.where(similarity_matrix[i] >= threshold)[0]
                if len(similar_indices) > 1:
                    group = [values[j] for j in similar_indices]
                    groups.append(group)
                    processed.update(similar_indices)
            
            return groups
            
        except Exception as e:
            logger.warning(f"Semantic similarity failed: {str(e)}")
            return []
    
    def _merge_duplicate_groups(self, groups1: List[List[str]], groups2: List[List[str]]) -> List[List[str]]:
        """Merge two sets of duplicate groups"""
        
        # Simple merge - combine groups that share any elements
        all_groups = groups1 + groups2
        merged_groups = []
        
        for group in all_groups:
            merged = False
            for existing_group in merged_groups:
                if any(item in existing_group for item in group):
                    existing_group.extend([item for item in group if item not in existing_group])
                    merged = True
                    break
            
            if not merged:
                merged_groups.append(group[:])
        
        return merged_groups
    
    def _calculate_similarity_confidence(self, value1: str, value2: str) -> float:
        """Calculate confidence score for similarity match"""
        return fuzz.ratio(str(value1), str(value2)) / 100.0
    
    async def impute_values(self, df: pd.DataFrame, 
                           columns: Optional[List[str]] = None,
                           method: str = 'auto') -> List[ImputationResult]:
        """Advanced value imputation using ML methods"""
        
        if columns is None:
            columns = [col for col in df.columns if df[col].isnull().any()]
        
        results = []
        
        for column in columns:
            try:
                result = await self._impute_column(df, column, method)
                results.append(result)
            except Exception as e:
                logger.error(f"Imputation failed for column {column}: {str(e)}")
        
        return results
    
    async def _impute_column(self, df: pd.DataFrame, column: str, method: str) -> ImputationResult:
        """Impute values for single column"""
        
        series = df[column]
        null_mask = series.isnull()
        null_count = null_mask.sum()
        
        if null_count == 0:
            return ImputationResult(
                column=column,
                imputed_count=0,
                imputation_method=method,
                confidence=1.0,
                quality_score=1.0,
                imputed_values={}
            )
        
        # Choose imputation method
        if method == 'auto':
            if series.dtype in ['int64', 'float64']:
                method = 'knn' if len(df.columns) > 1 else 'median'
            else:
                method = 'mode'
        
        imputed_values = {}
        actual_method = method
        
        # Apply imputation
        if method == 'median' and series.dtype in ['int64', 'float64']:
            fill_value = series.median()
            imputed_series = series.fillna(fill_value)
            imputed_values = {idx: fill_value for idx in series[null_mask].index}
        
        elif method == 'mode':
            fill_value = series.mode().iloc[0] if not series.mode().empty else 'Unknown'
            imputed_series = series.fillna(fill_value)
            imputed_values = {idx: fill_value for idx in series[null_mask].index}
        
        elif method == 'knn' and len(df.columns) > 1:
            # Use other columns for KNN imputation
            numeric_df = df.select_dtypes(include=[np.number])
            if len(numeric_df.columns) > 1 and column in numeric_df.columns:
                imputer = KNNImputer(n_neighbors=min(5, len(numeric_df) - 1))
                imputed_array = imputer.fit_transform(numeric_df)
                col_idx = list(numeric_df.columns).index(column)
                imputed_series = pd.Series(imputed_array[:, col_idx], index=numeric_df.index)
                
                for idx in series[null_mask].index:
                    imputed_values[int(idx)] = imputed_series.loc[idx]
            else:
                # Fall back to median
                fill_value = series.median()
                imputed_series = series.fillna(fill_value)
                imputed_values = {idx: fill_value for idx in series[null_mask].index}
                actual_method = 'median'
        
        else:
            # Default fallback
            if series.dtype in ['int64', 'float64']:
                fill_value = series.median()
            else:
                fill_value = series.mode().iloc[0] if not series.mode().empty else 'Unknown'
            
            imputed_series = series.fillna(fill_value)
            imputed_values = {idx: fill_value for idx in series[null_mask].index}
            actual_method = 'simple'
        
        # Calculate quality metrics
        confidence = self._calculate_imputation_confidence(series, method, null_count)
        quality_score = self._calculate_imputation_quality(series, imputed_series)
        
        # Update dataframe
        df[column] = imputed_series
        
        return ImputationResult(
            column=column,
            imputed_count=null_count,
            imputation_method=actual_method,
            confidence=confidence,
            quality_score=quality_score,
            imputed_values=imputed_values
        )
    
    def _calculate_imputation_confidence(self, series: pd.Series, method: str, null_count: int) -> float:
        """Calculate confidence score for imputation"""
        
        null_ratio = null_count / len(series)
        
        # Base confidence by method
        method_confidence = {
            'knn': 0.8,
            'median': 0.7,
            'mode': 0.6,
            'simple': 0.5
        }
        
        base_confidence = method_confidence.get(method, 0.5)
        
        # Adjust based on missing data ratio
        if null_ratio > 0.5:
            confidence = base_confidence * 0.5
        elif null_ratio > 0.2:
            confidence = base_confidence * 0.7
        else:
            confidence = base_confidence
        
        return min(1.0, confidence)
    
    def _calculate_imputation_quality(self, original: pd.Series, imputed: pd.Series) -> float:
        """Calculate quality score for imputation"""
        
        # Simple quality metric based on distribution preservation
        try:
            if original.dtype in ['int64', 'float64']:
                orig_clean = original.dropna()
                imputed_clean = imputed.dropna()
                
                if len(orig_clean) > 0:
                    # Compare means and standard deviations
                    mean_diff = abs(orig_clean.mean() - imputed_clean.mean()) / orig_clean.std()
                    std_diff = abs(orig_clean.std() - imputed_clean.std()) / orig_clean.std()
                    
                    quality = max(0, 1 - (mean_diff + std_diff) / 2)
                    return min(1.0, quality)
            
            return 0.8  # Default quality for non-numeric
            
        except:
            return 0.5
    
    async def recognize_entities(self, df: pd.DataFrame, 
                               columns: Optional[List[str]] = None) -> List[EntityRecognitionResult]:
        """Entity recognition and standardization"""
        
        if not self.nlp_model:
            logger.warning("NLP model not available for entity recognition")
            return []
        
        if columns is None:
            columns = [col for col in df.columns if df[col].dtype == 'object']
        
        results = []
        
        for column in columns:
            try:
                result = await self._recognize_column_entities(df, column)
                results.append(result)
            except Exception as e:
                logger.error(f"Entity recognition failed for column {column}: {str(e)}")
        
        return results
    
    async def _recognize_column_entities(self, df: pd.DataFrame, column: str) -> EntityRecognitionResult:
        """Recognize entities in single column"""
        
        series = df[column].dropna()
        entities = []
        entity_types = {}
        standardized_values = {}
        
        for idx, text in series.items():
            if pd.isna(text):
                continue
            
            doc = self.nlp_model(str(text))
            
            for ent in doc.ents:
                entity_info = {
                    'text': ent.text,
                    'label': ent.label_,
                    'start': ent.start_char,
                    'end': ent.end_char,
                    'confidence': 0.8,  # spaCy doesn't provide confidence scores
                    'row_index': int(idx)
                }
                entities.append(entity_info)
                
                entity_types[ent.label_] = entity_types.get(ent.label_, 0) + 1
                
                # Simple standardization (can be enhanced)
                if ent.label_ in ['PERSON', 'ORG', 'GPE']:
                    standardized_values[str(text)] = ent.text.title()
        
        confidence = len(entities) / len(series) if len(series) > 0 else 0.0
        
        return EntityRecognitionResult(
            column=column,
            entities=entities,
            entity_types=entity_types,
            confidence=confidence,
            standardized_values=standardized_values
        )

# Global instance
ml_cleaners = MLHeuristicCleaners()