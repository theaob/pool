// Hidden skill ratings and matchmaking for QUICK MATCH. Players never see
// their rating; it only decides who plays whom, so beginners mostly meet
// beginners.
//
// A player is an anonymous random id made by the app (32 hex digits). Only a
// hash of it is stored. Ratings are Elo: everyone starts at 1000 (a little
// higher if they have beaten the CPU on medium or hard), moves fast for the
// first 10 rated games, then settles. Saved as JSON in RATINGS_FILE if set
// (the Docker image uses /data/ratings.json), otherwise kept in memory.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export const START = 1000, FLOOR = 100;
const PROVISIONAL = 10, K_NEW = 40, K = 20;
// how far apart two ratings may be, growing with the longer wait
const WINDOW0 = 100, WINDOW_GROW = 25, WINDOW_ANY = 30; // points, points/s, s until anyone

export const validId = id => typeof id === 'string' && /^[0-9a-f]{32}$/.test(id);
const key = id => crypto.createHash('sha256').update('pixelpool:' + id).digest('hex').slice(0, 32);

export class Ratings {
  constructor(file = '') {
    this.file = file; this.db = {}; this.timer = null;
    if (file) {
      try { this.db = JSON.parse(fs.readFileSync(file, 'utf8')) || {}; }
      catch (e) { if (e.code !== 'ENOENT') console.error('ratings: could not read', file, e.message); }
    }
  }
  // seed: what the app knows about the player's skill (CPU wins), used once
  get(id, seed = {}) {
    const k = key(id);
    if (!this.db[k]) {
      const bonus = seed.hard > 0 ? 150 : seed.medium > 0 ? 75 : 0;
      this.db[k] = { r: START + bonus, n: 0, t: Date.now() };
    }
    return this.db[k];
  }
  rating(id) { return this.get(id).r; }
  // winner and loser are player ids
  record(winner, loser) {
    const w = this.get(winner), l = this.get(loser);
    const ew = 1 / (1 + 10 ** ((l.r - w.r) / 400));
    const kw = w.n < PROVISIONAL ? K_NEW : K, kl = l.n < PROVISIONAL ? K_NEW : K;
    w.r = Math.round(w.r + kw * (1 - ew)); l.r = Math.max(FLOOR, Math.round(l.r - kl * (1 - ew)));
    w.n++; l.n++; w.t = l.t = Date.now();
    this.save();
  }
  save() {
    if (!this.file || this.timer) return;
    this.timer = setTimeout(() => { this.timer = null; this.flush(); }, 2000);
    this.timer.unref?.();
  }
  flush() {
    if (!this.file) return;
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      const tmp = this.file + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify(this.db));
      fs.renameSync(tmp, this.file);
    } catch (e) { console.error('ratings: could not save', this.file, e.message); }
  }
}

// Waiting players: [{ conn, id, rating, since }]. Returns pairs to start.
export function pairUp(queue, now = Date.now()) {
  const pairs = [], taken = new Set();
  const window = e => { const s = (now - e.since) / 1000; return s >= WINDOW_ANY ? Infinity : WINDOW0 + WINDOW_GROW * s; };
  // longest-waiting first, each takes the closest rating it is allowed to
  const order = [...queue].sort((a, b) => a.since - b.since);
  for (const a of order) {
    if (taken.has(a)) continue;
    let best = null, gap = Infinity;
    for (const b of order) {
      if (b === a || taken.has(b) || b.id === a.id) continue;
      const d = Math.abs(a.rating - b.rating);
      if (d <= Math.max(window(a), window(b)) && d < gap) { best = b; gap = d; }
    }
    if (best) { taken.add(a); taken.add(best); pairs.push([a, best]); }
  }
  for (const e of taken) queue.splice(queue.indexOf(e), 1);
  return pairs;
}
