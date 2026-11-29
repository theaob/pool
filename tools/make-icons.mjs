// Renders the app icon with the game's own cel-shaded ball renderer.
import { writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { FB } from '../src/render.js';
import { C } from '../src/palette.js';
import { drawBall } from '../src/draw.js';

const S = 32, fb = new FB(S, S);
fb.clear(C.felt[1]);
for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
  const e = ((x - 16) / 18) ** 2 + ((y - 16) / 18) ** 2;
  if (e > 0.8) fb.px(x, y, C.felt[0]); else if (e < 0.25) fb.px(x, y, C.felt[2]);
}
fb.circle(19.5, 20.5, 11, C.feltShadow);
const m = new Float64Array([1, 0, 0, 0, 0.94, -0.34, 0, 0.34, 0.94]);
drawBall(fb, 8, 16, 16, 11, m);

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
function png(size) {
  const k = size / S, raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    for (let x = 0; x < size; x++) {
      const c = fb.u32[Math.floor(y / k) * S + Math.floor(x / k)], o = y * (size * 4 + 1) + 1 + x * 4;
      raw[o] = c & 255; raw[o + 1] = (c >> 8) & 255; raw[o + 2] = (c >> 16) & 255; raw[o + 3] = 255;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
for (const s of [192, 512]) writeFileSync(new URL(`../icons/icon-${s}.png`, import.meta.url), png(s));
console.log('icons written');
