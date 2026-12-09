"""
Real-time data source manager service
"""
import asyncio
import aiohttp
import json
import logging
from typing import Dict, Any, Optional, List
from datetime import datetime, timedelta
import os
import sqlite3
import pandas as pd
import time
from pathlib import Path

logger = logging.getLogger(__name__)

class RealTimeDataSource:
    """Represents a real-time data source"""
    
    def __init__(self, name: str, url: str, poll_interval: int = 30, headers: Dict[str, str] = None):
        self.name = name
        self.url = url
        self.poll_interval = poll_interval
        self.headers = headers or {}
        self.last_data = None
        self.last_update = None
        self.active = False
    
    async def fetch_data(self) -> Optional[Dict[str, Any]]:
        """Fetch data from this source"""
        try:
            async with aiohttp.ClientSession() as session:
                async with session.get(
                    self.url, 
                    headers=self.headers,
                    timeout=aiohttp.ClientTimeout(total=10)
                ) as resp:
                    if resp.status == 200:
                        data = await resp.json()
                        self.last_data = data
                        self.last_update = datetime.now()
                        return data
                    else:
                        logger.warning(f"Failed to fetch from {self.name}: {resp.status}")
                        return None
        except Exception as e:
            logger.error(f"Error fetching from {self.name}: {e}")
            return None


class ExcelDataSource:
    """Represents an Excel file data source"""
    
    def __init__(self, name: str, file_path: str, sheet_name: str = None, poll_interval: int = 30):
        self.name = name
        self.file_path = file_path
        self.sheet_name = sheet_name
        self.poll_interval = poll_interval
        self.last_data = None
        self.last_update = None
        self.last_modified = None
        self.active = False
    
    async def fetch_data(self) -> Optional[Dict[str, Any]]:
        """Fetch data from Excel file"""
        try:
            # Check if file exists
            if not os.path.exists(self.file_path):
                logger.error(f"Excel file not found: {self.file_path}")
                return None
            
            # Check if file has been modified since last read
            current_modified = os.path.getmtime(self.file_path)
            if self.last_modified is not None and current_modified <= self.last_modified:
                # File hasn't changed, return cached data if available
                if self.last_data is not None:
                    logger.debug(f"Excel file {self.file_path} not modified, returning cached data")
                    return self.last_data
                else:
                    logger.debug(f"Excel file {self.file_path} not modified but no cached data, reading anyway")
            
            # File has changed or no cached data, read it
            start_time = time.time()
            logger.info(f"Reading Excel file {self.file_path} (modified: {current_modified})")
            
            # Add timeout to Excel reading
            import concurrent.futures
            import functools
            
            def read_excel_sync():
                return pd.read_excel(self.file_path, sheet_name=self.sheet_name)
            
            try:
                loop = asyncio.get_event_loop()
                with concurrent.futures.ThreadPoolExecutor() as executor:
                    df = await asyncio.wait_for(
                        loop.run_in_executor(executor, read_excel_sync), 
                        timeout=30.0  # 30 second timeout
                    )
            except asyncio.TimeoutError:
                logger.error(f"Timeout reading Excel file {self.file_path}")
                return None
            
            read_time = time.time() - start_time
            logger.info(f"Excel file read completed in {read_time:.2f} seconds")
            
            # Handle case where pd.read_excel returns a dict (multiple sheets)
            if isinstance(df, dict):
                # If sheet_name was specified but still got dict, something is wrong
                if self.sheet_name is not None:
                    logger.error(f"Unexpected dict returned for specific sheet {self.sheet_name}")
                    return None
                
                # Get the first sheet
                sheet_names = list(df.keys())
                if not sheet_names:
                    logger.warning(f"No sheets found in Excel file: {self.file_path}")
                    return None
                
                actual_sheet_name = sheet_names[0]
                df = df[actual_sheet_name]
                logger.info(f"Using first sheet '{actual_sheet_name}' from Excel file")
            else:
                actual_sheet_name = self.sheet_name or "Sheet1"
            
            # Convert to dictionary format (optimize for performance)
            # Handle NaN values by replacing them with None for JSON compatibility
            df_clean = df.fillna(None)
            records = df_clean.to_dict('records')
            data = {
                "sheet_name": actual_sheet_name,
                "columns": df.columns.tolist(),
                "rows": df_clean.values.tolist(),
                "row_count": len(df),
                "column_count": len(df.columns),
                "data": records
            }
            
            # Update cache
            self.last_data = data
            self.last_update = datetime.now()
            self.last_modified = current_modified
            
            logger.info(f"Successfully read Excel file {self.file_path}, {len(df)} rows, {len(df.columns)} columns")
            return data
            
        except Exception as e:
            logger.error(f"Error reading Excel file {self.name}: {e}")
            return None


