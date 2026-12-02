# Implementation Plan: phantom-fax-app (THE build plan)

**Read this first.** Two kinds of task are in this plan:

1. **Port tasks** (2, 5, 7, 8, 9). The modem, page codec, mic capture and fax bot were prototyped and proven on real
   hardware before this build (`poc/`, `design/faxbot/`; disclosed as prior work in the README). These tasks copy
   them in, or give the exact glue code for the timing-sensitive audio paths. **Use those snippets as written.**
2. **Build tasks** (everything else). These give the behaviour, the ids and the acceptance checks, **not the code**.
   You write the code. Keep it small, plain and readable.

Do not redesign the proven modules, rename their exports, convert to TypeScript or add frameworks. Run `npm test`
after every task. After every task, add one row to `docs/KIRO_LOG.md` (what you built, which Kiro feature, anything a
test caught).

Stack: **Vite + plain JavaScript (ES modules) + no UI framework.** Tests: `node --test` + fast-check. Deploy: GitHub Pages.

- [x] 1. Scaffold the project
  - Create at the repo root: `package.json`, `vite.config.js`, `index.html`, `src/main.js`, `src/style.css`, `LICENSE` (MIT), `.gitignore`.
  - `package.json`:
    ```json
    {
      "name": "phantom-fax", "private": true, "type": "module",
      "scripts": { "dev": "vite --host", "build": "vite build", "preview": "vite preview --host", "test": "node --test tests/*.test.mjs" },
      "devDependencies": { "vite": "^6.0.0", "vite-plugin-pwa": "^0.21.0", "@vitejs/plugin-basic-ssl": "^1.2.0" }
    }
    ```
  - `vite.config.js` (`base: './'` so it works under a GitHub Pages sub-path; basic-ssl gives HTTPS on the LAN so a phone can open the mic):
    ```js
    import { defineConfig } from 'vite';
    import basicSsl from '@vitejs/plugin-basic-ssl';
    export default defineConfig({ base: './', plugins: [basicSsl()] });
    ```
  - `.gitignore`: `node_modules/`, `dist/`, `poc/.cert/`, `poc/recordings/`. **Never ignore `.kiro/`.**
  - Check: `npm install --silent && npm run build 2>&1 | tail -20` succeeds.
  - _Requirements: 6.1_

- [x] 2. Copy the proven modules (verbatim)
  - `poc/modem.js` â†’ `src/modem/modem.js` (no changes)
  - `poc/page.js` â†’ `src/core/page.js`; change only its import line to `import { crc16 } from '../modem/modem.js';`
  - `poc/capture-worklet.js` â†’ `public/capture-worklet.js` (no changes; it must stay a separate file served as-is)
  - `design/faxbot/faxbot.js` and `faxbot.css` â†’ `src/bot/` (no changes)
  - `design/faxbot/art/body-idle.webp`, `body-listen.webp`, `body-transmit.webp`, `shadow.webp` â†’ `public/art/`
  - `poc/loopback.test.mjs` â†’ `tests/loopback.test.mjs`; change only its two imports to `../src/modem/modem.js` and `../src/core/page.js` (it exits non-zero on failure, which `node --test` reports).
  - Do NOT copy `poc/app.js`, `poc/serve.mjs`, or anything that calls `fetch('diag')` or `fetch('uploadâ€¦')`: the app makes **zero network requests**.
  - Check: `npm test 2>&1 | tail -5` passes (29 checks).
  - _Requirements: acoustic-modem 1â€“4, fax-codec 3â€“4_

