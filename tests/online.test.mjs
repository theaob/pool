import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../server/server.mjs';

const open = url => new Promise((res, rej) => {
  const ws = new WebSocket(url), inbox = [], waiters = [];
  ws.onmessage = e => { const m = JSON.parse(e.data); const w = waiters.shift(); if (w) w(m); else inbox.push(m); };
  ws.next = () => new Promise(r => { const m = inbox.shift(); if (m) r(m); else waiters.push(r); });
  ws.put = m => ws.send(JSON.stringify(m));
  ws.onopen = () => res(ws); ws.onerror = rej;
});

test('server: rooms, relay, leave and static files', async () => {
  const server = await startServer(0);
  const port = server.address().port, url = `ws://localhost:${port}/ws`;
  try {
    const a = await open(url), b = await open(url);
    a.put({ t: 'create', game: '9ball', name: 'a' });
    const created = await a.next();
    assert.equal(created.t, 'created'); assert.match(created.code, /^\d{4}$/);
    b.put({ t: 'join', code: '0000' });
    assert.equal((await b.next()).t, 'error');
    b.put({ t: 'join', code: created.code });
    const [sa, sb] = [await a.next(), await b.next()];
    assert.deepEqual([sa.t, sa.seat, sb.seat, sb.game], ['start', 0, 1, '9ball']);
    a.put({ t: 'shot', a: 1.5 });
    assert.deepEqual(await b.next(), { t: 'shot', a: 1.5 });
    b.close();
    assert.equal((await a.next()).t, 'left');
    a.close();
    assert.equal((await fetch(`http://localhost:${port}/`)).status, 200);
    assert.equal((await fetch(`http://localhost:${port}/src/main.js`)).status, 200);
    assert.equal((await fetch(`http://localhost:${port}/package.json`)).status, 404);
    assert.equal((await fetch(`http://localhost:${port}/src/%2e%2e/package.json`)).status, 404);
  } finally { server.close(); }
});

test('items: buy, equip, achievement unlocks', async () => {
  globalThis.localStorage = { getItem: () => null, setItem() {} };
  const { save } = await import('../src/store.js');
  const { ITEMS, useItem, checkUnlocks, owns } = await import('../src/items.js');
  save.coins = 100;
  const blue = ITEMS.cloth.find(i => i.id === 'blue'), red = ITEMS.cloth.find(i => i.id === 'red');
  assert.equal(useItem('cloth', red).ok, false);          // too expensive
  assert.equal(useItem('cloth', blue).ok, true);
  assert.equal(save.coins, 0); assert.equal(save.equip.cloth, 'blue');
  const gold = ITEMS.cue.find(i => i.id === 'gold');
  assert.equal(useItem('cue', gold).ok, false);            // locked
  save.stats.wins.hard = 1;
  assert.deepEqual(checkUnlocks(), ['GOLDEN']);
  assert.ok(owns('cue', 'gold'));
  assert.equal(useItem('cue', gold).ok, true);
});
