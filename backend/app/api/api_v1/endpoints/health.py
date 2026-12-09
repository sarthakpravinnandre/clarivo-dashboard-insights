from fastapi import APIRouter
from app.services.dataset_service import dataset_service
import logging

logger = logging.getLogger(__name__)
router = APIRouter()

@router.get("/health")
async def health_check():
    """Health check endpoint for the entire API"""
    try:
        # Test SQLite connection
        await dataset_service._ensure_initialized()
        
        # Get basic stats
        datasets = await dataset_service.get_all_datasets()
        
        return {
            "status": "healthy", 
            "service": "clarivo-backend",
            "sqlite_initialized": True,
            "datasets_count": len(datasets),
            "backend_type": "sqlite",
            "version": "2.0.0"
        }
    except Exception as e:
        logger.error(f"Health check failed: {str(e)}")
        return {
            "status": "degraded", 
            "service": "clarivo-backend",
            "error": str(e),
            "sqlite_initialized": False,
            "version": "2.0.0"
        }

@router.get("/status")
async def status_check():
    """Detailed status check"""
    try:
        # Test SQLite connection
        await dataset_service._ensure_initialized()
        
        # Get basic stats
        datasets = await dataset_service.get_all_datasets()
        
        return {
            "status": "operational", 
            "service": "clarivo-backend",
            "components": {
                "sqlite": "healthy",
                "dataset_service": "healthy",
                "migration_service": "healthy"
            },
            "datasets_count": len(datasets),
            "backend_type": "sqlite",
            "version": "2.0.0",
            "uptime": "running"
        }
    except Exception as e:
        logger.error(f"Status check failed: {str(e)}")
        return {
            "status": "error", 
            "service": "clarivo-backend",
            "components": {
                "sqlite": "error",
                "dataset_service": "error",
                "migration_service": "unknown"
            },
            "error": str(e),
            "version": "2.0.0"
        }