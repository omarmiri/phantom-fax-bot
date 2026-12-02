// Phantom Fax POC: acoustic MFSK modem. Pure JS, no DOM; runs in Node and the browser.
// 4 sub-bands x 16 tones, 50 ms symbols (10 ms guard + 40 ms rectangular analysis window),
// tone spacing 50 Hz = 2/T, so every tone is an exact, orthogonal DFT bin over the window.

export const P = {
  sym: 0.05, guard: 0.01, win: 0.04, fade: 0.003,
  bandBase: [1800, 2700, 3600, 4500], spacing: 50, tones: 16, amp: 0.2,
  chirpDur: 0.06, chirpF0: 1500, chirpF1: 5500, chirpAmp: 0.8,
  postChirp: 0.01, tail: 0.02, gap: 0.04,
  syncThreshold: 0.3,
};

// robust: 1 nibble/symbol on all 4 bands. dual: 2 nibbles/symbol, A on bands 0+1, B on bands 2+3
// (over-air test: the low band alone was wrong 13% of the time; paired with a neighbour, 0%).
// standard: 4 nibbles/symbol, one per band (fails over the air on real speakers).
export const MODES = { robust: 0, standard: 1, dual: 2 };
const MODE_NAMES = ['robust', 'standard', 'dual'];
const DUAL_PAIRS = [[0, 1], [2, 3]];

const gray = (i) => i ^ (i >> 1);
const GRAY_INV = (() => { const t = new Array(16); for (let i = 0; i < 16; i++) t[gray(i)] = i; return t; })();

// Band profiles: where in the spectrum the 4 bands and the sync chirp live. Same symbol layout either way.
// whisper: 17.0–20.45 kHz, near-inaudible to adults (sweep test: 34–39 dB above the noise floor, laptop -> iPhone).
export const PROFILES = {
  audible: { name: 'audible', bandBase: [1800, 2700, 3600, 4500], chirpF0: 1500, chirpF1: 5500, highpass: 0 },
  whisper: { name: 'whisper', bandBase: [17000, 17900, 18800, 19700], chirpF0: 16800, chirpF1: 20600, highpass: 15000 },
};
const prof = (p) => (typeof p === 'string' ? PROFILES[p] : p) || PROFILES.audible;
export function toneFreq(band, idx, p = PROFILES.audible) { return p.bandBase[band] + P.spacing * idx; }

function lens(fs) {
  return {
    sym: Math.round(P.sym * fs), guard: Math.round(P.guard * fs), win: Math.round(P.win * fs),
    fade: Math.round(P.fade * fs), chirp: Math.round(P.chirpDur * fs), postChirp: Math.round(P.postChirp * fs),
    tail: Math.round(P.tail * fs),
  };
}

// ---------- nibble packing ----------
function bytesToNibbles(bytes) {
  const out = [];
  for (const b of bytes) out.push(b >> 4, b & 15);
  return out;
}
function nibblesToBytes(nibs, len) {
  const out = new Uint8Array(len);
  for (let i = 0; i < len; i++) out[i] = (nibs[2 * i] << 4) | nibs[2 * i + 1];
  return out;
}
// Each symbol = array of 4 tone indexes (one per band).
function payloadSymbols(bytes, mode) {
  const nibs = bytesToNibbles(bytes);
  const syms = [];
  if (mode === 'robust') {
    for (const n of nibs) { const t = gray(n); syms.push([t, t, t, t]); }
  } else if (mode === 'dual') {
    for (let i = 0; i < nibs.length; i += 2) { const a = gray(nibs[i]), b = gray(nibs[i + 1]); syms.push([a, a, b, b]); }
  } else {
    while (nibs.length % 4) nibs.push(0);
    for (let i = 0; i < nibs.length; i += 4) syms.push([0, 1, 2, 3].map((k) => gray(nibs[i + k])));
  }
  return syms;
}
function preambleSymbols(mode, len) {
  const m = MODES[mode], hi = len >> 4, lo = len & 15, chk = m ^ hi ^ lo ^ 0xa;
  return [m, hi, lo, chk].map((n) => { const t = gray(n); return [t, t, t, t]; });
}
function payloadSymbolCount(len, mode) { return mode === 'robust' ? len * 2 : mode === 'dual' ? len : Math.ceil((len * 2) / 4); }

