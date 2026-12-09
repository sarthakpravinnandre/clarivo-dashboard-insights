@echo off
REM Start Ollama in a new persistent window
title Ollama Service
color 0A

echo.
echo ========================================
echo     OLLAMA SERVICE
echo ========================================
echo.

echo Checking Ollama installation...
ollama --version
if errorlevel 1 (
    echo ERROR: Ollama is not installed!
    echo Visit: https://ollama.ai/download
    pause
    exit /b 1
)

echo.
echo Starting Ollama service...
echo This window will stay open to keep Ollama running
echo.

ollama serve

echo.
echo Ollama service stopped.
pause
