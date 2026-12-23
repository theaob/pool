// Trick shot challenges. Table coordinates: play area 160 x 320, the
// player's end (head) at the bottom. Pockets sit at the corners and at the
// middle of the long rails.
//
// goal:
//   pot:      ids that must all be pocketed in the one shot
//   potAny:   [count, ids]: at least `count` of these must drop
//   firstHit: id the cue ball must hit first
//   bank:     id that must touch a cushion before dropping
//   last:     id that must be the last ball to drop
//   kick:     cue ball must hit a cushion before any ball
//   rails:    cue ball must hit at least this many cushions before any ball
//   still:    ids that must not be moved
//   cueZone:  [x0, y0, x1, y1] where the cue ball must stop
// The cue ball must never be pocketed.
// `solution` is a known working shot [angle, power, spinY]: SHOW ME plays it, and
// the tests check it has some room for error. Changing the physics or a layout
// means finding the solutions again.
//
// Ids are the keys of the saved stars: never rename one.

// Each set opens at a number of stars earned in total.
export const SETS = [
  { name: 'BASICS', stars: 0, size: 6 },
  { name: 'SKILLS', stars: 8, size: 6 },
  { name: 'SHOWTIME', stars: 20, size: 6 },
];

export const CHALLENGES = [
  // ---- BASICS
  {
    id: 'straight', name: 'STRAIGHT IN', desc: 'POT THE 1',
    cue: [110, 110], balls: [[1, 55, 55]],
    goal: { pot: [1] }, solution: [225.0, 1, 0],
  },
  {
    id: 'cut', name: 'THIN CUT', desc: 'CUT THE 3 IN',
    cue: [92, 236], balls: [[3, 26, 70]],
    goal: { pot: [3] }, solution: [248.05, 0.9, 0],
  },
  {
    id: 'side', name: 'SIDE DOOR', desc: 'POT THE 2 IN A SIDE POCKET',
    cue: [104, 246], balls: [[2, 24, 150]],
    goal: { pot: [2], side: true }, solution: [334.1, 0.7, 0],
  },
  {
    id: 'combo', name: 'COMBINATION', desc: 'HIT THE 1 TO POT THE 5',
    cue: [128, 118], balls: [[1, 74, 66], [5, 34, 32]],
    goal: { pot: [5], firstHit: 1 }, solution: [224.5, 0.6, -0.6],
  },
  {
    id: 'follow', name: 'FOLLOW ON', desc: 'POT THE 1, ROLL ON INTO THE BOX',
    cue: [91.5, 171], balls: [[1, 42, 118]],
    goal: { pot: [1], cueZone: [0, 0, 160, 50] }, solution: [-136.89, 0.79, -0.8],
  },
  {
    id: 'draw', name: 'DRAW BACK', desc: 'POT THE 7, SPIN BACK INTO THE BOX',
    cue: [96, 96], balls: [[7, 44, 44]],
    goal: { pot: [7], cueZone: [0, 160, 160, 320] }, solution: [225.5, 0.7, 0.8],
  },
  // ---- SKILLS
  {
    id: 'kick', name: 'KICK SHOT', desc: 'CUSHION FIRST, THEN HIT THE 4',
    cue: [80, 282], balls: [[4, 80, 70], [8, 80, 220], [10, 66, 214], [12, 94, 214], [11, 52, 208], [13, 108, 208]],
    goal: { firstHit: 4, kick: true }, solution: [231.35, 0.64, 0],
  },
  {
    id: 'bank', name: 'BANK SHOT', desc: 'BANK THE 6 OFF A CUSHION',
    cue: [110, 260], balls: [[6, 130, 240]],
    goal: { pot: [6], bank: 6 }, solution: [316.45, 1, 0],
  },
  {
    id: 'split', name: 'THE SPLIT', desc: 'ONE HIT, TWO BALLS, TWO POCKETS',
    cue: [80, 215], balls: [[2, 74.85, 124], [3, 85.15, 124]],
    goal: { pot: [2, 3] }, solution: [-90.05, 0.73, 0],
  },
  {
    id: 'gate', name: 'THE GATE', desc: 'POT THE 9, LEAVE THE GATE ALONE',
    cue: [98.5, 267], balls: [[9, 151, 9], [10, 137.6, 135.2], [11, 114, 130.4]],
    goal: { pot: [9], still: [10, 11] }, solution: [-78.52, 0.64, 0],
  },
  {
    id: 'carom', name: 'RICOCHET', desc: 'GLANCE OFF THE 1 TO POT THE 9',
    cue: [110, 223], balls: [[1, 64, 129.5], [9, 151, 9]],
    goal: { firstHit: 1, pot: [9] }, solution: [-113.25, 0.72, 0],
  },
  {
    id: 'double', name: 'TWO IN ONE', desc: 'SINK TWO OF THE THREE IN ONE SHOT',
    cue: [80, 70], balls: [[2, 11, 11], [3, 149, 11], [5, 9, 148]],
    goal: { potAny: [2, [2, 3, 5]] }, solution: [217.1, 0.5, -0.6],
  },
  // ---- SHOWTIME
  {
    id: 'domino', name: 'DOMINO', desc: 'HIT THE 1, SINK THE 5 AT THE END',
    cue: [136.5, 282.5], balls: [[1, 96.5, 126], [2, 90.2, 118.1], [3, 83.1, 110.9], [4, 77.4, 102.6], [5, 71.6, 94.3]],
    goal: { firstHit: 1, pot: [5] }, solution: [-104.2, 0.66, 0],
  },
  {
    id: 'rails', name: 'ROUND THE HOUSES', desc: 'THREE CUSHIONS FIRST, THEN POT THE 9',
    cue: [105.5, 280.5], balls: [[9, 9, 9], [8, 80, 186.5]],
    goal: { pot: [9], rails: 3 }, solution: [58.63, 0.74, 0],
  },
  {
    id: 'last8', name: 'EIGHT LAST', desc: 'POT THE 1, THEN THE 8, IN ONE SHOT',
    cue: [43.5, 217.5], balls: [[1, 114, 166], [8, 151, 9]],
    goal: { pot: [1, 8], last: 8 }, solution: [-39.58, 0.7, -0.6],
  },
  {
    id: 'trio', name: 'HAT TRICK', desc: 'SINK ALL THREE IN ONE SHOT',
    cue: [132.5, 282], balls: [[1, 67.7, 162.3], [2, 76.3, 167.7], [8, 151, 9]],
    goal: { pot: [1, 2, 8] }, solution: [-117.68, 0.91, 0],
  },
  {
    id: 'butterfly', name: 'BUTTERFLY', desc: 'SINK ALL FIVE IN ONE SHOT',
    cue: [80, 240], balls: [[8, 80, 132], [1, 71.8, 126.1], [2, 88.2, 126.1], [3, 62.7, 130.4], [4, 97.3, 130.4]],
    goal: { pot: [1, 2, 3, 4, 8] }, solution: [-90.33, 0.84, 0],
  },
  {
    id: 'finale', name: 'GRAND FINALE', desc: 'SINK 1 TO 6: A BALL IN EVERY POCKET',
    cue: [80, 209.5], balls: [[8, 80, 143.2], [1, 73, 135.9], [2, 87, 135.9], [3, 69, 126.6], [4, 91, 126.6], [5, 9, 9], [6, 151, 9]],
    goal: { pot: [1, 2, 3, 4, 5, 6] }, solution: [-90, 0.93, 0.54],
  },
];

