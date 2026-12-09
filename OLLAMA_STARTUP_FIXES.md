# Ollama Startup Issues - Resolution Guide

## Problem Summary

Ollama service was not starting properly when called by the Clarivo backend. The issue was caused by:

1. **Silent failure** - Error output was redirected to `/dev/null`, hiding startup errors
2. **No logging** - No way to see what went wrong when the process failed
3. **Poor diagnostics** - Limited error messages to users about what to check

## Changes Made

### 1. **Fixed Ollama Service Error Handling** 
   - **File**: `backend/app/services/ollama_service.py`
   - **Changes**:
     - Captured Ollama subprocess output to log file instead of discarding it
     - Added detailed logging for each startup step
     - Improved health check error messages with specific error types
     - Added troubleshooting suggestions in logs

### 2. **Enhanced Startup Diagnostics**
   - Ollama startup logs now saved to `logs/ollama_startup.log`
   - Clear error messages when Ollama can't be reached
   - Better retry logic with visual feedback

### 3. **New Helper Scripts**

#### **OLLAMA_TROUBLESHOOTING.bat**
- Run this to diagnose Ollama issues
- Checks installation, process status, connectivity, and models
- Provides step-by-step recommendations

#### **start-backend-with-ollama.bat** (NEW)
- Automatically starts Ollama before the backend
- Waits for Ollama to be ready
- Provides clear feedback on what's happening

#### **QUICKSTART.bat** (NEW)
- Quick reference guide for getting started
- Shows dataset information
- Lists all troubleshooting options

#### **ollama_diagnostic.py**
- Python-based diagnostic tool
- More detailed checks if bash/PowerShell tools don't work

## Quick Start

### If Ollama is installed and working:
```bash
# Single command to start everything
start-backend-with-ollama.bat
```

### If you're having issues:

1. **Run diagnostics**:
   ```bash
   OLLAMA_TROUBLESHOOTING.bat
   ```

2. **Install Ollama** (if needed):
   - Visit: https://ollama.ai/download
   - Download Windows installer
   - Run installer and restart your terminal

3. **Start Ollama manually**:
   ```bash
   ollama serve
   ```

4. **Pull the model** (if needed):
   ```bash
   ollama pull llama3.2:1b
   ```

5. **Start the backend**:
   ```bash
   start-backend.bat
   ```

## Troubleshooting

### Ollama doesn't start
1. Check `logs/ollama_startup.log` for error details
2. Run `OLLAMA_TROUBLESHOOTING.bat` to diagnose
3. Ensure Ollama is properly installed

### "Could not connect to Ollama"
1. Verify Ollama is running: `ollama serve`
2. Check firewall settings
3. Ensure port 11434 is not blocked

### "Model not available"
1. Pull the model: `ollama pull llama3.2:1b`
2. Wait for download to complete
3. Restart the backend

### Backend starts but AI features don't work
1. Check if Ollama is responding: `curl http://localhost:11434/api/version`
2. Check available models: `curl http://localhost:11434/api/tags`
3. Review `logs/ollama_startup.log`

## Dataset Support

Your SIHbyAR.xlsx dataset (104 rows, 4 columns) is fully supported:
- ✅ Excel file support (.xlsx, .xls)
- ✅ Automatic sheet detection
- ✅ All 104 rows will load correctly
- ✅ Column detection: PS Number, Problem Title, Difficulty, Chance of Selection

## Architecture Improvements

The Ollama service now:
- Logs startup output for debugging
- Provides detailed connection error messages
- Retries with visual feedback
- Fails gracefully with helpful suggestions
- Tracks subprocess PID for monitoring

## Files Modified

- `backend/app/services/ollama_service.py` - Enhanced error handling and logging

## New Files Created

- `OLLAMA_TROUBLESHOOTING.bat` - Diagnostic script
- `start-backend-with-ollama.bat` - Combined starter
- `QUICKSTART.bat` - Quick reference
- `backend/ollama_diagnostic.py` - Python diagnostic tool
- `OLLAMA_STARTUP_FIXES.md` - This document

## Testing Your Setup

After making these changes, test your setup:

1. **Run diagnostics**:
   ```bash
   cd clarivo/backend
   python ollama_diagnostic.py
   ```

2. **Start with combined script**:
   ```bash
   start-backend-with-ollama.bat
   ```

3. **Check logs**:
   ```bash
   type logs\ollama_startup.log
   ```

4. **Verify connectivity**:
   ```bash
   curl http://localhost:11434/api/version
   ```

## Next Steps

If Ollama is now working:
1. ✅ Backend should initialize AI services successfully
2. ✅ Your SIHbyAR.xlsx dataset will load correctly
3. ✅ AI features will be available for data analysis
4. ✅ Natural language queries will work as expected
