import { test } from 'node:test';
import assert from 'node:assert';
import { modulate, simulateChannel } from '../src/modem/modem.js';
import { encodePage, planTransmission, WIDTH } from '../src/core/page.js';
import { makeReceiver } from '../src/app/receive.js';

test('receive snippet prints a page from a simulated room', () => {
  const H = 96, px = new Uint8Array(WIDTH * H);
  for (let i = 0; i < px.length; i++) px[i] = ((i % WIDTH) >> 4) % 3 === 0 && (i / WIDTH) % 10 < 4 ? 1 : 0;
  const fs = 48000, { samples } = modulate(planTransmission(encodePage({ width: WIDTH, height: H, pixels: px }), 2), { sampleRate: fs, mode: 'dual', handshake: true });
  const room = simulateChannel(samples, fs, { snrDb: 12, gain: 0.3, echoDelayMs: 6, echoGain: 0.3, clockPpm: 120, leadingSilenceMs: 300 }, 42);
  const calls = [];
  let pages = [], revealed = 0;
  const ctx = { fillStyle: '', fillRect() {}, createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }), putImageData() {} };
  const bot = {
    state: 'idle',
    paper: { ctx, reset: (n) => calls.push(['reset', n]), reveal: (n) => { revealed = n; } },
    setState(s) { this.state = s; calls.push(s); },
    setLcd() {},
    frameReceived() {},
    frameFailed() { calls.push('fail'); }
  };
  const rx = makeReceiver(fs, { bot, say() {}, onPage: (p) => pages.push(p) });
  for (let i = 0; i < room.length; i += 2400) rx.push(room.subarray(i, i + 2400));
  rx.push(new Float32Array(fs));
  assert.equal(pages.length, 1);
  assert.deepEqual(pages[0].pixels, px);
  assert.equal(revealed, H * 2);
  assert.ok(calls.includes('receiving') && calls.includes('complete'));
});
