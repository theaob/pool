// Deterministic 2D pool physics (pure, no DOM) — also used by the AI
// to simulate candidate shots.
import { TW, TL, BR, pockets, segments } from './table.js';

export const MAXV = 1000;          // px/s at full power
export const STEP = 1 / 120;       // fixed step
const SUB = 4;                     // substeps per step
const DECEL = 75, DRAG = 0.35, STOPV = 2.5;
const E_BALL = 0.94, E_RAIL = 0.76;
const D2 = (2 * BR) * (2 * BR);

export class Ball {
  constructor(id, x, y) {
    this.id = id; this.x = x; this.y = y;
    this.vx = 0; this.vy = 0;
    this.state = 'table';           // table | sinking | off
    this.sink = 0; this.pocket = null;
    this.m = new Float64Array([1, 0, 0, 0, 1, 0, 0, 0, 1]); // orientation
    this.spinTop = 0; this.spinSide = 0; this.sdx = 0; this.sdy = 0;
  }
}

// m = Rot(axis=(kx,ky,0), a) * m   (Rodrigues)
function rotate(m, kx, ky, a) {
  const c = Math.cos(a), s = Math.sin(a), C1 = 1 - c;
  const r00 = c + kx * kx * C1, r01 = kx * ky * C1, r02 = ky * s;
  const r10 = r01, r11 = c + ky * ky * C1, r12 = -kx * s;
  const r20 = -ky * s, r21 = kx * s, r22 = c;
  for (let j = 0; j < 3; j++) {
    const a0 = m[j], a1 = m[3 + j], a2 = m[6 + j];
    m[j] = r00 * a0 + r01 * a1 + r02 * a2;
    m[3 + j] = r10 * a0 + r11 * a1 + r12 * a2;
    m[6 + j] = r20 * a0 + r21 * a1 + r22 * a2;
  }
}

function orthonormalize(m) {
  // Gram–Schmidt on columns
  let ax = m[0], ay = m[3], az = m[6];
  let l = Math.hypot(ax, ay, az); ax /= l; ay /= l; az /= l;
  let bx = m[1], by = m[4], bz = m[7];
  const d = ax * bx + ay * by + az * bz; bx -= d * ax; by -= d * ay; bz -= d * az;
  l = Math.hypot(bx, by, bz); bx /= l; by /= l; bz /= l;
  m[0] = ax; m[3] = ay; m[6] = az; m[1] = bx; m[4] = by; m[7] = bz;
  m[2] = ay * bz - az * by; m[5] = az * bx - ax * bz; m[8] = ax * by - ay * bx;
}

export class Sim {
  constructor() {
    this.balls = [];
    this.visual = true;
    this.ticks = 0;
    this.resetShot();
  }
  get cue() { return this.balls[0]; }
  ball(id) { return this.balls.find(b => b.id === id); }
  resetShot() {
    this.shot = { firstHit: null, pocketed: [], rails: 0, railAfterHit: false, cueRailsFirst: 0, railBalls: [] };
    this.events = [];
  }
  clone() {
    const s = new Sim();
    s.visual = false;
    s.balls = this.balls.map(b => {
      const n = new Ball(b.id, b.x, b.y);
      n.vx = b.vx; n.vy = b.vy; n.state = b.state; n.sink = b.sink; n.pocket = b.pocket;
      return n;
    });
    return s;
  }
  moving() {
    for (const b of this.balls) if (b.state === 'sinking' || (b.state === 'table' && (b.vx || b.vy))) return true;
    return false;
  }
  shoot(angle, power, spinX = 0, spinY = 0) {
    const c = this.cue, dx = Math.cos(angle), dy = Math.sin(angle), v = MAXV * power;
    c.vx = dx * v; c.vy = dy * v;
    c.sdx = dx; c.sdy = dy;
    c.spinTop = -spinY;  // up on the spin widget = topspin
    c.spinSide = spinX;
  }
  // Is a ball at (x,y) free of other table balls?
  free(x, y, ignore = -1) {
    for (const b of this.balls)
      if (b.state === 'table' && b.id !== ignore && (b.x - x) ** 2 + (b.y - y) ** 2 < D2 + 0.5) return false;
    return true;
  }

