# Pixel Pool

A mobile-first 8-ball pool game with a **pixel-art** look and a **cel-shaded (toon)** look. It is plain HTML5 and ES modules with no dependencies and no build step, and it can be installed as a PWA.

## Play

```sh
npm start            # python3 -m http.server 8080
# open http://localhost:8080 (on a phone: http://<your-ip>:8080)
```

Modes: **VS CPU**, **2 PLAYERS** (pass the phone between players), **PRACTICE**.

**Chalk:** every shot wears chalk off the cue tip, and shots with spin wear it faster. The meter on the CHALK button shows how much is left, and the tip itself fades from blue to bare leather. Below 40% the button turns red, and a shot may **miscue**: the cue slips, so the shot comes out weak and off line, and spin makes this much more likely. Tap CHALK to rub the cube on the tip and refill it. The CPU chalks up by itself (Easy sometimes forgets). To make chalk purely cosmetic, turn **MISCUES: OFF** on the title screen or in the pause menu.

**CPU difficulty** (chosen after tapping VS CPU; the game remembers your choice):

| Level | How it plays | Pots* | Balls per visit* |
|---|---|---|---|
| Easy | Goes for an obvious pot without planning ahead, often mis-hits, places ball in hand carelessly | ~30% | ~0.5 |
| Medium | Tests its shots with the physics to avoid fouls, aims fairly well, doesn't play for position | ~55% | ~1.3 |
| Hard | Accurate, plays for position with spin and pace, plays safeties, places ball in hand well | ~80% | ~3.5 |

\*Measured over 50 random layouts. You can tune the levels in `DIFFICULTY` in `src/ai.js`.

| Control | Touch | Keyboard |
|---|---|---|
| Aim | Tap or drag on the table | ← → (Shift for fine) |
| Fine aim | Drag the wooden **FINE** wheel | |
| Power and shoot | Press **POWER**, drag right, release | ↑ ↓, Space |
| Spin (english) | Tap the cue ball in **SPIN** (top = follow, bottom = draw) | |
| Chalk the cue | Tap **CHALK** | C |
| Ball in hand | Drag the cue ball (it blinks gold) | |

## Android

`android/` is a small native wrapper with no extra libraries: a fullscreen, portrait, immersive WebView. At build time the game files are copied into the APK's assets and served from a local `https://` origin, so the APK plays fully offline. The app adds a few native touches: the Back button opens and closes the pause menu, the game pauses when the app goes to the background, vibration happens when a ball is pocketed, the screen stays on, and the launcher icon is adaptive.

Requirements: JDK 17 and the Android SDK (platform 35 and build-tools 35). Point to the SDK with `ANDROID_HOME` or with `android/local.properties` (`sdk.dir=...`).

```sh
npm run android          # android/app/build/outputs/apk/debug/app-debug.apk
adb install -r android/app/build/outputs/apk/debug/app-debug.apk
```

**Release build (for Google Play or sharing):** create a keystore once, then add `android/keystore.properties`. Both are gitignored.

```sh
keytool -genkeypair -v -keystore android/release.jks -alias pixelpool -keyalg RSA -keysize 2048 -validity 10000
cat > android/keystore.properties <<EOT
storeFile=release.jks
storePassword=...
keyAlias=pixelpool
keyPassword=...
EOT
npm run android:release  # android/app/build/outputs/apk/release/app-release.apk
```

For Google Play, use `cd android && ./gradlew bundleRelease` to get an `.aab`.

**CI:** `.github/workflows/android.yml` builds the APKs on every push and uploads them as the `pixel-pool-apk` artifact. To have CI sign release builds, add the secrets `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS` and `ANDROID_KEY_PASSWORD`.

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
| `src/ai.js` | CPU player: finds shots by geometry, then simulates each candidate with the physics to choose the best one; difficulty profiles |
| `src/draw.js` | Cel-shaded balls, cue stick, shadows |
| `src/audio.js` | Synthesized WebAudio sound effects |
| `src/main.js` | Game loop, state machine, touch UI, HUD, menus |

`npm test` runs the physics, rules and AI tests (`node --test`). `npm run icons` regenerates the app icons with the game's own ball renderer.
