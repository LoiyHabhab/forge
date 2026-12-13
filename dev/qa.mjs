#!/usr/bin/env node
// Forge regression sweep (Playwright + Chromium).
//   NODE_PATH=$(npm root -g) node dev/qa.mjs [--port 8347] [--only name,name] [--shots]
// Serves the repo root with python3 -m http.server, then drives the app through every route and the
// primary flows on small phones, at 130% font scale, offline, across date edge cases (faked clock),
// with 2 years of data, and with corrupted storage. Exits non-zero on any failure.
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const PORT = +arg('port', 8391), BASE = `http://localhost:${PORT}/`;
const ONLY = (arg('only', '') || '').split(',').filter(Boolean);
const SHOTS = process.argv.includes('--shots'), SHOT_DIR = path.join(ROOT, 'shots', 'qa');
if (SHOTS) fs.mkdirSync(SHOT_DIR, { recursive: true });

const results = [];
let failures = 0;
const log = (...a) => console.log(...a);
function check(cond, msg) { if (!cond) throw new Error(msg); }

// ---------- server ----------
async function startServer() {
  try { await fetch(BASE); throw new Error(`port ${PORT} is already in use — pick another with --port`); } catch (e) { if (/already in use/.test(e.message)) throw e; }
  const p = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1'], { cwd: ROOT, stdio: 'ignore' });
  for (let i = 0; i < 50; i++) { try { await fetch(BASE); return p; } catch (e) { await new Promise(r => setTimeout(r, 100)); } }
  throw new Error('server did not start');
}

// ---------- browser helpers ----------
let browser, lastPage;
const IGNORE = [/favicon/i, /net::ERR_INTERNET_DISCONNECTED/, /Failed to load resource/];
async function ctx({ w = 390, h = 800, zoom = 1, offline = false, reduced = 'no-preference', tz, init } = {}) {
  const c = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, reducedMotion: reduced, ...(tz ? { timezoneId: tz } : {}), serviceWorkers: 'allow' });
  if (zoom !== 1) await c.addInitScript(z => { const f = () => { document.documentElement.style.zoom = z; }; if (document.documentElement) f(); document.addEventListener('DOMContentLoaded', f); }, zoom);
  if (init) await c.addInitScript(init);
  const page = await c.newPage(); lastPage = page;
  page.errors = [];
  page.on('console', m => { if (m.type() === 'error' && !IGNORE.some(r => r.test(m.text()))) page.errors.push('console: ' + m.text()); });
  page.on('pageerror', e => page.errors.push('pageerror: ' + e.message));
  if (offline) await c.setOffline(true);
  return { c, page };
}
const noErrors = (page, where) => { check(!page.errors.length, `${where}: ${page.errors.join(' | ')}`); };
async function settle(page, ms = 450) { await page.waitForTimeout(ms); }
async function shot(page, name) { if (SHOTS) await page.screenshot({ path: path.join(SHOT_DIR, name + '.png') }); }
async function goRoute(page, r) { await page.evaluate(h => { location.hash = h; }, r); await settle(page, 380); }

