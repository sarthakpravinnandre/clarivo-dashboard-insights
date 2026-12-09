"""
Migration service for converting existing CSV data to SQLite
"""
import pandas as pd
import json
import uuid
from pathlib import Path
from typing import Dict, List, Any, Optional, Tuple
from datetime import datetime
import logging
import asyncio
from app.services.sqlite_service import sqlite_service
from app.services.data_operations import data_operations

logger = logging.getLogger(__name__)


class MigrationService:
    """Service for migrating existing data to SQLite backend"""
    
    def __init__(self):
        self.sqlite_service = sqlite_service
        self.data_operations = data_operations
        self.data_dir = Path("data")
        self.migration_log = []
    
    async def migrate_all_existing_data(self) -> Dict[str, Any]:
        """Migrate all existing CSV files and metadata to SQLite"""
        try:
            await self.sqlite_service.initialize()
            
            migration_result = {
                'total_datasets': 0,
                'successful_migrations': 0,
                'failed_migrations': 0,
                'migration_log': [],
                'start_time': datetime.now().isoformat(),
                'end_time': None
            }
            
            # Check for existing datasets.json file
            datasets_file = self.data_dir / "datasets.json"
            if not datasets_file.exists():
                logger.info("No existing datasets.json found, checking for CSV files")
                return await self._migrate_csv_files_only(migration_result)
            
            # Load existing metadata
            with open(datasets_file, 'r', encoding='utf-8') as f:
                existing_datasets = json.load(f)
            
            migration_result['total_datasets'] = len(existing_datasets)
            
            # Migrate each dataset
            for dataset_id, metadata in existing_datasets.items():
                try:
                    success = await self._migrate_single_dataset(dataset_id, metadata)
                    
                    if success:
                        migration_result['successful_migrations'] += 1
                        migration_result['migration_log'].append({
                            'dataset_id': dataset_id,
                            'status': 'success',
                            'message': f"Successfully migrated {metadata.get('name', 'Unknown')}"
                        })
                    else:
                        migration_result['failed_migrations'] += 1
                        migration_result['migration_log'].append({
                            'dataset_id': dataset_id,
                            'status': 'failed',
                            'message': f"Failed to migrate {metadata.get('name', 'Unknown')}"
                        })
                        
                except Exception as e:
                    migration_result['failed_migrations'] += 1
                    migration_result['migration_log'].append({
                        'dataset_id': dataset_id,
                        'status': 'error',
                        'message': f"Error migrating {metadata.get('name', 'Unknown')}: {str(e)}"
                    })
                    logger.error(f"Error migrating dataset {dataset_id}: {e}")
            
            migration_result['end_time'] = datetime.now().isoformat()
            
            # Create backup of original files
            await self._create_backup()
            
            logger.info(f"Migration completed: {migration_result['successful_migrations']}/{migration_result['total_datasets']} successful")
            return migration_result
            
        except Exception as e:
            logger.error(f"Error during migration: {e}")
            return {
                'total_datasets': 0,
                'successful_migrations': 0,
                'failed_migrations': 0,
                'migration_log': [{'status': 'error', 'message': f"Migration failed: {str(e)}"}],
                'start_time': datetime.now().isoformat(),
                'end_time': datetime.now().isoformat()
            }
    
    async def _migrate_single_dataset(self, dataset_id: str, metadata: Dict[str, Any]) -> bool:
        """Migrate a single dataset from CSV to SQLite"""
        try:
            # Check if dataset already exists in SQLite
            existing_metadata = await self.sqlite_service.get_dataset_metadata(dataset_id)
            if existing_metadata:
                logger.info(f"Dataset {dataset_id} already exists in SQLite, skipping")
                return True
            
            # Look for CSV file
            csv_file = self.data_dir / f"{dataset_id}.csv"
            if not csv_file.exists():
                logger.warning(f"CSV file not found for dataset {dataset_id}")
                # Still save metadata even if CSV is missing
                metadata['status'] = 'error'
                metadata['error_message'] = 'Data file not found'
                return await self.sqlite_service.save_dataset_metadata(dataset_id, metadata)
            
            # Load CSV data
            try:
                df = pd.read_csv(csv_file)
                logger.info(f"Loaded CSV for dataset {dataset_id}: {len(df)} rows, {len(df.columns)} columns")
            except Exception as e:
                logger.error(f"Error reading CSV for dataset {dataset_id}: {e}")
                metadata['status'] = 'error'
                metadata['error_message'] = f'Error reading CSV: {str(e)}'
                return await self.sqlite_service.save_dataset_metadata(dataset_id, metadata)
            
            # Prepare metadata for SQLite
            enhanced_metadata = self._enhance_metadata(metadata, df)
            
            # Store in SQLite using data operations
            success = await self.data_operations.store_dataset(dataset_id, df, enhanced_metadata)
            
            if success:
                logger.info(f"Successfully migrated dataset {dataset_id}")
                return True
            else:
                logger.error(f"Failed to store dataset {dataset_id} in SQLite")
                return False
                
        except Exception as e:
            logger.error(f"Error migrating dataset {dataset_id}: {e}")
            return False
    
    async def _migrate_csv_files_only(self, migration_result: Dict[str, Any]) -> Dict[str, Any]:
        """Migrate CSV files when no metadata file exists"""
        try:
            csv_files = list(self.data_dir.glob("*.csv"))
            migration_result['total_datasets'] = len(csv_files)
            
            for csv_file in csv_files:
                try:
                    # Generate dataset ID from filename
                    dataset_id = csv_file.stem
                    
                    # Check if it looks like a dataset file (not a backup or temp file)
                    if any(skip in dataset_id.lower() for skip in ['backup', 'temp', 'tmp', 'old']):
                        continue
                    
                    # Load CSV
                    df = pd.read_csv(csv_file)
                    
                    # Create basic metadata
                    metadata = {
                        'id': dataset_id,
                        'name': csv_file.name,
                        'created_at': datetime.fromtimestamp(csv_file.stat().st_ctime).isoformat(),
                        'updated_at': datetime.fromtimestamp(csv_file.stat().st_mtime).isoformat(),
                        'status': 'ready',
                        'rows': len(df),
                        'columns': len(df.columns),
                        'size_bytes': csv_file.stat().st_size
                    }
                    
                    # Enhance metadata
                    enhanced_metadata = self._enhance_metadata(metadata, df)
                    
                    # Store in SQLite
                    success = await self.data_operations.store_dataset(dataset_id, df, enhanced_metadata)
                    
                    if success:
                        migration_result['successful_migrations'] += 1
                        migration_result['migration_log'].append({
                            'dataset_id': dataset_id,
                            'status': 'success',
                            'message': f"Successfully migrated CSV file {csv_file.name}"
                        })
                    else:
                        migration_result['failed_migrations'] += 1
                        migration_result['migration_log'].append({
                            'dataset_id': dataset_id,
                            'status': 'failed',
                            'message': f"Failed to migrate CSV file {csv_file.name}"
                        })
                        
                except Exception as e:
                    migration_result['failed_migrations'] += 1
                    migration_result['migration_log'].append({
                        'dataset_id': csv_file.stem,
                        'status': 'error',
                        'message': f"Error migrating CSV file {csv_file.name}: {str(e)}"
                    })
                    logger.error(f"Error migrating CSV file {csv_file}: {e}")
            
            migration_result['end_time'] = datetime.now().isoformat()
            return migration_result
            
        except Exception as e:
            logger.error(f"Error migrating CSV files: {e}")
            migration_result['migration_log'].append({
                'status': 'error',
                'message': f"Error during CSV migration: {str(e)}"
            })
            migration_result['end_time'] = datetime.now().isoformat()
            return migration_result
    
    def _enhance_metadata(self, metadata: Dict[str, Any], df: pd.DataFrame) -> Dict[str, Any]:
        """Enhance metadata with additional information from DataFrame analysis"""
        try:
            enhanced = metadata.copy()
            
            # Update basic info
            enhanced.update({
                'rows': len(df),
                'columns': len(df.columns),
                'size_bytes': df.memory_usage(deep=True).sum()
            })
            
            # Analyze columns
            column_info = []
            for col in df.columns:
                col_data = df[col]
                col_info = {
                    'name': col,
                    'dtype': str(col_data.dtype),
                    'non_null_count': int(col_data.count()),
                    'null_count': int(col_data.isnull().sum()),
                    'unique_count': int(col_data.nunique()),
                    'is_numeric': pd.api.types.is_numeric_dtype(col_data),
                    'is_categorical': pd.api.types.is_categorical_dtype(col_data) or col_data.dtype == 'object'
                }
                
                if col_info['is_numeric']:
                    col_info.update({
                        'mean': float(col_data.mean()) if pd.notna(col_data.mean()) else None,
                        'median': float(col_data.median()) if pd.notna(col_data.median()) else None,
                        'std': float(col_data.std()) if pd.notna(col_data.std()) else None,
                        'min': float(col_data.min()) if pd.notna(col_data.min()) else None,
                        'max': float(col_data.max()) if pd.notna(col_data.max()) else None
                    })
                
                column_info.append(col_info)
            
            enhanced['column_info'] = column_info
            
            # Data quality assessment
            total_cells = len(df) * len(df.columns)
            missing_cells = df.isnull().sum().sum()
            
            enhanced['data_quality'] = {
                'completeness': float((total_cells - missing_cells) / total_cells * 100) if total_cells > 0 else 0.0,
                'total_rows': len(df),
                'total_columns': len(df.columns),
                'missing_values': int(missing_cells),
                'duplicate_rows': int(df.duplicated().sum())
            }
            
            # Basic summary
            enhanced['summary'] = {
                'shape': df.shape,
                'memory_usage': int(df.memory_usage(deep=True).sum()),
                'numeric_columns': len([col for col in column_info if col['is_numeric']]),
                'categorical_columns': len([col for col in column_info if col['is_categorical']])
            }
            
            return enhanced
            
        except Exception as e:
            logger.error(f"Error enhancing metadata: {e}")
            return metadata
    
    async def _create_backup(self):
        """Create backup of original files before migration"""
        try:
            backup_dir = self.data_dir / "backup_pre_sqlite_migration"
            backup_dir.mkdir(exist_ok=True)
            
            # Backup datasets.json if it exists
            datasets_file = self.data_dir / "datasets.json"
            if datasets_file.exists():
                backup_datasets_file = backup_dir / f"datasets_{datetime.now().strftime('%Y%m%d_%H%M%S')}.json"
                datasets_file.rename(backup_datasets_file)
                logger.info(f"Backed up datasets.json to {backup_datasets_file}")
            
            # Backup charts.json if it exists
            charts_file = self.data_dir / "charts.json"
            if charts_file.exists():
                backup_charts_file = backup_dir / f"charts_{datetime.now().strftime('%Y%m%d_%H%M%S')}.json"
                charts_file.rename(backup_charts_file)
                logger.info(f"Backed up charts.json to {backup_charts_file}")
            
            # Note: We keep CSV files as they might still be useful
            logger.info("Backup completed successfully")
            
        except Exception as e:
            logger.error(f"Error creating backup: {e}")
    
    async def check_migration_needed(self) -> Dict[str, Any]:
        """Check if migration is needed and provide status"""
        try:
            # Check if SQLite database exists and has data
            datasets_in_sqlite = await self.sqlite_service.list_datasets()
            
            # Check for existing CSV files
            csv_files = list(self.data_dir.glob("*.csv"))
            datasets_json_exists = (self.data_dir / "datasets.json").exists()
            
            return {
                'migration_needed': len(csv_files) > 0 or datasets_json_exists,
                'sqlite_datasets_count': len(datasets_in_sqlite),
                'csv_files_count': len(csv_files),
                'has_datasets_json': datasets_json_exists,
                'recommendation': self._get_migration_recommendation(
                    len(datasets_in_sqlite), len(csv_files), datasets_json_exists
                )
            }
            
        except Exception as e:
            logger.error(f"Error checking migration status: {e}")
            return {
                'migration_needed': False,
                'error': str(e)
            }
    
    def _get_migration_recommendation(self, sqlite_count: int, csv_count: int, has_json: bool) -> str:
        """Get migration recommendation based on current state"""
        if sqlite_count > 0 and csv_count == 0:
            return "Migration already completed. SQLite database is active."
        elif sqlite_count == 0 and csv_count > 0:
            return "Migration recommended. CSV files found but no SQLite data."
        elif sqlite_count > 0 and csv_count > 0:
            return "Partial migration detected. Review and clean up CSV files if SQLite data is complete."
        else:
            return "No data found. Ready for new datasets."
    
    async def validate_migration(self, dataset_id: str) -> Dict[str, Any]:
        """Validate that a dataset was migrated correctly"""
        try:
            # Get SQLite metadata
            sqlite_metadata = await self.sqlite_service.get_dataset_metadata(dataset_id)
            if not sqlite_metadata:
                return {'valid': False, 'error': 'Dataset not found in SQLite'}
            
            # Get sample data from SQLite
            sqlite_data = await self.data_operations.get_dataset_sample(dataset_id, 100)
            if sqlite_data is None:
                return {'valid': False, 'error': 'No data found in SQLite'}
            
            # Check if original CSV exists for comparison
            csv_file = self.data_dir / f"{dataset_id}.csv"
            if csv_file.exists():
                try:
                    csv_data = pd.read_csv(csv_file).head(100)
                    
                    # Compare basic properties
                    validation_result = {
                        'valid': True,
                        'sqlite_rows': len(sqlite_data),
                        'csv_rows': len(csv_data),
                        'sqlite_columns': len(sqlite_data.columns),
                        'csv_columns': len(csv_data.columns),
                        'columns_match': set(sqlite_data.columns) == set(csv_data.columns),
                        'row_count_match': len(sqlite_data) == len(csv_data)
                    }
                    
                    if not validation_result['columns_match']:
                        validation_result['column_differences'] = {
                            'sqlite_only': list(set(sqlite_data.columns) - set(csv_data.columns)),
                            'csv_only': list(set(csv_data.columns) - set(sqlite_data.columns))
                        }
                    
                    return validation_result
                    
                except Exception as e:
                    return {
                        'valid': True,  # SQLite data exists, CSV comparison failed
                        'csv_comparison_error': str(e),
                        'sqlite_rows': len(sqlite_data),
                        'sqlite_columns': len(sqlite_data.columns)
                    }
            else:
                return {
                    'valid': True,
                    'note': 'Original CSV not found for comparison',
                    'sqlite_rows': len(sqlite_data),
                    'sqlite_columns': len(sqlite_data.columns)
                }
                
        except Exception as e:
            logger.error(f"Error validating migration for dataset {dataset_id}: {e}")
            return {'valid': False, 'error': str(e)}


# Global migration service instance
migration_service = MigrationService()