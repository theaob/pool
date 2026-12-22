// Tiny software framebuffer: every pixel is placed by hand so the
// game keeps a crisp pixel-art look (no canvas anti-aliasing).

export function rgb(hex) {
  const n = parseInt(hex.replace('#', ''), 16);
  const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  return (0xff000000 | (b << 16) | (g << 8) | r) >>> 0;
}

// Blend two packed colours: k = 0 gives a, 1 gives b.
export function blend(a, b, k) {
  const f = s => { const x = (a >>> s) & 255; return Math.round(x + (((b >>> s) & 255) - x) * k); };
  return (0xff000000 | (f(16) << 16) | (f(8) << 8) | f(0)) >>> 0;
}

export class FB {
  constructor(w, h) {
    this.w = w;
    this.h = h;
    this.buf = new ArrayBuffer(w * h * 4);
    this.u32 = new Uint32Array(this.buf);
    this.u8 = new Uint8ClampedArray(this.buf);
  }
  clear(c) { this.u32.fill(c); }
  px(x, y, c) {
    x = Math.floor(x); y = Math.floor(y);
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return;
    this.u32[y * this.w + x] = c;
  }
  rect(x, y, w, h, c) {
    const x0 = Math.max(0, Math.floor(x)), y0 = Math.max(0, Math.floor(y));
    const x1 = Math.min(this.w, Math.floor(x + w)), y1 = Math.min(this.h, Math.floor(y + h));
    for (let j = y0; j < y1; j++) this.u32.fill(c, j * this.w + x0, j * this.w + x1);
  }
  // Rectangle with its corner pixels cut off (soft pixel-art corners).
  chip(x, y, w, h, c) {
    this.rect(x + 1, y, w - 2, h, c); this.rect(x, y + 1, w, h - 2, c);
  }
  // Fade the whole picture towards a colour (k: 0..1), used behind menus.
  fade(c, k) {
    const a = Math.round((1 - k) * 256), b = 256 - a, px = this.u32;
    const rb = (c & 0xff00ff) * b, g = (c & 0x00ff00) * b;
    for (let i = 0; i < px.length; i++) {
      const p = px[i];
      px[i] = (0xff000000 | ((((p & 0xff00ff) * a + rb) / 256) & 0xff00ff) | ((((p & 0x00ff00) * a + g) / 256) & 0x00ff00)) >>> 0;
    }
  }
  // Rectangle outline.
  box(x, y, w, h, c) {
    this.rect(x, y, w, 1, c); this.rect(x, y + h - 1, w, 1, c);
    this.rect(x, y, 1, h, c); this.rect(x + w - 1, y, 1, h, c);
  }
  circle(cx, cy, r, c) {
    const r2 = r * r;
    for (let y = Math.floor(cy - r); y <= Math.ceil(cy + r); y++)
      for (let x = Math.floor(cx - r); x <= Math.ceil(cx + r); x++) {
        const dx = x + 0.5 - cx, dy = y + 0.5 - cy;
        if (dx * dx + dy * dy <= r2) this.px(x, y, c);
      }
  }
  ring(cx, cy, r, c, dashed = false) {
    for (let y = Math.floor(cy - r - 1); y <= Math.ceil(cy + r + 1); y++)
      for (let x = Math.floor(cx - r - 1); x <= Math.ceil(cx + r + 1); x++) {
        const dx = x + 0.5 - cx, dy = y + 0.5 - cy;
        const d = Math.sqrt(dx * dx + dy * dy);
        if (Math.abs(d - r) < 0.5 && (!dashed || ((x + y) & 1))) this.px(x, y, c);
      }
  }
  // Bresenham line; `dash` = [on, off] lengths.
  line(x0, y0, x1, y1, c, dash = null, phase = 0) {
    x0 = Math.floor(x0); y0 = Math.floor(y0); x1 = Math.floor(x1); y1 = Math.floor(y1);
    const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0);
    const sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
    let err = dx + dy, i = phase;
    for (;;) {
      if (!dash || (i % (dash[0] + dash[1])) < dash[0]) this.px(x0, y0, c);
      i++;
      if (x0 === x1 && y0 === y1) break;
      const e2 = 2 * err;
      if (e2 >= dy) { err += dy; x0 += sx; }
      if (e2 <= dx) { err += dx; y0 += sy; }
    }
  }
}