class ExcelOnlineDataSource:
    """Represents an Excel Online (OneDrive/SharePoint) data source"""
    
    def __init__(self, name: str, file_url: str, access_token: str, sheet_name: str = None, poll_interval: int = 30):
        self.name = name
        self.file_url = file_url
        self.access_token = access_token
        self.sheet_name = sheet_name
        self.poll_interval = poll_interval
        self.last_data = None
        self.last_update = None
        self.active = False
    
    async def fetch_data(self) -> Optional[Dict[str, Any]]:
        """Fetch data from Excel Online"""
        try:
            headers = {
                "Authorization": f"Bearer {self.access_token}",
                "Content-Type": "application/json"
            }
            
            # Excel Online API endpoint for getting worksheet data
            api_url = f"{self.file_url}/workbook/worksheets/{self.sheet_name or 'Sheet1'}/usedRange"
            
            async with aiohttp.ClientSession() as session:
                async with session.get(api_url, headers=headers) as resp:
                    if resp.status == 200:
                        excel_data = await resp.json()
                        
                        # Parse Excel Online response
                        values = excel_data.get("values", [])
                        if not values:
                            return None
                        
                        # First row is headers
                        headers_row = values[0] if values else []
                        data_rows = values[1:] if len(values) > 1 else []
                        
                        data = {
                            "sheet_name": self.sheet_name or "Sheet1",
                            "columns": headers_row,
                            "rows": data_rows,
                            "row_count": len(data_rows),
                            "column_count": len(headers_row),
                            "data": [
                                {headers_row[i]: row[i] for i in range(min(len(headers_row), len(row)))}
                                for row in data_rows
                            ]
                        }
                        
                        self.last_data = data
                        self.last_update = datetime.now()
                        return data
                    else:
                        logger.warning(f"Failed to fetch Excel Online data: {resp.status}")
                        return None
                        
        except Exception as e:
            logger.error(f"Error fetching Excel Online data {self.name}: {e}")
            return None


