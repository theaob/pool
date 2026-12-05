// WebSocket client for online matches (protocol in server/server.mjs).
import { ONLINE_SERVER, ONLINE_KEY } from './config.js';

export function serverUrl() {
  // Always the official server: a page loaded from it talks back to it, and
  // the app uses the address built into src/config.js. Players can't change it.
  let u = '';
  if ((location.protocol === 'http:' || location.protocol === 'https:') && !location.host.endsWith('.pixelpool.local'))
    u = (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws';
  u = u || ONLINE_SERVER;
  // The access key only comes from the build (src/config.js), never from players.
  return u && ONLINE_KEY ? u + '?key=' + encodeURIComponent(ONLINE_KEY) : u;
}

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
