# Clarivo Complete Rebuild Script
Write-Host "========================================" -ForegroundColor Green
Write-Host "CLARIVO - COMPLETE REBUILD SCRIPT" -ForegroundColor Green
Write-Host "========================================" -ForegroundColor Green

Set-Location "C:\Users\Lenovo\OneDrive\Desktop\Clar\clarivo"

Write-Host "`n[1/6] Cleaning old builds..." -ForegroundColor Yellow
if (Test-Path "frontend\dist") { Remove-Item "frontend\dist" -Recurse -Force }
if (Test-Path "frontend\dist-new") { Remove-Item "frontend\dist-new" -Recurse -Force }
if (Test-Path "frontend\build") { Remove-Item "frontend\build" -Recurse -Force }
if (Test-Path "backend\dist") { Remove-Item "backend\dist" -Recurse -Force }
if (Test-Path "backend\build") { Remove-Item "backend\build" -Recurse -Force }
if (Test-Path "Clarivo-APP\dist") { Remove-Item "Clarivo-APP\dist" -Recurse -Force }

Write-Host "`n[2/6] Building FastAPI Backend..." -ForegroundColor Yellow
Set-Location "backend"

# Create virtual environment
if (-not (Test-Path ".venv")) {
    python -m venv .venv
}

# Activate virtual environment
& ".venv\Scripts\Activate.ps1"

# Install dependencies
Write-Host "Installing backend dependencies..." -ForegroundColor Cyan
pip install --upgrade pip
pip install fastapi "uvicorn[standard]" pyinstaller

# Install project dependencies if requirements.txt exists
if (Test-Path "requirements.txt") {
    pip install -r requirements.txt
}

# Build backend executable
Write-Host "Building backend executable..." -ForegroundColor Cyan
pyinstaller --onefile --name clarivo-backend --distpath dist main.py

# Check if backend exe was created
if (-not (Test-Path "dist\clarivo-backend.exe")) {
    Write-Host "ERROR: Backend executable not created!" -ForegroundColor Red
    Read-Host "Press Enter to exit"
    exit 1
}

Write-Host "Backend built successfully: $PWD\dist\clarivo-backend.exe" -ForegroundColor Green

# Copy backend exe to frontend public folder
Write-Host "Copying backend to frontend..." -ForegroundColor Cyan
if (-not (Test-Path "..\frontend\public\backend")) { 
    New-Item -ItemType Directory -Path "..\frontend\public\backend" -Force 
}
Copy-Item "dist\clarivo-backend.exe" "..\frontend\public\backend\clarivo-backend.exe" -Force

# Deactivate virtual environment
deactivate

Set-Location ".."

Write-Host "`n[3/6] Installing Frontend Dependencies..." -ForegroundColor Yellow
Set-Location "frontend"

# Clean install
if (Test-Path "node_modules") { Remove-Item "node_modules" -Recurse -Force }
if (Test-Path "package-lock.json") { Remove-Item "package-lock.json" -Force }

npm install

Write-Host "`n[4/6] Building React App..." -ForegroundColor Yellow
npm run build

# Verify build folder exists
if (-not (Test-Path "build")) {
    Write-Host "ERROR: React build failed!" -ForegroundColor Red
    Read-Host "Press Enter to exit"
    exit 1
}

Write-Host "`n[5/6] Copying backend to build folder..." -ForegroundColor Yellow
if (-not (Test-Path "build\backend")) { 
    New-Item -ItemType Directory -Path "build\backend" -Force 
}
Copy-Item "public\backend\clarivo-backend.exe" "build\backend\clarivo-backend.exe" -Force

Write-Host "`n[6/6] Building Electron App..." -ForegroundColor Yellow
npm run electron-pack

Write-Host "`n========================================" -ForegroundColor Green
Write-Host "BUILD COMPLETE!" -ForegroundColor Green
Write-Host "========================================" -ForegroundColor Green

# Show where the final exe is located
if (Test-Path "dist\Clarivo Setup 1.0.0.exe") {
    Write-Host "Installer: $PWD\dist\Clarivo Setup 1.0.0.exe" -ForegroundColor Cyan
}
if (Test-Path "dist\Clarivo 1.0.0.exe") {
    Write-Host "Portable: $PWD\dist\Clarivo 1.0.0.exe" -ForegroundColor Cyan
}
if (Test-Path "dist\win-unpacked\Clarivo.exe") {
    Write-Host "Unpacked: $PWD\dist\win-unpacked\Clarivo.exe" -ForegroundColor Cyan
    Write-Host "Backend should be at: $PWD\dist\win-unpacked\resources\backend\clarivo-backend.exe" -ForegroundColor Cyan
}

Write-Host "`nPress Enter to exit..." -ForegroundColor Yellow
Read-Host
