@echo off
title Clarivo Backend
color 0A

echo.
echo ========================================
echo         CLARIVO BACKEND
echo ========================================
echo.

REM Check if Ollama is running
echo Checking if Ollama service is running...
tasklist | findstr /I "ollama" >nul 2>&1
if errorlevel 1 (
    echo.
    echo ⚠️  WARNING: Ollama is not running!
    echo.
    echo To start Ollama, open a NEW terminal window and run:
    echo   START-OLLAMA.bat
    echo.
    echo Or use PowerShell:
    echo   powershell -ExecutionPolicy Bypass -File START-OLLAMA.ps1
    echo.
    echo Then come back to this window and press Enter to continue...
    pause
) else (
    echo ✅ Ollama is running
)

echo.
echo Starting Clarivo Backend Server...
cd /d "%~dp0backend"

echo Activating virtual environment...
call venv\Scripts\activate.bat

echo Starting FastAPI server...
echo Backend will be available at: http://localhost:8000
echo Press Ctrl+C to stop the server
echo.
python main.py

echo.
echo Backend server stopped.
pause