import { rgb } from './render.js';

// Limited palette. Every material has hard cel bands: [shadow, base, light].
export const C = {
  ink: rgb('#1b1424'),
  bg: rgb('#2a1f3d'),
  bg2: rgb('#31254a'),
  bgShadow: rgb('#170f22'),
  white: rgb('#fffaf0'),
  spec: rgb('#ffffff'),
  text: rgb('#f4ecd8'),
  dim: rgb('#8a7fa0'),
  soft: rgb('#c3b8d8'), // secondary text on dimmed backgrounds
  gold: rgb('#ffd25a'),
  red: rgb('#ff5a5a'),
  blue: rgb('#5b8cf0'),
  green: rgb('#5fe08a'),
  hud: rgb('#1f1730'),
  hud2: rgb('#2c2242'),
  hud3: rgb('#4a3b6b'), // lit edges of panels and wells

  felt: [rgb('#1f6b52'), rgb('#2a8766'), rgb('#36a27b')],
  feltShadow: rgb('#174f3e'),
  feltMark: rgb('#4fbf93'),
  rubber: [rgb('#175440'), rgb('#20704f'), rgb('#2e9268')],
  rubberShadow: rgb('#123f31'),
  wood: [rgb('#5a2c1a'), rgb('#8a4a2a'), rgb('#b8703e')],
  woodGrain: rgb('#723a20'),
  woodShadow: rgb('#43200f'),
  brass: [rgb('#7a5420'), rgb('#c08a34'), rgb('#f0cc74')],
  pearl: rgb('#f2e6c4'),
  pocket: rgb('#0b0810'),
  pocketRim: rgb('#2d2238'),
};

// Ball colours (shadow, base, light).
export const BALL_TONES = {
  white: [rgb('#aea7c4'), rgb('#ece6da'), rgb('#fffaf0')],
  1: [rgb('#b9851c'), rgb('#f2c230'), rgb('#ffe46b')],
  2: [rgb('#1d3a8a'), rgb('#2f5fd0'), rgb('#5c8cff')],
  3: [rgb('#8f1f2a'), rgb('#d83a3a'), rgb('#ff6a5a')],
  4: [rgb('#4b2380'), rgb('#7a3fb8'), rgb('#a36ae0')],
  5: [rgb('#a8481a'), rgb('#f07a2a'), rgb('#ffa65a')],
  6: [rgb('#1b6a33'), rgb('#2f9e4a'), rgb('#5fd070')],
  7: [rgb('#5e1626'), rgb('#9a2a3a'), rgb('#c8505a')],
  8: [rgb('#121218'), rgb('#2a2a36'), rgb('#4e4e62')],
};
export const toneFor = id => BALL_TONES[id === 0 ? 3 : id > 8 ? id - 8 : id];
