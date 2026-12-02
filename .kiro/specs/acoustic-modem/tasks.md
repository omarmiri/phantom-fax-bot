# Implementation Plan: acoustic-modem

**Status: implemented and proven.** The modem is `poc/modem.js`. It is copied verbatim to `src/modem/modem.js` by
task 2 of `phantom-fax-app/tasks.md`. Its loopback suite (`tests/loopback.test.mjs`, 29 checks) covers the requirements
below. Do not rewrite it from this spec; the design document records how it works and why.

- [x] 1. Parameters, Gray code, tone synthesis with crossfade, Goertzel (orthogonal at 50 Hz spacing)
- [x] 2. Modulator with exact airtime (`modulate`, `estimateAirtimeSeconds`), handshake, chirp sync, robust preamble
- [x] 3. Channel simulator (seeded noise, echo, clock drift, gain, leading silence)
- [x] 4. Streaming demodulator: FFT matched-filter sync, timing refinement, preamble check, quality, signalLevel
- [x] 5. Robustness: dual mode added after over-air tests (standard 0/17, robust 5/5, dual 17/17). Dual is the default.
- [ ] 6. Copy into the app and run `npm test` (task 2 of the app plan)
- [ ] 7. Property tests P4–P5 (task 2c of the app plan): clean loopback for any bytes, mode and chunk size; airtime estimate is exact
- [ ]* 8. Stretch: Whisper mode (17–20.5 kHz). Parked: robust gets 5/7 frames, some frames fail systematically.
