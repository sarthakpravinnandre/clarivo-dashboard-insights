@echo off
title Clarivo Electron App
color 0A

echo.
echo ========================================
echo       CLARIVO ELECTRON APP
echo ========================================
echo.

echo Starting Clarivo Electron application...
echo This will start:
echo - Backend executable automatically
echo - Electron desktop application
echo.

cd frontend

echo Installing/updating dependencies...
call npm install

echo.
echo Starting Electron application...
call npm run electron

echo.
echo Clarivo application closed.
pause