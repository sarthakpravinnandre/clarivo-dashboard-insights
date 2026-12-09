"""
Lightweight AI service for offline data analysis and insights
"""
import pandas as pd
import numpy as np
import json
from typing import Dict, List, Any, Optional, Tuple
from datetime import datetime
import logging
from sklearn.preprocessing import StandardScaler, LabelEncoder
from sklearn.cluster import KMeans
from sklearn.decomposition import PCA
from sklearn.ensemble import IsolationForest
from sklearn.feature_selection import SelectKBest, f_classif
from scipy import stats
import warnings
warnings.filterwarnings('ignore')

logger = logging.getLogger(__name__)


class LightweightAIProcessor:
    """Lightweight AI processor for offline data analysis"""
    
    def __init__(self, max_memory_mb: int = 500):
        self.max_memory_mb = max_memory_mb
        self.scaler = StandardScaler()
        self.label_encoders = {}
        self._initialized = False
    
    def _check_memory_usage(self, df: pd.DataFrame) -> bool:
        """Check if DataFrame fits within memory constraints"""
        memory_usage_mb = df.memory_usage(deep=True).sum() / (1024 * 1024)
        return memory_usage_mb <= self.max_memory_mb
    
    def _sample_data_if_needed(self, df: pd.DataFrame, max_rows: int = 10000) -> pd.DataFrame:
        """Sample data if it's too large for processing"""
        if len(df) > max_rows:
            logger.info(f"Sampling {max_rows} rows from {len(df)} total rows for AI processing")
            return df.sample(n=max_rows, random_state=42)
        return df
    
    def _prepare_numeric_data(self, df: pd.DataFrame) -> Tuple[pd.DataFrame, List[str]]:
        """Prepare numeric data for analysis"""
        numeric_columns = df.select_dtypes(include=[np.number]).columns.tolist()
        
        if not numeric_columns:
            return pd.DataFrame(), []
        
        numeric_df = df[numeric_columns].copy()
        
        # Handle missing values
        numeric_df = numeric_df.fillna(numeric_df.median())
        
        # Remove columns with zero variance
        numeric_df = numeric_df.loc[:, numeric_df.var() != 0]
        
        return numeric_df, numeric_df.columns.tolist()
    
    def _prepare_categorical_data(self, df: pd.DataFrame) -> Tuple[pd.DataFrame, List[str]]:
        """Prepare categorical data for analysis"""
        categorical_columns = df.select_dtypes(include=['object', 'category']).columns.tolist()
        
        if not categorical_columns:
            return pd.DataFrame(), []
        
        categorical_df = df[categorical_columns].copy()
        
        # Handle missing values
        categorical_df = categorical_df.fillna('Unknown')
        
        # Encode categorical variables
        encoded_df = pd.DataFrame()
        for col in categorical_columns:
            if col not in self.label_encoders:
                self.label_encoders[col] = LabelEncoder()
            
            try:
                encoded_df[col] = self.label_encoders[col].fit_transform(categorical_df[col].astype(str))
            except Exception as e:
                logger.warning(f"Error encoding column {col}: {e}")
                continue
        
        return encoded_df, encoded_df.columns.tolist()
    
    async def analyze_patterns(self, df: pd.DataFrame) -> Dict[str, Any]:
        """Analyze patterns in the data using lightweight ML techniques"""
        try:
            if not self._check_memory_usage(df):
                df = self._sample_data_if_needed(df)
            
            patterns = {
                'correlations': {},
                'clusters': {},
                'trends': {},
                'distributions': {},
                'outliers': {},
                'feature_importance': {}
            }
            
            # Prepare data
            numeric_df, numeric_cols = self._prepare_numeric_data(df)
            categorical_df, categorical_cols = self._prepare_categorical_data(df)
            
            # Correlation analysis
            if len(numeric_cols) > 1:
                corr_matrix = numeric_df.corr()
                
                # Find strong correlations
                strong_correlations = []
                for i in range(len(corr_matrix.columns)):
                    for j in range(i + 1, len(corr_matrix.columns)):
                        corr_value = corr_matrix.iloc[i, j]
                        if abs(corr_value) > 0.7:  # Strong correlation threshold
                            strong_correlations.append({
                                'column1': corr_matrix.columns[i],
                                'column2': corr_matrix.columns[j],
                                'correlation': float(corr_value),
                                'strength': 'strong' if abs(corr_value) > 0.8 else 'moderate'
                            })
                
                patterns['correlations'] = {
                    'matrix': corr_matrix.to_dict(),
                    'strong_correlations': strong_correlations
                }
            
            # Clustering analysis
            if len(numeric_cols) >= 2 and len(numeric_df) > 10:
                try:
                    # Determine optimal number of clusters (max 5 for simplicity)
                    max_clusters = min(5, len(numeric_df) // 3)
                    if max_clusters >= 2:
                        scaled_data = self.scaler.fit_transform(numeric_df)
                        
                        # Use elbow method to find optimal clusters
                        inertias = []
                        k_range = range(2, max_clusters + 1)
                        for k in k_range:
                            kmeans = KMeans(n_clusters=k, random_state=42, n_init=10)
                            kmeans.fit(scaled_data)
                            inertias.append(kmeans.inertia_)
                        
                        # Choose optimal k (simple heuristic)
                        optimal_k = k_range[0]  # Default to 2
                        if len(inertias) > 1:
                            # Find elbow point
                            diffs = np.diff(inertias)
                            if len(diffs) > 1:
                                optimal_k = k_range[np.argmax(diffs[:-1]) + 1]
                        
                        # Perform clustering
                        kmeans = KMeans(n_clusters=optimal_k, random_state=42, n_init=10)
                        cluster_labels = kmeans.fit_predict(scaled_data)
                        
                        # Analyze clusters
                        cluster_stats = []
                        for i in range(optimal_k):
                            cluster_mask = cluster_labels == i
                            cluster_data = numeric_df[cluster_mask]
                            
                            cluster_stats.append({
                                'cluster_id': i,
                                'size': int(np.sum(cluster_mask)),
                                'percentage': float(np.sum(cluster_mask) / len(numeric_df) * 100),
                                'centroid': cluster_data.mean().to_dict()
                            })
                        
                        patterns['clusters'] = {
                            'optimal_k': optimal_k,
                            'cluster_stats': cluster_stats,
                            'silhouette_score': self._calculate_silhouette_score(scaled_data, cluster_labels)
                        }
                        
                except Exception as e:
                    logger.warning(f"Clustering analysis failed: {e}")
            
            # Trend analysis for time-series like data
            if len(numeric_cols) > 0:
                trends = {}
                for col in numeric_cols[:5]:  # Limit to first 5 columns
                    series = numeric_df[col].dropna()
                    if len(series) > 3:
                        # Simple trend analysis
                        x = np.arange(len(series))
                        slope, intercept, r_value, p_value, std_err = stats.linregress(x, series)
                        
                        trend_direction = 'increasing' if slope > 0 else 'decreasing' if slope < 0 else 'stable'
                        trend_strength = 'strong' if abs(r_value) > 0.7 else 'moderate' if abs(r_value) > 0.3 else 'weak'
                        
                        trends[col] = {
                            'direction': trend_direction,
                            'strength': trend_strength,
                            'slope': float(slope),
                            'r_squared': float(r_value ** 2),
                            'p_value': float(p_value)
                        }
                
                patterns['trends'] = trends
            
            # Distribution analysis
            if len(numeric_cols) > 0:
                distributions = {}
                for col in numeric_cols[:5]:  # Limit to first 5 columns
                    series = numeric_df[col].dropna()
                    if len(series) > 0:
                        # Basic distribution statistics
                        distributions[col] = {
                            'mean': float(series.mean()),
                            'median': float(series.median()),
                            'std': float(series.std()),
                            'skewness': float(stats.skew(series)),
                            'kurtosis': float(stats.kurtosis(series)),
                            'normality_test': self._test_normality(series)
                        }
                
                patterns['distributions'] = distributions
            
            return patterns
            
        except Exception as e:
            logger.error(f"Error in pattern analysis: {e}")
            return {'error': str(e)}
    
    def _calculate_silhouette_score(self, data: np.ndarray, labels: np.ndarray) -> float:
        """Calculate silhouette score for clustering quality"""
        try:
            from sklearn.metrics import silhouette_score
            return float(silhouette_score(data, labels))
        except Exception:
            return 0.0
    
    def _test_normality(self, series: pd.Series) -> Dict[str, Any]:
        """Test if data follows normal distribution"""
        try:
            if len(series) < 8:  # Minimum sample size for Shapiro-Wilk
                return {'test': 'insufficient_data', 'is_normal': False}
            
            # Use Shapiro-Wilk test for small samples, Anderson-Darling for larger
            if len(series) <= 5000:
                statistic, p_value = stats.shapiro(series)
                test_name = 'shapiro_wilk'
            else:
                # For large samples, use Kolmogorov-Smirnov test
                statistic, p_value = stats.kstest(series, 'norm')
                test_name = 'kolmogorov_smirnov'
            
            return {
                'test': test_name,
                'statistic': float(statistic),
                'p_value': float(p_value),
                'is_normal': p_value > 0.05
            }
        except Exception as e:
            return {'test': 'error', 'error': str(e), 'is_normal': False}
    
    async def detect_anomalies(self, df: pd.DataFrame) -> List[Dict[str, Any]]:
        """Detect anomalies in the data using Isolation Forest"""
        try:
            if not self._check_memory_usage(df):
                df = self._sample_data_if_needed(df)
            
            numeric_df, numeric_cols = self._prepare_numeric_data(df)
            
            if len(numeric_cols) == 0 or len(numeric_df) < 10:
                return []
            
            # Use Isolation Forest for anomaly detection
            isolation_forest = IsolationForest(
                contamination=0.1,  # Expect 10% anomalies
                random_state=42,
                n_estimators=50  # Reduced for performance
            )
            
            scaled_data = self.scaler.fit_transform(numeric_df)
            anomaly_labels = isolation_forest.fit_predict(scaled_data)
            anomaly_scores = isolation_forest.score_samples(scaled_data)
            
            anomalies = []
            anomaly_indices = np.where(anomaly_labels == -1)[0]
            
            for idx in anomaly_indices[:20]:  # Limit to top 20 anomalies
                original_idx = numeric_df.index[idx]
                anomalies.append({
                    'row_index': int(original_idx),
                    'anomaly_score': float(anomaly_scores[idx]),
                    'values': numeric_df.iloc[idx].to_dict(),
                    'severity': 'high' if anomaly_scores[idx] < -0.5 else 'medium'
                })
            
            # Sort by anomaly score (most anomalous first)
            anomalies.sort(key=lambda x: x['anomaly_score'])
            
            return anomalies
            
        except Exception as e:
            logger.error(f"Error in anomaly detection: {e}")
            return []
    
    async def find_outliers(self, df: pd.DataFrame, column: Optional[str] = None, method: str = "iqr") -> Dict[str, Any]:
        """Find outliers in dataset using statistical methods"""
        try:
            df = self._sample_data_if_needed(df)
            
            if not self._check_memory_usage(df):
                return {"error": "Dataset too large for outlier detection"}
            
            numeric_df, numeric_columns = self._prepare_numeric_data(df)
            
            if numeric_df.empty:
                return {"error": "No numeric columns found for outlier detection"}
            
            # If specific column requested, check if it exists
            if column and column not in numeric_columns:
                return {"error": f"Column '{column}' not found or not numeric"}
            
            # Determine which columns to analyze
            columns_to_analyze = [column] if column else numeric_columns
            
            outliers_result = {}
            
            for col in columns_to_analyze:
                if col not in numeric_df.columns:
                    continue
                    
                series = numeric_df[col].dropna()
                if len(series) < 4:  # Need minimum data points
                    continue
                
                if method.lower() == "iqr":
                    # IQR method
                    Q1 = series.quantile(0.25)
                    Q3 = series.quantile(0.75)
                    IQR = Q3 - Q1
                    lower_bound = Q1 - 1.5 * IQR
                    upper_bound = Q3 + 1.5 * IQR
                    
                    outliers = series[(series < lower_bound) | (series > upper_bound)]
                    
                elif method.lower() == "zscore":
                    # Z-score method
                    z_scores = np.abs(stats.zscore(series))
                    outliers = series[z_scores > 3]
                    
                elif method.lower() == "isolation_forest":
                    # Isolation Forest method
                    iso_forest = IsolationForest(contamination=0.1, random_state=42)
                    predictions = iso_forest.fit_predict(series.values.reshape(-1, 1))
                    outliers = series[predictions == -1]
                    
                else:
                    outliers = pd.Series(dtype=series.dtype)
                
                outliers_result[col] = {
                    "count": len(outliers),
                    "percentage": (len(outliers) / len(series)) * 100,
                    "method": method,
                    "values": outliers.tolist()[:50],  # Limit to first 50 outliers
                    "bounds": {
                        "lower": float(lower_bound) if method == "iqr" else None,
                        "upper": float(upper_bound) if method == "iqr" else None
                    },
                    "statistics": {
                        "mean": float(series.mean()),
                        "std": float(series.std()),
                        "min": float(series.min()),
                        "max": float(series.max()),
                        "q1": float(series.quantile(0.25)),
                        "q3": float(series.quantile(0.75))
                    }
                }
            
            return {
                "columns_analyzed": len(outliers_result),
                "method_used": method,
                "outliers": outliers_result,
                "total_outliers": sum(col_data["count"] for col_data in outliers_result.values())
            }
            
        except Exception as e:
            logger.error(f"Error in outlier detection: {e}")
            return {"error": str(e)}
    
    async def generate_insights(self, df: pd.DataFrame) -> List[Dict[str, Any]]:
        """Generate human-readable insights about the data"""
        try:
            insights = []
            
            # Basic data insights
            total_rows = len(df)
            total_cols = len(df.columns)
            missing_percentage = (df.isnull().sum().sum() / (total_rows * total_cols)) * 100
            
            insights.append({
                'type': 'data_overview',
                'title': 'Dataset Overview',
                'description': f'Dataset contains {total_rows:,} rows and {total_cols} columns with {missing_percentage:.1f}% missing values.',
                'priority': 'high',
                'actionable': bool(missing_percentage > 10)
            })
            
            # Column type insights
            numeric_cols = df.select_dtypes(include=[np.number]).columns
            categorical_cols = df.select_dtypes(include=['object', 'category']).columns
            
            if len(numeric_cols) > 0:
                insights.append({
                    'type': 'column_types',
                    'title': 'Data Types',
                    'description': f'Found {len(numeric_cols)} numeric columns and {len(categorical_cols)} categorical columns.',
                    'priority': 'medium',
                    'details': {
                        'numeric_columns': list(numeric_cols),
                        'categorical_columns': list(categorical_cols)
                    }
                })
            
            # Missing data insights
            missing_cols = df.columns[df.isnull().any()].tolist()
            if missing_cols:
                high_missing_cols = [col for col in missing_cols if (df[col].isnull().sum() / len(df)) > 0.5]
                
                if high_missing_cols:
                    insights.append({
                        'type': 'data_quality',
                        'title': 'High Missing Data',
                        'description': f'Columns {", ".join(high_missing_cols)} have more than 50% missing values.',
                        'priority': 'high',
                        'actionable': True,
                        'recommendation': 'Consider removing these columns or investigating data collection issues.'
                    })
            
            # Duplicate data insights
            duplicate_count = df.duplicated().sum()
            if duplicate_count > 0:
                duplicate_percentage = (duplicate_count / len(df)) * 100
                insights.append({
                    'type': 'data_quality',
                    'title': 'Duplicate Records',
                    'description': f'Found {duplicate_count:,} duplicate rows ({duplicate_percentage:.1f}% of data).',
                    'priority': 'medium' if duplicate_percentage < 5 else 'high',
                    'actionable': True,
                    'recommendation': 'Review and remove duplicate records if appropriate.'
                })
            
            # Numeric data insights
            if len(numeric_cols) > 0:
                for col in numeric_cols[:3]:  # Limit to first 3 columns
                    series = df[col].dropna()
                    if len(series) > 0:
                        outlier_threshold = 3  # 3 standard deviations
                        z_scores = np.abs(stats.zscore(series))
                        outliers = np.sum(z_scores > outlier_threshold)
                        
                        if outliers > 0:
                            outlier_percentage = (outliers / len(series)) * 100
                            insights.append({
                                'type': 'outliers',
                                'title': f'Outliers in {col}',
                                'description': f'Column "{col}" has {outliers} potential outliers ({outlier_percentage:.1f}% of values).',
                                'priority': 'medium' if outlier_percentage < 5 else 'high',
                                'actionable': True,
                                'recommendation': 'Investigate outliers to determine if they are errors or valid extreme values.'
                            })
            
            # Categorical data insights
            if len(categorical_cols) > 0:
                for col in categorical_cols[:3]:  # Limit to first 3 columns
                    value_counts = df[col].value_counts()
                    unique_count = len(value_counts)
                    
                    if unique_count == 1:
                        insights.append({
                            'type': 'data_quality',
                            'title': f'Constant Column: {col}',
                            'description': f'Column "{col}" has only one unique value: "{value_counts.index[0]}".',
                            'priority': 'medium',
                            'actionable': True,
                            'recommendation': 'Consider removing this column as it provides no information.'
                        })
                    elif unique_count > len(df) * 0.9:
                        insights.append({
                            'type': 'data_structure',
                            'title': f'High Cardinality: {col}',
                            'description': f'Column "{col}" has {unique_count} unique values ({unique_count/len(df)*100:.1f}% of rows).',
                            'priority': 'low',
                            'recommendation': 'High cardinality columns may need special handling for analysis.'
                        })
            
            return insights
            
        except Exception as e:
            logger.error(f"Error generating insights: {e}")
            return [{
                'type': 'error',
                'title': 'Analysis Error',
                'description': f'Error generating insights: {str(e)}',
                'priority': 'high'
            }]
    
    async def suggest_visualizations(self, df: pd.DataFrame) -> List[Dict[str, Any]]:
        """Suggest appropriate visualizations based on data characteristics"""
        try:
            suggestions = []
            
            numeric_cols = df.select_dtypes(include=[np.number]).columns.tolist()
            categorical_cols = df.select_dtypes(include=['object', 'category']).columns.tolist()
            
            # Single numeric column suggestions
            if len(numeric_cols) >= 1:
                for col in numeric_cols[:3]:  # Limit suggestions
                    suggestions.append({
                        'chart_type': 'histogram',
                        'title': f'Distribution of {col}',
                        'description': f'Show the distribution of values in {col}',
                        'config': {
                            'xAxis': col,
                            'yAxis': 'count'
                        },
                        'confidence': 0.9,
                        'reason': 'Histogram is ideal for showing distribution of numeric data'
                    })
            
            # Two numeric columns suggestions
            if len(numeric_cols) >= 2:
                col1, col2 = numeric_cols[0], numeric_cols[1]
                suggestions.append({
                    'chart_type': 'scatter',
                    'title': f'{col2} vs {col1}',
                    'description': f'Explore relationship between {col1} and {col2}',
                    'config': {
                        'xAxis': col1,
                        'yAxis': col2
                    },
                    'confidence': 0.8,
                    'reason': 'Scatter plot reveals correlations between numeric variables'
                })
            
            # Categorical column suggestions
            if len(categorical_cols) >= 1:
                for col in categorical_cols[:2]:  # Limit suggestions
                    unique_count = df[col].nunique()
                    
                    if unique_count <= 10:  # Good for pie/bar charts
                        suggestions.append({
                            'chart_type': 'bar',
                            'title': f'Count by {col}',
                            'description': f'Show frequency of categories in {col}',
                            'config': {
                                'xAxis': col,
                                'yAxis': 'count'
                            },
                            'confidence': 0.9,
                            'reason': 'Bar chart effectively shows categorical distributions'
                        })
                        
                        suggestions.append({
                            'chart_type': 'pie',
                            'title': f'Proportion by {col}',
                            'description': f'Show proportional breakdown of {col}',
                            'config': {
                                'xAxis': col,
                                'yAxis': 'count'
                            },
                            'confidence': 0.7,
                            'reason': 'Pie chart shows proportions of categorical data'
                        })

                        suggestions.append({
                            'chart_type': 'treemap',
                            'title': f'Composition by {col} (Treemap)',
                            'description': f'Show part-to-whole composition for {col}',
                            'config': {
                                'xAxis': col,
                                'yAxis': 'count'
                            },
                            'confidence': 0.72,
                            'reason': 'Treemap is a compact way to compare category shares'
                        })

                        if unique_count <= 8:
                            suggestions.append({
                                'chart_type': 'radar',
                                'title': f'Comparison by {col} (Radar)',
                                'description': f'Alternative comparison view for {col} categories',
                                'config': {
                                    'xAxis': col,
                                    'yAxis': 'count'
                                },
                                'confidence': 0.65,
                                'reason': 'Radar chart can work well when the number of categories is small'
                            })
            
            # Mixed data suggestions
            if len(numeric_cols) >= 1 and len(categorical_cols) >= 1:
                num_col = numeric_cols[0]
                cat_col = categorical_cols[0]
                
                if df[cat_col].nunique() <= 8:  # Reasonable number of categories
                    suggestions.append({
                        'chart_type': 'boxplot',
                        'title': f'{num_col} by {cat_col}',
                        'description': f'Compare {num_col} distribution across {cat_col} categories',
                        'config': {
                            'xAxis': cat_col,
                            'yAxis': num_col
                        },
                        'confidence': 0.8,
                        'reason': 'Box plot compares numeric distributions across categories'
                    })
            
            # Time series suggestions (if date-like columns exist)
            date_cols = df.select_dtypes(include=['datetime64']).columns.tolist()
            if len(date_cols) >= 1 and len(numeric_cols) >= 1:
                date_col = date_cols[0]
                num_col = numeric_cols[0]
                
                suggestions.append({
                    'chart_type': 'line',
                    'title': f'{num_col} over time',
                    'description': f'Show trend of {num_col} over {date_col}',
                    'config': {
                        'xAxis': date_col,
                        'yAxis': num_col
                    },
                    'confidence': 0.9,
                    'reason': 'Line chart is perfect for time series data'
                })
            
            # Correlation heatmap for multiple numeric columns
            if len(numeric_cols) >= 3:
                suggestions.append({
                    'chart_type': 'heatmap',
                    'title': 'Correlation Matrix',
                    'description': 'Show correlations between all numeric variables',
                    'config': {
                        'type': 'correlation'
                    },
                    'confidence': 0.7,
                    'reason': 'Heatmap reveals patterns in multi-variable relationships'
                })
            
            # Sort by confidence
            suggestions.sort(key=lambda x: x['confidence'], reverse=True)
            
            return suggestions[:6]  # Return top 6 suggestions
            
        except Exception as e:
            logger.error(f"Error suggesting visualizations: {e}")
            return []
    
    async def answer_question(self, df: pd.DataFrame, question: str) -> str:
        """Answer natural language questions about the data with comprehensive analysis"""
        try:
            question_lower = question.lower()

            # Dataset overview questions
            if any(word in question_lower for word in ['overview', 'summary', 'describe', 'what is', 'tell me about']):
                total_rows = len(df)
                total_cols = len(df.columns)
                numeric_cols = len(df.select_dtypes(include=[np.number]).columns)
                categorical_cols = total_cols - numeric_cols
                missing_data = df.isnull().sum().sum()
                missing_pct = (missing_data / (total_rows * total_cols)) * 100

                response = f"## Dataset Overview\n\n"
                response += f"This dataset contains **{total_rows:,} rows** and **{total_cols} columns**.\n\n"
                response += f"**Column Types:**\n"
                response += f"- Numeric columns: {numeric_cols}\n"
                response += f"- Categorical columns: {categorical_cols}\n\n"
                response += f"**Data Quality:**\n"
                response += f"- Missing values: {missing_data:,} ({missing_pct:.1f}% of total data)\n"

                if missing_pct > 10:
                    response += "⚠️ **Warning:** High percentage of missing data detected. Consider data cleaning.\n\n"
                else:
                    response += "✅ Data completeness looks good.\n\n"

                response += f"**Column Details:**\n"
                for col in df.columns[:10]:  # Show first 10 columns
                    dtype = "numeric" if df[col].dtype in ['int64', 'float64'] else "categorical"
                    missing = df[col].isnull().sum()
                    response += f"- **{col}** ({dtype}): {missing} missing values\n"

                if len(df.columns) > 10:
                    response += f"- ... and {len(df.columns) - 10} more columns\n"

                return response

            # Statistical analysis questions
            if any(word in question_lower for word in ['statistics', 'stats', 'analyze', 'distribution']):
                numeric_df = df.select_dtypes(include=[np.number])
                if numeric_df.empty:
                    return "No numeric columns found for statistical analysis."

                response = "## Statistical Analysis\n\n"
                response += f"Analysis of {len(numeric_df.columns)} numeric columns:\n\n"

                for col in numeric_df.columns[:5]:  # Limit to first 5 columns
                    stats = numeric_df[col].describe()
                    response += f"### {col}\n"
                    response += f"- **Count:** {stats['count']:.0f}\n"
                    response += f"- **Mean:** {stats['mean']:.2f}\n"
                    response += f"- **Median:** {stats['50%']:.2f}\n"
                    response += f"- **Standard Deviation:** {stats['std']:.2f}\n"
                    response += f"- **Min:** {stats['min']:.2f}\n"
                    response += f"- **Max:** {stats['max']:.2f}\n"
                    response += f"- **Range:** {stats['max'] - stats['min']:.2f}\n\n"

                if len(numeric_df.columns) > 5:
                    response += f"... and {len(numeric_df.columns) - 5} more numeric columns\n"

                return response

            # Correlation analysis
            if 'correlation' in question_lower or 'relationship' in question_lower:
                numeric_cols = df.select_dtypes(include=[np.number]).columns
                if len(numeric_cols) < 2:
                    return "Need at least 2 numeric columns for correlation analysis."

                corr_matrix = df[numeric_cols].corr()

                response = "## Correlation Analysis\n\n"
                response += "Correlation matrix showing relationships between numeric variables:\n\n"

                # Find strongest correlations
                correlations = []
                for i in range(len(corr_matrix.columns)):
                    for j in range(i + 1, len(corr_matrix.columns)):
                        corr_value = corr_matrix.iloc[i, j]
                        if not pd.isna(corr_value):
                            correlations.append((corr_matrix.columns[i], corr_matrix.columns[j], abs(corr_value), corr_value))

                correlations.sort(key=lambda x: x[2], reverse=True)

                response += "### Strongest Correlations:\n\n"
                for col1, col2, abs_corr, corr in correlations[:10]:  # Top 10 correlations
                    strength = "Very Strong" if abs_corr > 0.8 else "Strong" if abs_corr > 0.6 else "Moderate" if abs_corr > 0.3 else "Weak"
                    direction = "positive" if corr > 0 else "negative"
                    response += f"- **{col1} ↔ {col2}**: {corr:.3f} ({strength} {direction} correlation)\n"

                response += "\n### Interpretation:\n"
                response += "- **Strong correlations (|r| > 0.7)** indicate variables that tend to move together\n"
                response += "- **Weak correlations (|r| < 0.3)** suggest little linear relationship\n"
                response += "- **Negative correlations** mean variables move in opposite directions\n"

                return response

            # Outlier detection
            if 'outlier' in question_lower or 'anomaly' in question_lower:
                numeric_cols = df.select_dtypes(include=[np.number]).columns
                if numeric_cols.empty:
                    return "No numeric columns found for outlier analysis."

                response = "## Outlier Analysis\n\n"

                total_outliers = 0
                for col in numeric_cols[:5]:  # Check first 5 numeric columns
                    # Using IQR method
                    Q1 = df[col].quantile(0.25)
                    Q3 = df[col].quantile(0.75)
                    IQR = Q3 - Q1
                    lower_bound = Q1 - 1.5 * IQR
                    upper_bound = Q3 + 1.5 * IQR

                    outliers = df[(df[col] < lower_bound) | (df[col] > upper_bound)][col]
                    outlier_count = len(outliers)
                    total_outliers += outlier_count

                    if outlier_count > 0:
                        response += f"### {col}\n"
                        response += f"- Outliers detected: {outlier_count}\n"
                        response += f"- Normal range: {lower_bound:.2f} to {upper_bound:.2f}\n"
                        response += f"- Outlier values: {outliers.tolist()[:5]}{'...' if len(outliers) > 5 else ''}\n\n"

                if total_outliers == 0:
                    response += "✅ No significant outliers detected in the analyzed columns.\n"
                else:
                    response += f"**Total outliers found:** {total_outliers} across all analyzed columns.\n\n"
                    response += "**Note:** Outliers can indicate data quality issues or genuine extreme values. "

                return response

            # Data quality assessment
            if any(word in question_lower for word in ['quality', 'clean', 'issues', 'problems']):
                response = "## Data Quality Assessment\n\n"

                # Missing data analysis
                missing_by_col = df.isnull().sum()
                total_missing = missing_by_col.sum()
                missing_pct = (total_missing / (len(df) * len(df.columns))) * 100

                response += f"### Missing Data\n"
                response += f"- Total missing values: {total_missing:,} ({missing_pct:.1f}%)\n\n"

                if total_missing > 0:
                    response += "**Columns with missing data:**\n"
                    for col, count in missing_by_col[missing_by_col > 0].head(10).items():
                        pct = (count / len(df)) * 100
                        response += f"- {col}: {count} missing ({pct:.1f}%)\n"
                    response += "\n"

                # Duplicate analysis
                duplicates = df.duplicated().sum()
                dup_pct = (duplicates / len(df)) * 100

                response += f"### Duplicate Rows\n"
                response += f"- Duplicate rows: {duplicates} ({dup_pct:.1f}%)\n\n"

                # Data type analysis
                response += f"### Data Types\n"
                dtype_counts = df.dtypes.value_counts()
                for dtype, count in dtype_counts.items():
                    response += f"- {dtype}: {count} columns\n"
                response += "\n"

                # Recommendations
                response += f"### Recommendations\n"
                if missing_pct > 5:
                    response += "- 🔴 **High missing data**: Consider imputation or removal of problematic columns\n"
                if dup_pct > 1:
                    response += "- 🟡 **Duplicates detected**: Consider removing duplicate rows\n"
                if missing_pct <= 5 and dup_pct <= 1:
                    response += "- ✅ **Data quality looks good**\n"

                return response

            # Trend analysis
            if any(word in question_lower for word in ['trend', 'change', 'over time', 'time series']):
                date_cols = []
                for col in df.columns:
                    if df[col].dtype == 'object':
                        try:
                            pd.to_datetime(df[col].head(10))
                            date_cols.append(col)
                        except:
                            continue

                if date_cols:
                    response = "## Time Series Analysis\n\n"
                    response += f"Found potential date columns: {', '.join(date_cols)}\n\n"
                    response += "For trend analysis, consider:\n"
                    response += "1. Converting date columns to proper datetime format\n"
                    response += "2. Setting date column as index\n"
                    response += "3. Using rolling averages or exponential smoothing\n"
                    response += "4. Creating visualizations like line charts over time\n"
                    return response
                else:
                    return "No date columns detected for time series analysis. Consider adding date/time columns for trend analysis."

            # Default comprehensive response
            return """## Data Analysis Assistant

I can help you analyze your dataset in several ways:

### 📊 **Dataset Overview**
- Get summary statistics, column types, and data quality metrics
- Ask: "Give me an overview of the dataset" or "Summarize the data"

### 📈 **Statistical Analysis**
- Detailed statistics for numeric columns (mean, median, standard deviation, etc.)
- Ask: "Show me statistics" or "Analyze the distributions"

### 🔗 **Correlation Analysis**
- Find relationships between numeric variables
- Ask: "Show correlations" or "What variables are related?"

### 🎯 **Outlier Detection**
- Identify unusual values that might indicate errors or important findings
- Ask: "Find outliers" or "Check for anomalies"

### ✨ **Data Quality**
- Assess missing data, duplicates, and data type issues
- Ask: "Check data quality" or "Are there any issues?"

### 📅 **Trend Analysis**
- Analyze patterns over time (if date columns exist)
- Ask: "Show trends" or "Analyze over time"

Try asking specific questions about your data, and I'll provide detailed, comprehensive analysis!

**Example questions:**
- "What's the data quality like?"
- "Show me correlations between variables"
- "Are there any outliers?"
- "Give me an overview of the dataset"
- "What are the key statistics?"

"""

        except Exception as e:
            logger.error(f"Error answering question: {e}")
            return f"I encountered an error while analyzing your question: {str(e)}. Please try rephrasing your question or check your data format."


# Global lightweight AI processor instance
lightweight_ai_processor = LightweightAIProcessor()