// Seed a realistic state using the app's own plan generator (runs inside the page).
async function seed(page, o = {}) {
  await page.goto(BASE + '#/today'); await page.waitForSelector('#app *');
  await page.evaluate(async o => {
    const { generatePlan } = await import('./js/plan.js'), C = await import('./js/calc.js'), { EX } = await import('./js/exercises.js');
    const today = C.dayKey();
    const prof = { name: 'Sam', units: 'kg', sex: 'male', age: 34, heightCm: 178, weightKg: 102, goalKg: 85, experience: 'beginner', days: 3, workDays: [0, 2, 4], workTime: '17:30', activity: 'light', equip: 'gym', injuries: o.injuries || [], barbell: false, phase: 'cut' };
    const days = o.days || 28, start = C.addDays(today, -days);
    const plan = generatePlan(prof, 'cut', start);
    const weights = [], daily = {}, logs = [];
    for (let i = days; i >= 0; i--) { const d = C.addDays(today, -i); if (o.dailyAll || i % 2 === 0) weights.push({ d, kg: +(102 - (days - i) * 0.03 + Math.sin(i) * 0.4).toFixed(1) }); if (o.dailyAll || i % 3 === 0) daily[d] = { kcal: 2100 + (i % 7) * 30, protein: 150, water: 2.5, steps: 6000 + (i * 37) % 4000 }; }
    const n = o.workouts ?? 6; const keys = Object.keys(plan.sessions);
    for (let j = 0; j < n; j++) {
      const d = C.addDays(today, -Math.round((j + 1) * (days / Math.max(n, 1))) + 0), key = keys[j % keys.length], ss = plan.sessions[key];
      logs.unshift({ id: 'q' + j, d: d < start ? start : d, type: 'lift', sessionKey: key, name: ss.name, durationSec: 2700, exercises: ss.items.map(it => ({ id: it.id, sets: [1, 2, 3].map(k => ({ w: EX[it.id].kind === 'reps' ? 20 + j * 0.25 : 0, r: 10, done: true })) })), volume: 3000, prs: [], week: 1 });
    }
    logs.sort((a, b) => a.d.localeCompare(b.d));
    const st = { v: 2, profile: prof, plan, weights, measures: [{ d: start, waist: 104 }], logs, daily, settings: { units: 'kg', sound: false, vibrate: true, tourDone: o.tour ? undefined : 1, ...(o.settings || {}) }, calAdjust: 0, active: null, dismissed: {}, created: Date.parse(start) };
    localStorage.clear(); localStorage.setItem('forge.gym.v1', JSON.stringify(st));
  }, o);
  await page.reload(); await page.waitForSelector('.view *'); await settle(page, 300);
}
const state = page => page.evaluate(() => JSON.parse(localStorage.getItem('forge.gym.v1')));
// Settings hub + every sub-screen (js/settings.js)
const SETTINGS = ['#/settings', ...['profile', 'plan', 'nutrition', 'reminders', 'health', 'ai', 'data', 'feel', 'help', 'about'].map(c => '#/settings/' + c)];
const ROUTES = s => ['#/today', '#/plan', '#/plan/edit', '#/session/' + Object.keys(s.plan.sessions)[0], '#/session/' + Object.keys(s.plan.sessions)[0] + '/edit', '#/progress', '#/library', '#/ex/leg-press', '#/ex/plank', ...SETTINGS, '#/food', '#/body', '#/recovery', '#/log/' + (s.logs[s.logs.length - 1]?.id || 'x'), '#/coach'];

async function overflowCheck(page, where) {
  const o = await page.evaluate(() => { const W = innerWidth; const bad = [...document.querySelectorAll('#app *')].filter(e => { const r = e.getBoundingClientRect(); return r.width && r.right > W + 2 && getComputedStyle(e).position !== 'fixed' && !e.closest('.pill-row,.seg,.heat,svg,.fig,canvas,.week,[style*="overflow"]'); }).slice(0, 3).map(e => e.className + ':' + Math.round(e.getBoundingClientRect().right)); return { sw: document.scrollingElement.scrollWidth, W, bad }; });
  check(o.sw <= o.W + 1, `${where}: horizontal scroll ${o.sw} > ${o.W} (${o.bad.join(', ')})`);
}

// ---------- tests ----------
const T = {};

T.onboarding = async () => {
  const { c, page } = await ctx();
  await page.goto(BASE); await page.waitForSelector('[data-act=obNext]');
  await page.click('[data-act=obNext]');
  await page.fill('#o-age', '34'); await page.fill('#o-h', '178'); await page.fill('#o-w', '102'); await page.click('[data-act=obNext]');
  await page.click('[data-act=obNext]'); await page.click('[data-act=obNext]'); await page.click('[data-act=obNext]'); await page.click('[data-act=obNext]');
  await page.waitForSelector('.hero'); await settle(page, 1500);
  // first-run tour: 4 tips
  check(await page.$('.tour-tip'), 'tour did not appear after onboarding');
  await shot(page, 'tour-1');
  for (let i = 0; i < 4; i++) { await page.click('.tour-tip [data-t=next]'); await settle(page, 200); }
  check(!(await page.$('.tour-tip')), 'tour did not close');
  const s = await state(page); check(s.settings.tourDone, 'tourDone not saved'); check(s.v === 2, 'schema version not 2');
  await page.reload(); await settle(page, 1300); check(!(await page.$('.tour-tip')), 'tour shown twice');
  noErrors(page, 'onboarding'); await c.close();
};

