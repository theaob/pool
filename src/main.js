import { FB, rgb, blend, drawText, drawTextC, textWidth, setFont, fontHeight } from './render.js';
import { C, BALL_TONES } from './palette.js';
import { TW, TL, BR, RAIL, HEAD_Y, FOOT_Y, pockets, segments, renderTable } from './table.js';
import { Sim, STEP, rackBalls, rackNine, setLayout, snapshot, applySnapshot } from './physics.js';
import { evaluate, targetsFor, groupIds, other, lowestBall } from './rules.js';
import { planShot, planPlacement, DIFFICULTY } from './ai.js';
import { drawBall, drawShadow, drawCue, drawChalk, tipColor, chalkDust, setChalkTones } from './draw.js';
import { drawLogo } from './logo.js';
import { initAudio, sfx, setMuted, isMuted } from './audio.js';
import { save, persist, addCoins } from './store.js';
import { CHALLENGES, SETS, checkGoal, starsFor, progress, setOf, setStart, setOpen } from './challenges.js';
import { ITEMS, CATEGORIES, owns, useItem, checkUnlocks, applyEquipped, cueStyle, CLASSIC_BALLS } from './items.js';
import { versionLabel } from './config.js';
import { Net, serverUrl, inviteLink } from './net.js';
import { drawBallIcon } from './draw.js';

const BASE_W = 216, MIN_H = 444, MAX_H = 640, HUD_T = 26, HUD_B = 62;
let W = BASE_W;
let CW, CH, OX = 0, OY = 0; // canvas size and where the game sits in it (game pixels)
const canvas = document.getElementById('game');
const ctx2d = canvas.getContext('2d');
let H, fb, img, tableLayer, mat, noMat, TX, TY, UI;

// Safe area (in CSS px) that must stay clear of the camera cutout / notch.
// Browsers report it via env(safe-area-inset-*); the Android app reports
// the display cutout itself, because WebView may not.
function safeInsets() {
  const cs = getComputedStyle(document.getElementById('safe-probe'));
  const ins = { top: parseFloat(cs.paddingTop) || 0, right: parseFloat(cs.paddingRight) || 0,
    bottom: parseFloat(cs.paddingBottom) || 0, left: parseFloat(cs.paddingLeft) || 0 };
  try {
    const n = window.PixelPoolNative && JSON.parse(window.PixelPoolNative.safeInsets());
    if (n) for (const k in ins) ins[k] = Math.max(ins[k], +n[k] || 0);
  } catch (e) { /* not in the app */ }
  return ins;
}

// The canvas covers the whole screen. The game area is sized to the screen's
// shape (216 px wide, taller on taller phones; wider on wide screens) and kept
// clear of the camera cutout; the strips around it continue the HUD colour.
function layout() {
  const ins = safeInsets();
  document.body.style.padding = '0';
  const vw = Math.max(1, innerWidth), vh = Math.max(1, innerHeight);
  const availW = Math.max(1, vw - ins.left - ins.right), availH = Math.max(1, vh - ins.top - ins.bottom);
  let s = availW / BASE_W; // CSS px per game pixel
  W = BASE_W; H = Math.round(availH / s);
  if (H < MIN_H) { H = MIN_H; s = availH / MIN_H; W = Math.max(BASE_W, Math.floor(availW / s)); }
  if (H > MAX_H) H = MAX_H; // extremely tall screens: centre it
  CW = Math.max(W, Math.round(vw / s)); CH = Math.max(H, Math.round(vh / s));
  OX = Math.min(CW - W, Math.max(0, Math.round(ins.left / s + (availW / s - W) / 2)));
  OY = Math.min(CH - H, Math.max(0, Math.round(ins.top / s + (availH / s - H) / 2)));
  canvas.width = CW; canvas.height = CH;
  canvas.style.width = vw + 'px'; canvas.style.height = vh + 'px';
  BX = Math.floor(W / 2) - 55;
  fb = new FB(W, H);
  img = new ImageData(fb.u8, W, H);
  mat = new Uint8Array(W * H);
  noMat = new Uint8Array(W * H);
  TX = Math.round((W - TW) / 2);
  TY = HUD_T + Math.floor((H - HUD_T - HUD_B - (TL + 2 * RAIL)) / 2) + RAIL;
  rebuildTable();
  const by = H - HUD_B, ux = Math.floor((W - BASE_W) / 2); // controls stay centred on wide screens
  UI = {
    spin: { cx: ux + 21, cy: by + 36, r: 13 },
    chalk: { x: ux + 39, y: by + 22, w: 23, h: 26 },
    power: { x: ux + 66, y: by + 22, w: 101, h: 26 },
    wheel: { x: ux + 172, y: by + 22, w: 38, h: 26 },
    menu: { x: W / 2 - 8, y: 5, w: 16, h: 14 },
  };
}

// Equipped cloth / balls / chalk are palette swaps: re-render the table layer.
function rebuildTable() {
  applyEquipped();
  renderTable(fb, TX, TY, mat);
  tableLayer = fb.u32.slice();
}

// ------------------------------------------------------------------ state
const sim = new Sim();
const G = {
  scene: 'title', mode: 'cpu', game: '8ball', players: [], current: 0,
  breakShot: true, ballInHand: false, kitchen: false,
  phase: 'aim', aim: -Math.PI / 2, power: 0, spinX: 0, spinY: 0,
  strikeT: 0, shotCtx: null, cpu: null, toasts: [], paused: false,
  winner: null, overReason: '', overT: 0, wheel: 0, time: 0, acc: 0,
  demoT: 0, demoCtx: null, menu: 'main', difficulty: loadDifficulty(),
  chalkT: 0, chalkReturn: 'aim', dust: [],
  clock: 0, clockOn: false, reward: null,            // time attack, end-of-game rewards
  trick: null,                                         // see startTrick
  trickSet: 0,                                         // trick shot menu tab
  locker: 'cue',                                       // locker tab
  online: null,                                        // see ONLINE below
  keypad: '',
};
function loadDifficulty() {
  try { const d = localStorage.getItem('pixelpool.difficulty'); if (DIFFICULTY[d]) return d; } catch (e) { /* no storage */ }
  return 'medium';
}
function setDifficulty(d) {
  G.difficulty = d;
  try { localStorage.setItem('pixelpool.difficulty', d); } catch (e) { /* no storage */ }
}
const practice = () => G.mode === 'practice';
const solo = () => G.mode === 'practice' || G.mode === 'time' || G.mode === 'trick';
const online = () => G.mode === 'online';
const onTableIds = () => sim.balls.filter(b => b.state === 'table').map(b => b.id);
const ctxFor = () => ({
  game: G.game,
  groups: [G.players[0]?.group || null, G.players[1]?.group || null],
  current: G.current, breakShot: G.breakShot, practice: practice(), onTable: onTableIds(),
});
const localTurn = () => { const p = G.players[G.current]; return p && !p.cpu && !p.remote; };
function toast(text, color = C.text, dur = 1.6, big = false) {
  G.toasts.push({ text, color, t: 0, dur, big });
  if (G.toasts.length > 3) G.toasts.shift();
}
const GAME_NAME = { '8ball': '8-BALL', '9ball': '9-BALL', free: 'TIME ATTACK' };
const CPU_CUE = { easy: 'classic', medium: 'ebony', hard: 'gold' };

function rack(game) {
  if (game === '9ball') rackNine(sim); else rackBalls(sim);
}

function resetCommon() {
  G.scene = 'game'; G.current = 0; G.breakShot = true; G.ballInHand = true; G.kitchen = true;
  G.winner = null; G.paused = false; G.toasts = []; G.acc = 0; G.reward = null; G.overReason = '';
  G.clock = 0; G.clockOn = false; G.trick = null; G.menu = 'main'; G.handoff = false;
  for (const p of G.players) p.chalk = 1;
}

// mode: 'cpu' | '2p' | 'practice' | 'time';  game: '8ball' | '9ball' | 'free'
function newGame(mode, game = G.game) {
  if (mode === 'time') game = 'free';
  if (mode === 'practice') game = '8ball';
  G.mode = mode; G.game = game;
  const mine = save.equip.cue;
  G.players = mode === 'cpu'
    ? [{ name: 'YOU', cue: mine }, { name: 'CPU', cpu: true, tag: DIFFICULTY[G.difficulty].label, cue: CPU_CUE[G.difficulty] }]
    : mode === '2p'
      ? [{ name: 'P1', cue: mine }, { name: 'P2', cue: mine }]
      : [{ name: 'YOU', cue: mine }];
  for (const p of G.players) p.group = null;
  rack(game);
  resetCommon();
  toast(mode === 'time' ? 'CLEAR THE TABLE FAST!' : 'BREAK!', C.gold);
  startTurn();
}

// --------------------------------------------------------- trick shots
const SHOW_AFTER = 2; // misses before SHOW ME can be used
const totalStars = () => Object.values(save.stats.stars).reduce((a, b) => a + b, 0);
const openSet = k => setOpen(k, save.stats.stars);
function startTrick(i) {
  G.mode = 'trick'; G.game = 'free'; G.trickSet = setOf(i);
  G.players = [{ name: 'YOU', cue: save.equip.cue, group: null }];
  resetCommon();
  G.trick = {
    i, attempts: 0, resetT: 0, why: '',
    last: null,            // the last try { aim, power, spinX, spinY }, to adjust from
    demo: false,           // SHOW ME is playing
    shown: false,          // it was used: this run earns one star at most
    pops: [],              // rings where balls dropped { x, y, t }
  };
  setupTrick();
}
function setupTrick() {
  const T = G.trick, ch = CHALLENGES[T.i];
  dropPointers();
  setLayout(sim, ch.cue, ch.balls);
  sim.resetShot();
  G.breakShot = false; G.ballInHand = false; G.kitchen = false; T.demo = false;
  if (T.last) { G.aim = T.last.aim; G.spinX = T.last.spinX; G.spinY = T.last.spinY; }
  else {
    // roughly at the first ball; only the opening shot is lined up already
    const t = sim.ball(ch.goal.firstHit || ch.balls[0][0]);
    G.aim = Math.atan2(t.y - sim.cue.y, t.x - sim.cue.x) + (T.i ? 0.15 : 0);
    G.spinX = 0; G.spinY = 0;
  }
  G.power = 0; G.phase = 'aim';
}
const canShow = () => G.trick.attempts >= SHOW_AFTER || !!save.stats.stars[CHALLENGES[G.trick.i].id];
// SHOW ME: plays the known solution the way the CPU plays its shots.
function showTrick() {
  const T = G.trick;
  if (!canShow()) { toast(`MISS ${SHOW_AFTER - T.attempts} MORE TO SEE IT`, C.dim); return; }
  const [deg, power, spinY] = CHALLENGES[T.i].solution;
  dropPointers();
  T.last = { power: 0, ...T.last, aim: G.aim, spinX: G.spinX, spinY: G.spinY }; // give the player's aim back afterwards
  T.demo = T.shown = true;
  G.phase = 'cpu';
  G.cpu = { stage: 'aim', t: 0, from: G.aim, plan: { angle: deg * Math.PI / 180, power, spinX: 0, spinY } };
}
function endTrick() {
  const T = G.trick, ch = CHALLENGES[T.i];
  T.resetT = 0;
  if (T.demo) { T.why = ''; G.phase = 'reset'; return; }
  const r = checkGoal(ch, sim.shot, sim);
  if (!r.ok) {
    sfx.foul();
    T.why = r.why; G.phase = 'reset';
    return;
  }
  const stars = starsFor(T.attempts, T.shown), prev = save.stats.stars[ch.id] || 0;
  const coins = Math.max(0, stars - prev) * 15;
  const wasOpen = SETS.map((_, k) => openSet(k));
  if (stars > prev) save.stats.stars[ch.id] = stars;
  persist();
  finish(0, { coins, stars, lines: [stars > prev && prev ? 'NEW BEST!' : ''] });
  SETS.forEach((q, k) => { if (!wasOpen[k] && openSet(k)) toast(`NEW SET: ${q.name}!`, C.green, 3); });
}

