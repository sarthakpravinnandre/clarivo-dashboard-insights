const { app, BrowserWindow, dialog } = require('electron');
const path = require('path');
const { spawn, exec } = require('child_process');
const http = require('http');
const fs = require('fs');
const { promisify } = require('util');

let mainWindow;
let backendProcess = null;
let ollamaProcess = null;
let isShuttingDown = false;

const execAsync = promisify(exec);

// Log to file for debugging packaged app issues
const logFile = path.join(app.getPath('temp'), 'clarivo-electron.log');
const origConsoleLog = console.log;
const origConsoleError = console.error;
const origConsoleWarn = console.warn;

function writeLog(level, ...args) {
    const msg = `[${new Date().toISOString()}] [${level}] ${args.join(' ')}\n`;
    try { fs.appendFileSync(logFile, msg); } catch (_) {}
    if (level === 'ERROR') origConsoleError(...args);
    else if (level === 'WARN') origConsoleWarn(...args);
    else origConsoleLog(...args);
}

console.log = (...args) => writeLog('INFO', ...args);
console.error = (...args) => writeLog('ERROR', ...args);
console.warn = (...args) => writeLog('WARN', ...args);

console.log('Clarivo Electron starting. Logs:', logFile);

// Ensure Clarivo is single-instance. This prevents "multiple clicks" from launching
// multiple hidden startups and also helps installers close the running instance.
const gotTheLock = app.requestSingleInstanceLock();
if (!gotTheLock) {
    app.quit();
} else {
    app.on('second-instance', () => {
        try {
            if (mainWindow) {
                if (mainWindow.isMinimized()) mainWindow.restore();
                mainWindow.show();
                mainWindow.focus();
            } else {
                createWindow();
            }
        } catch (e) {
            console.warn('[Clarivo] Failed to focus existing instance:', e);
        }
    });
}

async function terminatePid(pid, label) {
    if (!pid) return;
    try {
        if (process.platform === 'win32') {
            // /T: kill child processes, /F: force
            await execAsync(`taskkill /PID ${pid} /T /F`);
        } else {
            try { process.kill(pid, 'SIGTERM'); } catch (_) {}
        }
        console.log(`✓ Terminated ${label} (PID: ${pid})`);
    } catch (e) {
        // Best-effort cleanup; ignore if already exited or access denied.
        console.warn(`⚠ Failed to terminate ${label} (PID: ${pid}):`, e?.message || e);
    }
}

// Some Windows GPU/driver combos can render Electron windows black or invisible.
// Disable GPU acceleration by default to ensure window visibility across all systems.
try {
    app.disableHardwareAcceleration();
    app.commandLine.appendSwitch('disable-gpu');
    app.commandLine.appendSwitch('disable-gpu-compositing');
    app.commandLine.appendSwitch('disable-software-rasterizer');
    console.log('[Clarivo] GPU acceleration disabled for compatibility');
} catch (e) {
    console.warn('[Clarivo] Failed to disable GPU acceleration:', e);
}

