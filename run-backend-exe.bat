@echo off
title Clarivo Backend (Executable)
color 0A

echo.
echo ========================================
echo    CLARIVO BACKEND (EXECUTABLE)
echo ========================================
echo.

echo Starting Clarivo Backend from executable...
echo Backend will be available at: http://localhost:8000
echo Press Ctrl+C to stop the server
echo.

cd /d "%~dp0backend"

echo Current directory: %CD%
echo.

dist\clarivo-backend.exe

echo.
echo Backend server stopped.
pause