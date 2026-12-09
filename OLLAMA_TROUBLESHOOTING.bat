@echo off
REM Ollama Troubleshooting Script for Clarivo
title Clarivo - Ollama Troubleshooting

setlocal enabledelayedexpansion

echo.
echo ========================================
echo  CLARIVO - OLLAMA TROUBLESHOOTING
echo ========================================
echo.

REM Step 1: Check if Ollama is installed
echo [STEP 1] Checking Ollama installation...
ollama --version >nul 2>&1
if errorlevel 1 (
    echo ❌ Ollama is NOT installed
    echo.
    echo To install Ollama:
    echo 1. Visit: https://ollama.ai/download
    echo 2. Download the Windows installer
    echo 3. Run the installer and follow instructions
    echo 4. Restart your terminal/command prompt
    echo.
    pause
    exit /b 1
) else (
    echo ✅ Ollama is installed
    ollama --version
)

echo.

REM Step 2: Check if Ollama process is already running
echo [STEP 2] Checking if Ollama is already running...
tasklist | findstr /I "ollama" >nul 2>&1
if errorlevel 1 (
    echo ⚠️ Ollama process is not currently running
) else (
    echo ✅ Ollama process is running
    tasklist | findstr /I "ollama"
)

echo.

REM Step 3: Try to connect to Ollama server
echo [STEP 3] Testing connection to Ollama server...
echo Attempting to reach http://localhost:11434...
for /f "delims=" %%A in ('curl -s http://localhost:11434/api/version 2^>nul') do (
    set response=%%A
)
if defined response (
    echo ✅ Successfully connected to Ollama server
    echo Response: !response!
) else (
    echo ❌ Could not connect to Ollama server
    echo Make sure Ollama is running: ollama serve
)

echo.

REM Step 4: List available models
echo [STEP 4] Checking available models...
curl -s http://localhost:11434/api/tags 2>nul | findstr /I "name" >nul 2>&1
if errorlevel 1 (
    echo ⚠️ Could not retrieve model list
    echo Make sure Ollama is running
) else (
    echo ✅ Models available in Ollama
    echo Fetching model list...
    curl -s http://localhost:11434/api/tags
)

echo.

REM Step 5: Recommended next steps
echo [STEP 5] Recommended actions:
echo.
echo If Ollama is not running, start it with:
echo   ollama serve
echo.
echo If models are not available, pull the recommended model:
echo   ollama pull llama3.2:1b
echo.
echo After completing the above, run the Clarivo backend:
echo   cd clarivo\backend
echo   python main.py
echo.

pause
