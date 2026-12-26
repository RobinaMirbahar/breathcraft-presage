/*
 * BreathCraft Bio-Signal State Engine
 * Pure JavaScript module usable in both the Electron renderer and Node tests.
 *
 * Non-medical disclaimer: This engine maps general rhythmic cues into creative
 * visual parameters (ocean calmness, lanterns, breathing orb). It performs
 * zero diagnosis, treatment, or clinical assessment.
 */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory();
    } else {
        root.BreathCraftEngine = factory();
    }
}(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    function clamp(val, min, max) {
        return Math.min(max, Math.max(min, val));
    }

    /**
     * Build SmartSpectra SDK initialization options safely.
     * Defaults enableTelemetry to false unless explicitly opted in.
     */
    function buildSdkOptions({ apiKey, requestedMetrics, enableTelemetry = false } = {}) {
        return {
            apiKey: typeof apiKey === 'string' ? apiKey.trim() : '',
            requestedMetrics: Array.isArray(requestedMetrics) ? [...requestedMetrics] : [0, 1, 2, 15],
            enableAccumulatedOutput: false,
            enableTelemetry: Boolean(enableTelemetry),
        };
    }

    /**
     * Map breathing rate (RPM) and pulse rate (BPM) to a gentle target calmness [0..1].
     * Steady paced breathing (~6 to 15 RPM) and relaxed pulse (~55 to 82 BPM) lift calmness.
     */
    function computeTargetCalmness(breathingRate, pulseRate) {
        let breathScore = 0.55;
        if (typeof breathingRate === 'number' && Number.isFinite(breathingRate) && breathingRate > 0) {
            if (breathingRate >= 5.5 && breathingRate <= 14.5) {
                // Peak calm around 6 to 12 RPM
                const dist = Math.max(0, Math.abs(breathingRate - 9.5) - 2.5);
                breathScore = clamp(1.0 - dist * 0.08, 0.72, 1.0);
            } else if (breathingRate > 14.5) {
                breathScore = clamp(0.72 - (breathingRate - 14.5) * 0.06, 0.08, 0.72);
            } else {
                // Very low reading (might still be settling)
                breathScore = 0.58;
            }
        }

        let pulseScore = 0.6;
        if (typeof pulseRate === 'number' && Number.isFinite(pulseRate) && pulseRate > 0) {
            if (pulseRate <= 78) {
                pulseScore = clamp(0.95 - Math.max(0, pulseRate - 64) * 0.012, 0.76, 0.96);
            } else {
                pulseScore = clamp(0.76 - (pulseRate - 78) * 0.018, 0.14, 0.76);
            }
        }

        // If both signals present, weight breathing slightly higher for active bio-feedback
        const hasBreath = typeof breathingRate === 'number' && breathingRate > 0;
        const hasPulse = typeof pulseRate === 'number' && pulseRate > 0;
        if (hasBreath && hasPulse) return clamp(breathScore * 0.62 + pulseScore * 0.38, 0, 1);
        if (hasBreath) return clamp(breathScore, 0, 1);
        if (hasPulse) return clamp(pulseScore, 0, 1);
        return 0.5;
    }

    function createInitialState() {
        return {
            consentGranted: false,
            mode: 'idle', // 'idle' | 'live' | 'sandbox'
            enableTelemetry: false,

            // Smoothed physiological cues (in-memory only)
            pulseRate: null,
            pulseConfidence: 0,
            pulseStable: false,

            breathingRate: null,
            breathingConfidence: 0,
            breathingStable: false,
            breathingWave: 0,

            hrvRmssd: null,
            expression: 'neutral',
            expressionConfidence: 0,
            blinking: false,
            talking: false,

            // World state parameters
            calmness: 0.45,
            stormIntensity: 0.55,
            calmStreakSec: 0,
            lanternsLit: 0,
            showBreathingGuide: false,
            manualGuideEnabled: false,
            lastRippleAt: 0,
            rippleCount: 0,
            lastExpressionCue: 'calm',
            lastSignalAt: 0,
        };
    }

    class SignalEngine {
        constructor(options = {}) {
            this.calmThreshold = options.calmThreshold ?? 0.65;
            this.guideThreshold = options.guideThreshold ?? 0.48;
            this.lanternIntervalSec = options.lanternIntervalSec ?? 10;
            this.emaAlpha = options.emaAlpha ?? 0.22;
            this.state = createInitialState();
            this._prevBlinking = false;
            this._prevExpression = 'neutral';
            this._lanternProgressSec = 0;
            this._onLanternCallbacks = [];
            this._onRippleCallbacks = [];
        }

        onLantern(cb) {
            if (typeof cb === 'function') this._onLanternCallbacks.push(cb);
            return this;
        }

        onRipple(cb) {
            if (typeof cb === 'function') this._onRippleCallbacks.push(cb);
            return this;
        }

        grantConsent({ mode = 'live', enableTelemetry = false } = {}) {
            this.state.consentGranted = true;
            this.state.mode = mode === 'sandbox' ? 'sandbox' : 'live';
            this.state.enableTelemetry = Boolean(enableTelemetry);
            return this.getSnapshot();
        }

        setManualGuide(enabled) {
            this.state.manualGuideEnabled = Boolean(enabled);
            this.state.showBreathingGuide = this.state.manualGuideEnabled || this.state.calmness < this.guideThreshold;
            return this.getSnapshot();
        }

        revokeConsentAndWipe() {
            this.state = createInitialState();
            this._prevBlinking = false;
            this._prevExpression = 'neutral';
            this._lanternProgressSec = 0;
            return this.getSnapshot();
        }

        /**
         * Ingest a decoded SmartSpectra signal packet (or sandbox packet).
         * Ignored cleanly unless consentGranted is true.
         */
        ingestSignal(packet, nowMs = Date.now()) {
            if (!this.state.consentGranted || !packet || typeof packet !== 'object') {
                return false;
            }

            const a = this.emaAlpha;

            if (typeof packet.pulseRate === 'number' && Number.isFinite(packet.pulseRate) && packet.pulseRate > 25 && packet.pulseRate < 220) {
                this.state.pulseRate = this.state.pulseRate === null
                    ? packet.pulseRate
                    : this.state.pulseRate * (1 - a) + packet.pulseRate * a;
                this.state.pulseConfidence = packet.pulseConfidence ?? this.state.pulseConfidence;
                this.state.pulseStable = Boolean(packet.pulseStable);
            }

            if (typeof packet.breathingRate === 'number' && Number.isFinite(packet.breathingRate) && packet.breathingRate > 2 && packet.breathingRate < 60) {
                this.state.breathingRate = this.state.breathingRate === null
                    ? packet.breathingRate
                    : this.state.breathingRate * (1 - a) + packet.breathingRate * a;
                this.state.breathingConfidence = packet.breathingConfidence ?? this.state.breathingConfidence;
                this.state.breathingStable = Boolean(packet.breathingStable);
            }

            if (typeof packet.breathingWave === 'number' && Number.isFinite(packet.breathingWave)) {
                this.state.breathingWave = clamp(packet.breathingWave, -2, 2);
            }

            if (typeof packet.hrvRmssd === 'number' && Number.isFinite(packet.hrvRmssd) && packet.hrvRmssd >= 0) {
                this.state.hrvRmssd = this.state.hrvRmssd === null
                    ? packet.hrvRmssd
                    : this.state.hrvRmssd * (1 - a) + packet.hrvRmssd * a;
            }

            // Detect blink or expression edge transitions for subtle water ripples
            const isBlinking = Boolean(packet.blinking);
            this.state.blinking = isBlinking;
            this.state.talking = Boolean(packet.talking);

            if (isBlinking && !this._prevBlinking) {
                this._triggerRipple('blink', nowMs);
            }
            this._prevBlinking = isBlinking;

            if (typeof packet.expression === 'string' && packet.expression !== 'unspecified') {
                const expr = packet.expression.toLowerCase();
                this.state.expression = expr;
                this.state.expressionConfidence = typeof packet.expressionConfidence === 'number'
                    ? packet.expressionConfidence
                    : this.state.expressionConfidence;
                if (expr !== this._prevExpression && (expr === 'happy' || expr === 'surprise')) {
                    this._triggerRipple(expr, nowMs);
                }
                this._prevExpression = expr;
            }

            this.state.lastSignalAt = nowMs;
            return true;
        }

        _triggerRipple(kind, nowMs) {
            this.state.lastRippleAt = nowMs;
            this.state.rippleCount += 1;
            this.state.lastExpressionCue = kind;
            for (const cb of this._onRippleCallbacks) {
                cb({ kind, nowMs, rippleCount: this.state.rippleCount });
            }
        }

        /**
         * Advance world smoothness, calm streak, lantern launches, and breathing guide.
         */
        step(dtSec, nowMs = Date.now()) {
            if (!this.state.consentGranted) {
                return this.getSnapshot();
            }
            const dt = clamp(Number.isFinite(dtSec) ? dtSec : 0, 0, 1.0);
            const targetCalm = computeTargetCalmness(this.state.breathingRate, this.state.pulseRate);

            // Smooth ocean transition speed (~1.8s response curve)
            const blend = 1 - Math.exp(-dt * 1.15);
            this.state.calmness = clamp(this.state.calmness + (targetCalm - this.state.calmness) * blend, 0, 1);
            this.state.stormIntensity = clamp(1 - this.state.calmness, 0, 1);

            if (this.state.calmness >= this.calmThreshold) {
                this.state.calmStreakSec += dt;
                this._lanternProgressSec += dt;
                while (this._lanternProgressSec >= this.lanternIntervalSec) {
                    this._lanternProgressSec -= this.lanternIntervalSec;
                    this.state.lanternsLit += 1;
                    for (const cb of this._onLanternCallbacks) {
                        cb({ lanternsLit: this.state.lanternsLit, calmness: this.state.calmness, nowMs });
                    }
                }
            } else if (this.state.calmness < this.calmThreshold - 0.1) {
                // Softly decay streak rather than harshly resetting to zero
                this.state.calmStreakSec = Math.max(0, this.state.calmStreakSec - dt * 0.45);
                this._lanternProgressSec = Math.max(0, this._lanternProgressSec - dt * 0.25);
            }

            this.state.showBreathingGuide = this.state.manualGuideEnabled || this.state.calmness < this.guideThreshold;
            return this.getSnapshot();
        }

        getLanternProgress() {
            return clamp(this._lanternProgressSec / this.lanternIntervalSec, 0, 1);
        }

        getSnapshot() {
            return {
                ...this.state,
                lanternProgress: this.getLanternProgress(),
            };
        }
    }

    /**
     * Clearly labeled Sandbox Preview signal generator (NOT live camera data).
     * Cycles smoothly between a brisk/stormy pace and a calm/lantern-lighting pace
     * so anyone without a webcam or API key can preview BreathCraft's response curve.
     */
    function createSandboxTick(elapsedSec) {
        const t = Math.max(0, Number.isFinite(elapsedSec) ? elapsedSec : 0);
        // Smooth 50s cycle: starts mildly brisk (~18 RPM), calms into ~9 RPM
        const waveCycle = Math.sin(t * 0.125 - Math.PI / 2) * 0.5 + 0.5;
        const breathingRate = 18.5 - waveCycle * 9.8 + Math.sin(t * 0.7) * 0.4;
        const pulseRate = 88 - waveCycle * 22 + Math.sin(t * 0.9) * 1.4;
        const breathingWave = Math.sin(t * (2 * Math.PI * (breathingRate / 60)));
        const hrvRmssd = 28 + waveCycle * 30;
        const blinkPulse = (Math.floor(t) % 7 === 0) && ((t % 1) < 0.25);
        const isHappy = waveCycle > 0.72;

        return {
            breathingRate,
            breathingConfidence: 88,
            breathingStable: true,
            breathingWave,
            pulseRate,
            pulseConfidence: 91,
            pulseStable: true,
            hrvRmssd,
            blinking: blinkPulse,
            talking: false,
            expression: isHappy ? 'happy' : 'neutral',
            expressionConfidence: isHappy ? 78 : 70,
            expressionStable: true,
        };
    }

    return {
        SignalEngine,
        buildSdkOptions,
        computeTargetCalmness,
        createSandboxTick,
        clamp,
    };
}));
