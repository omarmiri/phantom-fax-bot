# ☠ Phantom Fax

A page drawn in the browser is sent as an acoustic modem screech from one device's speaker to another's mic, with no network, no server and no pairing. A haunted fax bot feeds the page out of its mouth. Built for Kiroween 2026 (Resurrection).

**Live:** https://omarmiri.github.io/phantom-fax-bot/ · **Video:** https://youtu.be/DsPVLWTNhvg · **Devpost:** https://devpost.com/software/phantom-fax-machine

## Try it

**On one device (60 s):**
1. Open the URL
2. Go to RECEIVE
3. Press LINE TEST
4. A page goes through a simulated room (noise, echo, clock drift), prints from the bot's mouth and lands in INBOX

**With two devices:**
- Laptop: SEND tab, draw or type, press SEND
- Phone: RECEIVE → LISTEN (press it before the laptop starts sending)
- Watch the page print out of the phone's fax bot

## Tips

- **iPhone:** use Safari (Chrome on iOS failed in testing) and allow the mic
- **Headsets:** take out AirPods or other Bluetooth headsets; they take over the mic
- **iPhone settings:** Control Center → Mic Mode: Standard (not Voice Isolation)
- **Other tabs:** close tabs that might hold the mic
- **Volume and distance:** laptop at about 80%, devices 20–30 cm apart
- **Partial pages:** if reception stalls, set Passes to repeat, or press SAVE PARTIAL PAGE

## How it works

MFSK modem:
- 4 bands × 16 tones, 50 ms symbols
- Chirp sync, CRC-16/X-25 per frame
- Nibble run-length line coding with a raw fallback, standard resolution (each encoded line is the OR of two canvas rows)
- ECM-style repeats: a later pass fills in lines that were lost

Modes:
- **Dual** (160 bps, default): two nibbles per symbol, each sent on a pair of bands (0+1 and 2+3)
- **Robust** (80 bps): one nibble per symbol, sent on all four bands

Over the air, laptop → iPhone, in Dual mode: **17/17 frames, full drawing**. The first design, four independent bands, synced 17/17 frames but passed CRC on 0/17. Analysing the recording per band showed the lowest band was wrong 13% of the time on real speakers, which led to dual mode.

```
SEND:
  canvas 384×192 → toBitmap() → encodePage() → planTransmission() → modulate() → speaker

RECEIVE:
  mic → AudioWorklet → Demodulator → parseFrame() → PageAssembler → bot paper → INBOX (IndexedDB)
```

## How it was built

**Frozen modules:** the modem and page codec (`src/modem/modem.js`, `src/core/page.js`) and the mic capture worklet (`public/capture-worklet.js`) were prototyped during the hackathon with an AI coding assistant (in `poc/`), tested over the air laptop → iPhone, then frozen. Kiro ported them verbatim (task 2). A `PreToolUse` hook (`.kiro/hooks/protect-proven-modem.json` → `scripts/guard-proven.mjs`) blocks agent edits to them.

**Kiro built the rest** from the spec in `.kiro/specs/phantom-fax-app/`, guided by steering in `.kiro/steering/`:
- UI tabs, drawing pad, send/receive wiring, line test
- IndexedDB inbox, full-size viewer, partial-page save
- Wide-screen layout (bot left, controls right, for demos)
- GitHub Pages workflow

**Property-based tests** (fast-check, `tests/props.test.mjs`), written by Kiro for the frozen modules:
- P1: out-of-order frames with repeats → correct page
- P2: any single flipped bit is caught by the CRC
- P3: frames ≤ 255 B, sequence numbers with no gaps
- P4: clean modem loopback for any bytes, either mode, any chunk size
- P5: the airtime estimate matches the generated samples exactly

A `PostFileSave` hook (`.kiro/hooks/test-guard.json`) runs the suite on every save.

**Bot art and animation:** generated with muse.ai and cut into layers (`design/faxbot/art/prepare.py`). The mouth, voice bars, paper feed and LCD are drawn live in code on top.

**What reviews caught** (tests passed in every case; only looking at the running app found these):
- `#bot { display: flex }` collapsed the bot's stage to 0 px wide
- STOP never appeared: setting `style.display` can't override the `hidden` attribute
- The WAV download URL was revoked before Safari/Firefox started the download
- The full-size viewer's Escape listener outlived the overlay and threw on later key presses
- A Sass-only `lighten()` in plain CSS made the primary buttons' text vanish on tap

See `docs/KIRO_LOG.md` for the full build journal.

## Develop

```bash
npm install
npm run dev        # HTTPS on the LAN for the mic
npm test
npm run build
```

## License

MIT (see `LICENSE`)
