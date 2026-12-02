import { modulate, Demodulator, simulateChannel, estimateAirtimeSeconds } from './modem.js';
import { encodePage, parseFrame, PageAssembler, planTransmission, WIDTH } from './page.js';

const $ = (id) => document.getElementById(id);
const lcd = (t) => { $('lcd').textContent = t; };
// POC diagnostics: show errors on screen and report them to the local dev server (poc/serve.mjs only).
function diag(msg) {
  lcd(`ERROR: ${msg}`);
  try { fetch('diag', { method: 'POST', body: `${msg} | ${navigator.userAgent} | secure=${window.isSecureContext}` }); } catch {}
}
window.addEventListener('error', (e) => diag(e.message));
window.addEventListener('unhandledrejection', (e) => diag(String(e.reason && (e.reason.message || e.reason))));
let ctx = null;
function audio() {
  if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)();
  if (ctx.state !== 'running') ctx.resume();
  return ctx;
}

// ---------------- draw pad ----------------
const pad = $('draw'), pctx = pad.getContext('2d');
function clearPad() { pctx.fillStyle = '#fff'; pctx.fillRect(0, 0, pad.width, pad.height); }
function stampText(text, y0 = 150) {
  pctx.fillStyle = '#000'; pctx.font = 'bold 20px Consolas, monospace'; pctx.textBaseline = 'top';
  const words = text.split(/\s+/), lines = []; let cur = '';
  for (const w of words) { const t = cur ? cur + ' ' + w : w; if (pctx.measureText(t).width > 368 && cur) { lines.push(cur); cur = w; } else cur = t; }
  if (cur) lines.push(cur);
  lines.forEach((l, i) => pctx.fillText(l, 8, y0 + i * 22));
}
function ghost() {
  pctx.strokeStyle = '#000'; pctx.lineWidth = 3; pctx.lineCap = pctx.lineJoin = 'round';
  pctx.beginPath(); pctx.moveTo(40, 130); pctx.lineTo(40, 60); pctx.arc(80, 60, 40, Math.PI, 0); pctx.lineTo(120, 130);
  for (let x = 120; x > 40; x -= 20) { pctx.lineTo(x - 10, 118); pctx.lineTo(x - 20, 130); } pctx.stroke();
  pctx.fillStyle = '#000'; pctx.fillRect(62, 50, 8, 12); pctx.fillRect(90, 50, 8, 12);
  pctx.beginPath(); pctx.ellipse(80, 88, 9, 12, 0, 0, Math.PI * 2); pctx.fill();
  pctx.font = 'bold 26px Consolas, monospace'; pctx.textBaseline = 'top'; pctx.fillText('FAX FROM', 150, 40); pctx.fillText('BEYOND...', 150, 72);
}
clearPad(); ghost(); stampText($('text').value);

let drawing = false, last = null;
const pt = (e) => { const r = pad.getBoundingClientRect(); return [((e.clientX - r.left) * pad.width) / r.width, ((e.clientY - r.top) * pad.height) / r.height]; };
pad.addEventListener('pointerdown', (e) => { drawing = true; last = pt(e); pad.setPointerCapture(e.pointerId); });
pad.addEventListener('pointermove', (e) => {
  if (!drawing) return; const p = pt(e);
  pctx.strokeStyle = '#000'; pctx.lineWidth = 3; pctx.lineCap = 'round';
  pctx.beginPath(); pctx.moveTo(...last); pctx.lineTo(...p); pctx.stroke(); last = p;
});
pad.addEventListener('pointerup', () => { drawing = false; updateEstimate(); });
$('btnClear').onclick = () => { clearPad(); updateEstimate(); };
$('btnText').onclick = () => { pctx.fillStyle = '#fff'; pctx.fillRect(0, 148, 384, 44); stampText($('text').value); updateEstimate(); };

