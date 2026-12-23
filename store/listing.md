# Google Play store listing

Copy and assets for Play Console > Grow users > Store presence > Main store listing. Language: English (United States), en-US.

## App details

**App name** (30 characters max, this is 20)

```
The AoB's Pixel Pool
```

**Short description** (80 characters max, this is 78)

```
Pixel-art 8-ball and 9-ball pool. Beat the CPU, nail trick shots, play online.
```

**Full description** (4000 characters max)

```
The AoB's Pixel Pool is a pool game with a hand-made pixel-art look and cel-shaded balls that really roll. Every frame is drawn pixel by pixel, and the physics is real: cut, bank, kick, draw, follow and side spin all behave the way they do on a real table.

GAME MODES
• 8-Ball: solids vs stripes, then the 8.
• 9-Ball: always hit the lowest ball first. Pot the 9 on a legal shot to win, combos count.
• VS CPU at three levels. Easy makes mistakes, Medium avoids fouls, Hard plays position, spin and safeties.
• Trick Shots: 18 set-up shots, from a thin cut to six balls in six pockets with one hit. Fewer tries earn more stars.
• Time Attack: clear all 15 balls as fast as you can. Every foul adds 10 seconds.
• Practice: clear the table alone, no fouls.

PLAY WITH FRIENDS
• Pass & Play: two players on one phone.
• Online: QUICK MATCH pairs you with a player at your level. Or host a game and send your friend a 4-digit code or an invite link. You watch each other aim live, then ask for a rematch.

CHALK UP
Every shot wears chalk off your cue tip, and spin wears it faster. Let it run low and you might miscue. A quick rub of the cube and you're ready again.

THE LOCKER
Earn coins for every game and spend them on cues, cloth colours, ball sets and chalk. Some items can only be earned: the Golden cue for beating the Hard CPU, the Shark cue for an online win, and more.

NO ADS, NO PURCHASES
No ads, no in-app purchases, no accounts and no tracking. Everything except online play works offline.

Controls: drag on the table to aim, use the FINE wheel for small adjustments, pull POWER and release to shoot. Tap the cue ball in SPIN for follow, draw and side.
```

## Categorisation and contact

| Field | Value |
|---|---|
| App or game | Game |
| Category | Sports (alternative: Casual) |
| Tags (up to 5) | Billiards, Pool, Pixel art, Sports, Multiplayer (pick from Play's list; names vary) |
| Email | Required, shown publicly: Onur picks one |
| Website | Optional, e.g. `https://pool.onurbaykal.com` once it has a page, or `https://github.com/theaob/pool` |
| Privacy policy | `https://theaob.github.io/pool/privacy.html` (GitHub Pages; source `docs/privacy.html`) |

## Graphics

| Asset | File | Play's rule |
|---|---|---|
| App icon | `store/icon-512.png` | 512 x 512 PNG, up to 1 MB. Same art as the launcher icon (`npm run icons`) |
| Feature graphic | `store/feature-graphic.png` | 1024 x 500 PNG or JPEG, no transparency. Made by `npm run store-art` |
| Phone screenshots | `store/screenshots/01-...08-*.png` | 2 to 8, 9:16. These are 1080 x 1920, from `tools/store-screenshots.mjs` |

Screenshot order: 8-ball after the break, title, a trick shot, the trick shot list, the Locker, 9-ball vs Hard CPU, Time Attack, the online menu.

Tablet screenshots are optional; without them the app is still offered on tablets.
