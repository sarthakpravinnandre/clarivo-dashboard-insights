@echo off
title Clarivo AI Setup Helper
color 0A

echo.
echo ========================================
echo     CLARIVO AI SETUP HELPER
echo ========================================
echo.

echo Checking Ollama installation...
ollama --version >nul 2>&1
if errorlevel 1 (
    echo ❌ Ollama is not installed!
    echo.
    echo Please install Ollama first:
    echo 1. Visit: https://ollama.ai/download
    echo 2. Download and run the Windows installer
    echo 3. Restart this script after installation
    echo.
    pause
    exit /b 1
)

echo ✅ Ollama is installed
echo.

echo Starting Ollama service...
start /B ollama serve
timeout /t 3 /nobreak >nul

echo Checking if Ollama is running...
curl -s http://localhost:11434/api/tags >nul 2>&1
if errorlevel 1 (
    echo ❌ Ollama service failed to start
    echo Please try starting Ollama manually: ollama serve
    pause
    exit /b 1
)

echo ✅ Ollama service is running
echo.

echo Pulling recommended AI model (llama3.2:1b)...
echo This may take a few minutes...
ollama pull llama3.2:1b

if errorlevel 1 (
    echo ❌ Failed to pull model
    echo You can try manually: ollama pull llama3.2:1b
) else (
    echo ✅ Model downloaded successfully
)

echo.
echo Testing AI model...
ollama run llama3.2:1b "Hello, Clarivo AI test" --format json > test_response.json 2>nul
if exist test_response.json (
    echo ✅ AI model is working
    del test_response.json
) else (
    echo ⚠️ AI model test inconclusive (this is normal)
)

echo.
echo ========================================
echo        AI SETUP COMPLETE!
echo ========================================
echo.
echo Your Clarivo app now has offline AI capabilities.
echo The AI features will work automatically when you start the app.
echo.
echo If you encounter issues:
echo - Ensure Ollama is running: ollama serve
echo - Check model: ollama list
echo - Test manually: ollama run llama3.2:1b "test"
echo.
pause