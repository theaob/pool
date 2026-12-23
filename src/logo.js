// The "The AoB's Pixel Pool" logo, drawn pixel by pixel like everything else.
// Shared by the title screen and the store art (tools/make-store-art.mjs).
import { FB, rgb, bayer, setFont, textWidth, drawText, fontHeight } from './render.js';
import { C } from './palette.js';
import { drawBall, drawCue } from './draw.js';

const inside = (x, y, x0, y0, w, h, r) => { // rounded rectangle, sampled at pixel centres
  const px = x + 0.5 - x0, py = y + 0.5 - y0;
  if (px < 0 || py < 0 || px > w || py > h) return false;
  const dx = Math.max(r - px, px - (w - r), 0), dy = Math.max(r - py, py - (h - r), 0);
  return dx * dx + dy * dy <= r * r;
};

// Letter shapes: w is the width, at(x, y) says if a pixel is filled. h: height, s: stroke.
const LETTERS = {
  P: (h, s) => {
    const w = Math.round(h * 0.82), b = Math.round(h * 0.66);
    return { w, at: (x, y) => (x < s && y < h) || ((inside(x, y, 0, 0, w, b, b * 0.42) || (x < w / 2 && y < b))
      && !inside(x, y, s, s - 1, w - 2 * s, b - 2 * s + 2, 2)) };
  },
  I: (h, s) => ({ w: s + 1, at: () => true }),
  X: (h, s) => {
    const w = Math.round(h * 0.88), t = s * 1.3;
    return { w, at: (x, y) => { const k = (y + 0.5) / h * (w - t), u = x + 0.5; return (u >= k && u <= k + t) || (u >= w - t - k && u <= w - k); } };
  },
  E: (h, s) => {
    const w = Math.round(h * 0.7), m = Math.round((h - s) / 2);
    return { w, at: (x, y) => x < s || y < s - 1 || y >= h - s + 1 || (y >= m + 1 && y < m + s - 1 && x < w - 3) };
  },
  L: (h, s) => { const w = Math.round(h * 0.7); return { w, at: (x, y) => x < s || y >= h - s + 1 }; },
  O: (h, s) => {
    const w = Math.round(h * 0.98);
    return { w, at: (x, y) => inside(x, y, 0, 0, w, h, h * 0.46) && !inside(x, y, s, s - 1, w - 2 * s, h - 2 * s + 2, s / 2) };
  },
};

// Lays a word out centred on cx; returns the filled mask and where each letter sits.
function word(w, h, text, cx, y0, lh, s, gap) {
  const ls = [...text].map(ch => ({ ch, ...LETTERS[ch](lh, s) }));
  let x = Math.round(cx - (ls.reduce((a, l) => a + l.w, 0) + gap * (ls.length - 1)) / 2);
  const mask = new Uint8Array(w * h);
  for (const l of ls) {
    l.x = x; x += l.w + gap;
    for (let j = 0; j < lh; j++) for (let i = 0; i < l.w; i++) if (l.at(i, j)) mask[(y0 + j) * w + l.x + i] = 1;
  }
  return { mask, letters: ls };
}

function outline(fb, r) { // ink around everything drawn so far
  const src = fb.u32.slice(), { w, h } = fb;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (src[y * w + x]) continue;
    search: for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) {
      const X = x + i, Y = y + j;
      if (i * i + j * j <= r * r + 1 && X >= 0 && Y >= 0 && X < w && Y < h && src[Y * w + X]) { fb.u32[y * w + x] = C.ink; break search; }
    }
  }
}

// Solid block letters: vertical colour ramp with dithered steps, bevelled edges, extruded side.
function block(fb, { mask }, y0, lh, depth, ramp, edge, side) {
  const { w, h } = fb, m = (x, y) => x >= 0 && y >= 0 && x < w && y < h && mask[y * w + x];
  for (let d = depth; d > 0; d--) for (let y = 0; y < h - d; y++) for (let x = 0; x < w; x++)
    if (m(x, y)) fb.px(x, y + d, d > depth - 2 ? side[1] : side[0]);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (!m(x, y)) continue;
    const t = ((y - y0) / lh) * (ramp.length - 1);
    let c = ramp[Math.min(ramp.length - 1, Math.max(0, Math.floor(t + bayer(x, y) * 0.7 + 0.15)))];
    if (!m(x, y - 1) || !m(x - 1, y)) c = edge[0]; else if (!m(x, y + 1) || !m(x + 1, y)) c = edge[1];
    fb.px(x, y, c);
  }
}

// Leans a word to the right and makes it climb by rise, both around the middle of the picture.
const LEAN = 0.2, RISE = 0.1;
function slant(w, h, { mask }, rise) {
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const sy = y + Math.round((x - w / 2) * rise), sx = x + Math.round((sy - h / 2) * LEAN);
    if (sx >= 0 && sx < w && sy >= 0 && sy < h) out[y * w + x] = mask[sy * w + sx];
  }
  return { mask: out };
}

