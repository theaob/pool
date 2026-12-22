// Table geometry (in game pixels, play-area origin at top-left) + renderer.
import { C } from './palette.js';
import { bayer } from './render.js';

export const TW = 160, TL = 320;   // play area
export const BR = 5;               // ball radius
export const RUB = 4, WOOD = 10, RAIL = RUB + WOOD;
export const HEAD_Y = TL * 0.75, FOOT_Y = TL * 0.25;
const CM = 12, SM = 9;             // corner / side pocket mouth half widths
const CJ = 4, SJ = 1.5;            // jaw slants

export const pockets = [
  { x: -3, y: -3, r: 9.5, cap: 7.5, ax: 0, ay: 0, side: false, j: [[CM, 0], [0, CM]] },
  { x: TW + 3, y: -3, r: 9.5, cap: 7.5, ax: TW, ay: 0, side: false, j: [[TW - CM, 0], [TW, CM]] },
  { x: -5, y: TL / 2, r: 8, cap: 7, ax: -1, ay: TL / 2, side: true, j: [[0, TL / 2 - SM], [0, TL / 2 + SM]] },
  { x: TW + 5, y: TL / 2, r: 8, cap: 7, ax: TW + 1, ay: TL / 2, side: true, j: [[TW, TL / 2 - SM], [TW, TL / 2 + SM]] },
  { x: -3, y: TL + 3, r: 9.5, cap: 7.5, ax: 0, ay: TL, side: false, j: [[CM, TL], [0, TL - CM]] },
  { x: TW + 3, y: TL + 3, r: 9.5, cap: 7.5, ax: TW, ay: TL, side: false, j: [[TW - CM, TL], [TW, TL - CM]] },
];

function cushion(ax, ay, bx, by, nx, ny, ja, jb) {
  const L = Math.hypot(bx - ax, by - ay), tx = (bx - ax) / L, ty = (by - ay) / L;
  return [
    [ax + nx * RUB - tx * ja, ay + ny * RUB - ty * ja],
    [ax, ay], [bx, by],
    [bx + nx * RUB + tx * jb, by + ny * RUB + ty * jb],
  ];
}

export const cushions = [
  cushion(CM, 0, TW - CM, 0, 0, -1, CJ, CJ),
  cushion(TW - CM, TL, CM, TL, 0, 1, CJ, CJ),
  cushion(0, TL / 2 - SM, 0, CM, -1, 0, SJ, CJ),
  cushion(0, TL - CM, 0, TL / 2 + SM, -1, 0, CJ, SJ),
  cushion(TW, CM, TW, TL / 2 - SM, 1, 0, CJ, SJ),
  cushion(TW, TL / 2 + SM, TW, TL - CM, 1, 0, SJ, CJ),
];

// Collision segments: the three play-facing edges of each cushion.
export const segments = [];
for (const p of cushions)
  for (let i = 0; i < 3; i++) {
    const [ax, ay] = p[i], [bx, by] = p[i + 1];
    const dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy;
    segments.push({ ax, ay, bx, by, dx, dy, L2 });
  }

function inPoly(u, v, poly) {
  let sign = 0;
  for (let i = 0; i < poly.length; i++) {
    const [ax, ay] = poly[i], [bx, by] = poly[(i + 1) % poly.length];
    const c = (bx - ax) * (v - ay) - (by - ay) * (u - ax);
    if (c !== 0) {
      const s = c > 0 ? 1 : -1;
      if (sign && s !== sign) return false;
      sign = s;
    }
  }
  return true;
}

function inRounded(u, v, pad, rad) {
  const x0 = -pad, y0 = -pad, x1 = TW + pad, y1 = TL + pad;
  if (u < x0 || u > x1 || v < y0 || v > y1) return false;
  const cx = Math.min(Math.max(u, x0 + rad), x1 - rad), cy = Math.min(Math.max(v, y0 + rad), y1 - rad);
  return (u - cx) ** 2 + (v - cy) ** 2 <= rad * rad;
}

export const M = { BG: 0, POCKET: 1, FELT: 2, WOOD: 3, RUBBER: 4, INK: 5 };
const ORDER = [0, 1, 2, 3, 4, 9];

