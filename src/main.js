'use strict';

const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const { app, BrowserWindow, dialog, ipcMain, session, shell } = require('electron');
const { SmartSpectraSDK, CameraSelection } = require('@smartspectra/node-sdk');
const { bindSmartSpectraIpc } = require('@smartspectra/node-sdk/main');

// Minimal zero-dependency .env loader for local development.
// Never logs secret values.
function loadLocalEnv() {
    const envPath = path.join(__dirname, '..', '.env');
    if (!fs.existsSync(envPath)) return;
    try {
        const lines = fs.readFileSync(envPath, 'utf-8').split(/\r?\n/);
        for (const rawLine of lines) {
            const line = rawLine.trim();
            if (!line || line.startsWith('#')) continue;
            const eq = line.indexOf('=');
            if (eq === -1) continue;
            const key = line.slice(0, eq).trim();
            let val = line.slice(eq + 1).trim();
            if (
                (val.startsWith('"') && val.endsWith('"')) ||
                (val.startsWith("'") && val.endsWith("'"))
            ) {
                val = val.slice(1, -1);
            }
            if (!(key in process.env)) {
                process.env[key] = val;
            }
        }
    } catch (err) {
        console.warn('[breathcraft] Could not read local .env file:', err.message);
    }
}

// Workaround for @smartspectra/node-sdk@3.5.0 on Windows where a persisted
// EMD device_keys.secure file can fail Windows CNG NCryptDecrypt (-2146893815)
// on subsequent launches, causing "device_id is required for remote model download".
function clearStaleWindowsEmdKeyStore() {
    if (process.platform !== 'win32') return;
    const localAppData = process.env.LOCALAPPDATA;
    if (!localAppData) return;
    const keyFile = path.join(
        localAppData,
        'Presage',
        'Physiology',
        'com_presagetech_smartspectra_emd',
        'emd',
        'device_keys.secure'
    );
    try {
        if (fs.existsSync(keyFile)) {
            fs.unlinkSync(keyFile);
            console.log('[breathcraft] Cleared stale Windows SmartSpectra EMD key cache.');
        }
    } catch (err) {
        console.warn('[breathcraft] Could not clear Windows EMD key cache:', err.message);
    }
}

loadLocalEnv();

// In-memory runtime state (never persisted to disk).
let runtimeApiKey = process.env.SMARTSPECTRA_API_KEY || '';
if (runtimeApiKey === 'your_presage_api_key_here') {
    runtimeApiKey = '';
}
const defaultTelemetry = process.env.SMARTSPECTRA_TELEMETRY === 'true';

let mainWindow = null;
let cameraConsentGranted = false;
let fileSdk = null;
let isQuitting = false;

async function stopFileSdk() {
    if (!fileSdk) return;
    const sdk = fileSdk;
    fileSdk = null;
    try {
        await sdk.stopAsync();
    } catch { /* ignore */ }
    try {
        await sdk.destroy();
    } catch { /* ignore */ }
}

function downsampleToRgba(buf, width, height, stride, pixelFormat) {
    const step = width >= 480 ? 2 : 1;
    const dw = Math.max(1, Math.floor(width / step));
    const dh = Math.max(1, Math.floor(height / step));
    const out = new Uint8Array(dw * dh * 4);
    const bytesPerRow = stride > 0 ? stride : (pixelFormat === 2 || pixelFormat === 3 ? width * 4 : (pixelFormat === 4 || pixelFormat === 5 ? width : width * 3));

    for (let y = 0; y < dh; y++) {
        const sy = y * step;
        const rowOff = sy * bytesPerRow;
        for (let x = 0; x < dw; x++) {
            const sx = x * step;
            const di = (y * dw + x) * 4;
            if (pixelFormat === 0) {
                const si = rowOff + sx * 3;
                out[di] = buf[si];
                out[di + 1] = buf[si + 1];
                out[di + 2] = buf[si + 2];
                out[di + 3] = 255;
            } else if (pixelFormat === 1) {
                const si = rowOff + sx * 3;
                out[di] = buf[si + 2];
                out[di + 1] = buf[si + 1];
                out[di + 2] = buf[si];
                out[di + 3] = 255;
            } else if (pixelFormat === 2) {
                const si = rowOff + sx * 4;
                out[di] = buf[si];
                out[di + 1] = buf[si + 1];
                out[di + 2] = buf[si + 2];
                out[di + 3] = 255;
            } else if (pixelFormat === 3) {
                const si = rowOff + sx * 4;
                out[di] = buf[si + 2];
                out[di + 1] = buf[si + 1];
                out[di + 2] = buf[si];
                out[di + 3] = 255;
            } else {
                const yVal = buf[rowOff + sx] || 0;
                out[di] = yVal;
                out[di + 1] = yVal;
                out[di + 2] = yVal;
                out[di + 3] = 255;
            }
        }
    }
    return { buffer: out, width: dw, height: dh };
}

