// Renders the Google Play feature graphic (1024x500) with the game's own
// renderer: felt, the game's logo, and a
// cel-shaded rack. Output: store/feature-graphic.png (24-bit, no alpha, as
// Play requires).  Run: npm run store-art
import { writeFileSync, mkdirSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { FB, bayer } from '../src/render.js';
import { C } from '../src/palette.js';
import { drawBall, drawShadow } from '../src/draw.js';
import { M } from '../src/table.js';
import { drawLogo } from '../src/logo.js';

const W = 256, H = 125, SCALE = 4; // 1024 x 500
const fb = new FB(W, H), mat = new Uint8Array(W * H).fill(M.FELT);

// felt with a dithered vignette, darker towards the edges
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
  const e = ((x - W * 0.62) / (W * 0.62)) ** 2 + ((y - H / 2) / (H * 0.62)) ** 2;
  const t = bayer(x, y);
  fb.px(x, y, e > 0.95 + t * 0.25 ? C.felt[0] : e < 0.25 + t * 0.2 ? C.felt[2] : C.felt[1]);
}
// wooden rails top and bottom with diamond sights
for (const y0 of [0, H - 7]) {
  fb.rect(0, y0, W, 7, C.wood[1]);
  fb.rect(0, y0 === 0 ? 0 : y0 + 5, W, 2, y0 === 0 ? C.wood[2] : C.wood[0]);
  for (let x = 0; x < W; x += 5) fb.px(x + ((y0 * 3) % 5), y0 + 3, C.woodGrain);
  for (let x = 32; x < W; x += 48) { fb.px(x, y0 + 3, C.pearl); fb.px(x - 1, y0 + 3, C.pearl); }
  for (let x = 0; x < W; x++) mat[(y0 + 3) * W + x] = M.WOOD;
  fb.rect(0, y0 === 0 ? 7 : y0 - 1, W, 1, C.ink);
}

// a rotation matrix (local -> view) so stripes and numbers face different ways
function rot(a, b) {
  const ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(b), sb = Math.sin(b);
  return new Float64Array([ca, -sa * cb, sa * sb, sa, ca * cb, -ca * sb, 0, sb, cb]);
}

// the rack on the right, apex pointing at the cue ball on the left
const R = 8, order = [1, 9, 2, 10, 8, 3, 11, 4, 12, 5, 13, 6, 14, 7, 15];
const ax = 184, ay = H / 2 + 2, balls = [];
let k = 0;
for (let col = 0; col < 5; col++) for (let row = 0; row <= col; row++)
  balls.push([order[k++], ax + col * R * 1.74, ay + (row - col / 2) * R * 2.02]);
const cx = 161, cy = ay;
balls.push([0, cx, cy]);
for (const [, x, y] of balls) drawShadow(fb, mat, x, y, R);
balls.forEach(([id, x, y], i) => drawBall(fb, id, x, y, R, id > 8 ? rot(0.4 * Math.sin(i * 2.1), 1.25 + 0.15 * Math.cos(i * 1.7)) : rot(0.3 * Math.sin(i * 2.1), 0.15 + 0.2 * Math.cos(i * 1.7))));

// the game's logo on the left
drawLogo(fb, 78, 5);

function png(fb, k) {
  const w = fb.w * k, h = fb.h * k, raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 3 + 1)] = 0;
    for (let x = 0; x < w; x++) {
      const c = fb.u32[Math.floor(y / k) * fb.w + Math.floor(x / k)], o = y * (w * 3 + 1) + 1 + x * 3;
      raw[o] = c & 255; raw[o + 1] = (c >> 8) & 255; raw[o + 2] = (c >> 16) & 255;
    }
  }
  const crc32 = buf => {
    let c, crc = ~0;
    for (const b of buf) { c = (crc ^ b) & 255; for (let i = 0; i < 8; i++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; crc = (crc >>> 8) ^ c; }
    return ~crc >>> 0;
  };
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]), crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2; // RGB, no alpha
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
const out = new URL('../store/', import.meta.url);
mkdirSync(out, { recursive: true });
writeFileSync(new URL('feature-graphic.png', out), png(fb, SCALE));
console.log('store/feature-graphic.png written');
