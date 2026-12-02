# Design Document: acoustic-modem

> **Build decision (2026-12-02): the proven code wins.** Where this document differs from `steering/contracts.md`, `steering/tech.md` or `phantom-fax-app/tasks.md` (for example TypeScript, Preact, a Web Worker, T.4 MH, header frames), follow those files. This document records the full design and the stretch goals.

## Overview

```
bursts ─▶ [handshake] ─▶ per burst: chirp │ gap │ preamble(4 robust symbols) │ payload symbols │ tail ─▶ Float32 audio
audio chunks ─▶ ring buffer ─▶ chirp matched filter ─▶ timing refine ─▶ preamble ─▶ Goertzel per symbol ─▶ bytes
```

## Signal parameters (`src/modem/params.ts`)

| Parameter | Value | Why |
|---|---|---|
| Symbol length | 50 ms = 10 ms guard + 40 ms analysis window | The guard absorbs room echo; 20 symbols/s |
| Analysis window T | 40 ms, rectangular | Bin width 1/T = 25 Hz |
| Tone spacing | 50 Hz (= 2/T) | Tones are orthogonal over T whatever their phase |
| Sub-bands | 4, with base f_k = 1800 + 900·k Hz | Range 1800–5250 Hz suits phone speakers and laptop mics |
| Tones per band | 16, at f_k + 50·i, i = 0..15 | 4 bits per band per symbol |
| Tone amplitude | 0.2 per band (sum ≤ 0.8) | Headroom, no clipping |
| Crossfade | 3 ms raised cosine at symbol start, inside the guard | No clicks |
| Sync chirp | 60 ms linear up-chirp 1500 → 5500 Hz, amplitude 0.8, Tukey-tapered | Sharp correlation peak; does not correlate with data tones |
| Preamble | 4 robust symbols: `mode`, `len_hi`, `len_lo`, `check = mode ^ len_hi ^ len_lo ^ 0xA` | Reliable burst length |
| Burst tail | 20 ms of silence | Lets the echo die away |

Every tone frequency is a whole multiple of 25 Hz, and 40 ms is a whole number of samples at both 44.1 kHz (1764)
and 48 kHz (1920). Goertzel at the exact tone frequency on a 40 ms rectangular window is therefore an exact DFT
bin, with no leakage from the other tones.

### Modes

| Mode | Bits/symbol | Raw rate | Mapping |
|---|---|---|---|
| robust | 4 | 80 bps | The same tone index in all 4 bands; the demodulator sums the 4 band powers per index |
| **dual (default)** | 8 | 160 bps | Nibble A on bands 0 and 1, nibble B on bands 2 and 3 (high nibble of each byte first); the demodulator sums each pair's powers per index. Preamble mode id 2. |
| standard | 16 | 320 bps | Band k carries nibble k of a 16-bit word: byte 2j's high nibble, its low nibble, then byte 2j+1's high and low. An odd final byte is padded with a 0 nibble pair. |
| turbo (stretch) | 16 | 400 bps | 32 ms window plus 8 ms guard, 62.5 Hz spacing, bands at 1500 + 1125·k. Tune on devices before enabling. |

> **Field results (POC, 2026-12-02, laptop speaker → iPhone Safari mic, ~30 cm):**
> - `standard`: 0/17 frames passed CRC, despite perfect sync and length headers.
> - `robust`: 5/5 frames passed.
> - `dual`: **17/17 frames passed** (full drawing page), q ≈ 0.96. **`dual` is the default.**
>
> Per-band analysis of the robust recording: band 0 (1800–2550 Hz) alone picked the wrong tone 13.4% of the time, while
> bands 1–3 erred 0–0.7%. Pairs 0+1 and 2+3 had 0 errors in 814 symbols. Any faster mode (for example `standard` plus FEC,
> or moving band 0 higher) must pass the same over-air test before becoming the default.

A 58-byte mh frame in standard mode takes 0.06 + 0.01 + 0.2 + 29 × 0.05 + 0.02 + 0.04 ≈ **1.78 s**, about 27 B/s of useful throughput.

## Modules (`src/modem/`)

