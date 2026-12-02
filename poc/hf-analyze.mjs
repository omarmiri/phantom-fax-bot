// High-frequency feasibility: analyze a phone recording of the sweep played by hfSweep() (see HF_PLAN).
// For each test frequency, report the loudest 40 ms window (signal) and the median window (noise floor),
// both relative to the 3 kHz reference tone, so we can see where the speaker -> mic path dies.
// Run: node poc/hf-analyze.mjs [recordings/rx-....wav]
import { readFile, readdir } from 'node:fs/promises';
import { goertzel } from './modem.js';

export const HF_PLAN = { ref: 3000, freqs: Array.from({ length: 21 }, (_, i) => 12000 + i * 500), tone: 0.3, gap: 0.1, refDur: 0.5 };

const dir = new URL('./recordings/', import.meta.url);
const name = process.argv[2] || (await readdir(dir)).filter((f) => f.startsWith('rx-')).sort().pop();
const buf = await readFile(new URL(name, dir));
const fs = buf.readUInt32LE(24), n = (buf.length - 44) / 2, x = new Float32Array(n);
for (let i = 0; i < n; i++) x[i] = buf.readInt16LE(44 + 2 * i) / 32768;
console.log(`${name}: ${(n / fs).toFixed(1)} s at ${fs} Hz (Nyquist ${fs / 2} Hz)`);

const win = Math.round(0.04 * fs), hop = Math.round(0.02 * fs);
function profile(f) {
  const p = [];
  for (let s = 0; s + win < n; s += hop) p.push(goertzel(x, s, win, f, fs));
  const sorted = [...p].sort((a, b) => a - b);
  return { peak: sorted[sorted.length - 1], floor: sorted[sorted.length >> 1] };
}
const db = (v) => 10 * Math.log10(Math.max(v, 1e-20));
const ref = profile(HF_PLAN.ref);
console.log(`reference ${HF_PLAN.ref} Hz: peak ${db(ref.peak).toFixed(1)} dB, ${(db(ref.peak) - db(ref.floor)).toFixed(1)} dB above its floor\n`);
console.log('freq Hz   vs 3k ref   above floor   verdict');
for (const f of HF_PLAN.freqs) {
  if (f >= fs / 2) { console.log(`${f}    (above Nyquist)`); continue; }
  const p = profile(f), rel = db(p.peak) - db(ref.peak), snr = db(p.peak) - db(p.floor);
  const verdict = snr > 25 ? 'usable' : snr > 15 ? 'marginal' : 'dead';
  console.log(`${String(f).padEnd(8)} ${rel.toFixed(1).padStart(8)} dB ${snr.toFixed(1).padStart(10)} dB   ${verdict}`);
}
