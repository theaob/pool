// CPU opponent: geometric shot finding + full physics simulation of
// candidate shots to pick the best outcome.
import { BR, TW, TL, HEAD_Y, FOOT_Y, pockets } from './table.js';
import { STEP } from './physics.js';
import { evaluate, targetsFor, groupOf } from './rules.js';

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

function scoreOutcome(sim, s, ctx, D) {
  const r = evaluate(ctx, s.shot);
  if (r.winner === ctx.current) return 10000;
  if (r.winner !== null) return -10000;
  let sc = 0;
  if (r.foul) sc -= 600;
  if (r.keepTurn) {
    sc += 400 + s.shot.pocketed.length * 30;
    if (!D.leave) return sc;
    // leave: how many shots will we have next?
    const g = r.assign || ctx.groups[ctx.current];
    const next = geometricShots(s, targetsFor(ctx.game, onTableIds(s), g));
    sc += Math.min(4, next.length) * 25 + (next[0] ? next[0].score * 0.5 : -40);
  } else if (!r.foul && D.safety) {
    // safety value: fewer good shots for the opponent is better
    const og = ctx.groups[1 - ctx.current];
    const opp = geometricShots(s, targetsFor(ctx.game, onTableIds(s), og));
    sc -= Math.min(4, opp.length) * 30 + (opp[0] ? opp[0].score * 0.6 : 0);
  }
  return sc;
}

// CPU difficulty profiles.
//  aim/power: execution error (aim in radians, power as a fraction)
//  cands:     how many potting options it considers
//  sim:       test-plays candidates with the physics before choosing
//  leave:     plays for position (rates the next shot it leaves itself)
//  safety:    considers defensive shots when nothing is on
//  place:     ball-in-hand spots tried (more = better placement)
//  breakPow:  break power
//  chalkAt:   chalks the cue when the tip's chalk drops below this
//  chalkSkip: chance it forgets to chalk anyway
export const DIFFICULTY = {
  easy: { label: 'EASY', aim: 0.036, power: 0.12, cands: 3, sim: false, leave: false, safety: false, place: 3, breakPow: 0.7, miss: 0.2, chalkAt: 0.3, chalkSkip: 0.5 },
  medium: { label: 'MEDIUM', aim: 0.022, power: 0.08, cands: 4, sim: true, leave: false, safety: false, place: 12, breakPow: 0.85, miss: 0, chalkAt: 0.45, chalkSkip: 0 },
  hard: { label: 'HARD', aim: 0.008, power: 0.04, cands: 7, sim: true, leave: true, safety: true, place: 70, breakPow: 0.95, miss: 0, chalkAt: 0.6, chalkSkip: 0 },
};
const level = d => (typeof d === 'string' ? DIFFICULTY[d] : d) || DIFFICULTY.hard;

const gauss = () => (Math.random() + Math.random() + Math.random() - 1.5) / 1.5;

export function planShot(sim, ctx, difficulty = 'hard') {
  const D = level(difficulty);
  const cue = sim.cue;
  if (ctx.breakShot) {
    const apex = sim.balls.reduce((a, b) => (b.id && b.state === 'table' && b.y > a.y ? b : a), { y: -1, x: TW / 2 });
    return { angle: Math.atan2(apex.y - cue.y, apex.x - cue.x) + gauss() * D.aim * 0.5, power: D.breakPow, spinX: 0, spinY: 0 };
  }
  const targets = targetsFor(ctx.game, onTableIds(sim), ctx.groups[ctx.current]);
  const cands = geometricShots(sim, targets).slice(0, D.cands);
  // straight hits on each legal ball: the fallback when nothing is pottable
  const direct = [];
  for (const id of targets) {
    const b = sim.ball(id);
    const a = Math.atan2(b.y - cue.y, b.x - cue.x), d = Math.hypot(b.y - cue.y, b.x - cue.x);
    for (const off of [-0.6, 0, 0.6])
      for (const p of [0.3, 0.55]) direct.push({ angle: a + off * BR / d, power: p, spinX: 0, spinY: 0, score: 0 });
  }

  let best = null;
  if (!D.sim) {
    // Easy: go for the most obvious pot without thinking ahead (sometimes
    // not even the best one), otherwise just hit the nearest legal ball.
    if (cands.length) best = cands[Math.random() < 0.4 ? Math.floor(Math.random() * cands.length) : 0];
    else {
      const straight = direct.filter((_, i) => i % 6 === 3); // centre-ball hit, medium pace
      best = straight[Math.floor(Math.random() * straight.length)];
    }
  } else {
    const variants = [];
    for (const c of cands) {
      const opts = D.leave ? [[1, 0], [1.25, 0], [0.8, 0], [1.1, 0.5], [1, -0.5]] : [[1, 0], [1.2, 0]];
      for (const [pm, sy] of opts) variants.push({ ...c, power: Math.min(1, c.power * pm), spinY: sy });
    }
    if (D.safety || !cands.length) variants.push(...direct);
    let bestScore = -Infinity;
    const budget = performance.now() + 160;
    for (const v of variants) {
      if (performance.now() > budget && best) break;
      const sc = scoreOutcome(sim, simulate(sim, v), ctx, D) + v.score * 0.5;
      if (sc > bestScore) { bestScore = sc; best = v; }
    }
  }
  if (!best) best = { angle: Math.random() * 6.28, power: 0.5, spinX: 0, spinY: 0 };
  // execution error; easy also occasionally fluffs a shot badly
  const err = D.aim * (Math.random() < D.miss ? 2.5 : 1);
  return { ...best, angle: best.angle + gauss() * err, power: Math.min(1, Math.max(0.12, best.power * (1 + gauss() * D.power))) };
}

// Ball in hand: try spots and keep the one with the best available shot.
export function planPlacement(sim, ctx, kitchen, difficulty = 'hard') {
  const D = level(difficulty);
  const targets = targetsFor(ctx.game, onTableIds(sim), ctx.groups[ctx.current]);
  let best = null, bestScore = -Infinity;
  for (let i = 0, tries = 0; i < D.place && tries < 400; tries++) {
    const x = BR + 1 + Math.random() * (TW - 2 * BR - 2);
    const y = kitchen ? HEAD_Y + 1 + Math.random() * (TL - HEAD_Y - BR - 2) : BR + 1 + Math.random() * (TL - 2 * BR - 2);
    if (!sim.free(x, y, 0)) continue;
    i++;
    const shots = geometricShots(sim, targets, x, y);
    const sc = shots.length ? shots[0].score + Math.min(3, shots.length) * 3 : -100;
    if (sc > bestScore) { bestScore = sc; best = { x, y }; }
  }
  return best || { x: TW / 2, y: kitchen ? (HEAD_Y + TL) / 2 : FOOT_Y + 40 };
}

export { groupOf };
