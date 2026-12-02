# Implementation Plan: fax-codec

**Status: v1 implemented.** The page codec is `poc/page.js`: line-addressed frames, CRC-16/X-25, raw fallback,
ECM carousel, page assembler. It uses **nibble run-length coding** in place of T.4 Modified Huffman. It is copied to
`src/core/page.js` by task 2 of `phantom-fax-app/tasks.md`. The real contract is in `steering/contracts.md`; where this
spec's requirements/design differ (T.4 MH, header frame with to/from/subject), they describe the stretch goal below.

- [x] 1. CRC-16/X-25 (check value 0x906E)
- [x] 2. Line frames with CRC, raw fallback for lines that don't compress, 80-byte target
- [x] 3. PageAssembler: any order, duplicates ignored, new pageId starts a new page, lineStatus for missing lines
- [x] 4. ECM carousel (`planTransmission`)
- [ ] 5. Copy into the app (task 2 of the app plan)
- [ ] 6. Property tests P1–P3 (task 2c of the app plan): round trip in any order with duplicates; a flipped bit is always caught; frames fit a burst
- [ ]* 7. Stretch: T.4 Modified Huffman line coding (ITU-T T.4 tables) as a new frame type `0x4D`, decoded by the same
  assembler. Only after the app is deployed. Must keep every existing test passing.
