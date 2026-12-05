// Renders the app icon with the game's own cel-shaded ball renderer.
import { writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { FB } from '../src/render.js';
import { C } from '../src/palette.js';
import { drawBall } from '../src/draw.js';

const S = 32, fb = new FB(S, S), main = fb;
fb.clear(C.felt[1]);
for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
  const e = ((x - 16) / 18) ** 2 + ((y - 16) / 18) ** 2;
  if (e > 0.8) fb.px(x, y, C.felt[0]); else if (e < 0.25) fb.px(x, y, C.felt[2]);
}
fb.circle(19.5, 20.5, 11, C.feltShadow);
const m = new Float64Array([1, 0, 0, 0, 0.94, -0.34, 0, 0.34, 0.94]);
drawBall(fb, 8, 16, 16, 11, m);
// the white number disc faces along the ball's local z axis: view (m[2], m[5], m[8])
function eight(fb, x, y, r) {
  const cx = Math.round(x + m[2] * r), cy = Math.round(y + m[5] * r * 1.05);
  const rows = ['01110', '10001', '10001', '01110', '10001', '10001', '01110']; // pixel "8"
  for (let j = 0; j < rows.length; j++) for (let i = 0; i < 5; i++)
    if (rows[j][i] === '1') fb.px(cx - 2 + i, cy - 3 + j, C.ink);
}
eight(fb, 16, 16, 11);

function crc32(buf) {
  let c, crc = ~0;
  for (const b of buf) { c = (crc ^ b) & 255; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; crc = (crc >>> 8) ^ c; }
  return ~crc >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function png(size, fb = main, S = fb.w) {
  const k = size / S, raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    for (let x = 0; x < size; x++) {
      const c = fb.u32[Math.floor(y / k) * S + Math.floor(x / k)], o = y * (size * 4 + 1) + 1 + x * 4;
      raw[o] = c & 255; raw[o + 1] = (c >> 8) & 255; raw[o + 2] = (c >> 16) & 255; raw[o + 3] = (c >>> 24) & 255;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
for (const s of [192, 512]) writeFileSync(new URL(`../icons/icon-${s}.png`, import.meta.url), png(s));

// Android launcher icons: legacy square icons per density, plus the
// foreground layer of the adaptive icon (ball only, transparent background).
import { mkdirSync } from 'node:fs';
const res = new URL('../android/app/src/main/res/', import.meta.url);
const dens = { mdpi: 48, hdpi: 72, xhdpi: 96, xxhdpi: 144, xxxhdpi: 192 };
const fg = new FB(54, 54); // 108dp canvas, ball inside the 66dp safe zone
fg.circle(30, 31, 14, C.feltShadow & 0x66ffffff);
drawBall(fg, 8, 27, 27, 14, m);
eight(fg, 27, 27, 14);
for (const [d, s] of Object.entries(dens)) {
  const dir = new URL(`mipmap-${d}/`, res);
  mkdirSync(dir, { recursive: true });
  writeFileSync(new URL('ic_launcher.png', dir), png(s));
  writeFileSync(new URL('ic_launcher_foreground.png', dir), png(s * 2.25, fg));
}
console.log('icons written');