// Renders the static table into fb. Fills `mat` with per-pixel material ids,
// used later for cel drop shadows.
export function renderTable(fb, ox, oy, mat) {
  const w = fb.w, h = fb.h, px = fb.u32;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const u = x + 0.5 - ox, v = y + 0.5 - oy, i = y * w + x;
      let m = M.BG;
      let o = 0;
      if (u >= 0 && u <= TW && v >= 0 && v <= TL) m = M.FELT;
      else if (inRounded(u, v, RAIL, 5)) {
        const dx = u < 0 ? -u : u > TW ? u - TW : 0, dy = v < 0 ? -v : v > TL ? v - TL : 0;
        o = Math.max(dx, dy);
        if (o < RUB) m = cushions.some(p => inPoly(u, v, p)) ? M.RUBBER : M.POCKET;
        else m = M.WOOD;
      }
      if (m === M.FELT || m === M.WOOD)
        for (const p of pockets) if ((u - p.x) ** 2 + (v - p.y) ** 2 <= p.r * p.r) m = M.POCKET;
      mat[i] = m;

      // ---- colour, in hard cel bands
      let c;
      if (m === M.BG) {
        c = inRounded(u - 3, v - 4, RAIL, 5) ? C.bgShadow : ((x + y) % 8 === 0 || (x - y + 800) % 8 === 0) ? C.bg2 : C.bg;
      } else if (m === M.FELT) {
        // quantised spotlight with Bayer-dithered band edges
        const e = ((u - TW / 2) / (TW * 0.72)) ** 2 + ((v - TL / 2) / (TL * 0.6)) ** 2 + (bayer(x, y) - 0.5) * 0.14;
        // the top and left cushions stand between the light and the cloth
        const cast = (v < 2.5 && u > CM && u < TW - CM + 2) || (u < 2 && Math.abs(v - TL / 2) > SM && v > CM && v < TL - CM);
        c = cast ? C.feltShadow : e < 0.38 ? C.felt[2] : e < 0.9 ? C.felt[1] : C.felt[0];
        if (Math.floor(v) === HEAD_Y && u > 2 && Math.floor(u) % 3 === 0) c = C.feltMark;
        const spot = (u - TW / 2) ** 2;
        if (spot < 1 && (Math.abs(v - FOOT_Y) < 1 || Math.abs(v - HEAD_Y) < 1)) c = C.feltMark;
      } else if (m === M.RUBBER) {
        // lit from the top left: the bottom and right cushions catch the light
        const facing = v > TL || u > TW;
        c = o < (facing ? 2 : 1) ? C.rubber[2] : o > 3 ? C.rubber[0] : C.rubber[1];
      } else if (m === M.WOOD) {
        const t = o - RUB;
        const along = Math.abs(u < 0 || u > TW ? v : u) + (o > 0 ? 0 : 0);
        // bevels: light on the edges that face the top left, shadow on the others
        const l = Math.max(-u, -v), lit = l > Math.max(u - TW, v - TL); // top or left rail
        const near = Math.min(...pockets.map(p => Math.hypot(u - p.x, v - p.y) - p.r));
        const inner = t < 1.5, outer = t > WOOD - 2.5;
        if (near < 4.5) c = C.brass[(outer && lit) || (inner && !lit) || near < 1.6 ? 2 : outer || inner ? 0 : 1]; // pocket fittings
        else if (near < 5.5) c = C.ink;
        else if (inner) c = lit ? C.wood[0] : C.wood[2];
        else if (outer) c = lit ? C.wood[2] : C.wood[0];
        else {
          const g = Math.sin(along * 0.11 + t * 1.9 + Math.sin(along * 0.037 + t) * 3);
          c = g > 0.9 ? C.woodGrain : C.wood[1];
        }
      } else {
        let rim = false;
        for (const p of pockets) {
          const dx = u - p.x, dy = v - p.y, d = Math.hypot(dx, dy);
          if (d <= p.r && d > p.r - 2.2 && dx * 0.6 + dy * 0.8 > 0) rim = true;
        }
        c = rim ? C.pocketRim : C.pocket;
      }
      px[i] = c;
    }

  // sights (diamonds) on the rails
  const sight = (u, v) => {
    const x = Math.floor(u + ox), y = Math.floor(v + oy);
    for (const [dx, dy] of [[1, 1], [0, 2], [2, 0]]) fb.px(x + dx, y + dy, C.woodShadow);
    for (const [dx, dy] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) fb.px(x + dx, y + dy, C.pearl);
  };
  const mid = -(RUB + WOOD / 2);
  for (let k = 1; k < 4; k++) { sight(TW * k / 4, mid); sight(TW * k / 4, TL - mid); }
  for (let k = 1; k < 8; k++) if (k !== 4) { sight(mid, TL * k / 8); sight(TW - mid, TL * k / 8); }

  // toon outline pass: edge detection on the material ID buffer
  const ink = new Uint8Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x, a = ORDER[mat[i]];
      if (!mat[i]) continue;
      if ((x > 0 && ORDER[mat[i - 1]] < a) || (x < w - 1 && ORDER[mat[i + 1]] < a) ||
          (y > 0 && ORDER[mat[i - w]] < a) || (y < h - 1 && ORDER[mat[i + w]] < a)) ink[i] = 1;
    }
  for (let i = 0; i < w * h; i++) if (ink[i]) { px[i] = C.ink; mat[i] = M.INK; }
}
