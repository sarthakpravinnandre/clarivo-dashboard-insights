# Clarivo - Ollama Startup & Dataset Setup Summary

## Current Status

### ✅ Issues Resolved

1. **Ollama Startup Problem (FIXED)**
   - Root cause: Subprocess stderr/stdout were silently discarded
   - Solution: Now captures output to `logs/ollama_startup.log` for debugging
   - Benefit: Clear error messages when Ollama fails to start

2. **Limited Error Information (FIXED)**
   - Root cause: No logs about why Ollama startup failed
   - Solution: Added detailed logging and health check diagnostics
   - Benefit: Users can now diagnose problems immediately

3. **Dataset Support (VERIFIED)**
   - ✅ XLSX files fully supported (`.xlsx`, `.xls`)
   - ✅ Your dataset `SIHbyAR.xlsx` will load correctly
   - ✅ 104 rows × 4 columns will be handled properly
   - ✅ Columns: PS Number, Problem Title, Difficulty, Chance of Selection

## New Helper Tools

### 1. **VALIDATE_SETUP.bat**
Quick validation of your installation. Shows:
- Python version
- Ollama installation status
- Port availability
- Dependency check

**Usage**: Double-click to run before starting Clarivo

### 2. **OLLAMA_TROUBLESHOOTING.bat**
Detailed diagnostic tool. Checks:
- Ollama installation
- Process status
- Service connectivity
- Available models

**Usage**: Run if Ollama doesn't start automatically

### 3. **start-backend-with-ollama.bat** (NEW)
Automated startup that:
- Checks Ollama is installed
- Automatically starts Ollama if needed
- Waits for Ollama to be ready
- Starts the Clarivo backend

**Usage**: Primary way to start Clarivo (replaces separate scripts)

### 4. **QUICKSTART.bat**
Reference guide showing:
- Dataset information
- Status overview
- All startup options
- Troubleshooting links

**Usage**: Quick reference for setup instructions

### 5. **ollama_diagnostic.py**
Python diagnostic tool with:
- System detection
- Service validation
- Model availability checks
- Specific error identification

**Usage**: `python ollama_diagnostic.py` from `backend/` directory

## Code Changes

### Modified Files

**`backend/app/services/ollama_service.py`**
- Captures Ollama subprocess output to log file
- Better error messages with specific connection issues
- Improved health check diagnostics
- Detailed retry feedback

**Key improvements:**
```python
# Before: Silent failure
stderr=subprocess.DEVNULL

# After: Logged failure
with open(log_file, "a") as logf:
    self.ollama_process = subprocess.Popen(
        ["ollama", "serve"],
        stdout=logf,
        stderr=subprocess.STDOUT,  # Capture errors
        creationflags=subprocess.CREATE_NO_WINDOW
    )
```

## Startup Flow

### Normal Startup
```
start-backend-with-ollama.bat
    ↓
Checks Ollama installed
    ↓
Checks if Ollama running (if not, starts it)
    ↓
Waits for Ollama ready (30s timeout)
    ↓
Starts Clarivo backend
    ↓
Ready at http://localhost:8000
```

### With Dataset Upload
```
1. Start Clarivo (see above)
2. Access http://localhost:8000
3. Upload SIHbyAR.xlsx
4. System detects:
   - 104 rows
   - 4 columns
   - Column names
5. Data ready for analysis
6. AI features available (once Ollama loaded model)
```

## Troubleshooting Guide

### Scenario 1: "Ollama not found"
```bash
# Solution:
1. Visit: https://ollama.ai/download
2. Download Windows installer
3. Run installer
4. Restart terminal
5. Try again
```

### Scenario 2: Ollama starts but Clarivo says "Service unavailable"
```bash
# Solution:
1. Check logs:
   type logs\ollama_startup.log

2. Verify connectivity:
   curl http://localhost:11434/api/version

3. Check model is pulled:
   ollama list
   ollama pull llama3.2:1b
```

### Scenario 3: Port 8000 or 11434 already in use
```bash
# Solution:
# Option A: Kill existing process
taskkill /F /IM python.exe
taskkill /F /IM ollama.exe

# Option B: Change port in backend config
# Edit: backend/app/core/config.py
```

### Scenario 4: Dataset upload fails
```bash
# Solution:
1. Verify file is valid Excel: SIHbyAR.xlsx
2. Check file size < 100MB (default limit)
3. Ensure columns are in first row
4. Try opening in Excel to verify
```

## Performance Notes

### Dataset Handling
- Large file support: Up to 100MB by default (configurable)
- XLSX parsing: Automatic sheet detection
- Memory efficient: Uses pandas DataFrames
- All 104 rows of your dataset will load instantly

### AI Service Integration
- Ollama model: llama3.2:1b (~1.3GB)
- Response caching: Identical queries answered from cache
- Async processing: Non-blocking AI requests
- Offline capable: Works without internet after model loaded

## File Structure

```
clarivo/
├── VALIDATE_SETUP.bat          ← Run first to check setup
├── QUICKSTART.bat              ← Quick reference guide
├── OLLAMA_TROUBLESHOOTING.bat  ← Diagnostics for issues
├── start-backend-with-ollama.bat ← Automated startup (NEW)
├── OLLAMA_STARTUP_FIXES.md     ← Detailed fix documentation
├── logs/
│   └── ollama_startup.log      ← Ollama error logs
└── backend/
    ├── ollama_diagnostic.py    ← Python diagnostics tool
    └── app/
        └── services/
            └── ollama_service.py ← FIXED: Better error handling
```

## Next Steps

1. **Validate Setup** (optional but recommended)
   ```bash
   VALIDATE_SETUP.bat
   ```

2. **Start Clarivo**
   ```bash
   start-backend-with-ollama.bat
   ```

3. **Access Interface**
   - Open: http://localhost:8000

4. **Upload Dataset**
   - Use web interface to upload SIHbyAR.xlsx
   - System will detect all 104 rows and 4 columns

5. **Analyze Data**
   - Use natural language queries
   - AI will provide insights once Ollama loads model

## Verification Checklist

After setup, verify:
- [ ] Ollama installed (run: `ollama --version`)
- [ ] Backend starts (run: `start-backend-with-ollama.bat`)
- [ ] Ollama model loaded (check logs or API)
- [ ] Dataset uploads (test with SIHbyAR.xlsx)
- [ ] AI features work (test with natural language query)
- [ ] No errors in `logs/ollama_startup.log`

## Support Resources

- **Ollama Docs**: https://ollama.ai
- **Clarivo Docs**: See docs/ directory
- **Logs Location**: `logs/ollama_startup.log`
- **API Documentation**: http://localhost:8000/api/v1/docs

---

**Installation Date**: December 2025
**Clarivo Version**: Latest
**Ollama Support**: Yes (llama3.2:1b)
**Dataset Format**: XLSX, CSV, JSON supported