// ----------------------------------------------------------- turn flow
function startTurn() {
  if (online() && G.online.rivalLeft && !G.online.shots.length) { ONLINE.gone('RIVAL LEFT'); return; }
  dropPointers();
  G.power = 0; G.spinX = 0; G.spinY = 0;
  const p = G.players[G.current];
  const cue = sim.cue;
  if (G.breakShot) G.aim = Math.atan2(FOOT_Y - cue.y, TW / 2 - cue.x);
  else {
    // point at the nearest legal ball to start with
    const t = targetsFor(G.game, onTableIds(), p.group).map(id => sim.ball(id))
      .sort((a, b) => Math.hypot(a.x - cue.x, a.y - cue.y) - Math.hypot(b.x - cue.x, b.y - cue.y))[0];
    if (t && localTurn()) G.aim = Math.atan2(t.y - cue.y, t.x - cue.x);
  }
  if (p.cpu) { G.phase = 'cpu'; G.cpu = { stage: 'think', t: 0 }; }
  else if (p.remote) {
    G.phase = 'remote';
    const q = G.online?.shots.shift();
    if (q) ONLINE.onMsg(q);
  }
  else G.phase = 'aim';
}

// Chalk: each shot wears the tip (spin wears it faster). Below 40% chalk the
// cue can miscue: it slips off the ball, so the shot goes weak and off line.
const MISCUE_BELOW = 0.4;
function miscueRisk(chalk, spinX, spinY) {
  if (chalk >= MISCUE_BELOW) return 0;
  return (MISCUE_BELOW - chalk) / MISCUE_BELOW * (0.25 + 0.6 * Math.hypot(spinX, spinY));
}

function startChalk() {
  if (online() && localTurn()) ONLINE.send({ t: 'chalk' });
  dropPointers();
  G.chalkReturn = G.phase; G.phase = 'chalk'; G.chalkT = 0;
  sfx.chalk();
}

function fire() {
  if (G.remoteShot) return fireRemote();
  const p = G.players[G.current];
  let aim = G.aim, power = G.power, spinX = G.spinX, spinY = G.spinY, miscue = false;
  // trick shots are about precision: no random miscues, no chalk
  if (!G.trick && Math.random() < miscueRisk(p.chalk, spinX, spinY)) {
    aim += (Math.random() - 0.5) * 0.3;
    power *= 0.35 + Math.random() * 0.25;
    spinX = spinY = 0; miscue = true;
    toast('MISCUE! CHALK UP', C.red);
    sfx.miscue();
  } else sfx.cue(power);
  if (!G.trick) p.chalk = Math.max(0, p.chalk - (0.1 + 0.15 * Math.hypot(G.spinX, G.spinY)) * (0.6 + 0.4 * G.power));
  if (online()) {
    // both sides start the shot from exactly the same (rounded) positions
    const snap = snapshot(sim);
    applySnapshot(sim, snap);
    ONLINE.send({ t: 'shot', snap, a: aim, p: power, sx: spinX, sy: spinY, miscue, chalk: p.chalk });
  }
  G.shotCtx = ctxFor();
  sim.resetShot();
  sim.shoot(aim, power, spinX, spinY);
  if (G.mode === 'time') G.clockOn = true;
  if (G.trick && !G.trick.demo) {
    G.trick.attempts++;
    G.trick.last = { aim, power, spinX, spinY };
  }
  G.phase = 'moving'; G.ballInHand = false; G.acc = 0;
}

function fireRemote() {
  const m = G.remoteShot; G.remoteShot = null;
  applySnapshot(sim, m.snap);
  const p = G.players[G.current];
  p.chalk = +m.chalk || 0;
  if (m.miscue) { toast('MISCUE!', C.red); sfx.miscue(); } else sfx.cue(m.p);
  G.shotCtx = ctxFor();
  sim.resetShot();
  sim.shoot(+m.a, +m.p, +m.sx, +m.sy);
  G.phase = 'moving'; G.ballInHand = false; G.acc = 0;
}

function placeCueDefault(kitchen) {
  const c = sim.cue;
  c.state = 'table'; c.sink = 0; c.vx = c.vy = 0; c.pocket = null;
  const y0 = kitchen ? (HEAD_Y + TL) / 2 : TL * 0.75;
  for (let row = 0; row < 12; row++)
    for (let k = 0; k < 40; k++) {
      const x = TW / 2 + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 4, y = y0 + (row % 2 ? 1 : -1) * Math.ceil(row / 2) * 6;
      if (x < BR || x > TW - BR || y < BR || y > TL - BR) continue;
      if (sim.free(x, y, 0)) { c.x = x; c.y = y; return; }
    }
}

function respot(id) {
  const b = sim.ball(id);
  b.state = 'table'; b.sink = 0; b.vx = b.vy = 0; b.pocket = null;
  for (let y = FOOT_Y; y > BR; y -= 1) if (sim.free(TW / 2, y, id)) { b.x = TW / 2; b.y = y; return; }
}

// The ball simulation stopped.
function shotDone() {
  if (online()) {
    const O = G.online;
    if (localTurn()) {
      const snap = snapshot(sim);
      applySnapshot(sim, snap); // keep exactly what the rival gets
      ONLINE.send({ t: 'result', snap, shot: sim.shot });
    } else {
      // the shooter's result is authoritative (guards against float drift)
      if (!O.results.length) {
        if (O.rivalLeft) ONLINE.gone('RIVAL LEFT'); else G.phase = 'waitsync';
        return;
      }
      applyResult();
    }
  }
  endShot();
}
function applyResult() {
  const r = G.online.results.shift();
  applySnapshot(sim, r.snap);
  sim.shot = r.shot;
}

function endShot() {
  if (G.mode === 'trick') return endTrick();
  const r = evaluate(G.shotCtx, sim.shot);
  const cur = G.players[G.current];
  if (r.assign) {
    cur.group = r.assign;
    const o = G.players[1 - G.current]; if (o) o.group = other(r.assign);
    toast(`${cur.name}: ${r.assign === 'solid' ? 'SOLIDS' : 'STRIPES'}`, C.gold);
  }
  if (r.respot8) { respot(8); toast('8 BALL RESPOTTED'); }
  if (r.respot9) { respot(9); toast('9 BALL RESPOTTED'); }
  if (r.scratch) placeCueDefault(false);
  G.breakShot = false;
  if (r.foul && G.mode === 'time') { G.clock += 10; toast('+10 SEC', C.red); }
  if (r.winner !== null) { finish(r.winner, null, r.reason); return; }
  if (r.foul) { toast('FOUL: ' + r.reason, C.red); sfx.foul(); }
  const prev = G.current;
  if (!solo() && !r.keepTurn) G.current = 1 - G.current;
  if (r.foul) { G.ballInHand = true; G.kitchen = false; }
  if (G.current !== prev) {
    const p = G.players[G.current];
    if (G.mode === '2p') G.handoff = true; // pass the phone
    toast(G.mode === 'cpu' || online() ? (p.cpu || p.remote ? `${p.name}'S TURN` : 'YOUR TURN') : `${p.name}'S TURN`);
  }
  if (r.foul && !solo()) toast('BALL IN HAND', C.gold);
  startTurn();
}

// Game over: rewards, stats, unlocks.
function finish(winner, reward = null, reason = '') {
  G.phase = 'over'; G.winner = winner; G.overT = 0; G.overReason = reason;
  const w = G.players[winner], lost = w.cpu || w.remote;
  if (lost) sfx.foul(); else sfx.win();
  const rw = reward || { coins: 0, lines: [] };
  save.stats.games++;
  if (G.mode === 'cpu') {
    if (!lost) { save.stats.wins[G.difficulty]++; rw.coins = { easy: 20, medium: 40, hard: 80 }[G.difficulty]; }
    else rw.coins = 5;
  } else if (G.mode === '2p') rw.coins = 10;
  else if (G.mode === 'practice') rw.coins = 10;
  else if (G.mode === 'time') {
    const t = G.clock, best = save.stats.bestTime;
    rw.coins = Math.max(10, 60 - Math.max(0, Math.floor((t - 120) / 15)) * 5);
    if (best === null || t < best) { save.stats.bestTime = t; if (best !== null) rw.lines.push('NEW RECORD!'); rw.coins += 20; }
    rw.lines.push('TIME ' + fmtTime(t));
  } else if (online()) {
    if (!lost) { save.stats.onlineWins++; rw.coins = 60; } else rw.coins = 10;
    G.online.lastWinner = winner;
    if (G.online.intent.quick) ONLINE.send({ t: 'over', winner }); // feeds the hidden rating
    if (G.online.rivalLeft) G.online.state = 'left'; // nobody there for a rematch
  }
  addCoins(rw.coins);
  for (const name of checkUnlocks()) toast('UNLOCKED: ' + name, C.gold, 3);
  persist();
  G.reward = rw;
}

