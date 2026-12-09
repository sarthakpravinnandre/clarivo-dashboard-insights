"""
Dataset Discovery Service - scans system folders for existing datasets
"""

from pathlib import Path
import os
import logging
from typing import List, Dict, Any, Optional
import uuid
from datetime import datetime
import pandas as pd

logger = logging.getLogger(__name__)


class DatasetDiscoveryService:
    """Service to discover existing dataset files on the system"""
    
    # Common dataset file extensions
    DATASET_EXTENSIONS = {'.csv', '.xlsx', '.xls', '.json'}
    
    # Folders to scan (platform-specific)
    COMMON_FOLDERS = [
        'Downloads',
        'Documents',
        'Desktop',
        'Data',
        'Datasets',
        'datasets',
        'data',
        'downloads',
        'documents',
        'desktop',
    ]
    
    # Max file size to consider (500MB)
    MAX_FILE_SIZE = 500 * 1024 * 1024
    
    # System folders to skip
    SKIP_FOLDERS = {
        '__pycache__',
        '.git',
        'node_modules',
        'venv',
        '.venv',
        'env',
        '.env',
        'AppData',
        'ProgramFiles',
        'ProgramFiles(x86)',
        'Program Files',
        'Program Files (x86)',
        'Windows',
        'System32',
        'SystemRoot',
        '.cache',
        '.config',
        'Library',
        'Applications',
    }
    
    def __init__(self):
        self.discovered_datasets = {}
    
    def discover_datasets(self, scan_depth: int = 5) -> List[Dict[str, Any]]:
        """
        Scan device for dataset files, including multiple drives and common locations
        
        Args:
            scan_depth: How many levels deep to scan folders (default: 5 for thorough scan)
        
        Returns:
            List of discovered dataset metadata
        """
        discovered = []
        scanned_paths = set()
        
        # Get user's home directory
        home = Path.home()
        logger.info(f"Starting dataset discovery from home: {home}")
        
        # Build list of folders to scan
        folders_to_scan = []
        
        # Add common subfolders in home directory
        for folder_name in self.COMMON_FOLDERS:
            folder_path = home / folder_name
            if folder_path.exists() and folder_path.is_dir():
                folders_to_scan.append(folder_path)
        
        # Add Desktop if it's not already there
        desktop = home / 'Desktop'
        if desktop.exists() and desktop not in folders_to_scan:
            folders_to_scan.append(desktop)
        
        # Also scan direct home directory (limited depth)
        folders_to_scan.insert(0, home)
        
        # On Windows, scan additional drives
        import sys
        if sys.platform == 'win32':
            import string
            for drive_letter in string.ascii_uppercase:
                drive = Path(f"{drive_letter}:")
                if drive.exists():
                    # Add root of each drive
                    folders_to_scan.append(drive)
                    # Add specific data folders on each drive
                    for subfolder in ['Data', 'Datasets', 'Downloads', 'data', 'datasets']:
                        data_path = drive / subfolder
                        if data_path.exists() and data_path.is_dir():
                            folders_to_scan.append(data_path)
        
        logger.info(f"Will scan {len(folders_to_scan)} folders for datasets")
        
        # Scan each folder
        for folder_path in folders_to_scan:
            try:
                datasets = self._scan_folder(folder_path, scan_depth, scanned_paths)
                discovered.extend(datasets)
            except Exception as e:
                logger.warning(f"Error scanning folder {folder_path}: {e}")
        
        # Deduplicate by file path
        unique_datasets = {}
        for ds in discovered:
            file_path = ds['file_path']
            if file_path not in unique_datasets:
                unique_datasets[file_path] = ds
        
        logger.info(f"Discovered {len(unique_datasets)} unique dataset files")
        return list(unique_datasets.values())
    
    def _scan_folder(
        self, 
        folder_path: Path, 
        max_depth: int, 
        scanned_paths: set,
        current_depth: int = 0
    ) -> List[Dict[str, Any]]:
        """
        Recursively scan a folder for dataset files
        
        Args:
            folder_path: Path to scan
            max_depth: Maximum recursion depth
            scanned_paths: Set of already scanned paths (to avoid duplicates)
            current_depth: Current recursion depth
        
        Returns:
            List of discovered dataset metadata
        """
        datasets = []
        
        # Avoid scanning same path twice
        try:
            folder_path = folder_path.resolve()
            if str(folder_path) in scanned_paths:
                return datasets
            scanned_paths.add(str(folder_path))
        except Exception:
            return datasets
        
        # Stop if we've gone too deep
        if current_depth >= max_depth:
            return datasets
        
        # Check if folder exists and is readable
        if not folder_path.exists() or not folder_path.is_dir():
            return datasets
        
        try:
            # List contents
            for item in folder_path.iterdir():
                try:
                    # Skip system folders
                    if item.is_dir():
                        if item.name in self.SKIP_FOLDERS:
                            continue
                        
                        # Recursively scan subdirectories
                        sub_datasets = self._scan_folder(
                            item, 
                            max_depth, 
                            scanned_paths,
                            current_depth + 1
                        )
                        datasets.extend(sub_datasets)
                    
                    # Check if it's a dataset file
                    elif item.is_file():
                        if item.suffix.lower() in self.DATASET_EXTENSIONS:
                            # Check file size
                            try:
                                file_size = item.stat().st_size
                                if file_size > self.MAX_FILE_SIZE:
                                    logger.info(f"Skipping {item}: file too large ({file_size} bytes)")
                                    continue
                                
                                # Try to read file metadata
                                dataset_info = self._get_dataset_info(item)
                                if dataset_info:
                                    datasets.append(dataset_info)
                            except Exception as e:
                                logger.debug(f"Error checking file {item}: {e}")
                
                except Exception as e:
                    logger.debug(f"Error processing item {item}: {e}")
        
        except PermissionError:
            logger.debug(f"Permission denied accessing {folder_path}")
        except Exception as e:
            logger.debug(f"Error scanning {folder_path}: {e}")
        
        return datasets
    
    def _get_dataset_info(self, file_path: Path):
        """
        Extract metadata from a dataset file
        
        Args:
            file_path: Path to the dataset file
        
        Returns:
            Dataset metadata dict or None if file cannot be read
        """
        try:
            # Generate a unique ID for this dataset
            dataset_id = f"discovered_{uuid.uuid4().hex[:12]}"
            
            # Get file stats
            stat = file_path.stat()
            created_at = datetime.fromtimestamp(stat.st_ctime).isoformat()
            modified_at = datetime.fromtimestamp(stat.st_mtime).isoformat()
            file_size = stat.st_size
            
            # Try to read basic info from the file
            rows = 0
            columns = 0
            column_names = []
            is_readable = True
            error_message = None
            
            try:
                if file_path.suffix.lower() == '.csv':
                    try:
                        df = pd.read_csv(file_path, nrows=100)
                        columns = len(df.columns)
                        column_names = list(df.columns)
                    except:
                        df = None
                elif file_path.suffix.lower() in ['.xlsx', '.xls']:
                    try:
                        df = pd.read_excel(file_path, nrows=100)
                        columns = len(df.columns)
                        column_names = list(df.columns)
                    except:
                        df = None
                elif file_path.suffix.lower() == '.json':
                    try:
                        # For JSON, read without nrows parameter (it doesn't support it)
                        df = pd.read_json(file_path, lines=False)
                        if df is None or df.empty:
                            df = pd.read_json(file_path, lines=True)
                        columns = len(df.columns) if df is not None else 0
                        column_names = list(df.columns) if df is not None else []
                    except:
                        df = None
                        columns = 0
                        column_names = []
                
                # Get total row count
                if file_path.suffix.lower() == '.csv':
                    try:
                        df_full = pd.read_csv(file_path)
                        rows = len(df_full)
                        columns = len(df_full.columns)
                        column_names = list(df_full.columns)
                    except:
                        # Estimate rows if full read fails (rough estimate: ~100 bytes per row)
                        rows = max(1, int(file_size / 100))
                elif file_path.suffix.lower() in ['.xlsx', '.xls']:
                    try:
                        df_full = pd.read_excel(file_path)
                        rows = len(df_full)
                        columns = len(df_full.columns)
                        column_names = list(df_full.columns)
                    except:
                        rows = 0
                elif file_path.suffix.lower() == '.json':
                    try:
                        df_full = pd.read_json(file_path, lines=False)
                        if df_full is None or df_full.empty:
                            df_full = pd.read_json(file_path, lines=True)
                        rows = len(df_full) if df_full is not None else 0
                        columns = len(df_full.columns) if df_full is not None else 0
                        column_names = list(df_full.columns) if df_full is not None else []
                    except:
                        rows = 0
                else:
                    rows = 0
                
            except Exception as e:
                is_readable = False
                error_message = f"Could not read file: {str(e)[:100]}"
                logger.debug(f"Error reading {file_path}: {e}")
            
            return {
                'id': dataset_id,
                'name': file_path.stem,  # Filename without extension
                'file_path': str(file_path),
                'file_name': file_path.name,
                'extension': file_path.suffix.lower(),
                'size': file_size,
                'rows': rows,
                'columns': columns,
                'column_info': [{'name': col, 'type': 'unknown'} for col in column_names],
                'created_at': created_at,
                'modified_at': modified_at,
                'uploaded_at': modified_at,  # Use modified time as "uploaded" time
                'status': 'ready' if is_readable else 'error',
                'error_message': error_message,
                'discovered': True,  # Mark as discovered (not manually uploaded)
                'source_path': str(file_path.parent),
            }
        
        except Exception as e:
            logger.warning(f"Error getting info for {file_path}: {e}")
            return None
    
    async def import_discovered_dataset(
        self,
        file_path: str,
        dataset_service
    ) -> Dict[str, Any]:
        """
        Import a discovered dataset file into the system
        
        Args:
            file_path: Path to the discovered dataset file
            dataset_service: DatasetService instance to use for importing
        
        Returns:
            Imported dataset info
        """
        path = Path(file_path)
        
        if not path.exists():
            raise FileNotFoundError(f"Dataset file not found: {file_path}")
        
        # Process the file using the standard upload process
        original_name = path.stem
        result = await dataset_service.process_uploaded_file(str(path), original_name)
        
        logger.info(f"Successfully imported discovered dataset: {original_name}")
        return result


# Create singleton instance
dataset_discovery_service = DatasetDiscoveryService()