function createWindow() {
    try {
        mainWindow = new BrowserWindow({
            width: 1360,
            height: 900,
            minWidth: 1024,
            minHeight: 700,
            title: 'Clarivo - AI-Powered Data Analysis',
            backgroundColor: '#0D1B2A',
            show: true, // Show immediately instead of waiting for ready-to-show
            icon: path.join(__dirname, 'favicon-16x16.png'),
            resizable: true,
            maximizable: true,
            minimizable: true,
            fullscreenable: true,
            titleBarStyle: 'default',
            autoHideMenuBar: false,
            webPreferences: {
                nodeIntegration: false,
                contextIsolation: true,
                sandbox: true,
                enableRemoteModule: false,
                webSecurity: true,
                preload: path.join(__dirname, 'preload.js')
            }
        });

        // Configure Content Security Policy for local development
        mainWindow.webContents.session.webRequest.onHeadersReceived((details, callback) => {
            callback({
                responseHeaders: {
                    ...details.responseHeaders,
                    'Content-Security-Policy': [
                        "default-src 'self'; " +
                        "connect-src 'self' http://127.0.0.1:8000 http://localhost:8000 ws://127.0.0.1:8000 ws://localhost:8000 wss://127.0.0.1:8000 wss://localhost:8000 http://127.0.0.1:* ws://127.0.0.1:* wss://127.0.0.1:* http://localhost:* ws://localhost:* wss://localhost:*; " +
                        "script-src 'self' 'unsafe-inline' 'unsafe-eval'; " +
                        "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; " +
                        "font-src 'self' data: https://fonts.gstatic.com; " +
                        "img-src 'self' data: https:;"
                    ]
                }
            });
        });

        // Diagnostics: if the renderer crashes or fails to load, log loudly.
        try {
            mainWindow.webContents.on('render-process-gone', (_event, details) => {
                console.error('[Clarivo] Renderer process gone:', details);
            });
            mainWindow.webContents.on('unresponsive', () => {
                console.error('[Clarivo] Renderer became unresponsive');
            });
            mainWindow.webContents.on('console-message', (_event, level, message, line, sourceId) => {
                // level: 0=log,1=warn,2=error
                const tag = level === 2 ? 'error' : level === 1 ? 'warn' : 'log';
                console[tag](`[Renderer:${tag}] ${message} (${sourceId}:${line})`);
            });
            mainWindow.webContents.on('did-finish-load', () => {
                // In dev, open DevTools automatically to surface blank-screen root causes.
                if (!app.isPackaged && process.env.ELECTRON_OPEN_DEVTOOLS !== '0') {
                    try { mainWindow.webContents.openDevTools({ mode: 'detach' }); } catch (_) {}
                }
            });
        } catch (e) {
            console.warn('[Clarivo] Failed to attach diagnostics:', e);
        }

        mainWindow.once('ready-to-show', () => {
            mainWindow.show();
            mainWindow.focus();
            try {
                // Ensure maximize works reliably across Windows builds
                mainWindow.setMaximizable(true);
                mainWindow.setFullScreenable(true);
                if (!mainWindow.isMaximized()) {
                    mainWindow.maximize();
                }
            } catch (e) {
                console.warn('Maximize safeguard warning:', e);
            }
        });

        const devServerUrl = process.env.ELECTRON_START_URL || 'http://localhost:3000';
        const buildPath = path.join(__dirname, '..', 'build', 'index.html');

        if (app.isPackaged) {
            mainWindow.loadFile(buildPath);
        } else {
            mainWindow.loadURL(devServerUrl);
        }

        mainWindow.on('closed', () => {
            mainWindow = null;
        });

        mainWindow.webContents.on('did-fail-load', (event, errorCode, errorDescription) => {
            console.error('Failed to load React app:', errorCode, errorDescription);
            const simplePath = path.join(__dirname, 'index-simple.html');
            if (fs.existsSync(simplePath)) {
                mainWindow.loadFile(simplePath);
            }
        });
    } catch (err) {
        console.error('Error creating window:', err);
        throw err;
    }
}

