---
inclusion: always
---

# Shared contracts: the real APIs (proven code)

The modem and page codec already exist and are proven over the air (laptop speaker → iPhone Safari, 17/17 frames).
They live in `poc/` and get copied **verbatim** into `src/` (see the tasks). These are their real signatures.
Code against them exactly. **Do not rename, wrap, retype or "improve" them.**

## `src/modem/modem.js` (copy of `poc/modem.js`)

```js
export const P;                      // timing + tone constants. NEVER change these: they are tuned on real hardware.
export const MODES = { robust: 0, standard: 1, dual: 2 };
export function modulate(bursts /* Uint8Array[] (1..255 bytes each) */, opts /* { sampleRate, mode: 'dual'|'robust', handshake: boolean } */)
  // -> { samples: Float32Array /* mono, -1..1 */, timeline: number[] /* start sample of each burst */ }
export function estimateAirtimeSeconds(burstLengths /* number[] */, opts) // -> seconds, exact
export class Demodulator {
  constructor(sampleRate /* number */)            // read ctx.sampleRate; never assume 48000
  push(chunk /* Float32Array, any length */)       // -> Array<{ bytes: Uint8Array, mode, quality: 0..1, corr, atSample }>
  signalLevel                                      // 0..1, for a meter
}
export function simulateChannel(signal, sampleRate, { snrDb, gain, echoDelayMs, echoGain, clockPpm, leadingSilenceMs }, seed)
export function crc16(bytes)                       // CRC-16/X-25, check value 0x906E
export function mulberry32(seed)                   // seeded PRNG for tests
```

Modes: **`dual` is the default** (160 bps). `robust` (80 bps) is the fallback for noisy rooms. `standard` exists but
fails over the air: never offer it in the UI. Ignore the `profile`/`whisper` code paths (parked stretch goal).

## `src/core/page.js` (copy of `poc/page.js`)

```js
export const WIDTH = 384;                          // dots per line (58 mm thermal printer width)
// bitmap = { width: 384, height, pixels: Uint8Array /* 1 = black, row-major */ }
export function encodePage(bitmap, pageId?)        // -> Uint8Array[]  (each one is a CRC-protected frame, <= 255 bytes)
export function parseFrame(bytes)                  // -> null on bad CRC, else { type, pageId, seq, total, height, startLine, count, data }
export class PageAssembler {
  add(frame)                                       // -> { result: 'new-page'|'accepted'|'duplicate'|'complete'|'bad', lines: [startLine, count] | null }
  pageId; total; height; received /* Set of seq */; pixels /* Uint8Array WIDTH*height */; lineStatus /* Uint8Array height, 1 = got it */
  complete                                         // boolean getter
}
export function planTransmission(frames, passes)   // -> frames repeated `passes` times (the ECM carousel)
```

Frame byte layout (big-endian): `[type u8][pageId u16][seq u16][total u16][height u16][startLine u16][count u8][data…][crc lo][crc hi]`.
Type `0x4C` = line-group (nibble run-length), `0x52` = one raw line (48 bytes). Pages are sent at **standard resolution**:
each encoded line is the OR of two canvas rows, and the receiver shows every line twice.

## The pipeline (the only way the pieces join)

```
SEND:     canvas 384x192 → toBitmap() (96 lines) → encodePage → planTransmission(frames, passes) → modulate → AudioBuffer → speaker
RECEIVE:  mic → AudioWorklet chunks → Demodulator.push → parseFrame → PageAssembler.add → paint rows onto bot.paper
```

## `src/bot/faxbot.js` (copy of `design/faxbot/faxbot.js`)

```js
createFaxBot(rootEl, { art: '<base>/art/' }) -> bot
bot.setState('idle'|'handshake'|'transmitting'|'listening'|'receiving'|'complete'|'error', lcdText?)
bot.setLcd(text); bot.setLevel(rms, bands); bot.setFeed(0..1); bot.frameReceived(); bot.frameFailed();
bot.paper.reset(displayRows); bot.paper.ctx; bot.paper.reveal(rowsPrinted); bot.paper.hide();
readLevels(analyser, sampleRate, freqBuf, timeBuf) -> { rms, bands }
```
