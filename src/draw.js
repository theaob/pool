// Cel-shaded sprites rendered per pixel: balls (true 3D rolling),
// cue stick, shadows, aim guide.
import { C, BALL_TONES, toneFor } from './palette.js';
import { M } from './table.js';
import { rgb } from './render.js';

// light direction (towards the light): from top-left, above the table
const L = (() => { const v = [-0.45, -0.55, 0.7], l = Math.hypot(...v); return v.map(x => x / l); })();
const IDENT = new Float64Array([1, 0, 0, 0, 1, 0, 0, 0, 1]);
const RED = [rgb('#8f1f2a'), rgb('#d83a3a'), rgb('#ff6a5a')];
// read the palette at draw time: cloth items change the felt shadow colours
const SHADOW_OF = {
  get [M.FELT]() { return C.feltShadow; }, get [M.RUBBER]() { return C.rubberShadow; }, get [M.WOOD]() { return C.woodShadow; },
};

export function drawShadow(fb, mat, x, y, r) {
  const cx = x + 1.3, cy = y + 2;
  for (let py = Math.floor(cy - r); py <= Math.ceil(cy + r); py++)
    for (let px = Math.floor(cx - r); px <= Math.ceil(cx + r); px++) {
      if (px < 0 || py < 0 || px >= fb.w || py >= fb.h) continue;
      const dx = px + 0.5 - cx, dy = py + 0.5 - cy;
      if (dx * dx + dy * dy > r * r) continue;
      const s = SHADOW_OF[mat[py * fb.w + px]];
      if (s) fb.u32[py * fb.w + px] = s;
    }
}

/**
 * Draw a ball. id: 0 cue, 1-7 solids, 8 black, 9-15 stripes.
 * m: 3x3 orientation (local -> view), dark: 0..1 (sinking), noInk for tiny icons.
 */
export function drawBall(fb, id, x, y, r, m = IDENT, dark = 0, noInk = false) {
  const tones = toneFor(id), white = BALL_TONES.white;
  const R1 = (r + 1) * (r + 1), R0 = r * r;
  for (let py = Math.floor(y - r - 1); py <= Math.ceil(y + r + 1); py++) {
    if (py < 0 || py >= fb.h) continue;
    for (let px = Math.floor(x - r - 1); px <= Math.ceil(x + r + 1); px++) {
      if (px < 0 || px >= fb.w) continue;
      const dx = px + 0.5 - x, dy = py + 0.5 - y, d2 = dx * dx + dy * dy;
      if (d2 > R1) continue;
      const i = py * fb.w + px;
      if (d2 > R0) { if (!noInk) fb.u32[i] = C.ink; continue; }
      const nx = dx / r, ny = dy / r, nz = Math.sqrt(Math.max(0, 1 - nx * nx - ny * ny));
      // view normal -> ball local space (transpose)
      const lx = m[0] * nx + m[3] * ny + m[6] * nz;
      const ly = m[1] * nx + m[4] * ny + m[7] * nz;
      const lz = m[2] * nx + m[5] * ny + m[8] * nz;
      let pal;
      if (id < 0) pal = white;
      else if (id === 0) {
        pal = (Math.abs(lx) > 0.94 || Math.abs(ly) > 0.94 || Math.abs(lz) > 0.94) ? RED : white;
      } else if (id > 8) {
        pal = Math.abs(lz) < 0.56 ? tones : white;
        if (Math.abs(lx) > 0.93) pal = white; // number disc on the band
      } else {
        pal = Math.abs(lz) > 0.85 ? white : tones;
      }
      // cel lighting: hard bands
      const dl = nx * L[0] + ny * L[1] + nz * L[2];
      let c;
      if (dark > 0.55) c = pal[0];
      else if (dl > 0.95 && r >= 3) c = C.spec;
      else if (dl > 0.62 - dark) c = pal[2];
      else if (dl > 0.12 + dark) c = pal[1];
      else c = pal[0];
      fb.u32[i] = c;
    }
  }
}

// Small ball icon (HUD, buttons, locker): solids are one plain colour and stripes
// show a band across the middle, so the two are easy to tell apart.
const ICON_SOLID = new Float64Array(9); // all zeros: never turns to a white pole
const ICON_STRIPE = new Float64Array([1, 0, 0, 0, 0, 1.4, 0, 1, 0]);
export const drawBallIcon = (fb, id, x, y, r) => drawBall(fb, id, x, y, r, id > 8 ? ICON_STRIPE : ICON_SOLID);

