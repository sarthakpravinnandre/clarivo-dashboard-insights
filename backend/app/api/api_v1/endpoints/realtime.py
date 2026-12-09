"""
Real-time data API endpoints
"""
from fastapi import APIRouter, HTTPException, BackgroundTasks
from typing import Dict, Any, List, Optional
from pydantic import BaseModel
import logging
import asyncio

from app.services.realtime_data_service import realtime_data_manager

logger = logging.getLogger(__name__)

router = APIRouter()


class APISourceRequest(BaseModel):
    name: str
    url: str
    poll_interval: Optional[int] = 30
    headers: Optional[Dict[str, str]] = None


class ExcelSourceRequest(BaseModel):
    name: str
    file_path: str
    sheet_name: Optional[str] = None
    poll_interval: Optional[int] = 60


class ExcelOnlineSourceRequest(BaseModel):
    name: str
    file_url: str
    access_token: str
    sheet_name: Optional[str] = None
    poll_interval: Optional[int] = 30


@router.post("/sources/api")
async def add_api_source(request: APISourceRequest, background_tasks: BackgroundTasks):
    """Add a REST API data source"""
    try:
        realtime_data_manager.add_api_source(
            request.name,
            request.url,
            request.poll_interval,
            request.headers
        )
        background_tasks.add_task(realtime_data_manager.start_source, request.name)
        return {"message": f"API source '{request.name}' added and started"}
    except Exception as e:
        logger.error(f"Error adding API source: {e}")
        raise HTTPException(status_code=500, detail=str(e))


@router.post("/sources/excel")
async def add_excel_source(request: ExcelSourceRequest, background_tasks: BackgroundTasks):
    """Add an Excel file data source"""
    try:
        realtime_data_manager.add_excel_source(
            request.name,
            request.file_path,
            request.sheet_name,
            request.poll_interval
        )

        # Start background polling immediately
        background_tasks.add_task(realtime_data_manager.start_source, request.name)

        # Give it a moment to start, then fetch initial data
        await asyncio.sleep(0.1)
        logger.info(f"Fetching initial data for {request.name}")
        initial_data = await realtime_data_manager.sources[request.name].fetch_data()
        if initial_data:
            logger.info(f"Got initial data for {request.name}: {len(initial_data.get('data', []))} records")
            # Cache the initial data using source name as key
            cache_key = request.name
            logger.info(f"Caching data for key: {cache_key}")
            realtime_data_manager._cache_data(cache_key, initial_data, "excel")
            # Notify any existing subscribers
            await realtime_data_manager._notify_subscribers(request.name, initial_data)
            logger.info(f"Initial data cached and subscribers notified for {request.name}")
        else:
            logger.warning(f"No initial data fetched for {request.name}")

        return {"message": f"Excel source '{request.name}' added and started"}
    except Exception as e:
        logger.error(f"Error adding Excel source: {e}")
        raise HTTPException(status_code=500, detail=str(e))


@router.post("/sources/excel-online")
async def add_excel_online_source(request: ExcelOnlineSourceRequest, background_tasks: BackgroundTasks):
    """Add an Excel Online data source"""
    try:
        realtime_data_manager.add_excel_online_source(
            request.name,
            request.file_url,
            request.access_token,
            request.sheet_name,
            request.poll_interval
        )
        background_tasks.add_task(realtime_data_manager.start_source, request.name)
        return {"message": f"Excel Online source '{request.name}' added and started"}
    except Exception as e:
        logger.error(f"Error adding Excel Online source: {e}")
        raise HTTPException(status_code=500, detail=str(e))


@router.delete("/sources/{source_name}")
async def remove_source(source_name: str):
    """Remove a data source"""
    try:
        realtime_data_manager.stop_source(source_name)
        realtime_data_manager.remove_source(source_name)
        return {"message": f"Source '{source_name}' removed"}
    except Exception as e:
        logger.error(f"Error removing source: {e}")
        raise HTTPException(status_code=500, detail=str(e))


@router.post("/sources/{source_name}/start")
async def start_source(source_name: str, background_tasks: BackgroundTasks):
    """Start polling a data source"""
    try:
        background_tasks.add_task(realtime_data_manager.start_source, source_name)
        return {"message": f"Source '{source_name}' started"}
    except Exception as e:
        logger.error(f"Error starting source: {e}")
        raise HTTPException(status_code=500, detail=str(e))


@router.post("/sources/{source_name}/stop")
async def stop_source(source_name: str):
    """Stop polling a data source"""
    try:
        realtime_data_manager.stop_source(source_name)
        return {"message": f"Source '{source_name}' stopped"}
    except Exception as e:
        logger.error(f"Error stopping source: {e}")
        raise HTTPException(status_code=500, detail=str(e))


@router.get("/sources")
async def get_sources():
    """Get all available data sources"""
    try:
        return {"sources": realtime_data_manager.get_available_sources()}
    except Exception as e:
        logger.error(f"Error getting sources: {e}")
        raise HTTPException(status_code=500, detail=str(e))


@router.get("/cache/{source_key}")
async def get_cached_data(source_key: str):
    """Get cached data for a source"""
    try:
        data = realtime_data_manager.get_cached_data(source_key)
        if data:
            return data
        else:
            raise HTTPException(status_code=404, detail="No cached data found")
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error getting cached data: {e}")
        raise HTTPException(status_code=500, detail=str(e))