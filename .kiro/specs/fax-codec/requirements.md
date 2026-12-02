# Requirements Document: fax-codec

> **Build decision (2026-12-02): the proven code wins.** Where this document differs from `steering/contracts.md`, `steering/tech.md` or `phantom-fax-app/tasks.md` (for example TypeScript, Preact, a Web Worker, T.4 MH, header frames), follow those files. This document records the full design and the stretch goals.

## Introduction

The fax codec turns a picture into a stream of small, independently verifiable frames, and turns received
frames back into a page. It re-implements the parts of real fax that make it robust: 1-bit images,
ITU-T T.4 Modified Huffman (MH) one-dimensional run-length coding, Standard and Fine vertical resolution,
an HDLC-style CRC-16 on each frame, and line-addressed frames so that a lost frame damages only a few lines,
which can be refilled later (ECM).

The codec is pure TypeScript with no DOM or audio dependencies. Its public interface is fixed in
`.kiro/steering/contracts.md`.

## Glossary
- **Encoded line:** one row of the transmitted bitmap. In Standard resolution, one encoded line stands for two display rows.
- **Run:** a maximal sequence of same-colour pixels in a line. Lines always begin with a white run, which may have length 0.
- **Line frame:** an `mh` or `raw` frame carrying one or more whole encoded lines.

## Requirements

### Requirement 1: Image preparation

**User Story:** As a sender, I want any drawing, text or photo turned into a crisp fax-style 1-bit page, so that it transmits fast and looks like a fax.

#### Acceptance Criteria
1. WHEN `prepareImage` receives an image of any size THEN the system SHALL scale it to exactly 384 pixels wide, preserving aspect ratio.
2. WHEN the scaled height exceeds 768 rows THEN the system SHALL crop it to 768 rows from the top.
3. WHEN dither is `threshold` THEN the system SHALL binarize luminance at the given threshold, or at the Otsu threshold when none is given.
4. WHEN dither is `atkinson` THEN the system SHALL apply Atkinson error diffusion.
5. WHEN dither is `auto` THEN the system SHALL use `atkinson` if more than 35% of pixels have luminance between 64 and 192, and `threshold` otherwise.
6. WHEN resolution is `standard` THEN the system SHALL produce ceil(h/2) encoded lines, where line k is the pixel-wise OR of rows 2k and 2k+1, so thin strokes survive.
7. THE system SHALL output only pixel values 0 and 1, with `pixels.length = width × height`.

### Requirement 2: T.4 Modified Huffman line coding

**User Story:** As a sender, I want each line compressed with the real fax code, so that pages are small and the product is an authentic resurrection.

#### Acceptance Criteria
1. THE system SHALL encode each line as alternating white and black runs, starting with white, using the ITU-T T.4 terminating codes (0–63) and make-up codes (64–1728, plus the extended make-up codes up to 2560).
2. WHEN a run is 64 or longer THEN the system SHALL emit a make-up code followed by a terminating code (which may be the code for 0).
3. THE system SHALL write codes MSB-first and pad each encoded line with 0 bits to a byte boundary. No EOL codes are used inside frames; a line ends when its runs sum to the page width.
4. WHEN decoding THEN the system SHALL reproduce the original line exactly for any 384-pixel line.
5. IF decoding meets an invalid code or a run sum that exceeds the width THEN the system SHALL report the line as undecodable rather than guess.
6. THE code tables SHALL match T.4. These spot checks must pass: white 0 = `00110101`, white 1 = `000111`, white 2 = `0111`, white 64 make-up = `11011`, black 0 = `0000110111`, black 1 = `010`, black 2 = `11`, black 3 = `10`, black 64 make-up = `0000001111`.

### Requirement 3: Frames

**User Story:** As the transport layer, I want small self-checking frames, so that corrupted data is always detected and loss is limited to a few lines.

#### Acceptance Criteria
1. WHEN `encodePage` runs THEN the system SHALL return a header frame first, followed by line frames numbered `seq` = 1..N with N = `header.totalFrames`.
2. THE system SHALL pack whole consecutive encoded lines into an `mh` frame until adding the next line would push its data over 48 bytes.
3. WHEN a single line's MH encoding is longer than 48 bytes THEN the system SHALL send that line alone as a `raw` frame (48 bytes, MSB-first, 1 = black), as T.4 uncompressed mode does.
4. THE line frames SHALL cover every encoded line exactly once, in order.
5. THE system SHALL serialize frames big-endian in these layouts, each followed by a CRC-16/X-25 (the HDLC FCS used by fax) over all preceding bytes:
   - header `0x48`: pageId u16, version u8 (=1), width u16, lines u16, resolution u8 (0 standard, 1 fine), totalFrames u16, createdAt u32, then to, from and subject, each as a u8 length followed by UTF-8 bytes
   - mh `0x4D`: pageId u16, seq u16, startLine u16, lineCount u8, data
   - raw `0x52`: pageId u16, seq u16, startLine u16, data (48 bytes)
6. WHEN to, from or subject is longer than its byte limit (24, 24, 40) THEN the system SHALL truncate it at a UTF-8 character boundary.
7. THE serialized frame SHALL never exceed 255 bytes.
8. WHEN `parseFrame` receives bytes with a wrong CRC, an unknown type or an inconsistent length THEN the system SHALL return `null`.
9. WHEN no pageId is given THEN the system SHALL pick a random u16.

### Requirement 4: Page assembly and ECM

**User Story:** As a receiver, I want a page to build up line by line as frames arrive, from any pass of a repeating transmission, so that I see progress immediately and gaps heal.

#### Acceptance Criteria
1. WHEN a header frame arrives with a pageId different from the current one THEN the assembler SHALL start a new page and return `new-page`.
2. WHEN a line frame arrives before any header THEN the assembler SHALL keep it (up to 512 frames) and apply it once the matching header arrives.
3. WHEN a line frame for the current page arrives THEN the assembler SHALL decode its lines, mark them received in `lineStatus` and return `accepted`, or `duplicate` if its seq was already received.
4. WHEN a line frame carries another pageId while a page is current THEN the assembler SHALL return `foreign` and ignore it.
5. WHEN all `totalFrames` line frames have been received THEN the assembler SHALL return `complete`.
6. IF an `mh` frame's lines fail to decode THEN the assembler SHALL leave those lines marked missing and not mark the seq received.
7. WHEN `render()` is called THEN the system SHALL return a Bitmap that is 384 wide, with each encoded line repeated twice for `standard` and once for `fine`.
8. THE assembler SHALL accept frames in any order and any number of times with the same final result.