// ---------- synthesis ----------
function addTone(out, start, n, f, amp, fs, fadeIn, fadeOut) {
  const w = (2 * Math.PI * f) / fs;
  const total = n + fadeOut;
  for (let i = 0; i < total && start + i < out.length; i++) {
    let e = 1;
    if (i < fadeIn) e = 0.5 - 0.5 * Math.cos((Math.PI * i) / fadeIn);
    else if (i >= n) e = 0.5 + 0.5 * Math.cos((Math.PI * (i - n)) / fadeOut);
    out[start + i] += amp * e * Math.sin(w * i);
  }
}

export function chirpTemplate(fs, pr = PROFILES.audible) {
  const L = lens(fs), n = L.chirp, T = P.chirpDur, k = (pr.chirpF1 - pr.chirpF0) / T;
  const out = new Float32Array(n), taper = Math.round(n * 0.1);
  for (let i = 0; i < n; i++) {
    const t = i / fs;
    let e = 1;
    if (i < taper) e = 0.5 - 0.5 * Math.cos((Math.PI * i) / taper);
    else if (i > n - taper) e = 0.5 - 0.5 * Math.cos((Math.PI * (n - i)) / taper);
    out[i] = e * Math.sin(2 * Math.PI * (pr.chirpF0 * t + 0.5 * k * t * t));
  }
  return out;
}

function handshakeLength(fs) { return Math.round(fs * (0.5 + 0.3 + 0.8 + 0.4 + 0.2)); }

function burstLength(len, mode, fs) {
  const L = lens(fs);
  return L.chirp + L.postChirp + (4 + payloadSymbolCount(len, mode)) * L.sym + L.fade + L.tail;
}

export function estimateSamples(burstLengths, opts) {
  const fs = opts.sampleRate, gap = Math.round(((opts.gapMs ?? P.gap * 1000) / 1000) * fs);
  let n = hasHandshake(opts) ? handshakeLength(fs) : 0;
  burstLengths.forEach((len, i) => { n += burstLength(len, opts.mode, fs) + (i < burstLengths.length - 1 ? gap : 0); });
  return n;
}
export function estimateAirtimeSeconds(burstLengths, opts) { return estimateSamples(burstLengths, opts) / opts.sampleRate; }
// The audible CNG/CED handshake would give a whisper transmission away, so whisper never plays it.
const hasHandshake = (opts) => !!opts.handshake && prof(opts.profile).name === 'audible';

// Returns { samples, timeline } where timeline[i] = start sample of burst i (for UI progress).
export function modulate(bursts, opts) {
  const fs = opts.sampleRate, mode = opts.mode, L = lens(fs), pr = prof(opts.profile);
  if (pr.bandBase[3] + P.spacing * 16 >= fs / 2) throw new Error(`${pr.name} band needs a higher sample rate than ${fs}`);
  const gap = Math.round(((opts.gapMs ?? P.gap * 1000) / 1000) * fs);
  const out = new Float32Array(estimateSamples(bursts.map((b) => b.length), opts));
  let pos = 0;
  if (hasHandshake(opts)) {
    const f = Math.round(0.02 * fs);
    addTone(out, pos, Math.round(0.5 * fs) - f, 1100, 0.5, fs, f, f); pos += Math.round(0.8 * fs);
    addTone(out, pos, Math.round(0.8 * fs) - f, 2100, 0.5, fs, f, f); pos += Math.round(0.8 * fs);
    const nTrain = Math.floor((0.4 * fs) / L.sym);
    for (let s = 0; s < nTrain; s++) {
      for (let b = 0; b < 4; b++) addTone(out, pos + s * L.sym, L.sym, toneFreq(b, (s * 7 + b * 5) % 16), P.amp, fs, L.fade, L.fade);
    }
    pos = handshakeLength(fs);
  }
  const chirp = chirpTemplate(fs, pr);
  const timeline = [];
  bursts.forEach((bytes, bi) => {
    if (bytes.length < 1 || bytes.length > 255) throw new Error('burst length must be 1..255');
    timeline.push(pos);
    for (let i = 0; i < chirp.length; i++) out[pos + i] += P.chirpAmp * chirp[i];
    pos += L.chirp + L.postChirp;
    const syms = [...preambleSymbols(mode, bytes.length), ...payloadSymbols(bytes, mode)];
    for (const sym of syms) {
      for (let b = 0; b < 4; b++) addTone(out, pos, L.sym, toneFreq(b, sym[b], pr), P.amp, fs, L.fade, L.fade);
      pos += L.sym;
    }
    pos += L.fade + L.tail;
    if (bi < bursts.length - 1) pos += gap;
  });
  for (let i = 0; i < out.length; i++) out[i] = Math.max(-1, Math.min(1, out[i]));
  return { samples: out, timeline };
}

