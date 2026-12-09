"""
Enhanced data operations using DuckDB for analytics and SQLite for metadata
"""
import pandas as pd
from typing import Dict, List, Any, Optional
from datetime import datetime
import logging
from app.services.sqlite_service import sqlite_service
from app.services.duckdb_service import duckdb_service

logger = logging.getLogger(__name__)


class DataOperations:
    """Enhanced data operations with DuckDB analytics + SQLite metadata"""
    
    def __init__(self):
        self.sqlite_service = sqlite_service
        self.duckdb_service = duckdb_service

    async def _ensure_duckdb_dataset(self, dataset_id: str) -> bool:
        """Ensure DuckDB has the dataset synced (migrates legacy SQLite tables if needed)"""
        if await self.duckdb_service.table_exists(dataset_id):
            return True

        # Legacy path: migrate from SQLite row-store into DuckDB
        legacy_df = await self.sqlite_service.query_dataset_data(dataset_id)
        if legacy_df is None or legacy_df.empty:
            logger.warning("DuckDB table missing for %s and legacy data unavailable", dataset_id)
            return False

        logger.info("Migrating dataset %s from SQLite to DuckDB", dataset_id)
        return await self.duckdb_service.store_dataframe(dataset_id, legacy_df)
    
    async def store_dataset(self, dataset_id: str, df: pd.DataFrame, metadata: Dict[str, Any]) -> bool:
        """Store a complete dataset with DuckDB + SQLite"""
        try:
            # Ensure services are initialized
            await self.sqlite_service.initialize()
            await self.duckdb_service.initialize()
            
            stored = await self.duckdb_service.store_dataframe(dataset_id, df)
            if not stored:
                logger.error(f"Failed to persist dataset {dataset_id} into DuckDB")
                return False
            
            # Save metadata
            metadata_saved = await self.sqlite_service.save_dataset_metadata(dataset_id, metadata)
            if not metadata_saved:
                logger.error(f"Failed to save metadata for dataset {dataset_id}")
                return False
            
            logger.info(f"Successfully stored dataset {dataset_id} with {len(df)} rows")
            return True
            
        except Exception as e:
            logger.error(f"Error storing dataset {dataset_id}: {e}")
            return False
        """Query dataset with specific filters"""
        try:
            await self._ensure_duckdb_dataset(dataset_id)
            df = await self.duckdb_service.query_with_filters(dataset_id, filters)
            return df
            
        except Exception as e:
            logger.error(f"Error querying dataset {dataset_id} with filters: {e}")
            return None
    
    async def get_column_statistics(self, dataset_id: str, column_name: str) -> Optional[Dict[str, Any]]:
        """Get statistical information for a specific column"""
        try:
            await self._ensure_duckdb_dataset(dataset_id)
            return await self.duckdb_service.column_statistics(dataset_id, column_name)
            
        except Exception as e:
            logger.error(f"Error getting column statistics for {dataset_id}.{column_name}: {e}")
            return None
    
    async def get_dataset_summary(self, dataset_id: str) -> Optional[Dict[str, Any]]:
        """Get comprehensive dataset summary"""
        try:
            # Get metadata
            metadata = await self.sqlite_service.get_dataset_metadata(dataset_id)
            if not metadata:
                return None
            
            # Get sample data for analysis
            sample_df = await self.get_dataset_sample(dataset_id, 1000)
            if sample_df is None or sample_df.empty:
                return metadata
            
            # Enhance metadata with computed statistics
            summary = {
                'basic_info': {
                    'id': metadata['id'],
                    'name': metadata['name'],
                    'rows': metadata['rows'],
                    'columns': metadata['columns'],
                    'size_bytes': metadata['size_bytes'],
                    'created_at': metadata['created_at'],
                    'updated_at': metadata['updated_at']
                },
                'column_types': {},
                'data_quality': metadata.get('data_quality', {}),
                'sample_data': {
                    'columns': list(sample_df.columns),
                    'rows': sample_df.head(5).where(pd.notnull(sample_df.head(5)), None).to_numpy().tolist(),
                }
            }
            
            # Analyze column types and basic stats
            for column in sample_df.columns:
                col_data = sample_df[column]
                summary['column_types'][column] = {
                    'dtype': str(col_data.dtype),
                    'non_null_count': int(col_data.count()),
                    'null_count': int(col_data.isnull().sum()),
                    'unique_count': int(col_data.nunique()),
                    'is_numeric': pd.api.types.is_numeric_dtype(col_data),
                    'is_categorical': pd.api.types.is_categorical_dtype(col_data) or col_data.dtype == 'object'
                }
                
                if summary['column_types'][column]['is_numeric']:
                    summary['column_types'][column].update({
                        'mean': float(col_data.mean()) if pd.notna(col_data.mean()) else None,
                        'median': float(col_data.median()) if pd.notna(col_data.median()) else None,
                        'std': float(col_data.std()) if pd.notna(col_data.std()) else None,
                        'min': float(col_data.min()) if pd.notna(col_data.min()) else None,
                        'max': float(col_data.max()) if pd.notna(col_data.max()) else None
                    })
            
            return summary
            
        except Exception as e:
            logger.error(f"Error getting dataset summary for {dataset_id}: {e}")
            return None
    
    async def update_dataset_metadata(self, dataset_id: str, updates: Dict[str, Any]) -> bool:
        """Update specific metadata fields for a dataset"""
        try:
            # Get current metadata
            current_metadata = await self.sqlite_service.get_dataset_metadata(dataset_id)
            if not current_metadata:
                logger.error(f"Dataset {dataset_id} not found for metadata update")
                return False
            
            # Merge updates
            updated_metadata = {**current_metadata, **updates}
            updated_metadata['updated_at'] = datetime.now().isoformat()
            
            # Save updated metadata
            return await self.sqlite_service.save_dataset_metadata(dataset_id, updated_metadata)
            
        except Exception as e:
            logger.error(f"Error updating metadata for dataset {dataset_id}: {e}")
            return False
    
    async def get_datasets_list(self) -> List[Dict[str, Any]]:
        """Get list of all available datasets"""
        try:
            return await self.sqlite_service.list_datasets()
            
        except Exception as e:
            logger.error(f"Error getting datasets list: {e}")
            return []
    
    async def optimize_dataset_storage(self, dataset_id: str) -> bool:
        """Optimize dataset storage by running VACUUM and ANALYZE"""
        try:
            await self.duckdb_service.optimize()
            logger.info(f"Optimized DuckDB storage for dataset {dataset_id}")
            return True

        except Exception as e:
            logger.error(f"Error optimizing storage for dataset {dataset_id}: {e}")
            return False
    
    async def get_dataset_sample(self, dataset_id: str, limit: int = 1000, offset: int = 0) -> Optional[pd.DataFrame]:
        """Get a sample of dataset data with optional limit and offset"""
        try:
            await self._ensure_duckdb_dataset(dataset_id)
            
            # Get sample data using fetch_dataframe
            df = await self.duckdb_service.fetch_dataframe(dataset_id, limit=limit, offset=offset)
            
            return df
            
        except Exception as e:
            logger.error(f"Error getting dataset sample for {dataset_id}: {e}")
            return None
    
    async def retrieve_dataset(self, dataset_id: str) -> Optional[pd.DataFrame]:
        """Retrieve the complete dataset (alias for backward compatibility)"""
        return await self.get_dataset_sample(dataset_id, limit=None)


# Global data operations instance
data_operations = DataOperations()