for (const [name, opt] of [['routes390', { w: 390, h: 800 }], ['routes360', { w: 360, h: 640 }], ['routesZoom130', { w: 390, h: 800, zoom: 1.3 }], ['routesReducedMotion', { w: 360, h: 640, reduced: 'reduce' }]]) {
  T[name] = async () => {
    const { c, page } = await ctx(opt); await seed(page);
    const s = await state(page);
    for (const r of ROUTES(s)) { await goRoute(page, r); check(await page.$('.view > *'), `${r} rendered nothing`); check(!(await page.$('.view h1:text("This screen hit a snag")')), `${r} hit the error boundary`); await overflowCheck(page, `${name} ${r}`); await shot(page, `${name}-${r.replace(/[#/]+/g, '_')}`); }
    noErrors(page, name); await c.close();
  };
}

T.planEditing = async () => {
  const { c, page } = await ctx(); await seed(page);
  const before = await state(page);
  await goRoute(page, '#/plan'); await page.click('[data-go="/plan/edit"]'); await settle(page);
  // move Monday's workout to Tuesday
  const mon = before.plan.sched[0];
  await page.click('[data-act=peMoveDay][data-i="0"][data-d="1"]'); await settle(page, 200);
  let s = await state(page);
  check(JSON.stringify({ ...s.plan.sched[1], dow: 0 }) === JSON.stringify({ ...mon, dow: 0 }) && s.plan.sched[1].dow === 1, 'move day failed');
  check(s.plan.edited, 'plan.edited not set'); check(s.profile.workDays.includes(1) === (mon.type === 'lift'), 'workDays not synced');
  // change Sunday to cardio via the day menu
  await page.click('[data-act=peDayType][data-i="6"]'); await page.click('.sheet [data-ty=cardio]'); await settle(page);
  s = await state(page); check(s.plan.sched[6].type === 'cardio', 'day type change failed');
  await shot(page, 'plan-edit');
  // session editor
  const key = Object.keys(s.plan.sessions)[0], items0 = s.plan.sessions[key].items.map(x => x.id);
  await goRoute(page, `#/session/${key}/edit`);
  await page.click('[data-act=peMove][data-i="0"][data-d="1"]'); await settle(page, 200);
  s = await state(page); check(s.plan.sessions[key].items[0].id === items0[1] && s.plan.sessions[key].items[1].id === items0[0], 'reorder failed');
  await page.click('[data-act=peRemove][data-i="0"]'); await settle(page, 200);
  s = await state(page); check(s.plan.sessions[key].items.length === items0.length - 1, 'remove failed');
  await page.click('.toast.undo button'); await settle(page, 200);
  s = await state(page); check(s.plan.sessions[key].items.length === items0.length, 'undo remove failed');
  await page.click('[data-act=peAdd]'); await page.fill('#pe-q', 'curl'); await settle(page, 150);
  const pick = await page.getAttribute('.sheet [data-pick]', 'data-pick'); await page.click('.sheet [data-pick]'); await settle(page);
  s = await state(page); check(s.plan.sessions[key].items.some(x => x.id === pick), 'add failed');
  await page.click('[data-act=swapEx][data-i="0"]'); await settle(page, 300);
  if (await page.$('.sheet [data-pick]')) { await page.click('.sheet [data-pick]'); await settle(page); }
  else await page.click('.scrim');
  await shot(page, 'session-edit');
  // persisted across reload
  const snap = JSON.stringify((await state(page)).plan.sessions[key].items);
  await page.reload(); await settle(page); check(JSON.stringify((await state(page)).plan.sessions[key].items) === snap, 'edits not persisted');
  // rebuild guard: keep → plan untouched; rebuild → fresh plan
  await goRoute(page, '#/settings/plan'); await page.click('[data-act=rebuild]'); await page.waitForSelector('.sheet [data-r=keep]');
  await shot(page, 'rebuild-guard');
  await page.click('.sheet [data-r=keep]'); await settle(page);
  check(JSON.stringify((await state(page)).plan.sessions[key].items) === snap, 'keep option changed the plan');
  await goRoute(page, '#/settings/plan'); await page.click('[data-act=rebuild]'); await page.waitForSelector('.sheet [data-r=rebuild]'); await page.click('.sheet [data-r=rebuild]'); await settle(page);
  s = await state(page); check(!s.plan.edited, 'rebuild kept edited flag');
  // injury validation: add knee issue, keep plan → misfits flagged in the editor, and Add hides knee-unfriendly moves
  await goRoute(page, '#/settings/plan'); await page.click('[data-pinj=knee]'); await page.click('[data-act=rebuild]'); await settle(page);
  s = await state(page);
  if (await page.$('.sheet [data-r=keep]')) { await page.click('.sheet [data-r=keep]'); await settle(page); }
  await goRoute(page, '#/plan/edit');
  const ids = await page.evaluate(async () => { const { EX } = await import('./js/exercises.js'); const s = JSON.parse(localStorage.getItem('forge.gym.v1')); return Object.values(s.plan.sessions).flatMap(x => x.items.map(i => i.id)).filter(id => EX[id].avoid.includes('knee')); });
  if (ids.length) check(await page.$('.pe-bad'), 'misfit exercises not flagged');
  noErrors(page, 'planEditing'); await c.close();
};