function resolveBackendPath() {
    try {
        const isPackaged = app.isPackaged;

        if (isPackaged) {
            // In packaged mode, prefer the onedir bundle (exe + _internal) if available.
            // This avoids runtime issues where single-file builds miss package metadata (e.g., duckdb dist-info).
            const backendDir = path.join(process.resourcesPath, 'backend');
            const onedirExePath = path.join(backendDir, 'clarivo-backend', 'clarivo-backend.exe');
            const legacyExePath = path.join(backendDir, 'clarivo-backend.exe');
            const mainPy = path.join(backendDir, 'main.py');
            
            if (fs.existsSync(onedirExePath)) {
                console.log('✓ Found packaged backend onedir exe at:', onedirExePath);
                return {
                    exePath: onedirExePath,
                    workingDir: path.dirname(onedirExePath),
                    type: 'exe'
                };
            }

            if (fs.existsSync(legacyExePath)) {
                console.log('✓ Found packaged backend legacy exe at:', legacyExePath);
                return {
                    exePath: legacyExePath,
                    workingDir: backendDir,
                    type: 'exe'
                };
            }
            
            if (fs.existsSync(mainPy)) {
                console.log('✓ Exe not found, using packaged Python backend at:', mainPy);
                return {
                    pythonPath: 'python',
                    scriptPath: mainPy,
                    workingDir: backendDir,
                    type: 'python'
                };
            }

            console.error('Backend not found in packaged resources at:', backendDir);
            throw new Error('Backend files not found in distribution');
        }

        // In dev, default to Python source to ensure full deps (duckdb, etc.) are available.
        // You can force the dev exe by setting env USE_DEV_BACKEND_EXE=1.
        if (process.env.USE_DEV_BACKEND_EXE === '1') {
            const devExeCandidates = [
                path.resolve(__dirname, '..', 'public', 'backend', 'clarivo-backend.exe'),
                path.resolve(__dirname, '..', '..', 'backend', 'dist', 'clarivo-backend.exe'),
                path.resolve(__dirname, '..', '..', 'backend', 'dist', 'clarivo-backend', 'clarivo-backend.exe')
            ];

            for (const exePath of devExeCandidates) {
                if (fs.existsSync(exePath)) {
                    console.log('✓ Using dev backend executable at:', exePath);
                    return {
                        exePath,
                        workingDir: path.dirname(exePath),
                        type: 'exe'
                    };
                }
            }
            console.warn('USE_DEV_BACKEND_EXE=1 set but no dev exe found; falling back to Python backend');
        }

        // Python source backend (preferred in dev)
        const devBackendDir = path.resolve(__dirname, '..', '..', 'backend');
        return {
            pythonPath: 'python',
            scriptPath: path.join(devBackendDir, 'main.py'),
            workingDir: devBackendDir,
            type: 'python'
        };
    } catch (err) {
        console.error('Error resolving backend path:', err);
        throw err;
    }
}

async function killExistingProcesses() {
    // PID-scoped only: never kill python.exe globally.
    try {
        console.log('Cleaning up known spawned processes...');
        if (backendProcess?.pid) {
            await terminatePid(backendProcess.pid, 'backend');
        }
        if (ollamaProcess?.pid) {
            await terminatePid(ollamaProcess.pid, 'ollama');
        }
        // Small delay to allow ports to free on Windows
        await new Promise((r) => setTimeout(r, 300));
    } catch (err) {
        console.error('Error during PID-scoped cleanup:', err);
    }
}

