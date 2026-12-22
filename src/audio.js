// Synthesised retro sound effects (WebAudio, no assets).
let ctx = null, master = null, noiseBuf = null, muted = loadMuted();
function loadMuted() { try { return localStorage.getItem('pixelpool.sound') === 'off'; } catch (e) { return false; } }
let lastBall = 0, lastRail = 0;

export function initAudio() {
  if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  ctx = new AC();
  master = ctx.createGain(); master.gain.value = muted ? 0 : 0.5; master.connect(ctx.destination);
  noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 0.5, ctx.sampleRate);
  const d = noiseBuf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
}
export const setMuted = m => {
  muted = m;
  if (master) master.gain.value = m ? 0 : 0.5;
  try { localStorage.setItem('pixelpool.sound', m ? 'off' : 'on'); } catch (e) { /* no storage */ }
};
export const isMuted = () => muted;

function tone(type, f0, f1, dur, vol, delay = 0) {
  const t = ctx.currentTime + delay, o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(master); o.start(t); o.stop(t + dur + 0.02);
}
function noise(dur, vol, freq, type = 'bandpass', q = 1) {
  const t = ctx.currentTime, s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
  s.buffer = noiseBuf; f.type = type; f.frequency.value = freq; f.Q.value = q;
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  s.connect(f).connect(g).connect(master); s.start(t); s.stop(t + dur + 0.02);
}

export const sfx = {
  ball(v) {
    if (!ctx || muted) return;
    const now = ctx.currentTime; if (now - lastBall < 0.025) return; lastBall = now;
    const vol = Math.min(0.7, v / 700);
    if (vol < 0.02) return;
    tone('triangle', 2400 + Math.random() * 400, 1800, 0.045, vol);
    noise(0.03, vol * 0.6, 3500, 'bandpass', 2);
  },
  rail(v) {
    if (!ctx || muted) return;
    const now = ctx.currentTime; if (now - lastRail < 0.03) return; lastRail = now;
    const vol = Math.min(0.6, v / 900);
    if (vol < 0.02) return;
    tone('sine', 140, 70, 0.09, vol);
    noise(0.05, vol * 0.4, 600, 'lowpass');
  },
  pocket() {
    if (!ctx || muted) return;
    tone('square', 220, 60, 0.18, 0.12);
    noise(0.15, 0.25, 400, 'lowpass');
    tone('triangle', 900, 1400, 0.08, 0.12, 0.12);
  },
  cue(p) {
    if (!ctx || muted) return;
    tone('triangle', 1200, 500, 0.06, 0.2 + p * 0.4);
    noise(0.04, 0.2 + p * 0.3, 2000);
  },
  chalk() {
    if (!ctx || muted) return;
    for (let i = 0; i < 4; i++) {
      const t = ctx.currentTime + i * 0.13, src = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
      src.buffer = noiseBuf; f.type = 'bandpass'; f.frequency.value = 2600 + i * 300; f.Q.value = 0.8;
      g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.18, t + 0.04); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.11);
      src.connect(f).connect(g).connect(master); src.start(t, Math.random() * 0.3); src.stop(t + 0.12);
    }
  },
  miscue() {
    if (!ctx || muted) return;
    tone('square', 1900, 700, 0.07, 0.18);
    noise(0.06, 0.3, 1500);
  },
  ui() { if (ctx && !muted) tone('square', 660, 990, 0.06, 0.08); },
  foul() { if (ctx && !muted) { tone('square', 300, 150, 0.2, 0.1); tone('square', 220, 110, 0.25, 0.1, 0.15); } },
  win() {
    if (!ctx || muted) return;
    [523, 659, 784, 1046].forEach((f, i) => tone('square', f, f, 0.14, 0.1, i * 0.11));
  },
};