// Today on a lift day (fixed clock): "Not today?" → rest; move to tomorrow; undo.
T.skipAndMove = async () => {
  const { c, page } = await ctx();
  await page.clock.install({ time: new Date('2026-12-14T09:00:00') }); // Monday
  await seed(page);
  const s0 = await state(page);
  check(s0.plan.sched[0].type === 'lift', 'seed: Monday should be a lift day');
  await page.waitForSelector('[data-act=dayChange]');
  await page.click('[data-act=dayChange]'); await page.click('.sheet [data-ch=rest]'); await settle(page);
  let s = await state(page); check(s.plan.over?.['2026-12-14']?.skipped, 'skip not stored');
  check(await page.$('.pe-banner'), 'skip banner missing'); check((await page.textContent('.hero .tag')).includes('Rest'), 'hero not rest after skip');
  await shot(page, 'skip-today');
  await page.click('[data-act=undoDayChange]'); await settle(page);
  s = await state(page); check(!s.plan.over?.['2026-12-14'], 'undo skip failed');
  await page.click('[data-act=dayChange]'); await page.click('.sheet [data-ch=move]'); await settle(page);
  s = await state(page); check(s.plan.over?.['2026-12-15']?.type === 'lift', 'move to tomorrow failed');
  await page.clock.setFixedTime(new Date('2026-12-15T09:00:00')); await page.reload(); await settle(page);
  check((await page.textContent('.hero h2')) === s.plan.sessions[s.plan.sched[0].session].name, 'moved workout not shown tomorrow');
  noErrors(page, 'skipAndMove'); await c.close();
};

// Reload in the middle of a workout must resume it at the same exercise with completed sets intact.
T.resumeAfterReload = async () => {
  const { c, page } = await ctx(); await seed(page);
  const key = Object.keys((await state(page)).plan.sessions)[0];
  await page.evaluate(k => { location.hash = '#/session/' + k; }, key); await settle(page);
  await page.click('[data-act=startWorkout]'); await page.waitForSelector('.wk [data-w=begin]'); await page.click('[data-w=begin]'); await settle(page, 300);
  await page.click('.wk .setrow.cur [data-w=check]'); await settle(page, 50);
  await page.reload(); await page.waitForSelector('.view *'); await settle(page);
  const s = await state(page); check(s.active && s.active.step === 'ex' && s.active.items[0].sets.some(x => x.done), 'active workout/set lost after immediate reload');
  await page.waitForSelector('.wk .setrow', { timeout: 4000 }); check(await page.$('.wk .setrow.done'), 'resumed without the completed set');
  // a stale (>12 h) unfinished workout is not forced open; Today offers Resume instead
  await page.evaluate(() => { const s = JSON.parse(localStorage.getItem('forge.gym.v1')); s.active.started -= 13 * 36e5; localStorage.setItem('forge.gym.v1', JSON.stringify(s)); location.hash = '#/today'; });
  await page.reload(); await settle(page); check(!(await page.$('.wk')), 'stale workout forced open'); await page.click('[data-act=resume]'); await page.waitForSelector('.wk .setrow.done');
  await shot(page, 'resumed');
  noErrors(page, 'resumeAfterReload'); await c.close();
};