// Standard resolution: each encoded line is the OR of two canvas rows (thin strokes survive);
// the receiver shows every line twice, like a real fax at 98 lpi.
function bitmap() {
  const d = pctx.getImageData(0, 0, pad.width, pad.height).data, H = pad.height / 2, px = new Uint8Array(WIDTH * H);
  const ink = (i) => 0.299 * d[4 * i] + 0.587 * d[4 * i + 1] + 0.114 * d[4 * i + 2] < 140;
  for (let y = 0; y < H; y++) for (let x = 0; x < WIDTH; x++)
    px[y * WIDTH + x] = ink(2 * y * WIDTH + x) || ink((2 * y + 1) * WIDTH + x) ? 1 : 0;
  return { width: WIDTH, height: H, pixels: px };
}
const opts = (sampleRate) => ({ sampleRate, mode: $('mode').value, handshake: $('handshake').checked, profile: $('band').value });
function updateEstimate() {
  const frames = encodePage(bitmap(), 1), passes = +$('passes').value;
  const bytes = frames.reduce((s, f) => s + f.length, 0);
  const one = estimateAirtimeSeconds(frames.map((f) => f.length), { ...opts(48000), handshake: false });
  const fmt = (s) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;
  const total = passes === 99 ? 'until you press Stop' : fmt(estimateAirtimeSeconds(planTransmission(frames, passes).map((f) => f.length), opts(48000))) + ' in total';
  $('estimate').textContent = `${frames.length} frames · ${bytes} bytes · ≈ ${fmt(one)} of screaming per pass · ${total}`;
}
['mode', 'passes', 'handshake', 'band'].forEach((id) => ($(id).onchange = updateEstimate));
// Whisper defaults to Robust: over the air (laptop -> iPhone) the 17.9–20.45 kHz bands erred 4–10% per tone, too much for dual.
$('band').addEventListener('change', () => { $('mode').value = $('band').value === 'whisper' ? 'robust' : 'dual'; updateEstimate(); });
updateEstimate();

// ---------------- transmit ----------------
let txSrc = null, txTimer = null;
$('btnSend').onclick = () => {
  const a = audio(), frames = encodePage(bitmap()), repeat = $('passes').value === '99';
  const plan = planTransmission(frames, repeat ? 1 : +$('passes').value);
  const { samples, timeline } = modulate(plan, opts(a.sampleRate));
  // POC: record exactly what was sent, for comparing against a phone recording.
  fetch(`upload?name=tx-${Date.now()}.json`, { method: 'POST', body: JSON.stringify({ ...opts(a.sampleRate), bursts: plan.map((b) => Array.from(b)) }) }).catch(() => {});
  const buf = a.createBuffer(1, samples.length, a.sampleRate); buf.copyToChannel(samples, 0);
  txSrc = a.createBufferSource(); txSrc.buffer = buf; txSrc.connect(a.destination);
  if (repeat) { txSrc.loop = true; txSrc.loopStart = timeline[0] / a.sampleRate; } // handshake once, then carousel
  const t0 = a.currentTime + 0.05; txSrc.start(t0);
  $('btnSend').disabled = true; $('btnStop').disabled = false;
  const passLen = samples.length - timeline[0];
  txTimer = setInterval(() => {
    let s = (a.currentTime - t0) * a.sampleRate;
    if (s < timeline[0]) { lcd('HANDSHAKE · CNG… CED… TRAINING…'); return; }
    let pass = 0;
    if (repeat) { pass = Math.floor((s - timeline[0]) / passLen); s = timeline[0] + ((s - timeline[0]) % passLen); }
    const i = timeline.filter((t) => t <= s).length;
    lcd(`TX ${((i - 1) % frames.length) + 1}/${frames.length} · PASS ${repeat ? pass + 1 + ' (REPEAT)' : Math.floor((i - 1) / frames.length) + 1 + '/' + $('passes').value}`);
  }, 100);
  txSrc.onended = () => { clearInterval(txTimer); lcd('TX DONE'); $('btnSend').disabled = false; $('btnStop').disabled = true; };
};
$('btnStop').onclick = () => txSrc && txSrc.stop();

$('btnWav').onclick = () => {
  const plan = planTransmission(encodePage(bitmap()), Math.min(3, +$('passes').value));
  const { samples } = modulate(plan, opts(48000));
  const blob = wav(samples, 48000), url = URL.createObjectURL(blob);
  Object.assign(document.createElement('a'), { href: url, download: 'phantom-fax.wav' }).click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
};
function wav(samples, fs) {
  const b = new ArrayBuffer(44 + samples.length * 2), v = new DataView(b);
  const str = (o, s) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  str(0, 'RIFF'); v.setUint32(4, 36 + samples.length * 2, true); str(8, 'WAVE'); str(12, 'fmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, fs, true);
  v.setUint32(28, fs * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); str(36, 'data'); v.setUint32(40, samples.length * 2, true);
  samples.forEach((s, i) => v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, s)) * 32767, true));
  return new Blob([b], { type: 'audio/wav' });
}

