# Design Document: phantom-fax-app

> **Build decision (2026-12-02): the proven code wins.** Where this document differs from `steering/contracts.md`, `steering/tech.md` or `phantom-fax-app/tasks.md` (for example TypeScript, Preact, a Web Worker, T.4 MH, header frames), follow those files. This document records the full design and the stretch goals.

## Overview

A Preact single-page app with a fax-machine frame. A top LCD strip shows the state; four mode keys (SEND,
RECV, TEST, INBOX) sit like hardware buttons; the main panel changes per screen. On wide screens the paper
output sits to the right; on phones it sits below.

```
┌───────────────────────── PHANTOM FAX ─────────────────────────┐
│ LCD: ▓ LISTENING…  RX 12/40   Q 0.82          [0 B network] │
│ [SEND] [RECV] [TEST] [INBOX]                                 │
│ ┌──────── panel ───────────┐   ┌─── paper slot ───┐          │
│ │ compose / waterfall /    │   │ ███ printed line  │          │
│ │ sliders / inbox grid     │   │ ░░░ ember streak  │          │
│ └──────────────────────────┘   └───────────────────┘          │
└───────────────────────────────────────────────────────────────┘
```

## Architecture

```
UI (Preact, main thread)
 ├─ Send: Compose → prepareImage → encodePage → planTransmission → modulate → AudioBufferSource
 ├─ Receive: getUserMedia → AudioWorklet(capture) ─postMessage(Float32)─▶ rx.worker
 │        rx.worker: Demodulator.push → parseFrame → PageAssembler.add → posts {lines, status, state, level}
 ├─ Line Test: tx samples → simulateChannel → chunked into rx.worker at real-time or 4×
 ├─ Decode file: decodeAudioData → resample-free → chunked into rx.worker (fast)
 └─ Inbox: IndexedDB (idb-keyval or a small hand-rolled wrapper)
```

The worker owns the `Demodulator` and the `PageAssembler`, so the main thread only paints.

## Modules

| Path | Responsibility |
|---|---|
| `src/app/plan.ts` | `planTransmission(frames, { passes, headerEvery: 20 }): Uint8Array[]` (serialized bursts) |
| `src/audio/capture-worklet.ts` | AudioWorkletProcessor that posts 128-sample blocks, batched to about 2048 |
| `src/audio/rx.worker.ts` | Demodulator, parseFrame, assembler. Messages: `{type:'chunk', samples}`, `{type:'reset'}` in; `{type:'state'|'level'|'lines'|'page'}` out |
| `src/audio/player.ts` | Plays a Float32Array with progress callbacks (frame index derived from the layout timeline) |
| `src/audio/wav.ts` | 16-bit PCM WAV encoder |
| `src/ui/` | `App`, `Lcd`, `ModeKeys`, `SendScreen` (`DrawPad`, `TypePad`, `PhotoPad`, `CoverSheet`, `Preview`), `ReceiveScreen` (`Waterfall`, `Paper`, `Meter`), `LineTestScreen`, `InboxScreen`, `NetworkBadge` |
| `src/storage/inbox.ts` | IndexedDB CRUD |
| `scripts/make-samples.ts` | Node script: PNGs in `samples/src/` → encode → modulate → `samples/*.wav` (with one through `simulateChannel` for the noisy sample) |

## Paper rendering
- `Paper` is a canvas 384 px wide, scaled by a whole number with CSS (`image-rendering: pixelated`).
- On a `lines` message, it paints only those rows (doubled for Standard), and paints missing rows with an ember overlay at 35% opacity.
- The "slide out" effect is a CSS translate of the canvas wrapper, matching the printed height (disabled under reduced motion).

## Waterfall
An `AnalyserNode` on the mic stream (or on playback during Send and Line Test), FFT 2048, drawn as a scrolling
canvas. The 1500–5500 Hz range is stretched across the width and mapped from `--void` to `--phosphor`.

## Network badge
Read `performance.getEntriesByType('resource')` after load, and listen with a `PerformanceObserver`. It shows
`0 B NETWORK`, and turns ember with the byte count if anything is fetched after the app is ready (it should never happen).

## Error handling
- Mic denied: an inline panel with per-browser steps and a **Decode from file** button.
- AudioContext suspended (iOS): every start action calls `ctx.resume()` inside the gesture.
- The worker crashes: restart it and show `LINE FAULT – RESTARTED` on the LCD.
- Unsupported file format: "This browser can't decode that audio; try a .wav."

## Correctness Properties
- **Property 1: Plan completeness.** *For any* frames and passes p ≥ 1, the plan contains every line frame exactly p times, starts each pass with a header, and has no run of more than 20 line frames without a header. *Validates: 2.2*
- **Property 2: WAV round trip.** *For any* Float32 signal in [-1, 1], parsing the encoded WAV returns 16-bit samples within 1 LSB. *Validates: 2.6*
- **Property 3: End-to-end page.** *For any* small random bitmap, plan → modulate → mild `simulateChannel` → rx pipeline (run in Node without the worker wrapper) yields a complete page equal to the expected render. *Validates: 2.2, 3.4, 4.1*

## Testing strategy
- The properties above with fast-check.
- A Playwright/browser MCP smoke test: load the app, run Line Test with defaults, and assert `PAGE COMPLETE` within 90 s at 4×. Capture screenshots for the README.
- Manual over-air test matrix: phone to laptop, laptop to phone, phone to 3 receivers, and a WhatsApp/Telegram voice note. Record the results in `docs/KIRO_LOG.md`.