T.offline = async () => {
  const { c, page } = await ctx(); await seed(page);
  await page.evaluate(() => navigator.serviceWorker.ready); await page.reload(); await settle(page, 800);
  check(await page.evaluate(() => !!navigator.serviceWorker.controller), 'service worker not controlling the page');
  await c.setOffline(true);
  await page.reload(); await page.waitForSelector('.view *', { timeout: 8000 });
  const s = await state(page);
  for (const r of ROUTES(s)) { await goRoute(page, r); check(await page.$('.view > *'), 'offline: ' + r + ' empty'); }
  await shot(page, 'offline');
  page.errors = page.errors.filter(e => !/ERR_INTERNET_DISCONNECTED|Failed to fetch|NetworkError/.test(e));
  noErrors(page, 'offline'); await c.close();
};

// Calendar maths & screens across DST, week rollover, month/year end, and a far-west timezone.
T.dates = async () => {
  for (const [tz, t, label] of [['Europe/Berlin', '2026-03-29T01:30:00', 'dst-spring'], ['Europe/Berlin', '2026-10-25T02:30:00', 'dst-autumn'], ['America/Los_Angeles', '2026-12-12T22:30:00', 'west-tz'], ['Pacific/Auckland', '2027-01-31T23:59:30', 'month-year-end'], ['America/New_York', '2026-03-08T01:59:00', 'dst-us']]) {
    const { c, page } = await ctx({ tz });
    await page.clock.install({ time: new Date(t + (tz === 'Pacific/Auckland' ? '+13:00' : tz === 'Europe/Berlin' ? (label === 'dst-spring' ? '+01:00' : '+02:00') : tz === 'America/Los_Angeles' ? '-08:00' : '-05:00')) });
    await seed(page, { days: 60, workouts: 20 });
    const r = await page.evaluate(async () => {
      const C = await import('./js/calc.js'), P = await import('./js/plan.js');
      const out = []; let k = C.dayKey();
      for (let i = 0; i < 400; i++) { const n = C.addDays(k, 1); if (C.diffDays(n, k) !== 1) out.push('diff ' + k); if (C.dow(n) !== (C.dow(k) + 1) % 7) out.push('dow ' + k); k = n; }
      const today = C.dayKey(), lbl = C.fmtDate(today, { day: 'numeric' });
      if (+lbl !== C.parseKey(today).getDate()) out.push('fmtDate shows ' + lbl + ' for ' + today);
      if (P.mondayOf(today) > today || C.diffDays(today, P.mondayOf(today)) > 6) out.push('mondayOf');
      return { out, today };
    });
    check(!r.out.length, `${label}: ${r.out.slice(0, 4).join('; ')}`);
    const s = await state(page);
    for (const rt of ['#/today', '#/plan', '#/progress']) { await goRoute(page, rt); }
    const strip = await page.$$eval('#app .week .day.today', e => e.length); await goRoute(page, '#/today');
    check((await page.$$('.week .day.today')).length === 1, `${label}: week strip should mark exactly one today`);
    // roll the clock forward across midnight and make sure Today follows
    await page.clock.fastForward('00:40'); await page.evaluate(() => { location.hash = '#/plan'; }); await settle(page, 200); await page.evaluate(() => { location.hash = '#/today'; }); await settle(page, 300);
    const t2 = await page.evaluate(async () => (await import('./js/calc.js')).dayKey());
    const shown = await page.textContent('.week .day.today b');
    check(+shown === +t2.slice(8), `${label}: after midnight today shows ${shown}, expected ${t2}`);
    await shot(page, 'dates-' + label);
    noErrors(page, 'dates ' + label); await c.close();
  }
};