async function ensureOllamaRunning() {
    try {
        console.log('Checking Ollama service...');

        try {
            const result = await execAsync('ollama --version');
            if (!result.stdout) {
                console.warn('⚠ Ollama installed but version check failed');
                return false;
            }
            console.log('✓ Ollama is installed:', result.stdout.trim());
        } catch (err) {
            console.warn('⚠ Ollama not installed or not in PATH');
            console.warn('  Install from: https://ollama.ai');
            return false;
        }

        try {
            const healthCheck = () => {
                return new Promise((resolve) => {
                    try {
                        const req = http.get(
                            { host: '127.0.0.1', port: 11434, path: '/api/version', timeout: 2000 },
                            (res) => {
                                res.resume();
                                resolve(res.statusCode === 200);
                            }
                        );
                        req.on('error', () => resolve(false));
                        req.on('timeout', () => {
                            try { req.destroy(); } catch (_) {}
                            resolve(false);
                        });
                    } catch (err) {
                        resolve(false);
                    }
                });
            };

            if (await healthCheck()) {
                console.log('✓ Ollama server already running on port 11434');
                return true;
            }
        } catch (err) {
            console.error('Error checking Ollama health:', err.message);
        }

        try {
            console.log('Starting Ollama server...');
            const DETACHED_PROCESS = 0x00000008;
            ollamaProcess = spawn('ollama', ['serve'], {
                detached: true,
                stdio: 'ignore',
                creationflags: DETACHED_PROCESS,
                shell: false
            });
            ollamaProcess.unref();
            console.log('✓ Ollama process spawned (PID: ' + (ollamaProcess.pid || 'unknown') + ')');

            // Don't block app startup for long: probe briefly and return.
            for (let i = 0; i < 10; i++) {
                await new Promise(resolve => setTimeout(resolve, 500));
                if (await (async () => {
                    return new Promise((resolve) => {
                        try {
                            const req = http.get(
                                { host: '127.0.0.1', port: 11434, path: '/api/version', timeout: 1000 },
                                (res) => {
                                    res.resume();
                                    resolve(res.statusCode === 200);
                                }
                            );
                            req.on('error', () => resolve(false));
                            req.on('timeout', () => {
                                try { req.destroy(); } catch (_) {}
                                resolve(false);
                            });
                        } catch (err) {
                            resolve(false);
                        }
                    });
                })()) {
                    console.log('✓ Ollama server is ready');
                    return true;
                }
            }

            console.warn('⚠ Ollama is starting but not ready yet (continuing without blocking)');
            return true;
        } catch (err) {
            console.error('Error starting Ollama:', err);
            return false;
        }
    } catch (err) {
        console.error('Unexpected error in ensureOllamaRunning:', err);
        return false;
    }
}

