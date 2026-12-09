@echo off
title Build Clarivo App
color 0A

echo.
echo ========================================
echo         BUILDING CLARIVO APP
echo ========================================
echo.

echo Step 1: Building backend...
cd backend
if not exist "venv" python -m venv venv
call venv\Scripts\activate.bat
pip install -r requirements.txt --quiet
pyinstaller clarivo-backend.spec --clean --noconfirm --log-level WARN

echo Step 2: Copying backend to frontend...
if not exist "..\frontend\public\backend" mkdir "..\frontend\public\backend"
copy "dist\clarivo-backend.exe" "..\frontend\public\backend\" /Y >nul

echo Step 3: Building frontend...
cd ..\frontend
call npm install --silent
call npm run build --silent

echo Step 4: Creating Windows app...
call npx electron-builder --win --x64 --publish never

echo Step 5: Copying data folder...
xcopy "..\..\data" "frontend\dist\data\" /E /I /Y >nul

echo.
echo ========================================
echo           BUILD COMPLETE!
echo ========================================
echo.
if exist "dist\Clarivo 1.0.0.exe" (
    echo ✅ SUCCESS! App created in frontend\dist\
    dir dist\*.exe
) else (
    echo ❌ Build failed - check errors above
)
echo.
pause