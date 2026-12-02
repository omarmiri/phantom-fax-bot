// Node loopback tests for the POC modem and page codec. Run: node poc/loopback.test.mjs
import { modulate, Demodulator, simulateChannel, crc16, goertzel, mulberry32, estimateAirtimeSeconds } from '../src/modem/modem.js';
import { encodePage, parseFrame, PageAssembler, planTransmission, WIDTH } from '../src/core/page.js';

let failures = 0;
const check = (name, ok, extra = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? '  ' + extra : ''}`); if (!ok) failures++; };
const eq = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
const randBytes = (rnd, n) => Uint8Array.from({ length: n }, () => (rnd() * 256) | 0);

function demodAll(samples, fs, chunk = 2048) {
  const d = new Demodulator(fs), ev = [];
  for (let i = 0; i < samples.length; i += chunk) ev.push(...d.push(samples.subarray(i, i + chunk)));
  ev.push(...d.push(new Float32Array(fs))); // flush with 1 s of silence
  return { ev, d };
}

// 1. CRC
check('CRC-16/X-25 check value', crc16(new TextEncoder().encode('123456789')) === 0x906e);

// 2. Orthogonality
{
  const fs = 48000, n = 1920, x = new Float32Array(n);
  for (let i = 0; i < n; i++) x[i] = Math.sin((2 * Math.PI * 2400 * i) / fs + 0.7);
  const p0 = goertzel(x, 0, n, 2400, fs), p1 = goertzel(x, 0, n, 2350, fs), p2 = goertzel(x, 0, n, 2450, fs);
  check('Goertzel orthogonality at 50 Hz spacing', p1 / p0 < 1e-6 && p2 / p0 < 1e-6, `leak=${(Math.max(p1, p2) / p0).toExponential(1)}`);
}

// 3. Clean loopback
for (const fs of [44100, 48000]) for (const mode of ['robust', 'dual', 'standard']) for (const handshake of [false, true]) {
  const rnd = mulberry32(fs + mode.length + (handshake ? 1 : 0));
  const bursts = [1, 2, 3, 58, 255].map((n) => randBytes(rnd, n));
  const opts = { sampleRate: fs, mode, handshake };
  const { samples } = modulate(bursts, opts);
  const { ev } = demodAll(samples, fs);
  const ok = ev.length === bursts.length && ev.every((e, i) => eq(e.bytes, bursts[i]) && e.mode === mode);
  const amp = samples.every((v) => v >= -1 && v <= 1);
  const air = Math.abs(estimateAirtimeSeconds(bursts.map((b) => b.length), opts) * fs - samples.length) < 1e-6;
  check(`clean loopback fs=${fs} ${mode} handshake=${handshake}`, ok && amp && air, `got ${ev.length}/${bursts.length}`);
}

// 4. Chunking invariance
{
  const fs = 48000, rnd = mulberry32(7);
  const bursts = [randBytes(rnd, 40), randBytes(rnd, 17)];
  const { samples } = modulate(bursts, { sampleRate: fs, mode: 'standard', handshake: true });
  const a = demodAll(samples, fs, 128).ev, b = demodAll(samples, fs, 7777).ev, c = demodAll(samples, fs, 1).ev;
  check('chunking invariance (128 / 7777 / 1)', a.length === 2 && [b, c].every((e) => e.length === 2 && e.every((x, i) => eq(x.bytes, a[i].bytes))));
}

// 5. Silence and noise
{
  const fs = 48000, rnd = mulberry32(3);
  const silence = demodAll(new Float32Array(fs * 5), fs).ev;
  const noise = Float32Array.from({ length: fs * 5 }, () => (rnd() - 0.5) * 0.5);
  let threw = false, noiseEv = [];
  try { noiseEv = demodAll(noise, fs).ev; } catch { threw = true; }
  check('silence yields no bursts', silence.length === 0);
  check('noise never throws', !threw, `${noiseEv.length} false bursts (CRC will reject)`);
}

// 6. SNR sweep through a simulated room
console.log('\nFrame success vs SNR (58-byte bursts, echo 0.3 @ 6 ms, 150 ppm clock offset, gain 0.3):');
console.log('SNR dB  robust    dual  standard');
for (const snr of [0, 3, 6, 10, 15, 20, 30]) {
  const row = [];
  for (const mode of ['robust', 'dual', 'standard']) {
    const fs = 48000, rnd = mulberry32(100 + snr);
    const bursts = Array.from({ length: mode === 'robust' ? 6 : 15 }, () => randBytes(rnd, 58));
    const { samples } = modulate(bursts, { sampleRate: fs, mode, handshake: true });
    const rx = simulateChannel(samples, fs, { snrDb: snr, gain: 0.3, echoDelayMs: 6, echoGain: 0.3, clockPpm: 150, leadingSilenceMs: 700 }, snr + 1);
    const { ev } = demodAll(rx, fs);
    const good = bursts.filter((b) => ev.some((e) => eq(e.bytes, b))).length;
    row.push(`${good}/${bursts.length}`.padStart(mode === 'standard' ? 8 : 6));
  }
  console.log(`${String(snr).padStart(6)}  ${row.join('  ')}`);
}
// Targets from the spec
for (const [mode, snr] of [['standard', 20], ['dual', 12], ['robust', 8]]) {
  const fs = 44100, rnd = mulberry32(999);
  const bursts = Array.from({ length: 10 }, () => randBytes(rnd, 58));
  const { samples } = modulate(bursts, { sampleRate: fs, mode, handshake: false });
  const rx = simulateChannel(samples, fs, { snrDb: snr, gain: 0.05, echoDelayMs: 8, echoGain: 0.3, clockPpm: -200, leadingSilenceMs: 1234 }, 5);
  const { ev } = demodAll(rx, fs);
  const good = bursts.filter((b) => ev.some((e) => eq(e.bytes, b))).length;
  check(`spec target: ${mode} exact at SNR ${snr} dB, echo 0.3@8ms, -200 ppm, gain 0.05`, good === bursts.length, `${good}/${bursts.length}`);
}

// 7. End-to-end page
{
  const H = 192, px = new Uint8Array(WIDTH * H);
  const set = (x, y) => { if (x >= 0 && x < WIDTH && y >= 0 && y < H) px[y * WIDTH + x] = 1; };
  for (let a = 0; a < 6.283; a += 0.002) for (let t = 0; t < 3; t++) set(Math.round(96 + (60 - t) * Math.cos(a)), Math.round(96 + (60 - t) * Math.sin(a)));
  for (let x = 180; x < 370; x++) for (let k = 0; k < 6; k++) if ((x * 7 + k * 13) % 11 < 5) set(x, 40 + k * 22 + ((x >> 3) % 3)), set(x, 41 + k * 22);
  const frames = encodePage({ width: WIDTH, height: H, pixels: px }, 4242);
  const bytes = frames.reduce((s, f) => s + f.length, 0);
  const fs = 48000;
  const plan = planTransmission(frames, 2);
  const opts = { sampleRate: fs, mode: 'standard', handshake: true };
  const air = estimateAirtimeSeconds(frames.map((f) => f.length), opts);
  const { samples } = modulate(plan, opts);
  const rx = simulateChannel(samples, fs, { snrDb: 14, gain: 0.2, echoDelayMs: 7, echoGain: 0.35, clockPpm: 120, leadingSilenceMs: 500 }, 11);
  const t0 = performance.now();
  const { ev } = demodAll(rx, fs);
  const ms = performance.now() - t0;
  const asm = new PageAssembler();
  let crcOk = 0, firstPass = new Set();
  ev.forEach((e) => { const f = parseFrame(e.bytes); if (f) { crcOk++; if (e.atSample < samples.length / 2 + fs) firstPass.add(f.seq); asm.add(f); } });
  const exact = asm.complete && asm.pixels.every((v, i) => v === px[i]);
  console.log(`\nPage 384x${H}: ${frames.length} frames, ${bytes} bytes, ${air.toFixed(1)} s per pass (standard), demod ${(ms / 1000).toFixed(1)} s for ${(rx.length / fs).toFixed(1)} s of audio`);
  check('end-to-end page through noisy room (SNR 14 dB), 2 passes', exact, `first pass ${firstPass.size}/${frames.length}, CRC-ok bursts ${crcOk}/${plan.length}`);
  check('demod faster than real time x4', ms < (rx.length / fs) * 250);
}

// 8. Whisper band (17–20.45 kHz)
{
  const demodWith = (samples, fs, profile) => {
    const d = new Demodulator(fs, profile), ev = [];
    for (let i = 0; i < samples.length; i += 2048) ev.push(...d.push(samples.subarray(i, i + 2048)));
    ev.push(...d.push(new Float32Array(fs)));
    return ev;
  };
  for (const fs of [44100, 48000]) for (const mode of ['dual', 'robust']) {
    const rnd = mulberry32(fs + 77);
    const bursts = [1, 58, 255].map((n) => randBytes(rnd, n));
    const { samples } = modulate(bursts, { sampleRate: fs, mode, handshake: true, profile: 'whisper' });
    const ev = demodWith(samples, fs, 'whisper');
    check(`whisper clean loopback fs=${fs} ${mode}`, ev.length === 3 && ev.every((e, i) => eq(e.bytes, bursts[i])), `got ${ev.length}/3`);
  }
  // A quiet whisper signal in a room with loud low-frequency noise (voices, fans): the 15 kHz high-pass must save sync.
  const fs = 48000, rnd = mulberry32(5150);
  const bursts = Array.from({ length: 8 }, () => randBytes(rnd, 58));
  const { samples } = modulate(bursts, { sampleRate: fs, mode: 'dual', profile: 'whisper' });
  const rx = simulateChannel(samples, fs, { snrDb: 20, gain: 0.03, echoDelayMs: 4, echoGain: 0.3, clockPpm: 150, leadingSilenceMs: 400 }, 9);
  // Hum and voices far louder than the whisper signal, plus moderate broadband hiss. (Hiss strong enough to bury the
  // 17–20 kHz band itself, e.g. 0.1 uniform here, does defeat dual mode; the real room measured 34–39 dB margin up there.)
  for (let i = 0; i < rx.length; i++) rx[i] += 0.3 * Math.sin((2 * Math.PI * 220 * i) / fs) + 0.2 * Math.sin((2 * Math.PI * 1300 * i) / fs + 1) + 0.02 * (rnd() - 0.5);
  const ev = demodWith(rx, fs, 'whisper');
  const good = bursts.filter((b) => ev.some((e) => eq(e.bytes, b))).length;
  check('whisper dual under loud low-frequency hum (~30 dB louder than the signal)', good === bursts.length, `${good}/${bursts.length}`);
  // No cross-talk: each decoder ignores the other band's transmissions.
  const aud = modulate([randBytes(rnd, 40)], { sampleRate: fs, mode: 'dual', handshake: true }).samples;
  const whi = modulate([randBytes(rnd, 40)], { sampleRate: fs, mode: 'dual', profile: 'whisper' }).samples;
  check('audible decoder ignores whisper, whisper decoder ignores audible', demodWith(whi, fs, 'audible').length === 0 && demodWith(aud, fs, 'whisper').length === 0);
  const wAir = estimateAirtimeSeconds([58], { sampleRate: fs, mode: 'dual', handshake: true, profile: 'whisper' });
  const aAir = estimateAirtimeSeconds([58], { sampleRate: fs, mode: 'dual', handshake: true });
  check('whisper skips the audible handshake', aAir - wAir > 2, `${aAir.toFixed(2)} s vs ${wAir.toFixed(2)} s`);
}

console.log(failures ? `\n${failures} FAILED` : '\nALL PASSED');
process.exit(failures ? 1 : 0);