export const BAYER4 = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map(v => v / 16);
export const bayer = (x, y) => BAYER4[(y & 3) * 4 + (x & 3)];

// ---------------------------------------------------------------- font
// Hand-made 3x5 (some glyphs wider) pixel font.
const G = {
  A: '010 101 111 101 101', B: '110 101 110 101 110', C: '011 100 100 100 011',
  D: '110 101 101 101 110', E: '111 100 110 100 111', F: '111 100 110 100 100',
  G: '011 100 101 101 011', H: '101 101 111 101 101', I: '111 010 010 010 111',
  J: '001 001 001 101 010', K: '101 101 110 101 101', L: '100 100 100 100 111',
  M: '10001 11011 10101 10001 10001', N: '1001 1101 1011 1001 1001',
  O: '010 101 101 101 010', P: '110 101 110 100 100', Q: '010 101 101 110 011',
  R: '110 101 110 101 101', S: '011 100 010 001 110', T: '111 010 010 010 010',
  U: '101 101 101 101 111', V: '101 101 101 101 010', W: '10001 10001 10101 11011 10001',
  X: '101 101 010 101 101', Y: '101 101 010 010 010', Z: '111 001 010 100 111',
  0: '111 101 101 101 111', 1: '010 110 010 010 111', 2: '110 001 010 100 111',
  3: '110 001 010 001 110', 4: '101 101 111 001 001', 5: '111 100 110 001 110',
  6: '011 100 111 101 111', 7: '111 001 010 010 010', 8: '111 101 111 101 111',
  9: '111 101 111 001 110', '!': '1 1 1 0 1', '.': '0 0 0 0 1', ':': '0 1 0 1 0',
  '-': '000 000 111 000 000', ' ': '00 00 00 00 00', '/': '001 001 010 100 100',
  '?': '110 001 010 000 010', "'": '1 1 0 0 0', '>': '100 010 001 010 100',
  '<': '001 010 100 010 001', '+': '000 010 111 010 000', '%': '101 001 010 100 101',
  '&': '010 101 010 101 011', ',': '00 00 00 01 10', '(': '01 10 10 10 01', ')': '10 01 01 01 10', '#': '01010 11111 01010 11111 01010',
};
// Larger 5x7 font for menus, buttons and messages (easier to read).
const G7 = {
  A: '01110 10001 10001 11111 10001 10001 10001', B: '11110 10001 10001 11110 10001 10001 11110',
  C: '01110 10001 10000 10000 10000 10001 01110', D: '11100 10010 10001 10001 10001 10010 11100',
  E: '11111 10000 10000 11110 10000 10000 11111', F: '11111 10000 10000 11110 10000 10000 10000',
  G: '01110 10001 10000 10111 10001 10001 01111', H: '10001 10001 10001 11111 10001 10001 10001',
  I: '111 010 010 010 010 010 111', J: '00111 00010 00010 00010 00010 10010 01100',
  K: '10001 10010 10100 11000 10100 10010 10001', L: '10000 10000 10000 10000 10000 10000 11111',
  M: '10001 11011 10101 10101 10001 10001 10001', N: '10001 10001 11001 10101 10011 10001 10001',
  O: '01110 10001 10001 10001 10001 10001 01110', P: '11110 10001 10001 11110 10000 10000 10000',
  Q: '01110 10001 10001 10001 10101 10010 01101', R: '11110 10001 10001 11110 10100 10010 10001',
  S: '01111 10000 10000 01110 00001 00001 11110', T: '11111 00100 00100 00100 00100 00100 00100',
  U: '10001 10001 10001 10001 10001 10001 01110', V: '10001 10001 10001 10001 10001 01010 00100',
  W: '10001 10001 10001 10101 10101 10101 01010', X: '10001 10001 01010 00100 01010 10001 10001',
  Y: '10001 10001 10001 01010 00100 00100 00100', Z: '11111 00001 00010 00100 01000 10000 11111',
  0: '01110 10001 10011 10101 11001 10001 01110', 1: '010 110 010 010 010 010 111',
  2: '01110 10001 00001 00010 00100 01000 11111', 3: '11111 00010 00100 00010 00001 10001 01110',
  4: '00010 00110 01010 10010 11111 00010 00010', 5: '11111 10000 11110 00001 00001 10001 01110',
  6: '00110 01000 10000 11110 10001 10001 01110', 7: '11111 00001 00010 00100 01000 01000 01000',
  8: '01110 10001 10001 01110 10001 10001 01110', 9: '01110 10001 10001 01111 00001 00010 01100',
  '!': '1 1 1 1 1 0 1', '.': '0 0 0 0 0 0 1', ':': '0 0 1 0 0 1 0', ',': '00 00 00 00 00 01 10',
  "'": '1 1 0 0 0 0 0', '-': '0000 0000 0000 1111 0000 0000 0000', ' ': '000 000 000 000 000 000 000',
  '/': '00001 00010 00010 00100 01000 01000 10000', '?': '01110 10001 00001 00010 00100 00000 00100',
  '>': '1000 0100 0010 0001 0010 0100 1000', '<': '0001 0010 0100 1000 0100 0010 0001',
  '+': '00000 00100 00100 11111 00100 00100 00000', '%': '11001 11010 00010 00100 01000 01011 10011',
  '&': '01100 10010 10100 01000 10101 10010 01101',
  '(': '01 10 10 10 10 10 01', ')': '10 01 01 01 01 01 10', '#': '01010 01010 11111 01010 11111 01010 01010',
};
const FONTS = { small: {}, menu: {} };
for (const k in G) FONTS.small[k] = G[k].split(' ');
for (const k in G7) FONTS.menu[k] = G7[k].split(' ');
let GLYPHS = FONTS.small;
// Pick the font for following text calls: 'small' (3x5) or 'menu' (5x7).
export function setFont(name) { const prev = GLYPHS === FONTS.menu ? 'menu' : 'small'; GLYPHS = FONTS[name]; return prev; }
export const fontHeight = () => GLYPHS.A.length;

