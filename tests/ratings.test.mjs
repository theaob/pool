import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Ratings, pairUp, START } from '../server/ratings.mjs';
import { startServer } from '../server/server.mjs';

const id = n => n.toString(16).padStart(32, '0');

test('ratings: elo, provisional games, seeds and saving', () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'pp-')), 'r.json');
  const r = new Ratings(file);
  assert.equal(r.get(id(1)).r, START);
  assert.equal(r.get(id(2), { hard: 3 }).r, START + 150);          // beat the CPU on hard
  assert.equal(r.get(id(2), { hard: 0 }).r, START + 150);          // seed only counts once
  r.record(id(1), id(3));                                          // even game, both new: +-20
  assert.deepEqual([r.rating(id(1)), r.rating(id(3))], [START + 20, START - 20]);
  for (let i = 0; i < 12; i++) r.record(id(4), id(5));
  const before = r.rating(id(4)); r.record(id(4), id(5));
  assert.ok(r.rating(id(4)) - before < 10, 'settles after the provisional games');
  r.flush();
  assert.equal(new Ratings(file).rating(id(1)), START + 20);
  assert.ok(!fs.readFileSync(file, 'utf8').includes(id(1)), 'ids are stored hashed');
});

test('matchmaking: close ratings first, wider with waiting, never yourself', () => {
  const now = 100000, e = (n, rating, wait = 0) => ({ id: id(n), rating, since: now - wait * 1000 });
  let q = [e(1, 1000), e(2, 1600), e(3, 1050), e(4, 1550)];
  const pairs = pairUp(q, now).map(p => p.map(x => x.rating).sort((a, b) => a - b));
  assert.deepEqual(pairs.sort(), [[1000, 1050], [1550, 1600]]);
  q = [e(1, 1000), e(2, 1400)];
  assert.equal(pairUp(q, now).length, 0);                          // too far apart for now
  q = [e(1, 1000, 13), e(2, 1400)];
  assert.equal(pairUp(q, now).length, 1);                          // waited long enough
  q = [e(1, 900, 40), e(2, 2000)];
  assert.equal(pairUp(q, now).length, 1);                          // after 30 s anyone will do
  q = [e(1, 1000), e(1, 1000)];
  assert.equal(pairUp(q, now).length, 0);
});

const open = url => new Promise((res, rej) => {
  const ws = new WebSocket(url), inbox = [], waiters = [];
  ws.onmessage = e => { const m = JSON.parse(e.data); const w = waiters.shift(); if (w) w(m); else inbox.push(m); };
  ws.next = () => new Promise(r => { const m = inbox.shift(); if (m) r(m); else waiters.push(r); });
  ws.put = m => ws.send(JSON.stringify(m));
  ws.onopen = () => res(ws); ws.onerror = rej;
});

test('server: quick match pairs beginners and rates agreed results', async () => {
  const server = await startServer(0, { ratingsFile: '' });
  const url = `ws://localhost:${server.address().port}/ws`, R = server.ratings;
  R.get(id(9)).r = 1700; R.get(id(9)).n = 30;                      // an experienced player
  try {
    const pro = await open(url), a = await open(url), b = await open(url);
    pro.put({ t: 'quick', id: id(9) }); assert.equal((await pro.next()).t, 'queued');
    a.put({ t: 'quick', id: id(1) }); assert.equal((await a.next()).t, 'queued');
    b.put({ t: 'quick', id: id(2) }); assert.equal((await b.next()).t, 'queued');
    const [sa, sb] = [await a.next(), await b.next()];             // the two beginners meet
    assert.deepEqual([sa.t, sb.t, sa.code], ['start', 'start', sb.code]);
    const host = sa.seat === 0 ? a : b, guest = host === a ? b : a;
    host.put({ t: 'rack', snap: [] }); assert.equal((await guest.next()).t, 'rack');
    // the host's id wins; both report it
    host.put({ t: 'over', winner: 0 }); guest.put({ t: 'over', winner: 0 });
    await new Promise(r => setTimeout(r, 50));
    const hid = host === a ? id(1) : id(2), gid = host === a ? id(2) : id(1);
    assert.deepEqual([R.rating(hid), R.rating(gid)], [START + 20, START - 20]);
    // next game: the guest quits mid-game and loses it
    host.put({ t: 'rack', snap: [] }); await guest.next();
    guest.close();
    assert.equal((await host.next()).t, 'left');
    await new Promise(r => setTimeout(r, 50));
    assert.ok(R.rating(hid) > START + 20 && R.rating(gid) < START - 20);
    // the experienced player is still waiting, not yet matched with nobody
    assert.equal(R.rating(id(9)), 1700);
    pro.close(); host.close();
  } finally { server.close(); }
});

test('server: disagreeing reports and bad ids change nothing', async () => {
  const server = await startServer(0, { ratingsFile: '' });
  const url = `ws://localhost:${server.address().port}/ws`, R = server.ratings;
  try {
    const bad = await open(url);
    bad.put({ t: 'quick', id: 'nope' });
    assert.equal((await bad.next()).msg, 'PLEASE UPDATE THE APP');
    const a = await open(url), b = await open(url);
    a.put({ t: 'quick', id: id(11) }); await a.next();
    b.put({ t: 'quick', id: id(12) }); await b.next();
    const sa = await a.next(); await b.next();
    const host = sa.seat === 0 ? a : b, guest = host === a ? b : a;
    host.put({ t: 'rack', snap: [] }); await guest.next();
    host.put({ t: 'over', winner: 0 }); guest.put({ t: 'over', winner: 1 });
    await new Promise(r => setTimeout(r, 50));
    assert.deepEqual([R.rating(id(11)), R.rating(id(12))], [START, START]);
    // a friends' game (code) is never rated
    const c = await open(url), d = await open(url);
    c.put({ t: 'create', game: '8ball' }); const { code } = await c.next();
    d.put({ t: 'join', code }); await c.next(); await d.next();
    c.put({ t: 'rack', snap: [] }); await d.next();
    c.put({ t: 'over', winner: 0 }); d.put({ t: 'over', winner: 0 });
    a.close(); b.close(); bad.close(); c.close(); d.close();
  } finally { server.close(); }
});
