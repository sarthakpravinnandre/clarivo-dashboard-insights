@echo off
echo ========================================
echo CLARIVO - COMPLETE REBUILD SCRIPT
echo ========================================

cd /d "C:\Users\Lenovo\OneDrive\Desktop\Clar\clarivo"

echo.
echo [1/6] Cleaning old builds...
if exist "frontend\dist" rmdir /s /q "frontend\dist"
if exist "frontend\dist-new" rmdir /s /q "frontend\dist-new"
if exist "frontend\build" rmdir /s /q "frontend\build"
if exist "backend\dist" rmdir /s /q "backend\dist"
if exist "backend\build" rmdir /s /q "backend\build"
if exist "Clarivo-APP\dist" rmdir /s /q "Clarivo-APP\dist"

echo.
echo [2/6] Building FastAPI Backend...
cd backend

REM Create virtual environment
if not exist ".venv" (
    python -m venv .venv
)

REM Activate virtual environment
call .venv\Scripts\activate.bat

REM Install dependencies
echo Installing backend dependencies...
pip install --upgrade pip
pip install fastapi uvicorn[standard] pyinstaller

REM Install project dependencies if requirements.txt exists
if exist requirements.txt (
    pip install -r requirements.txt
)

REM Build backend executable
echo Building backend executable...
pyinstaller --onefile --name clarivo-backend --distpath dist main.py

REM Check if backend exe was created
if not exist "dist\clarivo-backend.exe" (
    echo ERROR: Backend executable not created!
    pause
    exit /b 1
)

echo Backend built successfully: %cd%\dist\clarivo-backend.exe

REM Copy backend exe to frontend public folder
echo Copying backend to frontend...
if not exist "..\frontend\public\backend" mkdir "..\frontend\public\backend"
copy /y "dist\clarivo-backend.exe" "..\frontend\public\backend\clarivo-backend.exe"

REM Deactivate virtual environment
deactivate

cd ..

echo.
echo [3/6] Installing Frontend Dependencies...
cd frontend

REM Clean install
if exist node_modules rmdir /s /q node_modules
if exist package-lock.json del package-lock.json

npm install

echo.
echo [4/6] Building React App...
npm run build

REM Verify build folder exists
if not exist "build" (
    echo ERROR: React build failed!
    pause
    exit /b 1
)

echo.
echo [5/6] Copying backend to build folder...
if not exist "build\backend" mkdir "build\backend"
copy /y "public\backend\clarivo-backend.exe" "build\backend\clarivo-backend.exe"

echo.
echo [6/6] Building Electron App...
npm run electron-pack

echo.
echo ========================================
echo BUILD COMPLETE!
echo ========================================

REM Show where the final exe is located
if exist "dist\Clarivo Setup 1.0.0.exe" (
    echo Installer: %cd%\dist\Clarivo Setup 1.0.0.exe
)
if exist "dist\Clarivo 1.0.0.exe" (
    echo Portable: %cd%\dist\Clarivo 1.0.0.exe
)
if exist "dist\win-unpacked\Clarivo.exe" (
    echo Unpacked: %cd%\dist\win-unpacked\Clarivo.exe
    echo Backend should be at: %cd%\dist\win-unpacked\resources\backend\clarivo-backend.exe
)

echo.
echo Press any key to exit...
pause > nul
