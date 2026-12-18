// Pixel-only observation: raw screencap, crops, colour means, difference hashes, PNG encoding and OCR.
// No game internals are read; everything comes from what is on the screen.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync, inflateSync } from 'node:zlib';
import { adb } from './touch.mjs';

const here = dirname(fileURLToPath(import.meta.url));
export const TESSDATA = join(here, 'vendor', 'tessdata');

// `screencap` without -p: 16-byte header (width, height, format, colour space) then RGBA rows.
export function parseRaw(buf) {
  const w = buf.readUInt32LE(0), h = buf.readUInt32LE(4), fmt = buf.readUInt32LE(8);
  if (fmt !== 1) throw new Error(`unexpected screencap pixel format ${fmt} (want RGBA_8888)`);
  const head = buf.length - w * h * 4;
  if (head !== 12 && head !== 16) throw new Error(`screencap size mismatch: ${buf.length} bytes for ${w}x${h}`);
  return { w, h, px: buf.subarray(head) };
}
// Capture source: `screencap` by default; useVideo() swaps in the scrcpy stream (video.mjs, P24). A stream that
// fails falls back to screencap for the rest of the run, once, with a note on stderr.
let source = null;
export const useVideo = v => { source = v; };
export function capture() {
  if (source) {
    try { return source.capture(); } catch (e) { process.stderr.write(`video capture failed, back to screencap: ${e.message}\n`); try { source.close(); } catch {} source = null; }
  }
  return parseRaw(adb.raw('exec-out', 'screencap'));
}

export const rectOf = (f, r) => r ? r : [0, 0, f.w, f.h];
export function pixel(f, x, y) { const i = (y * f.w + x) * 4; return [f.px[i], f.px[i + 1], f.px[i + 2]]; }

export function meanColor(f, rect) {
  const [x0, y0, w, h] = rectOf(f, rect);
  let r = 0, g = 0, b = 0, n = 0;
  for (let y = y0; y < y0 + h; y += 2) for (let x = x0; x < x0 + w; x += 2) { const p = pixel(f, x, y); r += p[0]; g += p[1]; b += p[2]; n++; }
  return [r / n, g / n, b / n].map(Math.round);
}
export const colorDist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

// 64-bit difference hash of a rectangle: robust to small brightness shifts and scaling.
export function dhash(f, rect) {
  const [x0, y0, w, h] = rectOf(f, rect);
  const g = [];
  for (let gy = 0; gy < 8; gy++) for (let gx = 0; gx < 9; gx++) {
    const xa = x0 + Math.floor(gx * w / 9), xb = x0 + Math.floor((gx + 1) * w / 9);
    const ya = y0 + Math.floor(gy * h / 8), yb = y0 + Math.floor((gy + 1) * h / 8);
    let s = 0, n = 0;
    for (let y = ya; y < yb; y += 2) for (let x = xa; x < xb; x += 2) { const p = pixel(f, x, y); s += p[0] * 0.299 + p[1] * 0.587 + p[2] * 0.114; n++; }
    g.push(s / Math.max(1, n));
  }
  let bits = 0n;
  for (let gy = 0; gy < 8; gy++) for (let gx = 0; gx < 8; gx++) bits = (bits << 1n) | (g[gy * 9 + gx] > g[gy * 9 + gx + 1] ? 1n : 0n);
  return bits.toString(16).padStart(16, '0');
}
export function hamming(a, b) {
  let x = BigInt('0x' + a) ^ BigInt('0x' + b), n = 0;
  while (x) { n += Number(x & 1n); x >>= 1n; }
  return n;
}

