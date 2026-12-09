"""
Comprehensive Profiling & Analyzer Module
Computes column statistics, distributions, missingness patterns, outliers detection, and semantic type recognition
"""

import asyncio
import json
import logging
import math
import re
from typing import Any, Dict, List, Optional, Tuple, Union
from datetime import datetime, timedelta
import warnings

import numpy as np
import pandas as pd
from scipy import stats
from sklearn.cluster import DBSCAN
from sklearn.preprocessing import StandardScaler
from sklearn.ensemble import IsolationForest
try:
    import seaborn as sns
    import matplotlib.pyplot as plt
    import plotly.express as px
    import plotly.graph_objects as go
    from plotly.subplots import make_subplots
except ImportError:
    sns = None
    plt = None
    px = None
    go = None
    make_subplots = None
from pydantic import BaseModel, Field

logger = logging.getLogger(__name__)

class ColumnProfile(BaseModel):
    """Comprehensive column profile"""
    name: str
    data_type: str
    semantic_type: str
    statistics: Dict[str, Any]
    quality_metrics: Dict[str, Any]
    distribution_info: Dict[str, Any]
    pattern_analysis: Dict[str, Any]
    outliers: Dict[str, Any]
    recommendations: List[str]

class DatasetProfile(BaseModel):
    """Complete dataset profile"""
    dataset_id: str
    summary: Dict[str, Any]
    columns: List[ColumnProfile]
    relationships: Dict[str, Any]
    quality_score: float
    issues_detected: List[Dict[str, Any]]
    recommendations: List[str]
    visualizations: Dict[str, Any]

class QualityIssue(BaseModel):
    """Data quality issue"""
    issue_type: str
    severity: str  # low, medium, high, critical
    column: Optional[str] = None
    description: str
    affected_rows: int
    suggested_fix: str
    confidence: float

