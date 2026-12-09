# CLARIVO BUILD AND PACKAGE SCRIPT
# This script builds the Clarivo desktop application with integrated backend
# and packages it for distribution to the Downloads folder

Write-Host "========================================" -ForegroundColor Cyan
Write-Host "CLARIVO APPLICATION BUILD SYSTEM" -ForegroundColor Cyan
Write-Host "========================================" -ForegroundColor Cyan
Write-Host ""

# Paths
$rootDir = "d:\Clar"
$clarvoDir = "$rootDir\clarivo"
$backendDir = "$clarvoDir\backend"
$frontendDir = "$clarvoDir\frontend"
$defaultDownloadsDir = [System.IO.Path]::Combine($env:USERPROFILE, "Downloads")
$downloadsDir = if ($env:CLARIVO_OUTPUT_DIR -and $env:CLARIVO_OUTPUT_DIR.Trim().Length -gt 0) { $env:CLARIVO_OUTPUT_DIR } else { $defaultDownloadsDir }
$backendExe = "$backendDir\dist\clarivo-backend.exe"
$backendPublicDir = "$frontendDir\public\backend"
$distOutputDir = "$frontendDir\dist"

Write-Host "Configuration:" -ForegroundColor Cyan
Write-Host "  Root Directory: $rootDir"
Write-Host "  Frontend: $frontendDir"
Write-Host "  Backend: $backendDir"
Write-Host "  Output: $downloadsDir"
Write-Host ""

function Invoke-Cmd([string]$commandLine) {
    # Run via cmd.exe so stderr output doesn't become a PowerShell error record.
    # Returns a hashtable with Output (string[]) and ExitCode (int).
    $output = cmd /c "$commandLine 2>&1"
    return @{ Output = $output; ExitCode = $LASTEXITCODE }
}

# Step 1: Check if backend executable exists
Write-Host "Step 1: Verifying backend executable..." -ForegroundColor Cyan
if (!(Test-Path $backendExe)) {
    Write-Host "ERROR: Backend executable not found at: $backendExe" -ForegroundColor Red
    Write-Host "Please build the backend first using: python -m PyInstaller clarivo-backend.spec" -ForegroundColor Yellow
    exit 1
}
$backendSize = [math]::Round((Get-Item $backendExe).Length/1MB, 2)
Write-Host "Backend executable found ($backendSize MB)" -ForegroundColor Green
Write-Host ""

# Step 2: Copy backend to frontend public folder
Write-Host "Step 2: Copying backend to frontend..." -ForegroundColor Cyan
if (!(Test-Path $backendPublicDir)) {
    New-Item -ItemType Directory -Path $backendPublicDir -Force | Out-Null
}

# Prefer the onedir bundle (faster startup and includes required package metadata like duckdb dist-info)
$backendOneDir = Join-Path $backendDir "dist\clarivo-backend"
$frontendBackendOneDir = Join-Path $backendPublicDir "clarivo-backend"

if (Test-Path $backendOneDir) {
    if (Test-Path $frontendBackendOneDir) {
        Remove-Item $frontendBackendOneDir -Recurse -Force
    }
    Copy-Item $backendOneDir $frontendBackendOneDir -Recurse -Force
    Write-Host "Backend onedir bundle copied successfully" -ForegroundColor Green
} else {
    Write-Host "WARNING: Backend onedir bundle not found at: $backendOneDir" -ForegroundColor Yellow
}

# Also copy the onefile exe as a fallback/debug artifact
Copy-Item $backendExe "$backendPublicDir\clarivo-backend.exe" -Force
Write-Host "Backend copied successfully" -ForegroundColor Green
Write-Host ""

# Step 3: Kill any existing Node/Electron processes
Write-Host "Step 3: Cleaning up existing processes..." -ForegroundColor Cyan
function Invoke-TaskKillBestEffort([string]$imageName) {
    try {
        # Use cmd.exe to fully suppress stderr/stdout and avoid PowerShell surfacing NativeCommandError.
        cmd /c "taskkill /IM $imageName /F >nul 2>nul" | Out-Null
    } catch {
        # Best-effort only
    }
}

