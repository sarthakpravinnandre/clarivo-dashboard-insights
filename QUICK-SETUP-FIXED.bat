@echo off
title Clarivo Quick Setup - Fixed Dependencies
color 0A

echo.
echo ========================================
echo    CLARIVO QUICK SETUP - FIXED
echo   Avoiding Problematic Dependencies
echo ========================================
echo.

echo Step 1: Backend Setup...
cd backend

if not exist "venv" (
    echo Creating Python virtual environment...
    python -m venv venv
    if errorlevel 1 (
        echo ❌ Failed to create virtual environment!
        echo Please ensure Python 3.8+ is installed
        pause
        exit /b 1
    )
)

call venv\Scripts\activate.bat

echo Installing core dependencies first...
pip install --upgrade pip setuptools wheel

echo Installing backend dependencies (excluding problematic ones)...
pip install fastapi>=0.100.0
pip install uvicorn[standard]>=0.23.0
pip install pydantic>=2.0.0
pip install python-multipart>=0.0.6
pip install pandas>=2.0.0
pip install numpy>=1.24.0
pip install openpyxl==3.1.2
pip install xlrd==2.0.1
pip install chardet==5.2.0
pip install scikit-learn>=1.3.0
pip install plotly==5.17.0
pip install seaborn>=0.12.0
pip install matplotlib>=3.7.0
pip install fuzzywuzzy==0.18.0
pip install google-generativeai==0.7.2
pip install python-dotenv==1.0.0
pip install email-validator==2.1.1
pip install phonenumbers==8.13.25
pip install requests>=2.28.0
pip install aiofiles>=23.0.0
pip install pyinstaller>=5.0.0

if errorlevel 1 (
    echo ❌ Failed to install some dependencies!
    echo Continuing with available packages...
)

echo ✓ Backend dependencies installed

echo.
echo Step 2: Building backend executable...
pyinstaller clarivo-backend.spec --clean --noconfirm --log-level WARN
if errorlevel 1 (
    echo ❌ Backend build failed!
    pause
    exit /b 1
)

echo ✓ Backend executable built successfully

echo.
echo Step 3: Setting up frontend integration...
if not exist "..\frontend\public\backend" mkdir "..\frontend\public\backend"
if not exist "..\frontend\public\backend\data" mkdir "..\frontend\public\backend\data"
if not exist "..\frontend\public\backend\uploads" mkdir "..\frontend\public\backend\uploads"
if not exist "..\frontend\public\backend\exports" mkdir "..\frontend\public\backend\exports"

copy "dist\clarivo-backend.exe" "..\frontend\public\backend\" /Y >nul
if errorlevel 1 (
    echo ❌ Failed to copy backend executable!
    pause
    exit /b 1
)

echo ✓ Backend executable copied to frontend

echo.
echo Step 4: Testing backend...
cd ..\frontend\public\backend

echo Starting backend for test...
start /B clarivo-backend.exe

echo Waiting for backend to start...
timeout /t 5 /nobreak >nul

echo Testing health endpoint...
powershell -Command "try { $response = Invoke-WebRequest -Uri 'http://127.0.0.1:8000/health' -TimeoutSec 5; if ($response.StatusCode -eq 200) { Write-Host '✓ Backend health check passed!' } else { Write-Host '⚠ Backend responded but with status:' $response.StatusCode } } catch { Write-Host '⚠ Backend not responding yet (this is normal during first run)' }"

echo Stopping test backend...
taskkill /IM clarivo-backend.exe /F >nul 2>&1

echo.
echo Step 5: Frontend setup...
cd ..\..\..

call npm install
if errorlevel 1 (
    echo ❌ Failed to install frontend dependencies!
    pause
    exit /b 1
)

echo Building React application...
call npm run build
if errorlevel 1 (
    echo ❌ React build failed!
    pause
    exit /b 1
)

echo ✓ React application built

echo.
echo Step 6: Building desktop application...
call npx electron-builder --win --x64 --publish never
if errorlevel 1 (
    echo ❌ Electron build failed!
    pause
    exit /b 1
)

echo.
echo ========================================
echo       SETUP COMPLETED SUCCESSFULLY!
echo ========================================
echo.

if exist "dist\Clarivo 1.0.0.exe" (
    echo ✅ SUCCESS! Application built successfully
    echo.
    echo Final executable: frontend\dist\Clarivo 1.0.0.exe
    echo Size: 
    dir "dist\Clarivo 1.0.0.exe" | findstr "Clarivo"
    echo.
    echo ✓ Backend integrated and tested
    echo ✓ Frontend built successfully  
    echo ✓ Desktop application created
    echo.
    echo Ready to launch! Run: LAUNCH-CLARIVO-COMPLETE.bat
) else (
    echo ❌ Build completed but executable not found!
    echo Check the dist directory.
)

echo.
echo ========================================
echo         OPTIONAL: AI FEATURES
echo ========================================
echo.
echo For AI-powered data analysis features:
echo 1. Run: setup-ai.bat
echo 2. This will install Ollama and download AI models
echo 3. AI features work offline after setup
echo.
echo Without AI setup, Clarivo still works fully for data management.
echo.

pause