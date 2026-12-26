/*
 * BreathCraft Ambient Audio (Pure Web Audio API, zero external assets).
 * Muted by default until the user explicitly toggles Sound On.
 */
(function (root) {
    'use strict';

    class CozyAudio {
        constructor() {
            this.enabled = false;
            this.ctx = null;
            this.masterGain = null;
            this.surfFilter = null;
            this.surfGain = null;
            this._noteIdx = 0;
            this._pentatonic = [329.63, 392.0, 440.0, 523.25, 587.33, 659.25];
        }

        _init() {
            if (this.ctx) return;
            const AudioCtx = window.AudioContext || window.webkitAudioContext;
            if (!AudioCtx) return;

            this.ctx = new AudioCtx();
            this.masterGain = this.ctx.createGain();
            this.masterGain.gain.value = 0.0;
            this.masterGain.connect(this.ctx.destination);

            // Soft brown/pink-ish filtered noise for ocean surf
            const bufLen = this.ctx.sampleRate * 3;
            const noiseBuf = this.ctx.createBuffer(1, bufLen, this.ctx.sampleRate);
            const data = noiseBuf.getChannelData(0);
            let lastOut = 0.0;
            for (let i = 0; i < bufLen; i++) {
                const white = Math.random() * 2 - 1;
                data[i] = (lastOut + 0.02 * white) / 1.02;
                lastOut = data[i];
                data[i] *= 2.8;
            }

            const surfSource = this.ctx.createBufferSource();
            surfSource.buffer = noiseBuf;
            surfSource.loop = true;

            this.surfFilter = this.ctx.createBiquadFilter();
            this.surfFilter.type = 'lowpass';
            this.surfFilter.frequency.value = 380;

            this.surfGain = this.ctx.createGain();
            this.surfGain.gain.value = 0.14;

            surfSource.connect(this.surfFilter);
            this.surfFilter.connect(this.surfGain);
            this.surfGain.connect(this.masterGain);
            surfSource.start();
        }

        setEnabled(enabled) {
            this.enabled = Boolean(enabled);
            if (this.enabled) {
                this._init();
                if (this.ctx && this.ctx.state === 'suspended') {
                    this.ctx.resume().catch(() => {});
                }
            }
            if (this.ctx && this.masterGain) {
                const now = this.ctx.currentTime;
                this.masterGain.gain.cancelScheduledValues(now);
                this.masterGain.gain.setTargetAtTime(this.enabled ? 0.55 : 0.0, now, 0.35);
            }
            return this.enabled;
        }

        update(stormIntensity, timeSec) {
            if (!this.enabled || !this.ctx || !this.surfFilter || !this.surfGain) return;
            const now = this.ctx.currentTime;
            const waveLfo = Math.sin(timeSec * 0.45) * 0.5 + 0.5;
            const targetFreq = 260 + stormIntensity * 420 + waveLfo * 140;
            const targetVol = 0.08 + stormIntensity * 0.14 + waveLfo * 0.05;
            this.surfFilter.frequency.setTargetAtTime(targetFreq, now, 0.2);
            this.surfGain.gain.setTargetAtTime(targetVol, now, 0.2);
        }

        playLanternChime() {
            if (!this.enabled || !this.ctx || !this.masterGain) return;
            const now = this.ctx.currentTime;
            const freq = this._pentatonic[this._noteIdx % this._pentatonic.length];
            this._noteIdx += 1;

            const osc = this.ctx.createOscillator();
            const overtone = this.ctx.createOscillator();
            const gain = this.ctx.createGain();

            osc.type = 'sine';
            osc.frequency.setValueAtTime(freq, now);
            overtone.type = 'triangle';
            overtone.frequency.setValueAtTime(freq * 2, now);

            const overGain = this.ctx.createGain();
            overGain.gain.value = 0.16;

            gain.gain.setValueAtTime(0.0001, now);
            gain.gain.exponentialRampToValueAtTime(0.18, now + 0.06);
            gain.gain.exponentialRampToValueAtTime(0.0001, now + 2.8);

            osc.connect(gain);
            overtone.connect(overGain);
            overGain.connect(gain);
            gain.connect(this.masterGain);

            osc.start(now);
            overtone.start(now);
            osc.stop(now + 3.0);
            overtone.stop(now + 3.0);
        }

        playRippleTick() {
            if (!this.enabled || !this.ctx || !this.masterGain) return;
            const now = this.ctx.currentTime;
            const osc = this.ctx.createOscillator();
            const gain = this.ctx.createGain();
            osc.type = 'sine';
            osc.frequency.setValueAtTime(520, now);
            osc.frequency.exponentialRampToValueAtTime(760, now + 0.14);
            gain.gain.setValueAtTime(0.0001, now);
            gain.gain.exponentialRampToValueAtTime(0.04, now + 0.02);
            gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.25);
            osc.connect(gain);
            gain.connect(this.masterGain);
            osc.start(now);
            osc.stop(now + 0.28);
        }
    }

    root.CozyAudio = CozyAudio;
}(window));
