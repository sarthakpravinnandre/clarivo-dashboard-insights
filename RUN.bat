@echo off
title Launch Clarivo
color 0A

echo.
echo ========================================
echo         LAUNCHING CLARIVO
echo ========================================
echo.

cd frontend\dist

if exist "Clarivo 1.0.0.exe" (
    echo Starting Clarivo...
    start "" "Clarivo 1.0.0.exe"
    echo ✅ Clarivo launched!
) else (
    echo ❌ App not found! Run BUILD.bat first
    pause
)