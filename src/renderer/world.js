/*
 * BreathCraft - Lantern Cove HTML5 Canvas Renderer
 * Renders a cozy bio-responsive ocean cove that calms, clears clouds, and
 * launches glowing paper lanterns as breathing & pulse steadiness grows.
 * Includes a full Reduced-Motion Accessibility Mode.
 */
(function (root) {
    'use strict';

    function lerp(a, b, t) {
        return a + (b - a) * t;
    }

    function lerpColor(c1, c2, t) {
        const r = Math.round(lerp(c1[0], c2[0], t));
        const g = Math.round(lerp(c1[1], c2[1], t));
        const b = Math.round(lerp(c1[2], c2[2], t));
        return `rgb(${r}, ${g}, ${b})`;
    }

    function getBreathPhase(timeSec) {
        // Gentle 4-4-6 paced breathing cycle (14 seconds total)
        const cycle = 14;
        const p = timeSec % cycle;
        if (p < 4) {
            return { label: 'Inhale', frac: p / 4, scale: 0.56 + 0.44 * (p / 4), secondsLeft: Math.ceil(4 - p) };
        }
        if (p < 8) {
            return { label: 'Hold', frac: (p - 4) / 4, scale: 1.0, secondsLeft: Math.ceil(8 - p) };
        }
        const ex = (p - 8) / 6;
        return { label: 'Exhale', frac: ex, scale: 1.0 - 0.44 * ex, secondsLeft: Math.ceil(14 - p) };
    }

    class LanternCoveWorld {
        constructor(canvas) {
            this.canvas = canvas;
            this.ctx = canvas.getContext('2d');
            this.width = 1280;
            this.height = 800;
            this.dpr = 1;
            this.reducedMotion = false;
            this.highContrast = false;

            this.stars = [];
            this.clouds = [];
            this.rain = [];
            this.lanterns = [];
            this.ripples = [];
            this.fireflies = [];

            this._seedEntities();
            this.resize();
        }

        _seedEntities() {
            this.stars = Array.from({ length: 110 }, () => ({
                x: Math.random(),
                y: Math.random() * 0.52,
                r: 0.7 + Math.random() * 1.9,
                twinkle: Math.random() * Math.PI * 2,
                speed: 0.6 + Math.random() * 1.4,
            }));

            this.clouds = Array.from({ length: 7 }, (_, i) => ({
                x: i / 7 + Math.random() * 0.1,
                y: 0.08 + Math.random() * 0.25,
                w: 170 + Math.random() * 160,
                h: 48 + Math.random() * 34,
                speed: 0.004 + Math.random() * 0.008,
            }));

            this.rain = Array.from({ length: 120 }, () => ({
                x: Math.random(),
                y: Math.random(),
                len: 14 + Math.random() * 20,
                speed: 0.55 + Math.random() * 0.45,
            }));

            this.fireflies = Array.from({ length: 24 }, () => ({
                x: Math.random(),
                y: 0.46 + Math.random() * 0.24,
                phase: Math.random() * Math.PI * 2,
                size: 1.5 + Math.random() * 2.2,
            }));

            // Seed two initial gentle drifting lanterns so the cove already feels warm
            this.lanterns = [
                this._createLantern(0.28, 0.48, 0.85),
                this._createLantern(0.68, 0.36, 0.7),
            ];
        }

        _createLantern(xNorm, yNorm, scale = 1) {
            return {
                x: xNorm ?? 0.22 + Math.random() * 0.56,
                y: yNorm ?? 0.66,
                vx: (Math.random() - 0.5) * 0.012,
                vy: 0.022 + Math.random() * 0.014,
                swayPhase: Math.random() * Math.PI * 2,
                scale: scale * (0.85 + Math.random() * 0.38),
                hue: 32 + Math.random() * 16,
                alpha: 0.0,
            };
        }

        spawnLantern() {
            this.lanterns.push(this._createLantern(0.28 + Math.random() * 0.44, 0.68, 1.08));
            if (this.lanterns.length > 26) {
                this.lanterns.shift();
            }
        }

        spawnRipple(kind = 'blink') {
            const x = 0.25 + Math.random() * 0.5;
            const y = 0.73 + Math.random() * 0.19;
            this.ripples.push({
                x,
                y,
                age: 0,
                maxAge: 2.8,
                color: kind === 'happy' ? '255, 224, 130' : (kind === 'surprise' ? '147, 240, 255' : '186, 230, 253'),
            });
            if (this.ripples.length > 10) {
                this.ripples.shift();
            }
        }

        setAccessibility({ reducedMotion, highContrast }) {
            if (typeof reducedMotion === 'boolean') this.reducedMotion = reducedMotion;
            if (typeof highContrast === 'boolean') this.highContrast = highContrast;
        }

        resize() {
            const rect = this.canvas.getBoundingClientRect();
            this.dpr = 1;
            this.width = Math.max(320, Math.floor(rect.width || window.innerWidth));
            this.height = Math.max(240, Math.floor(rect.height || window.innerHeight));
            this.canvas.width = Math.floor(this.width * this.dpr);
            this.canvas.height = Math.floor(this.height * this.dpr);
            this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
        }

        render(state, dt, timeSec) {
            const ctx = this.ctx;
            const w = this.width;
            const h = this.height;
            const calm = state.calmness ?? 0.45;
            const storm = state.stormIntensity ?? (1 - calm);
            const horizonY = h * 0.62;

            // Update entities when motion is enabled
            if (!this.reducedMotion) {
                for (const c of this.clouds) {
                    c.x += c.speed * (0.5 + storm * 2.2) * dt;
                    if (c.x > 1.25) c.x = -0.25;
                }
                for (const drop of this.rain) {
                    drop.y += drop.speed * (0.7 + storm * 1.4) * dt;
                    drop.x -= 0.08 * storm * dt;
                    if (drop.y > 0.96) {
                        drop.y = -0.05;
                        drop.x = Math.random() * 1.15;
                    }
                }
                for (const l of this.lanterns) {
                    l.alpha = Math.min(1, l.alpha + dt * 0.8);
                    l.y -= l.vy * (0.6 + calm * 0.5) * dt;
                    l.x += (l.vx + Math.sin(timeSec * 0.9 + l.swayPhase) * 0.008) * dt;
                    if (l.y < 0.06) {
                        l.y = 0.68;
                        l.x = 0.24 + Math.random() * 0.52;
                        l.alpha = 0;
                    }
                }
                for (let i = this.ripples.length - 1; i >= 0; i--) {
                    this.ripples[i].age += dt;
                    if (this.ripples[i].age >= this.ripples[i].maxAge) {
                        this.ripples.splice(i, 1);
                    }
                }
            }

            // Reduced-motion mode: calm static gradient + focused breathing orb
            if (this.reducedMotion) {
                const bg = ctx.createLinearGradient(0, 0, 0, h);
                bg.addColorStop(0, this.highContrast ? '#020617' : '#0b1730');
                bg.addColorStop(1, this.highContrast ? '#0f172a' : '#132d46');
                ctx.fillStyle = bg;
                ctx.fillRect(0, 0, w, h);
                this._drawStaticHorizon(ctx, w, h, horizonY, calm);
                this._drawBreathingOrb(ctx, w * 0.5, h * 0.46, Math.min(w, h) * 0.22, timeSec, state, true);
                return;
            }

            // 1. Sky gradient (stormy slate -> tranquil aurora twilight)
            const sky = ctx.createLinearGradient(0, 0, 0, horizonY);
            sky.addColorStop(0, lerpColor([10, 16, 30], [11, 24, 52], calm));
            sky.addColorStop(0.55, lerpColor([28, 39, 60], [26, 56, 86], calm));
            sky.addColorStop(1, lerpColor([46, 58, 76], [70, 92, 118], calm));
            ctx.fillStyle = sky;
            ctx.fillRect(0, 0, w, horizonY + 12);

            // 2. Soft aurora glow when calm climbs above 0.45
            if (calm > 0.35) {
                const auroraAlpha = Math.min(0.45, (calm - 0.35) * 0.72);
                const grad = ctx.createRadialGradient(w * 0.52, horizonY * 0.36, 20, w * 0.52, horizonY * 0.36, w * 0.48);
                grad.addColorStop(0, `rgba(74, 222, 198, ${auroraAlpha * 0.85})`);
                grad.addColorStop(0.45, `rgba(129, 140, 248, ${auroraAlpha * 0.48})`);
                grad.addColorStop(1, 'rgba(15, 23, 42, 0)');
                ctx.fillStyle = grad;
                ctx.fillRect(0, 0, w, horizonY);
            }

            // 3. Twinkling stars
            for (const s of this.stars) {
                const twinkle = 0.45 + 0.55 * Math.sin(timeSec * s.speed + s.twinkle);
                const alpha = twinkle * (0.2 + calm * 0.8);
                ctx.fillStyle = `rgba(255, 250, 235, ${alpha.toFixed(3)})`;
                ctx.beginPath();
                ctx.arc(s.x * w, s.y * h, s.r, 0, Math.PI * 2);
                ctx.fill();
            }

            // 4. Moon with gentle breathing halo
            const moonX = w * 0.78;
            const moonY = h * 0.19;
            const moonHalo = ctx.createRadialGradient(moonX, moonY, 18, moonX, moonY, 115 + calm * 55);
            moonHalo.addColorStop(0, `rgba(255, 244, 214, ${0.22 + calm * 0.3})`);
            moonHalo.addColorStop(1, 'rgba(255, 244, 214, 0)');
            ctx.fillStyle = moonHalo;
            ctx.beginPath();
            ctx.arc(moonX, moonY, 170, 0, Math.PI * 2);
            ctx.fill();

            ctx.fillStyle = `rgba(255, 249, 230, ${0.55 + calm * 0.42})`;
            ctx.beginPath();
            ctx.arc(moonX, moonY, 28, 0, Math.PI * 2);
            ctx.fill();

            // 5. Drifting clouds
            for (const c of this.clouds) {
                const cx = c.x * w;
                const cy = c.y * h;
                const cloudAlpha = 0.12 + storm * 0.44;
                ctx.fillStyle = `rgba(22, 30, 46, ${cloudAlpha.toFixed(3)})`;
                ctx.beginPath();
                ctx.ellipse(cx, cy, c.w * 0.5, c.h * 0.5, 0, 0, Math.PI * 2);
                ctx.ellipse(cx - c.w * 0.25, cy + 8, c.w * 0.32, c.h * 0.42, 0, 0, Math.PI * 2);
                ctx.ellipse(cx + c.w * 0.28, cy + 6, c.w * 0.34, c.h * 0.4, 0, 0, Math.PI * 2);
                ctx.fill();
            }

            // 6. Distant mountains & headland cliff
            this._drawMountainsAndLighthouse(ctx, w, h, horizonY, calm, timeSec);

            // 7. Rising paper lanterns (behind foreground waves)
            for (const l of this.lanterns) {
                this._drawLantern(ctx, l.x * w, l.y * h, l.scale, l.hue, l.alpha);
            }

            // 8. Layered sinusoidal ocean waves
            const oceanBg = ctx.createLinearGradient(0, horizonY, 0, h);
            oceanBg.addColorStop(0, lerpColor([20, 32, 50], [22, 52, 78], calm));
            oceanBg.addColorStop(1, lerpColor([6, 11, 20], [9, 21, 38], calm));
            ctx.fillStyle = oceanBg;
            ctx.fillRect(0, horizonY, w, h - horizonY);

            // Moon shimmer on the water
            for (let i = 0; i < 9; i++) {
                const wy = horizonY + 14 + i * ((h - horizonY) / 10);
                const shimmerW = 36 + i * 16 + Math.sin(timeSec * 1.4 + i) * 14 * (0.4 + storm);
                ctx.fillStyle = `rgba(255, 240, 200, ${(0.04 + calm * 0.08).toFixed(3)})`;
                ctx.fillRect(moonX - shimmerW / 2, wy, shimmerW, 2.5);
            }

            // Lantern reflections on water
            for (const l of this.lanterns) {
                const lx = l.x * w;
                const distFromHorizon = Math.max(0, horizonY - l.y * h);
                const refY = horizonY + Math.min(h - horizonY - 20, 12 + distFromHorizon * 0.42);
                ctx.fillStyle = `rgba(255, 198, 105, ${(l.alpha * 0.16).toFixed(3)})`;
                ctx.beginPath();
                ctx.ellipse(lx, refY, 16 * l.scale, 3.5, 0, 0, Math.PI * 2);
                ctx.fill();
            }

            const waveLayers = 5;
            for (let i = 0; i < waveLayers; i++) {
                const frac = i / waveLayers;
                const baseY = horizonY + frac * (h - horizonY) * 0.9 + 8;
                const amp = (4 + i * 2.5) * (0.3 + storm * 1.85);
                const freq = 0.008 + i * 0.0022;
                const speed = (0.75 + i * 0.25) * (0.55 + storm * 1.35);

                ctx.beginPath();
                ctx.moveTo(0, h);
                for (let x = 0; x <= w; x += 18) {
                    const y = baseY
                        + Math.sin(x * freq + timeSec * speed + i) * amp
                        + Math.cos(x * freq * 1.7 - timeSec * speed * 0.65) * (amp * 0.35);
                    ctx.lineTo(x, y);
                }
                ctx.lineTo(w, h);
                ctx.closePath();

                const fillAlpha = 0.32 + i * 0.11;
                ctx.fillStyle = i % 2 === 0
                    ? `rgba(${Math.round(lerp(15, 18, calm))}, ${Math.round(lerp(28, 48, calm))}, ${Math.round(lerp(48, 72, calm))}, ${fillAlpha})`
                    : `rgba(${Math.round(lerp(9, 12, calm))}, ${Math.round(lerp(18, 34, calm))}, ${Math.round(lerp(34, 56, calm))}, ${fillAlpha})`;
                ctx.fill();

                // Soft foam crest when stormy
                if (storm > 0.38 && i >= 1) {
                    ctx.strokeStyle = `rgba(210, 232, 250, ${((storm - 0.38) * 0.26).toFixed(3)})`;
                    ctx.lineWidth = 1.5;
                    ctx.stroke();
                }
            }

            // 9. Expanding water ripples on live blink/expression cues
            for (const r of this.ripples) {
                const t = r.age / r.maxAge;
                const radX = 14 + t * 90;
                const radY = 4 + t * 24;
                ctx.strokeStyle = `rgba(${r.color}, ${((1 - t) * 0.62).toFixed(3)})`;
                ctx.lineWidth = 2;
                ctx.beginPath();
                ctx.ellipse(r.x * w, r.y * h, radX, radY, 0, 0, Math.PI * 2);
                ctx.stroke();
            }

            // 10. Warm fireflies drifting near shore when calm is rising
            if (calm > 0.42) {
                for (const f of this.fireflies) {
                    const fx = f.x * w + Math.sin(timeSec * 0.6 + f.phase) * 20;
                    const fy = f.y * h + Math.cos(timeSec * 0.8 + f.phase) * 14;
                    const glow = (0.35 + 0.65 * Math.sin(timeSec * 2 + f.phase)) * ((calm - 0.42) * 1.4);
                    ctx.fillStyle = `rgba(255, 226, 130, ${Math.min(0.9, glow).toFixed(3)})`;
                    ctx.beginPath();
                    ctx.arc(fx, fy, f.size, 0, Math.PI * 2);
                    ctx.fill();
                }
            }

            // 11. Subtle rain streaks when stormy
            if (storm > 0.22) {
                const rainAlpha = Math.min(0.42, (storm - 0.22) * 0.55);
                ctx.strokeStyle = `rgba(195, 220, 245, ${rainAlpha.toFixed(3)})`;
                ctx.lineWidth = 1.25;
                ctx.beginPath();
                for (const drop of this.rain) {
                    const rx = drop.x * w;
                    const ry = drop.y * h;
                    ctx.moveTo(rx, ry);
                    ctx.lineTo(rx - 5 * storm, ry + drop.len);
                }
                ctx.stroke();
            }

            // 12. Visual 4-4-6 Breathing Orb (when calm dips or manually enabled)
            if (state.showBreathingGuide) {
                this._drawBreathingOrb(ctx, w * 0.5, h * 0.43, Math.min(w, h) * 0.16, timeSec, state, false);
            }
        }

        _drawStaticHorizon(ctx, w, h, horizonY, calm) {
            ctx.fillStyle = 'rgba(255, 226, 140, 0.08)';
            ctx.fillRect(0, horizonY - 2, w, 4);
            ctx.fillStyle = `rgba(30, 64, 96, ${0.4 + calm * 0.25})`;
            ctx.fillRect(0, horizonY, w, h - horizonY);
        }

        _drawMountainsAndLighthouse(ctx, w, h, horizonY, calm, timeSec) {
            // Soft far mountains
            ctx.fillStyle = lerpColor([18, 28, 44], [22, 42, 68], calm);
            ctx.beginPath();
            ctx.moveTo(0, horizonY + 4);
            ctx.lineTo(w * 0.14, horizonY - 68);
            ctx.lineTo(w * 0.28, horizonY - 24);
            ctx.lineTo(w * 0.42, horizonY - 54);
            ctx.lineTo(w * 0.58, horizonY - 12);
            ctx.lineTo(w * 0.72, horizonY - 46);
            ctx.lineTo(w * 0.88, horizonY - 18);
            ctx.lineTo(w, horizonY - 42);
            ctx.lineTo(w, horizonY + 4);
            ctx.closePath();
            ctx.fill();

            // Left rocky cliff + cozy lighthouse
            const lx = w * 0.13;
            const ly = horizonY - 46;
            ctx.fillStyle = '#0f172a';
            ctx.beginPath();
            ctx.moveTo(0, horizonY + 8);
            ctx.lineTo(0, horizonY - 42);
            ctx.lineTo(lx - 18, ly);
            ctx.lineTo(lx + 42, ly + 8);
            ctx.lineTo(w * 0.25, horizonY + 8);
            ctx.closePath();
            ctx.fill();

            // Lighthouse tower
            ctx.fillStyle = '#e2e8f0';
            ctx.beginPath();
            ctx.moveTo(lx - 8, ly + 2);
            ctx.lineTo(lx - 5, ly - 52);
            ctx.lineTo(lx + 5, ly - 52);
            ctx.lineTo(lx + 8, ly + 2);
            ctx.closePath();
            ctx.fill();

            // Red cozy stripe
            ctx.fillStyle = '#ef4444';
            ctx.fillRect(lx - 6.5, ly - 32, 13, 12);

            // Lantern room cap
            ctx.fillStyle = '#1e293b';
            ctx.beginPath();
            ctx.moveTo(lx - 9, ly - 52);
            ctx.lineTo(lx, ly - 63);
            ctx.lineTo(lx + 9, ly - 52);
            ctx.closePath();
            ctx.fill();

            // Warm beam sweeping softly across the cove
            const sweep = Math.sin(timeSec * 0.45) * 0.35 + 0.25;
            const beamLen = w * 0.34;
            const beamGrad = ctx.createLinearGradient(lx, ly - 50, lx + beamLen, ly - 50 + beamLen * sweep);
            beamGrad.addColorStop(0, `rgba(255, 224, 130, ${0.28 + calm * 0.16})`);
            beamGrad.addColorStop(1, 'rgba(255, 224, 130, 0)');
            ctx.fillStyle = beamGrad;
            ctx.beginPath();
            ctx.moveTo(lx, ly - 50);
            ctx.lineTo(lx + beamLen, ly - 80 + beamLen * sweep * 0.4);
            ctx.lineTo(lx + beamLen, ly - 10 + beamLen * sweep * 0.4);
            ctx.closePath();
            ctx.fill();

            // Warm beacon glow
            ctx.fillStyle = '#fde68a';
            ctx.beginPath();
            ctx.arc(lx, ly - 50, 5.5, 0, Math.PI * 2);
            ctx.fill();
        }

        _drawLantern(ctx, x, y, scale, hue, alpha) {
            const rw = 11 * scale;
            const rh = 15 * scale;
            const glow = ctx.createRadialGradient(x, y, 2, x, y, 42 * scale);
            glow.addColorStop(0, `hsla(${hue}, 96%, 72%, ${(alpha * 0.72).toFixed(3)})`);
            glow.addColorStop(0.5, `hsla(${hue}, 92%, 60%, ${(alpha * 0.24).toFixed(3)})`);
            glow.addColorStop(1, `hsla(${hue}, 90%, 55%, 0)`);
            ctx.fillStyle = glow;
            ctx.beginPath();
            ctx.arc(x, y, 42 * scale, 0, Math.PI * 2);
            ctx.fill();

            ctx.fillStyle = `hsla(${hue}, 95%, 74%, ${(alpha * 0.95).toFixed(3)})`;
            ctx.beginPath();
            ctx.roundRect(x - rw, y - rh, rw * 2, rh * 2, 6 * scale);
            ctx.fill();

            ctx.fillStyle = `hsla(${hue + 8}, 100%, 90%, ${(alpha * 0.9).toFixed(3)})`;
            ctx.beginPath();
            ctx.arc(x, y + rh * 0.2, 4.5 * scale, 0, Math.PI * 2);
            ctx.fill();
        }

        _drawBreathingOrb(ctx, cx, cy, maxRadius, timeSec, state, isReduced) {
            const phase = getBreathPhase(timeSec);
            const r = isReduced ? maxRadius * 0.78 : maxRadius * phase.scale;

            // Outer translucent guide ring
            ctx.strokeStyle = this.highContrast ? 'rgba(255, 255, 255, 0.75)' : 'rgba(186, 230, 253, 0.45)';
            ctx.lineWidth = this.highContrast ? 4 : 2.5;
            ctx.beginPath();
            ctx.arc(cx, cy, maxRadius, 0, Math.PI * 2);
            ctx.stroke();

            // Progress arc
            ctx.strokeStyle = '#5eead4';
            ctx.lineWidth = 4.5;
            ctx.beginPath();
            ctx.arc(cx, cy, maxRadius, -Math.PI / 2, -Math.PI / 2 + phase.frac * Math.PI * 2);
            ctx.stroke();

            // Soft glowing core orb
            const orbGrad = ctx.createRadialGradient(cx, cy, 8, cx, cy, r);
            orbGrad.addColorStop(0, this.highContrast ? 'rgba(255, 255, 255, 0.95)' : 'rgba(153, 246, 228, 0.85)');
            orbGrad.addColorStop(0.65, this.highContrast ? 'rgba(94, 234, 212, 0.65)' : 'rgba(56, 189, 248, 0.42)');
            orbGrad.addColorStop(1, 'rgba(56, 189, 248, 0.05)');
            ctx.fillStyle = orbGrad;
            ctx.beginPath();
            ctx.arc(cx, cy, r, 0, Math.PI * 2);
            ctx.fill();

            // Crisp phase label
            ctx.fillStyle = this.highContrast ? '#020617' : '#f8fafc';
            ctx.font = '700 22px "Segoe UI", system-ui, sans-serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(phase.label, cx, cy - 8);

            ctx.fillStyle = this.highContrast ? '#0f172a' : 'rgba(241, 245, 249, 0.9)';
            ctx.font = '600 15px "Segoe UI", system-ui, sans-serif';
            ctx.fillText(`${phase.secondsLeft}s · Calmness ${Math.round((state.calmness || 0) * 100)}%`, cx, cy + 18);
        }
    }

    root.LanternCoveWorld = LanternCoveWorld;
}(window));