class ComprehensiveProfiler:
    """Advanced data profiling and analysis service"""
    
    def __init__(self):
        self.outlier_methods = ['iqr', 'zscore', 'isolation_forest', 'dbscan']
        self.distribution_tests = ['normal', 'uniform', 'exponential', 'chi2']
        
    async def profile_dataset(self, df: pd.DataFrame, dataset_id: str = None) -> DatasetProfile:
        """Generate comprehensive dataset profile"""
        if dataset_id is None:
            dataset_id = f"dataset_{datetime.now().strftime('%Y%m%d_%H%M%S')}"
        
        logger.info(f"Starting comprehensive profiling for dataset {dataset_id}")
        
        try:
            # Generate dataset summary
            summary = await self._generate_dataset_summary(df)
            
            # Profile each column
            column_profiles = []
            for col in df.columns:
                profile = await self._profile_column(df, col)
                column_profiles.append(profile)
            
            # Analyze relationships between columns
            relationships = await self._analyze_relationships(df)
            
            # Detect quality issues
            issues = await self._detect_quality_issues(df, column_profiles)
            
            # Calculate overall quality score
            quality_score = self._calculate_quality_score(issues, len(df), len(df.columns))
            
            # Generate recommendations
            recommendations = self._generate_dataset_recommendations(column_profiles, issues)
            
            # Create visualizations
            visualizations = await self._create_visualizations(df, column_profiles)
            
            return DatasetProfile(
                dataset_id=dataset_id,
                summary=summary,
                columns=column_profiles,
                relationships=relationships,
                quality_score=quality_score,
                issues_detected=[issue.dict() for issue in issues],
                recommendations=recommendations,
                visualizations=visualizations
            )
            
        except Exception as e:
            logger.error(f"Profiling failed for dataset {dataset_id}: {str(e)}")
            raise
    
    async def _generate_dataset_summary(self, df: pd.DataFrame) -> Dict[str, Any]:
        """Generate high-level dataset summary"""
        numeric_columns = df.select_dtypes(include=[np.number]).columns.tolist()
        categorical_columns = df.select_dtypes(include=['object', 'category']).columns.tolist()
        datetime_columns = df.select_dtypes(include=['datetime64']).columns.tolist()
        
        return {
            'row_count': len(df),
            'column_count': len(df.columns),
            'memory_usage_mb': df.memory_usage(deep=True).sum() / 1024 / 1024,
            'numeric_columns': len(numeric_columns),
            'categorical_columns': len(categorical_columns),
            'datetime_columns': len(datetime_columns),
            'total_null_values': int(df.isnull().sum().sum()),
            'null_percentage': float(df.isnull().sum().sum() / (len(df) * len(df.columns)) * 100),
            'duplicate_rows': int(df.duplicated().sum()),
            'duplicate_percentage': float(df.duplicated().sum() / len(df) * 100),
            'column_types': df.dtypes.value_counts().to_dict()
        }
    
    async def _profile_column(self, df: pd.DataFrame, column: str) -> ColumnProfile:
        """Generate comprehensive column profile"""
        series = df[column]
        
        # Basic info
        data_type = str(series.dtype)
        semantic_type = self._detect_semantic_type(series)
        
        # Statistics
        statistics = self._calculate_statistics(series)
        
        # Quality metrics
        quality_metrics = self._calculate_quality_metrics(series)
        
        # Distribution analysis
        distribution_info = await self._analyze_distribution(series)
        
        # Pattern analysis
        pattern_analysis = self._analyze_patterns(series)
        
        # Outlier detection
        outliers = await self._detect_outliers(series)
        
        # Generate recommendations
        recommendations = self._generate_column_recommendations(
            series, semantic_type, quality_metrics, outliers
        )
        
        return ColumnProfile(
            name=column,
            data_type=data_type,
            semantic_type=semantic_type,
            statistics=statistics,
            quality_metrics=quality_metrics,
            distribution_info=distribution_info,
            pattern_analysis=pattern_analysis,
            outliers=outliers,
            recommendations=recommendations
        )
    
    def _detect_semantic_type(self, series: pd.Series) -> str:
        """Enhanced semantic type detection"""
        clean_series = series.dropna()
        
        if len(clean_series) == 0:
            return 'empty'
        
        # Convert to string for pattern matching
        str_series = clean_series.astype(str)
        total_count = len(str_series)
        
        # Email detection (enhanced)
        email_patterns = [
            r'^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$',
            r'^[^@\s]+@[^@\s]+\.[^@\s]+$'  # More permissive
        ]
        
        for pattern in email_patterns:
            if str_series.str.match(pattern, na=False).sum() / total_count > 0.7:
                return 'email'
        
        # Phone number detection (enhanced)
        phone_patterns = [
            r'^\+?1?[-.\s]?\(?[0-9]{3}\)?[-.\s]?[0-9]{3}[-.\s]?[0-9]{4}$',  # US format
            r'^\+?[1-9]\d{1,14}$',  # International format
            r'^[\+]?[1-9][\d]{0,15}$'  # Basic international
        ]
        
        for pattern in phone_patterns:
            clean_phones = str_series.str.replace(r'[^\d+]', '', regex=True)
            if clean_phones.str.match(pattern, na=False).sum() / total_count > 0.7:
                return 'phone'
        
        # URL detection
        url_patterns = [
            r'^https?://[^\s/$.?#].[^\s]*$',
            r'^www\.[^\s/$.?#].[^\s]*$',
            r'^[a-zA-Z0-9][a-zA-Z0-9-]{1,61}[a-zA-Z0-9]\.[a-zA-Z]{2,}$'  # Domain
        ]
        
        for pattern in url_patterns:
            if str_series.str.match(pattern, na=False).sum() / total_count > 0.7:
                return 'url'
        
        # Credit card detection
        cc_pattern = r'^\d{4}[-\s]?\d{4}[-\s]?\d{4}[-\s]?\d{4}$'
        if str_series.str.match(cc_pattern, na=False).sum() / total_count > 0.7:
            return 'credit_card'
        
        # Social Security Number (US)
        ssn_pattern = r'^\d{3}-?\d{2}-?\d{4}$'
        if str_series.str.match(ssn_pattern, na=False).sum() / total_count > 0.7:
            return 'ssn'
        
        # IP Address
        ip_pattern = r'^(?:(?:25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)\.){3}(?:25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)$'
        if str_series.str.match(ip_pattern, na=False).sum() / total_count > 0.7:
            return 'ip_address'
        
        # Date detection (enhanced)
        date_patterns = [
            r'^\d{4}-\d{2}-\d{2}$',  # YYYY-MM-DD
            r'^\d{2}/\d{2}/\d{4}$',  # MM/DD/YYYY
            r'^\d{2}-\d{2}-\d{4}$',  # MM-DD-YYYY
        ]
        
        for pattern in date_patterns:
            if str_series.str.match(pattern, na=False).sum() / total_count > 0.7:
                return 'date'
        
        # Try pandas datetime parsing
        try:
            parsed_dates = pd.to_datetime(str_series, errors='coerce')
            if parsed_dates.notna().sum() / total_count > 0.7:
                return 'datetime'
        except:
            pass
        
        # Geographic detection
        if series.name and any(geo_term in series.name.lower() for geo_term in 
                              ['country', 'state', 'city', 'zip', 'postal', 'address', 'latitude', 'longitude']):
            if series.name.lower() in ['country', 'country_code']:
                return 'country'
            elif 'zip' in series.name.lower() or 'postal' in series.name.lower():
                return 'postal_code'
            elif 'lat' in series.name.lower():
                return 'latitude'
            elif 'lon' in series.name.lower() or 'lng' in series.name.lower():
                return 'longitude'
            else:
                return 'geographic'
        
        # Numeric semantic types
        if series.dtype in ['int64', 'float64']:
            col_name_lower = series.name.lower() if series.name else ''
            
            if any(id_term in col_name_lower for id_term in ['id', 'key', 'pk', 'uuid']):
                return 'identifier'
            elif any(price_term in col_name_lower for price_term in ['price', 'cost', 'amount', 'salary', 'revenue']):
                return 'currency'
            elif 'age' in col_name_lower:
                return 'age'
            elif any(count_term in col_name_lower for count_term in ['count', 'quantity', 'qty', 'number']):
                return 'quantity'
            elif any(rate_term in col_name_lower for rate_term in ['rate', 'percent', 'ratio']):
                return 'percentage'
            elif any(score_term in col_name_lower for score_term in ['score', 'rating', 'rank']):
                return 'score'
            else:
                return 'numeric'
        
        # Text analysis
        if series.dtype == 'object':
            avg_length = str_series.str.len().mean()
            unique_ratio = series.nunique() / len(series)
            
            if unique_ratio > 0.95 and avg_length > 100:
                return 'free_text'
            elif unique_ratio < 0.1 or (series.nunique() < 20 and avg_length < 50):
                return 'category'
            elif avg_length < 10:
                return 'code'
            elif avg_length < 50:
                return 'short_text'
            else:
                return 'long_text'
        
        return 'unknown'
    
    def _calculate_statistics(self, series: pd.Series) -> Dict[str, Any]:
        """Calculate comprehensive statistics"""
        stats_dict = {
            'count': int(series.count()),
            'null_count': int(series.isnull().sum()),
            'null_percentage': float(series.isnull().sum() / len(series) * 100),
            'unique_count': int(series.nunique()),
            'unique_percentage': float(series.nunique() / len(series) * 100),
        }
        
        # Numeric statistics
        if series.dtype in ['int64', 'float64']:
            try:
                stats_dict.update({
                    'mean': float(series.mean()),
                    'median': float(series.median()),
                    'mode': series.mode().iloc[0] if not series.mode().empty else None,
                    'std': float(series.std()),
                    'var': float(series.var()),
                    'min': float(series.min()),
                    'max': float(series.max()),
                    'range': float(series.max() - series.min()),
                    'q1': float(series.quantile(0.25)),
                    'q3': float(series.quantile(0.75)),
                    'iqr': float(series.quantile(0.75) - series.quantile(0.25)),
                    'skewness': float(series.skew()),
                    'kurtosis': float(series.kurtosis()),
                    'cv': float(series.std() / series.mean()) if series.mean() != 0 else 0
                })
            except:
                pass
        
        # Categorical statistics
        else:
            try:
                value_counts = series.value_counts()
                stats_dict.update({
                    'most_frequent': value_counts.index[0] if not value_counts.empty else None,
                    'most_frequent_count': int(value_counts.iloc[0]) if not value_counts.empty else 0,
                    'least_frequent': value_counts.index[-1] if not value_counts.empty else None,
                    'least_frequent_count': int(value_counts.iloc[-1]) if not value_counts.empty else 0,
                    'entropy': float(-np.sum((value_counts / len(series)) * np.log2(value_counts / len(series))))
                })
            except:
                pass
        
        # String statistics
        if series.dtype == 'object':
            try:
                str_lengths = series.astype(str).str.len()
                stats_dict.update({
                    'avg_length': float(str_lengths.mean()),
                    'min_length': int(str_lengths.min()),
                    'max_length': int(str_lengths.max()),
                    'std_length': float(str_lengths.std())
                })
            except:
                pass
        
        return stats_dict
    
    def _calculate_quality_metrics(self, series: pd.Series) -> Dict[str, Any]:
        """Calculate data quality metrics"""
        total_count = len(series)
        
        metrics = {
            'completeness': float((total_count - series.isnull().sum()) / total_count * 100),
            'uniqueness': float(series.nunique() / total_count * 100),
            'consistency': 100.0,  # Will be updated based on pattern analysis
            'validity': 100.0,     # Will be updated based on validation rules
            'accuracy': 100.0,     # Will be updated based on domain knowledge
        }
        
        # Pattern consistency for text fields
        if series.dtype == 'object':
            str_series = series.dropna().astype(str)
            if len(str_series) > 0:
                # Check format consistency
                lengths = str_series.str.len()
                length_cv = lengths.std() / lengths.mean() if lengths.mean() > 0 else 1
                
                # Check character pattern consistency
                has_alpha = str_series.str.contains(r'[a-zA-Z]', na=False).sum()
                has_digit = str_series.str.contains(r'\d', na=False).sum()
                has_special = str_series.str.contains(r'[^a-zA-Z0-9\s]', na=False).sum()
                
                pattern_consistency = 100 - (length_cv * 20)  # Penalize length variation
                metrics['consistency'] = max(0, min(100, pattern_consistency))
        
        # Detect potential data entry errors
        if series.dtype in ['int64', 'float64']:
            # Check for outliers as quality indicator
            Q1 = series.quantile(0.25)
            Q3 = series.quantile(0.75)
            IQR = Q3 - Q1
            outliers = series[(series < Q1 - 1.5 * IQR) | (series > Q3 + 1.5 * IQR)]
            outlier_percentage = len(outliers) / total_count * 100
            
            metrics['validity'] = max(0, 100 - outlier_percentage * 2)  # Penalize outliers
        
        return metrics
    
    async def _analyze_distribution(self, series: pd.Series) -> Dict[str, Any]:
        """Analyze statistical distribution"""
        if series.dtype not in ['int64', 'float64']:
            return {'type': 'non_numeric', 'tests': {}}
        
        clean_series = series.dropna()
        if len(clean_series) < 10:
            return {'type': 'insufficient_data', 'tests': {}}
        
        distribution_info = {
            'type': 'unknown',
            'parameters': {},
            'goodness_of_fit': {},
            'histogram': {},
            'tests': {}
        }
        
        try:
            # Test for different distributions
            data = clean_series.values
            
            # Normality tests
            if len(data) >= 20:
                try:
                    shapiro_stat, shapiro_p = stats.shapiro(data[:5000])  # Limit for performance
                    distribution_info['tests']['shapiro_wilk'] = {
                        'statistic': float(shapiro_stat),
                        'p_value': float(shapiro_p),
                        'is_normal': shapiro_p > 0.05
                    }
                except:
                    pass
                
                try:
                    ks_stat, ks_p = stats.kstest(data, 'norm', args=(data.mean(), data.std()))
                    distribution_info['tests']['kolmogorov_smirnov'] = {
                        'statistic': float(ks_stat),
                        'p_value': float(ks_p),
                        'is_normal': ks_p > 0.05
                    }
                except:
                    pass
            
            # Distribution fitting
            distributions_to_test = [
                ('normal', stats.norm),
                ('uniform', stats.uniform),
                ('exponential', stats.expon),
                ('gamma', stats.gamma),
                ('lognormal', stats.lognorm),
                ('beta', stats.beta)
            ]
            
            best_fit = None
            best_ks_stat = float('inf')
            
            for dist_name, dist in distributions_to_test:
                try:
                    params = dist.fit(data)
                    ks_stat, ks_p = stats.kstest(data, dist.cdf, args=params)
                    
                    distribution_info['goodness_of_fit'][dist_name] = {
                        'ks_statistic': float(ks_stat),
                        'ks_p_value': float(ks_p),
                        'parameters': [float(p) for p in params]
                    }
                    
                    if ks_stat < best_ks_stat:
                        best_ks_stat = ks_stat
                        best_fit = (dist_name, params)
                        
                except:
                    continue
            
            if best_fit:
                distribution_info['type'] = best_fit[0]
                distribution_info['parameters'] = [float(p) for p in best_fit[1]]
            
            # Histogram data for visualization
            hist, bin_edges = np.histogram(data, bins=30)
            distribution_info['histogram'] = {
                'counts': hist.tolist(),
                'bin_edges': bin_edges.tolist()
            }
            
        except Exception as e:
            logger.warning(f"Distribution analysis failed: {str(e)}")
        
        return distribution_info
    
    def _analyze_patterns(self, series: pd.Series) -> Dict[str, Any]:
        """Analyze data patterns"""
        pattern_info = {
            'format_patterns': [],
            'regex_patterns': [],
            'length_distribution': {},
            'character_analysis': {},
            'consistency_score': 0.0
        }
        
        if series.dtype != 'object':
            return pattern_info
        
        str_series = series.dropna().astype(str)
        if len(str_series) == 0:
            return pattern_info
        
        try:
            # Length analysis
            lengths = str_series.str.len()
            pattern_info['length_distribution'] = {
                'mean': float(lengths.mean()),
                'std': float(lengths.std()),
                'min': int(lengths.min()),
                'max': int(lengths.max()),
                'mode': int(lengths.mode().iloc[0]) if not lengths.mode().empty else 0
            }
            
            # Character type analysis
            pattern_info['character_analysis'] = {
                'has_alpha': float(str_series.str.contains(r'[a-zA-Z]', na=False).mean() * 100),
                'has_digit': float(str_series.str.contains(r'\d', na=False).mean() * 100),
                'has_space': float(str_series.str.contains(r'\s', na=False).mean() * 100),
                'has_special': float(str_series.str.contains(r'[^a-zA-Z0-9\s]', na=False).mean() * 100),
                'is_uppercase': float(str_series.str.isupper().mean() * 100),
                'is_lowercase': float(str_series.str.islower().mean() * 100),
                'is_titlecase': float(str_series.str.istitle().mean() * 100)
            }
            
            # Common format patterns
            common_patterns = {
                'email': r'^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$',
                'phone_us': r'^\+?1?[-.\s]?\(?[0-9]{3}\)?[-.\s]?[0-9]{3}[-.\s]?[0-9]{4}$',
                'date_iso': r'^\d{4}-\d{2}-\d{2}$',
                'date_us': r'^\d{2}/\d{2}/\d{4}$',
                'ssn': r'^\d{3}-?\d{2}-?\d{4}$',
                'credit_card': r'^\d{4}[-\s]?\d{4}[-\s]?\d{4}[-\s]?\d{4}$',
                'zip_code': r'^\d{5}(-\d{4})?$',
                'ip_address': r'^(?:(?:25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)\.){3}(?:25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)$'
            }
            
            for pattern_name, pattern in common_patterns.items():
                matches = str_series.str.match(pattern, na=False).sum()
                if matches > len(str_series) * 0.7:  # 70% threshold
                    pattern_info['format_patterns'].append({
                        'name': pattern_name,
                        'pattern': pattern,
                        'match_percentage': float(matches / len(str_series) * 100)
                    })
            
            # Calculate consistency score
            length_consistency = 1 - (lengths.std() / lengths.mean()) if lengths.mean() > 0 else 0
            char_consistency = np.std([
                pattern_info['character_analysis']['has_alpha'],
                pattern_info['character_analysis']['has_digit'],
                pattern_info['character_analysis']['has_special']
            ]) / 100
            
            pattern_info['consistency_score'] = max(0, min(1, (length_consistency + (1 - char_consistency)) / 2))
            
        except Exception as e:
            logger.warning(f"Pattern analysis failed: {str(e)}")
        
        return pattern_info
    
    async def _detect_outliers(self, series: pd.Series) -> Dict[str, Any]:
        """Comprehensive outlier detection"""
        outlier_info = {
            'methods': {},
            'consensus': {},
            'outlier_indices': [],
            'outlier_values': [],
            'outlier_percentage': 0.0
        }
        
        if series.dtype not in ['int64', 'float64']:
            return outlier_info
        
        clean_series = series.dropna()
        if len(clean_series) < 10:
            return outlier_info
        
        data = clean_series.values
        indices = clean_series.index
        
        try:
            # IQR Method
            Q1 = np.percentile(data, 25)
            Q3 = np.percentile(data, 75)
            IQR = Q3 - Q1
            lower_bound = Q1 - 1.5 * IQR
            upper_bound = Q3 + 1.5 * IQR
            
            iqr_outliers = (data < lower_bound) | (data > upper_bound)
            outlier_info['methods']['iqr'] = {
                'lower_bound': float(lower_bound),
                'upper_bound': float(upper_bound),
                'outlier_count': int(iqr_outliers.sum()),
                'outlier_indices': indices[iqr_outliers].tolist(),
                'outlier_percentage': float(iqr_outliers.sum() / len(data) * 100)
            }
            
            # Z-Score Method
            z_scores = np.abs(stats.zscore(data))
            z_outliers = z_scores > 3
            outlier_info['methods']['zscore'] = {
                'threshold': 3.0,
                'outlier_count': int(z_outliers.sum()),
                'outlier_indices': indices[z_outliers].tolist(),
                'outlier_percentage': float(z_outliers.sum() / len(data) * 100)
            }
            
            # Modified Z-Score Method (using median)
            median = np.median(data)
            mad = np.median(np.abs(data - median))
            modified_z_scores = 0.6745 * (data - median) / mad if mad != 0 else np.zeros_like(data)
            modified_z_outliers = np.abs(modified_z_scores) > 3.5
            outlier_info['methods']['modified_zscore'] = {
                'threshold': 3.5,
                'outlier_count': int(modified_z_outliers.sum()),
                'outlier_indices': indices[modified_z_outliers].tolist(),
                'outlier_percentage': float(modified_z_outliers.sum() / len(data) * 100)
            }
            
            # Isolation Forest Method
            if len(data) >= 50:  # Minimum samples for isolation forest
                iso_forest = IsolationForest(contamination=0.1, random_state=42)
                iso_outliers = iso_forest.fit_predict(data.reshape(-1, 1)) == -1
                outlier_info['methods']['isolation_forest'] = {
                    'contamination': 0.1,
                    'outlier_count': int(iso_outliers.sum()),
                    'outlier_indices': indices[iso_outliers].tolist(),
                    'outlier_percentage': float(iso_outliers.sum() / len(data) * 100)
                }
            
            # DBSCAN Method for clustering-based outlier detection
            if len(data) >= 20:
                scaler = StandardScaler()
                scaled_data = scaler.fit_transform(data.reshape(-1, 1))
                dbscan = DBSCAN(eps=0.5, min_samples=5)
                clusters = dbscan.fit_predict(scaled_data)
                dbscan_outliers = clusters == -1
                outlier_info['methods']['dbscan'] = {
                    'eps': 0.5,
                    'min_samples': 5,
                    'outlier_count': int(dbscan_outliers.sum()),
                    'outlier_indices': indices[dbscan_outliers].tolist(),
                    'outlier_percentage': float(dbscan_outliers.sum() / len(data) * 100)
                }
            
            # Consensus outliers (detected by multiple methods)
            all_outlier_indices = set()
            method_count = {}
            
            for method, info in outlier_info['methods'].items():
                method_indices = set(info['outlier_indices'])
                all_outlier_indices.update(method_indices)
                for idx in method_indices:
                    method_count[idx] = method_count.get(idx, 0) + 1
            
            # Consider consensus if detected by at least 2 methods
            consensus_threshold = 2
            consensus_outliers = [idx for idx, count in method_count.items() if count >= consensus_threshold]
            
            outlier_info['consensus'] = {
                'threshold': consensus_threshold,
                'outlier_count': len(consensus_outliers),
                'outlier_indices': consensus_outliers,
                'outlier_percentage': float(len(consensus_outliers) / len(data) * 100)
            }
            
            # Overall outlier summary
            outlier_info['outlier_indices'] = consensus_outliers
            outlier_info['outlier_values'] = clean_series.loc[consensus_outliers].tolist()
            outlier_info['outlier_percentage'] = float(len(consensus_outliers) / len(data) * 100)
            
        except Exception as e:
            logger.warning(f"Outlier detection failed: {str(e)}")
        
        return outlier_info
    
    def _generate_column_recommendations(self, series: pd.Series, semantic_type: str, 
                                       quality_metrics: Dict[str, Any], 
                                       outliers: Dict[str, Any]) -> List[str]:
        """Generate recommendations for column improvement"""
        recommendations = []
        
        # Completeness recommendations
        if quality_metrics['completeness'] < 95:
            if quality_metrics['completeness'] < 50:
                recommendations.append("CRITICAL: High missing data rate. Consider data collection improvement or imputation strategy.")
            else:
                recommendations.append("Consider implementing missing data imputation or collection improvement.")
        
        # Uniqueness recommendations
        if semantic_type == 'identifier' and quality_metrics['uniqueness'] < 100:
            recommendations.append("WARNING: Identifier column has duplicate values. Investigate data integrity.")
        
        # Outlier recommendations
        if outliers.get('outlier_percentage', 0) > 5:
            recommendations.append(f"Review {outliers['outlier_percentage']:.1f}% outlier values for data quality.")
        
        # Consistency recommendations
        if quality_metrics['consistency'] < 80:
            if semantic_type in ['email', 'phone', 'date']:
                recommendations.append(f"Standardize {semantic_type} format for better consistency.")
            else:
                recommendations.append("Consider data standardization to improve consistency.")
        
        # Type-specific recommendations
        if semantic_type == 'email':
            recommendations.append("Validate email addresses and consider normalization (lowercase).")
        elif semantic_type == 'phone':
            recommendations.append("Standardize phone number format (consider international format).")
        elif semantic_type == 'date':
            recommendations.append("Standardize date format (ISO 8601 recommended).")
        elif semantic_type == 'currency':
            recommendations.append("Ensure consistent currency representation and precision.")
        
        return recommendations
    
    async def _analyze_relationships(self, df: pd.DataFrame) -> Dict[str, Any]:
        """Analyze relationships between columns"""
        relationships = {
            'correlations': {},
            'dependencies': {},
            'potential_keys': {},
            'foreign_key_candidates': []
        }
        
        try:
            # Correlation analysis for numeric columns
            numeric_df = df.select_dtypes(include=[np.number])
            if len(numeric_df.columns) > 1:
                correlation_matrix = numeric_df.corr()
                
                # Find strong correlations
                strong_correlations = []
                for i in range(len(correlation_matrix.columns)):
                    for j in range(i + 1, len(correlation_matrix.columns)):
                        corr_val = correlation_matrix.iloc[i, j]
                        if abs(corr_val) > 0.7:  # Strong correlation threshold
                            strong_correlations.append({
                                'column1': correlation_matrix.columns[i],
                                'column2': correlation_matrix.columns[j],
                                'correlation': float(corr_val),
                                'strength': 'strong' if abs(corr_val) > 0.9 else 'moderate'
                            })
                
                relationships['correlations'] = {
                    'matrix': correlation_matrix.to_dict(),
                    'strong_correlations': strong_correlations
                }
            
            # Functional dependencies (simple heuristic)
            for col1 in df.columns:
                for col2 in df.columns:
                    if col1 != col2:
                        # Check if col1 -> col2 (functional dependency)
                        grouped = df.groupby(col1)[col2].nunique()
                        if (grouped == 1).all():  # Perfect functional dependency
                            if col1 not in relationships['dependencies']:
                                relationships['dependencies'][col1] = []
                            relationships['dependencies'][col1].append(col2)
            
            # Primary key candidates
            for col in df.columns:
                if df[col].nunique() == len(df) and df[col].notna().all():
                    relationships['potential_keys'][col] = {
                        'type': 'primary_key',
                        'uniqueness': 100.0,
                        'completeness': 100.0
                    }
            
            # Foreign key candidates (heuristic based on naming and value patterns)
            for col in df.columns:
                col_lower = col.lower()
                if ('id' in col_lower or col_lower.endswith('_id') or 
                    col_lower.startswith('id_') or col_lower == 'id'):
                    if col not in relationships['potential_keys']:
                        relationships['foreign_key_candidates'].append({
                            'column': col,
                            'confidence': 0.8 if col_lower == 'id' else 0.6,
                            'reasoning': 'Naming convention suggests foreign key'
                        })
                        
        except Exception as e:
            logger.warning(f"Relationship analysis failed: {str(e)}")
        
        return relationships
    
    async def _detect_quality_issues(self, df: pd.DataFrame, 
                                   column_profiles: List[ColumnProfile]) -> List[QualityIssue]:
        """Detect comprehensive data quality issues"""
        issues = []
        
        # Dataset-level issues
        duplicate_rows = df.duplicated().sum()
        if duplicate_rows > 0:
            issues.append(QualityIssue(
                issue_type='duplicate_rows',
                severity='medium',
                description=f'Found {duplicate_rows} duplicate rows',
                affected_rows=int(duplicate_rows),
                suggested_fix='Remove duplicate rows or investigate data collection process',
                confidence=1.0
            ))
        
        # Column-level issues
        for profile in column_profiles:
            col_name = profile.name
            
            # Missing data issues
            null_percentage = profile.quality_metrics['completeness']
            if 100 - null_percentage > 50:
                issues.append(QualityIssue(
                    issue_type='high_missing_data',
                    severity='critical',
                    column=col_name,
                    description=f'Column {col_name} has {100-null_percentage:.1f}% missing data',
                    affected_rows=int(len(df) * (100-null_percentage) / 100),
                    suggested_fix='Implement data imputation or improve data collection',
                    confidence=1.0
                ))
            elif 100 - null_percentage > 20:
                issues.append(QualityIssue(
                    issue_type='moderate_missing_data',
                    severity='medium',
                    column=col_name,
                    description=f'Column {col_name} has {100-null_percentage:.1f}% missing data',
                    affected_rows=int(len(df) * (100-null_percentage) / 100),
                    suggested_fix='Consider data imputation strategies',
                    confidence=0.9
                ))
            
            # Outlier issues
            outlier_percentage = profile.outliers.get('outlier_percentage', 0)
            if outlier_percentage > 10:
                issues.append(QualityIssue(
                    issue_type='high_outliers',
                    severity='medium',
                    column=col_name,
                    description=f'Column {col_name} has {outlier_percentage:.1f}% outlier values',
                    affected_rows=int(len(df) * outlier_percentage / 100),
                    suggested_fix='Review outlier values and consider capping or transformation',
                    confidence=0.8
                ))
            
            # Consistency issues
            consistency = profile.quality_metrics['consistency']
            if consistency < 60:
                issues.append(QualityIssue(
                    issue_type='low_consistency',
                    severity='medium',
                    column=col_name,
                    description=f'Column {col_name} has low consistency score ({consistency:.1f}%)',
                    affected_rows=int(len(df) * (100-consistency) / 100),
                    suggested_fix='Standardize data format and implement validation rules',
                    confidence=0.7
                ))
            
            # Type-specific issues
            if profile.semantic_type == 'identifier' and profile.statistics['unique_count'] != len(df):
                issues.append(QualityIssue(
                    issue_type='non_unique_identifier',
                    severity='high',
                    column=col_name,
                    description=f'Identifier column {col_name} has duplicate values',
                    affected_rows=len(df) - profile.statistics['unique_count'],
                    suggested_fix='Investigate and resolve duplicate identifiers',
                    confidence=1.0
                ))
        
        return issues
    
    def _calculate_quality_score(self, issues: List[QualityIssue], 
                               total_rows: int, total_columns: int) -> float:
        """Calculate overall data quality score"""
        if not issues:
            return 100.0
        
        # Weight different severity levels
        severity_weights = {
            'low': 1,
            'medium': 3,
            'high': 7,
            'critical': 15
        }
        
        total_penalty = 0
        for issue in issues:
            penalty = severity_weights[issue.severity] * (issue.affected_rows / total_rows)
            total_penalty += penalty
        
        # Convert penalty to score (0-100)
        quality_score = max(0, 100 - (total_penalty * 10))
        return float(quality_score)
    
    def _generate_dataset_recommendations(self, column_profiles: List[ColumnProfile], 
                                        issues: List[QualityIssue]) -> List[str]:
        """Generate dataset-level recommendations"""
        recommendations = []
        
        # Priority recommendations based on critical issues
        critical_issues = [issue for issue in issues if issue.severity == 'critical']
        if critical_issues:
            recommendations.append("URGENT: Address critical data quality issues before proceeding with analysis.")
        
        high_issues = [issue for issue in issues if issue.severity == 'high']
        if high_issues:
            recommendations.append("HIGH PRIORITY: Resolve high-severity data quality issues.")
        
        # Missing data strategy
        high_missing_columns = [p for p in column_profiles 
                              if 100 - p.quality_metrics['completeness'] > 20]
        if high_missing_columns:
            recommendations.append(f"Develop missing data strategy for {len(high_missing_columns)} columns with significant gaps.")
        
        # Standardization recommendations
        inconsistent_columns = [p for p in column_profiles 
                              if p.quality_metrics['consistency'] < 80]
        if inconsistent_columns:
            recommendations.append(f"Standardize format for {len(inconsistent_columns)} columns with consistency issues.")
        
        # Data validation
        recommendations.append("Implement data validation rules to prevent future quality issues.")
        recommendations.append("Set up data quality monitoring for ongoing datasets.")
        
        return recommendations
    
    async def _create_visualizations(self, df: pd.DataFrame, 
                                   column_profiles: List[ColumnProfile]) -> Dict[str, Any]:
        """Create visualization data for the frontend"""
        visualizations = {
            'missing_data_heatmap': self._create_missing_data_viz(df),
            'correlation_matrix': self._create_correlation_viz(df),
            'data_types_pie': self._create_data_types_viz(column_profiles),
            'quality_scores': self._create_quality_scores_viz(column_profiles),
            'column_profiles': self._create_column_profile_viz(column_profiles)
        }
        
        return visualizations
    
    def _create_missing_data_viz(self, df: pd.DataFrame) -> Dict[str, Any]:
        """Create missing data visualization data"""
        missing_data = df.isnull().sum().sort_values(ascending=False)
        
        return {
            'type': 'bar',
            'data': {
                'columns': missing_data.index.tolist(),
                'missing_counts': missing_data.values.tolist(),
                'missing_percentages': (missing_data / len(df) * 100).values.tolist()
            },
            'title': 'Missing Data by Column'
        }
    
    def _create_correlation_viz(self, df: pd.DataFrame) -> Dict[str, Any]:
        """Create correlation matrix visualization data"""
        numeric_df = df.select_dtypes(include=[np.number])
        
        if len(numeric_df.columns) < 2:
            return {'type': 'none', 'message': 'Insufficient numeric columns for correlation analysis'}
        
        correlation_matrix = numeric_df.corr()
        
        return {
            'type': 'heatmap',
            'data': {
                'matrix': correlation_matrix.values.tolist(),
                'columns': correlation_matrix.columns.tolist(),
                'index': correlation_matrix.index.tolist()
            },
            'title': 'Correlation Matrix'
        }
    
    def _create_data_types_viz(self, column_profiles: List[ColumnProfile]) -> Dict[str, Any]:
        """Create data types distribution visualization"""
        semantic_types = {}
        for profile in column_profiles:
            semantic_type = profile.semantic_type
            semantic_types[semantic_type] = semantic_types.get(semantic_type, 0) + 1
        
        return {
            'type': 'pie',
            'data': {
                'labels': list(semantic_types.keys()),
                'values': list(semantic_types.values())
            },
            'title': 'Distribution of Data Types'
        }
    
    def _create_quality_scores_viz(self, column_profiles: List[ColumnProfile]) -> Dict[str, Any]:
        """Create quality scores visualization"""
        quality_metrics = ['completeness', 'uniqueness', 'consistency', 'validity']
        
        data = {
            'columns': [profile.name for profile in column_profiles],
            'completeness': [profile.quality_metrics['completeness'] for profile in column_profiles],
            'uniqueness': [profile.quality_metrics['uniqueness'] for profile in column_profiles],
            'consistency': [profile.quality_metrics['consistency'] for profile in column_profiles],
            'validity': [profile.quality_metrics['validity'] for profile in column_profiles]
        }
        
        return {
            'type': 'radar',
            'data': data,
            'title': 'Data Quality Metrics by Column'
        }
    
    def _create_column_profile_viz(self, column_profiles: List[ColumnProfile]) -> Dict[str, Any]:
        """Create individual column profile visualizations"""
        profile_viz = {}
        
        for profile in column_profiles:
            col_viz = {
                'name': profile.name,
                'type': profile.semantic_type,
                'statistics': profile.statistics
            }
            
            # Add distribution info for numeric columns
            if profile.data_type in ['int64', 'float64']:
                if 'histogram' in profile.distribution_info:
                    col_viz['histogram'] = profile.distribution_info['histogram']
            
            profile_viz[profile.name] = col_viz
        
        return profile_viz

# Global instance
comprehensive_profiler = ComprehensiveProfiler()