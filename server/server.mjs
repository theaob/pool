// Pixel Pool server: serves the game and relays online matches.
// Zero dependencies (Node 18+). Run:  node server/server.mjs  [PORT=8080]
//
// WebSocket endpoint /ws. Each match is a room with a 4-digit code:
//   client -> {t:'create', name, game}         server -> {t:'created', code}
//   client -> {t:'join', code, name}           both   -> {t:'start', seat, code, game, names}
//   any other message is relayed to the other player in the room.
//   when a player disconnects the other gets {t:'left'}.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SERVE = ['index.html', 'manifest.webmanifest', 'sw.js', 'src', 'icons'];
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json',
  '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml', '.css': 'text/css' };
const MAX_MSG = 64 * 1024, MAX_ROOMS = 5000;

function serveStatic(req, res) {
  let rel;
  try { rel = decodeURIComponent(new URL(req.url, 'http://x').pathname).replace(/^\/+/, '') || 'index.html'; }
  catch (e) { res.writeHead(400).end(); return; }
  const file = path.resolve(ROOT, rel);
  const top = path.relative(ROOT, file).split(path.sep)[0];
  if (!file.startsWith(ROOT + path.sep) || !SERVE.includes(top)) { res.writeHead(404).end('not found'); return; }
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) { res.writeHead(404).end('not found'); return; }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    fs.createReadStream(file).pipe(res);
  });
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
          if (msg && typeof msg === 'object' && typeof msg.t === 'string') this.onMessage(this, msg);
        }
      }
    }
  }
}

// ---------------------------------------------------------------- rooms
const rooms = new Map(); // code -> { players: [conn, conn?], game }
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
    const room = rooms.get(String(msg.code));
    if (!room || room.players.length !== 1 || room.players[0] === conn) return conn.send({ t: 'error', msg: 'NO SUCH GAME' });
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
export function startServer(port = 8080) {
  const conns = new Set();
  const server = http.createServer((req, res) => {
    if (req.url === '/healthz') { res.writeHead(200, { 'Content-Type': 'text/plain' }).end(`ok ${rooms.size}`); return; }
    serveStatic(req, res);
  });
  server.on('upgrade', (req, sock) => {
    const key = req.headers['sec-websocket-key'];
    if (new URL(req.url, 'http://x').pathname !== '/ws' || !key || req.headers.upgrade?.toLowerCase() !== 'websocket') { sock.destroy(); return; }
    const accept = crypto.createHash('sha1').update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
    sock.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n' +
      `Sec-WebSocket-Accept: ${accept}\r\n\r\n`);
    const c = new Conn(sock, onMessage, cc => { conns.delete(cc); leave(cc); });
    conns.add(c);
  });
  // keepalive: drop connections that stop answering
  const ping = setInterval(() => {
    for (const c of conns) {
      if (!c.alive) { c.closed(); continue; }
      c.alive = false;
      c.sock.write(frame(Buffer.alloc(0), 9));
    }
  }, 20000);
  server.on('close', () => clearInterval(ping));
  return new Promise(res => server.listen(port, () => res(server)));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = +process.env.PORT || 8080;
  startServer(port).then(() => console.log(`Pixel Pool on http://localhost:${port}  (online play: ws://localhost:${port}/ws)`));
}
