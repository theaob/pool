import { FB, drawText, drawTextC, textWidth } from './render.js';
import { C } from './palette.js';
import { TW, TL, BR, RAIL, HEAD_Y, FOOT_Y, segments, renderTable } from './table.js';
import { Sim, STEP, rackBalls } from './physics.js';
import { evaluateShot, legalTargets, groupOf, groupIds, other } from './rules.js';
import { planShot, planPlacement, DIFFICULTY } from './ai.js';
import { drawBall, drawShadow, drawCue, drawChalk, tipColor } from './draw.js';
import { initAudio, sfx, setMuted, isMuted } from './audio.js';

const W = 216, HUD_T = 26, HUD_B = 62;
const canvas = document.getElementById('game');
const ctx2d = canvas.getContext('2d');
let H, fb, img, tableLayer, mat, TX, TY, UI;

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

function layout() {
  const ins = safeInsets();
  document.body.style.padding = `${ins.top}px ${ins.right}px ${ins.bottom}px ${ins.left}px`;
  const availW = Math.max(1, innerWidth - ins.left - ins.right), availH = Math.max(1, innerHeight - ins.top - ins.bottom);
  const asp = availH / availW;
  H = Math.round(Math.min(500, Math.max(444, W * asp)));
  canvas.width = W; canvas.height = H;
  fb = new FB(W, H);
  img = new ImageData(fb.u8, W, H);
  mat = new Uint8Array(W * H);
  TX = Math.round((W - TW) / 2);
  TY = HUD_T + Math.floor((H - HUD_T - HUD_B - (TL + 2 * RAIL)) / 2) + RAIL;
  renderTable(fb, TX, TY, mat);
  tableLayer = fb.u32.slice();
  const s = Math.min(availW / W, availH / H);
  canvas.style.width = Math.floor(W * s) + 'px';
  canvas.style.height = Math.floor(H * s) + 'px';
  const by = H - HUD_B;
  UI = {
    spin: { cx: 21, cy: by + 36, r: 13 },
    chalk: { x: 39, y: by + 22, w: 23, h: 26 },
    power: { x: 66, y: by + 22, w: 101, h: 26 },
    wheel: { x: 172, y: by + 22, w: 38, h: 26 },
    menu: { x: W / 2 - 8, y: 5, w: 16, h: 14 },
  };
}

// ------------------------------------------------------------------ state
const sim = new Sim();
const G = {
  scene: 'title', mode: 'cpu', players: [], current: 0,
  breakShot: true, ballInHand: false, kitchen: false,
  phase: 'aim', aim: -Math.PI / 2, power: 0, spinX: 0, spinY: 0,
  strikeT: 0, shotCtx: null, cpu: null, toasts: [], paused: false,
  winner: null, overReason: '', overT: 0, wheel: 0, time: 0, acc: 0,
  demoT: 0, demoCtx: null, menu: 'main', difficulty: loadDifficulty(), miscues: loadMiscues(),
  chalkT: 0, chalkReturn: 'aim', dust: [],
};
function loadDifficulty() {
  try { const d = localStorage.getItem('pixelpool.difficulty'); if (DIFFICULTY[d]) return d; } catch (e) { /* no storage */ }
  return 'medium';
}
function loadMiscues() {
  try { return localStorage.getItem('pixelpool.miscues') !== 'off'; } catch (e) { return true; }
}
function toggleMiscues() {
  G.miscues = !G.miscues;
  try { localStorage.setItem('pixelpool.miscues', G.miscues ? 'on' : 'off'); } catch (e) { /* no storage */ }
}
function setDifficulty(d) {
  G.difficulty = d;
  try { localStorage.setItem('pixelpool.difficulty', d); } catch (e) { /* no storage */ }
}
const practice = () => G.mode === 'practice';
const onTableIds = () => sim.balls.filter(b => b.state === 'table').map(b => b.id);
const ctxFor = () => ({
  groups: [G.players[0]?.group || null, G.players[1]?.group || null],
  current: G.current, breakShot: G.breakShot, practice: practice(), onTable: onTableIds(),
});
function toast(text, color = C.text, dur = 1.6, big = false) {
  G.toasts.push({ text, color, t: 0, dur, big });
  if (G.toasts.length > 3) G.toasts.shift();
}

