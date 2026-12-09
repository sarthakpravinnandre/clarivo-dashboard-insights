"""
API v1 router configuration
"""
from fastapi import APIRouter
from app.api.api_v1.endpoints import datasets, ai_auto, migration, ai_insights, health, security, realtime, dashboard_insights

api_router = APIRouter()

# Include health endpoints (no prefix for root level)
api_router.include_router(health.router, tags=["health"])

# Include dataset endpoints
api_router.include_router(datasets.router, prefix="/datasets", tags=["datasets"])

# Include AI auto-processing endpoints
api_router.include_router(ai_auto.router, prefix="/ai-auto", tags=["ai-auto"])

# Include migration endpoints
api_router.include_router(migration.router, prefix="/migration", tags=["migration"])

# Include AI insights endpoints
api_router.include_router(ai_insights.router, prefix="/ai-insights", tags=["ai-insights"])

# Include Dashboard Insights (Filter-based & Historical Comparison) endpoints
api_router.include_router(dashboard_insights.router, prefix="/dashboard-insights", tags=["dashboard-insights"])

# Include security endpoints
api_router.include_router(security.router, prefix="/security", tags=["security"])

# Include real-time data endpoints
api_router.include_router(realtime.router, prefix="/realtime", tags=["realtime"])

@api_router.get("/")
async def api_root():
    return {"message": "Clarivo API v1 - Enhanced with SQLite and AI Analytics"}