Invoke-TaskKillBestEffort "node.exe"
Invoke-TaskKillBestEffort "electron.exe"
Invoke-TaskKillBestEffort "npm.exe"
Invoke-TaskKillBestEffort "clarivo-backend.exe"
Start-Sleep -Seconds 2
Write-Host "Processes cleaned up" -ForegroundColor Green
Write-Host ""

# Step 4: Install npm dependencies
Write-Host "Step 4: Installing npm dependencies..." -ForegroundColor Cyan
Push-Location $frontendDir
$r = Invoke-Cmd "npm install"
foreach ($line in $r.Output) {
    if ($line -match "added|packages|up to date|audited|funding") { Write-Host $line }
}
if ($r.ExitCode -ne 0) {
    Write-Host "WARNING: npm install had issues (exit $($r.ExitCode)), continuing anyway..." -ForegroundColor Yellow
}
Pop-Location
Write-Host "Dependencies installed" -ForegroundColor Green
Write-Host ""

# Step 5: Build React app
Write-Host "Step 5: Building React application..." -ForegroundColor Cyan
Push-Location $frontendDir
Write-Host "Running: npm run build" -ForegroundColor Yellow
$r = Invoke-Cmd "npm run build"
foreach ($line in $r.Output) {
    if ($line -match "compiled|warning|error|Build|baseline-browser-mapping") { Write-Host $line }
}
if ($r.ExitCode -ne 0) {
    Write-Host "ERROR: React build failed!" -ForegroundColor Red
    Pop-Location
    exit 1
}
Pop-Location
Write-Host "React build completed" -ForegroundColor Green
Write-Host ""

# Step 6: Verify build output
Write-Host "Step 6: Verifying build output..." -ForegroundColor Cyan
$buildPath = "$frontendDir\build\index.html"
if (!(Test-Path $buildPath)) {
    Write-Host "ERROR: Build output not found at: $buildPath" -ForegroundColor Red
    exit 1
}
Write-Host "Build files verified" -ForegroundColor Green
Write-Host ""

# Step 7: Package with electron-builder
Write-Host "Step 7: Packaging application with electron-builder..." -ForegroundColor Cyan
Push-Location $frontendDir
Write-Host "Running: npm run electron-pack" -ForegroundColor Yellow
# Stream output live so long builds don't appear paused.
cmd /c "npm run electron-pack" 2>&1
$buildResult = $LASTEXITCODE
Pop-Location

if ($buildResult -ne 0) {
    Write-Host "ERROR: electron-builder failed!" -ForegroundColor Red
    exit 1
}
Write-Host "Application packaged" -ForegroundColor Green
Write-Host ""

# Step 8: Copy distribution to output folder
Write-Host "Step 8: Copying distribution to output folder..." -ForegroundColor Cyan

# Check what was built
$distFiles = Get-ChildItem "$distOutputDir" -Recurse -ErrorAction SilentlyContinue | Select-Object FullName
if ($distFiles.Count -eq 0) {
    Write-Host "ERROR: No distribution files found in: $distOutputDir" -ForegroundColor Red
    exit 1
}

# Create output folder suitable for website hosting
$downloadsClarivo = "$downloadsDir\Clarivo-Web-Download"
if (Test-Path $downloadsClarivo) {
    Remove-Item $downloadsClarivo -Recurse -Force
}
New-Item -ItemType Directory -Path $downloadsClarivo -Force | Out-Null

# Copy only primary downloadable artifacts (setup + portable)
$setupExe = Get-ChildItem "$distOutputDir" -Filter "*.exe" -Recurse -ErrorAction SilentlyContinue | Where-Object { $_.Name -match "setup" } | Select-Object -First 1
$portableExe = Get-ChildItem "$distOutputDir" -Filter "*.exe" -Recurse -ErrorAction SilentlyContinue | Where-Object { $_.Name -notmatch "setup" } | Select-Object -First 1

