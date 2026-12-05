// Development only: runs the online server and also serves the game files,
// so the game can be tried in a desktop browser at http://localhost:8080.
// Players use the official apps; this is not a way to host the game.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServer, APP_ORIGIN } from '../server/server.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SERVE = ['index.html', 'src', 'icons'];
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.png': 'image/png' };

function serveStatic(req, res) {
  let rel;
  try { rel = decodeURIComponent(new URL(req.url, 'http://x').pathname).replace(/^\/+/, '') || 'index.html'; }
  catch (e) { res.writeHead(400).end(); return; }
  const file = path.resolve(ROOT, rel);
  if (!file.startsWith(ROOT + path.sep) || !SERVE.includes(path.relative(ROOT, file).split(path.sep)[0])) { res.writeHead(404).end('not found'); return; }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404).end('not found'); return; }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' }).end(data);
  });
}

const port = +process.env.PORT || 8080;
const origins = [APP_ORIGIN, `http://localhost:${port}`, `http://127.0.0.1:${port}`];
startServer(port, { origins, onRequest: serveStatic })
  .then(() => console.log(`Pixel Pool (development): http://localhost:${port}`));
