@echo off
title Clarivo Backend with Ollama
color 0A

setlocal enabledelayedexpansion

echo.
echo ========================================
echo    CLARIVO BACKEND + OLLAMA STARTUP
echo ========================================
echo.

REM Check if Ollama is installed
echo [Step 1/3] Checking Ollama installation...
ollama --version >nul 2>&1
if errorlevel 1 (
    echo ❌ Ollama is not installed!
    echo.
    echo Please install Ollama from: https://ollama.ai/download
    echo After installation, run this script again.
    echo.
    pause
    exit /b 1
)
echo ✅ Ollama is installed
echo.

REM Check if Ollama is already running
echo [Step 2/3] Checking if Ollama is running...
tasklist | findstr /I "ollama" >nul 2>&1
if errorlevel 1 (
    echo Starting Ollama service...
    start /MIN "Ollama Server" cmd /k "ollama serve"
    
    REM Wait for Ollama to start
    echo Waiting for Ollama to be ready...
    timeout /t 3 /nobreak >nul
    
    REM Verify Ollama started
    for /L %%i in (1,1,30) do (
        curl -s http://localhost:11434/api/version >nul 2>&1
        if errorlevel 1 (
            if %%i lss 30 (
                timeout /t 1 /nobreak >nul
            ) else (
                echo ❌ Ollama failed to start after 30 seconds
                echo Please check: logs/ollama_startup.log
                pause
                exit /b 1
            )
        ) else (
            echo ✅ Ollama is ready
            goto ollama_ready
        )
    )
) else (
    echo ✅ Ollama is already running
)

:ollama_ready
echo.
echo [Step 3/3] Starting Clarivo Backend...
cd /d "%~dp0backend"

echo Activating virtual environment...
call venv\Scripts\activate.bat 2>nul
if errorlevel 1 (
    echo ⚠️ Virtual environment not found, attempting to use global Python...
)

echo.
echo ✅ Backend starting on http://localhost:8000
echo ✅ Ollama service at http://localhost:11434
echo.
echo To view Ollama startup logs: cat logs/ollama_startup.log
echo.
echo Press Ctrl+C to stop the backend (Ollama will continue running)
echo.

python main.py

echo.
echo Backend server stopped.
pause