export function checkGoal(ch, shot, sim) {
  const g = ch.goal;
  if (shot.pocketed.includes(0)) return { ok: false, why: 'SCRATCH' };
  if (g.firstHit && shot.firstHit !== g.firstHit) return { ok: false, why: shot.firstHit === null ? 'MISSED EVERYTHING' : 'WRONG BALL FIRST' };
  if (g.kick && !shot.cueRailsFirst) return { ok: false, why: 'NO CUSHION FIRST' };
  if (g.rails && shot.cueRailsFirst < g.rails) return { ok: false, why: `ONLY ${shot.cueRailsFirst} CUSHION${shot.cueRailsFirst === 1 ? '' : 'S'}` };
  for (const id of g.still || []) {
    const b = sim.ball(id), [, x, y] = ch.balls.find(q => q[0] === id);
    if (b.state !== 'table' || Math.hypot(b.x - x, b.y - y) > 0.01) return { ok: false, why: 'TOUCHED THE GATE' };
  }
  if (g.pot) {
    const got = g.pot.filter(id => shot.pocketed.includes(id)).length;
    if (got < g.pot.length) return { ok: false, why: got ? `${got} OF ${g.pot.length} DOWN` : 'MISSED' };
  }
  if (g.last && shot.pocketed[shot.pocketed.length - 1] !== g.last) return { ok: false, why: `THE ${g.last} WENT TOO SOON` };
  if (g.potAny) {
    const [n, ids] = g.potAny, got = ids.filter(id => shot.pocketed.includes(id)).length;
    if (got < n) return { ok: false, why: got ? `ONLY ${got} DOWN` : 'MISSED' };
  }
  if (g.side) for (const id of g.pot) { const b = sim.ball(id); if (b.pocket && !b.pocket.side) return { ok: false, why: 'WRONG POCKET' }; }
  if (g.bank && !shot.railBalls.includes(g.bank)) return { ok: false, why: 'NO BANK' };
  if (g.cueZone) {
    const c = sim.cue, [x0, y0, x1, y1] = g.cueZone;
    if (!(c.x >= x0 && c.x <= x1 && c.y >= y0 && c.y <= y1)) return { ok: false, why: 'CUE BALL MISSED THE BOX' };
  }
  return { ok: true };
}

// Stars by number of attempts; one star if the player asked to be shown the shot.
export const starsFor = (attempts, shown = false) => (shown ? 1 : attempts <= 1 ? 3 : attempts <= 3 ? 2 : 1);

// How many balls the goal wants down, and how many of them are (null: no pots needed).
export function progress(ch, shot) {
  const [n, ids] = ch.goal.potAny || [ch.goal.pot?.length, ch.goal.pot];
  return ids ? { got: Math.min(n, ids.filter(id => shot.pocketed.includes(id)).length), need: n } : null;
}

export const setOf = i => { let k = 0; while (i >= SETS[k].size) i -= SETS[k++].size; return k; };
export const setStart = k => SETS.slice(0, k).reduce((a, s) => a + s.size, 0);
// Open with enough stars, or if a shot in it was already cleared (saves from
// before there were sets).
export function setOpen(k, stars) {
  const total = Object.values(stars).reduce((a, b) => a + b, 0), from = setStart(k);
  return total >= SETS[k].stars || CHALLENGES.slice(from, from + SETS[k].size).some(c => stars[c.id]);
}
