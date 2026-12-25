import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Sim, Ball, STEP, rackBalls } from '../src/physics.js';
import { TW, TL, BR, pockets } from '../src/table.js';
import { evaluateShot, legalTargets } from '../src/rules.js';
import { planShot } from '../src/ai.js';
import { APP_VERSION, versionLabel } from '../src/config.js';

const run = (s, max = 20) => { for (let t = 0; t < max && s.moving(); t += STEP) s.step(STEP); };
const seeded = (seed = 1) => () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

test('title screen version matches package.json and shows the build number', () => {
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  assert.equal(APP_VERSION, pkg.version);
  assert.equal(versionLabel('1.2.3', ''), 'V1.2.3');
  assert.equal(versionLabel('1.2.3', '54'), 'V1.2.3 (54)');
});

test('rack has 16 balls, no overlaps, 8 in the middle', () => {
  const s = new Sim(); rackBalls(s, seeded(3));
  assert.equal(s.balls.length, 16);
  for (const a of s.balls) for (const b of s.balls)
    if (a !== b) assert.ok(Math.hypot(a.x - b.x, a.y - b.y) >= 2 * BR);
  const eight = s.ball(8), apex = s.balls[1];
  assert.ok(Math.abs(eight.x - TW / 2) < 0.01 && eight.y < apex.y);
});

test('straight shot into a corner pocket', () => {
  const s = new Sim();
  s.balls = [new Ball(0, 40, 40), new Ball(1, 20, 20)];
  s.shoot(Math.atan2(-20, -20), 0.4);
  run(s);
  assert.equal(s.shot.firstHit, 1);
  assert.ok(s.shot.pocketed.includes(1));
  assert.equal(s.ball(1).state, 'off');
});

test('balls stay on the table and stop after a break', () => {
  const s = new Sim(); rackBalls(s, seeded(7));
  s.shoot(-Math.PI / 2, 1);
  run(s, 30);
  assert.equal(s.moving(), false);
  for (const b of s.balls) if (b.state === 'table') {
    assert.ok(b.x >= BR - 0.5 && b.x <= TW - BR + 0.5 && b.y >= BR - 0.5 && b.y <= TL - BR + 0.5, `ball ${b.id} at ${b.x},${b.y}`);
  }
});

test('energy is lost on cushion bounce', () => {
  const s = new Sim(); s.balls = [new Ball(0, TW / 2, TL / 4)];
  s.shoot(0, 0.5);
  let maxBack = 0;
  for (let t = 0; t < 3; t += STEP) { s.step(STEP); if (s.cue.vx < 0) maxBack = Math.max(maxBack, -s.cue.vx); }
  assert.ok(maxBack > 0 && maxBack < 500 * 0.8);
});

test('rules: scratch is a foul and passes turn', () => {
  const r = evaluateShot({ groups: [null, null], current: 0, breakShot: false, practice: false, onTable: [0, 1, 9, 8] },
    { firstHit: 1, pocketed: [0] });
  assert.ok(r.foul && r.scratch && !r.keepTurn);
});

test('rules: group assignment and keep turn', () => {
  const r = evaluateShot({ groups: [null, null], current: 1, breakShot: false, practice: false, onTable: [0, 3, 9, 8] },
    { firstHit: 3, pocketed: [3] });
  assert.equal(r.assign, 'solid'); assert.ok(r.keepTurn && !r.foul);
});

test('rules: wrong group first is a foul', () => {
  const r = evaluateShot({ groups: ['solid', 'stripe'], current: 0, breakShot: false, practice: false, onTable: [0, 3, 9, 8] },
    { firstHit: 9, pocketed: [3] });
  assert.ok(r.foul); assert.equal(r.reason, 'WRONG BALL FIRST');
});

test('rules: 8 ball early loses, 8 after clearing wins', () => {
  const early = evaluateShot({ groups: ['solid', 'stripe'], current: 0, breakShot: false, practice: false, onTable: [0, 3, 8] },
    { firstHit: 3, pocketed: [8] });
  assert.equal(early.winner, 1);
  const win = evaluateShot({ groups: ['solid', 'stripe'], current: 0, breakShot: false, practice: false, onTable: [0, 9, 8] },
    { firstHit: 8, pocketed: [8] });
  assert.equal(win.winner, 0);
  const scratchWin = evaluateShot({ groups: ['solid', 'stripe'], current: 0, breakShot: false, practice: false, onTable: [0, 9, 8] },
    { firstHit: 8, pocketed: [8, 0] });
  assert.equal(scratchWin.winner, 1);
});

test('rules: 8 on the break is respotted', () => {
  const r = evaluateShot({ groups: [null, null], current: 0, breakShot: true, practice: false, onTable: [0, 1, 8, 9] },
    { firstHit: 1, pocketed: [8, 1] });
  assert.ok(r.respot8 && r.winner === null && r.keepTurn);
});

test('legal targets', () => {
  assert.deepEqual(legalTargets([0, 1, 9, 8], 'solid'), [1]);
  assert.deepEqual(legalTargets([0, 9, 8], 'solid'), [8]);
});

