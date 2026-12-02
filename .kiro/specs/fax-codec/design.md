# Design Document: fax-codec

> **Build decision (2026-12-02): the proven code wins.** Where this document differs from `steering/contracts.md`, `steering/tech.md` or `phantom-fax-app/tasks.md` (for example TypeScript, Preact, a Web Worker, T.4 MH, header frames), follow those files. This document records the full design and the stretch goals.

## Overview

```
ImageData ─prepareImage─▶ Bitmap (384 × lines, 1-bit)
Bitmap ─encodePage─▶ [header, mh/raw line frames…] ─serializeFrame─▶ Uint8Array (≤255 B, CRC-16/X-25)
Uint8Array ─parseFrame─▶ Frame | null ─PageAssembler.add─▶ lineStatus + render()
```

Everything is pure and synchronous, so it runs in Node tests, in a worker and on the main thread.

## Modules (`src/core/`)

| File | Responsibility |
|---|---|
| `types.ts` | Exactly the contracts from `contracts.md` |
| `image.ts` | `prepareImage`: scale (area-average), luminance (Rec. 601), Otsu, Atkinson, auto choice, standard-res OR halving |
| `mh-tables.ts` | T.4 white and black terminating and make-up codes, as `[runLength, bitString]` arrays copied from ITU-T T.4 Tables 2 and 3, plus the extended make-up codes 1792–2560 shared by both colours |
| `bits.ts` | `BitWriter` (MSB-first, `alignToByte()`) and `BitReader` |
| `mh.ts` | `encodeLine(line: Uint8Array): Uint8Array` and `decodeLine(bytes, width): Uint8Array \| null`. Decoding walks a binary trie built once from the tables. |
| `crc16.ts` | CRC-16/X-25: poly 0x1021 reflected (0x8408), init 0xFFFF, refin and refout true, xorout 0xFFFF. Check value for `"123456789"` is `0x906E`. Appended low byte first, as HDLC sends it. |
| `frames.ts` | `encodePage`, `serializeFrame`, `parseFrame`, UTF-8 truncation |
| `assembler.ts` | `PageAssembler` |
| `index.ts` | Public exports only |

## Key decisions
- **Byte-aligned lines with no EOL.** Because a frame always starts on a line boundary and the width is known,
  a line ends when its runs reach 384. This is simpler than EOL-delimited streams and lets every frame decode on its own.
- **Raw fallback.** A worst-case dithered line (alternating pixels) costs about 216 bytes in MH, against 48 raw. Falling back to raw bounds every frame.
- **Packing target of 48 bytes** keeps an mh frame around 58 bytes on the wire. That is about 1.5 s of audio at
  Standard modem speed, short enough that one lost frame costs little.
- **Standard resolution by OR, not by dropping rows**, so one-pixel horizontal strokes from handwriting are kept.

## Data models
See `contracts.md`. Frame `seq` 0 is reserved for the header. Line frames use 1..N.

## Error handling
- `parseFrame` never throws. Any malformation returns `null`.
- `decodeLine` returns `null` on an invalid prefix or an overflowing run sum. The assembler then treats the whole frame as not received, so ECM resends it.
- The assembler caps its pre-header buffer at 512 frames and drops the oldest first.

## Correctness Properties

Each property is a fast-check test in `tests/core/*.prop.test.ts`, with at least 200 runs.

- **Property 1: MH round trip.** *For any* 384-pixel line (random, sparse, dense, all-white, all-black, alternating), `decodeLine(encodeLine(l), 384)` equals `l`. *Validates: 2.1, 2.2, 2.4*
- **Property 2: MH byte alignment.** *For any* line, `encodeLine` output length is ceil(bits/8) and the padding bits are 0. *Validates: 2.3*
- **Property 3: Prefix-free tables.** For each colour, no code in the table is a prefix of another. *Validates: 2.1*
- **Property 4: Frame round trip.** *For any* valid Frame, `parseFrame(serializeFrame(f))` deep-equals `f` (after metadata truncation). *Validates: 3.5, 3.6*
- **Property 5: CRC detects corruption.** *For any* serialized frame and any 1–3 bit flips, or any burst error of 16 bits or fewer, `parseFrame` returns `null`. *Validates: 3.8*
- **Property 6: Frame size bound.** *For any* bitmap, every serialized frame is 255 bytes or less, and every mh frame's data is 48 bytes or less unless it holds exactly one line. *Validates: 3.2, 3.3, 3.7*
- **Property 7: Coverage.** *For any* bitmap, the line frames' line ranges tile 0..lines-1 exactly once, in order. *Validates: 3.1, 3.4*
- **Property 8: Page round trip, any order.** *For any* bitmap and any permutation of its frames with any duplicates, feeding them to a `PageAssembler` ends in `complete`, and `render()` equals the expected display bitmap. *Validates: 4.3, 4.5, 4.7, 4.8*
- **Property 9: Graceful loss.** *For any* bitmap and any subset of dropped line frames, exactly the lines of the dropped frames are marked missing, and all other lines are pixel-exact. *Validates: 4.3, 4.6*
- **Property 10: Image prep invariants.** *For any* RGBA image 1–2000 px wide, the output width is 384, the height is 768 or less (fine) or 384 or less (standard), and pixels are only 0 or 1. *Validates: 1.1, 1.2, 1.6, 1.7*

## Testing strategy
- Example tests: the T.4 spot-check codes (Req 2.6), the CRC check value `0x906E`, a hand-made 3-line bitmap with known bytes, and UTF-8 truncation of an emoji at the limit.
- Property tests as listed above.
- A compression smoke test that encodes a rendered text page and logs the bytes per line (target: under 12 average for text).