function startBackendAndWait() {
    return new Promise(async (resolve, reject) => {
        let healthCheckInterval = null;

        try {
            await killExistingProcesses();

            console.log('Setting up AI services...');
            const ollamaReady = await ensureOllamaRunning();
            if (!ollamaReady) {
                console.warn('⚠ Ollama not available - AI features will be limited');
            }

            const backendConfig = resolveBackendPath();
            const isPackaged = app.isPackaged;

            // Launch backend based on resolved type (exe or python)
            if (backendConfig.type === 'exe') {
                const { exePath, workingDir } = backendConfig;
                console.log('Starting backend executable...');
                console.log('  Exe path:', exePath);
                console.log('  Working directory:', workingDir);
                console.log('  File exists:', fs.existsSync(exePath));

                if (!fs.existsSync(exePath)) {
                    const err = new Error(`Backend exe not found at: ${exePath}`);
                    console.error(err.message);
                    reject(err);
                    return;
                }

                console.log('✓ Backend exe verified, spawning process...');
                
                try {
                    backendProcess = spawn(exePath, [], {
                        cwd: workingDir,
                        detached: false,
                        stdio: ['ignore', 'pipe', 'pipe'],
                        env: {
                            ...process.env,
                            PYTHONUNBUFFERED: '1',
                            TEMP: process.env.TEMP || 'D:\\ClarivoTemp',
                            TMP: process.env.TMP || 'D:\\ClarivoTemp'
                        }
                    });
                } catch (spawnErr) {
                    console.error('spawn() failed:', spawnErr);
                    reject(new Error(`Failed to spawn backend: ${spawnErr.message}`));
                    return;
                }

                if (!backendProcess.pid) {
                    throw new Error('Failed to spawn backend process');
                }

                console.log('✓ Backend process spawned (PID: ' + backendProcess.pid + ')');
            } else {
                const { pythonPath, scriptPath, workingDir } = backendConfig;
                console.log('Starting backend from source...');

                if (!fs.existsSync(scriptPath)) {
                    throw new Error(`Backend script not found at: ${scriptPath}`);
                }

                console.log('✓ Backend script verified, spawning process...');
                backendProcess = spawn(pythonPath, [scriptPath], {
                    cwd: workingDir,
                    detached: false,
                    stdio: ['ignore', 'pipe', 'pipe'],
                    env: {
                        ...process.env,
                        PYTHONUNBUFFERED: '1',
                        TEMP: process.env.TEMP || 'D:\\ClarivoTemp',
                        TMP: process.env.TMP || 'D:\\ClarivoTemp'
                    }
                });

                if (!backendProcess.pid) {
                    throw new Error('Failed to spawn Python backend process');
                }

                console.log('✓ Backend Python process spawned (PID: ' + backendProcess.pid + ')');
            }

            if (backendProcess.stdout) {
                backendProcess.stdout.on('data', (data) => {
                    const output = data.toString().trim();
                    if (output) console.log('[BACKEND]', output);
                });
            }

            if (backendProcess.stderr) {
                backendProcess.stderr.on('data', (data) => {
                    const error = data.toString().trim();
                    if (error) console.error('[BACKEND ERR]', error);
                });
            }

            backendProcess.on('error', (err) => {
                console.error('Backend process error:', err);
                if (healthCheckInterval) clearInterval(healthCheckInterval);
                reject(new Error(`Backend process error: ${err.message}`));
            });

            backendProcess.on('exit', (code, signal) => {
                console.log(`Backend process exited (code: ${code}, signal: ${signal})`);
                if (healthCheckInterval) clearInterval(healthCheckInterval);
                if (code !== 0 && code !== null && !isShuttingDown) {
                    // If exe failed and we're packaged, try Python fallback
                    if (app.isPackaged && backendConfig.type === 'exe') {
                        console.warn('✓ Exe failed, attempting Python fallback...');
                        const backendDir = path.join(process.resourcesPath, 'backend');
                        const mainPy = path.join(backendDir, 'main.py');
                        
                        if (fs.existsSync(mainPy)) {
                            console.log('Starting Python backend fallback...');
                            backendProcess = spawn('python', [mainPy], {
                                cwd: backendDir,
                                detached: false,
                                stdio: ['ignore', 'pipe', 'pipe'],
                                env: {
                                    ...process.env,
                                    PYTHONUNBUFFERED: '1',
                                    TEMP: process.env.TEMP || 'D:\\\\ClarivoTemp',
                                    TMP: process.env.TMP || 'D:\\\\ClarivoTemp'
                                }
                            });
                            
                            // Re-attach listeners
                            if (backendProcess.stdout) {
                                backendProcess.stdout.on('data', (data) => {
                                    const output = data.toString().trim();
                                    if (output) console.log('[BACKEND]', output);
                                });
                            }
                            if (backendProcess.stderr) {
                                backendProcess.stderr.on('data', (data) => {
                                    const error = data.toString().trim();
                                    if (error) console.error('[BACKEND ERR]', error);
                                });
                            }
                            
                            // Continue waiting
                            return;
                        }
                    }
                    
                    reject(new Error(`Backend exited with code ${code}`));
                }
            });

            // On first run, Python imports (and optional ML libs) can be slow on some machines.
            // Keep UX stable by allowing a longer warm-up window.
            const maxAttempts = 240;
            let attempts = 0;

            healthCheckInterval = setInterval(() => {
                attempts++;

                if (attempts % 10 === 0) {
                    console.log(`Waiting for backend... (${attempts}/${maxAttempts})`);
                }

                const req = http.get(
                    { host: '127.0.0.1', port: 8000, path: '/health', timeout: 2000 },
                    (res) => {
                        if (res.statusCode === 200) {
                            clearInterval(healthCheckInterval);
                            res.resume();
                            console.log('✓ Backend is ready!');
                            resolve(true);
                        } else {
                            res.resume();
                        }
                    }
                );

                req.on('error', (err) => {
                    // Expected - backend not ready yet
                });

                req.on('timeout', () => {
                    try { req.destroy(); } catch (_) {}
                });

                if (attempts >= maxAttempts) {
                    clearInterval(healthCheckInterval);
                    console.error('✗ Backend health check timeout after', maxAttempts, 'seconds');
                    console.error('');
                    console.error('TROUBLESHOOTING:');
                    console.error('  1. Port 8000 may be in use by another application');
                    console.error('  2. Check Windows Firewall settings');
                    console.error('  3. Restart the application');
                    console.error('  4. Restart your computer if port is still blocked');
                    console.error('');
                    reject(new Error('Backend failed to start - check logs above'));
                }
            }, 1000);
        } catch (err) {
            if (healthCheckInterval) clearInterval(healthCheckInterval);
            console.error('Error in startBackendAndWait:', err.message);
            reject(err);
        }
    });
}

