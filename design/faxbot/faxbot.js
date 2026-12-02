// Phantom Fax bot: the haunted fax-machine character, built from the muse.ai art layers in ./art/.
//
//   const bot = createFaxBot(document.getElementById('bot'), { art: '/design/faxbot/art/' });
//   bot.setState('transmitting');          // idle | handshake | transmitting | listening | receiving | complete | error
//   bot.setLcd('TX 3/17');                 // status line under the bot
//   bot.setLevel(rms, bands);              // every animation frame while audio plays (rms 0..1, bands = 4 values 0..1)
//   bot.setFeed(0.4);                      // transmit progress 0..1 (shown as a thin progress bar under the bot)
//   bot.paper.reset(lines);                // receiving: new page of `lines` display rows (canvas is 384 wide)
//   bot.paper.ctx                          // draw received rows here (2D context, 384 x lines)
//   bot.paper.reveal(rowsPrinted);         // paper slides out of the mouth to show rows 0..rowsPrinted
//   bot.frameReceived(); bot.frameFailed();// antenna flash / flinch
//
// How the art is used (all three renders share the same 1600x1600 framing, so they stack exactly):
//   body-idle      idle, complete, error (tinted)     eyes are painted in; blinks are drawn on top
//   body-listen    listening, receiving               antenna up; the paper comes out of its slit mouth
//   body-transmit  handshake, transmitting            screaming mouth + lightning
// Jabber: while transmitting, the idle body's mouth area is laid over the screaming mouth through a soft
// elliptical mask, and its opacity follows (1 - mouth opening). So the mouth snaps shut and open with the audio.
// Overlay coordinates below are in the renders' own 1600-unit space (the overlay SVG uses viewBox 0 0 1600 1600).

const A = {
  mouth: { cx: 805, cy: 1075, rx: 178, ry: 150 },      // screaming mouth cavity in body-transmit
  bars: { x0: 668, w: 52, gap: 18, bottom: 1205, max: 200 }, // voice bars inside that cavity
  eyes: { x: 640, y: 572, w: 330, h: 130 },            // eye area inside the LCD (idle and listen), for blinks
  lcdGreen: '#77ef65',
  dish: { x: 815, y: 70 },                             // radar dish in body-listen
};

const OVERLAY = `
<svg class="fb-ov" viewBox="0 0 1600 1600" aria-hidden="true">
  <defs>
    <clipPath id="fb-mouthclip"><ellipse cx="${A.mouth.cx}" cy="${A.mouth.cy}" rx="${A.mouth.rx - 18}" ry="${A.mouth.ry - 14}"/></clipPath>
    <filter id="fb-bloom" x="-50%" y="-50%" width="200%" height="200%">
      <feGaussianBlur stdDeviation="9" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge>
    </filter>
  </defs>
  <g id="fb-wavesin">
    ${[0, 1, 2].map(() => `<path class="fb-wave fb-in" d="M ${A.dish.x - 150} ${A.dish.y - 60} A 170 170 0 0 1 ${A.dish.x + 150} ${A.dish.y - 60}"/>`).join('')}
  </g>
  <circle id="fb-tip" cx="${A.dish.x}" cy="${A.dish.y}" r="34" fill="#7cff6b" filter="url(#fb-bloom)" opacity="0"/>
  <g id="fb-blink" opacity="0">
    <rect x="${A.eyes.x}" y="${A.eyes.y}" width="${A.eyes.w}" height="${A.eyes.h}" rx="18" fill="${A.lcdGreen}"/>
    <path d="M 668 650 Q 705 672 742 650 M 868 650 Q 905 672 942 650" fill="none" stroke="#24502a" stroke-width="12" stroke-linecap="round"/>
  </g>
  <g clip-path="url(#fb-mouthclip)"><g id="fb-bars" fill="#7cff6b" filter="url(#fb-bloom)">
    ${[0, 1, 2, 3].map((i) => `<rect x="${A.bars.x0 + i * (A.bars.w + A.bars.gap)}" width="${A.bars.w}" rx="10" y="${A.bars.bottom}" height="0"/>`).join('')}
  </g></g>
</svg>`;

const LCD = { idle: 'READY', handshake: 'CNG… CED…', transmitting: 'TX', listening: 'LISTENING', receiving: 'RX', complete: 'PAGE OK', error: 'LINE FAULT' };
const BODY = { idle: 'idle', complete: 'idle', error: 'idle', listening: 'listen', receiving: 'listen', handshake: 'transmit', transmitting: 'transmit' };