test('AI pots an easy ball', () => {
  let pots = 0;
  for (let k = 0; k < 6; k++) {
    const s = new Sim();
    s.balls = [new Ball(0, 80, 200), new Ball(2, 60 + k * 8, 120), new Ball(8, 140, 300)];
    const ctx = { groups: ['solid', 'stripe'], current: 0, breakShot: false, practice: false, onTable: [0, 2, 8] };
    const plan = planShot(s, ctx);
    s.resetShot(); s.shoot(plan.angle, plan.power, plan.spinX, plan.spinY); run(s);
    if (s.shot.pocketed.includes(2) && !s.shot.pocketed.includes(0)) pots++;
  }
  assert.ok(pots >= 4, `AI potted ${pots}/6`);
});

test('pockets are reachable from the table', () => {
  for (const p of pockets) {
    const s = new Sim(); s.balls = [new Ball(0, TW / 2, TL / 2)];
    s.shoot(Math.atan2(p.ay - TL / 2, p.ax - TW / 2), 0.6);
    run(s);
    assert.ok(s.shot.pocketed.includes(0), `pocket at ${p.x},${p.y}`);
  }
});

test('CPU difficulty levels are ordered: easy < medium < hard', () => {
  const rate = d => {
    let pots = 0;
    for (let k = 0; k < 40; k++) {
      const s = new Sim();
      // simple layouts: one object ball with a clear shot, cue below it
      const x = 30 + (k * 37) % 100, y = 60 + (k * 53) % 120;
      s.balls = [new Ball(0, 80, 250), new Ball(2, x, y), new Ball(8, 150, 310)];
      const ctx = { groups: ['solid', 'stripe'], current: 0, breakShot: false, practice: false, onTable: [0, 2, 8] };
      const plan = planShot(s, ctx, d);
      s.resetShot(); s.shoot(plan.angle, plan.power, plan.spinX, plan.spinY); run(s);
      if (s.shot.pocketed.includes(2) && !s.shot.pocketed.includes(0)) pots++;
    }
    return pots;
  };
  // the AI's mistakes are random: seed them so the test is repeatable
  const real = Math.random;
  let seed = 12345;
  Math.random = () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t ^= t + Math.imul(t ^ (t >>> 7), 61 | t); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  try {
    const e = rate('easy'), m = rate('medium'), h = rate('hard');
    assert.ok(e < m && m < h, `easy ${e}, medium ${m}, hard ${h} (out of 40)`);
  } finally { Math.random = real; }
});

import { CHALLENGES, SETS, checkGoal, starsFor, setOf, setStart, setOpen } from '../src/challenges.js';
import { setLayout, rackNine, snapshot, applySnapshot } from '../src/physics.js';
import { evaluate9, evaluateFree, targetsFor } from '../src/rules.js';

const playTrick = (ch, deg, power, spinY) => {
  const s = new Sim(); setLayout(s, ch.cue, ch.balls, () => 0.5);
  s.resetShot(); s.shoot(deg * Math.PI / 180, power, 0, spinY); run(s);
  return checkGoal(ch, s.shot, s);
};
test('every trick shot is solvable, with a fair window around the solution', () => {
  for (const ch of CHALLENGES) {
    const [deg, pw, sy] = ch.solution;
    for (const [da, dp] of [[0, 0], [-0.1, 0], [0.1, 0], [0, -0.03], [0, 0.03]]) // degrees and power either side
      assert.ok(playTrick(ch, deg + da, Math.min(1, pw + dp), sy).ok, `${ch.id} at ${deg + da}deg, power ${pw + dp}`);
  }
});

test('trick shot layouts: unique ids, balls on the table and not overlapping', () => {
  assert.equal(new Set(CHALLENGES.map(c => c.id)).size, CHALLENGES.length);
  for (const ch of CHALLENGES) {
    const all = [[0, ...ch.cue], ...ch.balls];
    all.forEach(([id, x, y], i) => {
      assert.ok(x >= 5 && x <= 155 && y >= 5 && y <= 315, `${ch.id}: ball ${id} is off the table`);
      for (const [q, u, v] of all.slice(0, i)) assert.ok(Math.hypot(x - u, y - v) >= 10, `${ch.id}: ${q} and ${id} overlap`);
    });
  }
});

test('trick shot sets open with stars, and old saves keep what they had cleared', () => {
  assert.equal(SETS.reduce((a, s) => a + s.size, 0), CHALLENGES.length);
  assert.deepEqual([0, 5, 6, 11, 12, 17].map(setOf), [0, 0, 1, 1, 2, 2]);
  assert.deepEqual([0, 1, 2].map(setStart), [0, 6, 12]);
  assert.deepEqual([0, 1, 2].map(k => setOpen(k, {})), [true, false, false]);
  assert.equal(setOpen(1, { straight: 3, cut: 3, side: 2 }), true);
  assert.equal(setOpen(1, { straight: 1, cut: 1, kick: 1 }), true); // KICK SHOT was the third shot before
  // each set can be opened from the ones before it
  SETS.forEach((s, k) => assert.ok(s.stars <= setStart(k) * 2, s.name));
  assert.deepEqual([1, 2, 3, 4].map(n => starsFor(n)), [3, 2, 2, 1]);
  assert.equal(starsFor(1, true), 1);
});

