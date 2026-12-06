// Persistent progress: coins, unlocked/equipped items, stats.
// Saved in localStorage; everything still works (unsaved) without it.
const KEY = 'pixelpool.save.v1';

// Anonymous id for QUICK MATCH: the server keys a hidden skill rating to it.
function newId() {
  const b = new Uint8Array(16);
  try { crypto.getRandomValues(b); } catch (e) { for (let i = 0; i < 16; i++) b[i] = Math.random() * 256; }
  return [...b].map(x => x.toString(16).padStart(2, '0')).join('');
}

const fresh = () => ({
  playerId: newId(),
  coins: 0,
  owned: { cue: ['classic'], cloth: ['green'], balls: ['classic'], chalk: ['blue'] },
  equip: { cue: 'classic', cloth: 'green', balls: 'classic', chalk: 'blue' },
  stats: {
    wins: { easy: 0, medium: 0, hard: 0 }, onlineWins: 0, games: 0,
    bestTime: null,      // time attack, seconds
    stars: {},           // trick shot id -> best stars (1..3)
  },
});

function load() {
  const s = fresh();
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (raw && typeof raw === 'object') {
      if (typeof raw.playerId === 'string' && /^[0-9a-f]{32}$/.test(raw.playerId)) s.playerId = raw.playerId;
      s.coins = Math.max(0, +raw.coins || 0);
      for (const k in s.owned) if (Array.isArray(raw.owned?.[k])) s.owned[k] = [...new Set([...s.owned[k], ...raw.owned[k]])];
      for (const k in s.equip) if (typeof raw.equip?.[k] === 'string') s.equip[k] = raw.equip[k];
      Object.assign(s.stats, raw.stats || {});
      s.stats.wins = { ...fresh().stats.wins, ...(raw.stats?.wins || {}) };
      s.stats.stars = { ...(raw.stats?.stars || {}) };
    }
  } catch (e) { /* corrupt or unavailable: start fresh */ }
  return s;
}

export const save = load();

export function persist() {
  try { localStorage.setItem(KEY, JSON.stringify(save)); } catch (e) { /* no storage */ }
}

export function addCoins(n) {
  save.coins = Math.max(0, save.coins + Math.round(n));
  persist();
}

export function resetSave() {
  Object.assign(save, fresh());
  persist();
}