export function createFaxBot(root, { art = 'art/' } = {}) {
  root.classList.add('fb');
  const img = (n, cls = '') => `<img class="fb-body fb-${n} ${cls}" src="${art}body-${n}.webp" alt="" draggable="false">`;
  root.innerHTML = `
    <div class="fb-stage">
      <img class="fb-shadow" src="${art}shadow.webp" alt="" draggable="false">
      <div class="fb-float"><div class="fb-act">
        ${img('idle')}${img('listen')}${img('transmit')}${img('idle', 'fb-jaw')}
        ${OVERLAY}
        <div class="fb-paper"><canvas width="384" height="192"></canvas></div>
      </div></div>
    </div>
    <div class="fb-lcd" aria-hidden="true"><span>READY</span><i></i></div>`;
  const $ = (s) => root.querySelector(s);
  const act = $('.fb-act'), jaw = $('.fb-jaw'), bars = [...root.querySelectorAll('#fb-bars rect')], tip = $('#fb-tip');
  const blink = $('#fb-blink'), lcd = $('.fb-lcd span'), feed = $('.fb-lcd i'), paperEl = $('.fb-paper'), canvas = $('.fb-paper canvas');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let state = 'idle', target = 0, level = 0, bands = [0, 0, 0, 0], shown = [0, 0, 0, 0], rows = 0;
  let nextBlink = performance.now() + 2500, blinkUntil = 0, flashUntil = 0;

  const replay = (cls) => { act.classList.remove(cls); void act.offsetWidth; act.classList.add(cls); };

  const api = {
    get state() { return state; },
    setState(s, text) {
      const prevBody = BODY[state];
      state = s; root.dataset.state = s; root.dataset.body = BODY[s] || 'idle';
      lcd.textContent = text || LCD[s] || s.toUpperCase();
      if (s !== 'transmitting') feed.style.width = '0';
      if (s === 'transmitting' || s === 'handshake' || s === 'listening') api.paper.hide();
      if (BODY[s] !== prevBody) replay('fb-pop');           // squash-and-stretch on every pose change
      if (s === 'complete') replay('fb-hop');
      if (s === 'error') replay('fb-shake');
      root.style.setProperty('--wave-speed', s === 'receiving' ? '.9s' : '1.6s');
    },
    setLcd(text) { lcd.textContent = text; },
    setLevel(v, b) { target = Math.max(0, Math.min(1, v)); if (b) bands = b; },
    setFeed(p) { feed.style.width = `${(Math.max(0, Math.min(1, p)) * 100).toFixed(1)}%`; },
    frameReceived() { flashUntil = performance.now() + 160; },
    frameFailed() { replay('fb-shake'); root.classList.add('fb-fail'); setTimeout(() => root.classList.remove('fb-fail'), 450); },
    paper: {
      canvas, ctx: canvas.getContext('2d'),
      reset(lines) { canvas.height = lines; rows = 0; paperEl.style.height = '0px'; api.paper.ctx.fillStyle = '#f4f1e8'; api.paper.ctx.fillRect(0, 0, 384, lines); },
      reveal(n) { rows = Math.max(rows, n); paperEl.style.height = `${(paperEl.clientWidth * rows) / 384}px`; },
      hide() { rows = 0; paperEl.style.height = '0px'; },
    },
  };

  function frame(now) {
    const t = now / 1000;
    level += (target - level) * (target > level ? 0.5 : 0.12);
    // Mouth opening 0..1. Modem audio is a steady drone, so a syllable rhythm (~2.6 Hz) is layered on its loudness.
    let open = 0;
    if (state === 'transmitting') {
      const chatter = reduced ? 0.8 : 0.35 + 0.65 * Math.abs(Math.sin(t * 2 * Math.PI * 2.6 + 1.8 * Math.sin(t * 1.3)));
      open = Math.min(1, level * 1.6) * chatter;
    } else if (state === 'handshake') open = Math.min(1, level * 1.6) * (0.6 + (reduced ? 0 : 0.15 * Math.sin(t * 40)));
    jaw.style.opacity = (1 - Math.min(1, open * 1.4)).toFixed(3);
    act.style.setProperty('--open', open.toFixed(3));
    // Voice bars: the tone currently sent in each of the 4 data bands.
    for (let i = 0; i < 4; i++) {
      shown[i] += ((state === 'transmitting' ? bands[i] : 0) - shown[i]) * 0.55;
      const h = shown[i] * open * A.bars.max;
      bars[i].setAttribute('y', A.bars.bottom - h); bars[i].setAttribute('height', h);
    }
    // Antenna tip glows with the mic level; flashes on each good frame.
    if (state === 'listening' || state === 'receiving') {
      tip.setAttribute('opacity', now < flashUntil ? 1 : (0.15 + 0.6 * level).toFixed(2));
      tip.setAttribute('fill', now < flashUntil ? '#ffffff' : '#7cff6b');
      root.style.setProperty('--wave-alpha', (0.25 + 0.75 * level).toFixed(2));
    } else tip.setAttribute('opacity', 0);
    // Blinks (the eyes are painted, so a blink is a lid drawn over them).
    if (now > nextBlink && (state === 'idle' || state === 'listening') && !reduced) { blinkUntil = now + 140; nextBlink = now + 2500 + Math.random() * 3500; }
    blink.setAttribute('opacity', now < blinkUntil ? 1 : 0);
    requestAnimationFrame(frame);
  }
  api.setState('idle');
  requestAnimationFrame(frame);
  return api;
}

// Helper: RMS level, plus for each of the 4 data bands the position of the loudest tone in that band (0..1).
// Every band is equally loud, so the tone position is what changes: the voice bars literally show the data being sent.
// Band edges match the modem: 1800/2700/3600/4500 Hz + 16 tones x 50 Hz. Use an AnalyserNode with fftSize 2048.
export function readLevels(analyser, sampleRate, freqBuf, timeBuf) {
  analyser.getFloatTimeDomainData(timeBuf);
  let s = 0; for (const v of timeBuf) s += v * v;
  const rms = Math.min(1, Math.sqrt(s / timeBuf.length) * 3.5);
  analyser.getByteFrequencyData(freqBuf);
  const hz = sampleRate / analyser.fftSize;
  const bands = [1800, 2700, 3600, 4500].map((f0) => {
    const a = Math.floor(f0 / hz), b = Math.ceil((f0 + 750) / hz); let m = 0, at = a;
    for (let i = a; i <= b; i++) if (freqBuf[i] > m) { m = freqBuf[i]; at = i; }
    return m < 120 ? 0 : 0.2 + (0.8 * (at - a)) / (b - a);
  });
  return { rms, bands };
}