  step(dt) {
    const h = dt / SUB, balls = this.balls, n = balls.length, shot = this.shot, ev = this.events;
    for (let s = 0; s < SUB; s++) {
      // integrate
      for (let i = 0; i < n; i++) {
        const b = balls[i];
        if (b.state === 'sinking') {
          const p = b.pocket, k = Math.min(1, h * 18);
          b.x += (p.x - b.x) * k; b.y += (p.y - b.y) * k;
          b.sink += h * 3.5;
          if (b.sink >= 1) { b.state = 'off'; b.vx = b.vy = 0; }
          continue;
        }
        if (b.state !== 'table' || (!b.vx && !b.vy)) continue;
        const sp = Math.hypot(b.vx, b.vy);
        let ns = sp - (DECEL + DRAG * sp) * h;
        if (ns < STOPV) ns = 0;
        b.x += b.vx * h; b.y += b.vy * h;
        if (this.visual) rotate(b.m, -b.vy / sp, b.vx / sp, sp * h / BR);
        const f = ns / sp; b.vx *= f; b.vy *= f;
        if (b.spinTop) b.spinTop *= 1 - h * 0.5;
      }
      // ball-ball
      for (let i = 0; i < n; i++) {
        const a = balls[i];
        if (a.state !== 'table') continue;
        for (let j = i + 1; j < n; j++) {
          const b = balls[j];
          if (b.state !== 'table') continue;
          const dx = b.x - a.x, dy = b.y - a.y;
          if (dx > 2 * BR || dx < -2 * BR) continue;
          const d2 = dx * dx + dy * dy;
          if (d2 >= D2 || d2 === 0) continue;
          // rewind to the exact time of impact so the contact normal is precise
          const rvx = a.vx - b.vx, rvy = a.vy - b.vy, rv2 = rvx * rvx + rvy * rvy;
          let tau = 0;
          if (rv2 > 1e-6) {
            const dr = dx * rvx + dy * rvy, disc = dr * dr - rv2 * (d2 - D2);
            tau = Math.min(h * 1.5, Math.max(0, (-dr + Math.sqrt(Math.max(0, disc))) / rv2));
          }
          a.x -= a.vx * tau; a.y -= a.vy * tau; b.x -= b.vx * tau; b.y -= b.vy * tau;
          let ex = b.x - a.x, ey = b.y - a.y, d = Math.hypot(ex, ey) || 1e-9;
          const nx = ex / d, ny = ey / d;
          const vn = (a.vx - b.vx) * nx + (a.vy - b.vy) * ny;
          if (vn > 0) {
            const J = vn * (1 + E_BALL) / 2;
            a.vx -= J * nx; a.vy -= J * ny; b.vx += J * nx; b.vy += J * ny;
          }
          a.x += a.vx * tau; a.y += a.vy * tau; b.x += b.vx * tau; b.y += b.vy * tau;
          ex = b.x - a.x; ey = b.y - a.y; d = Math.hypot(ex, ey);
          if (d < 2 * BR && d > 0) {
            const ov = (2 * BR - d) / 2, qx = ex / d, qy = ey / d;
            a.x -= qx * ov; a.y -= qy * ov; b.x += qx * ov; b.y += qy * ov;
          }
          if (vn <= 0) continue;
          ev.push({ t: 'ball', v: vn });
          if (a.id === 0 || b.id === 0) {
            const cue = a.id === 0 ? a : b;
            if (shot.firstHit === null) {
              shot.firstHit = a.id === 0 ? b.id : a.id;
              // follow / draw
              if (cue.spinTop) {
                cue.vx += cue.sdx * cue.spinTop * vn * 0.6;
                cue.vy += cue.sdy * cue.spinTop * vn * 0.6;
                cue.spinTop = 0;
              }
            }
          }
        }
      }
      // cushions
      for (let i = 0; i < n; i++) {
        const b = balls[i];
        if (b.state !== 'table') continue;
        if (b.x > BR + 1 && b.x < TW - BR - 1 && b.y > BR + 1 && b.y < TL - BR - 1) continue;
        for (const g of segments) {
          let t = ((b.x - g.ax) * g.dx + (b.y - g.ay) * g.dy) / g.L2;
          t = t < 0 ? 0 : t > 1 ? 1 : t;
          const cx = g.ax + g.dx * t, cy = g.ay + g.dy * t;
          const dx = b.x - cx, dy = b.y - cy, d2 = dx * dx + dy * dy;
          if (d2 >= BR * BR || d2 === 0) continue;
          const d = Math.sqrt(d2), nx = dx / d, ny = dy / d;
          b.x += nx * (BR - d); b.y += ny * (BR - d);
          const vn = b.vx * nx + b.vy * ny;
          if (vn >= 0) continue;
          b.vx -= (1 + E_RAIL) * vn * nx; b.vy -= (1 + E_RAIL) * vn * ny;
          // slight tangential loss
          const vt = b.vx * -ny + b.vy * nx;
          b.vx -= -ny * vt * 0.04; b.vy -= nx * vt * 0.04;
          if (b.id === 0 && b.spinSide) {
            b.vx += -ny * b.spinSide * -vn * 0.35; b.vy += nx * b.spinSide * -vn * 0.35;
            b.spinSide *= 0.5;
          }
          shot.rails++;
          if (shot.firstHit !== null) shot.railAfterHit = true;
          else if (b.id === 0) shot.cueRailsFirst++; // kick: cue hit a rail before any ball
          if (b.id !== 0 && !shot.railBalls.includes(b.id)) shot.railBalls.push(b.id); // banks
          ev.push({ t: 'rail', v: -vn });
        }
      }
      // pockets
      for (let i = 0; i < n; i++) {
        const b = balls[i];
        if (b.state !== 'table') continue;
        let hit = null;
        for (const p of pockets) if ((b.x - p.x) ** 2 + (b.y - p.y) ** 2 < p.cap * p.cap) { hit = p; break; }
        if (!hit && (b.x < -BR * 2 || b.x > TW + BR * 2 || b.y < -BR * 2 || b.y > TL + BR * 2)) {
          // failsafe: escaped the table, drop in the nearest pocket
          let best = Infinity;
          for (const p of pockets) { const d = (b.x - p.x) ** 2 + (b.y - p.y) ** 2; if (d < best) { best = d; hit = p; } }
        }
        if (hit) {
          b.state = 'sinking'; b.pocket = hit; b.sink = 0;
          shot.pocketed.push(b.id);
          ev.push({ t: 'pocket', id: b.id });
        }
      }
    }
    if (this.visual && (++this.ticks % 30) === 0) for (const b of balls) orthonormalize(b.m);
  }
}