function newGame(mode) {
  G.mode = mode;
  G.players = mode === 'cpu'
    ? [{ name: 'YOU', cpu: false, group: null }, { name: 'CPU', cpu: true, group: null, tag: DIFFICULTY[G.difficulty].label }]
    : mode === '2p'
      ? [{ name: 'P1', cpu: false, group: null }, { name: 'P2', cpu: false, group: null }]
      : [{ name: 'YOU', cpu: false, group: null }];
  for (const p of G.players) p.chalk = 1;
  rackBalls(sim);
  G.scene = 'game'; G.current = 0; G.breakShot = true; G.ballInHand = true; G.kitchen = true;
  G.winner = null; G.paused = false; G.toasts = []; G.acc = 0;
  toast('BREAK!', C.gold);
  startTurn();
}

function startTurn() {
  G.power = 0; G.spinX = 0; G.spinY = 0;
  const p = G.players[G.current];
  const cue = sim.cue;
  if (G.breakShot) G.aim = Math.atan2(FOOT_Y - cue.y, TW / 2 - cue.x);
  else {
    // point at the nearest legal ball to start with
    const t = legalTargets(onTableIds(), p.group).map(id => sim.ball(id))
      .sort((a, b) => Math.hypot(a.x - cue.x, a.y - cue.y) - Math.hypot(b.x - cue.x, b.y - cue.y))[0];
    if (t && !p.cpu) G.aim = Math.atan2(t.y - cue.y, t.x - cue.x);
  }
  if (p.cpu) { G.phase = 'cpu'; G.cpu = { stage: 'think', t: 0 }; }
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
  G.chalkReturn = G.phase; G.phase = 'chalk'; G.chalkT = 0;
  sfx.chalk();
}

function fire() {
  G.shotCtx = ctxFor();
  sim.resetShot();
  const p = G.players[G.current];
  let aim = G.aim, power = G.power, spinX = G.spinX, spinY = G.spinY;
  if (G.miscues && Math.random() < miscueRisk(p.chalk, spinX, spinY)) {
    aim += (Math.random() - 0.5) * 0.3;
    power *= 0.35 + Math.random() * 0.25;
    spinX = spinY = 0;
    toast('MISCUE! CHALK UP', C.red);
    sfx.miscue();
  } else sfx.cue(power);
  p.chalk = Math.max(0, p.chalk - (0.1 + 0.15 * Math.hypot(G.spinX, G.spinY)) * (0.6 + 0.4 * G.power));
  sim.shoot(aim, power, spinX, spinY);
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

function respot8() {
  const b = sim.ball(8);
  b.state = 'table'; b.sink = 0; b.vx = b.vy = 0;
  for (let y = FOOT_Y; y > BR; y -= 1) if (sim.free(TW / 2, y, 8)) { b.x = TW / 2; b.y = y; return; }
}

function endShot() {
  const r = evaluateShot(G.shotCtx, sim.shot);
  const cur = G.players[G.current];
  if (r.assign) {
    cur.group = r.assign;
    const o = G.players[1 - G.current]; if (o) o.group = other(r.assign);
    toast(`${cur.name}: ${r.assign === 'solid' ? 'SOLIDS' : 'STRIPES'}`, C.gold);
  }
  if (r.respot8) { respot8(); toast('8 BALL RESPOTTED'); }
  if (r.scratch) placeCueDefault(false);
  G.breakShot = false;
  if (r.winner !== null) {
    G.phase = 'over'; G.winner = r.winner; G.overT = 0;
    G.overReason = r.reason;
    if (G.players[r.winner].cpu) sfx.foul(); else sfx.win();
    return;
  }
  if (r.foul) { toast('FOUL: ' + r.reason, C.red); sfx.foul(); }
  const prev = G.current;
  if (!practice() && !r.keepTurn) G.current = 1 - G.current;
  if (r.foul) { G.ballInHand = true; G.kitchen = false; }
  if (G.current !== prev) {
    const p = G.players[G.current];
    toast(G.mode === 'cpu' ? (p.cpu ? "CPU'S TURN" : 'YOUR TURN') : `${p.name}'S TURN`);
  }
  if (practice() && !onTableIds().some(id => id !== 0)) { G.phase = 'over'; G.winner = 0; return; }
  if (r.foul) toast('BALL IN HAND', C.gold);
  startTurn();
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
      else if (e.t === 'pocket') { sfx.pocket(); if (G.scene === 'game') vibrate(20); }
    }
    sim.events.length = 0;
  }
}

