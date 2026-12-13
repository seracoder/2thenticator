// Generates the extension toolbar/store icons (public/icons/icon{16,32,48,128}.png)
// with zero dependencies: a violet rounded tile + white 7-segment "2", 3x supersampled.
import { deflateSync } from 'node:zlib';
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = join(root, 'public', 'icons');

// ---- minimal PNG encoder (RGBA, filter 0) ----
const CRC_TABLE = new Int32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});
function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const out = Buffer.alloc(8 + data.length + 4);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, 'ascii');
  data.copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
}
function encodePng(width, height, rgba) {
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (width * 4 + 1)] = 0;
    rgba.copy
      ? rgba.copy(raw, y * (width * 4 + 1) + 1, y * width * 4, (y + 1) * width * 4)
      : raw.set(rgba.subarray(y * width * 4, (y + 1) * width * 4), y * (width * 4 + 1) + 1);
  }
  return Buffer.concat([
    sig,
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

// ---- icon drawing ----
function lerp(a, b, t) {
  return a + (b - a) * t;
}
const C1 = [0x7a, 0x5c, 0xff];
const C2 = [0x5b, 0x2e, 0xe5];

function inTile(x, y, size, r) {
  const nx = Math.min(Math.max(x, r), size - 1 - r);
  const ny = Math.min(Math.max(y, r), size - 1 - r);
  return (x - nx) ** 2 + (y - ny) ** 2 <= r * r;
}
// 7-segment "2": top, top-right, middle, bottom-left, bottom
function inDigit(x, y, size) {
  const w = size * 0.5;
  const h = size * 0.54;
  const t = w / 4;
  const x0 = (size - w) / 2;
  const y0 = (size - h) / 2;
  const x1 = x0 + w;
  const y1 = y0 + h;
  const rect = (rx, ry, rw, rh) => x >= rx && x <= rx + rw && y >= ry && y <= ry + rh;
  return (
    rect(x0, y0, w, t) ||
    rect(x1 - t, y0, t, h / 2) ||
    rect(x0, y0 + h / 2 - t / 2, w, t) ||
    rect(x0, y0 + h / 2, t, h / 2) ||
    rect(x0, y1 - t, w, t)
  );
}

function drawIcon(size) {
  const rgba = Buffer.alloc(size * size * 4);
  const S = 3; // supersample
  const r = size * 0.24;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let a = 0,
        dr = 0,
        dg = 0,
        db = 0;
      for (let sy = 0; sy < S; sy++) {
        for (let sx = 0; sx < S; sx++) {
          const px = x + (sx + 0.5) / S;
          const py = y + (sy + 0.5) / S;
          if (!inTile(px, py, size, r)) continue;
          const g = (px + py) / (2 * size);
          let cr = lerp(C1[0], C2[0], g);
          let cg = lerp(C1[1], C2[1], g);
          let cb = lerp(C1[2], C2[2], g);
          const digit = inDigit(px, py, size);
          if (digit) {
            cr = 255;
            cg = 255;
            cb = 255;
          }
          a++;
          dr += cr;
          dg += cg;
          db += cb;
        }
      }
      const i = (y * size + x) * 4;
      rgba[i] = a ? Math.round(dr / a) : 0;
      rgba[i + 1] = a ? Math.round(dg / a) : 0;
      rgba[i + 2] = a ? Math.round(db / a) : 0;
      rgba[i + 3] = Math.round((a / (S * S)) * 255);
    }
  }
  return encodePng(size, size, rgba);
}

mkdirSync(outDir, { recursive: true });
for (const size of [16, 32, 48, 128]) {
  writeFileSync(join(outDir, `icon${size}.png`), drawIcon(size));
  console.log(`icon${size}.png written`);
}