// 2 years of daily logs + 300 workouts: load time, storage size, render latency per route.
T.bigData = async () => {
  const { c, page } = await ctx(); await seed(page, { days: 730, workouts: 300, dailyAll: true });
  const size = await page.evaluate(() => localStorage.getItem('forge.gym.v1').length);
  const t0 = Date.now(); await page.reload(); await page.waitForSelector('.hero'); const load = Date.now() - t0;
  const s = await state(page); const lat = {};
  for (const r of ROUTES(s)) {
    // main.js renders synchronously in its hashchange listener; a listener added later fires right after the render
    lat[r] = await page.evaluate(async h => {
      const once = hh => new Promise(res => { if (location.hash === hh) return res(0); const t = performance.now(); addEventListener('hashchange', () => res(Math.round(performance.now() - t)), { once: true }); location.hash = hh; });
      const away = h === '#/coach' ? '#/library' : '#/coach', pause = () => new Promise(r => setTimeout(r, 60));
      await once(away); await pause(); const first = await once(h); await pause(); await once(away); await pause(); const warm = await once(h); await pause(); return [first, warm];
    }, r);
  }
  const saveMs = await page.evaluate(async () => { const S = await import('./js/store.js'); const t = performance.now(); S.save(true); return Math.round(performance.now() - t); });
  log(`    data ${Math.round(size / 1024)} KB · cold load ${load} ms · save ${saveMs} ms · render ms ${JSON.stringify(lat)}`);
  check(size < 2.5e6, 'stored data too big: ' + size);
  check(load < 4000, 'load too slow: ' + load);
  check(saveMs < 120, 'save too slow: ' + saveMs);
  for (const [r, [first, warm]] of Object.entries(lat)) check(warm < 250 && first < 1500, `render ${r} too slow: first ${first} ms, warm ${warm} ms`);
  noErrors(page, 'bigData'); await c.close();
};

// Corrupt / odd storage must never brick the app.
T.corruptStorage = async () => {
  const { c, page } = await ctx(); await seed(page);
  // snapshot exists from the seed load; now corrupt the main key
  await page.evaluate(() => { const p = JSON.parse(localStorage.getItem('forge.gym.prev') || 'null'); if (p) { p.day = '2000-01-01'; localStorage.setItem('forge.gym.prev', JSON.stringify(p)); } localStorage.setItem('forge.gym.v1', '{"profile":{"name":"x"'); });
  await page.reload(); await page.waitForSelector('[data-act=rcReset]');
  await shot(page, 'recovery');
  check((await page.evaluate(() => localStorage.getItem('forge.gym.v1'))) === '{"profile":{"name":"x"', 'corrupt data was overwritten before the user chose');
  check(await page.$('[data-act=rcSnap]'), 'snapshot restore not offered');
  await page.click('[data-act=rcSnap]'); await page.waitForSelector('.hero');
  // structurally odd but valid JSON → migrate repairs it
  await page.evaluate(() => { const s = JSON.parse(localStorage.getItem('forge.gym.v1')); s.weights = 'oops'; s.logs.push(null, { d: 'bad' }); s.daily = []; s.plan.sessions[Object.keys(s.plan.sessions)[0]].items.push({ id: 'no-such-exercise' }); s.active = { type: 'lift', items: [{ id: 'nope' }] }; localStorage.setItem('forge.gym.v1', JSON.stringify(s)); });
  await page.reload(); await page.waitForSelector('.hero');
  for (const r of ['#/progress', '#/plan', ...SETTINGS]) await goRoute(page, r);
  const s = await state(page); check(Array.isArray(s.weights) && s.weights.length >= 1 && !s.active, 'migrate did not repair state');
  // plan missing entirely → regenerated
  await page.evaluate(() => { const s = JSON.parse(localStorage.getItem('forge.gym.v1')); s.plan = { broken: true }; localStorage.setItem('forge.gym.v1', JSON.stringify(s)); });
  await page.evaluate(() => { location.hash = '#/today'; }); await page.reload(); await page.waitForSelector('.hero'); await settle(page, 300); check((await state(page)).plan?.sched?.length === 7, 'plan not regenerated');
  // full reset path
  await page.evaluate(() => localStorage.setItem('forge.gym.v1', 'garbage')); await page.reload(); await page.click('[data-act=rcReset]'); await page.click('.sheet [data-y]'); await page.waitForSelector('[data-act=obNext]');
  noErrors(page, 'corruptStorage'); await c.close();
};

