// Analyze a real phone recording of a ROBUST transmission: since every band carries the same tone,
// we can measure how often each band alone, and each pair of bands, would have picked the right tone.
// Run: node poc/analyze.mjs [recordings/rx-....wav]
import { readFile, readdir } from 'node:fs/promises';
import { Demodulator, goertzel, toneFreq, P } from './modem.js';

const dir = new URL('./recordings/', import.meta.url);
const name = process.argv[2] || (await readdir(dir)).filter((f) => f.startsWith('rx-')).sort().pop();
const buf = await readFile(new URL(name, dir));
const fs = buf.readUInt32LE(24), n = (buf.length - 44) / 2, x = new Float32Array(n);
for (let i = 0; i < n; i++) x[i] = buf.readInt16LE(44 + 2 * i) / 32768;
console.log(`${name}: ${(n / fs).toFixed(1)} s at ${fs} Hz`);

// Locate bursts with the real demodulator, keeping its internal buffer positions.
const d = new Demodulator(fs), bursts = [];
const orig = d.tryFinishBurst.bind(d);
d.tryFinishBurst = function () { const pend = this.pending; const r = orig(); if (r && r !== 'wait') bursts.push({ ...r, o: pend.preamble.o }); return r; };
for (let i = 0; i < n; i += 4096) d.push(x.subarray(i, i + 4096));
d.push(new Float32Array(fs));
console.log(`bursts: ${bursts.length} (${bursts.map((b) => b.mode).join(', ')})`);

const symLen = Math.round(P.sym * fs), guard = Math.round(P.guard * fs), win = Math.round(P.win * fs);
const chirp = Math.round(P.chirpDur * fs), post = Math.round(P.postChirp * fs);
const argmax = (a) => a.indexOf(Math.max(...a));
const single = [0, 0, 0, 0], pairs = { '0+2': 0, '1+3': 0, '0+1': 0, '2+3': 0 }, all4 = { e: 0 };
let symbols = 0;
const snrByBand = [[], [], [], []];
for (const b of bursts) {
  if (b.mode !== 'robust') continue;
  const nSym = 4 + b.bytes.length * 2;
  for (let s = 0; s < nSym; s++) {
    const st = b.atSample + chirp + post + b.o + s * symLen + guard;
    const p = [0, 1, 2, 3].map((band) => Array.from({ length: 16 }, (_, t) => goertzel(x, st, win, toneFreq(band, t), fs)));
    const sum = p[0].map((_, t) => p[0][t] + p[1][t] + p[2][t] + p[3][t]);
    const truth = argmax(sum); // robust decision passed CRC for these frames, so treat it as ground truth
    symbols++;
    for (let band = 0; band < 4; band++) {
      if (argmax(p[band]) !== truth) single[band]++;
      const others = p[band].filter((_, t) => t !== truth);
      snrByBand[band].push(10 * Math.log10(p[band][truth] / (Math.max(...others) || 1e-12)));
    }
    for (const k of Object.keys(pairs)) { const [a, c] = k.split('+').map(Number); if (argmax(p[a].map((v, t) => v + p[c][t])) !== truth) pairs[k]++; }
  }
}
const pct = (v) => `${((100 * v) / symbols).toFixed(2)}%`;
console.log(`\nrobust symbols analysed: ${symbols}`);
console.log('single-band tone error rate:', single.map((v, i) => `band ${i} (${P.bandBase[i]} Hz) ${pct(v)}`).join(' · '));
console.log('median margin best vs runner-up (dB):', snrByBand.map((a, i) => `band ${i} ${a.sort((p, q) => p - q)[a.length >> 1].toFixed(1)}`).join(' · '));
console.log('two-band pair error rate:', Object.entries(pairs).map(([k, v]) => `${k} ${pct(v)}`).join(' · '));