const lerpAngle = (a, b, t) => { let d = ((b - a + Math.PI * 3) % (Math.PI * 2)) - Math.PI; return a + d * t; };
const ease = t => (t >= 1 ? 1 : t * t * (3 - 2 * t));

const vibrate = ms => (window.PixelPoolNative ? window.PixelPoolNative.vibrate(ms) : navigator.vibrate?.(ms));

function update(dt) {
  G.time += dt;
  for (const d of G.dust) { d.x += d.vx * dt; d.y += d.vy * dt; d.life -= dt; }
  G.dust = G.dust.filter(d => d.life > 0);
  for (const t of G.toasts) t.t += dt;
  G.toasts = G.toasts.filter(t => t.t < t.dur);
  if (G.scene === 'title') return updateDemo(dt);
  if (G.paused) return;
  if (G.phase === 'moving') { stepSim(dt); if (!sim.moving()) endShot(); }
  else if (G.phase === 'chalk') updateChalk(dt);
  else if (G.phase === 'strike') {
    G.strikeT += dt / 0.07;
    if (G.strikeT >= 1) fire();
  } else if (G.phase === 'cpu') updateCpu(dt);
  else if (G.phase === 'over') G.overT += dt;
}

function updateChalk(dt) {
  G.chalkT += dt;
  // blue chalk dust falling off the tip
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
  const ctx = { groups: [null, null], current: 0, breakShot: G.demoCtx.breakShot, practice: true, onTable: onTableIds() };
  const plan = planShot(sim, ctx, 'hard');
  sim.resetShot();
  sim.shoot(plan.angle, plan.power, plan.spinX, plan.spinY);
  G.demoCtx.breakShot = false; G.demoT = 0; G.acc = 0;
}

// ---------------------------------------------------------------- input
const pointers = new Map();
function toGame(e) {
  const r = canvas.getBoundingClientRect();
  return { x: (e.clientX - r.left) * W / r.width, y: (e.clientY - r.top) * H / r.height };
}
const inRect = (p, r) => p.x >= r.x && p.x < r.x + r.w && p.y >= r.y && p.y < r.y + r.h;
let buttons = []; // rebuilt each frame by overlay drawing

