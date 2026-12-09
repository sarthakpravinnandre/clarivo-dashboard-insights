@echo off
echo ========================================
echo CLARIVO - DEBUG MODE
echo ========================================

cd /d "C:\Users\Lenovo\OneDrive\Desktop\Clar\clarivo\frontend"

echo Starting Clarivo in debug mode...
echo This will show console output to help diagnose backend issues.
echo.

REM Check if the built app exists
if exist "dist\win-unpacked\Clarivo.exe" (
    echo Running from: %cd%\dist\win-unpacked\Clarivo.exe
    echo Backend should be at: %cd%\dist\win-unpacked\resources\backend\clarivo-backend.exe
    echo.
    
    REM Check if backend exists
    if exist "dist\win-unpacked\resources\backend\clarivo-backend.exe" (
        echo ✓ Backend executable found
    ) else (
        echo ✗ Backend executable NOT found!
        echo You need to run REBUILD-APP.bat first
        pause
        exit /b 1
    )
    
    echo.
    echo Starting app with console output...
    echo Watch for backend startup messages below:
    echo ----------------------------------------
    
    REM Start the app and keep console open
    "dist\win-unpacked\Clarivo.exe"
    
) else (
    echo App not built yet. Run REBUILD-APP.bat first.
    pause
    exit /b 1
)

echo.
echo App closed. Press any key to exit...
pause > nul
