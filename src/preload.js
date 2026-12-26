'use strict';

// Official SmartSpectra preload bridge: exposes window.__smartspectraBridge
// backed by a MessagePort connected to bindSmartSpectraIpc() in src/main.js.
require('@smartspectra/node-sdk/preload');

const { contextBridge, ipcRenderer } = require('electron');
const {
    breathingMetrics,
    cardioMetrics,
    faceMetrics,
    ProcessingStatus,
    ValidationCode,
    SmartSpectraErrorCode,
    PixelFormat,
    FrameTransform,
} = require('@smartspectra/node-sdk/renderer');
const { decodeMetrics } = require('@smartspectra/node-sdk/messages');

const EXPRESSION_NAMES = Object.freeze({
    0: 'unspecified',
    1: 'angry',
    2: 'contempt',
    3: 'disgust',
    4: 'fear',
    5: 'happy',
    6: 'neutral',
    7: 'sad',
    8: 'surprise',
});

function lastItem(arr) {
    return Array.isArray(arr) && arr.length > 0 ? arr[arr.length - 1] : null;
}

/**
 * Decode a SmartSpectra protobuf Metrics buffer into a plain JS object
 * safe to cross Electron's contextBridge.
 */
function parseMetricsBuffer(buf) {
    let bytes;
    if (buf instanceof Uint8Array) {
        bytes = buf;
    } else if (ArrayBuffer.isView(buf)) {
        bytes = new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
    } else if (buf && typeof buf.byteLength === 'number') {
        bytes = new Uint8Array(buf);
    } else {
        return null;
    }
    const metrics = decodeMetrics(bytes);
    if (!metrics) return null;

    const pulseEntry = lastItem(metrics.cardio && metrics.cardio.pulseRate);
    const hrvEntry = lastItem(metrics.cardio && metrics.cardio.hrv);
    const breathEntry = lastItem(metrics.breathing && metrics.breathing.rate);
    const upperWaveEntry = lastItem(metrics.breathing && metrics.breathing.upperTrace);
    const lowerWaveEntry = lastItem(metrics.breathing && metrics.breathing.lowerTrace);
    const blinkEntry = lastItem(metrics.face && metrics.face.blinking);
    const talkEntry = lastItem(metrics.face && metrics.face.talking);
    const exprEntry = lastItem(metrics.face && metrics.face.expression);

    let expression = null;
    let expressionConfidence = 0;
    if (exprEntry && Array.isArray(exprEntry.scores) && exprEntry.scores.length > 0) {
        let best = exprEntry.scores[0];
        for (const s of exprEntry.scores) {
            if ((s.confidence || 0) > (best.confidence || 0)) best = s;
        }
        expression = EXPRESSION_NAMES[best.type] || 'neutral';
        expressionConfidence = typeof best.confidence === 'number' ? best.confidence : 0;
    }

    const waveVal = upperWaveEntry && typeof upperWaveEntry.value === 'number'
        ? upperWaveEntry.value
        : (lowerWaveEntry && typeof lowerWaveEntry.value === 'number' ? lowerWaveEntry.value : null);

    return {
        pulseRate: pulseEntry && typeof pulseEntry.value === 'number' ? pulseEntry.value : null,
        pulseConfidence: pulseEntry && typeof pulseEntry.confidence === 'number' ? pulseEntry.confidence : 0,
        pulseStable: Boolean(pulseEntry && pulseEntry.stable),

        breathingRate: breathEntry && typeof breathEntry.value === 'number' ? breathEntry.value : null,
        breathingConfidence: breathEntry && typeof breathEntry.confidence === 'number' ? breathEntry.confidence : 0,
        breathingStable: Boolean(breathEntry && breathEntry.stable),
        breathingWave: waveVal,

        hrvRmssd: hrvEntry && typeof hrvEntry.rmssd === 'number' ? hrvEntry.rmssd : null,
        hrvStable: Boolean(hrvEntry && hrvEntry.stable),

        blinking: Boolean(blinkEntry && blinkEntry.detected),
        talking: Boolean(talkEntry && talkEntry.detected),
        expression,
        expressionConfidence,
        expressionStable: Boolean(exprEntry && exprEntry.stable),
    };
}

contextBridge.exposeInMainWorld('breathcraftApp', {
    getConfig: () => ipcRenderer.invoke('breathcraft:get-config'),
    setApiKey: (key) => ipcRenderer.invoke('breathcraft:set-api-key', key),
    setConsent: (granted) => ipcRenderer.invoke('breathcraft:set-consent', granted),
    logDiag: (msg) => ipcRenderer.send('breathcraft:diag', String(msg || '')),
    pickVideoFile: () => ipcRenderer.invoke('breathcraft:pick-video-file'),
    startNativeCamera: (opts) => ipcRenderer.invoke('breathcraft:start-native-camera', opts),
    startFileSession: (opts) => ipcRenderer.invoke('breathcraft:start-file-session', opts),
    stopFileSession: () => ipcRenderer.invoke('breathcraft:stop-file-session'),
    onFileEvent: (cb) => {
        ipcRenderer.removeAllListeners('breathcraft:file-event');
        if (typeof cb === 'function') {
            ipcRenderer.on('breathcraft:file-event', (_e, payload) => cb(payload));
        }
    },
    decodeMetrics: (buf) => {
        try {
            return parseMetricsBuffer(buf);
        } catch (err) {
            console.warn('[breathcraft/preload] decodeMetrics error:', err.message || err);
            return null;
        }
    },
    sdkConstants: {
        breathingMetrics: [...breathingMetrics],
        cardioMetrics: [...cardioMetrics],
        faceMetrics: [...faceMetrics],
        ProcessingStatus: { ...ProcessingStatus },
        ValidationCode: { ...ValidationCode },
        SmartSpectraErrorCode: { ...SmartSpectraErrorCode },
        PixelFormat: { ...PixelFormat },
        FrameTransform: { ...FrameTransform },
    },
});
