"""
Interview Vault - Python 3.11 FastAPI Backend
Main application entry point
"""
import asyncio
import os
from pathlib import Path
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse, JSONResponse

from config import settings

# Import routers
from routers import email, auth, ai, utils, analytics, billing, time_travel
from services.time_travel_service import enforce_time_travel_retention

_resources_initialized: bool = False
_RETENTION_INTERVAL_SECONDS: int = 6 * 60 * 60  # 6 hours
_DIGEST_CHECK_INTERVAL_SECONDS: int = 60  # 1-minute precision when backend is awake


async def _periodic_scheduled_digest_loop() -> None:
    """
    Check every 60 seconds for due email digest slots.
    Shares atomic Supabase `last_sent_at` + `sent_slot_keys` claiming with the
    GitHub Actions cron job so zero duplicate emails are ever sent.
    """
    from scripts.send_scheduled_digests import run_scheduled_digests

    await asyncio.sleep(10)  # Let startup settle before first sweep
    while True:
        try:
            await run_scheduled_digests(force_send=False, quiet_when_idle=True)
        except asyncio.CancelledError:
            raise
        except Exception as exc:
            print(f"   Warning: Scheduled digest loop error: {type(exc).__name__}", flush=True)
        await asyncio.sleep(_DIGEST_CHECK_INTERVAL_SECONDS)


async def _periodic_time_travel_retention_loop() -> None:
    """Periodically enforce the 90-day Time Travel retention/truncation policy."""
    while True:
        try:
            await asyncio.to_thread(enforce_time_travel_retention)
        except asyncio.CancelledError:
            raise
        except Exception as exc:
            print(f"   Warning: Time Travel retention loop error: {type(exc).__name__}", flush=True)
        await asyncio.sleep(_RETENTION_INTERVAL_SECONDS)


async def prewarm_resources() -> dict[str, bool]:
    """Pre-warm lazy backend clients and heavy modules on startup without external API calls."""
    warmed = {
        "supabase_client": False,
        "ai_modules": False,
        "knowledge_base": False,
    }

    try:
        if settings.SUPABASE_URL and settings.SUPABASE_SERVICE_ROLE_KEY:
            from services.supabase_service import get_admin_client
            get_admin_client()
            warmed["supabase_client"] = True
    except Exception as exc:
        print(f"   Warning: Supabase client pre-warm skipped: {exc}", flush=True)

    try:
        from services.openai_model_manager import get_openai_client
        if settings.OPENAI_API_KEY:
            get_openai_client()
        import services.langgraph_agent  # noqa: F401
        warmed["ai_modules"] = True
    except Exception as exc:
        print(f"   Warning: AI modules pre-warm skipped: {exc}", flush=True)

    try:
        from Policy_Knowledge_Base import get_policy_knowledge_base
        from services.rag_service import FAISS_AVAILABLE  # noqa: F401
        await get_policy_knowledge_base()
        warmed["knowledge_base"] = True
    except Exception as exc:
        print(f"   Warning: Knowledge base pre-warm skipped: {exc}", flush=True)

    return warmed


@asynccontextmanager
async def lifespan(app: FastAPI):
    """Application startup and shutdown events"""
    global _resources_initialized

    # Startup
    print(" Interview Vault Python Backend starting...", flush=True)
    print(f"   Environment: {settings.NODE_ENV}", flush=True)
    print(f"   Port: {settings.PORT}", flush=True)
    
    # Validate environment variables
    validation = settings.validate()
    for key, is_set in validation.items():
        status = "" if is_set else ""
        print(f"   {status} {key}: {'Found' if is_set else 'Missing'}", flush=True)

    # Validate OpenAI model configuration at startup (fails fast on missing/malformed OPEN_AI_MODEL)
    configured_models = settings.validate_openai_models()
    print(
        f"   OPEN_AI_MODEL validated: primary={configured_models[0]}, "
        f"fallbacks={len(configured_models) - 1}",
        flush=True,
    )

    warmed = await prewarm_resources()
    _resources_initialized = True
    print(f"   Pre-warmed resources: {warmed}", flush=True)

    retention_task = asyncio.create_task(_periodic_time_travel_retention_loop())
    digest_task = asyncio.create_task(_periodic_scheduled_digest_loop())
    
    yield
    
    # Shutdown
    for task in (retention_task, digest_task):
        task.cancel()
    for task in (retention_task, digest_task):
        try:
            await task
        except asyncio.CancelledError:
            pass
    print(" Interview Vault Python Backend shutting down...", flush=True)


# Create FastAPI app
app = FastAPI(
    title="Interview Vault API",
    description="Python backend for Interview Vault - AI-powered job application tracker",
    version="1.0.0",
    lifespan=lifespan
)

# CORS Middleware
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],  # Allow all origins (same as Node.js cors())
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Include API routers
app.include_router(email.router, prefix="/api", tags=["Email"])
app.include_router(auth.router, prefix="/api", tags=["Auth"])
app.include_router(ai.router, prefix="/api", tags=["AI"])
app.include_router(utils.router, prefix="/api", tags=["Utils"])
app.include_router(analytics.router, prefix="/api/analytics", tags=["Analytics"])
app.include_router(billing.router, prefix="/api", tags=["Billing"])
app.include_router(time_travel.router, prefix="/api", tags=["Time Travel"])


# Health check endpoint
@app.get("/api/health")
async def health_check():
    """Health check endpoint"""
    return {
        "status": "healthy",
        "service": "interview-vault-python",
        "version": "1.0.0",
        "environment": settings.NODE_ENV,
        "resources_initialized": _resources_initialized
    }


# Serve React frontend in production
if settings.is_production():
    # Path to React build (dist folder in parent directory)
    dist_path = Path(__file__).parent.parent / "dist"
    
    if dist_path.exists():
        # Serve static files
        app.mount("/assets", StaticFiles(directory=dist_path / "assets"), name="assets")
        
        @app.get("/{full_path:path}")
        async def serve_react(request: Request, full_path: str):
            """Serve React app for all non-API routes"""
            # Skip API routes
            if full_path.startswith("api/"):
                return JSONResponse({"error": "Not found"}, status_code=404)
            
            # Try to serve the requested file
            file_path = dist_path / full_path
            if file_path.exists() and file_path.is_file():
                return FileResponse(file_path)
            
            # Fallback to index.html for React Router
            index_file = dist_path / "index.html"
            if index_file.exists():
                return FileResponse(index_file)
            
            return JSONResponse({"error": "Not found"}, status_code=404)
        
        print(" Serving React build from /dist")


# Run with uvicorn in development
if __name__ == "__main__":
    import uvicorn
    uvicorn.run(
        "main:app",
        host="0.0.0.0",
        port=settings.PORT,
        reload=not settings.is_production()
    )
