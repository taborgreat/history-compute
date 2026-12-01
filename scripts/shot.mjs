#!/usr/bin/env node
/**
 * See the app. Starts a Vite dev server, opens headless Chrome (the installed
 * one, via playwright-core), visits each route, saves a PNG, and prints any
 * console errors and page errors. For building agents to check their Bench.
 *
 *   node scripts/shot.mjs bench/a2 read map
 *   node scripts/shot.mjs bench/a2@v3 --wait 3000 --size 1600x1000
 *   node scripts/shot.mjs bench/a2 --eval "document.querySelector('.lens-modes .seg:nth-child(2)').click()" --wait 1500
 *   node scripts/shot.mjs bench/a2 --keys " " --hold 400      (press-and-hold a key on the stage)
 *   node scripts/shot.mjs bench/g3 --keys "LISTF\n" --after 4000   (type, \n is Enter; then wait for the machine's answer)
 *   node scripts/shot.mjs bench/b2 --drag 300,400,520,380          (drag with the mouse; repeatable)
 *   node scripts/shot.mjs bench/i6 --press ArrowDown,ArrowDown,Enter   (named keys, in order)
 *
 * Output: shots/<route>.png (the shots/ folder is git-ignored). Read the PNG to look at it.
 */
import { mkdirSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { createServer } from 'vite';
import { chromium } from 'playwright-core';

const args = process.argv.slice(2);
const routes = [];
let wait = 1800;
let size = [1440, 900];
let evalCode = null;
let keys = null;
let hold = 200;
let after = 500; // ms to wait after --keys
const drags = []; // [x1, y1, x2, y2] in CSS pixels, repeatable
const presses = []; // named keys: ArrowUp, Enter, Escape, Shift+A …
let outDir = 'shots';
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (a === '--wait') wait = Number(args[++i]);
  else if (a === '--size') size = args[++i].split('x').map(Number);
  else if (a === '--eval') evalCode = args[++i];
  else if (a === '--keys') keys = args[++i].replace(/\\[nr]/g, '\n'); // a typed \n or \r is the Enter key
  else if (a === '--hold') hold = Number(args[++i]);
  else if (a === '--after') after = Number(args[++i]);
  else if (a === '--drag') drags.push(args[++i].split(',').map(Number));
  else if (a === '--press') presses.push(...args[++i].split(','));
  else if (a === '--out') outDir = args[++i];
  else routes.push(a.replace(/^#?\/?/, ''));
}
if (!routes.length) routes.push('read');

const root = resolve(import.meta.dirname, '..');
mkdirSync(resolve(root, outDir), { recursive: true });

// No file watching or hot reload: other agents may be editing files while this runs.
// Its own dependency cache: several agents take screenshots at once, and a shared
// cache being re-optimized under another server gives 504 'Outdated Optimize Dep'.
const cacheDir = resolve(root, 'node_modules/.vite-shots', String(process.pid));
const server = await createServer({ root, cacheDir, logLevel: 'error', server: { port: 0, strictPort: false, hmr: false, watch: null } });
await server.listen();
const port = server.httpServer.address().port;
const base = `http://localhost:${port}/`;

let browser;
for (const channel of ['chrome', 'msedge']) {
  try {
    browser = await chromium.launch({
      channel,
      headless: true,
      args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
    });
    break;
  } catch (e) {
    if (channel === 'msedge') throw e;
  }
}

let failures = 0;
try {
  // Warm up: on a fresh server Vite may discover a dependency and reload the
  // page once; let that happen here, so actions (--eval, --keys) aren't lost.
  {
    const warm = await browser.newPage({ viewport: { width: size[0], height: size[1] } });
    await warm.goto(`${base}#/${routes[0]}`, { waitUntil: 'networkidle' }).catch(() => {});
    await warm.waitForTimeout(1500);
    await warm.waitForLoadState('networkidle').catch(() => {});
    await warm.close();
  }
  for (const route of routes) {
    const page = await browser.newPage({ viewport: { width: size[0], height: size[1] } });
    const problems = [];
    page.on('console', (m) => {
      if (m.text().includes('GL Driver Message')) return; // software GL noise in headless Chrome
      if (m.type() === 'error' || m.type() === 'warning') problems.push(`[console.${m.type()}] ${m.text()}`);
    });
    page.on('pageerror', (e) => problems.push(`[pageerror] ${e.message}`));
    await page.goto(`${base}#/${route}`, { waitUntil: 'networkidle' });
    await page.waitForTimeout(wait);
    if (evalCode) {
      await page.evaluate(evalCode).catch(() => {}); // a reload destroys the context mid-call
      // the code may reload the page: wait until the app has rendered again
      await page.waitForTimeout(300);
      await page.waitForFunction(() => (document.querySelector('#app')?.children.length ?? 0) > 1, null, { timeout: 20000 }).catch(() => {});
      await page.waitForTimeout(wait);
      // a dropdown or button the code changed keeps the focus and would swallow --keys; a text box it focused keeps it
      await page
        .evaluate(() => {
          const el = document.activeElement;
          if (el instanceof HTMLSelectElement || el instanceof HTMLButtonElement) el.blur();
        })
        .catch(() => {});
    }
    for (const [x1, y1, x2, y2] of drags) {
      await page.mouse.move(x1, y1);
      await page.mouse.down();
      await page.mouse.move(x2, y2, { steps: 12 });
      await page.mouse.up();
      await page.waitForTimeout(400);
    }
    for (const k of presses) {
      await page.keyboard.press(k);
      await page.waitForTimeout(hold);
    }
    if (keys) {
      await page.mouse.move(size[0] / 2, size[1] / 3);
      for (const k of keys) {
        const key = k === ' ' ? 'Space' : k === '\n' ? 'Enter' : k;
        await page.keyboard.down(key);
        await page.waitForTimeout(hold);
        await page.keyboard.up(key);
        await page.waitForTimeout(hold);
      }
      await page.waitForTimeout(after);
    }
    const file = resolve(root, outDir, route.replace(/[^\w@.-]+/g, '_') + '.png');
    await page.screenshot({ path: file });
    console.log(`saved ${file}`);
    const webgl = await page.evaluate(() => !!document.querySelector('.stage canvas'));
    if (route.startsWith('bench') && !webgl) console.log('  (no WebGL canvas on this page)');
    for (const p of problems) console.log('  ' + p);
    if (problems.some((p) => p.includes('error'))) failures++;
    await page.close();
  }
} finally {
  await browser.close();
  await server.close();
  rmSync(cacheDir, { recursive: true, force: true });
}
process.exit(failures ? 1 : 0);