// ---------- analysis ----------
export function goertzel(x, start, n, f, fs) {
  const c = 2 * Math.cos((2 * Math.PI * f) / fs);
  let s1 = 0, s2 = 0;
  for (let i = 0; i < n; i++) { const s0 = x[start + i] + c * s1 - s2; s2 = s1; s1 = s0; }
  return s1 * s1 + s2 * s2 - c * s1 * s2;
}

// Powers [band][tone] for the analysis window starting at `start`.
function bandPowers(x, start, n, fs, pr) {
  const p = [];
  for (let b = 0; b < 4; b++) {
    const row = new Float64Array(16);
    for (let t = 0; t < 16; t++) row[t] = goertzel(x, start, n, toneFreq(b, t, pr), fs);
    p.push(row);
  }
  return p;
}
function pick(row) {
  let best = -1, bi = 0, second = 0, total = 0;
  for (let t = 0; t < row.length; t++) {
    total += row[t];
    if (row[t] > best) { second = best; best = row[t]; bi = t; } else if (row[t] > second) second = row[t];
  }
  return { idx: bi, conf: best > 0 ? (best - Math.max(second, 0)) / best : 0, ratio: total > 0 ? best / total : 0 };
}
function decodeRobust(x, start, n, fs, pr) {
  const p = bandPowers(x, start, n, fs, pr), sum = new Float64Array(16);
  for (let b = 0; b < 4; b++) for (let t = 0; t < 16; t++) sum[t] += p[b][t];
  const r = pick(sum);
  return { nib: GRAY_INV[r.idx], conf: r.conf, ratio: r.ratio };
}
function decodeDual(x, start, n, fs, pr) {
  const p = bandPowers(x, start, n, fs, pr), nibs = [];
  let conf = 0;
  for (const [a, b] of DUAL_PAIRS) {
    const sum = new Float64Array(16);
    for (let t = 0; t < 16; t++) sum[t] = p[a][t] + p[b][t];
    const r = pick(sum); nibs.push(GRAY_INV[r.idx]); conf += r.conf / 2;
  }
  return { nibs, conf };
}
function decodeStandard(x, start, n, fs, pr) {
  const p = bandPowers(x, start, n, fs, pr), nibs = [];
  let conf = 0, ratio = 0;
  for (let b = 0; b < 4; b++) { const r = pick(p[b]); nibs.push(GRAY_INV[r.idx]); conf += r.conf / 4; ratio += r.ratio / 4; }
  return { nibs, conf, ratio };
}

// ---------- FFT (radix-2, in place) ----------
function fft(re, im, inverse) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = ((inverse ? 2 : -2) * Math.PI) / len, wr = Math.cos(ang), wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const a = i + k, b = a + len / 2;
        const tr = re[b] * cr - im[b] * ci, ti = re[b] * ci + im[b] * cr;
        re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti;
        const ncr = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = ncr;
      }
    }
  }
  if (inverse) for (let i = 0; i < n; i++) { re[i] /= n; im[i] /= n; }
}

// RBJ biquad high-pass (Q = 0.707); returns a stateful per-sample filter. Two in series give 24 dB/octave.
export function biquadHighpass(fc, fs) {
  const w = (2 * Math.PI * fc) / fs, c = Math.cos(w), alpha = Math.sin(w) / (2 * Math.SQRT1_2), a0 = 1 + alpha;
  const b0 = (1 + c) / 2 / a0, b1 = -(1 + c) / a0, b2 = (1 + c) / 2 / a0, a1 = (-2 * c) / a0, a2 = (1 - alpha) / a0;
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  return (x) => { const y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2; x2 = x1; x1 = x; y2 = y1; y1 = y; return y; };
}