// ---------------- receive ----------------
const paper = $('paper'), qctx = paper.getContext('2d');
const log = (msg, bad) => {
  const el = $('log'); const d = document.createElement('div'); d.textContent = msg; if (bad) d.className = 'bad'; el.prepend(d);
  // POC: mirror receive events to the dev server log so a remote helper can see phone results.
  if (!/^(localhost|127\.)/.test(location.hostname)) fetch('diag', { method: 'POST', body: `rx: ${msg}` }).catch(() => {});
};
function makeReceiver(sampleRate) {
  // Two decoders side by side: the receiver hears either band without being told which one is in use.
  const demods = ['audible', 'whisper'].map((p) => Object.assign(new Demodulator(sampleRate, p), { band: p })), asm = new PageAssembler();
  const demod = demods[0];
  const st = { ok: 0, bad: 0 };
  const stats = () => { $('rxstats').textContent = demods.map((d) => `${d.band}: syncs ${d.stats.syncs} · preamble fails ${d.stats.preambleFails} · peak corr ${d.lastCorr.toFixed(2)}`).join(' | ') + ` · frames ok ${st.ok} · bad CRC ${st.bad}`; };
  function paintLines(start, count) {
    const img = qctx.createImageData(WIDTH, count * 2);
    for (let y = 0; y < count * 2; y++) for (let x = 0; x < WIDTH; x++) {
      const on = asm.pixels[(start + (y >> 1)) * WIDTH + x], o = 4 * (y * WIDTH + x);
      img.data[o] = on ? 26 : 244; img.data[o + 1] = on ? 26 : 241; img.data[o + 2] = on ? 26 : 232; img.data[o + 3] = 255;
    }
    qctx.putImageData(img, 0, start * 2);
  }
  function newPage(h) {
    h *= 2; paper.height = h; qctx.fillStyle = '#f4f1e8'; qctx.fillRect(0, 0, WIDTH, h);
    qctx.fillStyle = 'rgba(255,90,54,0.35)'; for (let y = 0; y < h; y += 2) qctx.fillRect(0, y, WIDTH, 1);
  }
  return {
    demod,
    push(samples) {
      const events = demods.flatMap((d) => d.push(samples).map((e) => ({ ...e, band: d.band })));
      for (const ev of events) {
        const f = parseFrame(ev.bytes);
        if (!f) { st.bad++; log(`✗ CRC fail · ${ev.band} · ${ev.bytes.length} B · ${ev.mode} · q ${ev.quality.toFixed(2)} · corr ${ev.corr.toFixed(2)}`, true); continue; }
        st.ok++;
        if (f.pageId !== asm.pageId) newPage(f.height);
        const r = asm.add(f);
        if (r.lines) paintLines(...r.lines);
        log(`✓ ${ev.band} frame ${f.seq}/${f.total} · lines ${f.startLine}–${f.startLine + f.count - 1} · ${r.result} · q ${ev.quality.toFixed(2)} · corr ${ev.corr.toFixed(2)}`);
        lcd(r.result === 'complete' ? `PAGE COMPLETE ✓ (${f.total} frames)` : `RX ${asm.received.size}/${f.total} · Q ${ev.quality.toFixed(2)}`);
      }
      $('level').style.width = `${Math.round(Math.max(...demods.map((d) => d.signalLevel)) * 100)}%`;
      stats();
    },
  };
}
// Feed a whole recording at `speed`× real time, for the line test and file decode.
function feed(samples, sampleRate, speed, label) {
  const rx = makeReceiver(sampleRate), step = Math.round(sampleRate * 0.05 * speed);
  let i = 0; lcd(label);
  const tick = () => { rx.push(samples.subarray(i, i + step)); i += step; if (i < samples.length) setTimeout(tick, 50); else rx.push(new Float32Array(sampleRate)); };
  tick();
}
$('snr').oninput = () => ($('snrV').textContent = $('snr').value);
$('btnTest').onclick = () => {
  const fs = 48000, plan = planTransmission(encodePage(bitmap()), Math.min(3, +$('passes').value));
  const { samples } = modulate(plan, opts(fs));
  const room = simulateChannel(samples, fs, { snrDb: +$('snr').value, gain: 0.3, echoDelayMs: 6, echoGain: 0.3, clockPpm: 120, leadingSilenceMs: 300 }, (Math.random() * 1e9) | 0);
  feed(room, fs, 8, `LINE TEST · SNR ${$('snr').value} dB · 8× SPEED`);
};
$('file').onchange = async (e) => {
  const file = e.target.files[0]; if (!file) return;
  try {
    const a = audio(), buf = await a.decodeAudioData(await file.arrayBuffer());
    feed(buf.getChannelData(0), buf.sampleRate, 16, `DECODING ${file.name} · 16× SPEED`);
  } catch (err) { lcd(`CAN'T DECODE THAT AUDIO — TRY A .WAV (${err.message})`); }
};