T.backupRestore = async () => {
  const { c, page } = await ctx(); await seed(page, { days: 40 });
  await page.waitForSelector('.bk-card'); await shot(page, 'backup-card');
  const dl = page.waitForEvent('download'); await page.click('[data-act=bkNow]'); const d = await dl; const file = await d.path();
  await settle(page); check(!(await page.$('.bk-card')), 'backup card still shown after backing up');
  check((await state(page)).settings.lastBackup, 'lastBackup not recorded');
  // wipe a log, then restore the file through Settings › Restore
  await page.evaluate(() => { const s = JSON.parse(localStorage.getItem('forge.gym.v1')); s.logs = []; localStorage.setItem('forge.gym.v1', JSON.stringify(s)); }); await page.reload(); await settle(page);
  await goRoute(page, '#/settings/data'); await page.click('[data-act=restore]'); await page.waitForSelector('#rs-f', { state: 'attached' });
  await shot(page, 'restore-sheet');
  await page.setInputFiles('#rs-f', file); await page.waitForSelector('.sheet [data-y]'); await page.click('.sheet [data-y]'); await settle(page, 600);
  check((await state(page)).logs.length === 6, 'restore did not bring back the logs');
  // undo restore is offered
  await goRoute(page, '#/settings/data'); await page.click('[data-act=restore]'); check(await page.$('.sheet [data-r=undo]'), 'undo restore not offered'); await page.click('.scrim');
  noErrors(page, 'backupRestore'); await c.close();
};

T.whatsNew = async () => {
  const { c, page } = await ctx({ init: () => { window.FORGE_BUILD = '999 · abc1234'; } }); await seed(page, { settings: { seenBuild: '998 · old' } });
  await page.waitForSelector('.sheet .wn-row', { timeout: 4000 }); await shot(page, 'whats-new'); await page.click('.sheet [data-ok]'); await settle(page);
  await page.reload(); await settle(page, 2000); check(!(await page.$('.sheet .wn-row')), "What's new shown twice");
  noErrors(page, 'whatsNew'); await c.close();
};

// Accessibility: names on interactive elements, tap targets, text contrast on the main screens.
T.a11y = async () => {
  const { c, page } = await ctx(); await seed(page);
  const s = await state(page); const issues = [];
  for (const r of ROUTES(s)) {
    await goRoute(page, r);
    const res = await page.evaluate(() => {
      const out = [], lum = c => { const [r, g, b] = c.map(v => { v /= 255; return v <= .03928 ? v / 12.92 : Math.pow((v + .055) / 1.055, 2.4); }); return .2126 * r + .7152 * g + .0722 * b; };
      const rgb = s => (s.match(/[\d.]+/g) || []).map(Number);
      const bgOf = e => { for (let x = e; x; x = x.parentElement) { const cs = getComputedStyle(x), b = rgb(cs.backgroundColor); if (b.length >= 3 && (b[3] ?? 1) > .5) return b; if (cs.backgroundImage !== 'none' && x.classList.contains('card')) return [20, 28, 51]; } return [10, 15, 30]; };
      document.querySelectorAll('#app button, #app a, #app [role=button], #nav a, #app input, #app select').forEach(e => {
        const r = e.getBoundingClientRect(); if (!r.width || getComputedStyle(e).visibility === 'hidden' || e.closest('[hidden]')) return;
        const name = (e.getAttribute('aria-label') || e.textContent || e.title || e.placeholder || (e.labels?.[0]?.textContent) || e.value || '').trim();
        if (!name && !e.closest('label')) out.push('no name: ' + e.outerHTML.slice(0, 80));
        // weekday pickers (7 across a phone card) are 41x44; 3D figure controls keep their compact look but extend the hit area to 44px with ::after (css/ux.css)
        if ((e.tagName === 'BUTTON' || e.tagName === 'A') && (r.height < 43.5 || r.width < 43.5) && !e.closest('.setrow,.heat,.f3d-views,.f3d-ctl,.seg.wd') && !e.classList.contains('fig-mode')) out.push(`small target ${Math.round(r.width)}x${Math.round(r.height)}: ${(name || e.className).slice(0, 40)}`);
      });
      document.querySelectorAll('#app p, #app span, #app small, #app b, #app .tiny, #app label, #app li').forEach(e => {
        if (!e.textContent.trim() || e.children.length > 2) return; const cs = getComputedStyle(e); if (cs.visibility === 'hidden' || +cs.opacity < .5) return;
        const fg = rgb(cs.color), bg = bgOf(e); if (fg.length < 3) return;
        const L1 = lum(fg), L2 = lum(bg), ratio = (Math.max(L1, L2) + .05) / (Math.min(L1, L2) + .05), big = parseFloat(cs.fontSize) >= 18.6 || (parseFloat(cs.fontSize) >= 14 && +cs.fontWeight >= 700);
        if (ratio < (big ? 3 : 4.5)) out.push(`contrast ${ratio.toFixed(2)}: "${e.textContent.trim().slice(0, 30)}"`);
      });
      document.querySelectorAll('#app svg.chart, #app .chart svg, #app svg[class*=chart]').forEach(svg => { if (!svg.getAttribute('aria-label') && !svg.closest('[aria-label]')) out.push('chart without label'); });
      return out;
    });
    res.forEach(x => issues.push(r + ' ' + x));
  }
  const uniq = [...new Set(issues)];
  if (uniq.length) log('    a11y findings:\n      ' + uniq.slice(0, 60).join('\n      '));
  check(!uniq.length, uniq.length + ' accessibility findings');
  noErrors(page, 'a11y'); await c.close();
};

