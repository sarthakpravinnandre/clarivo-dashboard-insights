@echo off
title Clarivo Launcher
color 0A

echo.
echo ========================================
echo        CLARIVO APPLICATION
echo ========================================
echo.

echo Choose how to start Clarivo:
echo.
echo 1. Complete System (React Dev + Electron + Backend Executable)
echo 2. Production Mode (Built React + Electron + Backend Executable)  
echo 3. Electron Only (Simple UI + Backend Executable)
echo.
set /p choice="Enter your choice (1-3): "

if "%choice%"=="1" (
    echo.
    echo Starting complete development system...
    call start-clarivo-complete.bat
) else if "%choice%"=="2" (
    echo.
    echo Starting production system...
    call start-clarivo-production.bat
) else if "%choice%"=="3" (
    echo.
    echo Starting Electron app only...
    call start-clarivo-electron.bat
) else (
    echo.
    echo Invalid choice. Starting default Electron app...
    call start-clarivo-electron.bat
)

echo.
echo Application closed.
pause

