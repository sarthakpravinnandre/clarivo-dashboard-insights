# ✅ Clarivo Setup Checklist - December 2025

## Quick Start (5 minutes)

- [ ] Run: `VALIDATE_SETUP.bat`
- [ ] Run: `start-backend-with-ollama.bat`
- [ ] Wait for "Backend starting on http://localhost:8000"
- [ ] Open browser: http://localhost:8000
- [ ] ✅ You're ready to use Clarivo!

---

## Installation Verification

### Step 1: System Requirements
- [ ] Windows OS (or Linux/Mac with Bash)
- [ ] Python 3.8+ installed
- [ ] 2GB RAM available
- [ ] Port 8000 available (Backend)
- [ ] Port 11434 available (Ollama)

### Step 2: Ollama Installation
- [ ] Ollama installed from https://ollama.ai/download
- [ ] Ollama command works: `ollama --version`
- [ ] Can start Ollama: `ollama serve` (opens background window)

### Step 3: Clarivo Backend
- [ ] Python virtual environment exists: `backend/venv/`
- [ ] Dependencies installed (or install with `pip install -r requirements.txt`)
- [ ] Backend files present: `backend/main.py`, `app/` directory

### Step 4: Dataset Preparation
- [ ] Dataset file: `SIHbyAR.xlsx`
- [ ] Verified file format: Excel (.xlsx)
- [ ] File size: 104 rows × 4 columns
- [ ] Column names: PS Number, Problem Title, Difficulty, Chance of Selection

---

## Troubleshooting by Symptom

### ❌ "Ollama is not installed"
**Solution**:
1. Visit: https://ollama.ai/download
2. Download Windows installer
3. Run and install (follow prompts)
4. Restart your terminal/command prompt
5. Run: `ollama --version` to verify

### ❌ "Ollama not found in PATH"
**Solution**:
1. Restart your computer (installs often need this)
2. Or manually add Ollama to PATH:
   - Ollama on Windows installs to: `C:\Users\[YourUser]\AppData\Local\Programs\Ollama`
   - Try: `"C:\Users\[YourUser]\AppData\Local\Programs\Ollama\ollama.exe" --version`

### ❌ "Connection refused" / "Cannot reach Ollama"
**Solution**:
1. Start Ollama manually: `ollama serve`
2. Check logs: `type logs\ollama_startup.log`
3. Verify port 11434 not blocked: `netstat -ano | findstr 11434`
4. Check firewall settings
5. Try: `curl http://localhost:11434/api/version`

### ❌ "Model not available"
**Solution**:
1. Check available models: `ollama list`
2. Pull model: `ollama pull llama3.2:1b`
3. Wait for download to complete
4. Restart backend

### ⚠️ "AI service unavailable"
**Solution**:
1. Check Ollama is running: `ollama list` should show models
2. If empty, pull model: `ollama pull llama3.2:1b`
3. Verify service: `curl http://localhost:11434/api/tags`
4. Check backend logs: `type logs\ollama_startup.log`

### ❌ "Port 8000 already in use"
**Solution**:
1. Find what's using port 8000: `netstat -ano | findstr 8000`
2. Kill process: `taskkill /PID [PID] /F` (replace [PID])
3. Or change backend port in: `backend/app/core/config.py` (PORT = 8001)

### ❌ "Dataset upload fails"
**Solution**:
1. Verify Excel file is valid (open in Excel)
2. Check file size < 100MB
3. Ensure data starts in first row
4. Try different dataset to isolate issue
5. Check upload logs

---

## Performance Tuning

### If Backend Is Slow
- [ ] Check system RAM available (minimum 2GB)
- [ ] Close other applications
- [ ] Check CPU usage during operations
- [ ] Review logs for errors

### If Ollama Is Slow
- [ ] First model load takes time (1-2 min)
- [ ] Subsequent queries cached automatically
- [ ] GPU acceleration available if NVidia GPU present
- [ ] Can't speed up generation (model-dependent)

### For Large Datasets (>50MB)
- [ ] Increase MAX_FILE_SIZE in config
- [ ] System uses streaming where possible
- [ ] Processing may take longer but will complete
- [ ] Consider splitting very large files

---

## File Locations Reference