function createWindow() {
    mainWindow = new BrowserWindow({
        width: 1280,
        height: 800,
        minWidth: 960,
        minHeight: 680,
        backgroundColor: '#09111f',
        title: 'BreathCraft - Cozy Bio-Responsive Ocean Cove',
        autoHideMenuBar: true,
        webPreferences: {
            preload: path.join(__dirname, 'preload.js'),
            contextIsolation: true,
            nodeIntegration: false,
            // Required so preload.js can load @smartspectra/node-sdk/preload and /messages.
            sandbox: false,
        },
    });

    mainWindow.webContents.on('preload-error', (_event, preloadPath, err) => {
        console.error('[breathcraft] preload error:', preloadPath, err);
    });
    mainWindow.webContents.once('did-finish-load', async () => {
        try {
            const status = await mainWindow.webContents.executeJavaScript(
                '({ sdkBridge: Boolean(window.__smartspectraBridge), appBridge: Boolean(window.breathcraftApp) })'
            );
            console.log('[breathcraft] bridge ready:', JSON.stringify(status));
        } catch (err) {
            console.error('[breathcraft] bridge check failed:', err.message || err);
        }
    });

    // Clear any stale Windows CNG key file before binding the SDK IPC bridge.
    clearStaleWindowsEmdKeyStore();

    // Bind the official SmartSpectra IPC bridge (auto-cleans up on window close).
    bindSmartSpectraIpc(mainWindow, {
        logger: (level, msg) => {
            if (level === 'error') console.error(`[smartspectra] ${msg}`);
            else if (level === 'warn') console.warn(`[smartspectra] ${msg}`);
            else console.log(`[smartspectra] ${msg}`);
        },
    });

    // Open external documentation links safely in the user's default browser.
    mainWindow.webContents.setWindowOpenHandler(({ url }) => {
        if (url.startsWith('https://')) {
            shell.openExternal(url);
        }
        return { action: 'deny' };
    });

    mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'));

    mainWindow.on('closed', () => {
        cameraConsentGranted = false;
        mainWindow = null;
    });
}

// IPC handlers (strictly in-memory; no secrets written to disk or logs).
ipcMain.handle('breathcraft:get-config', () => {
    return {
        hasEnvKey: runtimeApiKey.length > 0,
        apiKey: runtimeApiKey,
        defaultTelemetry,
        sdkVersion: require('@smartspectra/node-sdk/package.json').version,
        platform: process.platform,
    };
});

ipcMain.handle('breathcraft:set-api-key', (_event, key) => {
    if (typeof key !== 'string') {
        throw new TypeError('API key must be a string');
    }
    runtimeApiKey = key.trim().slice(0, 1024);
    return { hasKey: runtimeApiKey.length > 0 };
});

ipcMain.handle('breathcraft:set-consent', (_event, granted) => {
    cameraConsentGranted = Boolean(granted);
    if (cameraConsentGranted) {
        clearStaleWindowsEmdKeyStore();
    }
    return { consentGranted: cameraConsentGranted };
});

ipcMain.on('breathcraft:diag', (_event, msg) => {
    if (typeof msg === 'string') {
        console.log('[breathcraft/diag]', msg.slice(0, 200));
    }
});

ipcMain.handle('breathcraft:pick-video-file', async () => {
    const result = await dialog.showOpenDialog(mainWindow, {
        title: 'Select a 30 FPS Face + Upper Chest Video',
        properties: ['openFile'],
        filters: [
            { name: 'Video Files', extensions: ['mp4', 'mov', 'webm', 'mkv', 'avi'] },
        ],
    });
    if (result.canceled || !result.filePaths || result.filePaths.length === 0) {
        return { canceled: true, filePath: null, fileUrl: null };
    }
    const filePath = result.filePaths[0];
    return { canceled: false, filePath, fileUrl: pathToFileURL(filePath).href };
});

ipcMain.handle('breathcraft:start-file-session', async (_event, opts = {}) => {
    const { filePath, apiKey, requestedMetrics, enableTelemetry } = opts;
    if (typeof filePath !== 'string' || !filePath || !fs.existsSync(filePath)) {
        throw new Error('Selected video file could not be found.');
    }
    const key = typeof apiKey === 'string' && apiKey.trim()
        ? apiKey.trim().slice(0, 1024)
        : runtimeApiKey;
    if (!key) {
        throw new Error('Please enter your Presage SmartSpectra API key first.');
    }

    await stopFileSdk();
    clearStaleWindowsEmdKeyStore();

    const sendFileEvent = (payload) => {
        if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('breathcraft:file-event', payload);
        }
    };

    const sdk = new SmartSpectraSDK({
        apiKey: key,
        requestedMetrics: Array.isArray(requestedMetrics) && requestedMetrics.length > 0
            ? requestedMetrics
            : [0, 1, 2],
        enableAccumulatedOutput: false,
        enableTelemetry: Boolean(enableTelemetry),
    });
    fileSdk = sdk;

    sdk.on('processingStatus', (status) => {
        sendFileEvent({ kind: 'processingStatus', status });
    });
    sdk.on('validationStatus', (code, timestampUs, hint) => {
        sendFileEvent({ kind: 'validationStatus', code, timestampUs, hint });
    });
    sdk.on('metrics', (buf, timestampUs) => {
        sendFileEvent({
            kind: 'metrics',
            buffer: new Uint8Array(buf),
            timestampUs,
        });
    });
    sdk.on('error', (code, message, retryable) => {
        sendFileEvent({ kind: 'error', code, message, retryable });
    });

    console.log('[breathcraft] Starting official SmartSpectra useFile session:', path.basename(filePath));
    sdk.useFile(filePath, { interframeDelayMs: 33 });
    sdk.start();
    return { started: true };
});

