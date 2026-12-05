// Simplified 8-ball rules (pure functions).

export const groupOf = id => (id === 0 ? 'cue' : id === 8 ? 'eight' : id < 8 ? 'solid' : 'stripe');
export const SOLIDS = [1, 2, 3, 4, 5, 6, 7];
export const STRIPES = [9, 10, 11, 12, 13, 14, 15];
export const groupIds = g => (g === 'solid' ? SOLIDS : STRIPES);
export const other = g => (g === 'solid' ? 'stripe' : 'solid');

// Balls a player may legally hit first.
export function legalTargets(onTable, group) {
  const ids = onTable.filter(id => id !== 0 && id !== 8);
  if (!group) return ids.length ? ids : [8];
  const mine = ids.filter(id => groupOf(id) === group);
  return mine.length ? mine : [8];
}

/**
 * ctx:  { groups: [g0, g1], current, breakShot, practice, onTable: ids before the shot }
 * shot: { firstHit, pocketed }
 * returns { foul, reason, keepTurn, winner, assign, respot8, scratch }
 */
export function evaluateShot(ctx, shot) {
  const { groups, current, breakShot, practice, onTable } = ctx;
  const opp = 1 - current;
  const scratch = shot.pocketed.includes(0);
  const balls = shot.pocketed.filter(id => id !== 0);
  const eight = balls.includes(8);
  let group = groups[current];
  const res = { foul: false, reason: '', keepTurn: false, winner: null, assign: null, respot8: false, scratch };

  const targets = legalTargets(onTable, group);
  const clearedBefore = targets.length === 1 && targets[0] === 8;

  if (shot.firstHit === null) { res.foul = true; res.reason = 'NO BALL HIT'; }
  else if (!breakShot && !targets.includes(shot.firstHit)) { res.foul = true; res.reason = 'WRONG BALL FIRST'; }
  if (scratch) { res.foul = true; res.reason = 'SCRATCH'; }

  if (eight) {
    if (breakShot) res.respot8 = true;
    else if (practice) {
      if (clearedBefore && !res.foul) { res.winner = current; return res; }
      res.respot8 = true;
    } else {
      res.winner = clearedBefore && !res.foul ? current : opp;
      if (res.winner === opp) res.reason = res.foul ? '8 BALL ON A FOUL' : '8 BALL TOO EARLY';
      return res;
    }
  }

  const nonEight = balls.filter(id => id !== 8);
  if (!group && !breakShot && !res.foul && nonEight.length && !practice) {
    group = groupOf(nonEight[0]);
    res.assign = group;
  }
  if (!res.foul) {
    if (practice) res.keepTurn = true;
    else if (!group) res.keepTurn = nonEight.length > 0;
    else res.keepTurn = nonEight.some(id => groupOf(id) === group);
  }
  if (practice) res.keepTurn = true;
  return res;
}

// ------------------------------------------------------------------ 9-ball
// Hit the lowest numbered ball first; pocketing the 9 on a legal shot wins
// (combinations count). A 9 pocketed on a foul is respotted.
export const lowestBall = onTable => {
  const ids = onTable.filter(id => id > 0);
  return ids.length ? Math.min(...ids) : null;
};

export function evaluate9(ctx, shot) {
  const { current, onTable } = ctx;
  const scratch = shot.pocketed.includes(0);
  const balls = shot.pocketed.filter(id => id !== 0);
  const lowest = lowestBall(onTable);
  const res = { foul: false, reason: '', keepTurn: false, winner: null, assign: null, respot9: false, scratch };
  if (shot.firstHit === null) { res.foul = true; res.reason = 'NO BALL HIT'; }
  else if (shot.firstHit !== lowest) { res.foul = true; res.reason = `HIT THE ${lowest} FIRST`; }
  if (scratch) { res.foul = true; res.reason = 'SCRATCH'; }
  if (balls.includes(9)) {
    if (!res.foul) { res.winner = current; return res; }
    res.respot9 = true;
  }
  res.keepTurn = !res.foul && balls.some(id => id !== 9);
  return res;
}

// ------------------------------------------------------- free (time attack)
// Any ball, any order. Only scratches and missing everything are fouls.
export function evaluateFree(ctx, shot) {
  const scratch = shot.pocketed.includes(0);
  const res = { foul: false, reason: '', keepTurn: true, winner: null, assign: null, scratch };
  if (shot.firstHit === null) { res.foul = true; res.reason = 'NO BALL HIT'; }
  if (scratch) { res.foul = true; res.reason = 'SCRATCH'; }
  const left = ctx.onTable.filter(id => id !== 0 && !shot.pocketed.includes(id));
  if (!left.length) res.winner = ctx.current;
  return res;
}

// Rules dispatch by game type: '8ball' (default), '9ball', 'free'.
export function evaluate(ctx, shot) {
  if (ctx.game === '9ball') return evaluate9(ctx, shot);
  if (ctx.game === 'free') return evaluateFree(ctx, shot);
  return evaluateShot(ctx, shot);
}

// Balls the player may legally hit first.
export function targetsFor(game, onTable, group) {
  if (game === '9ball') { const l = lowestBall(onTable); return l === null ? [] : [l]; }
  if (game === 'free') return onTable.filter(id => id !== 0);
  return legalTargets(onTable, group);
}