```
C:\Users\[YourUser]\
├── AppData\Local\Programs\Ollama\      ← Ollama installation
└── [Project]\clarivo\
    ├── VALIDATE_SETUP.bat              ← Verify installation
    ├── OLLAMA_TROUBLESHOOTING.bat      ← Run if issues
    ├── start-backend-with-ollama.bat   ← Main startup
    ├── SETUP_SUMMARY.md                ← This guide
    ├── logs/
    │   └── ollama_startup.log          ← Check if problems
    └── backend/
        ├── main.py                     ← Backend entry
        ├── requirements.txt            ← Dependencies
        └── app/
            └── services/
                └── ollama_service.py   ← AI service code
```

---

## Daily Startup Routine

### Quick Startup
```bash
start-backend-with-ollama.bat
# Done! The script handles everything
```

### Detailed Startup
```bash
# Terminal 1: Start Ollama
ollama serve

# Terminal 2: Start Backend
cd clarivo/backend
python main.py
```

### Access Points
- Backend API: http://localhost:8000
- API Docs: http://localhost:8000/api/v1/docs
- Ollama API: http://localhost:11434/api/version

---

## Dataset Management

### Uploading SIHbyAR.xlsx
1. Start Clarivo
2. Go to: http://localhost:8000
3. Use "Upload Dataset" button
4. Select: `SIHbyAR.xlsx`
5. Wait for upload complete
6. Dataset ready for analysis

### Verifying Dataset
- [ ] File uploaded successfully
- [ ] All 104 rows loaded
- [ ] 4 columns detected
- [ ] Column names recognized:
  - PS Number
  - Problem Title
  - Difficulty
  - Chance of Selection

### Exporting Data
- [ ] Can export as CSV
- [ ] Can export as XLSX
- [ ] Can export filtered subsets
- [ ] Exports preserve column types

---

## Testing Checklist

### Functionality Tests
- [ ] Backend starts without errors
- [ ] Ollama service initializes
- [ ] Can access API docs at /api/v1/docs
- [ ] Dataset uploads successfully
- [ ] Can query dataset with SQL
- [ ] AI features work (once model loaded)

### Performance Tests
- [ ] Dataset loads within reasonable time
- [ ] Queries return results
- [ ] No memory errors during processing
- [ ] Logs show no warnings/errors

### Integration Tests
- [ ] Frontend (if present) connects to backend
- [ ] All API endpoints accessible
- [ ] Error responses are meaningful
- [ ] Logs are readable and useful

---

## Common Commands Reference

```bash
# Ollama
ollama --version                    # Check installation
ollama serve                        # Start service
ollama list                         # Show models
ollama pull llama3.2:1b            # Download model
curl http://localhost:11434/api/version  # Test connection

# Backend
cd clarivo/backend
python main.py                      # Run backend
python -m pytest                    # Run tests
python ollama_diagnostic.py         # Run diagnostics

# Validation
VALIDATE_SETUP.bat                  # Check setup
OLLAMA_TROUBLESHOOTING.bat         # Diagnose issues
```

---

## Getting Help

1. **Check Logs First**
   - Backend: `logs/ollama_startup.log`
   - Console output during startup

2. **Run Diagnostics**
   - Execute: `VALIDATE_SETUP.bat`
   - Execute: `OLLAMA_TROUBLESHOOTING.bat`
   - Run: `python ollama_diagnostic.py`

3. **Consult Documentation**
   - SETUP_SUMMARY.md - Overview
   - OLLAMA_STARTUP_FIXES.md - Technical details
   - README.md - Project information

4. **Manual Checks**
   - Is Ollama running? `ollama list`
   - Can reach backend? `curl http://localhost:8000`
   - Can reach Ollama? `curl http://localhost:11434/api/version`

---

## Final Verification

Before using Clarivo with your dataset, verify:

- [ ] System passes VALIDATE_SETUP.bat
- [ ] `start-backend-with-ollama.bat` completes without errors
- [ ] Backend accessible at http://localhost:8000
- [ ] Can upload SIHbyAR.xlsx successfully
- [ ] Dataset shows 104 rows × 4 columns
- [ ] API documentation visible at /api/v1/docs
- [ ] Ollama model loaded (check via API or logs)

✅ **All checked? You're ready to analyze your data!**

---

**Last Updated**: December 2025
**Clarivo Version**: Latest  
**Status**: Ready for Production
**Support**: See SETUP_SUMMARY.md for resources
