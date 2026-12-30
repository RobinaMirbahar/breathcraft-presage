# BreathCraft

**A cozy bio-responsive ocean cove powered by the official Presage SmartSpectra SDK (`@smartspectra/node-sdk@3.5.0`).**

Built for the [Presage SmartSpectra SDK Challenge: Round Two](https://dev.to/challenges/presage-2026-12-09) (*Top Overall*, *Best Game or Interactive Experience*, and *Best Accessibility or Wellbeing Use*).

![BreathCraft live native SmartSpectra session at 26 fps](assets/breathcraft-live-demo.jpg)

**Live Demo Video (MP4):** [Watch / Download BreathCraft Live Demo (`v1.0.0`)](https://github.com/RobinaMirbahar/breathcraft-presage/releases/download/v1.0.0/final.mp4) ([Release Page](https://github.com/RobinaMirbahar/breathcraft-presage/releases/tag/v1.0.0))

## What It Does

Steady breathing calms a stormy twilight cove, clears drifting clouds, reveals aurora light and fireflies, and launches glowing paper lanterns into the sky. When breathing trends brisk, a calm 4-4-6 visual breathing orb glides in to guide you back at your own pace.

- **Zero-IPC native C++ camera capture:** Uses `sdk.useCamera(CameraSelection.default, { width: 640, height: 480, fps: 30 })` directly in the Electron main process, lifting integrated Windows webcam throughput from ~15 fps (Chromium IPC) to a steady **26 to 30 fps**.
- **Sample-style Camera Framing Guide:** Centers a live mirrored preview (`videoOutput` downsampled to 10 FPS) with a dashed **FACE** oval and **UPPER CHEST** silhouette, plus live teal/amber guidance across all 17 `ValidationCode` states and a 1-click **Dock to Corner** toggle.
- **CPU-safe default with opt-in Pulse:** Defaults to Presage's CPU-native `breathingMetrics` (`CHEST_BREATHING`, `ABDOMEN_BREATHING`, `BREATHING_RATE`) with a live **Breath Wave** (`Chest Trace`) indicator so non-Vulkan Windows laptops run continuously with zero errors. Includes a 1-click opt-in checkbox for `PULSE_RATE` (metric `15`) on Vulkan GPUs, macOS, and Linux.
- **Recorded 30 FPS video analysis:** Supports Presage's official `sdk.useFile(videoPath, { interframeDelayMs: 33 })` API via the **Analyze 30 FPS Video (.mp4)** button.
- **Full-screen Studio Fill Light:** A 1-click warm-white softbox backdrop illuminates your face in dim rooms so laptop webcams keep faster shutter exposure.
- **Accessibility & comfort built in:** Reduced-Motion Mode, High-Contrast Mode, Hide Self-View toggle, and Web Audio ocean surf and chimes muted by default.
- **Honest Sandbox Preview:** Clearly labeled `SANDBOX PREVIEW (NOT LIVE CAMERA)` mode lets anyone without a webcam explore the full response curve.
- **Zero medical claims:** Built purely as a creative interactive experience and everyday wellbeing companion.

## Architecture

```text
+----------------------------------------------------------------------+
|  Electron Main Process (src/main.js)                                 |
|  - Loads local .env (SMARTSPECTRA_API_KEY, SMARTSPECTRA_TELEMETRY)   |
|  - Native C++ sdk.useCamera() (640x480 @ 30 fps, zero frame IPC)     |
|  - Official sdk.useFile() for 30 FPS recorded video analysis         |
|  - Self-healing Windows CNG EMD key cache cleanup                    |
|  - Clean async teardown on window close / before-quit                |
+----------------------------------+-----------------------------------+
                                   | Lightweight metrics + 10 FPS preview
+----------------------------------v-----------------------------------+
|  Preload Bridge (src/preload.js)                                     |
|  - @smartspectra/node-sdk/preload + @smartspectra/node-sdk/renderer  |
|  - decodeMetrics() via @smartspectra/node-sdk/messages               |
|  - Cross-realm Uint8Array coercion for safe contextBridge decoding   |
+----------------------------------+-----------------------------------+
                                   | Plain JS objects (contextIsolated)
+----------------------------------v-----------------------------------+
|  Renderer (src/renderer/)                                            |
|  - index.html + styles.css  : Consent Gate, Framing Guide, HUD       |
|  - app.js                   : Native camera/file/sandbox controller  |
|  - signalEngine.js          : EMA smoothing, calm streak, lanterns   |
|  - world.js                 : Lantern Cove HTML5 Canvas (DPR=1)      |
|  - audio.js                 : Pure Web Audio surf + lantern chimes   |
+----------------------------------------------------------------------+
```

## Real-World Windows Engineering Fixes

1. **Zero-IPC native capture (`15 fps` to `26-30 fps`):** Moving from Chromium `getUserMedia` + `OffscreenCanvas` + `1.23 MB` IPC structured-clone per frame to main-process `sdk.useCamera()` removed the renderer bottleneck completely.
2. **Stale Windows CNG key self-healing:** In `@smartspectra/node-sdk@3.5.0` on Windows, a persisted `device_keys.secure` file under `%LOCALAPPDATA%\Presage\Physiology\com_presagetech_smartspectra_emd\emd\` can fail `NCryptDecrypt` (`-2146893815`) on subsequent launches. `clearStaleWindowsEmdKeyStore()` clears it automatically before binding the SDK so every launch and retry provisions cleanly.
3. **Vulkan-free default bundle:** On Windows laptops without Vulkan drivers, requesting `phasic-bp-inference` or `expressions-inference` triggers `vkCreateInstance failed with ErrorIncompatibleDriver`. Defaulting to `breathingMetrics` (`[0, 1, 2]`) eliminates those stalls while keeping Pulse opt-in via checkbox.
4. **Software-compositor tuning:** Replaced heavy `backdrop-filter: blur()` HUD panels with crisp translucent fills and pinned canvas `dpr = 1` for responsive rendering.

## Setup Instructions

### Prerequisites
- Node.js `>= 20` (tested on Node `v26.13.0`, Windows x64)
- A standard webcam (optional if using Sandbox Preview or Video File Analysis)
- A free Presage SmartSpectra API key from [physiology.presagetech.com/auth/register](https://physiology.presagetech.com/auth/register) (challenge participants can redeem promo code `PRESAGEDEV26` for 2 free months of Premium)

### Install & Run

```bash
git clone https://github.com/RobinaMirbahar/breathcraft-presage.git
cd breathcraft-presage
npm install

# Optional: configure local .env (gitignored)
cp .env.example .env
# Edit .env and set SMARTSPECTRA_API_KEY

# Launch BreathCraft desktop app
npm start
```

You can also skip creating `.env` and paste your API key directly into the masked password field inside BreathCraft's pre-camera consent modal (kept strictly in volatile RAM and wiped on close).

### Run Unit Tests

```bash
npm test
```

All 8 unit tests pass (`tests/signalEngine.test.js`).

## Consent & Data Handling

1. **Explicit Consent Before Camera Access:** Nothing starts the SmartSpectra SDK or touches the camera until the user checks the explicit consent box and clicks **Start Live SmartSpectra Camera**.
2. **Local On-Device Processing:** Frames are processed directly by the local `@smartspectra/node-sdk` native runtime and discarded immediately.
3. **Zero Storage, Zero Sharing:** BreathCraft creates no video files, no databases, no `localStorage`, and no cloud backend. All session state lives strictly in RAM and is wiped immediately when clicking **Pause & Wipe** or closing the app.
4. **SDK Telemetry (Opt-In Only):** Per Presage's [Telemetry and Privacy documentation](https://smartspectra.presagetech.com/docs/telemetry-and-privacy), diagnostic telemetry defaults to `true` in the raw SDK (collecting aggregate session summaries and device readiness reports, never video frames or measured vitals). BreathCraft explicitly passes `enableTelemetry: false` by default and provides an unchecked opt-in checkbox in the consent modal.
5. **Non-Medical Disclaimer:** BreathCraft is strictly a creative interactive experience and everyday wellbeing companion. It makes no diagnosis, treatment, or clinical monitoring claims.

## Official References

- [Presage SmartSpectra Docs](https://smartspectra.presagetech.com/docs)
- [Desktop Starting Point (Node.js and Electron)](https://smartspectra.presagetech.com/docs/nodejs)
- [Telemetry and Privacy](https://smartspectra.presagetech.com/docs/telemetry-and-privacy)
- [SmartSpectra on GitHub](https://github.com/Presage-Security/SmartSpectra)

## License

MIT

---

⭐ Star this repo if you found it useful! 🐛 Found a bug? [Report it here](https://github.com/RobinaMirbahar/breathcraft-presage/issues) · 🍌 Check out the new Nano Banana project: [embroidery-samurai-nano-banana-veo](https://github.com/RobinaMirbahar/embroidery-samurai-nano-banana-veo)
