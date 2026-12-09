@echo off
REM Clarivo Quick Start Guide with Current Status
title Clarivo - Quick Start

setlocal enabledelayedexpansion

echo.
echo ========================================
echo       CLARIVO - QUICK START
echo ========================================
echo.

echo Dataset Information:
echo   - Dataset: SIHbyAR.xlsx
echo   - Rows: 104
echo   - Columns: 4 (PS Number, Problem Title, Difficulty, Chance of Selection)
echo.

echo Current Status:
echo   ✅ Backend supports XLSX files
echo   ✅ Dataset service handles Excel files
echo   ⚠️ AI Service currently unavailable (Ollama issue)
echo.

echo Troubleshooting Steps:
echo.
echo 1. START OLLAMA SERVICE
echo    - Method A: Automatic (via backend startup)
echo      Run: start-backend-with-ollama.bat
echo.
echo    - Method B: Manual
echo      Open a new terminal and run:
echo        ollama serve
echo.

echo 2. DIAGNOSE OLLAMA ISSUES
echo    Run the troubleshooting script:
echo      OLLAMA_TROUBLESHOOTING.bat
echo.

echo 3. PULL REQUIRED MODEL
echo    If Ollama starts but model is missing:
echo      ollama pull llama3.2:1b
echo.

echo 4. START CLARIVO BACKEND
echo    Once Ollama is running, start the backend:
echo      start-backend.bat
echo.
echo    Or use the combined starter:
echo      start-backend-with-ollama.bat
echo.

echo 5. ACCESS CLARIVO
echo    - Backend API: http://localhost:8000
echo    - API Docs: http://localhost:8000/api/v1/docs
echo    - Ollama Service: http://localhost:11434/api/tags
echo.

echo Your SIHbyAR.xlsx dataset:
echo   ✅ Will be automatically handled by the backend
echo   ✅ Can be uploaded via the UI
echo   ✅ 104 rows of problem data will load correctly
echo   ✅ AI features will work once Ollama is running
echo.

pause