ipcMain.handle('breathcraft:start-native-camera', async (_event, opts = {}) => {
    if (!cameraConsentGranted) {
        throw new Error('Explicit camera consent is required before starting native camera capture.');
    }
    const { apiKey, requestedMetrics, enableTelemetry } = opts;
    const key = typeof apiKey === 'string' && apiKey.trim()
        ? apiKey.trim().slice(0, 1024)
        : runtimeApiKey;
    if (!key) {
        throw new Error('Please enter your Presage SmartSpectra API key first.');
    }

    await stopFileSdk();
    clearStaleWindowsEmdKeyStore();

    const sendEvent = (payload) => {
        if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('breathcraft:file-event', payload);
        }
    };

    const sdk = new SmartSpectraSDK({
        apiKey: key,
        requestedMetrics: Array.isArray(requestedMetrics) && requestedMetrics.length > 0
            ? requestedMetrics
            : [0, 1, 2],
        enableAccumulatedOutput: false,
        enableTelemetry: Boolean(enableTelemetry),
    });
    fileSdk = sdk;

    let fpsCount = 0;
    let fpsWindowStart = Date.now();
    let fpsLogCount = 0;
    let lastPreviewMs = 0;
    let sawFrameSent = false;

    const tickFps = () => {
        fpsCount += 1;
        const now = Date.now();
        if (now - fpsWindowStart >= 1000) {
            const fps = Math.round((fpsCount * 1000) / (now - fpsWindowStart));
            fpsCount = 0;
            fpsWindowStart = now;
            sendEvent({ kind: 'nativeFps', fps });
            if (fpsLogCount < 5) {
                fpsLogCount += 1;
                console.log(`[breathcraft/diag] native camera fps=${fps}`);
            }
        }
    };

    sdk.on('processingStatus', (status) => {
        sendEvent({ kind: 'processingStatus', status });
    });
    sdk.on('validationStatus', (code, timestampUs, hint) => {
        sendEvent({ kind: 'validationStatus', code, timestampUs, hint });
    });
    sdk.on('metrics', (buf, timestampUs) => {
        sendEvent({
            kind: 'metrics',
            buffer: new Uint8Array(buf),
            timestampUs,
        });
    });
    sdk.on('frameSentThrough', () => {
        sawFrameSent = true;
        tickFps();
    });
    sdk.on('videoOutput', (buf, width, height, stride, pixelFormat) => {
        if (!sawFrameSent) {
            tickFps();
        }
        const now = Date.now();
        if (now - lastPreviewMs < 100) return;
        lastPreviewMs = now;
        try {
            const preview = downsampleToRgba(buf, width, height, stride, pixelFormat);
            sendEvent({
                kind: 'videoFrame',
                buffer: preview.buffer,
                width: preview.width,
                height: preview.height,
            });
        } catch { /* ignore preview conversion errors */ }
    });
    sdk.on('error', (code, message, retryable) => {
        sendEvent({ kind: 'error', code, message, retryable });
    });

    console.log('[breathcraft] Starting zero-IPC native SmartSpectra useCamera (640x480 @ 30fps)...');
    sdk.useCamera(CameraSelection.default, { width: 640, height: 480, fps: 30 });
    sdk.start();
    return { started: true };
});

ipcMain.handle('breathcraft:stop-file-session', async () => {
    await stopFileSdk();
    return { stopped: true };
});

app.whenReady().then(() => {
    // Only grant camera permission to our bundled local file:// page AFTER explicit consent.
    session.defaultSession.setPermissionRequestHandler((wc, permission, callback, details) => {
        const url = (details && details.requestingUrl) || (wc && wc.getURL()) || '';
        const isLocalPage = url.startsWith('file://');
        if (permission === 'media') {
            callback(isLocalPage && cameraConsentGranted);
            return;
        }
        callback(false);
    });

    createWindow();

    app.on('activate', () => {
        if (BrowserWindow.getAllWindows().length === 0) {
            createWindow();
        }
    });
});

app.on('window-all-closed', () => {
    cameraConsentGranted = false;
    stopFileSdk();
    if (process.platform !== 'darwin') {
        app.quit();
    }
});

app.on('before-quit', (event) => {
    cameraConsentGranted = false;
    runtimeApiKey = '';
    if (fileSdk && !isQuitting) {
        event.preventDefault();
        isQuitting = true;
        stopFileSdk().finally(() => app.quit());
    }
});
