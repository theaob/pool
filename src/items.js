// Unlockable cosmetic items. Every item is a palette swap, so it keeps the
// pixel + cel-shaded look. Items cost coins, or unlock through achievements.
import { rgb } from './render.js';
import { C, BALL_TONES } from './palette.js';
import { setChalkTones } from './draw.js';
import { save, persist } from './store.js';
import { CHALLENGES } from './challenges.js';

const t3 = (a, b, c) => [rgb(a), rgb(b), rgb(c)];
const mix = (c, k) => { // scale a packed colour's brightness
  const r = c & 255, g = (c >> 8) & 255, b = (c >> 16) & 255, f = v => Math.max(0, Math.min(255, Math.round(v * k)));
  return (0xff000000 | (f(b) << 16) | (f(g) << 8) | f(r)) >>> 0;
};

const cue = (shaft, butt, wrap, inlay, joint = t3('#7c7c90', '#c8c8d8', '#ffffff')) => ({
  tip: rgb('#3a7bd5'), ferrule: t3('#b8b0b8', '#ece6da', '#fffaf0'), shaft, butt, wrap, inlay: rgb(inlay), joint,
});
const maple = t3('#9a6a3a', '#d2a466', '#f0d39a');

const totalStars = () => Object.values(save.stats.stars).reduce((a, b) => a + b, 0);

export const ITEMS = {
  cue: [
    { id: 'classic', name: 'CLASSIC', price: 0, style: cue(maple, t3('#3f1912', '#6a2c1e', '#9a4428'), t3('#121218', '#2a2a36', '#4e4e62'), '#ffd25a') },
    { id: 'ebony', name: 'EBONY', price: 120, style: cue(t3('#3a3038', '#5e5260', '#8a7e8c'), t3('#0e0c12', '#1e1a24', '#3a3444'), t3('#5e1626', '#9a2a3a', '#c8505a'), '#e8e8f0', t3('#8a6a1c', '#f2c230', '#ffe46b')) },
    { id: 'ocean', name: 'OCEAN', price: 180, style: cue(t3('#8aa8b8', '#c0dbe6', '#eef8ff'), t3('#1d3a8a', '#2f5fd0', '#5c8cff'), t3('#0f5a5e', '#1a8a8e', '#3ac0c0'), '#fffaf0') },
    { id: 'candy', name: 'CANDY', price: 250, style: cue(t3('#c890a8', '#f0c8d8', '#fff0f6'), t3('#8a1f4a', '#d83a7a', '#ff7aa8'), t3('#b8b0b8', '#ece6da', '#fffaf0'), '#5fe08a') },
    { id: 'neon', name: 'NEON', price: 350, style: cue(t3('#1e1e28', '#34344a', '#50506a'), t3('#3e1a6a', '#7a3fb8', '#b67aff'), t3('#1b6a33', '#3ec060', '#7affa0'), '#ff5aff') },
    { id: 'gold', name: 'GOLDEN', unlock: { text: 'BEAT THE HARD CPU', test: s => s.stats.wins.hard > 0 },
      style: cue(t3('#b08a4a', '#e8c48a', '#fff0c8'), t3('#8a5f10', '#e0a820', '#ffe46b'), t3('#121218', '#2a2a36', '#4e4e62'), '#fffaf0', t3('#121218', '#2a2a36', '#4e4e62')) },
    { id: 'shark', name: 'SHARK', unlock: { text: 'WIN AN ONLINE MATCH', test: s => s.stats.onlineWins > 0 },
      style: cue(t3('#6a6a7a', '#9a9aaa', '#c8c8d8'), t3('#141e2a', '#22344a', '#3a5270'), t3('#7a8a9a', '#c8d8e8', '#ffffff'), '#ff5a5a') },
  ],
  cloth: [
    { id: 'green', name: 'TOURNAMENT', price: 0, felt: t3('#1f6b52', '#2a8766', '#36a27b') },
    { id: 'blue', name: 'ROYAL BLUE', price: 100, felt: t3('#1f4a80', '#2a62a8', '#3a7cc8') },
    { id: 'red', name: 'CRIMSON', price: 150, felt: t3('#6e1c28', '#922834', '#b23844') },
    { id: 'purple', name: 'AMETHYST', price: 150, felt: t3('#43286e', '#5c3792', '#7449b2') },
    { id: 'teal', name: 'LAGOON', price: 200, felt: t3('#155e62', '#1d7c80', '#2a9a9c') },
    { id: 'midnight', name: 'MIDNIGHT', price: 250, felt: t3('#171e2a', '#212b39', '#2d3a4c') },
    { id: 'rose', name: 'ROSE', unlock: { text: 'CLEAR ALL TRICK SHOTS', test: s => CHALLENGES.every(c => s.stats.stars[c.id]) }, felt: t3('#8a3a60', '#ab4c7a', '#c86494') },
  ],
  balls: [
    { id: 'classic', name: 'CLASSIC', price: 0, tones: null },
    { id: 'pastel', name: 'PASTEL', price: 200, tones: {
      1: t3('#c8a860', '#f6dc8c', '#fff4c0'), 2: t3('#5a78b8', '#8cacec', '#c0d6ff'), 3: t3('#b8606a', '#f0949c', '#ffc8cc'),
      4: t3('#8a6ab8', '#bc9cec', '#e6d4ff'), 5: t3('#c8845a', '#f6b48c', '#ffdcc0'), 6: t3('#5aa078', '#8cd4a8', '#c0f6d4'),
      7: t3('#9a6070', '#c890a0', '#f0c0cc'), 8: t3('#3a3648', '#5a5670', '#7e7a96') } },
    { id: 'neon', name: 'NEON', price: 300, tones: {
      1: t3('#7a6a00', '#fff200', '#ffff9a'), 2: t3('#00307a', '#00a2ff', '#8ae0ff'), 3: t3('#7a0024', '#ff2a5a', '#ff9ab0'),
      4: t3('#4a007a', '#c02aff', '#e8a0ff'), 5: t3('#7a3000', '#ff7a00', '#ffc07a'), 6: t3('#006a2a', '#2aff6a', '#a0ffc0'),
      7: t3('#7a0060', '#ff2ac8', '#ffa0e8'), 8: t3('#0a0a10', '#1a1a26', '#3a3a5a') } },
    { id: 'royal', name: 'JEWELS', price: 250, tones: {
      1: t3('#8a6000', '#d8a010', '#ffd860'), 2: t3('#0e2060', '#1e3ea0', '#4a72e0'), 3: t3('#5a0010', '#a01028', '#e04058'),
      4: t3('#300a50', '#5a1e8a', '#9050c8'), 5: t3('#7a3000', '#c06010', '#f09a40'), 6: t3('#00402a', '#0a7a50', '#30b880'),
      7: t3('#3a0a1a', '#6a1430', '#a03050'), 8: t3('#080810', '#18181e', '#34343e') } },
    { id: 'retro', name: 'RETRO', unlock: { text: 'TIME ATTACK UNDER 2:30', test: s => s.stats.bestTime !== null && s.stats.bestTime < 150 }, tones: {
      1: t3('#9a7020', '#d8a840', '#f0d080'), 2: t3('#2a5050', '#3e7a70', '#70a898'), 3: t3('#8a3a1a', '#c0582a', '#e08a5a'),
      4: t3('#5a3a50', '#8a5a78', '#b088a0'), 5: t3('#9a5a1a', '#d0802a', '#f0b060'), 6: t3('#4a5a1a', '#6e8a2a', '#9ab85a'),
      7: t3('#5a2a1a', '#8a402a', '#b8705a'), 8: t3('#1e1610', '#3a2c22', '#5a4a3e') } },
  ],
  chalk: [
    { id: 'blue', name: 'BLUE', price: 0, tones: t3('#1d3a8a', '#2f5fd0', '#5c8cff') },
    { id: 'green', name: 'GREEN', price: 50, tones: t3('#1b6a33', '#2f9e4a', '#5fd070') },
    { id: 'red', name: 'RED', price: 60, tones: t3('#8f1f2a', '#d83a3a', '#ff6a5a') },
    { id: 'purple', name: 'PURPLE', price: 80, tones: t3('#4b2380', '#7a3fb8', '#a36ae0') },
    { id: 'gold', name: 'GOLD DUST', unlock: { text: 'EARN 12 TRICK SHOT STARS', test: s => totalStars() >= 12 }, tones: t3('#8a5f10', '#e0a820', '#ffe46b') },
  ],
};

