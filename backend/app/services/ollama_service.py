"""
Ollama AI service for offline/local LLM interactions
"""
from typing import Dict, Any, List, Optional
import httpx
import asyncio
import logging
import subprocess
import sys
import platform
import time
from pathlib import Path
from app.core.config import settings

logger = logging.getLogger(__name__)


class OllamaService:
    def __init__(self, host: Optional[str] = None, model: Optional[str] = None, timeout: float = 120.0):
        self.host = (host or getattr(settings, "OLLAMA_HOST", "http://localhost:11434")).rstrip("/")
        self.model = model or getattr(settings, "OLLAMA_MODEL", "llama3.2:1b")
        self.timeout = timeout
        self.response_cache = {}  # Cache for repeated queries
        self.request_count = 0  # Track request volume
        self.batch_queue = []  # For batch processing
        self.ollama_process = None  # Track Ollama subprocess

        # Health-check caching: avoid per-request /api/version probes.
        self._health_cache: Optional[Dict[str, Any]] = None
        self._health_cache_at: float = 0.0
        self._last_success_at: float = 0.0
        self._health_ttl_sec: float = 30.0
        self._recent_success_window_sec: float = 120.0

    async def start_ollama_server(self) -> bool:
        """
        Automatically start Ollama server if not already running.
        Returns True if Ollama is available (either already running or successfully started).
        """
        try:
            # First, check if Ollama is already running
            logger.info("Checking if Ollama server is already running...")
            try:
                health = await self.health_check()
                if health.get("available"):
                    logger.info("✅ Ollama server is already running")
                    return True
            except:
                pass
            
            # Ollama is not running, try to start it
            logger.info("Attempting to start Ollama server...")
            system = platform.system()
            
            try:
                if system == "Windows":
                    # Check if ollama command is available
                    result = subprocess.run(
                        ["ollama", "--version"],
                        capture_output=True,
                        timeout=5,
                        creationflags=subprocess.CREATE_NO_WINDOW if sys.platform == "win32" else 0
                    )
                    if result.returncode == 0:
                        logger.info("Ollama found, starting service...")
                        try:
                            # Use DETACHED_PROCESS to run without a window
                            DETACHED_PROCESS = 0x00000008
                            
                            # Create logs directory
                            log_dir = Path("./logs")
                            log_dir.mkdir(parents=True, exist_ok=True)
                            
                            # Start Ollama in background
                            proc = subprocess.Popen(
                                ["ollama", "serve"],
                                stdin=subprocess.DEVNULL,
                                stdout=subprocess.DEVNULL,
                                stderr=subprocess.DEVNULL,
                                creationflags=DETACHED_PROCESS
                            )
                            
                            logger.info(f"Started Ollama (PID: {proc.pid})")
                            
                            # Wait for it to start
                            ready = await self._wait_for_ollama_ready(max_retries=30, delay=1)
                            if ready:
                                logger.info("✅ Ollama started successfully")
                                return True
                            else:
                                logger.warning("Ollama started but did not respond")
                                return False
                                
                        except Exception as e:
                            logger.warning(f"Could not auto-start Ollama: {e}")
                            return False
                    else:
                        logger.warning("Ollama not installed")
                        return False
                        
                elif system == "Darwin":
                    # macOS
                    try:
                        proc = subprocess.Popen(
                            ["ollama", "serve"],
                            stdout=subprocess.DEVNULL,
                            stderr=subprocess.DEVNULL
                        )
                        await self._wait_for_ollama_ready(max_retries=30, delay=1)
                        return True
                    except:
                        return False
                        
                elif system == "Linux":
                    # Linux
                    try:
                        proc = subprocess.Popen(
                            ["ollama", "serve"],
                            stdout=subprocess.DEVNULL,
                            stderr=subprocess.DEVNULL
                        )
                        await self._wait_for_ollama_ready(max_retries=30, delay=1)
                        return True
                    except:
                        return False
                
                else:
                    logger.warning(f"Unsupported OS: {system}")
                    return False
                    
            except Exception as e:
                logger.warning(f"Error trying to start Ollama: {e}")
                return False
                
        except Exception as e:
            logger.error(f"Error in start_ollama_server: {e}")
            return False

    async def _wait_for_ollama_ready(self, max_retries: int = 30, delay: float = 1.0) -> bool:
        """Wait for Ollama server to be ready and responding"""
        logger.info(f"Waiting for Ollama to respond (up to {max_retries * delay}s)...")
        
        for attempt in range(max_retries):
            try:
                # Try quick connection test first
                async with httpx.AsyncClient(timeout=2.0) as client:
                    resp = await client.get(f"{self.host}/api/version")
                    if resp.status_code == 200:
                        logger.info(f"✅ Ollama responding after {attempt + 1} attempt(s)")
                        return True
            except Exception as e:
                pass
            
            if attempt < max_retries - 1:
                await asyncio.sleep(delay)
            
            # Show progress every 5 attempts
            if (attempt + 1) % 5 == 0:
                logger.info(f"   Still waiting... ({attempt + 1}/{max_retries})")
        
        logger.warning(f"⚠️ Ollama did not respond after {max_retries} attempts ({max_retries * delay}s)")
        return False

    async def _post(self, path: str, json: Dict[str, Any]) -> Dict[str, Any]:
        url = f"{self.host}{path}"
        async with httpx.AsyncClient(timeout=self.timeout) as client:
            resp = await client.post(url, json=json)
            resp.raise_for_status()
            return resp.json()

    async def _get(self, path: str, timeout: Optional[float] = None) -> Dict[str, Any]:
        """Make GET request to Ollama API"""
        url = f"{self.host}{path}"
        request_timeout = timeout or 5.0  # Shorter timeout for health checks
        try:
            async with httpx.AsyncClient(timeout=request_timeout) as client:
                resp = await client.get(url)
                resp.raise_for_status()
                return resp.json()
        except httpx.TimeoutException:
            raise Exception(f"Request to {path} timed out after {request_timeout}s")
        except Exception as e:
            raise e

    async def health_check(self, force: bool = False) -> Dict[str, Any]:
        """Check if Ollama service is available and model is ready.

        IMPORTANT: This is cached to avoid false negatives when Ollama is busy.
        """
        try:
            now = time.time()

            if not force:
                # If we generated successfully very recently, skip network health checks entirely.
                if self._last_success_at and (now - self._last_success_at) < self._recent_success_window_sec:
                    return {
                        "available": True,
                        "version": "recent_success",
                        "models_count": None,
                        "model": self.model,
                        "model_available": None,
                        "host": self.host,
                        "cached": True,
                    }

                # If we checked recently, return cached health.
                if self._health_cache is not None and (now - self._health_cache_at) < self._health_ttl_sec:
                    cached = dict(self._health_cache)
                    cached["cached"] = True
                    return cached

            # Quick check - just see if the service is responding
            version_response = await self._get("/api/version", timeout=12.0)
            
            # Try to get models, but don't fail if this takes too long
            try:
                models_response = await self._get("/api/tags", timeout=12.0)
                available_models = [model["name"] for model in models_response.get("models", [])]
                model_available = self.model in available_models
            except Exception:
                # If models check fails (common when busy), don't block generation.
                available_models = []
                model_available = None
            
            result = {
                "available": True,
                "version": version_response.get("version", "unknown"),
                "models_count": len(available_models),
                "model": self.model,
                "model_available": model_available,
                "host": self.host
            }

            self._health_cache = dict(result)
            self._health_cache_at = now
            return result
        except ConnectionRefusedError as e:
            result = {
                "available": False,
                "error": f"Connection refused - Ollama not running at {self.host}",
                "model": self.model,
                "host": self.host
            }
            self._health_cache = dict(result)
            self._health_cache_at = time.time()
            return result
        except Exception as e:
            error_msg = str(e)
            if "Connection" in error_msg or "Timeout" in error_msg:
                result = {
                    "available": False,
                    "error": f"Cannot reach Ollama at {self.host}: {error_msg}",
                    "model": self.model,
                    "host": self.host
                }
                self._health_cache = dict(result)
                self._health_cache_at = time.time()
                return result
            result = {
                "available": False,
                "error": f"Error checking Ollama health: {error_msg}",
                "model": self.model,
                "host": self.host
            }
            self._health_cache = dict(result)
            self._health_cache_at = time.time()
            return result

    async def ensure_model_pulled(self) -> None:
        """Ensure the required model is pulled and available"""
        try:
            # Check if model is available
            health = await self.health_check()
            if not health.get("model_available", False):
                logger.warning(f"Model {self.model} not available. Please run: ollama pull {self.model}")
                # Don't raise an exception, just log the warning
        except Exception as e:
            logger.warning(f"Could not check model availability: {e}")

    def _get_cache_key(self, prompt: str, system: Optional[str] = None) -> str:
        """Generate cache key for prompt"""
        import hashlib
        content = f"{prompt}:{system}"
        return hashlib.md5(content.encode()).hexdigest()
    
    async def generate(
        self, 
        prompt: str, 
        system: Optional[str] = None, 
        temperature: float = 0.4, 
        max_tokens: int = 2048,
        use_cache: bool = True
    ) -> str:
        """
        Generate AI response with optimizations:
        - Response caching for identical queries
        - Optimized temperature for faster convergence
        - Reduced max tokens for faster responses
        - Connection pooling
        """
        def _is_retryable(err: Exception) -> bool:
            # Only retry transient transport/server issues.
            if isinstance(err, (httpx.TimeoutException, httpx.RequestError)):
                return True
            if isinstance(err, httpx.HTTPStatusError):
                status = getattr(getattr(err, "response", None), "status_code", None)
                return status in {408, 429, 500, 502, 503, 504}
            return False

        try:
            # Check cache first
            cache_key = self._get_cache_key(prompt, system)
            if use_cache and cache_key in self.response_cache:
                logger.info(f"✓ Cache hit for query (request #{self.request_count})")
                return self.response_cache[cache_key]
            
            self.request_count += 1
            
            await self.ensure_model_pulled()

            # Avoid per-request health checks; cached health is used when needed.
            health = await self.health_check()
            if not health["available"]:
                raise Exception(f"Ollama service not available: {health.get('error', 'Unknown error')}")

            # Only hard-fail when we definitively know the model is missing.
            if health.get("model_available") is False:
                raise Exception(f"Model {self.model} not available. Please run: ollama pull {self.model}")

            messages: List[Dict[str, str]] = []

            # Enhanced system prompt for comprehensive, accurate responses
            if system:
                messages.append({"role": "system", "content": system})
            else:
                messages.append({
                    "role": "system",
                    "content": "You are a concise data analysis assistant. Provide clear, focused, and actionable insights. "
                              "Be specific with data-driven observations. Keep responses informative but not verbose."
                })

            messages.append({"role": "user", "content": prompt})

            # Optimized parameters for faster responses
            payload = {
                "model": self.model,
                "messages": messages,
                "options": {
                    "temperature": min(temperature, 0.3),  # Lower temperature = faster convergence
                    "num_predict": min(max_tokens, 1000),  # Reduce max tokens for speed
                    "top_p": 0.85,  # Slightly reduced for focus
                    "top_k": 30,    # Reduced from 40 for faster sampling
                    "repeat_penalty": 1.05,  # Reduced to avoid repeating text
                    "num_threads": 4,  # Use multiple threads
                    "num_gpu": 1  # Try to use GPU if available
                },
                "stream": False
            }

            logger.info(f"📤 Sending query #{self.request_count} to Ollama ({len(prompt)} chars)")

            # Transient failures can happen when Ollama is cold-starting or under load.
            max_attempts = 3
            last_err: Optional[Exception] = None
            data: Optional[Dict[str, Any]] = None

            for attempt in range(1, max_attempts + 1):
                try:
                    data = await self._post("/api/chat", payload)
                    last_err = None
                    break
                except Exception as e:
                    last_err = e
                    if attempt >= max_attempts or not _is_retryable(e):
                        break
                    delay = 0.75 * (2 ** (attempt - 1))
                    logger.warning(
                        f"⚠️ Ollama request failed (attempt {attempt}/{max_attempts}): {e!r}. Retrying in {delay:.2f}s..."
                    )
                    await asyncio.sleep(delay)

            if last_err is not None or data is None:
                raise last_err or Exception("Ollama request failed")

            # Handle different response formats
            response = None
            if isinstance(data, dict):
                if "message" in data and isinstance(data["message"], dict):
                    response = data["message"].get("content", "")
                elif "response" in data:
                    response = str(data.get("response", ""))

            if response:
                response = response.strip()
                # Cache successful response
                self.response_cache[cache_key] = response
                self._last_success_at = time.time()
                logger.info(f"✓ Response received ({len(response)} chars)")
                return response
            
            raise Exception("Empty response from Ollama")

        except Exception as e:
            # Log full exception details; some exception types stringify to empty.
            logger.error(
                f"❌ Ollama generation error: {e!r} (model={self.model}, host={self.host}, timeout={self.timeout}s, prompt_chars={len(prompt)})",
                exc_info=True,
            )
            raise Exception(f"AI generation failed: {str(e)}. Please ensure Ollama is running and the model is available.")
    
    async def generate_streaming(
        self,
        prompt: str,
        system: Optional[str] = None,
        temperature: float = 0.4,
        max_tokens: int = 1000
    ):
        """Generate response with streaming for better UX"""
        try:
            await self.ensure_model_pulled()
            
            health = await self.health_check()
            if not health["available"]:
                raise Exception(f"Ollama service not available: {health.get('error', 'Unknown error')}")

            messages: List[Dict[str, str]] = []
            if system:
                messages.append({"role": "system", "content": system})
            else:
                messages.append({
                    "role": "system",
                    "content": "You are a data analysis assistant. Provide clear, focused insights."
                })

            messages.append({"role": "user", "content": prompt})

            payload = {
                "model": self.model,
                "messages": messages,
                "options": {
                    "temperature": min(temperature, 0.3),
                    "num_predict": min(max_tokens, 1000),
                    "top_p": 0.85,
                    "top_k": 30,
                    "repeat_penalty": 1.05
                },
                "stream": True
            }

            url = f"{self.host}/api/chat"
            async with httpx.AsyncClient(timeout=self.timeout) as client:
                async with client.stream("POST", url, json=payload) as response:
                    response.raise_for_status()
                    async for line in response.aiter_lines():
                        if line:
                            try:
                                import json
                                data = json.loads(line)
                                if "message" in data and "content" in data["message"]:
                                    yield data["message"]["content"]
                            except:
                                pass

        except Exception as e:
            logger.error(f"Streaming error: {e!r}", exc_info=True)
            yield f"Error: {str(e)}"
    
    def clear_cache(self):
        """Clear response cache"""
        self.response_cache.clear()
        logger.info("✓ OLLAMA response cache cleared")


# Global instance
ollama_service = OllamaService()



