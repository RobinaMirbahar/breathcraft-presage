'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
    SignalEngine,
    buildSdkOptions,
    computeTargetCalmness,
    createSandboxTick,
} = require('../src/renderer/signalEngine.js');

test('consent gate rejects signal updates until consent is granted', () => {
    const engine = new SignalEngine();
    const accepted = engine.ingestSignal({ pulseRate: 68, breathingRate: 10 }, 1000);
    assert.equal(accepted, false);
    const snap = engine.getSnapshot();
    assert.equal(snap.consentGranted, false);
    assert.equal(snap.pulseRate, null);
    assert.equal(snap.breathingRate, null);
});

test('revokeConsentAndWipe resets all in-memory physiological and world state', () => {
    const engine = new SignalEngine({ lanternIntervalSec: 5 });
    engine.grantConsent({ mode: 'live', enableTelemetry: false });
    engine.ingestSignal({ pulseRate: 66, breathingRate: 9.5, blinking: true, expression: 'happy' }, 1000);
    for (let i = 0; i < 12; i++) {
        engine.step(0.6, 1000 + i * 600);
    }
    assert.ok(engine.getSnapshot().lanternsLit >= 1);
    assert.ok(engine.getSnapshot().rippleCount >= 1);

    const wiped = engine.revokeConsentAndWipe();
    assert.equal(wiped.consentGranted, false);
    assert.equal(wiped.mode, 'idle');
    assert.equal(wiped.pulseRate, null);
    assert.equal(wiped.breathingRate, null);
    assert.equal(wiped.lanternsLit, 0);
    assert.equal(wiped.calmStreakSec, 0);
    assert.equal(wiped.rippleCount, 0);
});

test('steady paced breathing calms ocean and launches glowing lanterns', () => {
    const engine = new SignalEngine({ lanternIntervalSec: 10, calmThreshold: 0.65 });
    let lanternEvents = 0;
    engine.onLantern(() => { lanternEvents += 1; });
    engine.grantConsent({ mode: 'live', enableTelemetry: false });

    for (let i = 0; i < 40; i++) {
        engine.ingestSignal({ pulseRate: 64, breathingRate: 9.5 }, i * 500);
        engine.step(0.5, i * 500);
    }
    const snap = engine.getSnapshot();
    assert.ok(snap.calmness >= 0.8, `expected calmness >= 0.8, got ${snap.calmness}`);
    assert.ok(snap.stormIntensity <= 0.2, `expected stormIntensity <= 0.2, got ${snap.stormIntensity}`);
    assert.ok(snap.calmStreakSec >= 10, `expected calmStreakSec >= 10, got ${snap.calmStreakSec}`);
    assert.ok(snap.lanternsLit >= 1, `expected at least 1 lantern, got ${snap.lanternsLit}`);
    assert.equal(lanternEvents, snap.lanternsLit);
    assert.equal(snap.showBreathingGuide, false);
});

test('elevated breathing and pulse gently activate the visual breathing guide', () => {
    const engine = new SignalEngine({ guideThreshold: 0.48 });
    engine.grantConsent({ mode: 'live', enableTelemetry: false });

    for (let i = 0; i < 30; i++) {
        engine.ingestSignal({ pulseRate: 104, breathingRate: 23 }, i * 400);
        engine.step(0.4, i * 400);
    }
    const snap = engine.getSnapshot();
    assert.ok(snap.calmness < 0.48, `expected calmness < 0.48, got ${snap.calmness}`);
    assert.equal(snap.showBreathingGuide, true);
    assert.ok(snap.stormIntensity > 0.52);
});

test('blink and happy expression edge transitions emit cove water ripples', () => {
    const engine = new SignalEngine();
    const events = [];
    engine.onRipple((e) => events.push(e.kind));
    engine.grantConsent({ mode: 'live', enableTelemetry: false });

    engine.ingestSignal({ blinking: true, expression: 'neutral' }, 100);
    // Repeated blinking=true should not re-trigger on same blink
    engine.ingestSignal({ blinking: true, expression: 'neutral' }, 200);
    engine.ingestSignal({ blinking: false, expression: 'happy' }, 300);

    assert.deepEqual(events, ['blink', 'happy']);
    assert.equal(engine.getSnapshot().rippleCount, 2);
});

test('buildSdkOptions defaults enableTelemetry to false for privacy-first setup', () => {
    const defaults = buildSdkOptions({ apiKey: '  demo-key  ' });
    assert.equal(defaults.apiKey, 'demo-key');
    assert.equal(defaults.enableTelemetry, false);
    assert.equal(defaults.enableAccumulatedOutput, false);
    assert.ok(defaults.requestedMetrics.includes(2)); // BREATHING_RATE
    assert.ok(defaults.requestedMetrics.includes(15)); // PULSE_RATE

    const optedIn = buildSdkOptions({ apiKey: 'demo-key', enableTelemetry: true });
    assert.equal(optedIn.enableTelemetry, true);
});

test('computeTargetCalmness ranks relaxed signals higher than brisk signals', () => {
    const calmScore = computeTargetCalmness(9.5, 64);
    const briskScore = computeTargetCalmness(22, 102);
    assert.ok(calmScore > 0.85);
    assert.ok(briskScore < 0.35);
    assert.ok(calmScore > briskScore);
});

test('createSandboxTick produces smooth realistic simulated metrics', () => {
    const early = createSandboxTick(0);
    const calm = createSandboxTick(25);
    assert.ok(early.breathingRate > calm.breathingRate);
    assert.ok(early.pulseRate > calm.pulseRate);
    assert.equal(early.expressionStable, true);
});
