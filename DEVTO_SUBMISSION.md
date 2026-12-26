---
title: "BreathCraft: A Cozy Bio-Responsive Ocean Cove Powered by Presage SmartSpectra SDK"
published: false
tags: devchallenge, presagechallenge, electron, wellbeing
---

*This is a submission for the [Presage SmartSpectra SDK Challenge: Round Two](https://dev.to/challenges/presage-2026-12-09)*

## What I Built

**BreathCraft** is a cozy, bio-responsive desktop world built with Electron and the official [Presage SmartSpectra Docs](https://smartspectra.presagetech.com/docs) (`@smartspectra/node-sdk@3.5.0`).

Sitting in front of a standard webcam with no wearables, your live **breathing rate** and **chest breath wave** directly shape *Lantern Cove* in real time:
- Steady, relaxed breathing calms stormy waves, clears drifting clouds, reveals a twilight aurora and fireflies, and launches glowing paper lanterns into the sky every 10 seconds of calm.
- When breathing trends brisk, a gentle 4-4-6 visual breathing orb glides in to pace you back smoothly with zero alarming red warnings.
- An optional checkbox enables live **Pulse Rate** (`PULSE_RATE`, metric `15`) on Vulkan-capable GPUs, macOS, and Linux, while defaulting to Presage's 100% CPU-native breathing bundle on Windows.

## Demo

**Watch the Live Demo Video (MP4):** [BreathCraft Live Native SmartSpectra Demo (`v1.0.0`)](https://github.com/RobinaMirbahar/breathcraft-presage/releases/download/v1.0.0/final.mp4) ([GitHub Release](https://github.com/RobinaMirbahar/breathcraft-presage/releases/tag/v1.0.0))

![BreathCraft live native SmartSpectra session at 26 fps](assets/breathcraft-live-demo.jpg)

Verified live on Windows x64 with `@smartspectra/node-sdk@3.5.0`:
- **Live Native SmartSpectra Running:** `26 fps` (`30 fps` peak), `Telemetry: Off`, 100% local session.
- **Breathing:** `15.0 RPM · stable` with live **Breath Wave** (`Chest Trace`).
- **Camera Framing Guide:** Centered **FACE** oval and **UPPER CHEST** outline glowing teal (`Aligned! Hold steady and breathe naturally`).
- **Calmness:** `68%` (`Streak: 9s`, 1 second from launching a glowing paper lantern).

## Code

Public GitHub repository: [github.com/RobinaMirbahar/breathcraft-presage](https://github.com/RobinaMirbahar/breathcraft-presage)

Quick start:
```bash
git clone https://github.com/RobinaMirbahar/breathcraft-presage.git
cd breathcraft-presage
npm install
cp .env.example .env   # add SMARTSPECTRA_API_KEY (or paste in the consent modal)
npm start
npm test               # 8/8 unit tests passing
```

## How It Responds to Human Signals

BreathCraft follows the [Desktop Starting Point (Node.js and Electron)](https://smartspectra.presagetech.com/docs/nodejs) using the official [SmartSpectra on GitHub](https://github.com/Presage-Security/SmartSpectra) SDK (`@smartspectra/node-sdk@3.5.0`):

- **Zero-IPC native capture (`src/main.js`):** Runs `sdk.useCamera(CameraSelection.default, { width: 640, height: 480, fps: 30 })` directly in the Electron main process, removing Chromium's `getUserMedia` + `OffscreenCanvas` + `1.23 MB` per-frame IPC overhead. Sends lightweight `videoOutput` frames downsampled to 10 FPS for the live mirrored Camera Framing Guide canvas.
- **Recorded video analysis (`sdk.useFile()`):** Includes **Analyze 30 FPS Video (.mp4)** so users can also analyze a 30 FPS phone clip directly through SmartSpectra's official file pipeline (`interframeDelayMs: 33`).
- **Safe preload bridge (`src/preload.js`):** Imports constants from `@smartspectra/node-sdk/renderer` and decodes protobuf `Metrics` via `decodeMetrics()` from `@smartspectra/node-sdk/messages` with cross-realm `Uint8Array` coercion.
- **Signal-to-world engine (`src/renderer/signalEngine.js`):** Applies EMA smoothing (`alpha = 0.22`) so natural breath-to-breath variation stays fluid. Steady breathing (~6 to 14.5 RPM) lifts `calmness` (`0` to `1`), lowers `stormIntensity`, shifts sky colors, and launches a glowing paper lantern every 10 seconds at `calmness >= 0.65`.

## Real-World Windows Debugging Highlights

Testing live on a non-Vulkan Windows laptop uncovered four real engineering lessons baked straight into BreathCraft:

1. **Zero-IPC native capture doubled throughput (`15 fps` to `26-30 fps`):** Browser `MediaStreamTrackProcessor` + `OffscreenCanvas` + IPC frame cloning plateaued at 15 fps. Switching to main-process `sdk.useCamera()` locked capture at 26 to 30 fps.
2. **Stale Windows CNG key self-healing:** After a first session on `@smartspectra/node-sdk@3.5.0`, `%LOCALAPPDATA%\Presage\Physiology\com_presagetech_smartspectra_emd\emd\device_keys.secure` can fail `NCryptDecrypt` (`-2146893815`) on restart, causing `device_id is required for remote model download`. `clearStaleWindowsEmdKeyStore()` cleans it automatically before binding the SDK.
3. **Vulkan-free CPU default:** On laptops without Vulkan drivers, optional models (`expressions-inference`, `phasic-bp-inference`) fail with `ErrorIncompatibleDriver`. Defaulting to Presage's CPU-native `breathingMetrics` (`[0, 1, 2]`) eliminates those errors while keeping `PULSE_RATE` (`15`) one click away in the consent modal.
4. **Software-compositor tuning:** Replaced heavy `backdrop-filter: blur()` HUD cards with crisp translucent panels, pinned canvas `dpr = 1`, and added a 1-click full-screen **Fill Light** softbox for dim indoor lighting.

## Prize Categories

Entering **Top Overall** plus both category tracks:
- **Best Game or Interactive Experience:** Live breathing rate and chest trace directly transform weather, aurora, ocean waves, fireflies, and lantern-lighting progression inside an atmospheric HTML5 Canvas world.
- **Best Accessibility or Wellbeing Use:**
  - **Sample-style Camera Framing Guide:** Centered **FACE + UPPER CHEST** SVG overlay with clear real-time guidance across all 17 Presage `ValidationCode` states (`Move down`, `Move up`, `Move back`, `Show upper chest`, `Add brighter light`, `Aligned! Hold steady`) and a 1-click **Dock to Corner** toggle.
  - **Full-Screen Studio Fill Light:** Uses the display itself as a gentle front light in dark rooms.
  - **Reduced-Motion Mode & High-Contrast Mode:** Swaps animated ocean/rain for a calm static horizon and crisp high-contrast breathing orb.
  - **Hide Self-View Toggle & Sound Muted by Default:** Comfortable, low-pressure experience with opt-in Web Audio ocean surf and pentatonic chimes.
  - **Honest Sandbox Preview:** Clearly labeled non-live mode for exploring without a webcam.

## Consent and Data Handling

- **Explicit pre-camera consent:** BreathCraft blocks SDK initialization and camera access until the user reads the disclosure, checks the consent box, and clicks **Start Live SmartSpectra Camera** (or **Analyze 30 FPS Video (.mp4)**).
- **Local on-device processing:** Frames are processed locally by `@smartspectra/node-sdk` and discarded immediately.
- **Storage, retention, and deletion:** Zero video files, zero databases, zero `localStorage`, and zero cloud uploads of frames or signals. All metrics live strictly in volatile RAM and are wiped the instant you click **Pause & Wipe** or close the window.
- **SDK telemetry disclosure:** Per Presage's [Telemetry and Privacy](https://smartspectra.presagetech.com/docs/telemetry-and-privacy) documentation, diagnostic telemetry defaults to `true` in the raw SDK (aggregate session summaries and device readiness only, never video frames or measured vitals). BreathCraft explicitly passes `enableTelemetry: false` by default and exposes an unchecked opt-in checkbox in the consent modal.
- **API key & AI use:** Live mode validates the user's Presage API key with Presage's authenticated service (`physiology.presagetech.com`). No external AI/LLM receives any camera frames or physiological data.
- **Non-medical notice:** BreathCraft makes zero diagnosis, treatment, or clinical monitoring claims. It is strictly a creative interactive experience and everyday wellbeing companion.

## Next Steps

- Record and embed a 60-second live walkthrough clip showing lantern launches, **Reduced-Motion Mode**, and **Pause & Wipe**.
- Expand optional GPU-accelerated HRV and expression ripple triggers automatically when Vulkan is detected at startup.