| File | Responsibility |
|---|---|
| `params.ts` | Constants above, mode table, Gray code tables |
| `synth.ts` | Tone, chirp and crossfade primitives |
| `modulator.ts` | `modulate`, `estimateAirtimeSeconds` (computed from the same layout function, so they cannot drift apart) |
| `goertzel.ts` | Power at a frequency over a sample window |
| `sync.ts` | Normalised matched filter with FFT overlap-save (`fft.js`), 4096-point FFT, 2048-sample hop. Detection when normalised correlation > 0.35 (tunable) and it is a local maximum within ±1 chirp length. |
| `demodulator.ts` | Streaming state machine: `searching → preamble → payload → emit → searching` |
| `channel.ts` | `simulateChannel` with seeded PRNG (mulberry32) and Box–Muller noise |
| `index.ts` | Public exports only |

## Demodulator details
1. **Buffering.** Keep a ring buffer of the last 4 s. Track absolute sample indexes so events report `atSample`.
2. **Sync.** On each hop, correlate. At a detection at sample p, the nominal first preamble symbol starts at p + chirpLen + 10 ms.
3. **Timing refinement.** Try offsets from −3 ms to +3 ms in 0.5 ms steps. For each, score the 4 preamble symbols by Σ (best tone power ÷ total band power). Keep the best offset.
4. **Preamble.** Decode it in robust mode and check the check nibble. On failure, go back to searching from p + chirpLen.
5. **Payload.** Wait until enough samples are buffered for each symbol, then decode. Per band: the argmax of 16 Goertzel powers, then inverse Gray. In robust mode, sum across bands first.
6. **Quality.** Mean over symbols of (best − second best) ÷ best.
7. **Handshake state.** A cheap Goertzel at 1100 and 2100 Hz on each hop. If either holds over 60% of band energy for 200 ms, set `state = 'handshake'`.
8. **Drift.** Bursts last at most about 4 s, so ±200 ppm amounts to under 1 ms, which the guard absorbs. Each burst re-syncs on its own chirp.

## Error handling
- No exceptions on any input. NaN or Inf samples are treated as 0.
- A burst that runs past the end of the buffer (the stream stopped) is dropped without an event.

## Correctness Properties

fast-check, seeded, in `tests/modem/*.prop.test.ts`. Audio tests are slow, so use 25–50 runs each.

- **Property 1: Clean loopback.** *For any* 1–5 bursts of 1–255 random bytes, mode ∈ {robust, standard}, sampleRate ∈ {44100, 48000} and handshake on or off, demodulating the modulated audio returns exactly those bursts, in order, with the right modes. *Validates: 1.3, 1.5, 2.2, 2.4*
- **Property 2: Chunking invariance.** *For any* signal and any split into chunks of 1–8192 samples, the emitted events equal those from a single push. *Validates: 2.1*
- **Property 3: Mild room.** *For any* bursts and any channel with SNR 20–40 dB, echo ≤ 0.3 at ≤ 8 ms, ±200 ppm, gain 0.05–1 and 0–2000 ms of leading silence, standard bursts are recovered exactly. *Validates: 4.1*
- **Property 4: Harsh room, robust mode.** The same with SNR 8–20 dB, for robust mode. *Validates: 4.2*
- **Property 5: Airtime is exact.** *For any* burst lengths and options, `estimateAirtimeSeconds × sampleRate == modulate(...).length`. *Validates: 1.8*
- **Property 6: Amplitude bound.** *For any* input, all output samples are in [-1, 1]. *Validates: 1.1*
- **Property 7: Never throws; silence is silent.** *For any* noise or silence input up to 10 s, the demodulator does not throw, every event's byte length matches its preamble, and pure silence yields no events. *Validates: 2.3, 2.7*
- **Property 8: Gray mapping.** Inverse Gray of Gray is the identity, and adjacent tone indexes differ in exactly 1 bit. *Validates: 1.6*

## Testing strategy
- The properties above.
- A benchmark test (example, not an assertion) that prints a table of frame success rate against SNR (0–30 dB) for each mode into the test log. Use it to choose the default mode and to tune the sync threshold.
- A performance test: 10 s of 48 kHz audio demodulates in under 2.5 s in Node.
- A manual over-air test, run with the app's receive screen; record results in `docs/KIRO_LOG.md`.