class RealTimeDataManager:
    """Manages real-time data sources and subscriptions"""
    
    def __init__(self):
        self.sources: Dict[str, Any] = {}  # Can be RealTimeDataSource, ExcelDataSource, or ExcelOnlineDataSource
        self.subscriptions: Dict[str, List] = {}  # source_name -> list of websocket connections
        self.cache_db = os.path.join(os.path.dirname(__file__), "..", "data", "realtime_cache.db")
        self._ensure_cache_db()
    
    def _ensure_cache_db(self):
        """Ensure cache database exists"""
        os.makedirs(os.path.dirname(self.cache_db), exist_ok=True)
        conn = sqlite3.connect(self.cache_db)
        conn.execute("""
            CREATE TABLE IF NOT EXISTS cache (
                key TEXT PRIMARY KEY,
                data TEXT,
                timestamp REAL,
                source_url TEXT,
                source_type TEXT
            )
        """)
        conn.close()
    
    def add_api_source(self, name: str, url: str, poll_interval: int = 30, headers: Dict[str, str] = None):
        """Add a REST API real-time data source"""
        self.sources[name] = RealTimeDataSource(name, url, poll_interval, headers)
        logger.info(f"Added API real-time data source: {name}")
    
    def add_excel_source(self, name: str, file_path: str, sheet_name: str = None, poll_interval: int = 30):
        """Add an Excel file data source"""
        self.sources[name] = ExcelDataSource(name, file_path, sheet_name, poll_interval)
        logger.info(f"Added Excel data source: {name}")
    
    def add_excel_online_source(self, name: str, file_url: str, access_token: str, sheet_name: str = None, poll_interval: int = 30):
        """Add an Excel Online data source"""
        self.sources[name] = ExcelOnlineDataSource(name, file_url, access_token, sheet_name, poll_interval)
        logger.info(f"Added Excel Online data source: {name}")
    
    def remove_source(self, name: str):
        """Remove a data source"""
        if name in self.sources:
            del self.sources[name]
            logger.info(f"Removed data source: {name}")
    
    async def start_source(self, name: str):
        """Start polling a data source"""
        if name not in self.sources:
            logger.error(f"Source {name} not found")
            return
        
        source = self.sources[name]
        if source.active:
            return
        
        source.active = True
        logger.info(f"Starting data source: {name}")
        
        while source.active:
            logger.info(f"Polling data source: {name}")
            data = await source.fetch_data()
            if data:
                logger.info(f"Received data from {name}, notifying subscribers")
                # Cache the data with appropriate key and type
                if isinstance(source, RealTimeDataSource):
                    cache_key = source.url
                    source_type = "api"
                elif isinstance(source, ExcelDataSource):
                    cache_key = name  # Use source name as cache key
                    source_type = "excel"
                elif isinstance(source, ExcelOnlineDataSource):
                    cache_key = source.file_url
                    source_type = "excel_online"
                else:
                    cache_key = name
                    source_type = "unknown"
                
                self._cache_data(cache_key, data, source_type)
                
                # Notify subscribers
                await self._notify_subscribers(name, data)
            else:
                logger.warning(f"No data received from {name}")
            
            logger.info(f"Sleeping for {source.poll_interval} seconds")
            await asyncio.sleep(source.poll_interval)
    
    def stop_source(self, name: str):
        """Stop polling a data source"""
        if name in self.sources:
            self.sources[name].active = False
            logger.info(f"Stopped real-time source: {name}")
    
    def _cache_data(self, source_key: str, data: Dict[str, Any], source_type: str = "api"):
        """Cache data to database"""
        try:
            logger.info(f"Caching data for key '{source_key}' with type '{source_type}'")
            logger.info(f"Data to cache: {len(data.get('data', []))} records")
            conn = sqlite3.connect(self.cache_db)
            conn.execute(
                "INSERT OR REPLACE INTO cache (key, data, timestamp, source_url, source_type) VALUES (?, ?, ?, ?, ?)",
                (source_key, json.dumps(data), asyncio.get_event_loop().time(), source_key, source_type)
            )
            conn.commit()
            conn.close()
            logger.info(f"Successfully cached data for key '{source_key}'")
        except Exception as e:
            logger.error(f"Error caching data: {e}")
    
    async def _notify_subscribers(self, source_name: str, data: Dict[str, Any]):
        """Notify WebSocket subscribers of new data"""
        if source_name not in self.subscriptions:
            logger.info(f"No subscribers for source {source_name}")
            return
        
        logger.info(f"Notifying {len(self.subscriptions[source_name])} subscribers for source {source_name}")
        
        message = json.dumps({
            "type": "update",
            "source": source_name,
            "data": data,
            "timestamp": datetime.now().isoformat()
        })
        
        # Send message to all subscribers for this source
        disconnected_clients = []
        for websocket in self.subscriptions[source_name]:
            try:
                await websocket.send_text(message)
                logger.info(f"Sent data update to subscriber for {source_name}")
            except Exception as e:
                logger.warning(f"Failed to send data to WebSocket subscriber: {e}")
                disconnected_clients.append(websocket)
        
        # Remove disconnected clients
        for client in disconnected_clients:
            if client in self.subscriptions[source_name]:
                self.subscriptions[source_name].remove(client)
    
    def get_cached_data(self, source_key: str) -> Optional[Dict[str, Any]]:
        """Get cached data for offline use"""
        try:
            conn = sqlite3.connect(self.cache_db)
            row = conn.execute(
                "SELECT data, timestamp, source_type FROM cache WHERE key = ?",
                (source_key,)
            ).fetchone()
            conn.close()
            
            if row:
                return {
                    "data": json.loads(row[0]),
                    "timestamp": row[1],
                    "source_type": row[2],
                    "cached": True
                }
        except Exception as e:
            logger.error(f"Error retrieving cached data: {e}")
        
        return None
    
    def get_available_sources(self) -> List[Dict[str, Any]]:
        """Get list of available data sources"""
        sources = []
        for name, source in self.sources.items():
            source_info = {
                "name": source.name,
                "active": source.active,
                "last_update": source.last_update.isoformat() if source.last_update else None
            }
            
            if isinstance(source, RealTimeDataSource):
                source_info.update({
                    "type": "api",
                    "url": source.url,
                    "poll_interval": source.poll_interval
                })
            elif isinstance(source, ExcelDataSource):
                source_info.update({
                    "type": "excel",
                    "file_path": source.file_path,
                    "sheet_name": source.sheet_name,
                    "poll_interval": source.poll_interval
                })
            elif isinstance(source, ExcelOnlineDataSource):
                source_info.update({
                    "type": "excel_online",
                    "file_url": source.file_url,
                    "sheet_name": source.sheet_name,
                    "poll_interval": source.poll_interval
                })
            
            sources.append(source_info)
        
        return sources


# Global instance
realtime_data_manager = RealTimeDataManager()