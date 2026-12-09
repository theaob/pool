// The AoB's Pixel Pool online server: relays matches between the official
// apps. It serves no game files. Zero dependencies (Node 18+).
// Run:  node server/server.mjs  [PORT=8080]
//
// Settings (environment variables, all optional):
//   PORT             listen port (8080)
//   ACCESS_KEY       if set, clients must connect to /ws?key=<ACCESS_KEY>
//   ALLOWED_ORIGINS  comma-separated web origins allowed to connect
//                    (default: only the apps, https://appassets.pixelpool.local)
//   TRUST_PROXY      1 = take the client IP from X-Forwarded-For (only behind
//                    your own reverse proxy, e.g. Caddy);
//                    cloudflare = from CF-Connecting-IP (behind a Cloudflare
//                    tunnel; don't expose the port any other way)
//   MAX_CONN_PER_IP  simultaneous connections per IP (8)
//   RATINGS_FILE     where hidden QUICK MATCH ratings are saved (JSON);
//                    in memory only if unset
//   ANDROID_CERT_SHA256  SHA-256 fingerprint(s) of the app's signing
//                    certificate, comma-separated; published in
//                    /.well-known/assetlinks.json so invite links open the
//                    app directly (Android App Links)
//
// Invite links: GET /join/1234 answers a small page that opens the app and
// joins game 1234 (the app also opens these links directly once verified).
//
// WebSocket endpoint /ws. Each match is a room with a 4-digit code:
//   client -> {t:'create', name, game}         server -> {t:'created', code}
//   client -> {t:'join', code, name}           both   -> {t:'start', seat, code, game, names}
//   client -> {t:'quick', id, seed}            server -> {t:'queued'}, later {t:'start', ...}
//     QUICK MATCH: pairs players by a hidden rating (server/ratings.mjs);
//     {t:'unqueue'} leaves the queue. In those rooms both players send
//     {t:'over', winner: seat} at the end of a game; when they agree, the
//     ratings move. Leaving during a game counts as a loss.
//   any other message is relayed to the other player in the room.
//   when a player disconnects the other gets {t:'left'}.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { Ratings, pairUp, validId } from './ratings.mjs';