export const CATEGORIES = [['cue', 'CUES'], ['cloth', 'CLOTH'], ['balls', 'BALLS'], ['chalk', 'CHALK']];
export const itemById = (cat, id) => ITEMS[cat].find(i => i.id === id) || ITEMS[cat][0];
export const owns = (cat, id) => save.owned[cat].includes(id);
export const cueStyle = id => itemById('cue', id).style;

const CLASSIC_BALLS = Object.fromEntries(Object.entries(BALL_TONES).map(([k, v]) => [k, [...v]]));
const CLASSIC_C = { feltShadow: C.feltShadow, feltMark: C.feltMark, rubberShadow: C.rubberShadow, rubber: [...C.rubber] };
export { CLASSIC_BALLS };

// Apply the equipped cloth, balls and chalk to the shared palettes.
// (The cue is per player, passed to drawCue.) Returns true if the table
// layer needs re-rendering.
export function applyEquipped() {
  const cloth = itemById('cloth', save.equip.cloth);
  const f = cloth.felt;
  C.felt = f;
  C.feltShadow = cloth.id === 'green' ? CLASSIC_C.feltShadow : mix(f[0], 0.74);
  C.feltMark = cloth.id === 'green' ? CLASSIC_C.feltMark : mix(f[2], 1.3);
  C.rubber = cloth.id === 'green' ? CLASSIC_C.rubber : [mix(f[0], 0.75), mix(f[1], 0.76), mix(f[2], 0.86)];
  C.rubberShadow = cloth.id === 'green' ? CLASSIC_C.rubberShadow : mix(f[0], 0.58);
  const balls = itemById('balls', save.equip.balls);
  for (const k of Object.keys(CLASSIC_BALLS)) BALL_TONES[k] = balls.tones?.[k] || CLASSIC_BALLS[k];
  const ch = itemById('chalk', save.equip.chalk).tones;
  setChalkTones(ch, ch[1], mix(ch[1], 0.75));
}

// Buy (if affordable) or equip. Returns a message for a toast.
export function useItem(cat, item) {
  if (owns(cat, item.id)) { save.equip[cat] = item.id; persist(); return { ok: true, msg: `${item.name} EQUIPPED` }; }
  if (item.unlock) return { ok: false, msg: 'LOCKED: ' + item.unlock.text };
  if (save.coins < item.price) return { ok: false, msg: `NEED ${item.price - save.coins} MORE COINS` };
  save.coins -= item.price;
  save.owned[cat].push(item.id);
  save.equip[cat] = item.id;
  persist();
  return { ok: true, msg: `BOUGHT ${item.name}!`, bought: true };
}

// Grant any achievement items whose condition is now met. Returns new names.
export function checkUnlocks() {
  const fresh = [];
  for (const [cat] of CATEGORIES)
    for (const it of ITEMS[cat])
      if (it.unlock && !owns(cat, it.id) && it.unlock.test(save)) { save.owned[cat].push(it.id); fresh.push(it.name); }
  if (fresh.length) persist();
  return fresh;
}
