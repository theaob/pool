// Takes the Google Play phone screenshots (1080x1920) of the real game.
// Needs Playwright with a Chromium or Chrome (not a project dependency):
//   npm run dev                                   # in one terminal
//   npx -y playwright@1 install chromium          # once
//   node tools/store-screenshots.mjs [url]        # writes store/screenshots/
// CHROME=/path/to/chrome uses an installed browser instead.
import { mkdirSync } from 'node:fs';
const { chromium } = await import('playwright').catch(() => import(process.env.PLAYWRIGHT || 'playwright'));

const url = process.argv[2] || 'http://localhost:8080/';
const out = new URL('../store/screenshots/', import.meta.url);
mkdirSync(out, { recursive: true });
const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
const ctx = await browser.newContext({ viewport: { width: 360, height: 640 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true });
const page = await ctx.newPage();
page.on('pageerror', e => console.error('page error:', e.message));
await page.goto(url);
await page.waitForTimeout(500);
const ev = f => page.evaluate(f);
const wait = ms => page.waitForTimeout(ms);
const snap = async name => { await page.screenshot({ path: new URL(name + '.png', out).pathname }); console.log(name); };
const breakShot = () => ev(() => { const { G } = window.__pool; G.power = 1; G.phase = 'strike'; G.strikeT = 0; });

// a lived-in save: coins, some trick shot stars, a time attack record
await ev(async () => {
  const s = window.__pool.save; s.coins = 1240; s.stats.bestTime = 171.4;
  const { CHALLENGES } = await import('/src/challenges.js');
  CHALLENGES.slice(0, 5).forEach((c, i) => { s.stats.stars[c.id] = [3, 3, 2, 3, 1][i]; });
  CHALLENGES.slice(6, 9).forEach((c, i) => { s.stats.stars[c.id] = [3, 2, 3][i]; });
});

await ev(() => { const P = window.__pool; P.G.difficulty = 'medium'; P.newGame('cpu', '8ball'); });
await wait(300); await breakShot(); await wait(9000);
await snap('01-8ball');

await ev(() => { const { G } = window.__pool; G.scene = 'title'; G.menu = 'main'; });
await wait(3500); await snap('02-title');

await ev(() => window.__pool.startTrick(16));
await wait(2500); await snap('03-trick');

await ev(() => { const { G } = window.__pool; G.scene = 'title'; G.menu = 'tricks'; G.trickSet = 1; });
await wait(800); await snap('04-tricks');

await ev(() => { window.__pool.G.scene = 'locker'; });
await wait(800); await snap('05-locker');

await ev(() => { const P = window.__pool; P.G.difficulty = 'hard'; P.newGame('cpu', '9ball'); });
await wait(300); await breakShot(); await wait(9000);
await ev(() => { const { G } = window.__pool; G.spinY = 0.5; G.spinX = -0.3; });
await wait(300); await snap('06-9ball');

await ev(() => window.__pool.newGame('time'));
await wait(300);
await ev(() => { const { G } = window.__pool; G.power = 0.9; G.phase = 'strike'; G.strikeT = 0; });
await wait(1100); await snap('07-time');

await ev(() => { const { G } = window.__pool; G.scene = 'title'; G.menu = 'online'; });
await wait(800); await snap('08-online');

await browser.close();
