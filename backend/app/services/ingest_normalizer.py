"""
Enhanced Ingest & Normalizer Module
Supports CSV, XLSX, Google Sheets, JSON, DB connectors, APIs with encoding detection and schema inference
"""

import asyncio
import io
import json
import logging
import mimetypes
import re
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple, Union
from urllib.parse import urlparse
import uuid

import aiofiles
import chardet
import pandas as pd
import pyarrow as pa
import pyarrow.parquet as pq
import requests
from fastapi import HTTPException, UploadFile
from google.auth.transport.requests import Request
from google.oauth2.credentials import Credentials
from googleapiclient.discovery import build
from pydantic import BaseModel, Field
import sqlalchemy as sa
from sqlalchemy import create_engine, text
import pymongo
from pymongo import MongoClient
import boto3
from azure.storage.blob import BlobServiceClient

logger = logging.getLogger(__name__)

class DataSource(BaseModel):
    """Data source configuration"""
    source_type: str = Field(..., description="Type of data source")
    connection_string: Optional[str] = None
    file_path: Optional[str] = None
    url: Optional[str] = None
    credentials: Optional[Dict[str, Any]] = None
    parameters: Optional[Dict[str, Any]] = {}

class IngestionResult(BaseModel):
    """Result of data ingestion"""
    job_id: str
    source_info: Dict[str, Any]
    schema_info: Dict[str, Any]
    sample_data: List[Dict[str, Any]]
    data_quality_summary: Dict[str, Any]
    encoding: Optional[str] = None
    row_count: int
    column_count: int
    file_size_bytes: Optional[int] = None
    processing_time_seconds: float

class SchemaInfo(BaseModel):
    """Schema information detected from data"""
    columns: List[Dict[str, Any]]
    primary_key_candidates: List[str]
    foreign_key_candidates: List[Dict[str, Any]]
    data_types: Dict[str, str]
    semantic_types: Dict[str, str]
    nullable_columns: List[str]
    unique_columns: List[str]

