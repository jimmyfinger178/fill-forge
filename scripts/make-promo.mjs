// Generates the Chrome Web Store promo tile (440x280 PNG) without external dependencies.
// Run: npm run promo   -> store-assets/promo-tile-440x280.png
// Uses a small built-in 5x7 pixel font (no external fonts, no canvas needed).
import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outPath = join(root, 'store-assets', 'promo-tile-440x280.png');

const W = 440;
const H = 280;

// ---- PNG encoder ----
const crcTable = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buffer) {
  let c = 0xffffffff;
  for (const byte of buffer) c = crcTable[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([length, typeBuf, data, crc]);
}

function encodePng(width, height, rgba) {
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0;
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  return Buffer.concat([signature, chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

// ---- Tiny 5x7 pixel font (only the glyphs needed for the tile) ----
const GLYPHS = {
  F: ['11111', '10000', '10000', '11110', '10000', '10000', '10000'],
  i: ['00100', '00000', '01100', '00100', '00100', '00100', '01110'],
  l: ['01100', '00100', '00100', '00100', '00100', '00100', '01110'],
  f: ['00110', '01000', '11100', '01000', '01000', '01000', '01000'],
  o: ['00000', '00000', '01110', '10001', '10001', '10001', '01110'],
  r: ['00000', '00000', '10110', '11001', '10000', '10000', '10000'],
  g: ['00000', '00000', '01111', '10001', '01111', '00001', '01110'],
  G: ['01110', '10001', '10000', '10111', '10001', '10001', '01110'],
  e: ['00000', '00000', '01110', '10001', '11111', '10000', '01110'],
  T: ['11111', '00100', '00100', '00100', '00100', '00100', '00100'],
  E: ['11111', '10000', '10000', '11110', '10000', '10000', '11111'],
  S: ['01111', '10000', '10000', '01110', '00001', '00001', '11110'],
  D: ['11110', '10001', '10001', '10001', '10001', '10001', '11110'],
  A: ['01110', '10001', '10001', '11111', '10001', '10001', '10001'],
  ' ': ['00000', '00000', '00000', '00000', '00000', '00000', '00000'],
  '·': ['00000', '00000', '00100', '00000', '00000', '00000', '00000'],
  '-': ['00000', '00000', '00000', '11111', '00000', '00000', '00000'],
  a: ['00000', '00000', '01110', '00001', '01111', '10001', '01111'],
  b: ['10000', '10000', '10110', '11001', '10001', '10001', '11110'],
  c: ['00000', '00000', '01110', '10001', '10000', '10001', '01110'],
  d: ['00001', '00001', '01101', '10011', '10001', '10001', '01111'],
  h: ['10000', '10000', '10110', '11001', '10001', '10001', '10001'],
  k: ['10000', '10000', '10010', '10100', '11000', '10100', '10010'],
  m: ['00000', '00000', '11010', '10101', '10101', '10101', '10101'],
  n: ['00000', '00000', '10110', '11001', '10001', '10001', '10001'],
  p: ['00000', '00000', '11110', '10001', '11110', '10000', '10000'],
  s: ['00000', '00000', '01111', '10000', '01110', '00001', '11110'],
  t: ['01000', '01000', '11100', '01000', '01000', '01001', '00110'],
  u: ['00000', '00000', '10001', '10001', '10001', '10011', '01101'],
  w: ['00000', '00000', '10001', '10001', '10101', '10101', '01010'],
  x: ['00000', '00000', '10001', '01010', '00100', '01010', '10001'],
  y: ['00000', '00000', '10001', '10001', '01111', '00001', '01110'],
  0: ['01110', '10001', '10011', '10101', '11001', '10001', '01110'],
  P: ['11110', '10001', '10001', '11110', '10000', '10000', '10000'],
  q: ['00000', '00000', '01111', '10001', '01111', '00001', '00001'],
};

const pixels = Buffer.alloc(W * H * 4);

function blend(x, y, r, g, b, a) {
  if (x < 0 || y < 0 || x >= W || y >= H) return;
  const i = (y * W + x) * 4;
  const srcA = a / 255;
  const dstA = pixels[i + 3] / 255;
  const outA = srcA + dstA * (1 - srcA);
  if (outA <= 0) return;
  pixels[i] = Math.round((r * srcA + pixels[i] * dstA * (1 - srcA)) / outA);
  pixels[i + 1] = Math.round((g * srcA + pixels[i + 1] * dstA * (1 - srcA)) / outA);
  pixels[i + 2] = Math.round((b * srcA + pixels[i + 2] * dstA * (1 - srcA)) / outA);
  pixels[i + 3] = Math.round(outA * 255);
}

// Background: diagonal indigo → teal gradient with a soft glow.
for (let y = 0; y < H; y++) {
  for (let x = 0; x < W; x++) {
    const t = Math.min(1, Math.max(0, (x * 0.55 + y * 0.9) / (W * 0.55 + H * 0.9)));
    const r = Math.round(30 + (14 - 30) * t);
    const g = Math.round(27 + (165 - 27) * t);
    const b = Math.round(75 + (233 - 75) * t);
    pixels[(y * W + x) * 4] = r;
    pixels[(y * W + x) * 4 + 1] = g;
    pixels[(y * W + x) * 4 + 2] = b;
    pixels[(y * W + x) * 4 + 3] = 255;
  }
}
// Soft glow circles (additive-ish translucent white).
for (let y = 0; y < H; y++) {
  for (let x = 0; x < W; x++) {
    const d1 = Math.hypot(x - 360, y - 40);
    if (d1 < 150) blend(x, y, 255, 255, 255, Math.round((1 - d1 / 150) ** 2 * 34));
    const d2 = Math.hypot(x - 40, y - 270);
    if (d2 < 170) blend(x, y, 251, 191, 36, Math.round((1 - d2 / 170) ** 2 * 26));
  }
}

function fillRoundedRect(x0, y0, w, h, radius, r, g, b, a = 255) {
  for (let y = Math.floor(y0); y < y0 + h; y++) {
    for (let x = Math.floor(x0); x < x0 + w; x++) {
      const dx = Math.max(x0 + radius - x - 0.5, 0, x + 0.5 - (x0 + w - radius));
      const dy = Math.max(y0 + radius - y - 0.5, 0, y + 0.5 - (y0 + h - radius));
      if (dx * dx + dy * dy <= radius * radius) blend(x, y, r, g, b, a);
    }
  }
}

function drawGlyph(ch, x, y, scale, r, g, b, a = 255) {
  const glyph = GLYPHS[ch];
  if (!glyph) return;
  for (let gy = 0; gy < 7; gy++) {
    for (let gx = 0; gx < 5; gx++) {
      if (glyph[gy][gx] !== '1') continue;
      for (let sy = 0; sy < scale; sy++) {
        for (let sx = 0; sx < scale; sx++) {
          blend(x + gx * scale + sx, y + gy * scale + sy, r, g, b, a);
        }
      }
    }
  }
}

function drawText(text, x, y, scale, r, g, b, a = 255) {
  let cursor = x;
  for (const ch of text) {
    drawGlyph(ch, cursor, y, scale, r, g, b, a);
    cursor += 6 * scale;
  }
  return cursor;
}

// Brand tile with a neutral "field + check" mark (no brand letter).
fillRoundedRect(36, 40, 88, 88, 22, 255, 255, 255, 240);
fillRoundedRect(44, 48, 72, 72, 16, 67, 56, 202, 255);
// Form field outline in white.
fillRoundedRect(61, 57, 46, 54, 9, 255, 255, 255, 255);
fillRoundedRect(67, 63, 34, 42, 4, 67, 56, 202, 255);
fillRoundedRect(73, 72, 22, 4, 2, 255, 255, 255, 255);
fillRoundedRect(73, 81, 14, 4, 2, 255, 255, 255, 255);
// Check mark (gold) at the bottom-right of the field.
const check = [
  [89, 99], [95, 105], [101, 111], [107, 105], [113, 99], [119, 93],
];
for (const [cx, cy] of check) fillRoundedRect(cx - 4, cy - 4, 10, 10, 4, 251, 191, 36, 255);

// Title and tagline.
drawText('Dummy Deck', 148, 56, 4, 255, 255, 255, 255);
drawText('TEST DATA', 150, 108, 3, 199, 203, 245, 255);
drawText('test data for forms', 150, 142, 2, 232, 234, 255, 235);

// Bottom strip: three feature chips.
const chips = [
  { x: 36, w: 124, label: '0 network' },
  { x: 168, w: 124, label: 'write-only' },
  { x: 300, w: 104, label: 'offline' },
];
for (const chip of chips) {
  fillRoundedRect(chip.x, 206, chip.w, 38, 12, 255, 255, 255, 34);
  drawText(chip.label, chip.x + 12, 218, 2, 255, 255, 255, 235);
}

mkdirSync(dirname(outPath), { recursive: true });
const png = encodePng(W, H, pixels);
writeFileSync(outPath, png);
console.log(`store-assets/promo-tile-440x280.png (${png.length} bytes)`);
