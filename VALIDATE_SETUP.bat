@echo off
REM Clarivo Setup Validator
title Clarivo - Setup Validator

setlocal enabledelayedexpansion

color 0F
echo.
echo ========================================
echo    CLARIVO SETUP VALIDATOR
echo ========================================
echo.

set checks_passed=0
set checks_failed=0
set checks_warning=0

REM Check 1: Python Installation
echo [1/6] Checking Python installation...
python --version >nul 2>&1
if errorlevel 1 (
    echo ❌ Python not found
    set /a checks_failed+=1
) else (
    for /f "tokens=*" %%i in ('python --version') do set python_ver=%%i
    echo ✅ !python_ver!
    set /a checks_passed+=1
)
echo.

REM Check 2: Virtual Environment
echo [2/6] Checking virtual environment...
if exist "backend\venv\Scripts\python.exe" (
    echo ✅ Virtual environment exists
    set /a checks_passed+=1
) else (
    echo ⚠️  Virtual environment not found
    set /a checks_warning+=1
)
echo.

REM Check 3: Ollama Installation
echo [3/6] Checking Ollama installation...
ollama --version >nul 2>&1
if errorlevel 1 (
    echo ❌ Ollama not installed
    set /a checks_failed+=1
) else (
    for /f "tokens=*" %%i in ('ollama --version') do set ollama_ver=%%i
    echo ✅ !ollama_ver!
    set /a checks_passed+=1
)
echo.

REM Check 4: Ollama Process Status
echo [4/6] Checking Ollama process...
tasklist | findstr /I "ollama" >nul 2>&1
if errorlevel 1 (
    echo ⚠️  Ollama not currently running (will auto-start)
    set /a checks_warning+=1
) else (
    echo ✅ Ollama process is running
    set /a checks_passed+=1
)
echo.

REM Check 5: Port Availability
echo [5/6] Checking port availability...
netstat -ano | findstr ":8000 " >nul 2>&1
if errorlevel 1 (
    echo ✅ Port 8000 available (Backend)
    set /a checks_passed+=1
) else (
    echo ⚠️  Port 8000 already in use
    set /a checks_warning+=1
)

netstat -ano | findstr ":11434 " >nul 2>&1
if errorlevel 1 (
    echo ✅ Port 11434 available (Ollama)
    set /a checks_passed+=1
) else (
    echo ⚠️  Port 11434 already in use
    set /a checks_warning+=1
)
echo.

REM Check 6: Dependencies
echo [6/6] Checking Python dependencies...
python -c "import fastapi, pandas, httpx" >nul 2>&1
if errorlevel 1 (
    echo ⚠️  Some dependencies may be missing
    set /a checks_warning+=1
) else (
    echo ✅ Core dependencies installed
    set /a checks_passed+=1
)
echo.

echo ========================================
echo VALIDATION SUMMARY
echo ========================================
echo ✅ Passed:  !checks_passed!
echo ⚠️  Warning: !checks_warning!
echo ❌ Failed:  !checks_failed!
echo.

if !checks_failed! gtr 0 (
    color 0C
    echo SETUP INCOMPLETE - Please fix errors above
    echo.
) else if !checks_warning! gtr 0 (
    color 0E
    echo SETUP READY with warnings - Most features should work
    echo.
) else (
    color 0A
    echo SETUP COMPLETE - All checks passed!
    echo.
)

echo Next steps:
echo   1. Run: start-backend-with-ollama.bat
echo   2. Access: http://localhost:8000
echo   3. Upload your dataset: SIHbyAR.xlsx
echo.

echo Troubleshooting:
echo   - Run OLLAMA_TROUBLESHOOTING.bat for detailed diagnostics
echo   - See OLLAMA_STARTUP_FIXES.md for more information
echo.

pause
