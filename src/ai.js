// CPU opponent: geometric shot finding + full physics simulation of
// candidate shots to pick the best outcome.
import { BR, TW, TL, HEAD_Y, FOOT_Y, pockets } from './table.js';
import { STEP } from './physics.js';
import { evaluateShot, legalTargets, groupOf } from './rules.js';

function segClear(sim, ax, ay, bx, by, ignore) {
  const dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy || 1;
  for (const b of sim.balls) {
    if (b.state !== 'table' || ignore.includes(b.id)) continue;
    let t = ((b.x - ax) * dx + (b.y - ay) * dy) / L2;
    t = Math.max(0, Math.min(1, t));
    if ((ax + dx * t - b.x) ** 2 + (ay + dy * t - b.y) ** 2 < (2 * BR - 0.3) ** 2) return false;
  }
  return true;
}

// Direction from a ball into a pocket: the middle of the mouth as seen
// from the ball, after keeping clear of both jaw tips. null if blocked.
export function pocketAim(bx, by, p) {
  const [[x1, y1], [x2, y2]] = p.j;
  const d1 = Math.hypot(x1 - bx, y1 - by), d2 = Math.hypot(x2 - bx, y2 - by);
  if (d1 <= BR + 0.5 || d2 <= BR + 0.5) return null;
  const a1 = Math.atan2(y1 - by, x1 - bx);
  let span = Math.atan2(y2 - by, x2 - bx) - a1;
  span = ((span + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
  const sg = Math.sign(span), e1 = Math.asin(BR / d1) * 0.9, e2 = Math.asin(BR / d2) * 0.9;
  const tol = (Math.abs(span) - e1 - e2) / 2;
  if (tol <= 0.002) return null;
  const a = a1 + sg * (e1 + (Math.abs(span) - e1 - e2) / 2);
  return { ux: Math.cos(a), uy: Math.sin(a), tol, dist: Math.hypot(p.x - bx, p.y - by) };
}

export function geometricShots(sim, targets, cx = sim.cue.x, cy = sim.cue.y) {
  const out = [];
  for (const id of targets) {
    const b = sim.ball(id);
    if (!b || b.state !== 'table') continue;
    for (const p of pockets) {
      const pa = pocketAim(b.x, b.y, p);
      if (!pa) continue;
      const { ux, uy, tol } = pa, dtp = pa.dist;
      const gx = b.x - ux * 2 * BR, gy = b.y - uy * 2 * BR;
      const vx = gx - cx, vy = gy - cy, dcg = Math.hypot(vx, vy);
      if (dcg < 1) continue;
      const cos = (vx * ux + vy * uy) / dcg;
      if (cos < 0.22) continue;
      if (!segClear(sim, cx, cy, gx, gy, [0, id])) continue;
      if (!segClear(sim, b.x, b.y, b.x + ux * dtp, b.y + uy * dtp, [0, id])) continue;
      const score = cos * cos * 100 - dcg * 0.04 - dtp * 0.08 + Math.min(0.04, tol) * 400;
      const power = Math.min(0.95, Math.max(0.2, 0.16 + (dcg + dtp * 1.5) / (cos * 1000)));
      out.push({ angle: Math.atan2(vy, vx), power, spinX: 0, spinY: 0, score, id });
    }
  }
  return out.sort((a, b) => b.score - a.score);
}

function simulate(sim, c) {
  const s = sim.clone();
  s.resetShot();
  s.shoot(c.angle, c.power, c.spinX, c.spinY);
  for (let t = 0; t < 14 && s.moving(); t += STEP) s.step(STEP);
  return s;
}

function onTableIds(sim) { return sim.balls.filter(b => b.state === 'table').map(b => b.id); }

function scoreOutcome(sim, s, ctx) {
  const r = evaluateShot(ctx, s.shot);
  if (r.winner === ctx.current) return 10000;
  if (r.winner !== null) return -10000;
  let sc = 0;
  if (r.foul) sc -= 600;
  if (r.keepTurn) {
    sc += 400 + s.shot.pocketed.length * 30;
    // leave: how many shots will we have next?
    const g = r.assign || ctx.groups[ctx.current];
    const next = geometricShots(s, legalTargets(onTableIds(s), g));
    sc += Math.min(4, next.length) * 25 + (next[0] ? next[0].score * 0.5 : -40);
  } else if (!r.foul) {
    // safety value: fewer good shots for the opponent is better
    const og = ctx.groups[1 - ctx.current];
    const opp = geometricShots(s, legalTargets(onTableIds(s), og));
    sc -= Math.min(4, opp.length) * 30 + (opp[0] ? opp[0].score * 0.6 : 0);
  }
  return sc;
}

const gauss = () => (Math.random() + Math.random() + Math.random() - 1.5) / 1.5;

export function planShot(sim, ctx, skill = 1) {
  if (ctx.breakShot) {
    const apex = sim.balls.reduce((a, b) => (b.id && b.state === 'table' && b.y > a.y ? b : a), { y: -1, x: TW / 2 });
    return { angle: Math.atan2(apex.y - sim.cue.y, apex.x - sim.cue.x) + gauss() * 0.01, power: 0.95, spinX: 0, spinY: 0 };
  }
  const targets = legalTargets(onTableIds(sim), ctx.groups[ctx.current]);
  let cands = geometricShots(sim, targets).slice(0, 7);
  const variants = [];
  for (const c of cands)
    for (const [pm, sy] of [[1, 0], [1.25, 0], [0.8, 0], [1.1, 0.5], [1, -0.5]])
      variants.push({ ...c, power: Math.min(1, c.power * pm), spinY: sy });
  // safeties / kicks: hit each target straight with a few powers
  for (const id of targets) {
    const b = sim.ball(id);
    for (const off of [-0.6, 0, 0.6]) {
      const a = Math.atan2(b.y - sim.cue.y, b.x - sim.cue.x);
      const d = Math.hypot(b.y - sim.cue.y, b.x - sim.cue.x);
      for (const p of [0.3, 0.55]) variants.push({ angle: a + off * BR / d, power: p, spinX: 0, spinY: 0, score: 0 });
    }
  }
  let best = null, bestScore = -Infinity;
  const budget = performance.now() + 160;
  for (const v of variants) {
    if (performance.now() > budget && best) break;
    const s = simulate(sim, v);
    const sc = scoreOutcome(sim, s, ctx) + v.score * 0.5;
    if (sc > bestScore) { bestScore = sc; best = v; }
  }
  if (!best) best = { angle: Math.random() * 6.28, power: 0.5, spinX: 0, spinY: 0 };
  const err = 0.008 / skill;
  return { ...best, angle: best.angle + gauss() * err, power: Math.min(1, best.power * (1 + gauss() * 0.04)) };
}

// Ball in hand: try spots and keep the one with the best available shot.
export function planPlacement(sim, ctx, kitchen) {
  const targets = legalTargets(onTableIds(sim), ctx.groups[ctx.current]);
  let best = null, bestScore = -Infinity;
  for (let i = 0; i < 70; i++) {
    const x = BR + 1 + Math.random() * (TW - 2 * BR - 2);
    const y = kitchen ? HEAD_Y + 1 + Math.random() * (TL - HEAD_Y - BR - 2) : BR + 1 + Math.random() * (TL - 2 * BR - 2);
    if (!sim.free(x, y, 0)) continue;
    const shots = geometricShots(sim, targets, x, y);
    const sc = shots.length ? shots[0].score + Math.min(3, shots.length) * 3 : -100;
    if (sc > bestScore) { bestScore = sc; best = { x, y }; }
  }
  return best || { x: TW / 2, y: kitchen ? (HEAD_Y + TL) / 2 : FOOT_Y + 40 };
}

export { groupOf };