// Standard 8-ball rack: apex on the foot spot, 8 in the middle,
// one solid and one stripe in the back corners.
export function rackBalls(sim, rand = Math.random) {
  const ids = [1, 2, 3, 4, 5, 6, 7, 9, 10, 11, 12, 13, 14, 15];
  for (let i = ids.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [ids[i], ids[j]] = [ids[j], ids[i]]; }
  const slots = new Array(15).fill(0);
  slots[4] = 8;
  const solid = ids.find(i => i < 8), stripe = ids.find(i => i > 8);
  const flip = rand() < 0.5;
  slots[10] = flip ? solid : stripe; slots[14] = flip ? stripe : solid;
  const rest = ids.filter(i => i !== solid && i !== stripe);
  for (let k = 0; k < 15; k++) if (!slots[k]) slots[k] = rest.pop();

  sim.balls = [new Ball(0, TW / 2, TL * 0.75 + 30)];
  const gap = 2 * BR + 0.15, dy = gap * Math.sin(Math.PI / 3);
  let k = 0;
  for (let row = 0; row < 5; row++)
    for (let j = 0; j <= row; j++) {
      const b = new Ball(slots[k++], TW / 2 + (j - row / 2) * gap, TL * 0.25 - row * dy);
      // random orientation so the balls don't all look identical
      rotate(b.m, 1, 0, rand() * 6.28); rotate(b.m, 0, 1, rand() * 6.28);
      sim.balls.push(b);
    }
}

// 9-ball diamond rack: 1 at the apex, 9 in the middle, the rest random.
export function rackNine(sim, rand = Math.random) {
  const ids = [2, 3, 4, 5, 6, 7, 8];
  for (let i = ids.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [ids[i], ids[j]] = [ids[j], ids[i]]; }
  const rows = [[1], [ids[0], ids[1]], [ids[2], 9, ids[3]], [ids[4], ids[5]], [ids[6]]];
  sim.balls = [new Ball(0, TW / 2, TL * 0.75 + 30)];
  const gap = 2 * BR + 0.15, dy = gap * Math.sin(Math.PI / 3);
  rows.forEach((row, r) => row.forEach((id, j) => {
    const b = new Ball(id, TW / 2 + (j - (row.length - 1) / 2) * gap, TL * 0.25 - r * dy);
    rotate(b.m, 1, 0, rand() * 6.28); rotate(b.m, 0, 1, rand() * 6.28);
    sim.balls.push(b);
  }));
}

// Set an explicit layout: cue [x, y] and balls [[id, x, y], ...].
export function setLayout(sim, cue, balls, rand = Math.random) {
  sim.balls = [new Ball(0, cue[0], cue[1])];
  for (const [id, x, y] of balls) {
    const b = new Ball(id, x, y);
    rotate(b.m, 1, 0, rand() * 6.28); rotate(b.m, 0, 1, rand() * 6.28);
    sim.balls.push(b);
  }
}

// Positions/states snapshot (used to sync online games).
export function snapshot(sim) {
  return sim.balls.map(b => [b.id, +b.x.toFixed(3), +b.y.toFixed(3), b.state === 'table' ? 1 : 0]);
}
export function applySnapshot(sim, snap) {
  // Same ball order as the sender: collisions resolve in array order, so with
  // another order a break plays out differently on the two phones.
  const order = new Map(snap.map(([id], i) => [id, i]));
  sim.balls.sort((a, b) => (order.get(a.id) ?? 99) - (order.get(b.id) ?? 99));
  for (const [id, x, y, on] of snap) {
    const b = sim.ball(id);
    if (!b) continue;
    b.x = x; b.y = y; b.vx = b.vy = 0;
    if (on) { b.state = 'table'; b.sink = 0; b.pocket = null; } else if (b.state !== 'off') { b.state = 'off'; }
  }
}