export function textWidth(str, s = 1) {
  let w = 0;
  for (const ch of str.toUpperCase()) w += ((GLYPHS[ch] || GLYPHS['?'])[0].length + 1) * s;
  return Math.max(0, w - s);
}

// Draws text with an optional 1px ink outline (cel style).
export function drawText(fb, x, y, str, color, s = 1, outline = 0) {
  x = Math.round(x); y = Math.round(y);
  const plot = (cx, cy, c) => {
    let gx = cx;
    for (const ch of str.toUpperCase()) {
      const g = GLYPHS[ch] || GLYPHS['?'];
      for (let r = 0; r < g.length; r++)
        for (let q = 0; q < g[r].length; q++)
          if (g[r][q] === '1') fb.rect(gx + q * s, cy + r * s, s, s, c);
      gx += (g[0].length + 1) * s;
    }
  };
  if (outline) {
    for (const [ox, oy] of [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [1, -1], [-1, 1], [1, 1], [0, 2], [1, 2], [-1, 2]])
      plot(x + ox, y + oy, outline);
  }
  plot(x, y, color);
}

export function drawTextC(fb, cx, y, str, color, s = 1, outline = 0) {
  drawText(fb, cx - Math.floor(textWidth(str, s) / 2), y, str, color, s, outline);
}
