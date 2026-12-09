@echo off
title Clarivo Simple Build - No Compilation Required
color 0A

echo.
echo ========================================
echo      CLARIVO SIMPLE BUILD
echo   No Visual Studio Required!
echo ========================================
echo.

echo Step 1: Backend setup with minimal dependencies...
cd backend

if not exist "venv" (
    echo Creating virtual environment...
    python -m venv venv
    if errorlevel 1 (
        echo ❌ Python not found! Please install Python 3.8+
        pause
        exit /b 1
    )
)

call venv\Scripts\activate.bat

echo Installing minimal dependencies...
pip install -r requirements-minimal.txt --no-cache-dir
if errorlevel 1 (
    echo ❌ Failed to install dependencies!
    pause
    exit /b 1
)

echo ✓ Dependencies installed successfully

echo.
echo Step 2: Building backend executable...
pyinstaller clarivo-backend.spec --clean --noconfirm
if errorlevel 1 (
    echo ❌ Backend build failed!
    pause
    exit /b 1
)

echo ✓ Backend built successfully

echo.
echo Step 3: Copying to frontend...
if not exist "..\frontend\public\backend" mkdir "..\frontend\public\backend"
copy "dist\clarivo-backend.exe" "..\frontend\public\backend\" /Y
echo ✓ Backend copied to frontend

echo.
echo Step 4: Frontend build...
cd ..\frontend

call npm install --silent
if errorlevel 1 (
    echo ❌ Frontend dependencies failed!
    pause
    exit /b 1
)

call npm run build --silent
if errorlevel 1 (
    echo ❌ Frontend build failed!
    pause
    exit /b 1
)

echo ✓ Frontend built successfully

echo.
echo Step 5: Creating desktop app...
call npx electron-builder --win --x64
if errorlevel 1 (
    echo ❌ Desktop app build failed!
    pause
    exit /b 1
)

echo.
echo ========================================
echo        BUILD COMPLETED!
echo ========================================
echo.

if exist "dist\Clarivo 1.0.0.exe" (
    echo ✅ SUCCESS! 
    echo.
    echo Your app is ready: frontend\dist\Clarivo 1.0.0.exe
    echo.
    echo To launch: LAUNCH-CLARIVO-COMPLETE.bat
) else (
    echo ❌ Something went wrong. Check the output above.
)

echo.
pause