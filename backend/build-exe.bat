@echo off
title Clarivo Backend Builder
color 0A

echo.
echo ========================================
echo      CLARIVO BACKEND EXE BUILDER
echo ========================================
echo.

echo Activating virtual environment...
call venv\Scripts\activate.bat

echo.
echo Building executable with PyInstaller...
echo This may take several minutes...
echo.

pyinstaller clarivo-backend.spec --clean --noconfirm

if errorlevel 1 (
    echo.
    echo ❌ Build failed! Check the errors above.
    pause
    exit /b 1
)

echo.
echo ========================================
echo         BUILD COMPLETED!
echo ========================================
echo.
echo The executable has been created at:
echo dist\clarivo-backend.exe
echo.
echo You can now run the backend without Python installed!
echo.
pause