function setSpin(p) {
  const s = UI.spin; let dx = (p.x - s.cx) / s.r, dy = (p.y - s.cy) / s.r;
  const l = Math.hypot(dx, dy); if (l > 0.8) { dx *= 0.8 / l; dy *= 0.8 / l; }
  G.spinX = dx; G.spinY = dy;
}
function aimAt(p) {
  const u = p.x - TX, v = p.y - TY, c = sim.cue;
  if (Math.hypot(u - c.x, v - c.y) > 3) G.aim = Math.atan2(v - c.y, u - c.x);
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
  for (const b of buttons) if (inRect(p, b)) { sfx.ui(); b.fn(); return; }
  if (G.scene !== 'game' || G.paused) return;
  if (G.phase === 'over') { if (G.overT > 0.8) { G.scene = 'title'; G.demoCtx = null; } return; }
  if (inRect(p, UI.menu)) { sfx.ui(); G.paused = true; return; }
  if (G.phase !== 'aim') return;
  canvas.setPointerCapture(e.pointerId);
  let role;
  if (inRect(p, UI.chalk)) { startChalk(); return; }
  if (Math.hypot(p.x - UI.spin.cx, p.y - UI.spin.cy) <= UI.spin.r + 3) { role = { k: 'spin' }; setSpin(p); }
  else if (inRect(p, UI.power)) role = { k: 'power', x0: p.x };
  else if (inRect(p, UI.wheel)) role = { k: 'wheel', lx: p.x };
  else if (p.y > HUD_T && p.y < H - HUD_B) {
    const c = sim.cue, cx = c.x + TX, cy = c.y + TY;
    if (G.ballInHand && Math.hypot(p.x - cx, p.y - cy) < 14) role = { k: 'place', ox: cx - p.x, oy: cy - p.y };
    else { role = { k: 'aim' }; aimAt(p); }
  }
  if (role) pointers.set(e.pointerId, role);
});
canvas.addEventListener('pointermove', e => {
  const role = pointers.get(e.pointerId);
  if (!role || G.phase !== 'aim') return;
  const p = toGame(e);
  if (role.k === 'spin') setSpin(p);
  else if (role.k === 'aim') aimAt(p);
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
  if (G.scene !== 'game' || G.phase !== 'aim') return;
  if (e.key === 'c' || e.key === 'C') return startChalk();
  if (e.key === 'ArrowLeft') G.aim -= e.shiftKey ? 0.002 : 0.02;
  if (e.key === 'ArrowRight') G.aim += e.shiftKey ? 0.002 : 0.02;
  if (e.key === 'ArrowUp') G.power = Math.min(1, G.power + 0.05);
  if (e.key === 'ArrowDown') G.power = Math.max(0, G.power - 0.05);
  if (e.key === ' ' && G.power > 0.02) { G.phase = 'strike'; G.strikeT = 0; }
});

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
  if (tr.hit && !G.breakShot) ok = legalTargets(onTableIds(), G.players[G.current].group).includes(tr.hit.id);
  fb.ring(gx, gy, BR, ok ? C.white : C.red);
  if (tr.hit) {
    const b = tr.hit, nx = b.x + TX - gx, ny = b.y + TY - gy, l = Math.hypot(nx, ny) || 1;
    const ux = nx / l, uy = ny / l, cos = Math.abs(ux * tr.dx + uy * tr.dy);
    const len = 8 + 26 * cos;
    fb.line(b.x + TX + ux * (BR + 1), b.y + TY + uy * (BR + 1), b.x + TX + ux * (BR + len), b.y + TY + uy * (BR + len), ok ? C.gold : C.red);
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
  drawCue(fb, mat, t.x, t.y, t.dx, t.dy, 160, tipColor(p.chalk ?? 1));
  for (const d of G.dust) fb.px(d.x, d.y, (d.x + d.y) & 1 ? C.white : 0xffff8c5c);
  if (G.phase === 'chalk') {
    // rub the cube back and forth over the tip
    const k = Math.sin(G.chalkT * 26) * 2.5, nx = -t.dy, ny = t.dx;
    drawChalk(fb, t.x + t.dx * 3 + nx * k, t.y + t.dy * 3 + ny * k, 7);
  }
}

function panel(x, y, w, h, fill = C.hud) {
  fb.rect(x, y, w, h, fill);
  fb.rect(x + 1, y + 1, w - 2, 1, C.hud2);
  fb.box(x, y, w, h, C.ink);
}

function button(x, y, w, h, label, fn, color = C.gold) {
  fb.rect(x, y + 2, w, h, C.ink);
  fb.rect(x, y, w, h, C.ink);
  fb.rect(x + 1, y + 1, w - 2, h - 2, color);
  fb.rect(x + 1, y + h - 4, w - 2, 3, shade(color));
  fb.rect(x + 2, y + 1, w - 4, 1, C.white);
  drawTextC(fb, x + w / 2, y + Math.floor(h / 2) - 3, label, C.ink);
  buttons.push({ x, y, w, h: h + 2, fn });
}
function shade(c) { // darken a packed colour ~30%
  const r = c & 255, g = (c >> 8) & 255, b = (c >> 16) & 255;
  return (0xff000000 | ((b * 0.68) << 16) | ((g * 0.68) << 8) | (r * 0.68)) >>> 0;
}

