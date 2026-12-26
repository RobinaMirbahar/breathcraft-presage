/*
 * BreathCraft Renderer Controller
 * Connects explicit camera consent -> Presage SmartSpectra SDK IPC bridge
 * -> SignalEngine -> LanternCoveWorld + CozyAudio.
 */
(function () {
    'use strict';

    const { SignalEngine, buildSdkOptions, createSandboxTick } = window.BreathCraftEngine;

    const canvas = document.getElementById('coveCanvas');
    const world = new window.LanternCoveWorld(canvas);
    const audio = new window.CozyAudio();
    const engine = new SignalEngine();

    // DOM elements
    const consentModal = document.getElementById('consentModal');
    const hud = document.getElementById('hud');
    const modeBanner = document.getElementById('modeBanner');
    const sdkStatusText = document.getElementById('sdkStatusText');
    const hintPill = document.getElementById('hintPill');
    const modalError = document.getElementById('modalError');

    const breathVal = document.getElementById('breathVal');
    const breathSub = document.getElementById('breathSub');
    const pulseLabel = document.getElementById('pulseLabel');
    const pulseVal = document.getElementById('pulseVal');
    const pulseSub = document.getElementById('pulseSub');
    const exprVal = document.getElementById('exprVal');
    const blinkSub = document.getElementById('blinkSub');
    const lanternVal = document.getElementById('lanternVal');
    const lanternFill = document.getElementById('lanternFill');
    const calmVal = document.getElementById('calmVal');
    const streakSub = document.getElementById('streakSub');

    const apiKeyInput = document.getElementById('apiKeyInput');
    const envKeyStatus = document.getElementById('envKeyStatus');
    const chkCameraConsent = document.getElementById('chkCameraConsent');
    const chkTelemetry = document.getElementById('chkTelemetry');
    const chkIncludePulse = document.getElementById('chkIncludePulse');
    const btnStartLive = document.getElementById('btnStartLive');
    const btnStartVideo = document.getElementById('btnStartVideo');
    const btnStartSandbox = document.getElementById('btnStartSandbox');

    const btnGuide = document.getElementById('btnGuide');
    const btnFrontGuide = document.getElementById('btnFrontGuide');
    const btnFillLight = document.getElementById('btnFillLight');
    const btnFillLightMini = document.getElementById('btnFillLightMini');
    const fillLightOverlay = document.getElementById('fillLightOverlay');
    const fpsBadge = document.getElementById('fpsBadge');
    const btnSelfView = document.getElementById('btnSelfView');
    const btnDockSelfView = document.getElementById('btnDockSelfView');
    const btnReducedMotion = document.getElementById('btnReducedMotion');
    const btnHighContrast = document.getElementById('btnHighContrast');
    const btnSound = document.getElementById('btnSound');
    const btnRetryCamera = document.getElementById('btnRetryCamera');
    const btnResetSession = document.getElementById('btnResetSession');
    const selfViewWrap = document.getElementById('selfViewWrap');
    const cameraVideo = document.getElementById('cameraVideo');
    const cameraCanvas = document.getElementById('cameraCanvas');
    const cameraCanvasCtx = cameraCanvas.getContext('2d');
    const framingSvg = document.getElementById('framingSvg');
    const framingBadge = document.getElementById('framingBadge');

    // Runtime state
    let mode = 'idle'; // 'idle' | 'live' | 'sandbox'
    let selfViewVisible = true;
    let frontGuideMode = true;
    let fillLightOn = false;
    let lastLiveCanvasRenderMs = 0;
    let diagFpsLogCount = 0;
    let diagFpsLastLogMs = 0;
    let startingLive = false;
    let includePulseMetric = false;
    let prevBreathWave = 0;
    let lastValidationShort = 'Calibrating';
    let manualGuide = false;
    let reducedMotion = false;
    let highContrast = false;
    let soundOn = false;
    let sandboxStartTime = 0;
    let animStartMs = performance.now();
    let lastFrameMs = performance.now();

    // Live camera / SmartSpectra bridge state
    let mediaStream = null;
    let trackReader = null;
    let frameLoopActive = false;
    let lastSentTsUs = 0;
    let frameEpochOffsetUs = null;
    let fpsWindowStartMs = 0;
    let fpsFrameCount = 0;
    let currentCaptureFps = 0;
    let baseSdkStatus = 'Calibrating Camera...';
    let nextReplyId = 1;
    const pendingAcks = new Map();
    let bridgeAttached = false;

    const appBridge = window.breathcraftApp;
    const sdkBridge = window.__smartspectraBridge;

    // Event hooks from SignalEngine
    engine.onLantern(() => {
        world.spawnLantern();
        audio.playLanternChime();
    });
    engine.onRipple(({ kind }) => {
        world.spawnRipple(kind);
        audio.playRippleTick();
    });

    function showModalError(msg) {
        if (!msg) {
            modalError.classList.add('hidden');
            modalError.textContent = '';
            return;
        }
        modalError.textContent = msg;
        modalError.classList.remove('hidden');
    }

    function setHint(text) {
        if (!text) {
            hintPill.classList.add('hidden');
            hintPill.textContent = '';
            return;
        }
        hintPill.textContent = text;
        hintPill.classList.remove('hidden');
    }

    function updateStartButtonState() {
        btnStartLive.disabled = !chkCameraConsent.checked;
        if (btnStartVideo) {
            btnStartVideo.disabled = !chkCameraConsent.checked;
        }
    }

    function describeValidation(code, sdkHint) {
        switch (code) {
            case 0:
                return { short: 'aligned', guide: 'Aligned! Hold steady and breathe naturally', state: 'aligned' };
            case 1:
                return { short: 'no face', guide: 'Sit directly in front of the camera', state: 'warn' };
            case 2:
                return { short: '2+ faces', guide: 'Keep only one person in frame', state: 'warn' };
            case 3:
                return { short: 'center face', guide: 'Move left or right to center your face in the oval', state: 'warn' };
            case 4:
                return { short: 'distance', guide: 'Adjust distance so your head fits the oval', state: 'warn' };
            case 5:
                return { short: 'too dark', guide: 'Add brighter light in front of your face', state: 'warn' };
            case 6:
                return { short: 'too bright', guide: 'Reduce bright light behind or on your face', state: 'warn' };
            case 7:
                return { short: 'show chest', guide: 'Move back or tilt camera down so your upper chest is visible', state: 'warn' };
            case 10:
                return { short: 'tuning', guide: 'Camera auto-tuning... hold still for a moment', state: 'warn' };
            case 11:
                return { short: 'low fps', guide: 'Brighter front light helps camera keep 30 fps', state: 'warn' };
            case 12:
                return { short: 'hold still', guide: 'Pause movement so pulse and breathing can lock', state: 'warn' };
            case 13:
                return { short: 'move back', guide: 'Move back slightly so head + shoulders fit', state: 'warn' };
            case 14:
                return { short: 'move closer', guide: 'Move closer so your face fills the oval', state: 'warn' };
            case 15:
                return { short: 'move down', guide: 'Move down slightly (or tilt camera up) into the oval', state: 'warn' };
            case 16:
                return { short: 'move up', guide: 'Move up slightly (or tilt camera down) into the oval', state: 'warn' };
            case 17:
                return { short: 'look front', guide: 'Face forward and look toward the camera', state: 'warn' };
            default:
                return { short: 'adjust', guide: sdkHint || 'Center your face in the oval and show upper chest', state: 'warn' };
        }
    }

    function syncCameraViewUI() {
        selfViewWrap.classList.toggle('front-guide', frontGuideMode);
        btnDockSelfView.textContent = frontGuideMode ? 'Dock to Corner' : 'Center Guide';
        btnFrontGuide.classList.toggle('active', frontGuideMode && selfViewVisible);
        btnSelfView.classList.toggle('active', selfViewVisible);
        btnSelfView.textContent = selfViewVisible ? 'Hide Self-View' : 'Show Self-View';
            if (mode === 'live' || mode === 'video') {
                selfViewWrap.classList.toggle('hidden', !selfViewVisible);
            }
    }

    function toggleFillLight(forceState) {
        fillLightOn = typeof forceState === 'boolean' ? forceState : !fillLightOn;
        fillLightOverlay.classList.toggle('hidden', !fillLightOn);
        btnFillLight.classList.toggle('active', fillLightOn);
        btnFillLight.textContent = fillLightOn ? 'Fill Light: On' : 'Fill Light';
        btnFillLightMini.textContent = fillLightOn ? 'Light: On' : 'Fill Light';
    }

    // Initialize config from Electron main process
    async function initConfig() {
        if (!appBridge) return;
        try {
            const cfg = await appBridge.getConfig();
            if (cfg.hasEnvKey) {
                apiKeyInput.value = cfg.apiKey;
                envKeyStatus.textContent = `Loaded SMARTSPECTRA_API_KEY from local .env (SDK v${cfg.sdkVersion}).`;
            }
            chkTelemetry.checked = Boolean(cfg.defaultTelemetry);
            if (appBridge.onFileEvent) {
                appBridge.onFileEvent((msg) => handleBridgeMessage(msg));
            }
        } catch (err) {
            console.warn('[breathcraft] config load failed:', err.message || err);
        }
    }

    function sendBridgeControl(payload) {
        return new Promise((resolve, reject) => {
            if (!sdkBridge) {
                reject(new Error('SmartSpectra preload bridge is unavailable.'));
                return;
            }
            const replyId = nextReplyId++;
            const timer = setTimeout(() => {
                pendingAcks.delete(replyId);
                reject(new Error('SmartSpectra IPC timed out waiting for main process.'));
            }, 25000);
            pendingAcks.set(replyId, {
                resolve: (val) => { clearTimeout(timer); resolve(val); },
                reject: (err) => { clearTimeout(timer); reject(err); },
            });
            sdkBridge.postMessage({ ...payload, replyId });
        });
    }

    function handleBridgeMessage(msg) {
        if (!msg || typeof msg !== 'object') return;
        switch (msg.kind) {
            case 'ack': {
                const pending = pendingAcks.get(msg.replyId);
                if (!pending) return;
                pendingAcks.delete(msg.replyId);
                if (msg.ok) pending.resolve(msg.payload);
                else pending.reject(new Error((msg.error && msg.error.message) || 'SmartSpectra IPC error'));
                return;
            }
            case 'processingStatus': {
                const S = appBridge.sdkConstants.ProcessingStatus;
                const labels = {
                    [S.kUninitialized]: 'SDK Initializing',
                    [S.kIdle]: 'SDK Idle',
                    [S.kStarting]: 'Calibrating Camera...',
                    [S.kRunning]: 'Live SmartSpectra Running',
                    [S.kStopping]: 'Stopping...',
                    [S.kError]: 'SDK Error',
                };
                baseSdkStatus = labels[msg.status] || `SDK Status ${msg.status}`;
                sdkStatusText.textContent = (msg.status === S.kRunning && currentCaptureFps > 0)
                    ? `${baseSdkStatus} · ${currentCaptureFps} fps`
                    : baseSdkStatus;
                if (msg.status === S.kError) {
                    stopFramePumpOnly();
                    btnRetryCamera.classList.remove('hidden');
                }
                return;
            }
            case 'validationStatus': {
                const info = describeValidation(msg.code, msg.hint);
                lastValidationShort = info.short;
                framingBadge.textContent = info.guide;
                framingBadge.className = `framing-badge ${info.state}`;
                framingSvg.setAttribute('class', `framing-svg ${info.state}`);
                setHint(msg.code === 0 ? '' : info.guide);
                return;
            }
            case 'metrics': {
                if (!appBridge || !msg.buffer) return;
                const parsed = appBridge.decodeMetrics(msg.buffer);
                if (parsed) {
                    engine.ingestSignal(parsed, Date.now());
                }
                return;
            }
            case 'nativeFps': {
                currentCaptureFps = typeof msg.fps === 'number' ? msg.fps : 0;
                fpsBadge.textContent = `${currentCaptureFps} fps`;
                fpsBadge.className = currentCaptureFps >= 20 ? 'fps-badge ok' : 'fps-badge low';
                if (mode === 'live' && baseSdkStatus === 'Live SmartSpectra Running') {
                    sdkStatusText.textContent = `${baseSdkStatus} · ${currentCaptureFps} fps`;
                }
                return;
            }
            case 'videoFrame': {
                if (!msg.buffer || !msg.width || !msg.height) return;
                if (cameraCanvas.width !== msg.width || cameraCanvas.height !== msg.height) {
                    cameraCanvas.width = msg.width;
                    cameraCanvas.height = msg.height;
                }
                const bytes = msg.buffer instanceof Uint8Array
                    ? msg.buffer
                    : (ArrayBuffer.isView(msg.buffer)
                        ? new Uint8Array(msg.buffer.buffer, msg.buffer.byteOffset, msg.buffer.byteLength)
                        : new Uint8Array(msg.buffer));
                const imgData = new ImageData(new Uint8ClampedArray(bytes), msg.width, msg.height);
                cameraCanvasCtx.putImageData(imgData, 0, 0);
                return;
            }
            case 'error': {
                const lowFpsCode = appBridge && appBridge.sdkConstants && appBridge.sdkConstants.SmartSpectraErrorCode
                    ? appBridge.sdkConstants.SmartSpectraErrorCode.kSustainedLowFrameRate
                    : 14;
                if (msg.code === lowFpsCode) {
                    stopFramePumpOnly();
                    btnRetryCamera.classList.remove('hidden');
                    baseSdkStatus = 'Low Camera FPS';
                    sdkStatusText.textContent = baseSdkStatus;
                    setHint('Camera FPS dipped too low for reliable measurement. Add brighter front lighting and click Retry Camera.');
                } else {
                    setHint(`SmartSpectra notice: ${msg.message || 'Check camera and API key.'}`);
                    baseSdkStatus = 'SDK Notice';
                    sdkStatusText.textContent = baseSdkStatus;
                    if (msg.retryable) {
                        btnRetryCamera.classList.remove('hidden');
                    }
                }
                return;
            }
            default:
                return;
        }
    }

    async function startLiveMode() {
        showModalError('');
        if (!chkCameraConsent.checked) {
            showModalError('Please check the camera consent box before starting live sensing.');
            return;
        }
        const key = apiKeyInput.value.trim();
        if (!key) {
            showModalError('Please enter your Presage SmartSpectra API key (or choose Try Sandbox Preview).');
            return;
        }
        if (!appBridge || !appBridge.startNativeCamera) {
            showModalError('SmartSpectra native camera bridge is unavailable. Launch the app via npm start.');
            return;
        }

        if (startingLive) return;
        startingLive = true;
        btnRetryCamera.classList.add('hidden');
        btnStartLive.disabled = true;
        btnStartLive.textContent = 'Starting Camera...';

        try {
            await appBridge.setConsent(true);
            await appBridge.setApiKey(key);

            cameraVideo.classList.add('hidden');
            cameraCanvas.classList.remove('hidden');
            selfViewVisible = true;
            frontGuideMode = true;
            lastValidationShort = 'Calibrating';
            fpsBadge.textContent = '-- fps';
            fpsBadge.className = 'fps-badge';
            framingBadge.textContent = 'Fit your face in the oval and show upper chest';
            framingBadge.className = 'framing-badge';
            framingSvg.setAttribute('class', 'framing-svg');
            syncCameraViewUI();
            selfViewWrap.classList.remove('hidden');

            const C = appBridge.sdkConstants;
            includePulseMetric = Boolean(chkIncludePulse && chkIncludePulse.checked);
            // Default to CPU-native breathingMetrics [0, 1, 2]; Pulse (15) is opt-in for Vulkan GPUs
            const requestedMetrics = includePulseMetric
                ? [...C.breathingMetrics, 15]
                : [...C.breathingMetrics];
            const enableTelemetry = Boolean(chkTelemetry.checked);

            await appBridge.startNativeCamera({
                apiKey: key,
                requestedMetrics,
                enableTelemetry,
            });

            engine.grantConsent({ mode: 'live', enableTelemetry });
            mode = 'live';
            consentModal.classList.add('hidden');
            hud.classList.remove('hidden');
            modeBanner.textContent = enableTelemetry
                ? 'LIVE NATIVE SMARTSPECTRA CAMERA (Telemetry: On)'
                : 'LIVE NATIVE SMARTSPECTRA CAMERA (Telemetry: Off · Local Session)';
            modeBanner.className = 'mode-banner live';
            baseSdkStatus = 'Calibrating Camera...';
            sdkStatusText.textContent = baseSdkStatus;
        } catch (err) {
            await stopLiveResources();
            showModalError(`Could not start live SmartSpectra session: ${err.message || err}`);
        } finally {
            startingLive = false;
            btnStartLive.disabled = !chkCameraConsent.checked;
            btnStartLive.textContent = 'Start Live SmartSpectra Camera';
        }
    }

    async function startVideoFileMode() {
        showModalError('');
        if (!chkCameraConsent.checked) {
            showModalError('Please check the consent box before analyzing a video file.');
            return;
        }
        const key = apiKeyInput.value.trim();
        if (!key) {
            showModalError('Please enter your Presage SmartSpectra API key first.');
            return;
        }
        if (!appBridge || !appBridge.pickVideoFile || !appBridge.startFileSession) {
            showModalError('SmartSpectra video file bridge is unavailable. Launch via npm start.');
            return;
        }

        btnStartVideo.disabled = true;
        btnStartVideo.textContent = 'Opening Video...';

        try {
            const picked = await appBridge.pickVideoFile();
            if (picked.canceled || !picked.filePath) {
                return;
            }
            await appBridge.setApiKey(key);
            const C = appBridge.sdkConstants;
            const enableTelemetry = Boolean(chkTelemetry.checked);

            cameraCanvas.classList.add('hidden');
            cameraVideo.classList.remove('hidden');
            cameraVideo.srcObject = null;
            cameraVideo.src = picked.fileUrl;
            cameraVideo.loop = false;
            cameraVideo.play().catch(() => {});

            await appBridge.startFileSession({
                filePath: picked.filePath,
                apiKey: key,
                requestedMetrics: (includePulseMetric = Boolean(chkIncludePulse && chkIncludePulse.checked))
                    ? [...C.breathingMetrics, 15]
                    : [...C.breathingMetrics],
                enableTelemetry,
            });

            engine.grantConsent({ mode: 'live', enableTelemetry });
            mode = 'video';
            selfViewVisible = true;
            frontGuideMode = false;
            lastValidationShort = 'Analyzing';
            fpsBadge.textContent = '30 fps file';
            fpsBadge.className = 'fps-badge ok';
            framingBadge.textContent = 'Analyzing recorded video via SmartSpectra SDK';
            framingBadge.className = 'framing-badge';
            framingSvg.setAttribute('class', 'framing-svg');
            syncCameraViewUI();
            selfViewWrap.classList.remove('hidden');

            consentModal.classList.add('hidden');
            hud.classList.remove('hidden');
            modeBanner.textContent = 'REAL SMARTSPECTRA VIDEO ANALYSIS (Official SDK)';
            modeBanner.className = 'mode-banner live';
            baseSdkStatus = 'Analyzing Video...';
            sdkStatusText.textContent = baseSdkStatus;
            btnRetryCamera.classList.add('hidden');
            setHint('Running real Presage SmartSpectra Breathing + Pulse analysis on your selected video.');
        } catch (err) {
            await stopLiveResources();
            showModalError(`Could not analyze video file: ${err.message || err}`);
        } finally {
            btnStartVideo.disabled = !chkCameraConsent.checked;
            btnStartVideo.textContent = 'Analyze 30 FPS Video (.mp4)';
        }
    }

    function startFramePump(stream, pixelFormatRgba) {
        const tracks = stream.getVideoTracks();
        if (tracks.length === 0 || typeof MediaStreamTrackProcessor === 'undefined') {
            setHint('Frame pump unavailable on this runtime; verify Electron version.');
            return;
        }
        const clonedTrack = tracks[0].clone();
        const processor = new MediaStreamTrackProcessor({ track: clonedTrack });
        trackReader = processor.readable.getReader();
        frameLoopActive = true;

        const off = new OffscreenCanvas(1, 1);
        const offCtx = off.getContext('2d', { willReadFrequently: true });
        frameEpochOffsetUs = null;
        fpsWindowStartMs = performance.now();
        fpsFrameCount = 0;
        currentCaptureFps = 0;
        diagFpsLogCount = 0;
        diagFpsLastLogMs = fpsWindowStartMs;

        (async () => {
            try {
                while (frameLoopActive) {
                    const { done, value: vf } = await trackReader.read();
                    if (done || !vf) break;
                    try {
                        if (!frameLoopActive) break;
                        if (off.width !== vf.codedWidth || off.height !== vf.codedHeight) {
                            off.width = vf.codedWidth;
                            off.height = vf.codedHeight;
                        }
                        offCtx.drawImage(vf, 0, 0);
                        const imageData = offCtx.getImageData(0, 0, vf.codedWidth, vf.codedHeight);
                        const rawUs = Math.floor(vf.timestamp || 0);
                        if (frameEpochOffsetUs === null) {
                            frameEpochOffsetUs = Math.floor(Date.now() * 1000) - rawUs;
                        }
                        const candidateUs = rawUs + frameEpochOffsetUs;
                        const tsUs = candidateUs > lastSentTsUs ? candidateUs : lastSentTsUs + 1;
                        lastSentTsUs = tsUs;

                        sdkBridge.postMessage({
                            kind: 'frame',
                            buffer: imageData.data.buffer,
                            width: vf.codedWidth,
                            height: vf.codedHeight,
                            stride: vf.codedWidth * 4,
                            pixelFormat: pixelFormatRgba,
                            timestampUs: tsUs,
                        });

                        fpsFrameCount += 1;
                        const nowMs = performance.now();
                        if (nowMs - fpsWindowStartMs >= 1000) {
                            currentCaptureFps = Math.round((fpsFrameCount * 1000) / (nowMs - fpsWindowStartMs));
                            fpsFrameCount = 0;
                            fpsWindowStartMs = nowMs;
                            fpsBadge.textContent = `${currentCaptureFps} fps`;
                            fpsBadge.className = currentCaptureFps >= 20 ? 'fps-badge ok' : 'fps-badge low';
                            if (mode === 'live' && baseSdkStatus === 'Live SmartSpectra Running') {
                                sdkStatusText.textContent = `${baseSdkStatus} · ${currentCaptureFps} fps`;
                            }
                            if (appBridge && appBridge.logDiag && diagFpsLogCount < 5 && (nowMs - diagFpsLastLogMs >= 3000)) {
                                diagFpsLastLogMs = nowMs;
                                diagFpsLogCount += 1;
                                appBridge.logDiag(`capture fps=${currentCaptureFps} (${vf.codedWidth}x${vf.codedHeight})`);
                            }
                        }
                    } finally {
                        vf.close();
                    }
                }
            } catch (err) {
                console.warn('[breathcraft] frame pump stopped:', err.message || err);
            } finally {
                try { clonedTrack.stop(); } catch { /* ignore */ }
            }
        })();
    }

    function stopFramePumpOnly() {
        frameLoopActive = false;
        if (trackReader) {
            const reader = trackReader;
            trackReader = null;
            try { reader.cancel().catch(() => {}); } catch { /* ignore */ }
        }
    }

    async function stopLiveResources() {
        frameLoopActive = false;
        if (trackReader) {
            try { await trackReader.cancel(); } catch { /* ignore */ }
            trackReader = null;
        }
        if (mediaStream) {
            for (const track of mediaStream.getTracks()) {
                try { track.stop(); } catch { /* ignore */ }
            }
            mediaStream = null;
        }
        cameraVideo.srcObject = null;
        cameraVideo.removeAttribute('src');
        cameraVideo.load();
        cameraCanvasCtx.clearRect(0, 0, cameraCanvas.width, cameraCanvas.height);
        cameraCanvas.classList.add('hidden');
        cameraVideo.classList.remove('hidden');
        selfViewWrap.classList.add('hidden');
        if (sdkBridge && bridgeAttached) {
            try {
                await sendBridgeControl({ kind: 'stop' });
            } catch { /* ignore during teardown */ }
        }
        if (appBridge && appBridge.stopFileSession) {
            try { await appBridge.stopFileSession(); } catch { /* ignore */ }
        }
        if (appBridge) {
            try { await appBridge.setConsent(false); } catch { /* ignore */ }
        }
    }

    function startSandboxMode() {
        showModalError('');
        mode = 'sandbox';
        sandboxStartTime = performance.now() / 1000;
        engine.grantConsent({ mode: 'sandbox', enableTelemetry: false });
        consentModal.classList.add('hidden');
        hud.classList.remove('hidden');
        selfViewWrap.classList.add('hidden');
        modeBanner.textContent = 'SANDBOX PREVIEW (NOT LIVE CAMERA)';
        modeBanner.className = 'mode-banner sandbox';
        sdkStatusText.textContent = 'Simulated Bio-Signals';
        setHint('Preview mode cycles calm and brisk paces automatically to demonstrate Lantern Cove.');
    }

    async function pauseAndWipeSession() {
        await stopLiveResources();
        engine.revokeConsentAndWipe();
        mode = 'idle';
        manualGuide = false;
        currentCaptureFps = 0;
        lastValidationShort = 'Calibrating';
        baseSdkStatus = 'Calibrating Camera...';
        btnRetryCamera.classList.add('hidden');
        btnGuide.classList.remove('active');
        setHint('');
        hud.classList.add('hidden');
        modeBanner.className = 'mode-banner hidden';
        consentModal.classList.remove('hidden');
        updateHud(engine.getSnapshot());
    }

    function updateHud(snap) {
        breathVal.textContent = snap.breathingRate !== null ? snap.breathingRate.toFixed(1) : '--';
        const confPct = snap.breathingConfidence <= 1
            ? Math.round(snap.breathingConfidence * 100)
            : Math.round(snap.breathingConfidence);
        breathSub.textContent = snap.breathingRate !== null
            ? (snap.breathingStable ? 'RPM · stable' : (confPct > 0 ? `RPM · ${confPct}%` : 'RPM · live'))
            : 'RPM';

        if (mode === 'sandbox' || includePulseMetric) {
            pulseLabel.textContent = 'Pulse';
            pulseVal.textContent = snap.pulseRate !== null ? Math.round(snap.pulseRate) : '--';
            pulseSub.textContent = snap.hrvRmssd !== null
                ? `BPM · HRV ${Math.round(snap.hrvRmssd)}ms`
                : 'BPM';
        } else {
            pulseLabel.textContent = 'Breath Wave';
            const waveNow = snap.breathingWave || 0;
            const delta = waveNow - prevBreathWave;
            prevBreathWave = waveNow;
            pulseVal.textContent = snap.breathingRate === null
                ? '--'
                : (delta > 0.015 ? 'Inhale' : (delta < -0.015 ? 'Exhale' : 'Steady'));
            pulseSub.textContent = snap.breathingRate !== null ? 'Chest Trace' : 'Waiting';
        }

        if (mode === 'live' || mode === 'video') {
            exprVal.textContent = lastValidationShort;
            blinkSub.textContent = snap.breathingRate !== null ? 'Tracking Live' : 'Align Face + Chest';
        } else {
            exprVal.textContent = snap.talking
                ? 'talking'
                : (snap.blinking
                    ? 'blinking'
                    : (snap.expression && snap.expression !== 'neutral' ? snap.expression : 'calm'));
            blinkSub.textContent = `Ripples: ${snap.rippleCount}`;
        }
        lanternVal.textContent = String(snap.lanternsLit);
        lanternFill.style.width = `${Math.round(snap.lanternProgress * 100)}%`;
        calmVal.textContent = `${Math.round(snap.calmness * 100)}%`;
        streakSub.textContent = `Streak: ${Math.floor(snap.calmStreakSec)}s`;
    }

    // UI event listeners
    chkCameraConsent.addEventListener('change', updateStartButtonState);
    btnStartLive.addEventListener('click', startLiveMode);
    if (btnStartVideo) btnStartVideo.addEventListener('click', startVideoFileMode);
    btnStartSandbox.addEventListener('click', startSandboxMode);

    btnGuide.addEventListener('click', () => {
        manualGuide = !manualGuide;
        btnGuide.classList.toggle('active', manualGuide);
        engine.setManualGuide(manualGuide);
    });

    btnFrontGuide.addEventListener('click', () => {
        if (!selfViewVisible) {
            selfViewVisible = true;
            frontGuideMode = true;
        } else {
            frontGuideMode = !frontGuideMode;
        }
        syncCameraViewUI();
    });

    btnFillLight.addEventListener('click', () => toggleFillLight());
    btnFillLightMini.addEventListener('click', () => toggleFillLight());

    btnDockSelfView.addEventListener('click', () => {
        frontGuideMode = !frontGuideMode;
        syncCameraViewUI();
    });

    btnSelfView.addEventListener('click', () => {
        selfViewVisible = !selfViewVisible;
        syncCameraViewUI();
    });

    btnReducedMotion.addEventListener('click', () => {
        reducedMotion = !reducedMotion;
        btnReducedMotion.classList.toggle('active', reducedMotion);
        world.setAccessibility({ reducedMotion });
    });

    btnHighContrast.addEventListener('click', () => {
        highContrast = !highContrast;
        btnHighContrast.classList.toggle('active', highContrast);
        document.body.classList.toggle('high-contrast', highContrast);
        world.setAccessibility({ highContrast });
    });

    btnSound.addEventListener('click', () => {
        soundOn = !soundOn;
        audio.setEnabled(soundOn);
        btnSound.classList.toggle('active', soundOn);
        btnSound.textContent = soundOn ? 'Sound: On' : 'Sound: Off';
    });

    btnRetryCamera.addEventListener('click', async () => {
        btnRetryCamera.classList.add('hidden');
        setHint('Restarting live SmartSpectra camera session...');
        await stopLiveResources();
        await startLiveMode();
    });

    btnResetSession.addEventListener('click', pauseAndWipeSession);

    window.addEventListener('resize', () => world.resize());
    window.addEventListener('beforeunload', () => {
        frameLoopActive = false;
        if (mediaStream) {
            for (const track of mediaStream.getTracks()) {
                try { track.stop(); } catch { /* ignore */ }
            }
        }
        if (sdkBridge && bridgeAttached) {
            try { sdkBridge.postMessage({ kind: 'destroy' }); } catch { /* ignore */ }
            try { sdkBridge.close(); } catch { /* ignore */ }
        }
    });

    // Main 60 FPS animation loop
    function loop(nowMs) {
        const dt = Math.min(0.1, (nowMs - lastFrameMs) / 1000);
        lastFrameMs = nowMs;
        const timeSec = (nowMs - animStartMs) / 1000;

        if (mode === 'sandbox') {
            const elapsed = nowMs / 1000 - sandboxStartTime;
            engine.ingestSignal(createSandboxTick(elapsed), Date.now());
        }

        const snap = mode === 'idle' ? engine.getSnapshot() : engine.step(dt, Date.now());
        if (mode !== 'live' || nowMs - lastLiveCanvasRenderMs >= 33) {
            lastLiveCanvasRenderMs = nowMs;
            world.render(snap, dt, timeSec);
        }
        audio.update(snap.stormIntensity, timeSec);

        if (mode !== 'idle') {
            updateHud(snap);
        }

        requestAnimationFrame(loop);
    }

    initConfig();
    updateStartButtonState();
    requestAnimationFrame(loop);
}());
