@echo off
title Clarivo Complete System
color 0A

echo.
echo ========================================
echo      CLARIVO COMPLETE SYSTEM
echo ========================================
echo.

echo Starting complete Clarivo system...
echo - Backend: Executable (clarivo-backend.exe)
echo - Frontend: React + Electron Desktop App
echo.

cd frontend

echo Step 1: Installing/updating dependencies...
call npm install > nul 2>&1

echo.
echo Step 2: Starting React development server...
start "Clarivo React Server" cmd /c "npm start"

echo.
echo Step 3: Waiting for React server to be ready...
echo (This may take 30-60 seconds for first startup)
timeout /t 15 /nobreak > nul

echo.
echo Step 4: Starting Electron app with integrated backend...
echo The Electron app will:
echo - Start the backend executable automatically
echo - Connect to the React dev server
echo - Open the desktop application
echo.
npm run electron

echo.
echo Clarivo system stopped.
pause