function drawTopHud() {
  fb.rect(0, 0, W, HUD_T, C.hud);
  fb.rect(0, HUD_T - 1, W, 1, C.ink);
  fb.rect(0, HUD_T - 2, W, 1, C.hud2);
  G.players.forEach((p, i) => {
    const active = i === G.current && G.phase !== 'over';
    const blink = Math.floor(G.time * 3) % 2;
    const label = (active && blink ? '>' : ' ') + p.name;
    const x = i === 0 ? 4 : W - 4 - textWidth(label);
    drawText(fb, x, 5, label, active ? C.gold : C.dim);
    if (p.tag) { // CPU difficulty, shown next to the name
      const tw = textWidth(p.tag), tx = i === 0 ? x + textWidth(label) + 4 : x - tw - 4;
      const col = { EASY: C.green, MEDIUM: C.gold, HARD: C.red }[p.tag] || C.dim;
      fb.rect(tx - 2, 3, tw + 4, 9, C.ink);
      drawText(fb, tx, 5, p.tag, col);
    }
    // remaining balls of the player's group
    let ids;
    if (practice()) ids = onTableIds().filter(id => id !== 0);
    else ids = p.group ? groupIds(p.group).filter(id => sim.ball(id).state === 'table') : null;
    if (ids && p.group && !ids.length) ids = [8];
    if (!ids) { drawText(fb, i === 0 ? 6 : W - 6 - textWidth('OPEN'), 14, 'OPEN', C.dim); return; }
    const max = practice() ? 15 : 7;
    ids.slice(0, max).forEach((id, k) => {
      const step = practice() ? 6 : 7; // practice lists up to 15 balls: keep clear of the pause button
      const bx = i === 0 ? 5 + k * step : W - 7 - k * step;
      drawBall(fb, id, bx, 17.5, 2.6);
    });
  });
  if (practice()) drawText(fb, W - 4 - textWidth('PRACTICE'), 5, 'PRACTICE', C.dim);
  // menu button
  const m = UI.menu;
  panel(m.x, m.y, m.w, m.h, C.hud2);
  fb.rect(m.x + 5, m.y + 4, 2, 6, C.text); fb.rect(m.x + 9, m.y + 4, 2, 6, C.text);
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
  fb.line(s.cx - s.r + 3, s.cy, s.cx + s.r - 3, s.cy, C.white, [1, 1]);
  fb.line(s.cx, s.cy - s.r + 3, s.cx, s.cy + s.r - 3, C.white, [1, 1]);
  const dx = s.cx + G.spinX * s.r, dy = s.cy + G.spinY * s.r;
  fb.circle(dx, dy, 3.2, C.ink); fb.circle(dx, dy, 2.2, C.red);
  // chalk: cube icon + 4-segment meter; nags when low
  const ch = UI.chalk, chalk = G.players[G.current].chalk ?? 1;
  const low = chalk < MISCUE_BELOW, blink = low && Math.floor(G.time * 3) % 2;
  drawTextC(fb, ch.x + ch.w / 2 + 1, y0 + 8, 'CHALK', active ? (low ? C.red : C.text) : C.dim);
  fb.rect(ch.x, ch.y, ch.w, ch.h, C.ink);
  fb.rect(ch.x + 1, ch.y + 1, ch.w - 2, ch.h - 2, blink && active ? C.red : C.hud2);
  fb.rect(ch.x + 1, ch.y + 1, ch.w - 2, 1, C.dim);
  drawChalk(fb, ch.x + ch.w / 2, ch.y + 10, 9);
  for (let k = 0; k < 4; k++) {
    const on = chalk > k / 4 + 0.01;
    fb.rect(ch.x + 3 + k * 4.5, ch.y + ch.h - 6, 3, 3, on ? (low ? C.red : 0xffff8c5c) : C.ink);
  }
  // power
  const p = UI.power;
  drawText(fb, p.x + 5, y0 + 8, 'POWER', lc);
  drawText(fb, p.x + p.w - textWidth(Math.round(G.power * 100) + '%'), y0 + 8, Math.round(G.power * 100) + '%', G.power > 0 ? C.gold : C.dim);
  fb.rect(p.x, p.y, p.w, p.h, C.ink);
  fb.rect(p.x + 1, p.y + 1, p.w - 2, p.h - 2, C.hud2);
  const fw = Math.round((p.w - 2) * G.power);
  for (let i = 0; i < fw; i++) {
    const f = i / (p.w - 2);
    const col = f < 0.5 ? [C.felt[0], C.green, C.green] : f < 0.8 ? [C.wood[1], C.gold, C.gold] : [C.felt[0], C.red, C.red];
    fb.rect(p.x + 1 + i, p.y + 1, 1, p.h - 2, col[1]);
    fb.rect(p.x + 1 + i, p.y + 1, 1, 2, C.white);
    fb.rect(p.x + 1 + i, p.y + p.h - 5, 1, 4, shade(col[1]));
  }
  for (let k = 1; k < 10; k++) fb.rect(p.x + Math.round(k * p.w / 10), p.y + p.h - 4, 1, 3, C.ink);
  if (G.power === 0 && active) {
    const bob = Math.floor(G.time * 4) % 3;
    drawTextC(fb, p.x + p.w / 2 + bob, p.y + 10, 'DRAG >>', C.dim);
  }
  // fine aim wheel
  const w = UI.wheel;
  drawTextC(fb, w.x + w.w / 2, y0 + 8, 'FINE', lc);
  fb.rect(w.x, w.y, w.w, w.h, C.ink);
  for (let i = 1; i < w.w - 1; i++) {
    const f = (i - w.w / 2) / (w.w / 2);
    const band = Math.abs(f) < 0.35 ? C.wood[2] : Math.abs(f) < 0.75 ? C.wood[1] : C.wood[0];
    fb.rect(w.x + i, w.y + 1, 1, w.h - 2, band);
  }
  for (let k = 0; k < 12; k++) {
    const ang = ((k / 12) * Math.PI * 2 + G.wheel * 0.08) % (Math.PI * 2);
    if (ang > Math.PI) continue;
    const xx = w.x + w.w / 2 - Math.cos(ang) * (w.w / 2 - 2);
    fb.rect(xx, w.y + 3, 1, w.h - 6, C.ink);
  }
}

