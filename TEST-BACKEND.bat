@echo off
echo ========================================
echo TESTING BACKEND BEFORE BUILDING
echo ========================================

cd /d "C:\Users\Lenovo\OneDrive\Desktop\Clar\clarivo\backend"

REM Test if backend exe exists
if not exist "dist\clarivo-backend.exe" (
    echo Backend exe not found. Run REBUILD-APP.bat first.
    pause
    exit /b 1
)

echo Starting backend for testing...
start /b "Backend Test" "dist\clarivo-backend.exe"

echo Waiting for backend to start...
timeout /t 5 /nobreak > nul

echo Testing backend endpoints...
curl -s http://127.0.0.1:8000/health
echo.
curl -s http://127.0.0.1:8000/
echo.

echo.
echo If you see JSON responses above, the backend is working!
echo Press any key to stop the backend and continue...
pause > nul

REM Kill the backend process
taskkill /f /im clarivo-backend.exe > nul 2>&1

echo Backend test complete.
