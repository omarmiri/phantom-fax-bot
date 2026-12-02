// Phantom Fax POC: page codec. Line-addressed, CRC-checked frames so any lost frame only blanks
// a few lines, and repeated passes (ECM carousel) fill them in. Byte-RLE stands in for T.4 MH here.
import { crc16 } from '../modem/modem.js';

export const WIDTH = 384;
const TARGET = 80;
const T_RLE = 0x4c, T_RAW = 0x52, HDR = 12;

// Nibble run-length code: runs 0..14 cost one nibble; longer runs are 15 + three nibbles (run - 15).
// Each line is padded to a whole byte. (The real build uses T.4 Modified Huffman instead.)
export function encodeLineRLE(line) {
  const nibs = [];
  let color = 0, i = 0;
  while (i < WIDTH) {
    let r = 0;
    while (i < WIDTH && line[i] === color) { r++; i++; }
    if (r < 15) nibs.push(r);
    else { const v = r - 15; nibs.push(15, (v >> 8) & 15, (v >> 4) & 15, v & 15); }
    color ^= 1;
  }
  if (nibs.length & 1) nibs.push(0);
  const out = [];
  for (let k = 0; k < nibs.length; k += 2) out.push((nibs[k] << 4) | nibs[k + 1]);
  return out;
}
export function decodeLineRLE(bytes, pos) {
  const line = new Uint8Array(WIDTH);
  let x = 0, color = 0, n = pos * 2; // nibble cursor
  const nib = () => { if ((n >> 1) >= bytes.length) return -1; const b = bytes[n >> 1]; const v = n & 1 ? b & 15 : b >> 4; n++; return v; };
  while (x < WIDTH) {
    let r = nib();
    if (r < 0) return null;
    if (r === 15) { const a = nib(), b = nib(), c = nib(); if (c < 0) return null; r = 15 + ((a << 8) | (b << 4) | c); }
    if (x + r > WIDTH) return null;
    if (color) line.fill(1, x, x + r);
    x += r; color ^= 1;
  }
  return { line, pos: (n + 1) >> 1 };
}
function packRaw(line) {
  const out = new Uint8Array(WIDTH / 8);
  for (let i = 0; i < WIDTH; i++) if (line[i]) out[i >> 3] |= 0x80 >> (i & 7);
  return out;
}
function unpackRaw(bytes) {
  const line = new Uint8Array(WIDTH);
  for (let i = 0; i < WIDTH; i++) line[i] = (bytes[i >> 3] >> (7 - (i & 7))) & 1;
  return line;
}

function frameBytes(type, pageId, seq, total, height, startLine, count, data) {
  const b = new Uint8Array(HDR + data.length + 2);
  b[0] = type; b[1] = pageId >> 8; b[2] = pageId & 255; b[3] = seq >> 8; b[4] = seq & 255;
  b[5] = total >> 8; b[6] = total & 255; b[7] = height >> 8; b[8] = height & 255;
  b[9] = startLine >> 8; b[10] = startLine & 255; b[11] = count;
  b.set(data, HDR);
  const c = crc16(b.subarray(0, HDR + data.length));
  b[HDR + data.length] = c & 255; b[HDR + data.length + 1] = c >> 8;
  return b;
}

// bitmap: { width: 384, height, pixels: Uint8Array (1 = black) }
export function encodePage(bitmap, pageId = (Math.random() * 65536) | 0) {
  const groups = [];
  let cur = null;
  for (let y = 0; y < bitmap.height; y++) {
    const line = bitmap.pixels.subarray(y * WIDTH, (y + 1) * WIDTH);
    const rle = encodeLineRLE(line);
    if (rle.length > TARGET) {
      if (cur) { groups.push(cur); cur = null; }
      groups.push({ type: T_RAW, start: y, count: 1, data: packRaw(line) }); // 48 bytes, bounded worst case
      continue;
    }
    if (cur && cur.data.length + rle.length <= TARGET && cur.count < 255) { cur.data.push(...rle); cur.count++; }
    else { if (cur) groups.push(cur); cur = { type: T_RLE, start: y, count: 1, data: rle }; }
  }
  if (cur) groups.push(cur);
  const total = groups.length;
  return groups.map((g, i) => frameBytes(g.type, pageId, i + 1, total, bitmap.height, g.start, g.count, Uint8Array.from(g.data)));
}

export function parseFrame(b) {
  if (b.length < HDR + 2) return null;
  const n = b.length - 2;
  if (crc16(b.subarray(0, n)) !== (b[n] | (b[n + 1] << 8))) return null;
  const type = b[0];
  if (type !== T_RLE && type !== T_RAW) return null;
  const f = {
    type, pageId: (b[1] << 8) | b[2], seq: (b[3] << 8) | b[4], total: (b[5] << 8) | b[6],
    height: (b[7] << 8) | b[8], startLine: (b[9] << 8) | b[10], count: b[11], data: b.subarray(HDR, n),
  };
  if (f.startLine + f.count > f.height || f.seq < 1 || f.seq > f.total) return null;
  return f;
}

export class PageAssembler {
  constructor() { this.reset(); }
  reset() { this.pageId = null; this.received = new Set(); this.total = 0; this.height = 0; this.pixels = null; this.lineStatus = null; }
  // returns { result, lines: [startLine, count] | null }
  add(f) {
    if (this.pageId !== f.pageId) {
      const wasActive = this.pageId !== null;
      this.reset();
      this.pageId = f.pageId; this.total = f.total; this.height = f.height;
      this.pixels = new Uint8Array(WIDTH * f.height); this.lineStatus = new Uint8Array(f.height);
      const r = this.add(f);
      return { ...r, result: r.result === 'complete' ? 'complete' : 'new-page', replaced: wasActive };
    }
    if (this.received.has(f.seq)) return { result: 'duplicate', lines: null };
    const lines = [];
    if (f.type === T_RAW) lines.push(unpackRaw(f.data));
    else {
      let pos = 0;
      for (let i = 0; i < f.count; i++) { const d = decodeLineRLE(f.data, pos); if (!d) return { result: 'bad', lines: null }; lines.push(d.line); pos = d.pos; }
    }
    lines.forEach((l, i) => { this.pixels.set(l, (f.startLine + i) * WIDTH); this.lineStatus[f.startLine + i] = 1; });
    this.received.add(f.seq);
    return { result: this.received.size === this.total ? 'complete' : 'accepted', lines: [f.startLine, f.count] };
  }
  get complete() { return this.total > 0 && this.received.size === this.total; }
}

// ECM carousel: repeat all frames `passes` times.
export function planTransmission(frames, passes = 2) {
  const out = [];
  for (let p = 0; p < passes; p++) out.push(...frames);
  return out;
}
