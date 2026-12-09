#!/usr/bin/env python3
"""
Clarivo Ollama Diagnostic Script
Helps identify and resolve Ollama startup issues
"""
import subprocess
import sys
import platform
import time
import asyncio
import logging
from pathlib import Path

logging.basicConfig(level=logging.INFO, format='%(levelname)s: %(message)s')
logger = logging.getLogger(__name__)


class OllamaDiagnostic:
    def __init__(self):
        self.system = platform.system()
        self.results = {}
    
    def check_ollama_installed(self):
        """Check if Ollama is installed"""
        logger.info("Checking Ollama installation...")
        try:
            result = subprocess.run(
                ["ollama", "--version"],
                capture_output=True,
                timeout=5,
                text=True
            )
            if result.returncode == 0:
                logger.info(f"✅ Ollama is installed: {result.stdout.strip()}")
                self.results['ollama_installed'] = True
                return True
            else:
                logger.error(f"❌ Ollama command failed: {result.stderr}")
                self.results['ollama_installed'] = False
                return False
        except FileNotFoundError:
            logger.error("❌ Ollama is not installed")
            logger.error("   Install from: https://ollama.ai/download")
            self.results['ollama_installed'] = False
            return False
        except Exception as e:
            logger.error(f"❌ Error checking Ollama: {e}")
            self.results['ollama_installed'] = False
            return False
    
    def check_ollama_running(self):
        """Check if Ollama process is running"""
        logger.info("Checking if Ollama is running...")
        try:
            if self.system == "Windows":
                result = subprocess.run(
                    ["tasklist", "/FI", "IMAGENAME eq ollama.exe"],
                    capture_output=True,
                    text=True
                )
                running = "ollama.exe" in result.stdout
            else:
                result = subprocess.run(
                    ["pgrep", "-f", "ollama serve"],
                    capture_output=True,
                    text=True
                )
                running = result.returncode == 0
            
            if running:
                logger.info("✅ Ollama process is running")
                self.results['ollama_running'] = True
                return True
            else:
                logger.warning("⚠️  Ollama process is not running")
                self.results['ollama_running'] = False
                return False
        except Exception as e:
            logger.error(f"❌ Error checking process: {e}")
            self.results['ollama_running'] = False
            return False
    
    def check_ollama_service(self):
        """Check if Ollama service is responding"""
        logger.info("Testing Ollama service connection...")
        try:
            import httpx
            
            async def test_connection():
                try:
                    async with httpx.AsyncClient(timeout=5) as client:
                        response = await client.get("http://localhost:11434/api/version")
                        if response.status_code == 200:
                            return True, response.json()
                except Exception as e:
                    return False, str(e)
            
            loop = asyncio.new_event_loop()
            asyncio.set_event_loop(loop)
            success, result = loop.run_until_complete(test_connection())
            loop.close()
            
            if success:
                logger.info(f"✅ Ollama service responding: {result}")
                self.results['ollama_responding'] = True
                return True
            else:
                logger.error(f"❌ Ollama service not responding: {result}")
                self.results['ollama_responding'] = False
                return False
        except ImportError:
            logger.warning("⚠️  httpx not installed, skipping connection test")
            self.results['ollama_responding'] = None
            return None
        except Exception as e:
            logger.error(f"❌ Connection test error: {e}")
            self.results['ollama_responding'] = False
            return False
    
    def check_models(self):
        """Check available models"""
        logger.info("Checking available models...")
        try:
            import httpx
            
            async def get_models():
                try:
                    async with httpx.AsyncClient(timeout=5) as client:
                        response = await client.get("http://localhost:11434/api/tags")
                        if response.status_code == 200:
                            data = response.json()
                            return data.get("models", [])
                except:
                    return None
            
            loop = asyncio.new_event_loop()
            asyncio.set_event_loop(loop)
            models = loop.run_until_complete(get_models())
            loop.close()
            
            if models is not None:
                if models:
                    logger.info(f"✅ Found {len(models)} model(s):")
                    for model in models:
                        logger.info(f"   - {model.get('name', 'unknown')}")
                    self.results['models_available'] = True
                else:
                    logger.warning("⚠️  No models found. Pull a model with:")
                    logger.warning("   ollama pull llama3.2:1b")
                    self.results['models_available'] = False
                return models
            else:
                logger.error("❌ Could not retrieve model list")
                self.results['models_available'] = False
                return None
        except ImportError:
            logger.warning("⚠️  httpx not installed, skipping model check")
            self.results['models_available'] = None
            return None
        except Exception as e:
            logger.error(f"❌ Error checking models: {e}")
            self.results['models_available'] = False
            return None
    
    def run_diagnostics(self):
        """Run all diagnostic checks"""
        logger.info("=" * 50)
        logger.info("CLARIVO OLLAMA DIAGNOSTIC")
        logger.info("=" * 50)
        logger.info(f"System: {self.system}")
        logger.info("")
        
        self.check_ollama_installed()
        
        if self.results.get('ollama_installed'):
            self.check_ollama_running()
            if self.results.get('ollama_running'):
                self.check_ollama_service()
                if self.results.get('ollama_responding'):
                    self.check_models()
        
        logger.info("")
        logger.info("=" * 50)
        logger.info("RECOMMENDATIONS")
        logger.info("=" * 50)
        
        if not self.results.get('ollama_installed'):
            logger.info("1. Install Ollama from https://ollama.ai/download")
        elif not self.results.get('ollama_running'):
            logger.info("1. Start Ollama with: ollama serve")
        elif not self.results.get('ollama_responding'):
            logger.info("1. Check if Ollama service is accessible")
            logger.info("2. Verify firewall settings")
        elif not self.results.get('models_available'):
            logger.info("1. Pull the required model: ollama pull llama3.2:1b")
        else:
            logger.info("✅ Everything looks good! Clarivo should work normally.")
        
        logger.info("")
        logger.info("For more help, see: OLLAMA_TROUBLESHOOTING.bat")


if __name__ == "__main__":
    diagnostic = OllamaDiagnostic()
    diagnostic.run_diagnostics()
