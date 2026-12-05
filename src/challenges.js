// Trick shot challenges. Table coordinates: play area 160 x 320, the
// player's end (head) at the bottom. Pockets sit at the corners and at the
// middle of the long rails.
//
// goal:
//   pot:      ids that must all be pocketed in the one shot
//   potAny:   [count, ids]: at least `count` of these must drop
//   firstHit: id the cue ball must hit first
//   bank:     id that must touch a cushion before dropping
//   kick:     cue ball must hit a cushion before any ball
//   cueZone:  [x0, y0, x1, y1] where the cue ball must stop
// The cue ball must never be pocketed.
// `solution` is a known working shot [angle, power, spinY] used by the tests.

export const CHALLENGES = [
  {
    id: 'straight', name: 'STRAIGHT IN', desc: 'POT THE 1',
    cue: [110, 110], balls: [[1, 55, 55]],
    goal: { pot: [1] },    solution: [225.0, 1, 0],

  },
  {
    id: 'cut', name: 'THIN CUT', desc: 'CUT THE 3 IN',
    cue: [92, 236], balls: [[3, 26, 70]],
    goal: { pot: [3] },    solution: [248.05, 0.9, 0],

  },
  {
    id: 'kick', name: 'KICK SHOT', desc: 'CUSHION FIRST, THEN HIT THE 4',
    cue: [80, 282], balls: [[4, 80, 70], [8, 80, 220], [10, 66, 214], [12, 94, 214], [11, 52, 208], [13, 108, 208]],
    goal: { firstHit: 4, kick: true },    solution: [231.35, 0.3, 0],

  },
  {
    id: 'side', name: 'SIDE DOOR', desc: 'POT THE 2 IN A SIDE POCKET',
    cue: [104, 246], balls: [[2, 24, 150]],
    goal: { pot: [2], side: true },    solution: [334.1, 0.7, 0],

  },
  {
    id: 'combo', name: 'COMBINATION', desc: 'HIT THE 1 TO POT THE 5',
    cue: [128, 118], balls: [[1, 74, 66], [5, 34, 32]],
    goal: { pot: [5], firstHit: 1 },    solution: [224.5, 0.6, -0.6],

  },
  {
    id: 'bank', name: 'BANK SHOT', desc: 'BANK THE 6 OFF A CUSHION',
    cue: [110, 260], balls: [[6, 130, 240]],
    goal: { pot: [6], bank: 6 },    solution: [316.45, 1, 0],

  },
  {
    id: 'draw', name: 'DRAW BACK', desc: 'POT THE 7, DRAW BACK PAST THE LINE',
    cue: [96, 96], balls: [[7, 44, 44]],
    goal: { pot: [7], cueZone: [0, 160, 160, 320] },    solution: [225.5, 0.7, 0.8],

  },
  {
    id: 'double', name: 'TWO IN ONE', desc: 'SINK TWO OF THE THREE IN ONE SHOT',
    cue: [80, 70], balls: [[2, 11, 11], [3, 149, 11], [5, 9, 148]],
    goal: { potAny: [2, [2, 3, 5]] },    solution: [217.1, 0.5, -0.6],

  },
];

export function checkGoal(ch, shot, sim) {
  const g = ch.goal;
  if (shot.pocketed.includes(0)) return { ok: false, why: 'SCRATCH' };
  if (g.firstHit && shot.firstHit !== g.firstHit) return { ok: false, why: shot.firstHit === null ? 'MISSED EVERYTHING' : 'WRONG BALL FIRST' };
  if (g.kick && !shot.cueRailsFirst) return { ok: false, why: 'NO CUSHION FIRST' };
  for (const id of g.pot || []) if (!shot.pocketed.includes(id)) return { ok: false, why: 'MISSED' };
  if (g.potAny) {
    const [n, ids] = g.potAny, got = ids.filter(id => shot.pocketed.includes(id)).length;
    if (got < n) return { ok: false, why: got ? `ONLY ${got} DOWN` : 'MISSED' };
  }
  if (g.side) for (const id of g.pot) { const b = sim.ball(id); if (b.pocket && !b.pocket.side) return { ok: false, why: 'WRONG POCKET' }; }
  if (g.bank && !shot.railBalls.includes(g.bank)) return { ok: false, why: 'NO BANK' };
  if (g.cueZone) {
    const c = sim.cue, [x0, y0, x1, y1] = g.cueZone;
    if (!(c.x >= x0 && c.x <= x1 && c.y >= y0 && c.y <= y1)) return { ok: false, why: 'CUE BALL SHORT' };
  }
  return { ok: true };
}

// Stars by number of attempts.
export const starsFor = attempts => (attempts <= 1 ? 3 : attempts <= 3 ? 2 : 1);