function drawToasts() {
  let y = TY + TL / 2 - 30;
  for (const t of G.toasts) {
    const s = t.big ? 2 : 1, tw = textWidth(t.text, s) + 10, th = 5 * s + 8;
    const slide = Math.min(1, t.t * 8), alphaOut = t.dur - t.t < 0.15;
    if (alphaOut && Math.floor(G.time * 30) % 2) { y += th + 3; continue; }
    const x = Math.round(W / 2 - tw / 2 + (1 - slide) * 30);
    panel(x, y, tw, th);
    drawText(fb, x + 5, y + 4, t.text, t.color, s);
    y += th + 3;
  }
}

function drawOverlayDim() {
  for (let y = 0; y < H; y++) for (let x = (y & 1); x < W; x += 2) fb.u32[y * W + x] = C.ink;
}

function goldTitle(text, cy, s) {
  const tw = textWidth(text, s), x = Math.round(W / 2 - tw / 2);
  drawText(fb, x + 2, cy + 3, text, C.ink, s);
  drawText(fb, x, cy, text, C.gold, s, C.ink);
  // cel band on the lower part of the letters
  const darker = shade(C.gold);
  for (let y = cy + Math.ceil(s * 3.2); y < cy + 5 * s; y++)
    for (let xx = x; xx < x + tw; xx++) if (fb.u32[y * W + xx] === C.gold) fb.u32[y * W + xx] = darker;
  for (let xx = x; xx < x + tw; xx++) if (fb.u32[cy * W + xx] === C.gold) fb.u32[cy * W + xx] = C.white;
}

function drawTitle() {
  drawOverlayDim();
  const cy = Math.round(H * 0.18);
  goldTitle('PIXEL', cy, 6);
  goldTitle('POOL', cy + 38, 6);
  drawTextC(fb, W / 2, cy + 80, 'A CEL-SHADED 8-BALL GAME', C.text, 1, C.ink);
  const bx = W / 2 - 55, by = Math.round(H * 0.5);
  if (G.menu === 'cpu') return drawDifficultyMenu(bx, by - 14);
  button(bx, by, 110, 20, 'VS CPU', () => { G.menu = 'cpu'; });
  button(bx, by + 28, 110, 20, '2 PLAYERS', () => newGame('2p'));
  button(bx, by + 56, 110, 20, 'PRACTICE', () => newGame('practice'), C.green);
  button(bx, by + 84, 110, 20, isMuted() ? 'SOUND: OFF' : 'SOUND: ON', () => setMuted(!isMuted()), C.dim);
  button(bx, by + 112, 110, 20, G.miscues ? 'MISCUES: ON' : 'MISCUES: OFF', toggleMiscues, C.dim);
  drawTextC(fb, W / 2, H - 14, 'AIM: TAP TABLE   SHOOT: DRAG POWER', C.dim, 1, C.ink);
}

