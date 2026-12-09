"""
Clarivo Backend - FastAPI Application Entry Point
"""
from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from starlette.websockets import WebSocket, WebSocketDisconnect
from app.core.config import settings, get_writable_dir, is_serverless
from app.api.api_v1.api import api_router
from app.services.sqlite_service import sqlite_service
from app.services.migration_service import migration_service
import logging
import asyncio
import aiohttp
import json
import sqlite3
import os

# Set up logging
logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

# Trigger reload
app = FastAPI(
    title="Clarivo API",
    description="AI-powered local-first data analysis tool",
    version="1.0.0",
    openapi_url=f"{settings.API_V1_STR}/openapi.json",
)

# CORS: allow localhost dev, Electron (file:// -> Origin: null), and production Vercel frontends
_cors_origins = list(dict.fromkeys([
    *settings.CORS_ORIGINS,
    "http://localhost:3000",
    "http://localhost:3001",
    "http://127.0.0.1:3000",
    "http://127.0.0.1:3001",
    "https://clarivo-dashboard-insights-y9yl.vercel.app",
    "https://frontend-mu-six-4s3dqqrfn.vercel.app",
    "https://frontend-mu-six-4s3dqqrfnr.vercel.app",
    "https://clarivo-dashboard-insights-6tm7.vercel.app",
    "null",
]))
app.add_middleware(
    CORSMiddleware,
    allow_origins=_cors_origins,
    allow_origin_regex=r"https://.*\.vercel\.app",
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


class JSONSerializationMiddleware:
    """Middleware to catch JSON serialization errors"""
    
    def __init__(self, app):
        self.app = app
    
    async def __call__(self, scope, receive, send):
        try:
            await self.app(scope, receive, send)
        except (ValueError, TypeError) as e:
            if "JSON" in str(e) or "serializ" in str(e).lower() or "nan" in str(e).lower():
                logger.error(f"JSON serialization error caught by middleware: {e}")
                # Send a simple error response
                response = JSONResponse(
                    status_code=500,
                    content={"detail": "Data serialization error. Please check your data for invalid values."}
                )
                await response(scope, receive, send)
            else:
                raise


# Add JSON serialization error handling middleware
app.add_middleware(JSONSerializationMiddleware)

# Initialize real-time data cache
CACHE_DB = str(get_writable_dir("data") / "realtime_cache.db")

def init_realtime_cache():
    """Initialize the real-time data cache database"""
    os.makedirs(os.path.dirname(CACHE_DB), exist_ok=True)
    conn = sqlite3.connect(CACHE_DB)
    conn.execute("""
        CREATE TABLE IF NOT EXISTS cache (
            key TEXT PRIMARY KEY,
            data TEXT,
            timestamp REAL,
            source_url TEXT
        )
    """)
    conn.close()

init_realtime_cache()

async def fetch_real_time_data(source_url: str) -> dict:
    """Fetch data from external API."""
    try:
        async with aiohttp.ClientSession() as session:
            async with session.get(source_url, timeout=aiohttp.ClientTimeout(total=10)) as resp:
                if resp.status == 200:
                    return await resp.json()
                else:
                    logger.warning(f"Failed to fetch from {source_url}: {resp.status}")
                    return None
    except Exception as e:
        logger.error(f"Error fetching real-time data from {source_url}: {e}")
        return None

# Include API router
app.include_router(api_router, prefix=settings.API_V1_STR)


@app.websocket("/ws/realtime")
async def websocket_realtime_endpoint(websocket: WebSocket):
    """WebSocket endpoint for real-time data subscriptions"""
    from app.services.realtime_data_service import realtime_data_manager
    
    await websocket.accept()
    logger.info("Real-time WebSocket connection established")
    
    active_source = None
    
    try:
        # Receive initial subscription request
        data = await websocket.receive_text()
        config = json.loads(data)
        
        # Handle both old format (direct source) and new format (with action)
        if config.get("action") == "subscribe":
            source_name = config.get("source")
        else:
            source_name = config.get("source")
        
        if not source_name:
            await websocket.send_text(json.dumps({"error": "No source name provided"}))
            return
        
        # Check if source exists
        if source_name not in realtime_data_manager.sources:
            error_msg = f"Source '{source_name}' not found. Available sources: {list(realtime_data_manager.sources.keys())}"
            logger.warning(error_msg)
            await websocket.send_text(json.dumps({
                "type": "error", 
                "source": source_name,
                "message": error_msg
            }))
            return
        
        # Subscribe to the source
        if source_name not in realtime_data_manager.subscriptions:
            realtime_data_manager.subscriptions[source_name] = []
        
        if websocket not in realtime_data_manager.subscriptions[source_name]:
            realtime_data_manager.subscriptions[source_name].append(websocket)
        
        active_source = source_name
        
        # Send confirmation
        await websocket.send_text(json.dumps({
            "type": "subscribed",
            "source": source_name,
            "message": f"Subscribed to real-time data from '{source_name}'"
        }))
        
        # Send current cached data if available
        cached_data = realtime_data_manager.get_cached_data(source_name)
        if cached_data:
            logger.info(f"📤 Sending cached data for {source_name}: {len(cached_data['data'])} records")
            await websocket.send_text(json.dumps({
                "type": "update",
                "source": source_name,
                "data": cached_data["data"],
                "timestamp": cached_data["timestamp"],
                "cached": True
            }))
        else:
            logger.warning(f"⚠️ No cached data available for {source_name}")
        
        # Keep the connection open for real-time updates
        # The connection will be closed when the client disconnects or an error occurs
        while True:
            try:
                # Wait for any client messages (ping, etc.) but don't require them
                data = await websocket.receive_text()
                # Handle any client messages if needed
                logger.info(f"Received message from client: {data}")
            except Exception:
                # Connection closed by client
                break
                
    except Exception as e:
        logger.error(f"WebSocket error: {e}")
    finally:
        # Clean up subscription
        if active_source and active_source in realtime_data_manager.subscriptions:
            if websocket in realtime_data_manager.subscriptions[active_source]:
                realtime_data_manager.subscriptions[active_source].remove(websocket)
                if not realtime_data_manager.subscriptions[active_source]:
                    del realtime_data_manager.subscriptions[active_source]


@app.get("/api/v1/cache/{source_url:path}")
async def get_cached_data(source_url: str):
    """Get cached real-time data for offline use"""
    try:
        conn = sqlite3.connect(CACHE_DB)
        row = conn.execute(
            "SELECT data, timestamp FROM cache WHERE key = ?",
            (source_url,)
        ).fetchone()
        conn.close()
        
        if row:
            return {
                "data": json.loads(row[0]),
                "timestamp": row[1],
                "cached": True
            }
        else:
            return {"error": "No cached data available", "cached": False}
    except Exception as e:
        logger.error(f"Error retrieving cached data: {e}")
        return {"error": "Failed to retrieve cached data", "cached": False}


@app.get("/api/v1/realtime/cache/{source}")
async def get_realtime_cached_data(source: str):
    """Get cached real-time data for a specific source"""
    return await get_cached_data(source)


@app.on_event("startup")
async def startup_event():
    """Initialize services on startup"""
    try:
        logger.info("Initializing Clarivo backend services...")
        
        # Initialize SQLite service
        await sqlite_service.initialize()
        logger.info("SQLite service initialized")
        
        # Initialize Ollama service (auto-start if needed locally; skip on serverless)
        if not is_serverless():
            logger.info("Initializing AI services...")
            from app.services.ollama_service import ollama_service
            ollama_ready = await ollama_service.start_ollama_server()
            if ollama_ready:
                logger.info("✅ AI services ready (Ollama)")
            else:
                logger.info("⚠️ Ollama not available - some AI features may be limited")
        
        # Check for migration if enabled
        if settings.AUTO_MIGRATE_ON_STARTUP:
            migration_status = await migration_service.check_migration_needed()
            
            if migration_status.get('migration_needed', False):
                logger.info(f"Migration needed: {migration_status.get('recommendation', 'Unknown')}")
                
                # Auto-migrate if no SQLite data exists but CSV files are present
                if migration_status.get('sqlite_datasets_count', 0) == 0:
                    logger.info("Starting automatic migration...")
                    migration_result = await migration_service.migrate_all_existing_data()
                    logger.info(f"Migration completed: {migration_result.get('successful_migrations', 0)} successful")
            else:
                logger.info("No migration needed")

        # Seed default assignment dataset if database has no datasets yet
        try:
            existing_datasets = await sqlite_service.list_datasets()
            if not existing_datasets:
                from app.services.dashboard_insights_service import resolve_default_csv_path
                from app.services.dataset_service import dataset_service

                sample_csv = resolve_default_csv_path()
                if sample_csv.exists():
                    await dataset_service.process_uploaded_file(str(sample_csv), "dashboard_data.csv")
                    logger.info(f"Seeded sample dataset from {sample_csv}")
        except Exception as seed_err:
            logger.warning(f"Could not auto-seed dashboard_data.csv: {seed_err}")
        
        logger.info("Clarivo backend startup completed successfully")
        
    except Exception as e:
        logger.error(f"Error during startup: {e}")
        # Don't fail startup completely, just log the error


@app.exception_handler(ValueError)
async def value_error_handler(request: Request, exc: ValueError):
    """Handle ValueError exceptions, often related to JSON serialization"""
    logger.error(f"ValueError in {request.url}: {exc}")
    if "JSON" in str(exc) or "serializ" in str(exc).lower():
        return JSONResponse(
            status_code=500,
            content={"detail": "Data serialization error. Please check your data for invalid values."}
        )
    return JSONResponse(
        status_code=400,
        content={"detail": str(exc)}
    )


@app.exception_handler(TypeError)
async def type_error_handler(request: Request, exc: TypeError):
    """Handle TypeError exceptions, often related to JSON serialization"""
    logger.error(f"TypeError in {request.url}: {exc}")
    if "JSON" in str(exc) or "serializ" in str(exc).lower():
        return JSONResponse(
            status_code=500,
            content={"detail": "Data serialization error. Please check your data for invalid values."}
        )
    return JSONResponse(
        status_code=400,
        content={"detail": str(exc)}
    )


@app.get("/")
async def root():
    return {"message": "Clarivo API is running"}

@app.get("/health")
async def health_check():
    return {"status": "healthy", "service": "clarivo-api"}

@app.get("/test-api")
async def test_api():
    return {"message": "Test API endpoint working", "routes": len(api_router.routes)}

if __name__ == "__main__":
    import uvicorn
    # Bind to loopback to reduce Windows firewall prompts and keep it local-only
    # In PyInstaller windowed builds, sys.stdout/sys.stderr can be None; uvicorn's
    # default colorized logging checks `.isatty()` and can crash. Disable colors.
    import sys
    import os
    if sys.stdout is None:
        sys.stdout = open(os.devnull, 'w')
    if sys.stderr is None:
        sys.stderr = open(os.devnull, 'w')
    uvicorn.run(app, host="127.0.0.1", port=8000, use_colors=False)
