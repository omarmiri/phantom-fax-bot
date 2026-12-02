# Requirements Document: acoustic-modem

> **Build decision (2026-12-02): the proven code wins.** Where this document differs from `steering/contracts.md`, `steering/tech.md` or `phantom-fax-app/tasks.md` (for example TypeScript, Preact, a Web Worker, T.4 MH, header frames), follow those files. This document records the full design and the stretch goals.

## Introduction

The acoustic modem replaces the phone line. It turns short byte bursts (at most 255 bytes; serialized fax frames)
into audio that survives a phone speaker, a room and a laptop mic, and turns captured audio back into bytes.
It opens with an audible fax-style handshake (CNG and CED tones) for authenticity and recognisability.

It uses non-coherent multi-tone FSK (MFSK). There are 4 parallel sub-bands, each choosing 1 of 16 tones per
symbol, with a guard interval against room echo and a chirp at the start of every burst for timing. Phase
tracking and equalisation are not needed. Integrity is the codec's job (CRC-16 per frame); the modem's job
is to deliver bytes of the declared length, or nothing.

The modem is pure TypeScript with no Web Audio dependency. Its interface is fixed in `.kiro/steering/contracts.md`.

## Requirements

### Requirement 1: Modulation

**User Story:** As a sender, I want my frames turned into a loud, clean, recognisable screech, so that a nearby device can hear them.

#### Acceptance Criteria
1. WHEN `modulate` is called THEN the system SHALL return mono Float32 samples at the requested sample rate, with every sample in [-1, 1].
2. WHEN `handshake` is true THEN the system SHALL start with CNG (1100 Hz, 0.5 s), 0.3 s of silence, CED (2100 Hz, 0.8 s), 0.4 s of "training" (random data-band symbols) and 0.2 s of silence.
3. THE system SHALL encode each burst as: sync chirp, 10 ms of silence, 4-symbol robust preamble (mode, length, check), payload symbols in the burst's mode, then 20 ms of silence.
4. THE system SHALL separate bursts by `gapMs` of silence (default 40).
5. THE system SHALL support modes `robust` (4 bits per symbol, same tone in all bands), `dual` (8 bits per symbol, each nibble on a pair of bands; the default) and `standard` (16 bits per symbol, one nibble per band). `turbo` is optional and experimental.
6. THE system SHALL map nibbles to tone indexes with a 4-bit Gray code, so that an adjacent-tone error causes a single-bit error.
7. THE system SHALL avoid clicks by crossfading consecutive symbols over 3 ms inside the guard interval.
8. WHEN `estimateAirtimeSeconds` is called THEN the system SHALL return exactly `modulate(...).length / sampleRate` for the same burst lengths and options.

### Requirement 2: Demodulation

**User Story:** As a receiver, I want a live mic stream turned back into the bursts that were sent, so that the page can be rebuilt.

#### Acceptance Criteria
1. THE `Demodulator` SHALL accept samples in chunks of any size and SHALL emit the same bursts regardless of how the stream is chunked.
2. WHEN a sync chirp is present THEN the system SHALL locate it by normalised matched filtering and refine symbol timing using the preamble.
3. IF the preamble check nibble does not match THEN the system SHALL discard the burst and resume searching right after that chirp.
4. WHEN a burst completes THEN the system SHALL emit a `BurstEvent` whose `bytes.length` equals the preamble length, with its mode, a quality from 0 to 1, and its start sample.
5. THE system SHALL ignore handshake tones for data purposes. It MAY set `state = 'handshake'` while CNG or CED is detected.
6. THE system SHALL keep up with real-time 48 kHz input on a mid-range phone, processing 1 s of audio in under 250 ms.
7. WHEN the input is silence THEN the system SHALL emit no bursts. For any input it SHALL never throw.
8. THE system SHALL expose `signalLevel` (0 to 1) from the recent RMS, for the UI meter.

### Requirement 3: Channel simulator

**User Story:** As a developer and as a judge with a single device, I want a realistic simulated room, so that robustness can be tested and shown without two devices.

#### Acceptance Criteria
1. THE `simulateChannel` function SHALL apply, in order: leading silence, gain, one echo (delay and gain), clock offset in ppm (resampling), and additive white Gaussian noise at `snrDb` relative to the signal's RMS.
2. THE simulator SHALL be deterministic for a given seed.

### Requirement 4: Robustness targets

**User Story:** As a user, I want transfers to work in a normal room, so that the product is real and not a lab trick.

#### Acceptance Criteria
1. WHEN the channel has SNR ≥ 20 dB, echo gain ≤ 0.3 at ≤ 8 ms, clock offset within ±200 ppm and any gain from 0.05 to 1 THEN `standard` bursts SHALL be recovered exactly.
2. WHEN the channel has SNR ≥ 8 dB under the same echo and clock conditions THEN `robust` bursts SHALL be recovered exactly.
3. WHEN tested over the air between two real devices about 30 cm apart in a quiet room THEN at least 90% of `standard` frames SHALL pass CRC on the first pass. (Manual test, recorded in `docs/KIRO_LOG.md`.)