class EnhancedIngestNormalizer:
    """Enhanced data ingestion and normalization service"""
    
    def __init__(self):
        self.supported_formats = {
            'csv', 'tsv', 'xlsx', 'xls', 'json', 'jsonl', 'parquet', 
            'xml', 'html', 'sql', 'db', 'sheets', 'api'
        }
        self.encoding_detectors = ['utf-8', 'latin1', 'cp1252', 'iso-8859-1']
        
    async def ingest_data(self, source: DataSource) -> IngestionResult:
        """Main ingestion entry point"""
        start_time = asyncio.get_event_loop().time()
        job_id = str(uuid.uuid4())
        
        try:
            # Route to appropriate ingestion method
            if source.source_type == 'upload':
                df, source_info = await self._ingest_uploaded_file(source)
            elif source.source_type == 'url':
                df, source_info = await self._ingest_from_url(source)
            elif source.source_type == 'database':
                df, source_info = await self._ingest_from_database(source)
            elif source.source_type == 'api':
                df, source_info = await self._ingest_from_api(source)
            elif source.source_type == 'cloud_storage':
                df, source_info = await self._ingest_from_cloud_storage(source)
            elif source.source_type == 'google_sheets':
                df, source_info = await self._ingest_from_google_sheets(source)
            else:
                raise HTTPException(status_code=400, f"Unsupported source type: {source.source_type}")
            
            # Detect schema and perform analysis
            schema_info = await self._detect_schema(df)
            sample_data = self._get_sample_data(df, max_rows=100)
            data_quality_summary = await self._analyze_data_quality(df)
            
            processing_time = asyncio.get_event_loop().time() - start_time
            
            return IngestionResult(
                job_id=job_id,
                source_info=source_info,
                schema_info=schema_info,
                sample_data=sample_data,
                data_quality_summary=data_quality_summary,
                encoding=source_info.get('encoding'),
                row_count=len(df),
                column_count=len(df.columns),
                file_size_bytes=source_info.get('file_size'),
                processing_time_seconds=processing_time
            )
            
        except Exception as e:
            logger.error(f"Ingestion failed for job {job_id}: {str(e)}")
            raise HTTPException(status_code=500, f"Ingestion failed: {str(e)}")
    
    async def _ingest_uploaded_file(self, source: DataSource) -> Tuple[pd.DataFrame, Dict[str, Any]]:
        """Ingest from uploaded file"""
        file_path = source.file_path
        if not file_path or not Path(file_path).exists():
            raise HTTPException(status_code=400, "File not found")
        
        # Detect file format
        file_format = self._detect_file_format(file_path)
        
        # Detect encoding for text files
        encoding = None
        if file_format in ['csv', 'tsv', 'json', 'jsonl']:
            encoding = await self._detect_encoding(file_path)
        
        # Read data based on format
        if file_format == 'csv':
            df = await self._read_csv(file_path, encoding)
        elif file_format == 'tsv':
            df = await self._read_csv(file_path, encoding, delimiter='\t')
        elif file_format in ['xlsx', 'xls']:
            df = await self._read_excel(file_path)
        elif file_format == 'json':
            df = await self._read_json(file_path, encoding)
        elif file_format == 'jsonl':
            df = await self._read_jsonl(file_path, encoding)
        elif file_format == 'parquet':
            df = await self._read_parquet(file_path)
        else:
            raise HTTPException(status_code=400, f"Unsupported file format: {file_format}")
        
        source_info = {
            'source_type': 'file',
            'file_path': file_path,
            'file_format': file_format,
            'encoding': encoding,
            'file_size': Path(file_path).stat().st_size
        }
        
        return df, source_info
    
    async def _ingest_from_url(self, source: DataSource) -> Tuple[pd.DataFrame, Dict[str, Any]]:
        """Ingest from URL"""
        url = source.url
        if not url:
            raise HTTPException(status_code=400, "URL is required")
        
        try:
            response = requests.get(url, timeout=30)
            response.raise_for_status()
            
            # Detect content type
            content_type = response.headers.get('content-type', '').lower()
            
            # Create temporary file-like object
            content = io.BytesIO(response.content)
            
            if 'csv' in content_type or url.endswith('.csv'):
                df = pd.read_csv(content)
            elif 'json' in content_type or url.endswith('.json'):
                df = pd.read_json(content)
            elif 'excel' in content_type or url.endswith(('.xlsx', '.xls')):
                df = pd.read_excel(content)
            else:
                # Try to detect format from content
                encoding = chardet.detect(response.content)['encoding']
                content_str = response.content.decode(encoding)
                
                # Try CSV first
                try:
                    df = pd.read_csv(io.StringIO(content_str))
                except:
                    # Try JSON
                    try:
                        df = pd.read_json(io.StringIO(content_str))
                    except:
                        raise HTTPException(status_code=400, "Cannot determine file format from URL")
            
            source_info = {
                'source_type': 'url',
                'url': url,
                'content_type': content_type,
                'file_size': len(response.content)
            }
            
            return df, source_info
            
        except requests.RequestException as e:
            raise HTTPException(status_code=400, f"Failed to fetch data from URL: {str(e)}")
    
    async def _ingest_from_database(self, source: DataSource) -> Tuple[pd.DataFrame, Dict[str, Any]]:
        """Ingest from database"""
        connection_string = source.connection_string
        query = source.parameters.get('query')
        table_name = source.parameters.get('table_name')
        
        if not connection_string:
            raise HTTPException(status_code=400, "Database connection string is required")
        
        if not query and not table_name:
            raise HTTPException(status_code=400, "Either query or table_name is required")
        
        try:
            engine = create_engine(connection_string)
            
            if query:
                df = pd.read_sql(query, engine)
            else:
                df = pd.read_sql_table(table_name, engine)
            
            source_info = {
                'source_type': 'database',
                'connection_string': connection_string,
                'query': query,
                'table_name': table_name
            }
            
            return df, source_info
            
        except Exception as e:
            raise HTTPException(status_code=400, f"Database connection failed: {str(e)}")
    
    async def _ingest_from_api(self, source: DataSource) -> Tuple[pd.DataFrame, Dict[str, Any]]:
        """Ingest from REST API"""
        url = source.url
        headers = source.parameters.get('headers', {})
        params = source.parameters.get('params', {})
        auth = source.credentials
        
        if not url:
            raise HTTPException(status_code=400, "API URL is required")
        
        try:
            if auth:
                if auth.get('type') == 'bearer':
                    headers['Authorization'] = f"Bearer {auth['token']}"
                elif auth.get('type') == 'basic':
                    import base64
                    credentials = base64.b64encode(f"{auth['username']}:{auth['password']}".encode()).decode()
                    headers['Authorization'] = f"Basic {credentials}"
            
            response = requests.get(url, headers=headers, params=params, timeout=30)
            response.raise_for_status()
            
            data = response.json()
            
            # Handle different JSON structures
            if isinstance(data, list):
                df = pd.DataFrame(data)
            elif isinstance(data, dict):
                if 'data' in data:
                    df = pd.DataFrame(data['data'])
                elif 'results' in data:
                    df = pd.DataFrame(data['results'])
                else:
                    df = pd.DataFrame([data])
            else:
                raise HTTPException(status_code=400, "Unsupported API response format")
            
            source_info = {
                'source_type': 'api',
                'url': url,
                'response_size': len(response.content)
            }
            
            return df, source_info
            
        except requests.RequestException as e:
            raise HTTPException(status_code=400, f"API request failed: {str(e)}")
    
    async def _ingest_from_cloud_storage(self, source: DataSource) -> Tuple[pd.DataFrame, Dict[str, Any]]:
        """Ingest from cloud storage (S3, Azure Blob, GCS)"""
        cloud_type = source.parameters.get('cloud_type')
        bucket_name = source.parameters.get('bucket_name')
        object_key = source.parameters.get('object_key')
        credentials = source.credentials
        
        if cloud_type == 's3':
            return await self._ingest_from_s3(bucket_name, object_key, credentials)
        elif cloud_type == 'azure':
            return await self._ingest_from_azure_blob(bucket_name, object_key, credentials)
        elif cloud_type == 'gcs':
            return await self._ingest_from_gcs(bucket_name, object_key, credentials)
        else:
            raise HTTPException(status_code=400, f"Unsupported cloud storage type: {cloud_type}")
    
    async def _ingest_from_google_sheets(self, source: DataSource) -> Tuple[pd.DataFrame, Dict[str, Any]]:
        """Ingest from Google Sheets"""
        sheet_id = source.parameters.get('sheet_id')
        sheet_name = source.parameters.get('sheet_name', 'Sheet1')
        credentials = source.credentials
        
        if not sheet_id:
            raise HTTPException(status_code=400, "Google Sheets ID is required")
        
        try:
            # Build Google Sheets API service
            service = build('sheets', 'v4', credentials=credentials)
            
            # Get sheet data
            range_name = f"{sheet_name}!A:Z"  # Adjust range as needed
            result = service.spreadsheets().values().get(
                spreadsheetId=sheet_id, 
                range=range_name
            ).execute()
            
            values = result.get('values', [])
            if not values:
                raise HTTPException(status_code=400, "No data found in Google Sheets")
            
            # Convert to DataFrame
            df = pd.DataFrame(values[1:], columns=values[0])
            
            source_info = {
                'source_type': 'google_sheets',
                'sheet_id': sheet_id,
                'sheet_name': sheet_name,
                'row_count': len(values)
            }
            
            return df, source_info
            
        except Exception as e:
            raise HTTPException(status_code=400, f"Google Sheets access failed: {str(e)}")
    
    def _detect_file_format(self, file_path: str) -> str:
        """Detect file format from extension and content"""
        path = Path(file_path)
        extension = path.suffix.lower()
        
        format_map = {
            '.csv': 'csv',
            '.tsv': 'tsv',
            '.xlsx': 'xlsx',
            '.xls': 'xls',
            '.json': 'json',
            '.jsonl': 'jsonl',
            '.parquet': 'parquet',
            '.xml': 'xml',
            '.html': 'html'
        }
        
        if extension in format_map:
            return format_map[extension]
        
        # Try to detect from content
        mime_type, _ = mimetypes.guess_type(file_path)
        if mime_type:
            if 'csv' in mime_type:
                return 'csv'
            elif 'json' in mime_type:
                return 'json'
            elif 'excel' in mime_type:
                return 'xlsx'
        
        return 'csv'  # Default fallback
    
    async def _detect_encoding(self, file_path: str) -> str:
        """Detect file encoding"""
        try:
            async with aiofiles.open(file_path, 'rb') as f:
                raw_data = await f.read(10000)  # Read first 10KB
                detection = chardet.detect(raw_data)
                return detection['encoding'] or 'utf-8'
        except:
            return 'utf-8'
    
    async def _read_csv(self, file_path: str, encoding: str, delimiter: str = ',') -> pd.DataFrame:
        """Read CSV file with intelligent parameter detection"""
        try:
            # Try reading with detected encoding
            df = pd.read_csv(file_path, encoding=encoding, delimiter=delimiter)
            return df
        except UnicodeDecodeError:
            # Fallback to different encodings
            for enc in self.encoding_detectors:
                try:
                    df = pd.read_csv(file_path, encoding=enc, delimiter=delimiter)
                    return df
                except UnicodeDecodeError:
                    continue
            raise HTTPException(status_code=400, "Could not determine file encoding")
        except pd.errors.EmptyDataError:
            raise HTTPException(status_code=400, "CSV file is empty")
        except pd.errors.ParserError as e:
            raise HTTPException(status_code=400, f"CSV parsing error: {str(e)}")
    
    async def _read_excel(self, file_path: str) -> pd.DataFrame:
        """Read Excel file"""
        try:
            # Try reading all sheets and use the first non-empty one
            excel_file = pd.ExcelFile(file_path)
            for sheet_name in excel_file.sheet_names:
                df = pd.read_excel(file_path, sheet_name=sheet_name)
                if not df.empty:
                    return df
            raise HTTPException(status_code=400, "No data found in Excel file")
        except Exception as e:
            raise HTTPException(status_code=400, f"Excel reading error: {str(e)}")
    
    async def _read_json(self, file_path: str, encoding: str) -> pd.DataFrame:
        """Read JSON file"""
        try:
            with open(file_path, 'r', encoding=encoding) as f:
                data = json.load(f)
            
            if isinstance(data, list):
                df = pd.DataFrame(data)
            elif isinstance(data, dict):
                # Try to find array data in nested structure
                for key, value in data.items():
                    if isinstance(value, list) and len(value) > 0:
                        df = pd.DataFrame(value)
                        break
                else:
                    df = pd.DataFrame([data])
            else:
                raise HTTPException(status_code=400, "Unsupported JSON structure")
                
            return df
        except Exception as e:
            raise HTTPException(status_code=400, f"JSON reading error: {str(e)}")
    
    async def _read_jsonl(self, file_path: str, encoding: str) -> pd.DataFrame:
        """Read JSONL (JSON Lines) file"""
        try:
            data = []
            with open(file_path, 'r', encoding=encoding) as f:
                for line in f:
                    if line.strip():
                        data.append(json.loads(line))
            
            return pd.DataFrame(data)
        except Exception as e:
            raise HTTPException(status_code=400, f"JSONL reading error: {str(e)}")
    
    async def _read_parquet(self, file_path: str) -> pd.DataFrame:
        """Read Parquet file"""
        try:
            return pd.read_parquet(file_path)
        except Exception as e:
            raise HTTPException(status_code=400, f"Parquet reading error: {str(e)}")
    
    async def _detect_schema(self, df: pd.DataFrame) -> Dict[str, Any]:
        """Detect and analyze schema information"""
        columns_info = []
        semantic_types = {}
        
        for col in df.columns:
            col_info = {
                'name': col,
                'dtype': str(df[col].dtype),
                'null_count': int(df[col].isnull().sum()),
                'null_percentage': float(df[col].isnull().sum() / len(df) * 100),
                'unique_count': int(df[col].nunique()),
                'unique_percentage': float(df[col].nunique() / len(df) * 100)
            }
            
            # Detect semantic type
            semantic_type = self._detect_semantic_type(df[col])
            col_info['semantic_type'] = semantic_type
            semantic_types[col] = semantic_type
            
            # Add sample values
            col_info['sample_values'] = df[col].dropna().head(5).tolist()
            
            columns_info.append(col_info)
        
        # Detect potential primary keys
        primary_key_candidates = [
            col for col in df.columns 
            if df[col].nunique() == len(df) and df[col].isnull().sum() == 0
        ]
        
        return {
            'columns': columns_info,
            'primary_key_candidates': primary_key_candidates,
            'semantic_types': semantic_types,
            'data_types': {col: str(df[col].dtype) for col in df.columns},
            'nullable_columns': [col for col in df.columns if df[col].isnull().any()],
            'unique_columns': [col for col in df.columns if df[col].nunique() == len(df)]
        }
    
    def _detect_semantic_type(self, series: pd.Series) -> str:
        """Detect semantic type of a column"""
        # Remove null values for analysis
        clean_series = series.dropna().astype(str)
        
        if len(clean_series) == 0:
            return 'unknown'
        
        # Email detection
        email_pattern = r'^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$'
        if clean_series.str.match(email_pattern).sum() / len(clean_series) > 0.8:
            return 'email'
        
        # Phone number detection
        phone_pattern = r'^[\+]?[1-9][\d]{0,15}$'
        clean_phones = clean_series.str.replace(r'[^\d+]', '', regex=True)
        if clean_phones.str.match(phone_pattern).sum() / len(clean_series) > 0.8:
            return 'phone'
        
        # URL detection
        url_pattern = r'^https?://[^\s/$.?#].[^\s]*$'
        if clean_series.str.match(url_pattern).sum() / len(clean_series) > 0.8:
            return 'url'
        
        # Date detection
        try:
            pd.to_datetime(clean_series, errors='coerce')
            if pd.to_datetime(clean_series, errors='coerce').notna().sum() / len(clean_series) > 0.8:
                return 'date'
        except:
            pass
        
        # Numeric detection with semantic meaning
        if series.dtype in ['int64', 'float64']:
            if 'id' in series.name.lower():
                return 'identifier'
            elif 'price' in series.name.lower() or 'cost' in series.name.lower():
                return 'currency'
            elif 'age' in series.name.lower():
                return 'age'
            else:
                return 'numeric'
        
        # Text analysis
        if series.dtype == 'object':
            avg_length = clean_series.str.len().mean()
            if avg_length < 10:
                return 'category'
            elif avg_length < 50:
                return 'short_text'
            else:
                return 'long_text'
        
        return 'unknown'
    
    def _get_sample_data(self, df: pd.DataFrame, max_rows: int = 100) -> List[Dict[str, Any]]:
        """Get sample data for preview"""
        sample_df = df.head(max_rows)
        sample_df = sample_df.where(pd.notnull(sample_df), None)
        return {
            'columns': list(sample_df.columns),
            'rows': sample_df.to_numpy().tolist(),
        }
    
    async def _analyze_data_quality(self, df: pd.DataFrame) -> Dict[str, Any]:
        """Analyze data quality metrics"""
        total_cells = len(df) * len(df.columns)
        null_cells = df.isnull().sum().sum()
        
        return {
            'total_rows': len(df),
            'total_columns': len(df.columns),
            'total_cells': total_cells,
            'null_cells': int(null_cells),
            'null_percentage': float(null_cells / total_cells * 100),
            'duplicate_rows': int(df.duplicated().sum()),
            'duplicate_percentage': float(df.duplicated().sum() / len(df) * 100),
            'memory_usage_mb': float(df.memory_usage(deep=True).sum() / 1024 / 1024),
            'column_types': df.dtypes.value_counts().to_dict()
        }

# Global instance
ingest_normalizer = EnhancedIngestNormalizer()