const LEVELS = [
  ['easy', C.green, 'STILL LEARNING THE GAME'],
  ['medium', C.gold, 'A FAIR FIGHT'],
  ['hard', C.red, 'PLAYS SAFE AND FOR POSITION'],
];
function drawDifficultyMenu(bx, by) {
  drawTextC(fb, W / 2, by - 4, 'CPU DIFFICULTY', C.text, 1, C.ink);
  LEVELS.forEach(([id, col, desc], k) => {
    const y = by + 10 + k * 36;
    button(bx, y, 110, 20, DIFFICULTY[id].label, () => { setDifficulty(id); G.menu = 'main'; newGame('cpu'); }, col);
    if (G.difficulty === id) { // remembered choice
      drawText(fb, bx - 8, y + 7, '>', C.white, 1, C.ink);
      drawText(fb, bx + 114, y + 7, '<', C.white, 1, C.ink);
    }
    drawTextC(fb, W / 2, y + 25, desc, C.dim, 1, C.ink);
  });
  button(bx + 25, by + 10 + 3 * 36 + 2, 60, 18, 'BACK', () => { G.menu = 'main'; }, C.dim);
}

function drawPause() {
  drawOverlayDim();
  const bx = W / 2 - 55, by = Math.round(H * 0.35);
  panel(bx - 10, by - 26, 130, 164);
  drawTextC(fb, W / 2, by - 16, 'PAUSED', C.gold, 1);
  button(bx, by, 110, 20, 'RESUME', () => { G.paused = false; });
  button(bx, by + 28, 110, 20, 'RESTART', () => newGame(G.mode));
  button(bx, by + 56, 110, 20, isMuted() ? 'SOUND: OFF' : 'SOUND: ON', () => setMuted(!isMuted()), C.dim);
  button(bx, by + 84, 110, 20, G.miscues ? 'MISCUES: ON' : 'MISCUES: OFF', toggleMiscues, C.dim);
  button(bx, by + 112, 110, 20, 'MAIN MENU', () => { G.scene = 'title'; G.paused = false; G.demoCtx = null; }, C.red);
}

function drawOver() {
  if (G.overT < 0.4) return;
  drawOverlayDim();
  const p = G.players[G.winner];
  const msg = practice() ? 'CLEARED!' : G.mode === 'cpu' ? (p.cpu ? 'CPU WINS' : 'YOU WIN!') : `${p.name} WINS!`;
  const y = Math.round(H * 0.38);
  panel(18, y - 14, W - 36, 74);
  goldTitle(msg, y, 3);
  if (G.overReason) drawTextC(fb, W / 2, y + 22, G.overReason, C.red);
  if (G.overT > 0.8 && Math.floor(G.time * 2) % 2) drawTextC(fb, W / 2, y + 40, 'TAP TO CONTINUE', C.text);
}

function draw() {
  buttons = [];
  fb.u32.set(tableLayer);
  if (G.scene === 'game') {
    const aiming = G.phase === 'aim' || G.phase === 'cpu' || G.phase === 'strike' || G.phase === 'chalk';
    if (aiming && sim.cue.state === 'table') drawAim();
    drawBalls();
    if (aiming && G.ballInHand && G.phase === 'aim' && Math.floor(G.time * 3) % 2)
      fb.ring(sim.cue.x + TX, sim.cue.y + TY, BR + 3, C.gold, true);
    if (aiming) drawStick();
    drawTopHud();
    drawBottomHud();
    drawToasts();
    if (G.phase === 'over') drawOver();
    if (G.paused) drawPause();
  } else {
    drawBalls();
    fb.rect(0, 0, W, HUD_T, C.hud); fb.rect(0, HUD_T - 1, W, 1, C.ink);
    fb.rect(0, H - HUD_B, W, HUD_B, C.hud); fb.rect(0, H - HUD_B, W, 1, C.ink);
    drawTitle();
  }
  ctx2d.putImageData(img, 0, 0);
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
window.__pool = { G, sim, newGame, tick: (n, dt = 1 / 60) => { for (let i = 0; i < n; i++) update(dt); } };

// Hooks used by the Android app (android/): Back toggles the pause menu,
// and the game pauses when the app goes to the background.
const canPause = () => G.scene === 'game' && G.phase !== 'over';
window.__onBack = () => {
  if (G.paused) { G.paused = false; return true; }
  if (G.scene === 'title' && G.menu !== 'main') { G.menu = 'main'; return true; }
  if (canPause()) { G.paused = true; return true; }
  return false;
};
window.__onAppPause = () => { if (canPause()) G.paused = true; };

const nativeApp = navigator.userAgent.includes('PixelPoolApp');
if (!nativeApp && 'serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
