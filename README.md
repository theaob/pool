# Pixel Pool

A mobile-first 8-ball pool game with a **pixel-art** look and a **cel-shaded (toon)** look. It is plain HTML5 and ES modules with no dependencies and no build step, and it can be installed as a PWA.

## Play

```sh
npm start            # python3 -m http.server 8080
# open http://localhost:8080 (on a phone: http://<your-ip>:8080)
```

Modes: **VS CPU**, **2 PLAYERS** (pass the phone between players), **PRACTICE**.

| Control | Touch | Keyboard |
|---|---|---|
| Aim | Tap or drag on the table | ← → (Shift for fine) |
| Fine aim | Drag the wooden **FINE** wheel | |
| Power and shoot | Press **POWER**, drag right, release | ↑ ↓, Space |
| Spin (english) | Tap the cue ball in **SPIN** (top = follow, bottom = draw) | |
| Ball in hand | Drag the cue ball (it blinks gold) | |

## How the look is made

- **Pixel:** every frame is drawn by software into a 216 px wide framebuffer, one pixel at a time. The browser's canvas anti-aliasing is never used. The frame is then scaled up with `image-rendering: pixelated`. The game also uses a limited palette, Bayer-dithered band edges on the felt, and a hand-made 3×5 pixel font.
- **Cel shading:** each ball is a real 3D sphere drawn pixel by pixel, with a 3×3 orientation matrix so stripes, spots and the cue ball's dots actually roll. The lighting is cut into hard bands (shadow, base, light, specular) and the ball gets a 1 px ink outline. The table gets toon outlines from an edge-detection pass over a material-ID buffer. Drop shadows are hard-edged and pick their color from the material underneath.

## Code

| File | Purpose |
|---|---|
| `src/render.js` | Framebuffer, drawing primitives, pixel font |
| `src/table.js` | Table geometry (cushions, jaws, pockets) and the pre-rendered table layer |
| `src/physics.js` | Deterministic physics with fixed steps: time-of-impact ball contacts, cushions, spin, rolling orientation |
| `src/rules.js` | 8-ball rules (fouls, groups, 8-ball win or loss, respot) |
| `src/ai.js` | CPU player: finds shots by geometry, then simulates each candidate with the physics to choose the best one |
| `src/draw.js` | Cel-shaded balls, cue stick, shadows |
| `src/audio.js` | Synthesized WebAudio sound effects |
| `src/main.js` | Game loop, state machine, touch UI, HUD, menus |

`npm test` runs the physics, rules and AI tests (`node --test`). `npm run icons` regenerates the app icons with the game's own ball renderer.