// Visual layering & clipping on a small phone: sheets above the rest bar, last workout controls reachable while
// resting, nothing clipped by its card, glossary words never split headings. Saves screenshots with --shots.
T.visual = async () => {
  const { c, page } = await ctx({ w: 360, h: 640 });
  await page.clock.install({ time: new Date('2026-12-14T09:00:00') }); // Monday = lift day
  await seed(page);
  const clipped = () => page.evaluate(() => [...document.querySelectorAll('#app .card .btn, #app .card b, #app .card h3, #app .ex-row b')].filter(e => { const r = e.getBoundingClientRect(), cd = e.closest('.card,.ex-row').getBoundingClientRect(); return r.width && (r.right > cd.right + 1 || r.left < cd.left - 1); }).slice(0, 3).map(e => e.textContent.trim().slice(0, 30)));
  const s = await state(page), key = Object.keys(s.plan.sessions)[0];
  for (const r of ['#/today', '#/food', '#/progress', '#/session/' + key, '#/ex/leg-press', ...SETTINGS, '#/coach']) { await goRoute(page, r); const bad = await clipped(); check(!bad.length, `${r}: clipped by its card: ${bad.join(', ')}`); await shot(page, 'visual-' + r.replace(/[#/]+/g, '_')); }
  const split = await page.evaluate(() => [...document.querySelectorAll('h1 .gls, h2 .gls, h3 .gls, h4 .gls')].length); check(!split, 'glossary wrapped a heading');
  await goRoute(page, '#/today'); await page.click('[data-act=startWorkout]'); await page.waitForSelector('[data-w=begin]'); await page.click('[data-w=begin]'); await settle(page, 300);
  await page.click('.wk .setrow.cur [data-w=check]'); await page.waitForSelector('.restbar'); await settle(page, 300);
  await page.evaluate(() => document.querySelector('.wk').scrollTo(0, 1e5)); await settle(page, 200);
  const nextFree = await page.evaluate(() => { const b = document.querySelector('[data-w=next]').getBoundingClientRect(), bar = document.querySelector('.restbar').getBoundingClientRect(); return b.bottom <= bar.top; });
  check(nextFree, 'rest bar covers the Next exercise button'); await shot(page, 'visual-rest');
  await page.click('[data-w=menu]'); await page.waitForSelector('.sheet .btn'); await settle(page, 450);
  const onTop = await page.evaluate(() => { const bs = [...document.querySelectorAll('.sheet .btn, .sheet button')]; const b = bs[bs.length - 1].getBoundingClientRect(); const el = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2); return !!el?.closest('.sheet'); });
  check(onTop, 'rest bar is drawn over an open sheet'); await shot(page, 'visual-sheet-over-rest');
  noErrors(page, 'visual'); await c.close();
};

// ---------- runner ----------
const server = await startServer();
browser = await chromium.launch();
for (const [name, fn] of Object.entries(T)) {
  if (ONLY.length && !ONLY.includes(name)) continue;
  const t = Date.now();
  try { await fn(); results.push([name, 'ok']); log(`✓ ${name} (${Date.now() - t} ms)`); }
  catch (e) { failures++; try { fs.mkdirSync(SHOT_DIR, { recursive: true }); await lastPage?.screenshot({ path: path.join(SHOT_DIR, 'FAIL-' + name + '.png') }); } catch (e2) {} results.push([name, e.message]); log(`✗ ${name}: ${e.message.split('\n')[0]}`); }
}
await browser.close(); server?.kill();
log(`\n${results.length - failures}/${results.length} passed`);
process.exit(failures ? 1 : 0);
