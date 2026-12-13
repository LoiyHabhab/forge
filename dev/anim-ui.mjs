#!/usr/bin/env node
// Exercise-figure UI check in the real app (Playwright + Chromium, software WebGL).
//   NODE_PATH=$(npm root -g) node dev/anim-ui.mjs [--port 8451] [--shots dir]
// Checks: the tempo strip + muscle legend under the viewer (exercise page), rep timing matches the exercise's tempo,
// ghost / set-up-marker / slow-motion controls, 2D fallback (switch + no WebGL), and that browsing every exercise in the
// Library never leaves more than one live WebGL context (no leak) while the list thumbnails use none.
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const PORT = +arg('port', 8451), BASE = `http://localhost:${PORT}/`, SHOTS = arg('shots', '');
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
let fails = 0;
const ok = (c, m) => { console.log((c ? '✓ ' : '✗ ') + m); if (!c) fails++; };
const srv = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1'], { cwd: ROOT, stdio: 'ignore' });
for (let i = 0; i < 50; i++) { try { await fetch(BASE); break; } catch (e) { await new Promise(r => setTimeout(r, 100)); } }
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
async function open(init) {
  const c = await browser.newContext({ viewport: { width: 390, height: 800 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
  // count WebGL contexts that are alive (created and not lost)
  await c.addInitScript(() => {
    const live = new Set(); window.__gl = { made: 0, live: () => [...live].filter(g => !g.isContextLost()).length };
    const o = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (t, ...a) { const g = o.call(this, t, ...a); if (g && /webgl/.test(t) && !live.has(g)) { live.add(g); window.__gl.made++; } return g; };
  });
  if (init) await c.addInitScript(init);
  const page = await c.newPage(); page.errors = [];
  page.on('console', m => { if ((m.type() === 'error' || m.type() === 'warning') && !/favicon|ReadPixels|Failed to load resource|GPU stall|Service Worker registration blocked/i.test(m.text())) page.errors.push(m.type() + ': ' + m.text()); });
  page.on('pageerror', e => page.errors.push('pageerror: ' + e.message));
  await page.goto(BASE + '#/today'); await page.waitForSelector('#app *');
  await page.evaluate(async () => {
    const { generatePlan } = await import('./js/plan.js'), C = await import('./js/calc.js');
    const today = C.dayKey(), start = C.addDays(today, -14);
    const prof = { name: 'Sam', units: 'kg', sex: 'male', age: 34, heightCm: 178, weightKg: 102, goalKg: 85, experience: 'beginner', days: 3, workDays: [0, 2, 4], workTime: '17:30', activity: 'light', equip: 'gym', injuries: [], barbell: false, phase: 'cut' };
    const st = { v: 2, profile: prof, plan: generatePlan(prof, 'cut', start), weights: [], measures: [], logs: [], daily: {}, settings: { units: 'kg', sound: false, vibrate: true, tourDone: 1 }, calAdjust: 0, active: null, dismissed: {}, created: Date.parse(start) };
    localStorage.clear(); localStorage.setItem('forge.gym.v1', JSON.stringify(st));
  });
  await page.reload(); await page.waitForSelector('.view *');
  return { c, page };
}
const go = async (page, h, ms = 500) => { await page.evaluate(x => { location.hash = x; }, h); await page.waitForTimeout(ms); };
const shot = async (page, n, sel) => { if (!SHOTS) return; const t = sel ? await page.$(sel) : page; await t.screenshot({ path: path.join(SHOTS, n + '.png') }); };
try {
  /* ---- exercise page: strip, legend, timing ---- */
  let { c, page } = await open();
  await go(page, '#/ex/leg-extension', 900);
  let info = await page.evaluate(() => ({ ph: [...document.querySelectorAll('.fig-tempo .ph')].map(e => e.textContent.trim()), leg: [...document.querySelectorAll('.fig-legend span')].map(e => e.className + ':' + e.textContent), cv: !!document.querySelector('.f3d-cv'), live: window.__gl.live(), marks: document.querySelectorAll('.f3d-mark:not([hidden])').length }));
  ok(info.cv && info.live === 1, `3D viewer mounted, 1 live context (${info.live})`);
  ok(info.ph.join('|') === 'Lift 1 s|Pause 1 s|Lower 3 s', 'tempo strip follows 3-1-1 in movement order: ' + info.ph.join(' | '));
  ok(info.leg.length === 1 && /m1:Quads/.test(info.leg[0]), 'muscle legend: ' + info.leg.join(', '));
  ok(info.marks >= 1, `set-up callouts shown at first (${info.marks})`);
  await shot(page, 'ex-leg-extension');
  // one rep of 3-1-1 = lift 1 + pause 1 + lower 3 + reset .38 = 5.38 s: watch the rep counter
  const t0 = Date.now(); await page.waitForFunction(() => /Rep 2/.test(document.querySelector('.fig-tempo .rep')?.textContent || ''), null, { timeout: 20000 });
  const first = (Date.now() - t0) / 1000;
  const t1 = Date.now(); await page.waitForFunction(() => /Rep 3/.test(document.querySelector('.fig-tempo .rep')?.textContent || ''), null, { timeout: 20000 });
  const rep = (Date.now() - t1) / 1000;
  ok(rep > 4.9 && rep < 6.6, `one rep takes ${rep.toFixed(2)} s (tempo 3-1-1 -> 5.4 s; first ${first.toFixed(1)} s)`);
  // controls: slow motion persists, ghost toggle, tips toggle
  await page.click('.f3d-ctl [data-a=speed]'); await page.click('.f3d-ctl [data-a=ghost]'); await page.click('.f3d-ctl [data-a=tips]');
  let st = await page.evaluate(() => ({ sp: localStorage.getItem('forge.figspeed'), gh: localStorage.getItem('forge.figghost'), lbl: document.querySelector('.f3d-ctl [data-a=speed]').textContent }));
  ok(st.sp === '.5' && st.lbl === '½×' && st.gh === '0', `slow motion + ghost choice remembered (${JSON.stringify(st)})`);
  await page.click('.f3d-ctl [data-a=speed]'); await page.click('.f3d-ctl [data-a=ghost]');
  // 2D switch keeps the strip running
  await page.click('.fig-mode'); await page.waitForTimeout(700);
  info = await page.evaluate(() => ({ svg: !!document.querySelector('#fig .fig-svg'), live: window.__gl.live(), on: document.querySelectorAll('.fig-tempo .ph').length, ghost: document.querySelectorAll('#fig .fig-ghost').length }));
  ok(info.svg && info.live === 0 && info.on === 3 && info.ghost === 2, `2D mode: svg figure with ghosts, strip kept, context released (${JSON.stringify(info)})`);
  await shot(page, 'ex-leg-extension-2d');
  await page.click('.fig-mode'); await page.waitForTimeout(400);
  /* ---- off-screen pause ---- */
  await go(page, '#/ex/lat-pulldown', 800);
  await page.evaluate(() => window.scrollTo(0, 2000)); await page.waitForTimeout(500);
  const r1 = await page.evaluate(() => document.querySelector('.fig-tempo .ph.on i, .fig-tempo .ph i')?.style.transform + document.querySelector('.fig-tempo .rep').textContent);
  await page.waitForTimeout(900);
  const r2 = await page.evaluate(() => document.querySelector('.fig-tempo .ph.on i, .fig-tempo .ph i')?.style.transform + document.querySelector('.fig-tempo .rep').textContent);
  ok(r1 === r2, 'animation is paused while the viewer is scrolled off screen');
  await page.evaluate(() => window.scrollTo(0, 0)); await page.waitForTimeout(300);
  await shot(page, 'ex-lat-pulldown');
  /* ---- browse every exercise from the Library: no context leak ---- */
  await go(page, '#/library', 600);
  const libLive = await page.evaluate(() => window.__gl.live());
  const ids = await page.evaluate(async () => Object.keys((await import('./js/exercises.js')).EX));
  ok(libLive === 0, `Library list uses no WebGL context (${libLive}); ${ids.length} exercises`);
  let maxLive = 0, missing = [];
  for (const id of ids) {
    await go(page, '#/ex/' + id, 160);
    const s = await page.evaluate(() => ({ live: window.__gl.live(), fig: !!document.querySelector('#fig .f3d-cv, #fig .fig-svg') }));
    maxLive = Math.max(maxLive, s.live); if (!s.fig) missing.push(id);
    if (ids.indexOf(id) % 9 === 4) await go(page, '#/library', 120);
  }
  await go(page, '#/library', 400);
  const end = await page.evaluate(() => ({ live: window.__gl.live(), made: window.__gl.made }));
  ok(maxLive <= 1 && end.live === 0, `browsed ${ids.length} exercises: max ${maxLive} live context, ${end.live} left after leaving (${end.made} created in total)`);
  ok(!missing.length, 'every exercise shows a figure' + (missing.length ? ' — missing: ' + missing.join(',') : ''));
  ok(!page.errors.length, 'no console errors / warnings' + (page.errors.length ? ': ' + page.errors.slice(0, 4).join(' | ') : ''));
  await c.close();
  /* ---- no WebGL at all: clean 2D fallback ---- */
  ({ c, page } = await open(() => { const o = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (t, ...a) { return /webgl/.test(t) ? null : o.call(this, t, ...a); }; }));
  await go(page, '#/ex/bench-press', 800);
  info = await page.evaluate(() => ({ svg: !!document.querySelector('#fig .fig-svg'), btn: !!document.querySelector('.fig-mode:not([hidden])'), ph: document.querySelectorAll('.fig-tempo .ph').length, leg: document.querySelectorAll('.fig-legend span').length }));
  ok(info.svg && !info.btn && info.ph >= 2 && info.leg >= 1, `without WebGL: 2D figure, no 3D switch, strip + legend still there (${JSON.stringify(info)})`);
  await shot(page, 'ex-bench-press-nowebgl');
  ok(!page.errors.length, 'no console errors without WebGL' + (page.errors.length ? ': ' + page.errors.slice(0, 4).join(' | ') : ''));
  await c.close();
} catch (e) { console.log('✗ crashed: ' + e.message); fails++; } finally { await browser.close(); srv.kill(); }
console.log(fails ? `${fails} FAILED` : 'all OK');
process.exit(fails ? 1 : 0);
