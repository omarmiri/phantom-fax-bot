# The Phantom Fax bot: main-screen character spec

The app's centrepiece is an original haunted fax machine that floats, talks and listens. It replaces the
plain LCD strip as the main way the app shows what it is doing. Everything here is built and working in this
folder. **Port it; don't redesign it.**

| File | What it is |
|---|---|
| `faxbot.js` | Dependency-free component: `createFaxBot(el, { art })` returns the API below. Image layers + SVG overlay + a `requestAnimationFrame` loop. |
| `art/` | muse.ai renders (`bot-*.webp`), the prepared layers (`body-*.webp`, `shadow.webp`) and `prepare.py` |
| `faxbot.css` | All animation and state styling, keyed off `data-state` and `data-eyes` on the root |
| `index.html` | Prototype: plays the real modem screech through the bot, simulates a receive, and has buttons for every state |

Run it: `node poc/serve.mjs`, then open `http://localhost:8642/design/faxbot/`.

## Art and layers

The character art is three muse.ai renders with identical framing (`art/bot-*.webp`, 1600×1600). `art/prepare.py`
cuts them into web layers (800×800): `body-idle`, `body-listen`, `body-transmit` and a separate floor `shadow`, so
only the body bobs. Overlays (voice bars, blink lid, antenna glow, incoming arcs) are an SVG in the renders' own
1600-unit coordinates; the anchor points are the `A` table at the top of `faxbot.js`. The status text sits in a strip
under the bot, because the art's LCD holds the eyes.

| Pose | Used for | Live overlays |
|---|---|---|
| `body-idle` | idle, complete (hop), error (red tint + shake) | blinks every 2.5–6 s |
| `body-listen` (antenna up) | listening, receiving | arcs converge on the dish; dish glows with mic level, flashes white per good frame; **paper unrolls out of the slit mouth** |
| `body-transmit` (screaming, lightning) | handshake, transmitting | **jabber**: the idle mouth is laid over the scream through a soft mask, opacity = 1 − opening; 4 voice bars inside the mouth show the tone sent in each data band; the body swells with the mouth |

Every pose change does a small squash-and-stretch. `frameFailed()` flashes the red tint and shakes.

## API

```js
import { createFaxBot, readLevels } from './faxbot.js';
const bot = createFaxBot(document.getElementById('bot'), { art: '/art/' });   // folder holding body-*.webp + shadow.webp

bot.setState('listening');            // see the states table
bot.setLcd('RX 5/12');                // status strip under the bot
bot.setLevel(rms, bands);             // call every animation frame while audio plays; rms 0..1, bands = 4 values 0..1
bot.setFeed(progress);                // 0..1 while transmitting (progress line in the status strip)
bot.frameReceived(); bot.frameFailed();
bot.paper.reset(displayRows);         // new page; canvas becomes 384 x displayRows (Standard res: lines x 2)
bot.paper.ctx                         // draw received rows here (missing rows: ember streak)
bot.paper.reveal(rowsPrinted);        // unroll the paper to show rows 0..rowsPrinted
readLevels(analyser, sampleRate, freqBuf, timeBuf) // -> { rms, bands } from an AnalyserNode (fftSize 2048)
```

## Wiring it into the app

- **Send:** connect the playback `AudioBufferSourceNode` to an `AnalyserNode` and then to the destination. On each frame,
  call `bot.setLevel(...readLevels(...))`. Use `handshake` until the first burst's start sample, then `transmitting`
  with `setLcd('TX i/n')` and `setFeed(...)`. On `ended`, go to `complete` ('SENT ✓'), then `idle` after 2.5 s.
- **Receive:** connect the mic source to an `AnalyserNode` for `setLevel`. Use `listening` when the mic opens. On the
  first accepted frame of a page: `paper.reset(lines × 2)` and `receiving`. On each accepted frame, paint its rows, then
  `paper.reveal(highest contiguous printed row + 1)` and `frameReceived()`. A CRC failure calls `frameFailed()`. On complete, use `complete`, save to the Inbox, and after 3 s return to `listening`.
- **Tap the paper** to open the page full size (it is drawn small inside the bot).

## Rules
- The bot must look alive within 100 ms of any state change. The audio work happens in the worker; the bot only reads levels.
- `prefers-reduced-motion`: no bob, spin, arcs, hop or shake; the mouth opens without chatter; the paper appears without sliding. (Handled in `faxbot.css` and `faxbot.js`.)
- Every state change is also announced in the app's `aria-live` region. The bot SVG is `aria-hidden`.
- Keep the character original: no likeness to any existing mascot or brand.
