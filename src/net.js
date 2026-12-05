// WebSocket client for online matches (protocol in server/server.mjs).
import { ONLINE_SERVER } from './config.js';

const KEY = 'pixelpool.server';
export function serverUrl() {
  let u = '';
  try { u = localStorage.getItem(KEY) || ''; } catch (e) { /* no storage */ }
  u = u || ONLINE_SERVER;
  if (u) return u;
  if (location.protocol === 'http:' || location.protocol === 'https:')
    if (!location.host.endsWith('.pixelpool.local')) return (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws';
  return '';
}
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
