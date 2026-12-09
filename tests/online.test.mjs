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

// opens /ws with a given Origin header; resolves to the refusal message or null
const refusal = (port, origin) => import('node:http').then(http => new Promise((res, rej) => {
  const req = http.request({ port, path: '/ws', headers: {
    Connection: 'Upgrade', Upgrade: 'websocket', Origin: origin,
    'Sec-WebSocket-Key': 'dGhlIHNhbXBsZSBub25jZQ==', 'Sec-WebSocket-Version': '13' } });
  req.on('upgrade', (r, sock, head) => {
    let got = false;
    const read = d => { got = true; sock.destroy(); res(JSON.parse(d.subarray(2, 2 + (d[1] & 127)).toString()).msg); };
    if (head.length) { read(head); return; }
    sock.once('data', read);
    setTimeout(() => { if (!got) { sock.destroy(); res(null); } }, 300);
  });
  req.on('error', rej); req.end();
}));

test('server: rooms, relay, leave, origins and no static files', async () => {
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
    // relay only: no game files, and only the apps' origin may connect
    assert.equal((await fetch(`http://localhost:${port}/`)).status, 404);
    assert.equal((await fetch(`http://localhost:${port}/src/main.js`)).status, 404);
    assert.equal(await (await fetch(`http://localhost:${port}/healthz`)).text(), 'ok');
    // invite links: a page that opens the app and joins that game
    const invite = await (await fetch(`http://localhost:${port}/join/4321`)).text();
    assert.match(invite, /intent:\/\/join\/4321#Intent;scheme=pixelpool;package=com\.onurbaykal\.pool;/);
    assert.equal((await fetch(`http://localhost:${port}/join/43210`)).status, 404);
    assert.equal((await fetch(`http://localhost:${port}/join/<b>`)).status, 404);
    // the Google Play privacy policy
    const privacy = await fetch(`http://localhost:${port}/privacy`);
    assert.equal(privacy.status, 200);
    assert.match(await privacy.text(), /Pixel Pool privacy policy/);
    assert.equal(await refusal(port, 'https://appassets.pixelpool.local'), null);
    assert.equal(await refusal(port, 'https://evil.example'), 'APP NOT ALLOWED');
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

test('server: access key, origin check, code guessing and flood limits', async () => {
  const { spawn } = await import('node:child_process');
  const port = 18000 + Math.floor(Math.random() * 1000);
  const proc = spawn(process.execPath, ['server/server.mjs'], {
    env: { ...process.env, PORT: String(port), ACCESS_KEY: 's3cret', ALLOWED_ORIGINS: 'https://ok.example', ANDROID_CERT_SHA256: 'ab:cd' },
  });
  await new Promise(r => proc.stdout.once('data', r));
  // the server says why it refuses, then closes; an accepted client gets a room
  const status = key => new Promise(res => {
    const ws = new WebSocket(`ws://localhost:${port}/ws${key ? '?key=' + key : ''}`);
    ws.onopen = () => ws.send(JSON.stringify({ t: 'create' }));
    ws.onmessage = e => { const m = JSON.parse(e.data); ws.close(); res(m.t === 'error' ? m.msg : m.t); };
    ws.onerror = () => res('failed');
  });
  try {
    assert.equal(await status(''), 'ACCESS KEY NEEDED');
    assert.equal(await status('wrong'), 'WRONG ACCESS KEY');
    assert.equal(await status('s3cret'), 'created');
    const url = `ws://localhost:${port}/ws?key=s3cret`;
    const a = await open(url);
    for (let i = 0; i < 10; i++) { a.put({ t: 'join', code: '0000' }); assert.equal((await a.next()).msg, 'NO SUCH GAME'); }
    a.put({ t: 'join', code: '0000' });
    assert.equal((await a.next()).msg, 'TOO MANY TRIES');
    a.close();
    const f = await open(url);
    const closed = new Promise(r => { f.onclose = r; });
    for (let i = 0; i < 500; i++) f.put({ t: 'aim' });
    await closed; // flooding gets the connection dropped
    const links = await (await fetch(`http://localhost:${port}/.well-known/assetlinks.json`)).json();
    assert.deepEqual(links[0].target, { namespace: 'android_app', package_name: 'com.onurbaykal.pool', sha256_cert_fingerprints: ['AB:CD'] });
    const res = await fetch(`http://localhost:${port}/healthz`);
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
  } finally { proc.kill(); }
});