- [x] 2b. Agent hooks (create them in Kiro's **Agent Hooks** panel, so they are saved under `.kiro/hooks/`)
  - **Test guard.** Trigger: a file saved matching `src/**/*.js` or `tests/**/*.mjs`. Action: run `npm test 2>&1 | tail -15`
    and, only if it fails, explain the first failure in two sentences. Do not edit files.
  - **Build journal.** Trigger: manual. Action: read the latest changes and append one row to `docs/KIRO_LOG.md`
    (date, what was built, which Kiro feature, anything notable).
  - Credits are tight: if the test guard would run the agent on every save, make it a manual trigger instead and run it
    after each task.
  - Check: both hooks appear in the panel and as files in `.kiro/hooks/`.

- [x] 2c. Property-based tests (`npm i -D fast-check --silent`, `tests/props.test.mjs`): **you write these**
  - One `node:test` test per property, using fast-check (`fc.assert(fc.property(...), { seed: 42 })`). Keep sizes small so
    the suite stays fast. Import from `../src/core/page.js` and `../src/modem/modem.js`.
  - **P1. Page round trip, any order.** For any bitmap 384 wide and 1â€“40 lines high with random 0/1 pixels:
    `encodePage(bitmap, 7)` â†’ `parseFrame` on each frame â†’ `PageAssembler.add` in a shuffled order **with some frames
    repeated** â†’ `asm.complete` is true and `asm.pixels` equals the input pixels. *(fax-codec Req 4)*
  - **P2. CRC catches corruption.** For any such bitmap, flipping any single bit of any frame makes `parseFrame` return `null`. *(fax-codec Req 3)*
  - **P3. Frames fit a burst.** Every frame from `encodePage` is at most 255 bytes, and the parsed `seq` values run 1..total with no gaps.
  - **P4. Modem clean loopback.** For any 1â€“255 random bytes, mode `dual` or `robust`, and chunk size 128â€“8192:
    `modulate([bytes], { sampleRate: 48000, mode, handshake: false })` â†’ push `samples` into a new `Demodulator(48000)`
    in chunks of that size, then push 1 s of silence â†’ exactly one event, whose `bytes` equal the input. Use `numRuns: 25`
    (it is slow). *(acoustic-modem Req 2)*
  - **P5. Airtime is exact.** For any list of 1â€“10 burst lengths (1â€“255) and either mode, `Math.round(estimateAirtimeSeconds(lengths, opts) * 48000)`
    equals `modulate(bursts of those lengths, opts).samples.length`.
  - These properties hold on the current code. If one fails, shrink to the counterexample and decide whether the test or
    the code is wrong. **Do not change `src/modem` or `src/core` to make a test pass** without logging why in `docs/KIRO_LOG.md`.
  - _Requirements: fax-codec 3â€“4, acoustic-modem 1â€“2_

- [x] 3. Page layout (`index.html` + `src/style.css`): **you write this**
  - One screen, mobile first, max-width 480px, centred. Use the tokens in `design-language.md`: background `#0d0f0c`,
    phosphor `#7cff6b`, ember `#ff5a36`, paper `#f4f1e8`, a monospace face. Dark, haunted, readable.
  - Layout top to bottom: title `â˜  PHANTOM FAX`, the bot (`#bot`), a visually hidden `aria-live="polite"` region (`#live`),
    a tab bar (SEND / RECEIVE / INBOX), then one visible section per tab.
  - Later tasks rely on **these ids exactly**:

    | Section | Element | id | Notes |
    |---|---|---|---|
    | â€” | bot container | `bot` | |
    | â€” | live region | `live` | visually hidden, not `display:none` |
    | SEND (`tab-send`) | drawing canvas | `pad` | `width="384" height="192"`, shown 100% wide, `image-rendering: pixelated`, `touch-action: none` |
    | | text input | `text` | default `THE LINE IS DEAD. LONG LIVE THE LINE.` |
    | | buttons | `stamp`, `clear` | |
    | | mode select | `mode` | options `dual` (Dual Â· 160 bps, default) and `robust` (Robust Â· 80 bps) only |
    | | passes select | `passes` | `1`, `2` (default), `0` = Repeat |
    | | buttons | `send` (big, ember), `stop` (hidden until sending), `wav` | |
    | | airtime text | `estimate` | |
    | RECEIVE (`tab-receive`) | buttons | `listen` (big, phosphor), `linetest` | |
    | | file input | `file` | `accept="audio/*"` |
    | | SNR slider | `snr` | 0â€“30, default 12 |
    | INBOX (`tab-inbox`) | list | `inbox` | |
  - The page loads `src/main.js` with `<script type="module" src="/src/main.js">`.
  - Tabs: a button per tab; clicking shows `#tab-<name>` and hides the others; the active tab button is highlighted.
  - Buttons at least 44px tall. Visible focus outlines. Respect `prefers-reduced-motion`.
  - Check: `npm run dev`; in a phone-width window everything fits without horizontal scroll and the tabs switch.
  - _Requirements: 7.1â€“7.5_

- [x] 4. Mount the bot (`src/main.js`)
  ```js
  import './style.css';
  import './bot/faxbot.css';
  import { createFaxBot } from './bot/faxbot.js';
  export const bot = createFaxBot(document.getElementById('bot'), { art: import.meta.env.BASE_URL + 'art/' });
  export const say = (t) => { document.getElementById('live').textContent = t; };   // screen-reader announcement
  ```
  - Check: `npm run dev`, the bot floats and blinks on the page.
  - _Requirements: 9.1_

- [x] 5. Audio helpers (`src/audio/audio.js`)
  ```js
  let ctx = null;
  export function audio() {                       // call only inside a click handler (iOS needs a user gesture)
    if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)();
    if (ctx.state !== 'running') ctx.resume();
    return ctx;
  }

  export function wav(samples, fs) {               // mono 16-bit PCM
    const b = new ArrayBuffer(44 + samples.length * 2), v = new DataView(b);
    const str = (o, s) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
    str(0, 'RIFF'); v.setUint32(4, 36 + samples.length * 2, true); str(8, 'WAVE'); str(12, 'fmt ');
    v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, fs, true);
    v.setUint32(28, fs * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); str(36, 'data'); v.setUint32(40, samples.length * 2, true);
    samples.forEach((s, i) => v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, s)) * 32767, true));
    return new Blob([b], { type: 'audio/wav' });
  }

  // Opens the mic with ALL voice processing off (it destroys modem tones) and streams Float32 chunks to onChunk.
  export async function openMic(onChunk) {
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) throw new Error('Open the https:// address: the mic needs HTTPS');
    const a = audio();
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
    await a.resume().catch(() => {});
    const src = a.createMediaStreamSource(stream), mute = a.createGain();
    mute.gain.value = 0; mute.connect(a.destination);
    let node;
    try {
      await a.audioWorklet.addModule(import.meta.env.BASE_URL + 'capture-worklet.js');
      node = new AudioWorkletNode(a, 'capture');
      node.port.onmessage = (e) => onChunk(e.data);
    } catch {                                      // fallback for browsers where the worklet won't load
      node = a.createScriptProcessor(4096, 1, 1);
      node.onaudioprocess = (e) => onChunk(new Float32Array(e.inputBuffer.getChannelData(0)));
    }
    src.connect(node).connect(mute);
    const analyser = a.createAnalyser(); analyser.fftSize = 2048; src.connect(analyser);
    return { analyser, sampleRate: a.sampleRate, stop() { stream.getTracks().forEach((t) => t.stop()); src.disconnect(); node.disconnect(); } };
  }
  ```
  - _Requirements: 3.1, 3.2_

- [x] 6. Draw pad (`src/app/pad.js`): **you write this**, except `toBitmap`
  - Export `setupPad(canvas, onChange)` returning `{ clear(), stamp(text), toBitmap() }`.
  - Drawing: pointer events (mouse, touch, pen), black 3px round strokes on white. Map pointer coordinates from CSS
    pixels to canvas pixels (the canvas is displayed scaled). Call `onChange()` when a stroke ends.
  - `clear()` fills white. `stamp(text)` clears the bottom band (y â‰¥ 148) and writes the text there in bold 20px
    monospace, word-wrapped to 368px, 22px line height, starting at x=8, y=150.
  - `toBitmap()` **must be exactly this** (`g` is the canvas 2D context; `WIDTH` comes from `../core/page.js`):
    ```js
    // Standard resolution: each encoded line = OR of two canvas rows (thin strokes survive). 192 rows -> 96 lines.
    const toBitmap = () => {
      const d = g.getImageData(0, 0, canvas.width, canvas.height).data, H = canvas.height / 2, px = new Uint8Array(WIDTH * H);
      const ink = (i) => 0.299 * d[4 * i] + 0.587 * d[4 * i + 1] + 0.114 * d[4 * i + 2] < 140;
      for (let y = 0; y < H; y++) for (let x = 0; x < WIDTH; x++) px[y * WIDTH + x] = ink(2 * y * WIDTH + x) || ink((2 * y + 1) * WIDTH + x) ? 1 : 0;
      return { width: WIDTH, height: H, pixels: px };
    };
    ```
  - In `main.js`: wire `#clear` and `#stamp`, stamp the default text on load, and after every change show the airtime in `#estimate`:
    `estimateAirtimeSeconds(encodePage(pad.toBitmap(), 1).map((f) => f.length), { sampleRate: 48000, mode: modeSel.value, handshake: false })`
    â†’ e.g. `14 frames Â· â‰ˆ 21 s of screaming per pass`. Also update it when `#mode` changes.
  - Check: draw with a finger on a phone; the estimate changes as you draw.
  - _Requirements: 1.1â€“1.3_

- [x] 7. Send: the screech, driving the bot (`src/app/send.js`)
  ```js
  import { modulate } from '../modem/modem.js';
  import { encodePage, planTransmission } from '../core/page.js';
  import { readLevels } from '../bot/faxbot.js';
  import { audio } from '../audio/audio.js';

  // passes: 1, 2 â€¦ or 0 = repeat until stopped (loops the data, handshake plays once)
  export function send({ bitmap, mode, passes, bot, say, onDone }) {
    const a = audio(), frames = encodePage(bitmap), repeat = passes === 0;
    const plan = planTransmission(frames, repeat ? 1 : passes);
    const { samples, timeline } = modulate(plan, { sampleRate: a.sampleRate, mode, handshake: true });
    const buf = a.createBuffer(1, samples.length, a.sampleRate); buf.copyToChannel(samples, 0);
    const src = a.createBufferSource(); src.buffer = buf;
    const an = a.createAnalyser(); an.fftSize = 2048; an.smoothingTimeConstant = 0.3;
    src.connect(an).connect(a.destination);
    if (repeat) { src.loop = true; src.loopStart = timeline[0] / a.sampleRate; }
    const t0 = a.currentTime + 0.05; src.start(t0);
    const fb = new Uint8Array(an.frequencyBinCount), tb = new Float32Array(an.fftSize), passLen = samples.length - timeline[0];
    bot.setState('handshake'); say('Handshaking');
    let raf;
    const tick = () => {
      let s = (a.currentTime - t0) * a.sampleRate;
      const { rms, bands } = readLevels(an, a.sampleRate, fb, tb);
      bot.setLevel(rms, bands);
      if (s >= timeline[0]) {
        if (bot.state !== 'transmitting') { bot.setState('transmitting'); say('Transmitting'); }
        if (repeat) s = timeline[0] + ((s - timeline[0]) % passLen);
        const i = timeline.filter((t) => t <= s).length;
        bot.setLcd(`TX ${((i - 1) % frames.length) + 1}/${frames.length}`);
        bot.setFeed((s - timeline[0]) / passLen);
      }
      raf = requestAnimationFrame(tick);
    };
    tick();
    src.onended = () => {
      cancelAnimationFrame(raf); bot.setLevel(0); bot.setState('complete', 'SENT âœ“'); say('Page sent');
      setTimeout(() => bot.state === 'complete' && bot.setState('idle'), 2500);
      onDone?.();
    };
    return { stop: () => src.stop() };
  }
  ```
  - In `main.js`: `#send` click â†’ `tx = send({ bitmap: pad.toBitmap(), mode: modeSel.value, passes: +passesSel.value, bot, say, onDone })`;
    hide `#send`, show `#stop`; `#stop` â†’ `tx.stop()`; `onDone` swaps the buttons back.
  - `#wav` â†’ `modulate(planTransmission(encodePage(pad.toBitmap()), 2), { sampleRate: 48000, mode, handshake: true })`, then
    download `wav(samples, 48000)` as `phantom-fax.wav` (object URL + `<a download>`).
  - Check: press SEND with the volume up; the bot screams with its mouth jabbering and the bars moving; the LCD counts `TX i/n`.
  - _Requirements: 2.1â€“2.7, 9.2â€“9.3_

- [x] 8. Receive: decode and print onto the bot's paper (`src/app/receive.js`)
  ```js
  import { Demodulator } from '../modem/modem.js';
  import { parseFrame, PageAssembler, WIDTH } from '../core/page.js';

  // Returns { push(chunk) }. Calls onPage({ pixels, height, pageId }) once per complete page.
  export function makeReceiver(sampleRate, { bot, say, onPage }) {
    const demod = new Demodulator(sampleRate), asm = new PageAssembler(), ctx = bot.paper.ctx;
    let saved = null;
    const paint = (start, count) => {             // each encoded line is drawn twice (standard resolution)
      const img = ctx.createImageData(WIDTH, count * 2);
      for (let y = 0; y < count * 2; y++) for (let x = 0; x < WIDTH; x++) {
        const on = asm.pixels[(start + (y >> 1)) * WIDTH + x], o = 4 * (y * WIDTH + x);
        img.data[o] = img.data[o + 1] = img.data[o + 2] = on ? 26 : 244; img.data[o + 3] = 255;
      }
      ctx.putImageData(img, 0, start * 2);
    };
    const newPage = (lines) => {                  // fresh paper; ember streaks mark lines not received yet
      bot.paper.reset(lines * 2); bot.setState('receiving'); say('Receiving a page');
      ctx.fillStyle = 'rgba(255,90,54,0.35)'; for (let y = 0; y < lines * 2; y += 2) ctx.fillRect(0, y, WIDTH, 1);
    };
    const contiguous = () => { let n = 0; while (n < asm.height && asm.lineStatus[n]) n++; return n; };
    return {
      get level() { return demod.signalLevel; },
      push(chunk) {
        for (const ev of demod.push(chunk)) {
          const f = parseFrame(ev.bytes);
          if (!f) { bot.frameFailed(); continue; }
          if (f.pageId !== asm.pageId) newPage(f.height);
          const r = asm.add(f);
          if (r.lines) { paint(...r.lines); bot.frameReceived(); }
          bot.paper.reveal(Math.max(contiguous(), r.lines ? r.lines[0] + r.lines[1] : 0) * 2);
          bot.setLcd(`RX ${asm.received.size}/${asm.total}`);
          if (r.result === 'complete' && saved !== asm.pageId) {
            saved = asm.pageId; bot.setState('complete', 'PAGE OK'); say('Page complete');
            onPage({ pixels: asm.pixels.slice(), height: asm.height, pageId: asm.pageId });
            setTimeout(() => bot.state === 'complete' && bot.setState('listening'), 3000);
          }
        }
      },
    };
  }
  ```
  - In `main.js`, `#listen` toggles the mic:
    ```js
    import { readLevels } from './bot/faxbot.js';
    let mic = null, raf = 0;
    listenBtn.onclick = async () => {
      if (mic) { mic.stop(); mic = null; cancelAnimationFrame(raf); bot.setState('idle'); listenBtn.textContent = 'LISTEN'; return; }
      try {
        let rx;
        mic = await openMic((chunk) => rx.push(chunk));
        rx = makeReceiver(mic.sampleRate, { bot, say, onPage: saveToInbox });
        bot.setState('listening'); say('Listening'); listenBtn.textContent = 'STOP LISTENING';
        const fb = new Uint8Array(1024), tb = new Float32Array(2048);
        const loop = () => { bot.setLevel(readLevels(mic.analyser, mic.sampleRate, fb, tb).rms); raf = requestAnimationFrame(loop); };
        loop();
      } catch (e) { mic = null; bot.setState('error', 'NO MIC'); say(`Microphone unavailable: ${e.message}`); }
    };
    ```
  - `#file` decodes a recording: `const buf = await audio().decodeAudioData(await file.arrayBuffer())`, then feed
    `buf.getChannelData(0)` to a new `makeReceiver(buf.sampleRate, â€¦)` in 2400-sample chunks with `setTimeout(â€¦, 0)` between
    batches of 20 chunks (keeps the UI alive), then push 1 s of silence to flush.
  - Check: laptop tab A on SEND, phone (or a second tab) on RECEIVE â†’ LISTEN. The page prints out of the bot's mouth.
  - Also add `tests/receive.test.mjs` (no DOM needed; a stub bot). It must pass before you try real devices:
    ```js
    import { test } from 'node:test'; import assert from 'node:assert';
    import { modulate, simulateChannel } from '../src/modem/modem.js';
    import { encodePage, planTransmission, WIDTH } from '../src/core/page.js';
    import { makeReceiver } from '../src/app/receive.js';
    test('receive snippet prints a page from a simulated room', () => {
      const H = 96, px = new Uint8Array(WIDTH * H); for (let i = 0; i < px.length; i++) px[i] = ((i % WIDTH) >> 4) % 3 === 0 && (i / WIDTH) % 10 < 4 ? 1 : 0;
      const fs = 48000, { samples } = modulate(planTransmission(encodePage({ width: WIDTH, height: H, pixels: px }), 2), { sampleRate: fs, mode: 'dual', handshake: true });
      const room = simulateChannel(samples, fs, { snrDb: 12, gain: 0.3, echoDelayMs: 6, echoGain: 0.3, clockPpm: 120, leadingSilenceMs: 300 }, 42);
      const calls = []; let pages = [], revealed = 0;
      const ctx = { fillStyle: '', fillRect() {}, createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }), putImageData() {} };
      const bot = { state: 'idle', paper: { ctx, reset: (n) => calls.push(['reset', n]), reveal: (n) => { revealed = n; } },
        setState(s) { this.state = s; calls.push(s); }, setLcd() {}, frameReceived() {}, frameFailed() { calls.push('fail'); } };
      const rx = makeReceiver(fs, { bot, say() {}, onPage: (p) => pages.push(p) });
      for (let i = 0; i < room.length; i += 2400) rx.push(room.subarray(i, i + 2400));
      rx.push(new Float32Array(fs));
      assert.equal(pages.length, 1); assert.deepEqual(pages[0].pixels, px); assert.equal(revealed, H * 2);
      assert.ok(calls.includes('receiving') && calls.includes('complete'));
    });
    ```
  - _Requirements: 3.1â€“3.8, 9.4â€“9.6_

- [x] 9. Line test (single device, no mic needed: the judges' 60-second demo)
  ```js
  import { modulate, simulateChannel } from '../modem/modem.js';
  // in the #linetest click handler:
  const fs = 48000, plan = planTransmission(encodePage(pad.toBitmap()), 2);
  const { samples } = modulate(plan, { sampleRate: fs, mode: modeSel.value, handshake: true });
  const room = simulateChannel(samples, fs, { snrDb: +snr.value, gain: 0.3, echoDelayMs: 6, echoGain: 0.3, clockPpm: 120, leadingSilenceMs: 300 }, Date.now() | 0);
  const rx = makeReceiver(fs, { bot, say, onPage: saveToInbox });
  bot.setState('listening');
  let i = 0; const step = 2400 * 8;                // 8x real time
  const tick = () => { rx.push(room.subarray(i, i + step)); bot.setLevel(0.5); i += step; if (i < room.length) setTimeout(tick, 50); else rx.push(new Float32Array(fs)); };
  tick();
  ```
  - Check: at SNR 12 the page completes; at SNR 0 some lines stay as ember streaks.
  - _Requirements: 4.1â€“4.4_

- [x] 10. Inbox
  - [x] 10c. Save a partly received page to the inbox (manual button, PARTIAL label)
  - [x] 10d. Wide-screen layout: bot left, controls right (`src/storage/inbox.js` + rendering in `main.js`): **you write this**
  - IndexedDB, no library. Database `phantom-fax`, version 1, object store `pages` (`keyPath: 'id'`, `autoIncrement`).
  - Export `addPage(page)` (stores `{ pixels, height, pageId, receivedAt: Date.now() }`), `listPages()`, `deletePage(id)`; all return promises.
  - `saveToInbox(page)` in `main.js` = `addPage(page)`, then re-render `#inbox`.
  - Render newest first. Each card: the page drawn on a canvas (384 wide, every encoded line drawn twice, ink `#1a1a1a`
    on paper `#f4f1e8`), the received time, **Download PNG** (`canvas.toBlob` â†’ `<a download="phantom-fax-<id>.png">`) and **Delete**.
  - Empty state: "No ghosts yet. Go to RECEIVE and press LISTEN."
  - Check: run the Line test twice; two pages appear; reload; they are still there; Delete removes one.
  - _Requirements: 5.1â€“5.3_

- [ ] 11. Offline PWA
  - `vite.config.js`:
    ```js
    import { VitePWA } from 'vite-plugin-pwa';
    // plugins: [basicSsl(), VitePWA({ registerType: 'autoUpdate', workbox: { globPatterns: ['**/*.{js,css,html,webp,png,svg}'] },
    //   manifest: { name: 'Phantom Fax', short_name: 'PhantomFax', theme_color: '#0d0f0c', background_color: '#0d0f0c', display: 'standalone',
    //               icons: [{ src: 'icon-512.png', sizes: '512x512', type: 'image/png' }] } })]
    ```
  - Make `public/icon-512.png` from `design/faxbot/art/bot-idle.webp` (resize to 512).
  - Check: `npm run build && npm run preview`, load once, go offline, reload: it still works.
  - _Requirements: 6.1â€“6.4_

- [x] 12. Deploy to GitHub Pages (`.github/workflows/pages.yml`)
  ```yaml
  name: pages
  on: { push: { branches: [main] }, workflow_dispatch: {} }
  permissions: { contents: read, pages: write, id-token: write }
  jobs:
    deploy:
      runs-on: ubuntu-latest
      environment: { name: github-pages }
      steps:
        - uses: actions/checkout@v4
        - uses: actions/setup-node@v4
          with: { node-version: 22 }
        - run: npm ci && npm test && npm run build
        - uses: actions/upload-pages-artifact@v3
          with: { path: dist }
        - uses: actions/deploy-pages@v4
  ```
  - In the repo settings: Pages â†’ Source: GitHub Actions. Check the live URL on a phone (HTTPS, so the mic works).
  - _Requirements: 6.1, 8.1_

- [ ] 13. Judge-ready README: **you write this**
  - Pitch (one paragraph: fax over sound, no network, a haunted fax bot), the live URL, the video link.
  - **60-second test** on one device: open the URL â†’ RECEIVE â†’ Line test â†’ a page prints and lands in the Inbox.
  - **Two-device test**: laptop on SEND, phone on RECEIVE â†’ LISTEN (Safari on iPhone, volume up, about 30 cm apart).
  - How it works: the pipeline from `steering/contracts.md` and the modem numbers (MFSK, 4 bands Ã— 16 tones, 50 ms
    symbols, chirp sync, CRC-16, ECM repeats, dual 160 bps / robust 80 bps, 17/17 frames over the air).
  - **Prior work (required disclosure):** the modem, page codec and mic capture were prototyped during the hackathon
    in `poc/` before this Kiro build; the bot art was generated with muse.ai. Say which parts Kiro built.
  - **How Kiro was used:** specs, steering, the hooks from task 2b, the property tests from task 2c (and anything they
    caught), drawn from `docs/KIRO_LOG.md`. Screenshots from `docs/media/`.
  - Confirm the MIT `LICENSE` shows in the GitHub About section.
  - _Requirements: 8.1â€“8.3_

- [ ]* 14. MCP smoke test (optional): with a browser MCP (for example Playwright), open the deployed URL, go to RECEIVE,
  press Line test, wait for `PAGE OK` in the bot's status strip, and save a screenshot to `docs/media/`. Log it in `docs/KIRO_LOG.md`.

- [ ]* 15. Stretch: T.4 Modified Huffman instead of nibble RLE (see the fax-codec spec). Only if everything above is done.
- [ ]* 16. Stretch: Whisper mode (17â€“20.5 kHz). Parked: works at 5/7 frames, some frames fail systematically.


