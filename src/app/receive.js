import { Demodulator } from '../modem/modem.js';
import { parseFrame, PageAssembler, WIDTH } from '../core/page.js';

// Returns { push(chunk), level, partial() }. Calls onPage({ pixels, height, pageId }) once per complete page.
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
    partial() {
      if (asm.pageId === null || asm.complete) return null;
      const got = asm.lineStatus.reduce((a, b) => a + b, 0);
      if (!got) return null;
      return { pixels: asm.pixels.slice(), height: asm.height, pageId: asm.pageId, partial: true, linesReceived: got, linesTotal: asm.height };
    },
  };
}
