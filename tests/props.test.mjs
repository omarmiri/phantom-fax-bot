// Property-based tests for Phantom Fax using fast-check
import { test } from 'node:test';
import assert from 'node:assert';
import fc from 'fast-check';
import { modulate, Demodulator, estimateAirtimeSeconds, crc16, mulberry32 } from '../src/modem/modem.js';
import { encodePage, parseFrame, PageAssembler, WIDTH } from '../src/core/page.js';

// Helper: compare two Uint8Array
const eq = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);

// Helper: shuffle array and optionally repeat some elements
function shuffleWithRepeat(arr, rng) {
  const result = [...arr];
  // Fisher-Yates shuffle
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  // Randomly repeat some frames (0-30% of them)
  const repeatCount = Math.floor(rng() * Math.floor(result.length * 0.3));
  for (let i = 0; i < repeatCount; i++) {
    const idx = Math.floor(rng() * result.length);
    result.push(result[idx]);
  }
  return result;
}

// P1. Page round trip, any order
test('P1. Page round trip with shuffled and repeated frames', async () => {
  await fc.assert(
    fc.property(
      fc.integer({ min: 1, max: 40 }),
      fc.integer({ min: 0, max: 1000000 }),
      (height, seed) => {
        const rng = mulberry32(seed);
        // Create bitmap with random pixels
        const pixels = new Uint8Array(WIDTH * height);
        for (let i = 0; i < pixels.length; i++) {
          pixels[i] = Math.floor(rng() * 2);
        }
        const bitmap = { width: WIDTH, height, pixels };

        // Encode page
        const frames = encodePage(bitmap, 7);

        // Shuffle frames and add some repeats
        const shuffled = shuffleWithRepeat(frames, rng);

        // Parse and assemble in shuffled order
        const asm = new PageAssembler();
        for (const frame of shuffled) {
          const parsed = parseFrame(frame);
          if (parsed) {
            asm.add(parsed);
          }
        }

        // Verify
        return (
          asm.complete &&
          asm.pixels.length === pixels.length &&
          asm.pixels.every((v, i) => v === pixels[i])
        );
      }
    ),
    { seed: 42, numRuns:  30 }
  );
});

// P2. CRC catches corruption
test('P2. CRC catches corruption - flipping any bit makes parseFrame return null', async () => {
  await fc.assert(
    fc.property(
      fc.integer({ min: 1, max: 40 }),
      fc.integer({ min: 0, max: 1000000 }),
      (height, seed) => {
        const rng = mulberry32(seed);
        // Create bitmap with random pixels
        const pixels = new Uint8Array(WIDTH * height);
        for (let i = 0; i < pixels.length; i++) {
          pixels[i] = Math.floor(rng() * 2);
        }
        const bitmap = { width: WIDTH, height, pixels };

        // Encode page and get first frame
        const frames = encodePage(bitmap, 42);
        if (frames.length === 0) return true;

        const originalFrame = frames[0];
        const parsedOrig = parseFrame(originalFrame);
        if (!parsedOrig) return true;

        // For each bit in the frame, flip it and verify CRC catches it
        for (let byteIdx = 0; byteIdx < originalFrame.length; byteIdx++) {
          for (let bitIdx = 0; bitIdx < 8; bitIdx++) {
            const corrupted = new Uint8Array(originalFrame);
            corrupted[byteIdx] ^= (1 << bitIdx);

            const parsed = parseFrame(corrupted);
            // CRC should catch this corruption
            if (parsed !== null) {
              return false;
            }
          }
        }

        return true;
      }
    ),
    { seed: 42, numRuns: 50 }
  );
});

// P3. Frames fit a burst
test('P3. Frames fit a burst - each frame <= 255 bytes, seq values 1..total with no gaps', async () => {
  await fc.assert(
    fc.property(
      fc.integer({ min: 1, max: 40 }),
      fc.integer({ min: 0, max: 1000000 }),
      (height, seed) => {
        const rng = mulberry32(seed);
        // Create bitmap with random pixels
        const pixels = new Uint8Array(WIDTH * height);
        for (let i = 0; i < pixels.length; i++) {
          pixels[i] = Math.floor(rng() * 2);
        }
        const bitmap = { width: WIDTH, height, pixels };

        // Encode page
        const frames = encodePage(bitmap, 99);

        // Every frame must be <= 255 bytes (fits in a single burst)
        for (const frame of frames) {
          if (frame.length > 255) {
            return false;
          }
        }

        // Parse all frames and verify seq values
        const seqs = new Set();
        let total = 0;
        for (const frame of frames) {
          const parsed = parseFrame(frame);
          if (parsed) {
            seqs.add(parsed.seq);
            total = parsed.total;
          }
        }

        // Check that seq values are 1..total with no gaps
        if (total !== frames.length) {
          return false;
        }
        for (let i = 1; i <= total; i++) {
          if (!seqs.has(i)) {
            return false;
          }
        }

        return true;
      }
    ),
    { seed: 42, numRuns:  30 }
  );
});

// P4. Modem clean loopback
test('P4. Modem clean loopback - one burst per run, modulate and demodulate with various chunk sizes', async () => {
  await fc.assert(
    fc.property(
      fc.uint8Array({ minLength: 1, maxLength: 255 }),
      fc.oneof(fc.constant('dual'), fc.constant('robust')),
      fc.integer({ min: 128, max: 8192 }),
      (bytes, mode, chunkSize) => {
        const opts = {
          sampleRate: 48000,
          mode,
          handshake: false,
        };

        // Modulate one burst
        const { samples } = modulate([bytes], opts);

        // Demodulate with specified chunk size
        const d = new Demodulator(48000);
        const events = [];
        for (let i = 0; i < samples.length; i += chunkSize) {
          const chunk = samples.subarray(i, Math.min(i + chunkSize, samples.length));
          events.push(...d.push(chunk));
        }

        // Push 1 second of silence to flush
        events.push(...d.push(new Float32Array(48000)));

        // Verify: exactly one event, bytes match
        if (events.length !== 1) {
          return false;
        }

        return eq(events[0].bytes, bytes);
      }
    ),
    { seed: 42, numRuns: 25 }
  );
});
// P5. Airtime is exact
test('P5. Airtime is exact - estimateAirtimeSeconds matches modulate sample count', async () => {
  await fc.assert(
    fc.property(
      fc.array(fc.integer({ min: 1, max: 255 }), { minLength: 1, maxLength: 10 }),
      fc.oneof(fc.constant('dual'), fc.constant('robust')),
      (burstLengths, mode) => {
        const opts = {
          sampleRate: 48000,
          mode,
          handshake: false,
        };

        // Create bursts of specified lengths
        const rng = mulberry32(1);
        const bursts = burstLengths.map((len) => {
          const bytes = new Uint8Array(len);
          for (let i = 0; i < len; i++) {
            bytes[i] = Math.floor(rng() * 256);
          }
          return bytes;
        });

        // Get estimated airtime
        const airtimeSeconds = estimateAirtimeSeconds(burstLengths, opts);
        const estimatedSamples = Math.round(airtimeSeconds * 48000);

        // Get actual modulated samples
        const { samples } = modulate(bursts, opts);
        const actualSamples = samples.length;

        // They should match within 1 sample tolerance
        return Math.abs(estimatedSamples - actualSamples) <= 1;
      }
    ),
    { seed: 42, numRuns:  30 }
  );
});