const MAX_MSG = 64 * 1024, MAX_ROOMS = 5000, MAX_CONNS = 2000;
const ENV = process.env;
const ACCESS_KEY = ENV.ACCESS_KEY || '';
export const APP_ORIGIN = 'https://appassets.pixelpool.local';
const ORIGINS = (ENV.ALLOWED_ORIGINS || APP_ORIGIN).split(',').map(s => s.trim().replace(/\/$/, '')).filter(Boolean);
const TRUST_PROXY = ENV.TRUST_PROXY === 'cloudflare' ? 'cf' : ENV.TRUST_PROXY === '1';
const MAX_PER_IP = +ENV.MAX_CONN_PER_IP || 8;
const MSG_RATE = 40, MSG_BURST = 80;          // messages per second per connection
const JOIN_FAILS = 10, JOIN_WINDOW = 60000;    // wrong codes per IP per minute
const APP_ID = 'com.onurbaykal.pool';
const STORE = `https://play.google.com/store/apps/details?id=${APP_ID}`;
const CERTS = (ENV.ANDROID_CERT_SHA256 || '').split(',').map(s => s.trim().toUpperCase()).filter(Boolean);
const HERE = path.dirname(fileURLToPath(import.meta.url));
const ICON = [path.join(HERE, 'icon.png'), path.join(HERE, '../icons/icon-512.png')].find(f => fs.existsSync(f));
const ICON_DATA = ICON ? fs.readFileSync(ICON) : null;
// Privacy policy for the Google Play listing, served at /privacy
const PRIVACY = fs.existsSync(path.join(HERE, 'privacy.html')) ? fs.readFileSync(path.join(HERE, 'privacy.html'), 'utf8') : null;
const PAGE_HEADERS = {
  'Content-Type': 'text/html; charset=utf-8', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer',
  'X-Frame-Options': 'DENY', 'Cache-Control': 'no-store',
  'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; img-src 'self'; frame-ancestors 'none'",
};
const HEADERS = { 'Content-Type': 'text/plain', 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store' };

// The page behind an invite link, for when the app didn't open it directly:
// a button that opens the app (or the store if it isn't installed).
function invitePage(code, base) {
  const open = `intent://join/${code}#Intent;scheme=pixelpool;package=${APP_ID};S.browser_fallback_url=${encodeURIComponent(STORE)};end`;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Join my Pixel Pool game</title>
<meta property="og:title" content="Join my Pixel Pool game">
<meta property="og:description" content="Game code ${code}. Tap to join in the Pixel Pool app.">
${ICON_DATA && base ? `<meta property="og:image" content="${base}/icon.png">` : ''}
<style>
body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#1f1730;color:#f4ecd8;font:16px/1.4 system-ui,sans-serif;text-align:center}
main{padding:24px;max-width:320px}img{width:96px;height:96px;image-rendering:pixelated}
h1{font-size:20px;margin:12px 0 4px}.code{font:700 44px/1 monospace;letter-spacing:6px;color:#f7c948;margin:12px 0 20px}
a.b{display:block;padding:14px;border-radius:6px;background:#3ec46d;color:#10202a;font-weight:700;text-decoration:none;margin:10px 0}
a.s{background:#4a3d66;color:#f4ecd8}p{color:#a99cc0;font-size:14px}
</style></head><body><main>
${ICON_DATA ? '<img src="/icon.png" alt="">' : ''}
<h1>Join my Pixel Pool game</h1>
<div class="code">${code}</div>
<a class="b" href="${open}">Open in Pixel Pool</a>
<a class="b s" href="${STORE}">Get the app</a>
<p>Or open Pixel Pool, tap MULTIPLAYER &gt; ONLINE &gt; JOIN GAME and enter the code.</p>
</main></body></html>`;
}

// ------------------------------------------------------------ websocket
function frame(data, op = 1) {
  const p = Buffer.isBuffer(data) ? data : Buffer.from(data);
  const n = p.length, head = n < 126 ? 2 : n < 65536 ? 4 : 10, b = Buffer.alloc(head + n);
  b[0] = 0x80 | op;
  if (n < 126) b[1] = n;
  else if (n < 65536) { b[1] = 126; b.writeUInt16BE(n, 2); }
  else { b[1] = 127; b.writeBigUInt64BE(BigInt(n), 2); }
  p.copy(b, head);
  return b;
}

class Conn {
  constructor(sock, onMessage, onClose) {
    this.sock = sock; this.buf = Buffer.alloc(0); this.parts = []; this.open = true; this.alive = true;
    this.onMessage = onMessage; this.onClose = onClose;
    this.tokens = MSG_BURST; this.last = Date.now();
    sock.setNoDelay(true);
    sock.on('data', d => this.data(d));
    sock.on('close', () => this.closed());
    sock.on('error', () => this.closed());
  }
  send(obj) { if (this.open) this.sock.write(frame(JSON.stringify(obj))); }
  close(code = 1000) {
    if (!this.open) return;
    const b = Buffer.alloc(2); b.writeUInt16BE(code);
    this.sock.end(frame(b, 8));
    this.closed();
  }
  closed() { if (this.open) { this.open = false; this.sock.destroy(); this.onClose(this); } }
  data(d) {
    this.buf = Buffer.concat([this.buf, d]);
    while (this.buf.length >= 2) {
      const b0 = this.buf[0], b1 = this.buf[1], op = b0 & 15, fin = b0 & 0x80;
      if (!(b1 & 0x80)) return this.close(1002); // clients must mask
      let n = b1 & 127, off = 2;
      if (n === 126) { if (this.buf.length < 4) return; n = this.buf.readUInt16BE(2); off = 4; }
      else if (n === 127) { if (this.buf.length < 10) return; const big = this.buf.readBigUInt64BE(2); if (big > MAX_MSG) return this.close(1009); n = Number(big); off = 10; }
      if (n > MAX_MSG) return this.close(1009);
      if (this.buf.length < off + 4 + n) return;
      const mask = this.buf.subarray(off, off + 4), p = Buffer.from(this.buf.subarray(off + 4, off + 4 + n));
      for (let i = 0; i < n; i++) p[i] ^= mask[i & 3];
      this.buf = this.buf.subarray(off + 4 + n);
      this.alive = true;
      if (op === 8) return this.close();
      if (op === 9) { this.sock.write(frame(p, 10)); continue; }
      if (op === 10) continue;
      if (op === 1 || op === 0) {
        this.parts.push(p);
        if (this.parts.reduce((a, x) => a + x.length, 0) > MAX_MSG) return this.close(1009);
        if (fin) {
          const text = Buffer.concat(this.parts).toString('utf8'); this.parts = [];
          let msg; try { msg = JSON.parse(text); } catch (e) { continue; }
          const now = Date.now();
          this.tokens = Math.min(MSG_BURST, this.tokens + (now - this.last) / 1000 * MSG_RATE); this.last = now;
          if (--this.tokens < 0) return this.close(1008); // flooding
          if (msg && typeof msg === 'object' && !Array.isArray(msg) && typeof msg.t === 'string') this.onMessage(this, msg);
        }
      }
    }
  }
}

// ---------------------------------------------------------------- rooms
const rooms = new Map(); // code -> { players: [conn, conn?], game }
const joinFails = new Map(); // ip -> { n, t }
const perIp = new Map();     // ip -> open connections
const clean = s => String(s || '').toUpperCase().replace(/[^A-Z0-9 ]/g, '').slice(0, 8) || 'PLAYER';

function newCode() {
  for (let i = 0; i < 100; i++) {
    const c = String(1000 + crypto.randomInt(9000));
    if (!rooms.has(c)) return c;
  }
  return null;
}

const queue = []; // QUICK MATCH: [{ conn, id, rating, since }]
let ratings = new Ratings();

function unqueue(conn) {
  const i = queue.findIndex(e => e.conn === conn);
  if (i >= 0) queue.splice(i, 1);
}

function matchmake() {
  for (const [a, b] of pairUp(queue)) {
    const code = newCode();
    if (!code) { queue.push(a, b); return; }
    const room = { code, players: [a.conn, b.conn], game: '8ball', names: ['PLAYER', 'PLAYER'],
      rated: true, ids: [a.id, b.id], inGame: false, reports: [] };
    rooms.set(code, room); a.conn.room = b.conn.room = room;
    room.players.forEach((p, seat) => p.send({ t: 'start', seat, code, game: room.game, names: room.names }));
  }
}

// a rated game ended: both players' reports agree on the winner's seat
function settle(room, winner) {
  ratings.record(room.ids[winner], room.ids[1 - winner]);
  room.inGame = false; room.reports = [];
}

function leave(conn) {
  unqueue(conn);
  const room = conn.room; if (!room) return;
  conn.room = null;
  const other = room.players.find(p => p !== conn);
  if (room.rated && room.inGame && other) { // quitting a rated game loses it, unless the rival already said otherwise
    const os = room.players.indexOf(other), rep = room.reports[os];
    settle(room, rep === 0 || rep === 1 ? rep : os);
  }
  rooms.delete(room.code);
  if (other) { other.room = null; other.send({ t: 'left' }); }
}

function onMessage(conn, msg) {
  if (msg.t === 'create') {
    leave(conn);
    const code = rooms.size < MAX_ROOMS ? newCode() : null;
    if (!code) return conn.send({ t: 'error', msg: 'SERVER FULL' });
    const room = { code, players: [conn], game: msg.game === '9ball' ? '9ball' : '8ball', names: [clean(msg.name)] };
    rooms.set(code, room); conn.room = room;
    conn.send({ t: 'created', code, game: room.game });
  } else if (msg.t === 'join') {
    // slow down guessing of game codes
    const now = Date.now(), f = joinFails.get(conn.ip) || { n: 0, t: now };
    if (now - f.t > JOIN_WINDOW) { f.n = 0; f.t = now; }
    if (f.n >= JOIN_FAILS) return conn.send({ t: 'error', msg: 'TOO MANY TRIES' });
    const room = rooms.get(String(msg.code));
    if (!room || room.players.length !== 1 || room.players[0] === conn) {
      f.n++; joinFails.set(conn.ip, f);
      return conn.send({ t: 'error', msg: 'NO SUCH GAME' });
    }
    leave(conn);
    room.players.push(conn); room.names.push(clean(msg.name)); conn.room = room;
    room.players.forEach((p, seat) => p.send({ t: 'start', seat, code: room.code, game: room.game, names: room.names }));
  } else if (msg.t === 'quick') {
    leave(conn);
    if (!validId(msg.id)) return conn.send({ t: 'error', msg: 'PLEASE UPDATE THE APP' });
    for (const e of queue.filter(e => e.id === msg.id)) { unqueue(e.conn); e.conn.send({ t: 'error', msg: 'SEARCHING ELSEWHERE' }); }
    const seed = msg.seed && typeof msg.seed === 'object' ? { medium: +msg.seed.medium || 0, hard: +msg.seed.hard || 0 } : {};
    queue.push({ conn, id: msg.id, rating: ratings.get(msg.id, seed).r, since: Date.now() });
    conn.send({ t: 'queued' });
    matchmake();
  } else if (msg.t === 'unqueue') {
    unqueue(conn);
  } else if (msg.t === 'leave') {
    leave(conn);
  } else if (msg.t === 'over') {
    const room = conn.room;
    if (!room?.rated || !room.inGame || (msg.winner !== 0 && msg.winner !== 1)) return;
    const seat = room.players.indexOf(conn), other = room.reports[1 - seat];
    room.reports[seat] = msg.winner;
    if (other === 0 || other === 1) { if (other === msg.winner) settle(room, msg.winner); else { room.inGame = false; room.reports = []; } }
  } else if (conn.room) {
    if (msg.t === 'rack' && conn.room.rated && conn.room.players[0] === conn) { conn.room.inGame = true; conn.room.reports = []; }
    const other = conn.room.players.find(p => p !== conn);
    if (other) other.send(msg);
  }
}

// ---------------------------------------------------------------- server
function sameSecret(a, b) {
  const x = crypto.createHash('sha256').update(a).digest(), y = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(x, y);
}
function clientIp(req) {
  if (TRUST_PROXY === 'cf') { const f = String(req.headers['cf-connecting-ip'] || '').trim(); if (f) return f; }
  else if (TRUST_PROXY) { const f = String(req.headers['x-forwarded-for'] || '').split(',').pop().trim(); if (f) return f; }
  return req.socket.remoteAddress || '?';
}

// opts.origins replaces ALLOWED_ORIGINS; opts.onRequest handles other HTTP
// requests (only tools/dev.mjs uses it, to serve the game while developing).
export function startServer(port = 8080, opts = {}) {
  const conns = new Set(), origins = opts.origins || ORIGINS;
  ratings = new Ratings(opts.ratingsFile ?? ENV.RATINGS_FILE ?? '');
  const mm = setInterval(matchmake, 1000);
  const server = http.createServer((req, res) => {
    if (req.url === '/healthz') { res.writeHead(200, HEADERS).end('ok'); return; }
    if (req.method === 'GET' || req.method === 'HEAD') {
      const join = /^\/join\/(\d{4})\/?(\?.*)?$/.exec(req.url);
      if (join) {
        const host = /^[a-z0-9.-]+(:\d+)?$/i.test(req.headers.host || '') ? req.headers.host : '';
        const base = host && (/^(localhost|127\.)/.test(host) ? 'http://' : 'https://') + host;
        res.writeHead(200, PAGE_HEADERS).end(req.method === 'HEAD' ? '' : invitePage(join[1], base));
        return;
      }
      if (/^\/privacy(\.html)?\/?$/.test(req.url) && PRIVACY) {
        res.writeHead(200, PAGE_HEADERS).end(req.method === 'HEAD' ? '' : PRIVACY);
        return;
      }
      if (req.url === '/icon.png' && ICON_DATA) {
        res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=86400', 'X-Content-Type-Options': 'nosniff' }).end(ICON_DATA);
        return;
      }
      if (req.url === '/.well-known/assetlinks.json' && CERTS.length) {
        res.writeHead(200, { 'Content-Type': 'application/json', 'X-Content-Type-Options': 'nosniff' }).end(JSON.stringify([{
          relation: ['delegate_permission/common.handle_all_urls'],
          target: { namespace: 'android_app', package_name: APP_ID, sha256_cert_fingerprints: CERTS },
        }]));
        return;
      }
    }
    if (opts.onRequest) { opts.onRequest(req, res); return; }
    res.writeHead(404, HEADERS).end('not found');
  });
  server.on('upgrade', (req, sock) => {
    const key = req.headers['sec-websocket-key'];
    const url = new URL(req.url, 'http://x');
    if (url.pathname !== '/ws' || !key || req.headers.upgrade?.toLowerCase() !== 'websocket') { sock.destroy(); return; }
    const given = url.searchParams.get('key') || '', ip = clientIp(req);
    let deny = '';
    if (ACCESS_KEY && !sameSecret(given, ACCESS_KEY)) deny = given ? 'WRONG ACCESS KEY' : 'ACCESS KEY NEEDED';
    else if (req.headers.origin && !origins.includes(req.headers.origin)) deny = 'APP NOT ALLOWED';
    else if (conns.size >= MAX_CONNS || (perIp.get(ip) || 0) >= MAX_PER_IP) deny = 'TOO MANY CONNECTIONS';
    const accept = crypto.createHash('sha1').update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
    sock.on('error', () => {});
    sock.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n' +
      `Sec-WebSocket-Accept: ${accept}\r\n\r\n`);
    if (deny) { // tell the game why (a refused handshake only shows up as "failed")
      const code = Buffer.alloc(2); code.writeUInt16BE(1008);
      sock.write(frame(JSON.stringify({ t: 'error', msg: deny })));
      sock.end(frame(code, 8));
      setTimeout(() => sock.destroy(), 2000).unref();
      return;
    }
    const c = new Conn(sock, onMessage, cc => {
      conns.delete(cc); leave(cc);
      const n = (perIp.get(ip) || 1) - 1; if (n > 0) perIp.set(ip, n); else perIp.delete(ip);
    });
    c.ip = ip;
    perIp.set(ip, (perIp.get(ip) || 0) + 1);
    conns.add(c);
  });
  // keepalive: drop connections that stop answering
  const ping = setInterval(() => {
    for (const c of conns) {
      if (!c.alive) { c.closed(); continue; }
      c.alive = false;
      c.sock.write(frame(Buffer.alloc(0), 9));
    }
    const now = Date.now();
    for (const [ip, f] of joinFails) if (now - f.t > JOIN_WINDOW) joinFails.delete(ip);
  }, 20000);
  server.on('close', () => { clearInterval(ping); clearInterval(mm); ratings.flush(); });
  server.ratings = ratings;
  return new Promise(res => server.listen(port, () => res(server)));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = +process.env.PORT || 8080;
  startServer(port).then(server => {
    console.log(`Pixel Pool online server: ws://localhost:${port}/ws`);
    const bye = () => { server.ratings.flush(); process.exit(0); };
    process.on('SIGTERM', bye); process.on('SIGINT', bye);
  });
}
