---
inclusion: always
---

# Tech stack and rules

**The build plan is `.kiro/specs/phantom-fax-app/tasks.md`. Do the tasks in order. Port tasks give code to use as written; build tasks give behaviour and checks, and you write the code.** After each task, append one row to `docs/KIRO_LOG.md` (date, what was built, which Kiro feature: spec task, hook, steering, PBT, MCP, and anything a test caught).

- **Vite + plain JavaScript (ES modules), no UI framework, no TypeScript.** A static single-page app.
- Tests: **`node --test`** (`npm test`). Property-based tests with **fast-check** (required: task 2c). Run them quietly: `npm test 2>&1 | tail -15`.
- **vite-plugin-pwa** for offline. Self-host every asset; no CDNs; **the app makes zero network requests.**
- Deploy to **GitHub Pages** via GitHub Actions (HTTPS is required for the mic). `vite.config.js` uses `base: './'`.

## Rules that come from real-device testing (do not change them)
- `src/modem/modem.js` and `src/core/page.js` are **copied verbatim from `poc/`** and are proven over the air. Never edit
  their constants, tone frequencies, timings, thresholds or frame layout. If something seems wrong, write a failing test
  first and stop to ask.
- The modem modes offered in the UI are **Dual (default)** and **Robust** only. `standard` fails over the air.
- Open the mic with `{ echoCancellation: false, noiseSuppression: false, autoGainControl: false }`. Voice processing destroys modem tones.
- Create/resume the `AudioContext` **inside a click handler** (iOS Safari). Never assume 48 kHz: read `ctx.sampleRate`.
- Capture with the AudioWorklet in `public/capture-worklet.js`, falling back to `ScriptProcessorNode`. Demodulating on
  the main thread is fine (proven on an iPhone); no Web Worker needed.
- iPhone: use Safari (not an in-app browser), ringer on, volume up. Devices about 30 cm apart.

## Code rules
- `src/modem/` and `src/core/` have no DOM or Web Audio imports, so they run in Node tests.
- All randomness in tests uses a seed (`mulberry32`) so failures reproduce.
- Small modules, one concept each. No new dependencies beyond vite, vite-plugin-pwa, @vitejs/plugin-basic-ssl and fast-check.
