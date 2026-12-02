# ☠ Phantom Fax

A page drawn in the browser is sent as an acoustic modem screech from one device's speaker to another's mic, with no network, no server and no pairing. A haunted fax bot feeds the page out of its mouth. Built for Kiroween 2026 (Resurrection).

**Live:** https://omarmiri.github.io/phantom-fax-bot/ · **Video:** TODO

## Try it

**On one device (60 s):**
1. Open the URL
2. Go to RECEIVE
3. Press LINE TEST
4. A page prints from the bot's mouth and lands in INBOX

**With two devices:**
- Laptop: SEND tab, draw or type, press SEND
- Phone: RECEIVE → LISTEN
- Watch the page print

## Tips

- **iPhone:** Use Safari (Chrome on iOS failed in testing) and allow the mic
- **Audio:** Remove AirPods or other Bluetooth headsets; they intercept the mic
- **iPhone settings:** Control Center → Mic Mode: Standard (not Voice Isolation)
- **Background:** Close other tabs that might hold the mic
- **Volume & distance:** Laptop ~80%, devices 20–30 cm apart
- **Partial pages:** If reception stalls, set Passes to Repeat, or press SAVE PARTIAL PAGE

## How it works

MFSK modem:
- 4 bands × 16 tones, 50 ms symbols
- Chirp sync, CRC-16/X-25 per frame
- Nibble run-length line coding + raw fallback
- ECM-style repeats

Modes:
- **Dual** (160 bps, default): bands 0+1 and 2+3 paired
- **Robust** (80 bps): all bands independent, more redundancy

Performance: **17/17 frames over the air**, laptop → iPhone, in Dual mode.

\\\`n
SEND:
  canvas 384×192 → toBitmap() → encodePage() → modulate() → speaker

RECEIVE:
  mic → Demodulator → parseFrame() → PageAssembler → bot.paper
\\\`n
## How it was built

**Frozen modules (prototyped before the build):**
- Modem and page codec (\src/modem/modem.js\, \src/core/page.js\) tested over the air
- Mic capture worklet (\public/capture-worklet.js\)
- A guard hook (\scripts/guard-proven.mjs\) blocks accidental edits

**Kiro built from spec:**
- UI tabs, drawing pad, send/receive wiring, line test
- IndexedDB inbox, full-size viewer, partial-page save
- Wide-screen layout (bot left, controls right for demos)
- GitHub Pages workflow

**Property-based tests** (fast-check, \	ests/props.test.mjs\):
- P1: out-of-order frames with repeats → correct page
- P2: single-bit flip caught by CRC
- P3: frames ≤255 B, no gaps
- P4: clean loopback at 48 kHz, variable chunk size
- P5: airtime estimate vs actual samples
- A PostFileSave hook runs the suite on every save

**Bot art & animation:**
- Generated with muse.ai, cut into layers
- Mouth, paper feed, LCD drawn live in code

**Review catches:**
- Task 3: CSS outline-offset fixed (can't use variables in calc without calc())
- Task 5: Bot stage wasn't visible; display:flex was collapsing it
- Task 7: Hidden attribute can't be overridden by display; fixed with separate button elements
- Task 7: WAV download URL revoked before Safari/Firefox started the download
- Full-size viewer: Escape listener outlived the overlay and threw on later key presses

See \docs/KIRO_LOG.md\ for the full build journal.

## Develop

\\\ash
npm install
npm run dev        # HTTPS on the LAN for the mic
npm test
npm run build
\\\`n
## License

MIT (see LICENSE)