const fmtTime = t => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}.${Math.floor((t * 10) % 10)}`;

// ---------------------------------------------------------------- online
// Seat 0 hosts and racks; whoever shoots sends the shot, everyone simulates
// it, then the shooter's final positions are applied on both sides.
const ONLINE = {
  net: null,
  send(m) { this.net?.send(m); },
  start(intent) { // intent: { host: game }, { join: code } or { quick: game }
    this.stop();
    G.online = { state: 'connecting', intent, code: intent.join || '', seat: 0, error: '', shots: [], results: [], rivalLeft: false, mine: false, theirs: false, sentAim: 0 };
    G.menu = 'lobby';
    this.net = new Net(m => this.onMsg(m), s => this.onState(s));
    if (!this.net.connect()) return;
    if (intent.host) this.send({ t: 'create', game: intent.host, name: 'PLAYER' });
    else if (intent.quick) {
      persist(); // keep the player id the server rates
      this.send({ t: 'quick', id: save.playerId, seed: { medium: save.stats.wins.medium, hard: save.stats.wins.hard } });
    } else this.send({ t: 'join', code: intent.join, name: 'PLAYER' });
  },
  stop() {
    if (this.net) { this.send({ t: 'leave' }); this.net.close(); this.net = null; }
  },
  onState(s) {
    const O = G.online; if (!O) return;
    if (s === 'noserver') { O.state = 'error'; O.error = 'ONLINE UNAVAILABLE'; return; }
    if (s !== 'closed' && s !== 'error') return;
    if (G.scene === 'game' && online()) { if (O.state !== 'left') this.gone('CONNECTION LOST'); return; }
    if (O.state === 'error') return;
    O.error = O.state === 'connecting' ? "CAN'T REACH SERVER" : 'CONNECTION LOST';
    O.state = 'error';
  },
  gone(why) {
    const O = G.online; O.state = 'left'; O.error = why;
    if (G.scene === 'game' && online()) {
      if (G.phase !== 'over') { G.phase = 'over'; G.winner = null; G.overT = 0; G.reward = null; }
      G.overReason = why;
    }
  },
  onMsg(m) {
    const O = G.online; if (!O) return;
    if (m.t === 'created') { O.state = 'waiting'; O.code = m.code; }
    else if (m.t === 'queued') { O.state = 'searching'; O.since = G.time; }
    else if (m.t === 'error') { O.state = 'error'; O.error = String(m.msg || 'ERROR').slice(0, 24); }
    else if (m.t === 'start') {
      O.state = 'playing'; O.seat = m.seat ? 1 : 0; O.code = m.code;
      G.mode = 'online'; G.game = m.game === '9ball' ? '9ball' : '8ball';
      G.players = [0, 1].map(s => ({ name: s === O.seat ? 'YOU' : 'RIVAL', remote: s !== O.seat, cue: s === O.seat ? save.equip.cue : 'classic', group: null }));
      this.send({ t: 'hello', cue: save.equip.cue });
      if (O.intent.quick) toast('RIVAL FOUND!', C.gold);
      this.newRack(0);
    } else if (m.t === 'left') {
      // finish replaying what they already played first: it may have ended the game
      if (G.scene === 'game' && online() && G.phase !== 'over' && (O.results.length || O.shots.length)) O.rivalLeft = true;
      else this.gone('RIVAL LEFT');
    }
    else if (G.scene !== 'game' || !online()) return;
    else if (m.t === 'hello') { const r = G.players.find(p => p.remote); if (r && ITEMS.cue.some(i => i.id === m.cue)) r.cue = m.cue; }
    else if (m.t === 'rack') this.applyRack(m);
    else if (m.t === 'aim') {
      if (G.phase !== 'remote') return;
      G.aim = +m.a || 0; G.power = Math.max(0, Math.min(1, +m.p || 0)); G.spinX = +m.sx || 0; G.spinY = +m.sy || 0;
      if (G.ballInHand && Number.isFinite(m.x) && sim.free(m.x, m.y, 0)) { sim.cue.x = m.x; sim.cue.y = m.y; }
    } else if (m.t === 'chalk') { if (G.phase === 'remote') startChalk(); }
    else if (m.t === 'shot') {
      if (!Array.isArray(m.snap)) return;
      // still replaying an earlier shot: play this one when it's done (several
      // can pile up while the app is in the background)
      if (G.phase !== 'remote' && G.phase !== 'chalk') { O.shots.push(m); return; }
      G.remoteShot = m;
      G.aim = +m.a; G.power = +m.p;
      if (G.phase === 'chalk') G.players[G.current].chalk = 1;
      G.phase = 'strike'; G.strikeT = 0;
    } else if (m.t === 'result') {
      if (!Array.isArray(m.snap) || !m.shot) return;
      O.results.push({ snap: m.snap, shot: m.shot });
      if (G.phase === 'waitsync') { applyResult(); endShot(); }
    } else if (m.t === 'rematch') { O.theirs = true; this.tryRematch(); }
  },
  // host: rack and tell the guest; the loser of the last game breaks
  newRack(first) {
    const O = G.online;
    O.mine = O.theirs = false; O.results = []; O.shots = []; G.remoteShot = null;
    for (const p of G.players) p.group = null;
    rack(G.game);
    resetCommon();
    G.menu = 'main';
    if (O.seat === 0) {
      this.send({ t: 'rack', snap: snapshot(sim), first });
      this.applyRack({ snap: snapshot(sim), first });
    } else G.phase = 'waitrack';
  },
  applyRack(m) {
    applySnapshot(sim, m.snap);
    sim.cue.x = TW / 2; sim.cue.y = (HEAD_Y + TL) / 2;
    G.current = m.first ? 1 : 0;
    G.phase = 'aim'; // placeholder until startTurn
    toast(G.players[G.current].remote ? 'RIVAL BREAKS' : 'YOUR BREAK!', C.gold);
    startTurn();
  },
  rematch() { G.online.mine = true; this.send({ t: 'rematch' }); this.tryRematch(); },
  tryRematch() {
    const O = G.online;
    if (!O.mine || !O.theirs || G.phase !== 'over') return;
    const first = O.lastWinner === null || O.lastWinner === undefined ? 0 : 1 - O.lastWinner;
    this.newRack(first); // the host racks; the guest waits for it
  },
  // stream the local player's aim so the rival can watch it
  tick() {
    const O = G.online;
    if (!O || !online() || G.phase !== 'aim' || !localTurn()) return;
    if (G.time - O.sentAim < 0.08) return;
    const k = [G.aim.toFixed(3), G.power.toFixed(2), G.spinX.toFixed(2), G.spinY.toFixed(2), sim.cue.x.toFixed(1), sim.cue.y.toFixed(1)].join();
    if (k === O.lastAim) return;
    O.lastAim = k; O.sentAim = G.time;
    this.send({ t: 'aim', a: +G.aim.toFixed(3), p: +G.power.toFixed(2), sx: +G.spinX.toFixed(2), sy: +G.spinY.toFixed(2),
      x: G.ballInHand ? +sim.cue.x.toFixed(1) : undefined, y: G.ballInHand ? +sim.cue.y.toFixed(1) : undefined });
  },
};

function toMenu(menu = 'main') {
  if (online() || G.online) { ONLINE.stop(); G.online = null; }
  G.scene = 'title'; G.paused = false; G.demoCtx = null; G.menu = menu;
  if (G.mode === 'online') G.mode = 'cpu';
}

// --------------------------------------------------------------- update
function stepSim(dt) {
  G.acc += dt;
  while (G.acc >= STEP) {
    sim.step(STEP);
    G.acc -= STEP;
    for (const e of sim.events) {
      if (e.t === 'ball') sfx.ball(e.v);
      else if (e.t === 'rail') sfx.rail(e.v);
      else if (e.t === 'pocket') {
        sfx.pocket();
        if (G.scene === 'game') vibrate(20);
        if (G.scene === 'game' && G.trick) { const p = sim.ball(e.id).pocket; G.trick.pops.push({ x: p.x, y: p.y, t: 0, bad: e.id === 0 }); }
      }
    }
    sim.events.length = 0;
  }
}

const lerpAngle = (a, b, t) => { const d = b - a, turn = Math.PI * 2; return a + (d - turn * Math.round(d / turn)) * t; };
const ease = t => (t >= 1 ? 1 : t * t * (3 - 2 * t));

const vibrate = ms => (window.PixelPoolNative ? window.PixelPoolNative.vibrate(ms) : navigator.vibrate?.(ms));

function update(dt) {
  G.time += dt;
  for (const d of G.dust) { d.x += d.vx * dt; d.y += d.vy * dt; d.life -= dt; }
  G.dust = G.dust.filter(d => d.life > 0);
  for (const t of G.toasts) t.t += dt;
  G.toasts = G.toasts.filter(t => t.t < t.dur);
  if (G.scene === 'title') return updateDemo(dt);
  if (G.scene !== 'game') return;
  if (G.paused && !online()) return; // an online match can't be frozen
  if (G.mode === 'time' && G.clockOn && G.phase !== 'over') G.clock += dt;
  if (online()) ONLINE.tick();
  if (G.trick) { for (const p of G.trick.pops) p.t += dt; G.trick.pops = G.trick.pops.filter(p => p.t < 0.45); }
  // a trick shot is lost as soon as the cue ball drops: no need to watch the rest
  if (G.phase === 'moving') { stepSim(dt); if (!sim.moving() || (G.trick && sim.cue.state === 'off')) shotDone(); }
  else if (G.phase === 'chalk') updateChalk(dt);
  else if (G.phase === 'strike') {
    G.strikeT += dt / 0.07;
    if (G.strikeT >= 1) fire();
  } else if (G.phase === 'cpu') updateCpu(dt);
  else if (G.phase === 'over') G.overT += dt;
  else if (G.phase === 'reset') {
    G.trick.resetT += dt;
    if (G.trick.resetT > 1.4) setupTrick();
  }
}

function updateChalk(dt) {
  G.chalkT += dt;
  // chalk dust falling off the tip
  const tip = cueTip();
  if (G.chalkT < 0.6 && Math.random() < 0.6)
    G.dust.push({ x: tip.x + (Math.random() - 0.5) * 4, y: tip.y + (Math.random() - 0.5) * 4, vx: (Math.random() - 0.5) * 10, vy: 6 + Math.random() * 10, life: 0.5 });
  if (G.chalkT >= 0.7) { G.players[G.current].chalk = 1; G.phase = G.chalkReturn; }
}

function updateCpu(dt) {
  const c = G.cpu; c.t += dt;
  if (c.stage === 'think' && !c.chalkChecked && c.t > 0.3) {
    c.chalkChecked = true;
    const D = DIFFICULTY[G.difficulty];
    if (G.players[G.current].chalk < D.chalkAt && Math.random() >= D.chalkSkip) { startChalk(); return; }
  }
  if (c.stage === 'think' && c.t > 0.6) {
    const ctx = ctxFor();
    if (G.ballInHand) {
      const p = planPlacement(sim, ctx, G.kitchen, G.difficulty);
      sim.cue.x = p.x; sim.cue.y = p.y;
    }
    c.plan = planShot(sim, ctx, G.difficulty);
    c.from = G.aim; c.stage = 'aim'; c.t = 0;
  } else if (c.stage === 'aim') {
    G.aim = lerpAngle(c.from, c.plan.angle, ease(c.t / 0.8));
    if (c.t > 0.9) { G.aim = c.plan.angle; c.stage = 'power'; c.t = 0; G.spinX = c.plan.spinX; G.spinY = c.plan.spinY; }
  } else if (c.stage === 'power') {
    G.power = c.plan.power * ease(Math.min(1, c.t / 0.6));
    if (c.t > 0.85) { G.phase = 'strike'; G.strikeT = 0; }
  }
}

// Attract mode on the title screen: the table plays itself.
function updateDemo(dt) {
  G.demoT += dt;
  if (sim.moving()) { stepSim(dt); G.demoT = 0; return; }
  if (G.demoT < 1.2) return;
  const left = onTableIds().filter(id => id !== 0);
  if (G.demoCtx === null || left.length < 4 || sim.cue.state !== 'table') {
    if (G.demoCtx === null || left.length < 4) { rackBalls(sim); G.demoCtx = { breakShot: true }; G.demoT = 0; return; }
    placeCueDefault(false);
  }
  const ctx = { game: '8ball', groups: [null, null], current: 0, breakShot: G.demoCtx.breakShot, practice: true, onTable: onTableIds() };
  const plan = planShot(sim, ctx, 'hard');
  sim.resetShot();
  sim.shoot(plan.angle, plan.power, plan.spinX, plan.spinY);
  G.demoCtx.breakShot = false; G.demoT = 0; G.acc = 0;
}

// ---------------------------------------------------------------- input
const pointers = new Map();
// Forget every finger on the screen (pausing, chalking, a new turn), so a drag
// that began before can't shoot or turn the cue afterwards.
function dropPointers() {
  for (const role of pointers.values()) if (role.k === 'power') G.power = 0;
  pointers.clear();
}
function pause() { dropPointers(); G.paused = true; }
function toGame(e) {
  const r = canvas.getBoundingClientRect();
  return { x: (e.clientX - r.left) * CW / r.width - OX, y: (e.clientY - r.top) * CH / r.height - OY };
}
const inRect = (p, r) => p.x >= r.x && p.x < r.x + r.w && p.y >= r.y && p.y < r.y + r.h;
// The pause button: in the middle, or in the corner when the goal needs the room.
const menuRect = () => (G.trick ? { ...UI.menu, x: W - 20 } : UI.menu);
let buttons = []; // rebuilt each frame by overlay drawing

function setSpin(p) {
  const s = UI.spin; let dx = (p.x - s.cx) / s.r, dy = (p.y - s.cy) / s.r;
  const l = Math.hypot(dx, dy); if (l > 0.8) { dx *= 0.8 / l; dy *= 0.8 / l; }
  G.spinX = dx; G.spinY = dy;
}
// Drag to turn the cue around the cue ball, as if holding the stick: the aim
// turns by however much the finger turns around the ball (no jump on touch).
function turnCue(p, role) {
  const c = sim.cue, u = p.x - TX - c.x, v = p.y - TY - c.y;
  if (Math.hypot(u, v) < 6) return; // too close to the ball to read an angle
  const a = Math.atan2(v, u);
  if (role.a !== undefined) {
    let d = a - role.a;
    if (d > Math.PI) d -= 2 * Math.PI; else if (d < -Math.PI) d += 2 * Math.PI;
    G.aim += d;
  }
  role.a = a;
}
function moveCue(p, role) {
  const c = sim.cue;
  const x = Math.min(TW - BR, Math.max(BR, p.x - TX + role.ox));
  const y = Math.min(TL - BR, Math.max(G.kitchen ? HEAD_Y : BR, p.y - TY + role.oy));
  if (sim.free(x, y, 0)) { c.x = x; c.y = y; }
}

canvas.addEventListener('pointerdown', e => {
  e.preventDefault();
  initAudio();
  const p = toGame(e);
  for (let i = buttons.length - 1; i >= 0; i--) { const b = buttons[i]; if (inRect(p, b)) { sfx.ui(); press = { x: b.x, y: b.y, label: b.label, until: G.time + 0.1 }; b.fn(); return; } }
  if (G.scene !== 'game' || G.paused) return;
  if (G.handoff) return;
  if (G.phase === 'over') return;
  if (inRect(p, menuRect())) { sfx.ui(); pause(); return; }
  if (G.phase === 'reset') { setupTrick(); return; } // tap to skip the wait
  if (G.phase !== 'aim') return;
  canvas.setPointerCapture(e.pointerId);
  let role;
  if (inRect(p, UI.chalk)) { if (G.trick) { sfx.ui(); showTrick(); } else startChalk(); return; }
  if (Math.hypot(p.x - UI.spin.cx, p.y - UI.spin.cy) <= UI.spin.r + 3) { role = { k: 'spin' }; setSpin(p); }
  else if (inRect(p, UI.power)) role = { k: 'power', x0: p.x };
  else if (inRect(p, UI.wheel)) role = { k: 'wheel', lx: p.x };
  else if (p.y > HUD_T && p.y < H - HUD_B) {
    const c = sim.cue, cx = c.x + TX, cy = c.y + TY;
    if (G.ballInHand && Math.hypot(p.x - cx, p.y - cy) < 14) role = { k: 'place', ox: cx - p.x, oy: cy - p.y };
    else { role = { k: 'aim' }; turnCue(p, role); }
  }
  if (role) pointers.set(e.pointerId, role);
});
canvas.addEventListener('pointermove', e => {
  const role = pointers.get(e.pointerId);
  if (!role || G.phase !== 'aim') return;
  const p = toGame(e);
  if (role.k === 'spin') setSpin(p);
  else if (role.k === 'aim') turnCue(p, role);
  else if (role.k === 'place') moveCue(p, role);
  else if (role.k === 'wheel') { const d = p.x - role.lx; role.lx = p.x; G.aim += d * 0.0035; G.wheel += d; }
  else if (role.k === 'power') G.power = Math.max(0, Math.min(1, (p.x - role.x0) / (UI.power.w * 0.8)));
});
const release = e => {
  const role = pointers.get(e.pointerId);
  pointers.delete(e.pointerId);
  if (!role || G.phase !== 'aim') return;
  if (role.k === 'power') {
    if (G.power > 0.02 && e.type === 'pointerup') { G.phase = 'strike'; G.strikeT = 0; }
    else G.power = 0;
  }
};
canvas.addEventListener('pointerup', release);
canvas.addEventListener('pointercancel', release);
canvas.addEventListener('contextmenu', e => e.preventDefault());
addEventListener('keydown', e => {
  if (G.scene === 'title' && G.menu === 'join') {
    if (/^[0-9]$/.test(e.key)) keypad(e.key);
    else if (e.key === 'Backspace') keypad('DEL');
    else if (e.key === 'Enter') keypad('OK');
    return;
  }
  if (G.scene !== 'game' || G.phase !== 'aim' || G.paused) return;
  if (G.handoff) { if (e.key === ' ' || e.key === 'Enter') G.handoff = false; return; }
  if (e.key === 'c' || e.key === 'C') return G.trick ? showTrick() : startChalk();
  if (e.key === 'ArrowLeft') G.aim -= e.shiftKey ? 0.002 : 0.02;
  if (e.key === 'ArrowRight') G.aim += e.shiftKey ? 0.002 : 0.02;
  if (e.key === 'ArrowUp') G.power = Math.min(1, G.power + 0.05);
  if (e.key === 'ArrowDown') G.power = Math.max(0, G.power - 0.05);
  if (e.key === ' ' && G.power > 0.02) { G.phase = 'strike'; G.strikeT = 0; }
});

function keypad(k) {
  if (k === 'DEL') G.keypad = G.keypad.slice(0, -1);
  else if (k === 'OK') { if (G.keypad.length === 4) ONLINE.start({ join: G.keypad }); }
  else if (G.keypad.length < 4) G.keypad += k;
}

// ----------------------------------------------------------------- draw
function traceAim() {
  const c = sim.cue, dx = Math.cos(G.aim), dy = Math.sin(G.aim);
  let best = 600, hit = null;
  for (const b of sim.balls) {
    if (b.id === 0 || b.state !== 'table') continue;
    const fx = c.x - b.x, fy = c.y - b.y, bq = fx * dx + fy * dy, cq = fx * fx + fy * fy - 4 * BR * BR;
    const disc = bq * bq - cq;
    if (disc < 0) continue;
    const t = -bq - Math.sqrt(disc);
    if (t > 0 && t < best) { best = t; hit = b; }
  }
  for (let t = 0; t < best; t += 0.5) {
    const x = c.x + dx * t, y = c.y + dy * t;
    if (x > BR + 1 && x < TW - BR - 1 && y > BR + 1 && y < TL - BR - 1) continue;
    if (x < -BR || x > TW + BR || y < -BR || y > TL + BR) { best = t; hit = null; break; }
    let stop = false;
    for (const g of segments) {
      let s = ((x - g.ax) * g.dx + (y - g.ay) * g.dy) / g.L2; s = Math.max(0, Math.min(1, s));
      if ((g.ax + g.dx * s - x) ** 2 + (g.ay + g.dy * s - y) ** 2 < BR * BR) { stop = true; break; }
    }
    if (stop) { best = t; hit = null; break; }
  }
  return { t: best, hit, dx, dy };
}

function drawAim() {
  const c = sim.cue, tr = traceAim();
  const gx = c.x + tr.dx * tr.t + TX, gy = c.y + tr.dy * tr.t + TY;
  const phase = Math.floor(G.time * 16);
  fb.line(c.x + TX + tr.dx * (BR + 2), c.y + TY + tr.dy * (BR + 2), gx, gy, C.white, [2, 2], 100000 - phase);
  let ok = true;
  if (tr.hit && !G.breakShot) {
    const fh = G.trick && CHALLENGES[G.trick.i].goal.firstHit;
    ok = fh ? tr.hit.id === fh : targetsFor(G.game, onTableIds(), G.players[G.current].group).includes(tr.hit.id);
  }
  fb.ring(gx, gy, BR, ok ? C.white : C.red);
  if (tr.hit) {
    const b = tr.hit, nx = b.x + TX - gx, ny = b.y + TY - gy, l = Math.hypot(nx, ny) || 1;
    const ux = nx / l, uy = ny / l, cos = Math.abs(ux * tr.dx + uy * tr.dy);
    const len = 8 + 26 * cos;
    // keep the guide on the cloth
    const room = (p, d, max) => (d > 0 ? (max - p) / d : d < 0 ? -p / d : 1e9);
    const end = Math.min(BR + len, room(b.x, ux, TW), room(b.y, uy, TL));
    if (end > BR + 1) fb.line(b.x + TX + ux * (BR + 1), b.y + TY + uy * (BR + 1), b.x + TX + ux * end, b.y + TY + uy * end, ok ? C.gold : C.red);
    // cue ball deflection (tangent line)
    let tx = tr.dx - ux * (tr.dx * ux + tr.dy * uy), ty = tr.dy - uy * (tr.dx * ux + tr.dy * uy);
    const tl = Math.hypot(tx, ty);
    if (tl > 0.05) { tx /= tl; ty /= tl; fb.line(gx, gy, gx + tx * 14 * tl, gy + ty * 14 * tl, C.dim, [1, 1]); }
  }
}

function drawBalls() {
  for (const b of sim.balls) {
    if (b.state === 'off') continue;
    const r = b.state === 'sinking' ? BR * (1 - b.sink * 0.55) : BR;
    if (b.state === 'table') drawShadow(fb, mat, b.x + TX, b.y + TY, r);
  }
  for (const b of sim.balls) if (b.state === 'sinking') drawBall(fb, b.id, b.x + TX, b.y + TY, BR * (1 - b.sink * 0.55), b.m, b.sink);
  for (const b of sim.balls) if (b.state === 'table') drawBall(fb, b.id, b.x + TX, b.y + TY, BR, b.m);
}

// Screen position of the cue tip.
function cueTip() {
  const c = sim.cue, dx = Math.cos(G.aim), dy = Math.sin(G.aim);
  let pull = 3 + G.power * 34;
  if (G.phase === 'strike') pull = Math.max(0, pull * (1 - G.strikeT));
  if (G.phase === 'chalk') pull = 16; // lift the cue back to chalk it
  const off = BR + 1 + pull, sx = G.spinX * 2.2; // tip offset hints at side english
  return { x: c.x + TX - dx * off - sx * dy, y: c.y + TY - dy * off + sx * dx, dx, dy };
}

function drawStick() {
  const t = cueTip(), p = G.players[G.current];
  drawCue(fb, mat, t.x, t.y, t.dx, t.dy, 160, tipColor(p.chalk ?? 1), cueStyle(p.cue));
  for (const d of G.dust) fb.px(d.x, d.y, (d.x + d.y) & 1 ? C.white : chalkDust());
  if (G.phase === 'chalk') {
    // rub the cube back and forth over the tip
    const k = Math.sin(G.chalkT * 26) * 2.5, nx = -t.dy, ny = t.dx;
    drawChalk(fb, t.x + t.dx * 3 + nx * k, t.y + t.dy * 3 + ny * k, 7);
  }
}

// Menus, buttons and messages use the larger 5x7 font; the in-game HUD the 3x5.
const withFont = (f, fn) => { const prev = setFont(f); try { return fn(); } finally { setFont(prev); } };

function panel(x, y, w, h, fill = C.hud) {
  fb.chip(x + 1, y + 3, w, h, C.ink); // drop shadow
  fb.chip(x - 1, y - 1, w + 2, h + 2, C.ink);
  fb.chip(x, y, w, h, C.hud3);
  fb.chip(x + 1, y + 1, w - 2, h - 2, fill);
}
// A sunken slot that holds a control.
function well(x, y, w, h, fill = C.hud2) {
  fb.chip(x, y, w, h, C.ink);
  fb.rect(x + 1, y + 1, w - 2, h - 2, fill);
  fb.rect(x + 1, y + h, w - 2, 1, C.hud3);
}
// A wide list row (locker items, trick shots); `edge` is its border colour.
function row(x, y, w, h, fn, fill = C.hud2, edge = C.hud3) {
  const down = pressed(x, y, 'row') ? 1 : 0;
  fb.chip(x, y + 2, w, h, C.ink);
  fb.chip(x, y + down, w, h, C.ink);
  fb.chip(x + 1, y + 1 + down, w - 2, h - 2, edge);
  fb.chip(x + 2, y + 2 + down, w - 4, h - 4, fill);
  buttons.push({ x, y, w, h: h + 2, fn, label: 'row' });
}

// 9x9 icons for the menu buttons.
const ICONS = {
  play: ['001000000', '001100000', '001110000', '001111000', '001111100', '001111000', '001110000', '001100000', '001000000'],
  people: ['011000110', '111101111', '111101111', '011000110', '000000000', '111101111', '111101111', '111101111', '111101111'],
  cue: ['000000011', '000000111', '000001110', '000011100', '000111000', '001110000', '011100000', '111000110', '110000110'],
  gear: ['000111000', '010111010', '001111100', '111101111', '111000111', '111101111', '001111100', '010111010', '000111000'],
  clock: ['000111000', '001000100', '010010010', '100010001', '100011101', '100000001', '010000010', '001000100', '000111000'],
  star: ['000010000', '000111000', '000111000', '111111111', '011111110', '001111100', '011111110', '011000110', '010000010'],
  target: ['000111000', '011000110', '010000010', '100010001', '100111001', '100010001', '010000010', '011000110', '000111000'],
  phone: ['001111100', '001000100', '001000100', '001000100', '001000100', '001000100', '001111100', '001101100', '001111100'],
  globe: ['000111000', '011010110', '010010010', '100010001', '111111111', '100010001', '010010010', '011010110', '000111000'],
  bolt: ['000011100', '000111000', '001110000', '011111100', '000111000', '001110000', '001100000', '011000000', '010000000'],
  back: ['000010000', '000110000', '001110000', '011111111', '111111111', '011111111', '001110000', '000110000', '000010000'],
  eye: ['000000000', '001111100', '010000010', '100111001', '100111001', '100111001', '010000010', '001111100', '000000000'],
  lock: ['000111000', '001000100', '001000100', '011111110', '011111110', '011101110', '011101110', '011111110', '000000000'],
};
function icon(name, x, y, c) {
  ICONS[name].forEach((line, r) => { for (let q = 0; q < 9; q++) if (line[q] === '1') fb.px(x + q, y + r, c); });
}

// The last tapped button stays pushed in for a moment.
let press = null;
const pressed = (x, y, label) => press && G.time < press.until && press.x === x && press.y === y && press.label === label;

// `ic`: an ICONS name, or a ball number. `note`: small text at the right end.
function button(x, y, w, h, label, fn, color = C.gold, ic = null, note = '') {
  x = Math.round(x); y = Math.round(y);
  const down = pressed(x, y, label) ? 2 : 0, top = y + down;
  fb.chip(x, y + 2, w, h, C.ink);
  fb.chip(x, top, w, h, C.ink);
  fb.chip(x + 1, top + 1, w - 2, h - 2, color);
  fb.rect(x + 2, top + 1, w - 4, 1, blend(color, C.white, 0.6));
  if (!down) { fb.rect(x + 1, y + h - 4, w - 2, 2, shade(color)); fb.rect(x + 2, y + h - 2, w - 4, 1, shade(color)); }
  if (label) withFont('menu', () => drawTextC(fb, x + w / 2, top + Math.floor((h - 10) / 2) + 1, label, C.ink));
  const cy = top + Math.floor((h - 10) / 2);
  if (typeof ic === 'number') drawBallIcon(fb, ic, x + 11.5, cy + 4.5, 4.5);
  else if (ic) icon(ic, x + 7, cy, C.ink);
  if (note) withFont('small', () => drawText(fb, x + w - 4 - textWidth(note), cy + 3, note, C.ink));
  buttons.push({ x, y, w, h: h + 2, fn, label });
}
// Buttons side by side, centred on the screen however many there are.
function buttonRow(y, w, gap, list) {
  const x = (W - list.length * w - (list.length - 1) * gap) / 2;
  list.forEach(([label, fn, col], k) => button(x + k * (w + gap), y, w, 20, label, fn, col));
}
function shade(c) { // darken a packed colour ~30%
  const r = c & 255, g = (c >> 8) & 255, b = (c >> 16) & 255;
  return (0xff000000 | ((b * 0.68) << 16) | ((g * 0.68) << 8) | (r * 0.68)) >>> 0;
}
function coin(x, y) {
  fb.circle(x, y, 3.6, C.ink); fb.circle(x, y, 2.6, C.gold);
  fb.px(x - 1, y - 2, C.white); fb.rect(x, y - 1, 1, 3, shade(C.gold));
}
function star(x, y, on) { // 7x7 pixel star
  const rows = ['0001000', '0011100', '1111111', '0111110', '0011100', '0110110', '0100010'];
  for (let r = 0; r < 7; r++) for (let q = 0; q < 7; q++)
    if (rows[r][q] === '1') fb.px(x + q, y + r, on ? (r < 3 ? C.white : C.gold) : C.hud3);
  if (on) for (let q = 1; q < 6; q++) if (rows[2][q] === '1') fb.px(x + q, y + 2, C.gold);
}
function coinsLabel(rx, y) { // right-aligned coin counter
  withFont('menu', () => {
    const s = String(save.coins), w = textWidth(s);
    drawText(fb, rx - w, y, s, C.gold, 1, C.ink);
    coin(rx - w - 6, y + 3);
  });
}

function drawTopHud() {
  fb.rect(0, 0, W, HUD_T, C.hud);
  fb.rect(0, HUD_T - 1, W, 1, C.ink);
  fb.rect(0, HUD_T - 2, W, 1, C.hud2);
  const solo1 = G.mode === 'trick' || G.mode === 'time' || practice();
  if (!solo1 && G.phase !== 'over') { // light up the side of whoever is shooting
    const half = Math.floor(W / 2) - 12, x = G.current === 0 ? 0 : W - half;
    fb.rect(x, 0, half, HUD_T - 2, C.hud2);
    fb.rect(x, HUD_T - 3, half, 2, C.gold);
  }
  if (G.mode === 'trick') drawTrickHud();
  else if (G.mode === 'time') drawTimeHud();
  else G.players.forEach((p, i) => drawPlayerHud(p, i));
  // menu button
  const m = menuRect();
  panel(m.x, m.y, m.w, m.h, C.hud2);
  fb.rect(m.x + 5, m.y + 4, 2, 6, C.text); fb.rect(m.x + 9, m.y + 4, 2, 6, C.text);
}

function drawPlayerHud(p, i) {
  const active = i === G.current && G.phase !== 'over';
  const nw = withFont('menu', () => textWidth(p.name)), x = i === 0 ? 5 : W - 5 - nw;
  withFont('menu', () => drawText(fb, x, 4, p.name, active ? C.gold : C.dim));
  const tag = p.tag;
  if (tag) { // CPU difficulty (or mode), shown next to the name
    const tw = textWidth(tag), tx = i === 0 ? x + nw + 6 : x - tw - 6;
    const col = { EASY: C.green, MEDIUM: C.gold, HARD: C.red }[tag] || C.dim;
    fb.chip(tx - 3, 3, tw + 6, 9, C.ink);
    drawText(fb, tx, 5, tag, col);
  }
  if (practice()) drawText(fb, W - 4 - textWidth('PRACTICE'), 5, 'PRACTICE', C.dim);
  if (G.game === '9ball') {
    // the ball both players must hit first, under the active player
    const lo = lowestBall(onTableIds());
    if (active && lo !== null) {
      const bx = i === 0 ? 8 : W - 8;
      drawBallIcon(fb, lo, bx + 0.5, 17.5, 3.4);
      drawText(fb, i === 0 ? bx + 7 : bx - 7 - textWidth('HIT FIRST'), 15, 'HIT FIRST', C.soft);
    } else if (!active) {
      const n = onTableIds().filter(id => id > 0).length;
      const s = `${n} LEFT`;
      drawText(fb, i === 0 ? 6 : W - 6 - textWidth(s), 15, s, C.dim);
    }
    return;
  }
  // remaining balls of the player's group
  let ids;
  if (practice()) ids = onTableIds().filter(id => id !== 0);
  else ids = p.group ? groupIds(p.group) : null;
  const up = id => sim.ball(id).state === 'table';
  if (ids && p.group && !ids.some(up)) ids = [8];
  if (!ids) { drawText(fb, i === 0 ? 6 : W - 6 - textWidth('OPEN'), 15, 'OPEN', C.dim); return; }
  const max = practice() ? 15 : 7;
  ids.slice(0, max).forEach((id, k) => {
    const small = practice(), step = small ? 6 : 8; // practice lists up to 15 balls: keep clear of the pause button
    const bx = i === 0 ? (small ? 6 : 8) + k * step : W - 8 - k * step;
    if (up(id)) drawBallIcon(fb, id, bx + 0.5, 17.5, small ? 2.6 : 3.4);
    else { fb.circle(bx + 0.5, 17.5, 3.4, C.hud3); fb.circle(bx + 0.5, 17.5, 2.5, C.ink); } // potted: an empty slot
  });
}

function drawTimeHud() {
  drawText(fb, 4, 5, 'TIME', C.dim);
  const blink = !G.clockOn && Math.floor(G.time * 2) % 2;
  drawText(fb, 4, 13, fmtTime(G.clock), blink ? C.dim : C.gold, 1);
  const left = onTableIds().filter(id => id !== 0).length;
  const s = `${left} LEFT`;
  drawText(fb, W - 4 - textWidth(s), 5, s, C.text);
  const best = save.stats.bestTime === null ? 'BEST --' : 'BEST ' + fmtTime(save.stats.bestTime);
  drawText(fb, W - 4 - textWidth(best), 14, best, C.dim);
}

function drawTrickHud() {
  const T = G.trick, ch = CHALLENGES[T.i], x1 = W - 26;
  drawText(fb, 4, 4, `${T.i + 1}. ${ch.name}`, C.gold);
  drawText(fb, 4, 14, ch.desc, C.text);
  // what this try is worth
  const n = Math.max(1, T.attempts + (['aim', 'reset'].includes(G.phase) ? 1 : 0)), st = starsFor(n, T.shown);
  for (let k = 0; k < 3; k++) star(x1 - 26 + k * 9, 3, k < st);
  const s = T.demo ? 'WATCH' : `TRY ${n}`;
  drawText(fb, x1 - 31 - textWidth(s), 4, s, T.demo ? C.green : C.dim);
  const p = progress(ch, sim.shot);
  if (p && p.need > 1) { const q = `${p.got}/${p.need}`; drawText(fb, x1 - textWidth(q), 14, q, p.got === p.need ? C.green : p.got ? C.gold : C.dim); }
}

// Chalk: cube icon + 4-segment meter; nags when low.
function drawChalkButton(y0, active) {
  const ch = UI.chalk, chalk = G.players[G.current]?.chalk ?? 1;
  const low = chalk < MISCUE_BELOW, blink = low && Math.floor(G.time * 3) % 2;
  drawTextC(fb, ch.x + ch.w / 2 + 1, y0 + 8, 'CHALK', active ? (low ? C.red : C.text) : C.dim);
  fb.chip(ch.x, ch.y, ch.w, ch.h + 1, C.ink); // raised: this one is a button
  fb.chip(ch.x + 1, ch.y + 1, ch.w - 2, ch.h - 2, blink && active ? C.red : C.hud3);
  fb.rect(ch.x + 2, ch.y + 1, ch.w - 4, 1, C.dim);
  drawChalk(fb, ch.x + ch.w / 2, ch.y + 10, 9);
  for (let k = 0; k < 4; k++) {
    const on = chalk > k / 4 + 0.01;
    fb.rect(ch.x + 3 + k * 4.5, ch.y + ch.h - 6, 3, 3, on ? (low ? C.red : chalkDust()) : C.ink);
  }
}
// Trick shots have SHOW ME in the chalk's place; two pips fill up with misses.
function drawShowButton(y0, active) {
  const r = UI.chalk, on = active && canShow();
  drawTextC(fb, r.x + r.w / 2 + 1, y0 + 8, 'SHOW', on ? C.text : C.dim);
  fb.chip(r.x, r.y, r.w, r.h + 1, C.ink);
  fb.chip(r.x + 1, r.y + 1, r.w - 2, r.h - 2, C.hud3);
  fb.rect(r.x + 2, r.y + 1, r.w - 4, 1, C.dim);
  icon('eye', r.x + 7, r.y + 6, on ? C.gold : C.ink);
  for (let k = 0; k < SHOW_AFTER; k++) fb.rect(r.x + 7 + k * 6, r.y + r.h - 6, 3, 3, canShow() || G.trick.attempts > k ? C.gold : C.ink);
}

function drawBottomHud() {
  const y0 = H - HUD_B;
  fb.rect(0, y0, W, HUD_B, C.hud);
  fb.rect(0, y0, W, 1, C.ink); fb.rect(0, y0 + 1, W, 1, C.hud2);
  const active = G.phase === 'aim';
  const lc = active ? C.text : C.dim;
  // spin
  const s = UI.spin;
  drawTextC(fb, s.cx, y0 + 8, 'SPIN', lc);
  drawBall(fb, -1, s.cx, s.cy, s.r);
  fb.line(s.cx - s.r + 3, s.cy, s.cx + s.r - 3, s.cy, BALL_TONES.white[0], [1, 1]);
  fb.line(s.cx, s.cy - s.r + 3, s.cx, s.cy + s.r - 3, BALL_TONES.white[0], [1, 1]);
  const dx = s.cx + G.spinX * s.r, dy = s.cy + G.spinY * s.r;
  fb.circle(dx, dy, 3.2, C.ink); fb.circle(dx, dy, 2.2, C.red);
  if (G.trick) drawShowButton(y0, active); else drawChalkButton(y0, active);
  // power
  const p = UI.power;
  drawText(fb, p.x + 5, y0 + 8, 'POWER', lc);
  drawText(fb, p.x + p.w - textWidth(Math.round(G.power * 100) + '%'), y0 + 8, Math.round(G.power * 100) + '%', G.power > 0 ? C.gold : C.dim);
  well(p.x, p.y, p.w, p.h);
  const fw = Math.round((p.w - 2) * G.power);
  const zone = i => { const f = i / (p.w - 2); return f < 0.5 ? C.green : f < 0.8 ? C.gold : C.red; };
  // the empty bar already shows where soft, firm and hard shots are
  for (let i = fw; i < p.w - 2; i++) fb.rect(p.x + 1 + i, p.y + p.h - 5, 1, 4, blend(C.hud2, zone(i), 0.35));
  for (let i = 0; i < fw; i++) {
    const col = zone(i);
    fb.rect(p.x + 1 + i, p.y + 1, 1, p.h - 2, col);
    fb.rect(p.x + 1 + i, p.y + 1, 1, 2, C.white);
    fb.rect(p.x + 1 + i, p.y + p.h - 5, 1, 4, shade(col));
  }
  for (let k = 1; k < 10; k++) fb.rect(p.x + Math.round(k * p.w / 10), p.y + p.h - 4, 1, 3, C.ink);
  const lp = G.trick && active && G.trick.last?.power; // notch: how hard the last try was
  if (lp) { const nx = p.x + Math.round((p.w - 2) * lp); fb.rect(nx - 1, p.y, 3, p.h, C.ink); fb.rect(nx, p.y + 1, 1, p.h - 2, C.white); }
  if (G.power === 0 && active) {
    const bob = Math.floor(G.time * 4) % 3;
    drawTextC(fb, p.x + p.w / 2 + bob, p.y + 9, 'DRAG >>', C.soft);
  }
  if (G.phase === 'remote' || G.phase === 'waitsync' || G.phase === 'waitrack') {
    const msg = G.phase === 'remote' ? 'RIVAL IS AIMING' : 'SYNCING...';
    const tw = textWidth(msg) + 8;
    fb.rect(p.x + p.w / 2 - tw / 2, p.y + 8, tw, 10, C.ink);
    drawTextC(fb, p.x + p.w / 2, p.y + 10, msg, C.gold);
  }
  // fine aim wheel
  const w = UI.wheel;
  drawTextC(fb, w.x + w.w / 2, y0 + 8, 'FINE', lc);
  well(w.x, w.y, w.w, w.h);
  for (let i = 1; i < w.w - 1; i++) {
    const f = (i - w.w / 2) / (w.w / 2);
    const band = Math.abs(f) < 0.35 ? C.wood[2] : Math.abs(f) < 0.75 ? C.wood[1] : C.wood[0];
    fb.rect(w.x + i, w.y + 1, 1, w.h - 2, band);
  }
  for (let k = 0; k < 12; k++) {
    const turn = k / 12 + G.wheel * 0.08 / (Math.PI * 2), ang = (turn - Math.floor(turn)) * Math.PI * 2;
    if (ang > Math.PI) continue;
    const xx = w.x + w.w / 2 - Math.cos(ang) * (w.w / 2 - 2);
    fb.rect(xx, w.y + 3, 1, w.h - 6, C.ink);
  }
}

// Messages go over the middle of the table, or from `y` down when a popup or a
// menu is in the way.
function drawToasts(y = TY + TL / 2 - 30) {
  const prev = setFont('menu');
  for (const t of G.toasts) {
    setFont('menu');
    if (textWidth(t.text, t.big ? 2 : 1) + 11 > W - 8) setFont('small');
    const s = t.big ? 2 : 1, tw = textWidth(t.text, s) + 11, th = fontHeight() * s + 8;
    const slide = Math.min(1, t.t * 8), alphaOut = t.dur - t.t < 0.15;
    if (alphaOut && Math.floor(G.time * 30) % 2) { y += th + 3; continue; }
    const x = Math.round(W / 2 - tw / 2 + (1 - slide) * 30);
    panel(x, y, tw, th);
    fb.rect(x + 1, y + 2, 2, th - 4, t.color);
    drawText(fb, x + 6, y + 4, t.text, t.color, s);
    y += th + 3;
  }
  setFont(prev);
}

// Darken the table behind a menu; lists need a calmer background than buttons.
function drawOverlayDim() {
  const list = G.scene === 'locker' || (G.scene === 'title' && ['tricks', 'join'].includes(G.menu));
  fb.fade(C.hud, list ? 0.8 : 0.55);
}

function goldTitle(text, cy, s) { // chunky gold lettering: always the 3x5 font
  const prev = setFont('small');
  const tw = textWidth(text, s), x = Math.round(W / 2 - tw / 2);
  drawText(fb, x + 2, cy + 3, text, C.ink, s);
  drawText(fb, x, cy, text, C.gold, s, C.ink);
  // cel band on the lower part of the letters
  const darker = shade(C.gold);
  for (let y = cy + Math.ceil(s * 3.2); y < cy + 5 * s; y++)
    for (let xx = x; xx < x + tw; xx++) if (fb.u32[y * W + xx] === C.gold) fb.u32[y * W + xx] = darker;
  for (let xx = x; xx < x + tw; xx++) if (fb.u32[cy * W + xx] === C.gold) fb.u32[cy * W + xx] = C.white;
  setFont(prev);
}

// ------------------------------------------------------------------ menus
let BX = BASE_W / 2 - 55;
function menuButtons(list, y0, gap = 28) {
  list.forEach(([label, fn, col, ic, note], k) => { if (label) button(BX - 6, y0 + k * gap, 122, 20, label, fn, col, ic, note); });
}

function drawTitle() {
  drawOverlayDim();
  setFont('menu');
  const big = ['main', 'play', 'multi', 'pass', 'cpu', 'online', 'options'].includes(G.menu);
  if (big) {
    drawLogo(fb, W / 2, Math.round(H * 0.13) - 26);
  } else {
    drawLogo(fb, W / 2, 8, true);
  }
  coinsLabel(W - 6, 6);
  const by = Math.round(H * 0.13) + 100;
  const M = {
    main: () => {
      menuButtons([
        ['PLAY', () => { G.menu = 'play'; }, C.gold, 'play'],
        ['MULTIPLAYER', () => { G.menu = 'multi'; }, C.green, 'people'],
        ['LOCKER', () => { G.scene = 'locker'; }, C.blue, 'cue'],
        ['OPTIONS', () => { G.menu = 'options'; }, C.dim, 'gear'],
      ], by + 10, 30);
      drawTextC(fb, W / 2, H - 16, versionLabel(), C.soft, 1, C.ink);
    },
    play: () => {
      const best = save.stats.bestTime;
      menuButtons([
        ['8-BALL', () => { G.game = '8ball'; G.menu = 'cpu'; }, C.gold, 8],
        ['9-BALL', () => { G.game = '9ball'; G.menu = 'cpu'; }, C.gold, 9],
        ['TIME ATTACK', () => newGame('time'), C.blue, 'clock', best === null ? '' : fmtTime(best)],
        ['TRICK SHOTS', () => { G.menu = 'tricks'; }, C.blue, 'star', `${totalStars()}/${CHALLENGES.length * 3}`],
        ['PRACTICE', () => newGame('practice'), C.green, 'target'],
        ['BACK', () => { G.menu = 'main'; }, C.dim, 'back'],
      ], by, 27);
    },
    multi: () => {
      menuButtons([
        ['PASS & PLAY', () => { G.menu = 'pass'; }, C.gold, 'phone'],
        ['ONLINE', () => { G.menu = 'online'; }, C.green, 'globe'],
        ['BACK', () => { G.menu = 'main'; }, C.dim, 'back'],
      ], by + 10, 30);
      drawTextC(fb, W / 2, by + 10 + 3 * 30 + 4, 'PASS & PLAY: ONE PHONE,', C.soft, 1, C.ink);
      drawTextC(fb, W / 2, by + 10 + 3 * 30 + 15, 'TAKE TURNS', C.soft, 1, C.ink);
    },
    pass: () => {
      drawTextC(fb, W / 2, by - 4, 'PASS & PLAY', C.gold, 1, C.ink);
      menuButtons([
        ['8-BALL', () => newGame('2p', '8ball'), C.gold, 8],
        ['9-BALL', () => newGame('2p', '9ball'), C.gold, 9],
        ['BACK', () => { G.menu = 'multi'; }, C.dim, 'back'],
      ], by + 10, 30);
    },
    cpu: () => drawDifficultyMenu(BX, by + 4),
    tricks: () => drawTrickMenu(),
    online: () => drawOnlineMenu(by),
    join: () => drawKeypad(),
    lobby: () => drawLobby(),
    options: () => {
      menuButtons([
        [isMuted() ? 'SOUND: OFF' : 'SOUND: ON', () => setMuted(!isMuted()), C.dim],
        ['BACK', () => { G.menu = 'main'; }, C.gold, 'back'],
      ], by + 10, 30);
    },
  };
  const below = (M[G.menu] || M.main)(); // the lobby says where its popup ends
  drawToasts(below ?? menuToastY());
}
// Under the lists and buttons, above BACK.
const menuToastY = () => H - 88;

const LEVELS = [
  ['easy', C.green, 'STILL LEARNING THE GAME'],
  ['medium', C.gold, 'A FAIR FIGHT'],
  ['hard', C.red, 'PLAYS SAFE AND FOR POSITION'],
];
function drawDifficultyMenu(bx, by) {
  drawTextC(fb, W / 2, by - 4, `${GAME_NAME[G.game]} VS CPU`, C.text, 1, C.ink);
  LEVELS.forEach(([id, col, desc], k) => {
    const y = by + 10 + k * 36;
    button(bx, y, 110, 20, DIFFICULTY[id].label, () => { setDifficulty(id); newGame('cpu', G.game); }, col);
    if (G.difficulty === id) { // remembered choice
      drawText(fb, bx - 9, y + 6, '>', C.white, 1, C.ink);
      drawText(fb, bx + 114, y + 6, '<', C.white, 1, C.ink);
    }
    drawTextC(fb, W / 2, y + 25, desc, C.soft, 1, C.ink);
  });
  button(bx + 25, by + 10 + 3 * 36 + 2, 60, 18, 'BACK', () => { G.menu = 'play'; }, C.dim);
}

function drawTrickMenu() {
  drawTextC(fb, W / 2, 44, `TRICK SHOTS ${totalStars()}/${CHALLENGES.length * 3}`, C.text, 1, C.ink);
  const tw = Math.floor((W - 16) / SETS.length);
  SETS.forEach((q, k) => button(8 + k * tw, 56, tw - 3, 16, q.name, () => { G.trickSet = k; }, G.trickSet === k ? C.gold : C.dim));
  const set = SETS[G.trickSet], from = setStart(G.trickSet), open = openSet(G.trickSet);
  const y0 = 80, gap = Math.min(44, Math.floor((H - y0 - 36) / set.size)), x = 8, w = W - 16, h = gap - 5;
  CHALLENGES.slice(from, from + set.size).forEach((ch, k) => {
    const y = y0 + k * gap, st = save.stats.stars[ch.id] || 0;
    const locked = `EARN ${set.stars - totalStars()} MORE STARS`;
    row(x, y, w, h, () => { if (open) startTrick(from + k); else toast(locked, C.red); }, open ? C.hud2 : C.hud, st === 3 ? shade(C.gold) : open ? C.hud3 : C.hud2);
    drawMiniTable(ch, x + 5, y + Math.floor((h - 26) / 2), open);
    drawText(fb, x + 64, y + 5, ch.name, open ? C.white : C.dim);
    if (open) for (let q = 0; q < 3; q++) star(x + 64 + q * 9, y + h - 12, q < st);
    else { icon('lock', x + w - 15, y + 5, C.dim); withFont('small', () => drawText(fb, x + 64, y + h - 10, locked, C.dim)); }
  });
  button(BX + 25, H - 26, 60, 18, 'BACK', () => { G.menu = 'play'; }, C.dim);
}
// A 52x26 picture of the layout, lying on its side (the far end on the left).
function drawMiniTable(ch, x, y, open) {
  const k = 48 / TL, at = (u, v) => [x + 2 + v * k, y + 1 + (TW - u) * k];
  fb.chip(x, y, 52, 26, C.ink);
  fb.rect(x + 1, y + 1, 50, 24, open ? C.wood[1] : C.hud2);
  fb.rect(x + 2, y + 2, 48, 22, open ? C.felt[1] : C.hud3);
  for (const u of [0, TW]) for (const v of [0, TL / 2, TL]) { const [a, b] = at(u, v); fb.rect(Math.min(x + 48, a - 1), Math.min(y + 22, b), 3, 3, C.ink); }
  if (!open) return;
  if (ch.goal.cueZone) {
    const [u0, v0, u1, v1] = ch.goal.cueZone, [a, b] = at(u1, v0), [c, d] = at(u0, v1);
    fb.box(Math.floor(a), Math.floor(b) + 1, Math.floor(c - a), Math.floor(d - b) - 1, shade(C.gold));
  }
  for (const [id, u, v] of ch.balls) { const [a, b] = at(u, v); fb.rect(Math.round(a) - 1, Math.round(b) - 1, 3, 3, BALL_TONES[id > 8 ? id - 8 : id][1]); }
  const [a, b] = at(...ch.cue); fb.rect(Math.round(a) - 1, Math.round(b) - 1, 3, 3, C.white);
}

function drawOnlineMenu(by) {
  const url = serverUrl();
  menuButtons([
    ['QUICK MATCH', () => ONLINE.start({ quick: '8ball' }), C.gold, 'bolt'],
    ['HOST 8-BALL', () => ONLINE.start({ host: '8ball' }), C.green, 8],
    ['HOST 9-BALL', () => ONLINE.start({ host: '9ball' }), C.green, 9],
    ['JOIN GAME', () => { G.keypad = ''; G.menu = 'join'; }, C.gold, 'people'],
    ['BACK', () => { G.menu = 'multi'; }, C.dim, 'back'],
  ], by + 10, 30);
  const y = by + 10 + 5 * 30 + 2;
  if (!url) drawTextC(fb, W / 2, y, 'ONLINE PLAY IS UNAVAILABLE', C.red, 1, C.ink);
}

function drawKeypad() {
  drawTextC(fb, W / 2, 52, 'ENTER GAME CODE', C.text, 1, C.ink);
  for (let k = 0; k < 4; k++) {
    const x = W / 2 - 46 + k * 24, y = 66;
    panel(x, y, 20, 26, C.ink);
    const d = G.keypad[k];
    if (d) drawTextC(fb, x + 10, y + 6, d, C.gold, 2);
    else if (k === G.keypad.length && Math.floor(G.time * 2) % 2) fb.rect(x + 5, y + 20, 10, 2, C.gold);
  }
  const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'DEL', '0', 'OK'];
  keys.forEach((k, i) => {
    const x = W / 2 - 51 + (i % 3) * 36, y = 108 + Math.floor(i / 3) * 30;
    button(x, y, 30, 22, k, () => keypad(k), k === 'OK' ? (G.keypad.length === 4 ? C.green : C.dim) : k === 'DEL' ? C.dim : C.gold);
  });
  button(BX + 25, 108 + 4 * 30 + 6, 60, 18, 'BACK', () => { G.menu = 'online'; }, C.dim);
}

// Popups are as wide as the narrowest screen allows, also on wide screens.
const popup = (y, w, h) => { panel(Math.round((W - w) / 2), y, w, h); return y + h + 8; };

// Every state of the lobby: its text, then the buttons right below it. The popup
// is only as tall as that. Returns where messages can go below it.
function drawLobby() {
  const O = G.online;
  if (!O) { G.menu = 'online'; return; }
  const y = Math.round(H * 0.3), dots = '.'.repeat(Math.floor(G.time * 3) % 4);
  const frame = by => popup(y - 20, 180, by - y + 20 + 20 + 12); // `by`: top of the buttons
  if (O.state === 'error' || O.state === 'left') {
    const badCode = O.error === 'NO SUCH GAME', tooMany = O.error === 'TOO MANY TRIES';
    const refused = ['ACCESS KEY NEEDED', 'WRONG ACCESS KEY', 'APP NOT ALLOWED', 'PLEASE UPDATE THE APP'].includes(O.error);
    const offline = ["CAN'T REACH SERVER", 'CONNECTION LOST', 'ONLINE UNAVAILABLE'].includes(O.error);
    const hint = badCode ? ['CHECK THE CODE WITH', 'YOUR FRIEND']
      : tooMany ? ['WAIT A MINUTE, THEN', 'TRY AGAIN']
      : refused && O.error !== 'PLEASE UPDATE THE APP' ? ['PLEASE UPDATE', 'THE APP']
      : O.error === "CAN'T REACH SERVER" ? ['CHECK YOUR INTERNET', 'OR TRY AGAIN LATER'] : [];
    const by = y + (hint.length ? 33 + hint.length * 12 : 31) + 14, below = frame(by);
    drawTextC(fb, W / 2, y, badCode || tooMany ? "CAN'T JOIN" : offline ? 'OFFLINE' : "CAN'T CONNECT", C.red, 2);
    drawTextC(fb, W / 2, y + 24, O.error, C.text);
    hint.forEach((l, k) => drawTextC(fb, W / 2, y + 38 + k * 12, l, C.dim));
    const back = () => { ONLINE.stop(); G.online = null; G.menu = 'online'; };
    const retry = () => {
      if (O.intent.join) { back(); G.keypad = ''; G.menu = 'join'; } else ONLINE.start(O.intent);
    };
    buttonRow(by, 70, 8, [['BACK', back, C.dim], ...(refused ? [] : [['RETRY', retry, C.green]])]);
    return below;
  }
  let by, below;
  if (O.state === 'connecting' || !(O.intent.quick || O.intent.host)) {
    by = y + 21; below = frame(by);
    drawTextC(fb, W / 2, y - 4, O.state === 'connecting' ? 'CONNECTING' + dots : 'JOINING ' + O.code + '...', C.text);
  } else if (O.intent.quick) {
    by = y + 89; below = frame(by);
    drawTextC(fb, W / 2, y - 6, 'QUICK MATCH', C.gold, 2);
    drawTextC(fb, W / 2, y + 20, 'FINDING A RIVAL' + dots, C.text);
    const t = Math.floor(G.time - (O.since ?? G.time));
    drawTextC(fb, W / 2, y + 36, `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`, C.dim);
    drawTextC(fb, W / 2, y + 56, '8-BALL VS A PLAYER', C.dim);
    drawTextC(fb, W / 2, y + 68, 'AT YOUR LEVEL', C.dim);
  } else {
    by = y + 99; below = frame(by);
    drawTextC(fb, W / 2, y - 10, `HOSTING ${GAME_NAME[O.intent.host]}`, C.text);
    drawTextC(fb, W / 2, y + 4, 'GAME CODE', C.dim);
    goldTitle(O.code || '----', y + 17, 5);
    if (O.code) button(BX + 5, y + 52, 100, 20, 'SHARE LINK', () => shareInvite(O), C.green);
    drawTextC(fb, W / 2, y + 78, 'WAITING' + dots, C.dim);
  }
  buttonRow(by, 70, 8, [['CANCEL', () => { ONLINE.stop(); G.online = null; G.menu = 'online'; }, C.red]]);
  return below;
}

// Send the game's invite link through the phone's share sheet.
function shareInvite(O) {
  const url = inviteLink(O.code), text = `Play ${GAME_NAME[O.intent.host].toLowerCase()} with me in Pixel Pool! ${url}`;
  if (window.PixelPoolNative?.share) { window.PixelPoolNative.share(text); return; }
  if (navigator.share) { navigator.share({ text }).catch(() => {}); return; }
  navigator.clipboard?.writeText(url).then(() => toast('LINK COPIED', C.gold), () => toast(url, C.gold));
}

// ----------------------------------------------------------------- locker
function drawLocker() {
  drawOverlayDim();
  setFont('menu');
  goldTitle('LOCKER', 10, 3);
  coinsLabel(W - 6, 8);
  const cats = CATEGORIES, tw = Math.floor((W - 16) / cats.length);
  cats.forEach(([id, label], k) => {
    const x = 8 + k * tw, on = G.locker === id;
    button(x, 34, tw - 3, 16, label, () => { G.locker = id; }, on ? C.gold : C.dim);
  });
  const list = ITEMS[G.locker], y0 = 58, rowH = Math.min(38, Math.floor((H - y0 - 34) / list.length));
  list.forEach((it, i) => {
    const y = y0 + i * rowH, x = 8, w = W - 16, h = rowH - 5;
    const has = owns(G.locker, it.id), eq = save.equip[G.locker] === it.id;
    row(x, y, w, h, () => {
      const r = useItem(G.locker, it);
      if (r.ok) { sfx.chalk(); if (G.locker !== 'cue') rebuildTable(); } else sfx.foul();
      toast(r.msg, r.ok ? C.gold : C.red);
    }, C.hud2, eq ? C.gold : C.hud3);
    fb.rect(x + 2, y + 2, 61, h - 4, C.hud);
    drawPreview(G.locker, it, x + 2, y + 1, 60, h - 2);
    drawText(fb, x + 68, y + 4, it.name, eq ? C.gold : C.white);
    let status, col;
    if (eq) { status = 'EQUIPPED'; col = C.gold; }
    else if (has) { status = 'OWNED: TAP TO EQUIP'; col = C.green; }
    else if (it.unlock) { status = it.unlock.text; col = C.soft; }
    else { status = String(it.price); col = save.coins >= it.price ? C.gold : C.red; }
    if (!has && !it.unlock) { coin(x + 71, y + h - 9); drawText(fb, x + 77, y + h - 12, status, col); }
    else if (it.unlock && !has) withFont('small', () => { drawText(fb, x + 68, y + h - 10, status, col); icon('lock', x + w - 14, y + 4, C.dim); });
    else drawText(fb, x + 68, y + h - 12, status === 'OWNED: TAP TO EQUIP' ? 'TAP TO EQUIP' : status, col);
  });
  applyEquipped(); // previews borrow the palettes
  button(BX + 25, H - 26, 60, 18, 'BACK', () => { G.scene = 'title'; }, C.dim);
  drawToasts(menuToastY());
}

function drawPreview(cat, it, x, y, w, h) {
  const cx = x + w / 2, cy = y + h / 2;
  if (cat === 'cue') drawCue(fb, noMat, x + w - 3, cy, 1, 0, w - 6, it.style.tip, it.style);
  else if (cat === 'cloth') {
    const f = it.felt;
    fb.rect(x + 3, y + 2, w - 6, h - 4, C.ink);
    fb.rect(x + 4, y + 3, w - 8, h - 6, f[1]);
    fb.rect(x + 4, y + 3, w - 8, 2, f[2]);
    fb.rect(x + 4, y + h - 5, w - 8, 2, f[0]);
    drawBall(fb, 0, x + 16, cy, 3.6); drawBallIcon(fb, 8, x + w - 16, cy, 3.6);
  } else if (cat === 'balls') {
    Object.assign(BALL_TONES, CLASSIC_BALLS, it.tones || {});
    [1, 2, 3, 8, 11].forEach((id, k) => drawBallIcon(fb, id, x + 8.5 + k * 11, Math.floor(cy) + 0.5, 4.4));
  } else if (cat === 'chalk') {
    setChalkTones(it.tones, it.tones[1], it.tones[1]);
    drawChalk(fb, cx, cy, Math.min(14, h - 8));
  }
}

// ------------------------------------------------------------ overlays
// Each returns where messages can go below its popup.
function drawPause() {
  drawOverlayDim();
  setFont('menu');
  const bx = W / 2 - 55, by = Math.round(H * 0.32);
  const items = [
    ['RESUME', () => { G.paused = false; }],
    online() ? null : ['RESTART', restart],
    [isMuted() ? 'SOUND: OFF' : 'SOUND: ON', () => setMuted(!isMuted()), C.dim],
    [online() ? 'LEAVE MATCH' : 'MAIN MENU', () => toMenu(), C.red],
  ].filter(Boolean);
  const extra = G.mode === 'trick' ? 16 : online() ? 12 : 0;
  const goal = G.mode === 'trick' ? CHALLENGES[G.trick.i].desc : '';
  const pw = Math.max(130, withFont('small', () => textWidth(goal)) + 20); // some goals are long
  const below = popup(by - 26 - extra, pw, items.length * 28 + 26 + extra);
  drawTextC(fb, W / 2, by - 16 - extra, 'PAUSED', C.gold, 1);
  withFont('small', () => {
    if (goal) drawTextC(fb, W / 2, by - 15, goal, C.text);
    if (online()) drawTextC(fb, W / 2, by - 13, 'THE MATCH KEEPS GOING', C.dim);
  });
  items.forEach(([l, f, c], k) => button(bx, by + k * 28, 110, 20, l, f, c));
  return below;
}

function drawHandoff() {
  drawOverlayDim();
  setFont('menu');
  const p = G.players[G.current], y = Math.round(H * 0.36);
  const below = popup(y - 14, 180, 84);
  drawTextC(fb, W / 2, y - 2, 'PASS THE PHONE TO', C.text);
  goldTitle(p.name, y + 12, 4);
  if (Math.floor(G.time * 2) % 2) drawTextC(fb, W / 2, y + 48, 'TAP WHEN READY', C.dim);
  buttons.push({ x: 0, y: HUD_T, w: W, h: H - HUD_T, fn: () => { G.handoff = false; } });
  return below;
}

function restart() {
  if (G.mode === 'trick') startTrick(G.trick.i);
  else newGame(G.mode, G.game);
}

function drawOver() {
  setFont('menu');
  const O = G.online, p = G.winner === null ? null : G.players[G.winner];
  let msg;
  if (!p) msg = 'GAME OVER';
  else if (G.mode === 'trick') msg = 'NAILED IT!';
  else if (G.mode === 'time') msg = 'CLEARED!';
  else if (practice()) msg = 'CLEARED!';
  else if (G.mode === 'cpu' || online()) msg = p.cpu || p.remote ? `${p.name} WINS` : 'YOU WIN!';
  else msg = `${p.name} WINS!`;
  const y = Math.round(H * 0.3), rw = G.reward;
  const lines = (G.overReason ? 11 : 0) + (rw ? (rw.stars ? 10 : 0) + 11 * rw.lines.filter(Boolean).length + (rw.coins ? 11 : 0) : 0);
  const by = y + 22 + lines + 10;
  const canRematch = online() && O?.state === 'playing', asked = canRematch && O.theirs && !O.mine;
  const top = y - 14, h = by - y + 14 + 20 + (asked ? 24 : 14);
  if (G.overT < 0.4) return top + h + 8;
  drawOverlayDim();
  const below = popup(top, 188, h);
  goldTitle(msg, y, 3);
  let ly = y + 22;
  if (G.overReason) { drawTextC(fb, W / 2, ly, G.overReason, C.red); ly += 11; }
  if (rw) {
    if (rw.stars) for (let k = 0; k < 3; k++) star(W / 2 - 14 + k * 10, ly, k < rw.stars);
    if (rw.stars) ly += 10;
    for (const l of rw.lines) if (l) { drawTextC(fb, W / 2, ly, l, C.text); ly += 11; }
    if (rw.coins) { const s = `+${rw.coins}`; coin(W / 2 - textWidth(s) / 2 - 4, ly + 3); drawText(fb, W / 2 - textWidth(s) / 2 + 2, ly, s, C.gold); ly += 11; }
  }
  if (G.overT < 0.8) return below;
  if (online()) {
    buttonRow(by, 80, 8, [
      ...(canRematch ? [[O.mine ? 'WAITING' : 'REMATCH', () => { if (!O.mine) ONLINE.rematch(); }, O.mine ? C.dim : C.green]] : []),
      ['LEAVE', () => toMenu(), C.red],
    ]);
    if (asked && Math.floor(G.time * 2) % 2) drawTextC(fb, W / 2, by + 27, 'RIVAL WANTS A REMATCH', C.gold);
  } else if (G.mode === 'trick') {
    const next = G.trick.i + 1 < CHALLENGES.length && openSet(setOf(G.trick.i + 1));
    const list = [['RETRY', restart, C.dim], ['MENU', () => toMenu('tricks'), C.dim]];
    if (next) list.push(['NEXT', () => startTrick(G.trick.i + 1), C.green]);
    buttonRow(by, next ? 54 : 80, next ? 7 : 8, list);
  } else {
    buttonRow(by, 80, 8, [
      ['AGAIN', restart, C.green],
      ['MENU', () => toMenu(G.mode === '2p' ? 'pass' : G.mode === 'cpu' ? 'cpu' : 'play'), C.dim],
    ]);
  }
  return below;
}

function drawTrickZone() {
  const ch = CHALLENGES[G.trick.i];
  if (ch.goal.side) for (const p of pockets) if (p.side) fb.ring(p.ax + TX, p.ay + TY, 11 + Math.floor(G.time * 3) % 2, C.gold); // called pockets
  if (ch.goal.cueZone) { // where the cue ball has to finish
    const [x0, y0, x1, y1] = ch.goal.cueZone;
    const a = Math.max(x0, 1), b = Math.max(y0, 1), c = Math.min(x1, TW - 1), d = Math.min(y1, TL - 1);
    const ph = Math.floor(G.time * 8);
    fb.line(TX + a, TY + b, TX + c, TY + b, C.gold, [3, 3], ph);
    fb.line(TX + a, TY + d, TX + c, TY + d, C.gold, [3, 3], ph);
    fb.line(TX + a, TY + b, TX + a, TY + d, C.gold, [3, 3], ph);
    fb.line(TX + c, TY + b, TX + c, TY + d, C.gold, [3, 3], ph);
  }
}
function drawTrickMiss() {
  const y = TY + TL / 2 - 14, demo = G.trick.demo;
  const below = popup(y, 168, 30);
  withFont('menu', () => {
    drawTextC(fb, W / 2, y + 5, demo ? 'NOW YOU TRY' : G.trick.why, demo ? C.green : C.red);
    drawTextC(fb, W / 2, y + 17, demo ? '1 STAR THIS RUN' : 'TRY AGAIN', C.dim);
  });
  return below;
}
// A ring bursts out of the pocket when a ball drops.
function drawTrickPops() {
  for (const p of G.trick.pops) for (const d of [0, 3]) fb.ring(p.x + TX, p.y + TY, 7 + p.t * 40 - d, p.bad ? C.red : d ? C.white : C.gold, p.t > 0.25);
}

function draw() {
  buttons = [];
  setFont('small');
  fb.u32.set(tableLayer);
  if (G.scene === 'game') {
    const aiming = ['aim', 'cpu', 'strike', 'chalk', 'remote'].includes(G.phase);
    if (G.trick) drawTrickZone();
    if (aiming && sim.cue.state === 'table') drawAim();
    drawBalls();
    if (aiming && G.ballInHand && (G.phase === 'aim' || G.phase === 'remote') && Math.floor(G.time * 3) % 2)
      fb.ring(sim.cue.x + TX, sim.cue.y + TY, BR + 3, C.gold, true);
    if (G.trick) drawTrickPops();
    if (aiming) drawStick();
    drawTopHud();
    drawBottomHud();
    let below; // messages stay readable: on top, and clear of any popup
    if (G.trick && G.phase === 'reset') below = drawTrickMiss();
    if (G.phase === 'over') below = drawOver();
    if (G.handoff && G.phase === 'aim' && !G.paused) below = drawHandoff();
    if (G.paused) below = drawPause();
    drawToasts(below);
  } else {
    drawBalls();
    fb.rect(0, 0, W, HUD_T, C.hud); fb.rect(0, HUD_T - 1, W, 1, C.ink);
    fb.rect(0, H - HUD_B, W, HUD_B, C.hud); fb.rect(0, H - HUD_B, W, 1, C.ink);
    if (G.scene === 'locker') drawLocker(); else drawTitle();
  }
  // fill around the game area (cutout strip etc.) with the HUD colour
  if (CW > W || CH > H) {
    const c = C.hud;
    ctx2d.fillStyle = `rgb(${c & 255},${(c >> 8) & 255},${(c >> 16) & 255})`;
    if (OY > 0) ctx2d.fillRect(0, 0, CW, OY);
    if (CH - OY - H > 0) ctx2d.fillRect(0, OY + H, CW, CH - OY - H);
    if (OX > 0) ctx2d.fillRect(0, OY, OX, H);
    if (CW - OX - W > 0) ctx2d.fillRect(OX + W, OY, CW - OX - W, H);
  }
  ctx2d.putImageData(img, OX, OY);
}

// ----------------------------------------------------------------- loop
let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  update(dt);
  draw();
  requestAnimationFrame(frame);
}

layout();
rackBalls(sim);
addEventListener('resize', layout);
requestAnimationFrame(frame);

// test / debug hook
window.__pool = { G, sim, save, newGame, startTrick, ONLINE, tick: (n, dt = 1 / 60) => { for (let i = 0; i < n; i++) update(dt); } };

// Hooks used by the Android app (android/): Back steps out of menus and
// toggles the pause menu; the game pauses when the app goes to the background.
const canPause = () => G.scene === 'game' && G.phase !== 'over';
const PARENT = { play: 'main', cpu: 'play', tricks: 'play', multi: 'main', pass: 'multi', online: 'multi', join: 'online', options: 'main' };
// The app was opened from an invite link (https://<server>/join/1234).
window.__onJoinLink = code => {
  code = String(code);
  if (!/^\d{4}$/.test(code)) return;
  if (G.online?.code === code && G.online.state !== 'error' && G.online.state !== 'left') return; // already in it
  toMenu('online');
  ONLINE.start({ join: code });
};

window.__onBack = () => {
  if (G.paused) { G.paused = false; return true; }
  if (G.scene === 'locker') { G.scene = 'title'; return true; }
  if (G.scene === 'title' && G.menu === 'lobby') { ONLINE.stop(); G.online = null; G.menu = 'online'; return true; }
  if (G.scene === 'title' && PARENT[G.menu]) { G.menu = PARENT[G.menu]; return true; }
  if (canPause()) { pause(); return true; }
  if (G.scene === 'game' && G.phase === 'over') { toMenu(); return true; }
  return false;
};
window.__onAppPause = () => { if (canPause() && !online()) pause(); };

