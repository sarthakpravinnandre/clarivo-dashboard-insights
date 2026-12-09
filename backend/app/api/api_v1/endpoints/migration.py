"""
Migration API endpoints for SQLite transition
"""
from fastapi import APIRouter, HTTPException
from typing import Dict, Any
import logging
from app.services.migration_service import migration_service

logger = logging.getLogger(__name__)

router = APIRouter()


@router.get("/status")
async def get_migration_status():
    """Get current migration status"""
    try:
        status = await migration_service.check_migration_needed()
        return status
    except Exception as e:
        logger.error(f"Error getting migration status: {str(e)}")
        raise HTTPException(status_code=500, detail=f"Error getting migration status: {str(e)}")


@router.post("/migrate")
async def run_migration():
    """Run migration from CSV/JSON to SQLite"""
    try:
        result = await migration_service.migrate_all_existing_data()
        return result
    except Exception as e:
        logger.error(f"Error running migration: {str(e)}")
        raise HTTPException(status_code=500, detail=f"Error running migration: {str(e)}")


@router.get("/validate/{dataset_id}")
async def validate_dataset_migration(dataset_id: str):
    """Validate that a specific dataset was migrated correctly"""
    try:
        validation_result = await migration_service.validate_migration(dataset_id)
        return validation_result
    except Exception as e:
        logger.error(f"Error validating migration for dataset {dataset_id}: {str(e)}")
        raise HTTPException(status_code=500, detail=f"Error validating migration: {str(e)}")


@router.get("/health")
async def migration_health_check():
    """Health check for migration service"""
    try:
        return {
            "status": "healthy",
            "service": "migration_service",
            "message": "Migration service is operational"
        }
    except Exception as e:
        logger.error(f"Migration service health check failed: {str(e)}")
        raise HTTPException(status_code=500, detail="Migration service unavailable")