// ---------- streaming demodulator ----------
export class Demodulator {
  constructor(sampleRate, profile = 'audible') {
    this.fs = sampleRate;
    this.prof = prof(profile);
    // Whisper: strip everything below 15 kHz first, so loud room noise can't swamp the quiet chirp's normalised correlation.
    this.hp = this.prof.highpass ? [biquadHighpass(this.prof.highpass, sampleRate), biquadHighpass(this.prof.highpass, sampleRate)] : null;
    this.L = lens(sampleRate);
    this.tpl = chirpTemplate(sampleRate, this.prof);
    let e = 0; for (const v of this.tpl) e += v * v; this.tplNorm = Math.sqrt(e);
    this.N = 1; while (this.N < this.tpl.length * 3) this.N <<= 1;
    this.H = this.N - this.tpl.length + 1;
    // Pre-transform the time-reversed template.
    this.tRe = new Float64Array(this.N); this.tIm = new Float64Array(this.N);
    for (let i = 0; i < this.tpl.length; i++) this.tRe[i] = this.tpl[this.tpl.length - 1 - i];
    fft(this.tRe, this.tIm, false);
    this.buf = new Float32Array(0); this.base = 0; // absolute index of buf[0]
    this.searchPos = 0; this.pending = null;
    this.state = 'idle'; this.signalLevel = 0;
    this.stats = { syncs: 0, preambleFails: 0, bursts: 0 };
    this.lastCorr = 0;
  }
  get end() { return this.base + this.buf.length; }
  at(abs) { return abs - this.base; }

  push(chunk) {
    // append (sanitize)
    const nb = new Float32Array(this.buf.length + chunk.length);
    nb.set(this.buf);
    let sq = 0;
    for (let i = 0; i < chunk.length; i++) {
      let v = Number.isFinite(chunk[i]) ? chunk[i] : 0;
      if (this.hp) v = this.hp[1](this.hp[0](v));
      nb[this.buf.length + i] = v; sq += v * v;
    }
    this.buf = nb;
    if (chunk.length) this.signalLevel = Math.min(1, Math.sqrt(sq / chunk.length) * 4);
    const events = [];
    for (;;) {
      if (this.pending) {
        const ev = this.tryFinishBurst();
        if (ev === 'wait') break;
        if (ev) events.push(ev);
        continue;
      }
      if (!this.searchBlock()) break;
    }
    // trim: keep from searchPos (or pending start) minus a little
    const keepFrom = Math.max(this.base, (this.pending ? this.pending.peak : this.searchPos) - this.fs * 0.01);
    const drop = Math.floor(keepFrom - this.base);
    if (drop > this.fs) { this.buf = this.buf.slice(drop); this.base += drop; }
    this.state = this.pending ? 'receiving' : 'idle';
    return events;
  }

  // Correlate one block. Returns false if not enough data.
  searchBlock() {
    const M = this.tpl.length, N = this.N, H = this.H;
    if (this.end < this.searchPos + N) return false;
    const off = this.at(this.searchPos);
    const re = new Float64Array(N), im = new Float64Array(N);
    for (let i = 0; i < N; i++) re[i] = this.buf[off + i];
    fft(re, im, false);
    for (let i = 0; i < N; i++) {
      const a = re[i], b = im[i], c = this.tRe[i], d = this.tIm[i];
      re[i] = a * c - b * d; im[i] = a * d + b * c;
    }
    fft(re, im, true);
    // corr for position p (0..H-1) is re[p + M - 1]; normalize by window energy
    let e = 0; for (let i = 0; i < M; i++) e += this.buf[off + i] ** 2;
    let found = -1, bestVal = 0;
    for (let p = 0; p < H; p++) {
      if (p > 0) { e += this.buf[off + p + M - 1] ** 2 - this.buf[off + p - 1] ** 2; }
      const den = Math.sqrt(Math.max(e, 1e-12)) * this.tplNorm;
      const c = re[p + M - 1] / den;
      if (c > this.lastCorr) this.lastCorr = c;
      if (found < 0 && c > P.syncThreshold && e > 1e-12 * M) { found = p; bestVal = c; }
      else if (found >= 0) {
        if (c > bestVal) { bestVal = c; found = p; }
        if (p - found > 64) break;
      }
    }
    if (found < 0) { this.searchPos += H; return true; }
    if (found > H - 80) { this.searchPos += Math.max(1, found - 80); return true; } // re-run so the peak is fully inside
    const peak = this.searchPos + found;
    this.stats.syncs++;
    this.pending = { peak, corr: bestVal, preamble: null };
    return true;
  }