test('trick shot goals: cushions first, last ball, gate left alone', () => {
  const by = id => CHALLENGES.find(c => c.id === id);
  const s = ch => { const q = new Sim(); setLayout(q, ch.cue, ch.balls); return q; };
  const shot = o => ({ pocketed: [], firstHit: null, railBalls: [], cueRailsFirst: 0, ...o });
  assert.equal(checkGoal(by('rails'), shot({ pocketed: [9], cueRailsFirst: 2 }), s(by('rails'))).ok, false);
  assert.equal(checkGoal(by('rails'), shot({ pocketed: [9], cueRailsFirst: 3 }), s(by('rails'))).ok, true);
  assert.equal(checkGoal(by('last8'), shot({ pocketed: [8, 1] }), s(by('last8'))).ok, false);
  assert.equal(checkGoal(by('last8'), shot({ pocketed: [1, 8] }), s(by('last8'))).ok, true);
  const g = s(by('gate'));
  assert.equal(checkGoal(by('gate'), shot({ pocketed: [9] }), g).ok, true);
  g.ball(10).x += 1;
  assert.equal(checkGoal(by('gate'), shot({ pocketed: [9] }), g).ok, false);
  assert.equal(checkGoal(by('finale'), shot({ pocketed: [1, 2, 3, 4, 5] }), s(by('finale'))).why, '5 OF 6 DOWN');
});

test('trick shot goals reject wrong outcomes', () => {
  const ch = CHALLENGES.find(c => c.id === 'combo');
  const s = new Sim(); setLayout(s, ch.cue, ch.balls);
  assert.equal(checkGoal(ch, { pocketed: [5], firstHit: 5, railBalls: [], cueRailsFirst: 0 }, s).ok, false);
  assert.equal(checkGoal(ch, { pocketed: [5, 0], firstHit: 1, railBalls: [], cueRailsFirst: 0 }, s).ok, false);
  assert.equal(checkGoal(ch, { pocketed: [5], firstHit: 1, railBalls: [], cueRailsFirst: 0 }, s).ok, true);
});

test('9-ball: rack, lowest ball first, 9 wins, 9 on a foul is respotted', () => {
  const s = new Sim(); rackNine(s, seeded(2));
  assert.equal(s.balls.length, 10);
  assert.equal(s.ball(1).y > s.ball(9).y, true);           // 1 at the apex (nearest the breaker)
  const on = [0, 1, 2, 3, 9];
  assert.deepEqual(targetsFor('9ball', on), [1]);
  assert.equal(evaluate9({ current: 0, onTable: on }, { firstHit: 2, pocketed: [] }).foul, true);
  assert.equal(evaluate9({ current: 0, onTable: on }, { firstHit: 1, pocketed: [9] }).winner, 0);   // combo on the 9
  const f = evaluate9({ current: 1, onTable: on }, { firstHit: 3, pocketed: [9] });
  assert.ok(f.foul && f.respot9 && f.winner === null);
  assert.ok(evaluate9({ current: 0, onTable: on }, { firstHit: 1, pocketed: [2] }).keepTurn);
});

test('free rules (time attack): only scratches foul, empty table wins', () => {
  assert.equal(evaluateFree({ current: 0, onTable: [0, 5, 8] }, { firstHit: 8, pocketed: [8] }).foul, false);
  assert.equal(evaluateFree({ current: 0, onTable: [0, 5] }, { firstHit: 5, pocketed: [5] }).winner, 0);
  assert.equal(evaluateFree({ current: 0, onTable: [0, 5] }, { firstHit: 5, pocketed: [0] }).foul, true);
});

test('AI plays 9-ball legally (hits the lowest ball)', () => {
  let legal = 0;
  for (let k = 0; k < 8; k++) {
    const s = new Sim(); s.balls = [new Ball(0, 80, 260), new Ball(3, 40 + k * 10, 120), new Ball(5, 120, 80), new Ball(9, 60, 40)];
    const ctx = { game: '9ball', groups: [null, null], current: 0, breakShot: false, onTable: [0, 3, 5, 9] };
    const plan = planShot(s, ctx, 'medium');
    s.resetShot(); s.shoot(plan.angle, plan.power, plan.spinX, plan.spinY); run(s);
    if (s.shot.firstHit === 3) legal++;
  }
  assert.ok(legal >= 7, `legal first hits ${legal}/8`);
});

test('online: both phones simulate the same break from the racker\'s snapshot', () => {
  const host = new Sim(), guest = new Sim();
  rackBalls(host); rackBalls(guest); // each phone racks its own random order first
  const snap = snapshot(host);
  applySnapshot(host, snap); applySnapshot(guest, snap);
  for (const s of [host, guest]) {
    s.resetShot(); s.shoot(-Math.PI / 2 + 0.01, 1);
    for (let i = 0; i < 4000 && s.moving(); i++) s.step(STEP);
  }
  assert.equal(guest.cue.id, 0);
  assert.deepEqual(snapshot(guest), snapshot(host));
});