// Minimal PNG encoder (RGB, filter 0) so evidence screenshots need no dependency.
const CRC = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc32 = buf => { let c = 0xffffffff; for (const b of buf) c = CRC[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
// light: keep only bright pixels (light text on dark buttons) as black-on-white, which tesseract reads far better.
export function encodePng(f, rect, scale = 1, { light = 0 } = {}) {
  const [x0, y0, w, h] = rectOf(f, rect);
  const ow = Math.floor(w / scale), oh = Math.floor(h / scale);
  const raw = Buffer.alloc((ow * 3 + 1) * oh);
  for (let y = 0; y < oh; y++) {
    raw[y * (ow * 3 + 1)] = 0;
    for (let x = 0; x < ow; x++) {
      let p = pixel(f, x0 + Math.floor(x * scale), y0 + Math.floor(y * scale));
      if (light) { const v = Math.min(...p) >= light ? 0 : 255; p = [v, v, v]; }
      raw.set(p, y * (ow * 3 + 1) + 1 + x * 3);
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(ow, 0); ihdr.writeUInt32BE(oh, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
export function savePng(f, file, rect, scale = 1, opts) { writeFileSync(file, encodePng(f, rect, scale, opts)); return file; }

// Read a saved PNG back into a frame (8-bit RGB or RGBA, any filter), nearest-neighbour scaled to width `toW`, so
// rules written for the 1080x2340 screen can be replayed on half- and quarter-size evidence shots (replay.mjs).
export function decodePng(buf, toW = 1080) {
  let pos = 8, w = 0, h = 0, bpp = 0;
  const idat = [];
  while (pos < buf.length) {
    const len = buf.readUInt32BE(pos), type = buf.toString('latin1', pos + 4, pos + 8), data = buf.subarray(pos + 8, pos + 8 + len);
    if (type === 'IHDR') {
      w = data.readUInt32BE(0); h = data.readUInt32BE(4);
      if (data[8] !== 8 || (data[9] !== 2 && data[9] !== 6) || data[12]) throw new Error('only 8-bit RGB/RGBA non-interlaced PNG');
      bpp = data[9] === 6 ? 4 : 3;
    } else if (type === 'IDAT') idat.push(data);
    pos += 12 + len;
  }
  const raw = inflateSync(Buffer.concat(idat)), stride = w * bpp;
  const img = Buffer.alloc(stride * h);
  for (let y = 0; y < h; y++) {
    const ft = raw[y * (stride + 1)], src = y * (stride + 1) + 1, dst = y * stride;
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? img[dst + x - bpp] : 0, b = y ? img[dst - stride + x] : 0, c = x >= bpp && y ? img[dst - stride + x - bpp] : 0;
      let p = raw[src + x];
      if (ft === 1) p += a; else if (ft === 2) p += b; else if (ft === 3) p += (a + b) >> 1;
      else if (ft === 4) { const q = a + b - c, pa = Math.abs(q - a), pb = Math.abs(q - b), pc = Math.abs(q - c); p += pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
      img[dst + x] = p & 255;
    }
  }
  const k = w / toW, H = Math.round(h / k), px = Buffer.alloc(toW * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < toW; x++) {
    const s = (Math.min(h - 1, Math.floor(y * k)) * w + Math.min(w - 1, Math.floor(x * k))) * bpp, d = (y * toW + x) * 4;
    px[d] = img[s]; px[d + 1] = img[s + 1]; px[d + 2] = img[s + 2]; px[d + 3] = 255;
  }
  return { w: toW, h: H, px };
}

// OCR a rectangle. Returns text lines with boxes in screen pixels.
export function ocr(f, rect, { psm = 11, light = 0, lang = 'chi_tra+eng', whitelist = null } = {}) {
  const [x0, y0] = rectOf(f, rect);
  const dir = mkdtempSync(join(tmpdir(), 'tos-ocr-'));
  try {
    const png = savePng(f, join(dir, 'in.png'), rect, 1, { light });
    const tsv = execFileSync('tesseract', [png, '-', '--tessdata-dir', TESSDATA, '-l', lang, '--psm', String(psm), '-c', 'tessedit_create_tsv=1', ...(whitelist ? ['-c', `tessedit_char_whitelist=${whitelist}`] : [])],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    return parseTsv(tsv, x0, y0);
  } finally { rmSync(dir, { recursive: true, force: true }); }
}
export function parseTsv(tsv, dx = 0, dy = 0) {
  const lines = new Map();
  for (const row of tsv.split('\n').slice(1)) {
    const c = row.split('\t');
    if (c.length < 12 || c[0] !== '5' || !c[11].trim() || +c[10] < 30) continue;
    const key = `${c[2]}.${c[3]}.${c[4]}`;
    const [x, y, w, h] = [+c[6] + dx, +c[7] + dy, +c[8], +c[9]];
    const l = lines.get(key) ?? { text: '', x0: x, y0: y, x1: x + w, y1: y + h };
    l.text += c[11].trim();
    l.x0 = Math.min(l.x0, x); l.y0 = Math.min(l.y0, y); l.x1 = Math.max(l.x1, x + w); l.y1 = Math.max(l.y1, y + h);
    lines.set(key, l);
  }
  return [...lines.values()].map(l => ({ text: l.text, box: [l.x0, l.y0, l.x1 - l.x0, l.y1 - l.y0], center: [(l.x0 + l.x1) / 2 | 0, (l.y0 + l.y1) / 2 | 0] }));
}
