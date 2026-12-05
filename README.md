# Pixel Pool

A mobile-first pool game (8-ball, 9-ball, time attack, trick shots, online play) with a **pixel-art** look and a **cel-shaded (toon)** look. It is plain HTML5 and ES modules with no dependencies and no build step, and it can be installed as a PWA.

## Play

```sh
npm start            # node server/server.mjs (game + online play), port 8080 or $PORT
# open http://localhost:8080 (on a phone: http://<your-ip>:8080)
```

Any static file server also works for everything except online play.

### Modes

| Mode | What it is |
|---|---|
| **8-Ball** | Solids vs stripes, then the 8. VS CPU, 2 players on one phone, or online |
| **9-Ball** | Always hit the lowest ball first; whoever pots the 9 on a legal shot wins (combos count). VS CPU, 2 players, or online |
| **Time Attack** | Clear all 15 balls in any order as fast as you can. The clock starts on the break; each foul adds 10 seconds. Your best time is saved |
| **Trick Shots** | 8 set-up shots (cut, kick, bank, combination, draw, side pocket, two in one...). Fewer tries earn more stars (1 try = 3 stars, 2-3 = 2, more = 1). Clearing one unlocks the next |
| **Practice** | Clear the table alone, no fouls |

### Coins and the Locker

You earn coins for playing: wins vs CPU (20 / 40 / 80 by difficulty), online wins (60), time attack (more for faster runs and records), new trick shot stars (15 each), and a little for losses. Spend them in the **LOCKER** on cues, cloth colours, ball sets and chalk colours. Some items can't be bought, only earned:

| Item | How to unlock |
|---|---|
| Golden cue | Beat the Hard CPU |
| Shark cue | Win an online match |
| Rose cloth | Clear all trick shots |
| Retro balls | Time attack under 2:30 |
| Gold dust chalk | Earn 12 trick shot stars |

Every item is a palette swap, so everything keeps the pixel and cel-shaded look. Progress is saved in the browser's local storage.

### Online play

Tap **ONLINE**, then **HOST 8-BALL** or **HOST 9-BALL**. You get a 4-digit game code; your rival taps **JOIN GAME** and enters it. You watch each other aim live. Each player sees their own cloth and balls, but the rival's cue. Afterwards you can ask for a rematch (the loser breaks).

Online play needs the small relay server in `server/server.mjs`. It has no dependencies (Node 18+) and also serves the game:

```sh
PORT=8080 node server/server.mjs
```

The browser version connects to the server it was loaded from. Players on the same Wi-Fi can open `http://<your-ip>:8080`. To play over the internet, deploy the server anywhere that runs Node and supports WebSockets (put it behind HTTPS so it is `wss://`).

#### Hosting the server

You need a machine with a public address (a VPS, a home server with ports forwarded, ...) and, for the Android app, a domain name so it can use HTTPS. Pick one:

- **Docker + HTTPS in one go:** `DOMAIN=pool.example.com docker compose -f server/deploy/docker-compose.yml up -d --build`. This runs the server and [Caddy](https://caddyserver.com), which fetches a Let's Encrypt certificate. Your domain's DNS must point at the machine and ports 80 and 443 must be open.
- **Docker only:** `docker run -d --restart unless-stopped -p 8080:8080 ghcr.io/theaob/pixel-pool:latest` (prebuilt for amd64 and arm64 by `.github/workflows/docker.yml` on every push), or build it yourself with `docker build -t pixel-pool .`. Put your own HTTPS proxy in front.
- **Plain Node 18+:** copy the repo to `/opt/pixel-pool`, install `server/deploy/pixel-pool.service` as a systemd unit, and put `server/deploy/Caddyfile` (or nginx with WebSocket upgrade headers) in front of it.

Check it with `curl https://pool.example.com/healthz` (prints `ok` and the number of open rooms). The game itself is then also playable at `https://pool.example.com`.

The Android app isn't loaded from a server, so it needs an address. Set `ONLINE_SERVER` in `src/config.js` before building (e.g. `'wss://pool.example.com/ws'`), or enter it in the game under **OPTIONS > ONLINE SERVER**. The app needs a secure `wss://` address (plain `ws://` is blocked inside the app).

How a match stays in sync: the physics is deterministic. The player who shoots sends the shot and the exact ball positions it started from; both phones simulate it; then the shooter's final positions are applied on both phones, so the two can never drift apart. The server only relays messages between the two players in a room.

**Chalk:** every shot wears chalk off the cue tip, and shots with spin wear it faster. The meter on the CHALK button shows how much is left, and the tip itself fades from blue to bare leather. Below 40% the button turns red, and a shot may **miscue**: the cue slips, so the shot comes out weak and off line, and spin makes this much more likely. Tap CHALK to rub the cube on the tip and refill it. The CPU chalks up by itself (Easy sometimes forgets). To make chalk purely cosmetic, turn **MISCUES: OFF** in OPTIONS or in the pause menu.

**CPU difficulty** (chosen after tapping VS CPU; the game remembers your choice). The CPU's cue also shows its level:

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
| `src/rules.js` | 8-ball, 9-ball and free-play (time attack) rules |
| `src/challenges.js` | Trick shot layouts, goals and star ratings |
| `src/items.js` | Locker items (palette swaps), buying, equipping, achievement unlocks |
| `src/store.js` | Saved progress: coins, items, stats |
| `src/net.js`, `src/config.js` | Online client and server address |
| `server/server.mjs` | Static file server + WebSocket room relay for online play |
| `src/ai.js` | CPU player: finds shots by geometry, then simulates each candidate with the physics to choose the best one; difficulty profiles |
| `src/draw.js` | Cel-shaded balls, cue stick, shadows |
| `src/audio.js` | Synthesized WebAudio sound effects |
| `src/main.js` | Game loop, state machine, touch UI, HUD, menus |

`npm test` runs the physics, rules, AI, trick shot, item and server tests (`node --test`). Each trick shot is tested to be solvable. `npm run icons` regenerates the app icons with the game's own ball renderer.
