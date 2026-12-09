@echo off
title Clarivo Production System
color 0A

echo.
echo ========================================
echo     CLARIVO PRODUCTION SYSTEM
echo ========================================
echo.

echo Building and starting Clarivo for production...
echo This will create a fully self-contained application.
echo.

cd frontend

echo Step 1: Installing dependencies...
call npm install

echo.
echo Step 2: Building React application...
echo (This may take 2-3 minutes)
call npm run build

if errorlevel 1 (
    echo ❌ React build failed!
    pause
    exit /b 1
)

echo.
echo Step 3: Starting Electron app with built React app...
echo The application will run completely offline with:
echo - Built React frontend
echo - Integrated backend executable
echo.
npm run electron

echo.
echo Clarivo production system stopped.
pause