// Live mic
let mic = null;
$('btnListen').onclick = async () => {
  if (mic) { mic.stop(); mic = null; $('btnListen').textContent = 'LISTEN'; lcd('IDLE'); return; }
  lcd('REQUESTING MIC…');
  if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
    diag(`NO MIC API (secure context: ${window.isSecureContext}). OPEN THE https:// ADDRESS, NOT http://`); return;
  }
  const a = audio();
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
  } catch (err) { diag(`MIC REFUSED (${err.name}: ${err.message}). CHECK SITE PERMISSIONS.`); return; }
  await a.resume().catch(() => {});
  lcd('MIC OK · STARTING CAPTURE…');
  const src = a.createMediaStreamSource(stream), mute = a.createGain();
  mute.gain.value = 0; mute.connect(a.destination);
  const rx = makeReceiver(a.sampleRate);
  let node, how;
  try {
    if (!a.audioWorklet) throw new Error('no audioWorklet');
    await a.audioWorklet.addModule('capture-worklet.js');
    node = new AudioWorkletNode(a, 'capture');
    node.port.onmessage = (e) => rx.push(e.data);
    how = 'worklet';
  } catch (err) {
    // Fallback for browsers where the worklet can't load (some mobile browsers, self-signed certs).
    node = a.createScriptProcessor(4096, 1, 1);
    node.onaudioprocess = (e) => rx.push(new Float32Array(e.inputBuffer.getChannelData(0)));
    how = `script-processor (worklet failed: ${err.message})`;
    fetch('diag', { method: 'POST', body: `capture fallback: ${how} | ${navigator.userAgent}` }).catch(() => {});
  }
  src.connect(node).connect(mute);
  const an = a.createAnalyser(); an.fftSize = 2048; src.connect(an);
  log(`listening · ${a.sampleRate} Hz · capture: ${how} · ctx ${a.state}`);
  // POC: keep the raw recording (max 3 min) and upload it to the dev server on stop, for offline analysis.
  const rec = []; let recLen = 0;
  const pushRx = rx.push; rx.push = (s) => { if (recLen < a.sampleRate * 180) { rec.push(s); recLen += s.length; } pushRx(s); };
  let raf = 0; const wf = $('waterfall'), w = wf.getContext('2d'), bins = new Uint8Array(an.frequencyBinCount);
  const lo = Math.floor((1300 / a.sampleRate) * an.fftSize), hi = Math.ceil((5700 / a.sampleRate) * an.fftSize);
  const paint = () => {
    an.getByteFrequencyData(bins);
    w.drawImage(wf, -2, 0);
    for (let y = 0; y < wf.height; y++) {
      const v = bins[hi - Math.floor(((hi - lo) * y) / wf.height)] / 255;
      w.fillStyle = `rgb(${Math.round(124 * v * v)},${Math.round(255 * v)},${Math.round(107 * v * v)})`; w.fillRect(wf.width - 2, y, 2, 1);
    }
    raf = requestAnimationFrame(paint);
  };
  paint();
  lcd(`LISTENING FOR THE DEAD… (${a.sampleRate} Hz)`); $('btnListen').textContent = 'STOP LISTENING';
  // Heartbeat: if no audio arrives within 2 s, say so instead of looking frozen.
  let got = 0; const prevPush = rx.push; rx.push = (s) => { got += s.length; prevPush(s); };
  setTimeout(() => { if (mic && got === 0) diag(`NO AUDIO FRAMES FROM MIC AFTER 2 S (capture: ${how}, ctx ${a.state})`); }, 2000);
  mic = { stop() {
    cancelAnimationFrame(raf); stream.getTracks().forEach((t) => t.stop()); src.disconnect(); node.disconnect();
    const all = new Float32Array(recLen); let o = 0; for (const c of rec) { all.set(c, o); o += c.length; }
    lcd(`UPLOADING ${(recLen / a.sampleRate).toFixed(0)} S RECORDING TO LAPTOP…`);
    fetch(`upload?name=rx-${Date.now()}.wav`, { method: 'POST', body: wav(all, a.sampleRate) })
      .then(() => lcd('RECORDING SENT ✓')).catch((e) => lcd(`UPLOAD FAILED: ${e.message}`));
  } };
};
