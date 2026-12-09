#!/usr/bin/env python3
"""Quick test to verify Ollama auto-start works"""
import shutil
import asyncio
import sys
import os
import pytest

# Add backend to path
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))


pytestmark = pytest.mark.asyncio


async def test_ollama_auto_start():
    if shutil.which("ollama") is None:
        pytest.skip("Ollama binary not found on PATH")

    from app.services.ollama_service import ollama_service
    
    print("Testing Ollama auto-start...")
    print()
    
    result = await ollama_service.start_ollama_server()
    
    print()
    if result:
        print("✅ SUCCESS: Ollama auto-started successfully!")
        
        # Test health check
        health = await ollama_service.health_check()
        print(f"   Version: {health.get('version')}")
        print(f"   Models available: {health.get('models_count')}")
        return True
    else:
        print("❌ FAILED: Could not auto-start Ollama")
        return False

if __name__ == "__main__":
    result = asyncio.run(test_ollama_auto_start())
    sys.exit(0 if result else 1)