// Cue stick: tip at (tx,ty), pointing along (dx,dy). Styles come from items.js.
export const CUE = {
  tip: rgb('#3a7bd5'), ferrule: [rgb('#b8b0b8'), rgb('#ece6da'), rgb('#fffaf0')],
  shaft: [rgb('#9a6a3a'), rgb('#d2a466'), rgb('#f0d39a')], joint: [rgb('#7c7c90'), rgb('#c8c8d8'), rgb('#ffffff')],
  butt: [rgb('#3f1912'), rgb('#6a2c1e'), rgb('#9a4428')], wrap: [rgb('#121218'), rgb('#2a2a36'), rgb('#4e4e62')],
  inlay: rgb('#ffd25a'),
};
// Cue tip colour by how much chalk is left: blue -> faded -> bare leather.
const TIP = [rgb('#a8784a'), rgb('#7d93b0'), rgb('#3a7bd5')];
// Chalk colour (from the equipped chalk item): cube tones + fresh tip colour.
export function setChalkTones(tones, tipFresh, tipFaded) {
  for (let i = 0; i < 3; i++) CHALK[i] = tones[i];
  TIP[2] = tipFresh; TIP[1] = tipFaded;
}
export const chalkDust = () => CHALK[2];
export const tipColor = chalk => TIP[chalk > 0.5 ? 2 : chalk > 0.2 ? 1 : 0];

// Cel-shaded chalk cube (size ~7px) with the worn hollow on top.
const CHALK = [rgb('#1d3a8a'), rgb('#2f5fd0'), rgb('#5c8cff')];
export function drawChalk(fb, cx, cy, s = 7) {
  const x0 = Math.round(cx - s / 2), y0 = Math.round(cy - s / 2);
  fb.rect(x0 - 1, y0 - 1, s + 2, s + 2, C.ink);
  fb.rect(x0, y0, s, s, CHALK[1]);
  fb.rect(x0, y0, s, 1, CHALK[2]); fb.rect(x0, y0, 1, s, CHALK[2]);
  fb.rect(x0 + s - 2, y0 + 1, 2, s - 1, CHALK[0]); fb.rect(x0 + 1, y0 + s - 2, s - 1, 2, CHALK[0]);
  const h = Math.max(1, Math.floor(s / 3));
  fb.rect(Math.round(cx - h / 2), Math.round(cy - h / 2), h, h, CHALK[0]);
}

export function drawCue(fb, mat, tx, ty, dx, dy, len = 160, tip = CUE.tip, style = CUE) {
  const bx = tx - dx * len, by = ty - dy * len;
  let nx = -dy, ny = dx;
  if (nx * L[0] + ny * L[1] < 0) { nx = -nx; ny = -ny; } // +n faces the light
  const pass = (shadow) => {
    const ox = shadow ? 3 : 0, oy = shadow ? 5 : 0;
    const x0 = Math.floor(Math.min(tx, bx) - 4 + ox), x1 = Math.ceil(Math.max(tx, bx) + 4 + ox);
    const y0 = Math.floor(Math.min(ty, by) - 4 + oy), y1 = Math.ceil(Math.max(ty, by) + 4 + oy);
    for (let py = Math.max(0, y0); py <= Math.min(fb.h - 1, y1); py++)
      for (let px = Math.max(0, x0); px <= Math.min(fb.w - 1, x1); px++) {
        const qx = px + 0.5 - ox - bx, qy = py + 0.5 - oy - by;
        const t = (qx * dx + qy * dy) / len;
        if (t < 0 || t > 1) continue;
        const s = qx * nx + qy * ny, w = 3.1 - 1.4 * t;
        if (Math.abs(s) > w) continue;
        const i = py * fb.w + px;
        if (shadow) { const sc = SHADOW_OF[mat[i]]; if (sc) fb.u32[i] = sc; continue; }
        if (Math.abs(s) > w - 0.95) { fb.u32[i] = C.ink; continue; }
        const band = s / w > 0.3 ? 2 : s / w < -0.45 ? 0 : 1;
        let c;
        if (t > 0.982) c = tip;
        else if (t > 0.96) c = style.ferrule[band];
        else if (t > 0.5) c = style.shaft[band];
        else if (t > 0.47) c = style.joint[band];
        else if (t > 0.3) c = (Math.floor(t * len) % 6 === 0 && band === 1) ? style.inlay : style.butt[band];
        else if (t > 0.07) c = ((Math.floor(t * len) + (s > 0 ? 1 : 0)) & 1) ? style.wrap[band] : style.wrap[Math.max(0, band - 1)];
        else c = style.butt[band];
        fb.u32[i] = c;
      }
  };
  pass(true);
  pass(false);
}