app.whenReady().then(async () => {
    try {
        console.log('═══════════════════════════════════════════════════════════');
        console.log('Starting Clarivo Desktop Application');
        console.log('═══════════════════════════════════════════════════════════');

        // Create the window immediately so the app visibly opens.
        // Backend/Ollama startup continues in the background.
        createWindow();
        console.log('✓ Window created; starting services in background');

        startBackendAndWait()
            .then(() => {
                console.log('✓ All services started successfully');
                console.log('✓ Backend is reachable at http://127.0.0.1:8000');
            })
            .catch((err) => {
                console.error('');
                console.error('✗ BACKEND STARTUP FAILED');
                console.error('Error:', err?.message || err);
                console.error('Backend process PID:', backendProcess?.pid || 'none');
                console.error('Backend process killed:', backendProcess?.killed || 'N/A');
                
                const errorMsg = String(err?.message || err);
                const troubleshoot = [
                    'Backend failed to start.',
                    '',
                    'Possible causes:',
                    '• Port 8000 is in use by another program',
                    '• Windows Firewall is blocking the connection',
                    '• Antivirus software blocked the backend',
                    '',
                    'Error: ' + errorMsg,
                    '',
                    'Try:',
                    '1. Close other programs using port 8000',
                    '2. Restart your computer',
                    '3. Add Clarivo to Windows Firewall exceptions'
                ].join('\n');
                
                try {
                    if (mainWindow && !mainWindow.isDestroyed()) {
                        dialog.showErrorBox(
                            'Clarivo Backend Failed',
                            troubleshoot
                        );
                    }
                } catch (_) {}
            });
    } catch (err) {
        console.error('');
        console.error('✗ FAILED TO START APPLICATION');
        console.error('Error:', err.message);
        console.error('');
        console.error('Please check:');
        console.error('  • Ollama is installed (https://ollama.ai)');
        console.error('  • Ports 8000 and 11434 are not in use');
        console.error('  • Windows Firewall is not blocking the app');
        console.error('');

        try {
            createWindow();
            if (mainWindow) {
                mainWindow.webContents.on('dom-ready', () => {
                    mainWindow.webContents.executeJavaScript(`
                        document.body.innerHTML = '<div style="padding: 40px; font-family: Arial; color: #d32f2f;"><h1>Clarivo Failed to Start</h1><p>Error: ${err.message}</p><p>Please check the logs for more information.</p></div>';
                    `);
                });
            }
        } catch (winErr) {
            console.error('Could not create error window:', winErr);
            app.quit();
        }
    }
});

app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
        app.quit();
    }
});

app.on('activate', () => {
    if (mainWindow === null) {
        createWindow();
    }
});

app.on('before-quit', () => {
    isShuttingDown = true;
    try {
        console.log('');
        console.log('Shutting down Clarivo...');
        if (backendProcess && !backendProcess.killed) {
            console.log('Terminating backend process (PID: ' + backendProcess.pid + ')');
            try {
                if (backendProcess.pid) {
                    // Ensure child processes are terminated on Windows.
                    terminatePid(backendProcess.pid, 'backend');
                } else {
                    backendProcess.kill();
                }
            } catch (err) {
                console.error('Error killing backend:', err.message);
            }
        }
        console.log('Cleanup complete');
    } catch (err) {
        console.error('Error during shutdown:', err.message);
    }
});

process.on('uncaughtException', (err) => {
    console.error('Uncaught exception:', err);
    console.error('Stack:', err.stack);
});