// "The AoB's" ribbon, the same banner as Pixel Tennis and Okey: a tilted orange
// pixel ribbon with notched ends, ink outline, light top band and darker bottom band.
// (cx, cy) is its centre, s the text scale.
const RIBBON = { light: rgb('#ffb27a'), face: rgb('#ff8a3d'), dark: rgb('#c75a1c') };
function aobRibbon(fb, cx, cy, s) {
  const prev = setFont('small');
  const text = "THE AOB'S", tw = textWidth(text, s), th = fontHeight() * s;
  const notch = 2 + 2 * s, padX = notch + 3 * s, padY = 1 + s;
  const w = tw + 2 * padX, h = th + 2 * padY;
  // face on a flat ribbon first, then shear it column by column (a pixel-art -4deg tilt)
  const flat = new FB(w, h);
  for (let y = 0; y < h; y++) {
    const d = Math.round(notch * (1 - Math.abs((2 * y) / (h - 1) - 1)));
    const col = y < s ? RIBBON.light : y >= h - 2 * s ? RIBBON.dark : RIBBON.face;
    for (let x = d; x < w - d; x++) flat.u32[y * w + x] = col;
  }
  drawText(flat, padX + 1, padY + s, text, RIBBON.dark, s); // pixel drop shadow on the text
  drawText(flat, padX, padY, text, C.white, s);
  setFont(prev);
  const tilt = Math.tan((4 * Math.PI) / 180), x0 = Math.round(cx - w / 2), y0 = Math.round(cy - h / 2);
  const lift = x => Math.round((x - w / 2) * tilt);
  const at = (x, y) => (x >= 0 && x < w && y >= 0 && y < h ? flat.u32[y * w + x] : 0);
  const src = (gx, gy) => at(gx - x0, gy - y0 + lift(gx - x0)); // screen pixel -> flat pixel
  const pad = notch + 4;
  for (const pass of [0, 1, 2]) // 0: drop shadow, 1: outline, 2: face
    for (let gy = y0 - pad; gy < y0 + h + pad; gy++) for (let gx = x0 - 2; gx < x0 + w + 2; gx++) {
      if (gx < 0 || gx >= fb.w || gy < 0 || gy >= fb.h) continue;
      if (pass === 2) { const c = src(gx, gy); if (c) fb.u32[gy * fb.w + gx] = c; continue; }
      const ox = pass === 0 ? 1 : 0, oy = pass === 0 ? 2 : 0;
      let hit = false;
      for (let j = -1; j <= 1 && !hit; j++) for (let i = -1; i <= 1; i++) if (src(gx - ox + i, gy - oy + j)) { hit = true; break; }
      if (hit) fb.u32[gy * fb.w + gx] = C.ink;
    }
}

const CREAM = {
  ramp: ['#ffffff', '#fffaf0', '#fffaf0', '#ffe9b8', '#ffd25a'].map(rgb),
  edge: [C.white, rgb('#d09a3a')], side: [rgb('#8a5a2a'), rgb('#5a2c1a')],
};
const FIRE = {
  ramp: ['#ffb14a', '#ff8a3d', '#ff5a4a', '#e83a4a', '#b8285a'].map(rgb),
  edge: [rgb('#ffe0a0'), rgb('#8a1f4a')], side: [rgb('#7a1a3a'), rgb('#4b1230')],
};
function slanted(fb, text, cx, y, lh, s, gap, depth, rise, { ramp, edge, side }) {
  block(fb, slant(fb.w, fb.h, word(fb.w, fb.h, text, cx, y, lh, s, gap), rise), y - 2, lh + 2, depth, ramp, edge, side);
}

// Ink in the slivers between the letters, or the table behind flickers through them.
function closeGaps(fb, x0, y0, x1, y1) {
  const src = fb.u32.slice(), near = (x, y, i, j) => { for (let k = 1; k < 16; k++) if (src[(y + j * k) * fb.w + x + i * k]) return true; return false; };
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++)
    if (!src[y * fb.w + x] && near(x, y, 1, 0) && near(x, y, -1, 0) && near(x, y, 0, 1) && near(x, y, 0, -1)) fb.px(x, y, C.ink);
}

// Main menu: a break shot. PIXEL over POOL, leaning and climbing, underlined by a cue
// that has just met the cue ball, with the ribbon across the top.
function bigLogo() {
  const fb = new FB(190, 124);
  slanted(fb, 'PIXEL', 92, 31, 30, 9, 4, 3, RISE, CREAM);
  slanted(fb, 'POOL', 98, 67, 34, 10, 4, 4, RISE, FIRE);
  outline(fb, 3);
  closeGaps(fb, 20, 34, 150, 100);
  const n = Math.hypot(1, RISE), noShadow = new Uint8Array(fb.w * fb.h).fill(255);
  drawCue(fb, noShadow, 149, 107, 1 / n, -RISE / n, 126);
  fb.circle(163, 106, 10, C.ink);
  drawBall(fb, 0, 163, 105, 8);
  aobRibbon(fb, 84, 15, 2);
  return fb;
}

// Submenus: the same lettering on one line, leaning but level, without the cue.
function smallLogo() {
  const fb = new FB(152, 35);
  slanted(fb, 'PIXEL', 38, 15, 15, 5, 3, 2, 0, CREAM);
  slanted(fb, 'POOL', 113, 15, 15, 5, 3, 2, 0, FIRE);
  outline(fb, 1);
  aobRibbon(fb, 76, 7, 1);
  return fb;
}

let big = null, small = null; // drawn once, then copied every frame
/** Draw the logo centred on cx with its top at y. */
export function drawLogo(fb, cx, y, compact = false) {
  const s = compact ? (small ||= smallLogo()) : (big ||= bigLogo());
  const x0 = Math.round(cx - s.w / 2), y0 = Math.round(y);
  for (let j = 0; j < s.h; j++) for (let i = 0; i < s.w; i++) {
    const c = s.u32[j * s.w + i];
    if (c) fb.px(x0 + i, y0 + j, c);
  }
}