  tryFinishBurst() {
    const L = this.L, pend = this.pending, fs = this.fs;
    const symStart = pend.peak + L.chirp + L.postChirp;
    const maxOff = Math.round(0.003 * fs), step = Math.round(0.0005 * fs);
    if (!pend.preamble) {
      if (this.end < symStart + 4 * L.sym + maxOff + L.sym) return 'wait';
      let best = null;
      for (let o = -maxOff; o <= maxOff; o += step) {
        let score = 0; const nibs = [];
        for (let s = 0; s < 4; s++) {
          const r = decodeRobust(this.buf, this.at(symStart + s * L.sym + L.guard + o), L.win, fs, this.prof);
          score += r.ratio; nibs.push(r.nib);
        }
        if (!best || score > best.score) best = { score, nibs, o };
      }
      const [m, hi, lo, chk] = best.nibs;
      const len = (hi << 4) | lo;
      if ((m ^ hi ^ lo ^ 0xa) !== chk || m > 2 || len === 0) {
        this.stats.preambleFails++;
        this.searchPos = pend.peak + L.chirp; this.pending = null; return null;
      }
      pend.preamble = { mode: MODE_NAMES[m], len, o: best.o };
    }
    const { mode, len, o } = pend.preamble;
    const nSym = payloadSymbolCount(len, mode);
    const first = symStart + 4 * L.sym + o;
    if (this.end < first + nSym * L.sym + L.sym) return 'wait';
    const nibs = []; let q = 0;
    for (let s = 0; s < nSym; s++) {
      const st = this.at(first + s * L.sym + L.guard);
      if (mode === 'robust') { const r = decodeRobust(this.buf, st, L.win, fs, this.prof); nibs.push(r.nib); q += r.conf; }
      else if (mode === 'dual') { const r = decodeDual(this.buf, st, L.win, fs, this.prof); nibs.push(...r.nibs); q += r.conf; }
      else { const r = decodeStandard(this.buf, st, L.win, fs, this.prof); nibs.push(...r.nibs); q += r.conf; }
    }
    const bytes = nibblesToBytes(nibs, len);
    this.searchPos = first + nSym * L.sym;
    this.pending = null; this.stats.bursts++;
    return { bytes, mode, quality: q / nSym, atSample: pend.peak, corr: pend.corr };
  }
}

// ---------- channel simulator ----------
export function mulberry32(seed) {
  return function () {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function simulateChannel(sig, fs, o, seed = 1) {
  const rnd = mulberry32(seed);
  const lead = Math.round(((o.leadingSilenceMs ?? 0) / 1000) * fs);
  let x = new Float32Array(lead + sig.length);
  for (let i = 0; i < sig.length; i++) x[lead + i] = sig[i] * (o.gain ?? 1);
  if (o.echoGain) {
    const d = Math.round(((o.echoDelayMs ?? 5) / 1000) * fs), y = new Float32Array(x.length + d);
    for (let i = 0; i < x.length; i++) { y[i] += x[i]; y[i + d] += o.echoGain * x[i]; }
    x = y;
  }
  if (o.clockPpm) {
    const r = 1 + o.clockPpm * 1e-6, n = Math.floor(x.length / r), y = new Float32Array(n);
    for (let i = 0; i < n; i++) { const t = i * r, k = Math.floor(t), f = t - k; y[i] = x[k] * (1 - f) + (x[k + 1] ?? 0) * f; }
    x = y;
  }
  if (o.snrDb !== undefined) {
    let s = 0, c = 0;
    for (const v of x) if (Math.abs(v) > 1e-4) { s += v * v; c++; }
    const sigma = Math.sqrt((c ? s / c : 0) / 10 ** (o.snrDb / 10));
    for (let i = 0; i < x.length; i++) {
      const u = Math.max(rnd(), 1e-12), v = rnd();
      x[i] += sigma * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
    }
  }
  return x;
}

// ---------- CRC-16/X-25 ----------
export function crc16(bytes) {
  let crc = 0xffff;
  for (const b of bytes) {
    crc ^= b;
    for (let i = 0; i < 8; i++) crc = crc & 1 ? (crc >>> 1) ^ 0x8408 : crc >>> 1;
  }
  return (crc ^ 0xffff) & 0xffff;
}