if ($setupExe) {
    Copy-Item $setupExe.FullName (Join-Path $downloadsClarivo $setupExe.Name) -Force
}
if ($portableExe) {
    Copy-Item $portableExe.FullName (Join-Path $downloadsClarivo $portableExe.Name) -Force
}

# Also copy any .blockmap files (some installers generate these)
Get-ChildItem "$distOutputDir" -Filter "*.blockmap" -Recurse -ErrorAction SilentlyContinue | ForEach-Object {
    Copy-Item $_.FullName (Join-Path $downloadsClarivo $_.Name) -Force
}

if (-not $setupExe -and -not $portableExe) {
    Write-Host "ERROR: No .exe artifacts found in: $distOutputDir" -ForegroundColor Red
    exit 1
}

# Add a small README for website distribution
$readmePath = Join-Path $downloadsClarivo "README.txt"
@"
Clarivo (Windows)

This folder is intended for website hosting/direct downloads.

Files:
 - *Setup*.exe   : Installer (recommended)
 - (non-setup).exe: Portable build (no install)

Install (recommended):
 1) Download the *Setup*.exe
 2) Run it
 3) Launch Clarivo from Start Menu

Portable:
 1) Download the non-setup .exe
 2) Run it (may take longer on first start)

Notes:
 - Clarivo starts the local backend automatically.
 - First startup may take 30-60 seconds while services initialize.
 - If Windows Firewall prompts, allow for Private networks.
"@ | Set-Content -Path $readmePath -Encoding UTF8

# Create a portable ZIP (better for website downloads/browsers)
if ($portableExe) {
    try {
        $zipPath = Join-Path $downloadsClarivo "Clarivo-Portable.zip"
        $portableCopiedExe = Join-Path $downloadsClarivo $portableExe.Name

        # Ensure we don't zip old content
        if (Test-Path $zipPath) { Remove-Item $zipPath -Force }

        # Zip the portable exe + README
        Compress-Archive -Path @($portableCopiedExe, $readmePath) -DestinationPath $zipPath -Force
        Write-Host "Portable ZIP created: $zipPath" -ForegroundColor Green
    } catch {
        Write-Host "WARNING: Failed to create portable ZIP: $($_.Exception.Message)" -ForegroundColor Yellow
    }
}

Write-Host "Distribution artifacts copied to output folder" -ForegroundColor Green
Write-Host ""

# Step 9: Find and report the main executable
Write-Host "Step 9: Locating main executable..." -ForegroundColor Cyan
$allExe = Get-ChildItem "$downloadsClarivo" -Filter "*.exe" -Recurse -ErrorAction SilentlyContinue
foreach ($exe in $allExe) {
    $exeSize = [math]::Round($exe.Length/1MB, 2)
    Write-Host "Found: $($exe.Name) ($exeSize MB)" -ForegroundColor Green
}

# Summary
Write-Host ""
Write-Host "========================================" -ForegroundColor Green
Write-Host "BUILD COMPLETED SUCCESSFULLY!" -ForegroundColor Green
Write-Host "========================================" -ForegroundColor Green
Write-Host ""
Write-Host "Application is ready in:" -ForegroundColor Cyan
Write-Host "  $downloadsClarivo" -ForegroundColor Green
Write-Host ""
Write-Host "To run the application:" -ForegroundColor Yellow
Write-Host "  1. Navigate to: $downloadsClarivo" -ForegroundColor Cyan
Write-Host "  2. For install: run the *Setup*.exe" -ForegroundColor Green
Write-Host "  3. For portable: run the non-setup Clarivo *.exe" -ForegroundColor Green
Write-Host ""
Write-Host "The application will automatically:" -ForegroundColor Yellow
Write-Host "  - Start the backend server" -ForegroundColor Green
Write-Host "  - Start Ollama AI services" -ForegroundColor Green
Write-Host "  - Initialize the database" -ForegroundColor Green
Write-Host "  - Open the user interface" -ForegroundColor Green
Write-Host ""
Write-Host "Note: First startup may take 30-60 seconds while services initialize." -ForegroundColor DarkGray
