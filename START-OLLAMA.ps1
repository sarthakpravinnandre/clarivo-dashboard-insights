# Clarivo Auto-Start Ollama Helper
# This script ensures Ollama is running before starting the backend

param(
    [switch]$SkipBackend = $false
)

Write-Host ""
Write-Host "========================================"
Write-Host "   CLARIVO - OLLAMA AUTO-START"
Write-Host "========================================"
Write-Host ""

# Check if Ollama is installed
Write-Host "[1/4] Checking Ollama installation..."
try {
    $version = & ollama --version 2>&1
    Write-Host "✅ Ollama installed: $version"
} catch {
    Write-Host "❌ Ollama not found. Please install from https://ollama.ai/download"
    exit 1
}

Write-Host ""

# Check if Ollama is already running
Write-Host "[2/4] Checking if Ollama is running..."
$ollamaProcess = Get-Process ollama -ErrorAction SilentlyContinue
if ($ollamaProcess) {
    Write-Host "✅ Ollama is already running (PID: $($ollamaProcess.Id))"
} else {
    Write-Host "⚠️ Ollama is not running. Starting it..."
    
    # Start Ollama in a new window
    $ollamaPath = "ollama"
    $process = Start-Process -FilePath $ollamaPath -ArgumentList "serve" -PassThru -WindowStyle Normal
    Write-Host "✅ Ollama started (PID: $($process.Id))"
    Write-Host "   (New window should appear - keep it open)"
    
    # Wait for Ollama to be ready
    Write-Host ""
    Write-Host "[3/4] Waiting for Ollama to be ready..."
    
    $maxRetries = 30
    $retryCount = 0
    $ollamaReady = $false
    
    while ($retryCount -lt $maxRetries) {
        try {
            $response = Invoke-WebRequest -Uri "http://localhost:11434/api/version" -TimeoutSec 2 -ErrorAction Stop
            if ($response.StatusCode -eq 200) {
                Write-Host "✅ Ollama is ready!"
                $ollamaReady = $true
                break
            }
        } catch {
            $retryCount++
            if ($retryCount -eq 1 -or $retryCount % 5 -eq 0) {
                Write-Host "   Attempt $retryCount/$maxRetries..."
            }
            Start-Sleep -Seconds 1
        }
    }
    
    if (-not $ollamaReady) {
        Write-Host "⚠️ Ollama did not respond within $($maxRetries)s"
        Write-Host "   It may still be starting - check the Ollama window"
    }
}

Write-Host ""

# Check models
Write-Host "[4/4] Checking available models..."
try {
    $response = Invoke-WebRequest -Uri "http://localhost:11434/api/tags" -TimeoutSec 5 -ErrorAction Stop
    $data = $response.Content | ConvertFrom-Json
    $models = $data.models | ForEach-Object { $_.name }
    
    if ($models.Count -gt 0) {
        Write-Host "✅ Found $($models.Count) model(s):"
        $models | ForEach-Object { Write-Host "   - $_" }
    } else {
        Write-Host "⚠️ No models found. Pull one with:"
        Write-Host "   ollama pull llama3.2:1b"
    }
} catch {
    Write-Host "⚠️ Could not retrieve models (Ollama may still be starting)"
}

Write-Host ""
Write-Host "========================================"
Write-Host "   OLLAMA STARTUP COMPLETE"
Write-Host "========================================"
Write-Host ""

if (-not $SkipBackend) {
    Write-Host "Starting Clarivo Backend..."
    Write-Host ""
    
    Set-Location "backend"
    
    # Activate virtual environment
    if (Test-Path "venv\Scripts\Activate.ps1") {
        Write-Host "Activating virtual environment..."
        & "venv\Scripts\Activate.ps1"
    }
    
    Write-Host "Starting FastAPI server..."
    Write-Host "Backend will be available at: http://localhost:8000"
    Write-Host "Press Ctrl+C to stop"
    Write-Host ""
    
    python main.py
} else {
    Write-Host "Ollama is ready! You can now start the backend with:"
    Write-Host "   cd backend"
    Write-Host "   python main.py"
    Write-Host ""
}
