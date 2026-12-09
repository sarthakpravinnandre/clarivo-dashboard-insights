@echo off
title Clarivo Frontend
color 0A

echo.
echo ========================================
echo         CLARIVO FRONTEND
echo ========================================
echo.

echo Starting Clarivo Frontend...
cd /d "%~dp0frontend"

echo Installing/updating dependencies...
npm install

echo Starting development server...
npm start

echo.
echo Frontend server stopped.
pause