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
//
// WebSocket endpoint /ws. Each match is a room with a 4-digit code:
//   client -> {t:'create', name, game}         server -> {t:'created', code}
//   client -> {t:'join', code, name}           both   -> {t:'start', seat, code, game, names}
//   any other message is relayed to the other player in the room.
//   when a player disconnects the other gets {t:'left'}.
import http from 'node:http';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const MAX_MSG = 64 * 1024, MAX_ROOMS = 5000, MAX_CONNS = 2000;
const ENV = process.env;
const ACCESS_KEY = ENV.ACCESS_KEY || '';
export const APP_ORIGIN = 'https://appassets.pixelpool.local';
const ORIGINS = (ENV.ALLOWED_ORIGINS || APP_ORIGIN).split(',').map(s => s.trim().replace(/\/$/, '')).filter(Boolean);
const TRUST_PROXY = ENV.TRUST_PROXY === 'cloudflare' ? 'cf' : ENV.TRUST_PROXY === '1';
const MAX_PER_IP = +ENV.MAX_CONN_PER_IP || 8;
const MSG_RATE = 40, MSG_BURST = 80;          // messages per second per connection
const JOIN_FAILS = 10, JOIN_WINDOW = 60000;    // wrong codes per IP per minute
const HEADERS = { 'Content-Type': 'text/plain', 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store' };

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

function leave(conn) {
  const room = conn.room; if (!room) return;
  conn.room = null;
  const other = room.players.find(p => p !== conn);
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
  } else if (msg.t === 'leave') {
    leave(conn);
  } else if (conn.room) {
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
  const server = http.createServer((req, res) => {
    if (req.url === '/healthz') { res.writeHead(200, HEADERS).end('ok'); return; }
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
  server.on('close', () => clearInterval(ping));
  return new Promise(res => server.listen(port, () => res(server)));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = +process.env.PORT || 8080;
  startServer(port).then(() => console.log(`Pixel Pool online server: ws://localhost:${port}/ws`));
}
