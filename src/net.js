// WebSocket client for online matches (protocol in server/server.mjs).
import { ONLINE_SERVER, ONLINE_KEY } from './config.js';

const KEY = 'pixelpool.server', ACCESS = 'pixelpool.key';
// A private server (ACCESS_KEY set) needs ?key=... on the address. Opening
// the game as https://your-server/?key=... remembers the key for next time.
function accessKey() {
  let k = '';
  try {
    k = new URLSearchParams(location.search).get('key') || '';
    if (k) localStorage.setItem(ACCESS, k); else k = localStorage.getItem(ACCESS) || '';
  } catch (e) { /* no storage */ }
  return k || ONLINE_KEY;
}
export function serverUrl() {
  let u = '';
  try { u = localStorage.getItem(KEY) || ''; } catch (e) { /* no storage */ }
  // a page loaded from a server talks to that server; the app uses the config
  if (!u && (location.protocol === 'http:' || location.protocol === 'https:') && !location.host.endsWith('.pixelpool.local'))
    u = (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws';
  u = u || ONLINE_SERVER;
  const k = u && !/[?&]key=/.test(u) ? accessKey() : '';
  return k ? u + (u.includes('?') ? '&' : '?') + 'key=' + encodeURIComponent(k) : u;
}
export function setAccessKey(k) { try { if (k) localStorage.setItem(ACCESS, k); else localStorage.removeItem(ACCESS); } catch (e) { /* no storage */ } }
export function hasAccessKey() { return !!accessKey(); }
export function setServerUrl(u) { try { localStorage.setItem(KEY, u); } catch (e) { /* no storage */ } }

export class Net {
  constructor(onMsg, onState) {
    this.onMsg = onMsg; this.onState = onState; this.ws = null; this.queue = [];
  }
  connect() {
    const url = serverUrl();
    if (!url) { this.onState('noserver'); return false; }
    try { this.ws = new WebSocket(url); } catch (e) { this.onState('error'); return false; }
    this.onState('connecting');
    this.ws.onopen = () => { this.onState('open'); for (const m of this.queue) this.ws.send(m); this.queue = []; };
    this.ws.onmessage = e => { let m; try { m = JSON.parse(e.data); } catch (x) { return; } this.onMsg(m); };
    this.ws.onclose = () => { if (this.ws) { this.ws = null; this.onState('closed'); } };
    this.ws.onerror = () => {};
    return true;
  }
  send(obj) {
    const s = JSON.stringify(obj);
    if (this.ws?.readyState === 1) this.ws.send(s);
    else if (this.ws?.readyState === 0) this.queue.push(s);
  }
  close() { const w = this.ws; this.ws = null; this.queue = []; if (w) try { w.close(); } catch (e) { /* closed */ } }
  get open() { return this.ws?.readyState === 1; }
}
