#!/usr/bin/env node
// Galaxy Watch: a whole workout driven from the watch only (Playwright + Chromium, mocked ForgeNative).
//   NODE_PATH=$(npm root -g) node dev/test-watch-flow.mjs [--port 8481] [--only name,name]
// The mock behaves like ForgeWear.kt / ForgeWorkout.kt: a watch tap gets a timestamp `at`; workout ids go to the
// `workoutAction` listener when one is registered, otherwise into the consumeActions() queue; 'startToday' is queued
// for consumeQuickActions() and announced with `quickAction`. The "watch" only taps buttons the last payload offered
// (showWorkout/updateWorkout) or the idle screen's Start (widget snapshot `startLabel`). Time is a Playwright fake clock.
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const PORT = +arg('port', 8481), BASE = `http://localhost:${PORT}/`;
const ONLY = (arg('only', '') || '').split(',').filter(Boolean);
const SHOTS = process.argv.includes('--shots'), SHOT_DIR = path.join(ROOT, 'shots', 'watch');
if (SHOTS) fs.mkdirSync(SHOT_DIR, { recursive: true });
const shot = (page, name) => SHOTS ? page.screenshot({ path: path.join(SHOT_DIR, name + '.png') }) : null;
let failures = 0;
const check = (c, m) => { if (!c) throw new Error(m); };

async function startServer() {
  try { await fetch(BASE); throw new Error(`port ${PORT} is already in use — pick another with --port`); } catch (e) { if (/already in use/.test(e.message)) throw e; }
  const p = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1'], { cwd: ROOT, stdio: 'ignore' });
  for (let i = 0; i < 50; i++) { try { await fetch(BASE); return p; } catch (e) { await new Promise(r => setTimeout(r, 100)); } }
  throw new Error('server did not start');
}

// ---- mocked native side (runs in the page before the app) ----
function mockNative() {
  const L = {}, Q = { workout: [], quick: [] }, log = [];
  // taps queued natively while the app was not running (survive the reload, like SharedPreferences)
  try { Q.quick = JSON.parse(localStorage.getItem('__mockQuick') || '[]'); localStorage.removeItem('__mockQuick'); } catch (e) {}
  let last = 0;
  const W = window.__w = { payload: null, widget: null, calls: log, Q, L, hides: 0, shows: 0 };
  const stamp = () => (last = Math.max(Date.now(), last + 1));
  const emit = (name, ev) => { const ls = L[name] || []; ls.forEach(f => f(ev)); return ls.length > 0; };
  const WORKOUT = new Set(['setdone', 'skiprest', 'rest+30', 'nextex', 'feel:easy', 'feel:good', 'feel:hard', 'finish', 'cstart', 'cpause', 'cfinish']);
  // ForgeWear.onMessage(PATH_ACTION, id)
  W.tap = (id, { dup = false } = {}) => {
    const at = stamp();
    if (id === 'startToday') { Q.quick.push({ id, at }); emit('quickAction', { id, at }); return at; }
    if (!WORKOUT.has(id)) throw new Error('unknown watch id ' + id);
    if (dup) { Q.workout.push({ id, at }); emit('workoutAction', { id, at }); return at; } // old APK: live AND queued
    if (!emit('workoutAction', { id, at })) Q.workout.push({ id, at });
    return at;
  };
  W.replay = (id, at) => { emit('workoutAction', { id, at }); Q.workout.push({ id, at }); };
  const ok = v => Promise.resolve(v || {});
  const api = {
    addListener(name, cb) { (L[name] = L[name] || []).push(cb); return { remove() { L[name] = (L[name] || []).filter(f => f !== cb); } }; },
    showWorkout(p) { log.push('show'); W.shows++; W.payload = JSON.parse(JSON.stringify(p)); return ok({ shown: true }); },
    updateWorkout(p) { log.push('update'); W.shows++; W.payload = JSON.parse(JSON.stringify(p)); return ok({ shown: true }); },
    hideWorkout() { log.push('hide'); W.hides++; W.payload = null; return ok(); },
    consumeActions() { const a = Q.workout.splice(0); return ok({ actions: a }); },
    consumeQuickActions() { const a = Q.quick.splice(0); return ok({ actions: a }); },
    setWidgetData(d) { log.push('widget'); W.widget = JSON.parse(JSON.stringify(d)); return ok(); },
    getLaunchRoute() { return ok({ route: null }); },
    hasNotificationPermission() { return ok({ granted: true }); },
    getWatchStatus() { return ok({ available: true, connected: true, appInstalled: true, watchName: 'Galaxy Watch' }); },
  };
  window.Capacitor = { Plugins: { ForgeNative: new Proxy(api, { get: (t, k) => k in t ? t[k] : (k === 'then' ? undefined : () => ok({})) }) } };
}

let browser;
async function open({ day = 'lift', queue = [], autoWarmup = false } = {}) {
  const c = await browser.newContext({ viewport: { width: 390, height: 800 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  const page = await c.newPage();
  page.errors = [];
  page.on('console', m => { if (m.type() === 'error' && !/favicon|Failed to load resource/i.test(m.text())) page.errors.push('console: ' + m.text()); });
  page.on('pageerror', e => page.errors.push('pageerror: ' + e.message));
  page.on('dialog', d => { page.errors.push('dialog: ' + d.message()); d.dismiss(); });
  await page.clock.install({ time: new Date('2026-12-14T17:30:00') }); // a Monday, 17:30 local
  await c.addInitScript(mockNative);
  await page.goto(BASE + '#/today'); await page.waitForSelector('#app *');
  await page.evaluate(async ({ day, queue, autoWarmup }) => {
    const { generatePlan } = await import('./js/plan.js'), C = await import('./js/calc.js'), { EX } = await import('./js/exercises.js');
    const today = C.dayKey(), start = C.addDays(today, -21);
    const prof = { name: 'Sam', units: 'kg', sex: 'male', age: 34, heightCm: 178, weightKg: 102, goalKg: 85, experience: 'beginner', days: 3, workDays: [0, 2, 4], workTime: '17:30', activity: 'light', equip: 'gym', injuries: [], barbell: false, phase: 'cut' };
    const plan = generatePlan(prof, 'cut', start), key = Object.keys(plan.sessions)[0];
    plan.over = { [today]: day === 'lift' ? { dow: C.dow(today), type: 'lift', session: key } : { dow: C.dow(today), type: day } };
    const logs = [];
    for (let j = 0; j < 3; j++) { const k = Object.keys(plan.sessions)[j % Object.keys(plan.sessions).length]; logs.push({ id: 'q' + j, d: C.addDays(today, -7 * (3 - j)), type: 'lift', sessionKey: k, name: plan.sessions[k].name, durationSec: 2700, exercises: plan.sessions[k].items.map(it => ({ id: it.id, sets: [1, 2, 3].map(() => ({ w: EX[it.id].kind === 'reps' ? 20 : 0, r: 10, done: true })) })), volume: 3000, prs: [], week: 1 }); }
    const st = { v: 2, profile: prof, plan, weights: [{ d: start, kg: 102 }], measures: [], logs, daily: {}, settings: { units: 'kg', sound: false, vibrate: false, tourDone: 1, autoWarmup, whatsNew: 999 }, calAdjust: 0, active: null, dismissed: {}, created: Date.parse(start) };
    localStorage.clear(); localStorage.setItem('forge.gym.v1', JSON.stringify(st));
    if (queue.length) localStorage.setItem('__mockQuick', JSON.stringify(queue.map(q => ({ ...q, at: Date.now() + q.at }))));
  }, { day, queue, autoWarmup });
  await page.reload(); await page.waitForSelector('.view *');
  await page.clock.runFor(3000); // boot timers (widgets push at 1.2 s, resync, …)
  return { c, page };
}
// Long jumps skip ahead (fastForward fires each due timer once) — running every animation frame of a 20-minute cardio
// session would take ages — then run 600 ms normally so the 250 ms rest ticker and the 1 s question ticker react.
const adv = async (page, ms) => { if (ms > 2000) { await page.clock.fastForward(ms - 600); await page.clock.runFor(600); } else await page.clock.runFor(ms); };
const W = page => page.evaluate(() => ({ payload: window.__w.payload, widget: window.__w.widget, calls: window.__w.calls.slice(), hides: window.__w.hides }));
const st = page => page.evaluate(() => JSON.parse(localStorage.getItem('forge.gym.v1')));
const sheets = page => page.evaluate(() => document.querySelectorAll('.sheet').length);
// The watch taps a button only if the phone's last payload offers it (or Start on the idle screen).
async function tap(page, id, o = {}) {
  if (id !== 'startToday' && !o.force) {
    const p = (await W(page)).payload;
    check(p && p.actions.some(a => a.id === id), `watch has no "${id}" button (phase ${p?.phase}, actions ${p?.actions.map(a => a.id).join(',')})`);
  }
  const at = await page.evaluate(([id, o]) => window.__w.tap(id, o), [id, o]);
  await adv(page, 400); // let the screen settle (sheet close animation 240 ms, 200 ms feel → next)
  return at;
}
const noErrors = (page, where) => check(!page.errors.length, `${where}: ${page.errors.join(' | ')}`);

// Finish the current exercise from the watch: Done set until the feel question (or the next exercise) shows up.
async function doExercise(page) {
  const s0 = await st(page), idx0 = s0.active.idx;
  for (let guard = 0; guard < 20; guard++) {
    const p = (await W(page)).payload;
    if (p.phase !== 'ex') return p;
    const s = await st(page); if (s.active.idx !== idx0 || s.active.step !== 'ex') return p;
    if (p.actions.some(a => a.id === 'setdone')) await tap(page, 'setdone');
    else if (p.actions.some(a => a.id === 'skiprest')) await tap(page, 'skiprest');
    else if (p.actions.some(a => a.id === 'nextex')) await tap(page, 'nextex');
    else throw new Error('stuck: ' + JSON.stringify(p.actions));
  }
  throw new Error('exercise did not finish');
}

const T = {};

// Start → every set → feel (watch / phone sheet / timeout default) → Save & finish, all from the watch.
T.fullLiftFromWatch = async () => {
  const { c, page } = await open();
  let w = await W(page), s = await st(page);
  const key = Object.keys(s.plan.sessions)[0], sess = s.plan.sessions[key];
  check(w.widget?.startLabel === 'Start ' + sess.name, 'idle start label: ' + w.widget?.startLabel);
  check(!w.payload, 'no workout on the watch before starting');

  await tap(page, 'startToday');
  s = await st(page); w = await W(page);
  check(s.active?.type === 'lift' && s.active.step === 'ex' && s.active.viaWatch, 'started straight into the first exercise: ' + JSON.stringify(s.active && { step: s.active.step }));
  check(await page.$('.wk'), 'workout screen open on the phone');
  check(!(await page.$('.wk .rdy')) && (await sheets(page)) === 0, 'no readiness check-in / sheet when started from the watch');
  check(w.payload?.phase === 'ex' && w.payload.actions.some(a => a.id === 'setdone'), 'watch got the first set immediately');
  check(w.payload.exercise && /Set|Warm-up/.test(w.payload.setLabel), 'payload set label: ' + w.payload.setLabel);

  // a second Start (e.g. delivered twice / tapped again) only resumes
  await tap(page, 'startToday'); s = await st(page);
  check(s.active.idx === 0 && s.logs.length === 3, 'second Start did not restart');

  // dedupe: the same tap delivered live and queued (older APKs) applies once; a replayed timestamp is ignored
  const it0 = s.active.items[0], open0 = it0.sets.filter(x => !x.done).length;
  const at = await tap(page, 'setdone', { dup: true });
  await page.evaluate(at => window.__w.replay('setdone', at), at); await adv(page, 300);
  // reopening the workout screen reads the native queue (holding both copies): still applied once
  await page.evaluate(() => import('./js/workout.js').then(m => m.resumeWorkout())); await adv(page, 400);
  s = await st(page);
  check((await page.evaluate(() => window.__w.Q.workout.length)) === 0, 'queue was consumed');
  check(s.active.items[0].sets.filter(x => !x.done).length === open0 - 1, 'same tap live + queued + replayed applied once');

  const n = s.active.items.length, feelPlan = [];
  let ex = 0;
  while (true) {
    s = await st(page);
    if (s.active.step === 'done') break;
    const cur = s.active.idx, item = s.active.items[cur];
    const p = await doExercise(page);
    s = await st(page);
    if (p.phase === 'feel' && s.active.ask) {
      check(s.active.ask.idx === cur, 'question is about the exercise just finished');
      check(p.exercise.includes('feel'), 'feel prompt text: ' + p.exercise);
      check(['feel:easy', 'feel:good', 'feel:hard'].every(id => p.actions.some(a => a.id === id)), 'three answers on the watch');
      check((await sheets(page)) === 1 && await page.$('.feel-sheet'), 'phone sheet shown alongside');
      if (ex === 0) await shot(page, 'feel-watch-mode');
      const mode = ex % 3; // 0: watch answer, 1: phone answer, 2: no answer (default when the rest ends)
      if (s.active.step === 'ex') check(p.restEndsAtEpochMs > Date.now() - 5000 || p.actions.some(a => a.id === 'skiprest'), 'rest runs while asking');
      if (mode === 0) {
        await tap(page, 'feel:easy');
        s = await st(page); w = await W(page);
        check(s.active.items[cur].feel === 'easy' && !s.active.ask, 'watch answer applied');
        check((await sheets(page)) === 0, 'phone sheet closed after the watch answered');
        check(w.payload.phase !== 'feel' && /Too easy/.test(w.payload.note || ''), 'watch prompt cleared with a confirmation');
        feelPlan[cur] = 'easy';
      } else if (mode === 1) {
        await page.click('.feel-sheet [data-f=hard]'); await adv(page, 400);
        s = await st(page); w = await W(page);
        check(s.active.items[cur].feel === 'hard' && !s.active.ask, 'phone answer applied');
        check(w.payload.phase !== 'feel', 'phone answer cleared the watch prompt');
        check((await sheets(page)) === 0, 'sheet closed');
        feelPlan[cur] = 'hard';
      } else {
        if (s.active.step === 'ex') {
          const left = Math.max(0, (p.restEndsAtEpochMs || 0) - (await page.evaluate(() => Date.now())));
          await adv(page, left + 1500);
        } else await adv(page, 91e3);
        s = await st(page); w = await W(page);
        check(s.active.items[cur].feel === 'good' && !s.active.ask, 'unanswered → "good" when the rest ended');
        check((await sheets(page)) === 0, 'sheet closed by the default');
        check(/counted as/.test(w.payload?.note || ''), 'watch shows the default was applied: ' + w.payload?.note);
        feelPlan[cur] = 'good';
        // a late answer for the settled question does nothing
        await tap(page, 'feel:hard', { force: true }); s = await st(page);
        check(s.active.items[cur].feel === 'good', 'late answer ignored');
      }
      ex++;
    } else feelPlan[cur] = item.feel ?? null;
    if (s.active.step !== 'done') check(s.active.idx !== cur, 'moved to the next exercise');
  }
  check(ex >= 3, 'workout had at least 3 feel questions (got ' + ex + ')');

  // done: summary on the watch, no sheet on the phone
  w = await W(page); s = await st(page);
  if (w.payload.phase === 'feel') { await tap(page, 'feel:good'); w = await W(page); }
  check(w.payload.phase === 'done' && w.payload.actions.some(a => a.id === 'finish'), 'watch shows Save & finish: ' + w.payload.phase);
  check(w.payload.summary && w.payload.summary.sets > 0 && w.payload.summary.mins >= 1 && /kg/.test(w.payload.summary.volume), 'summary numbers: ' + JSON.stringify(w.payload.summary));
  check(!w.payload.actions.some(a => /discard/i.test(a.id)), 'no discard on the watch');
  check((await sheets(page)) === 0, 'no blocking sheet left on the phone');
  await shot(page, 'done');
  if (SHOTS) console.log('  watch done payload', JSON.stringify(w.payload));
  const callsBefore = w.calls.length;
  await tap(page, 'finish');
  s = await st(page); w = await W(page);
  check(!s.active && s.logs.length === 4, 'saved, active cleared');
  check(!(await page.$('.wk')) && (await sheets(page)) === 0, 'workout screen closed, nothing left open');
  check(w.payload === null, 'watch workout cleared');
  const after = w.calls.slice(callsBefore);
  check(after.indexOf('widget') >= 0 && after.indexOf('widget') < after.indexOf('hide'), 'widget/done-today pushed before hideWorkout: ' + after.join(','));
  check(w.widget.todayDone && w.widget.startLabel === null && !w.widget.activeWorkout, 'idle: done today, no Start button');
  // finish delivered twice: nothing more happens
  await page.evaluate(() => window.__w.tap('finish')); await adv(page, 300); s = await st(page);
  check(s.logs.length === 4, 'second finish ignored');
  const logW = s.logs[3];
  check(logW.sessionKey === key && logW.type === 'lift' && logW.volume > 0 && Array.isArray(logW.prs), 'log fields');
  noErrors(page, 'fullLiftFromWatch');
  await c.close();

  // ---- the same workout on the phone (Begin, tick every set, same feel answers, Save) gives the same log ----
  const ph = await open(), pg = ph.page;
  await pg.evaluate(() => { document.querySelector('.hero [data-act=startWorkout]').click(); });
  await adv(pg, 400);
  await pg.click('[data-w=begin]'); await adv(pg, 300);
  for (let guard = 0; guard < 200; guard++) {
    let a = (await st(pg)).active; if (!a || a.step === 'done') break;
    const row = await pg.$('#sets .setrow:not(.done) [data-w=check]');
    if (row) { await row.click(); await adv(pg, 300); }
    a = (await st(pg)).active; if (a.step === 'done') break;
    const it = a.items[a.idx];
    if (it.sets.every(x => x.done)) {
      await adv(pg, 900); // auto-advance → feel sheet
      if (await pg.$('.feel-sheet')) { const f = feelPlan[a.idx]; await pg.click(`.feel-sheet [data-f="${f || ''}"]`); await adv(pg, 700); }
    }
  }
  check((await st(pg)).active?.step === 'done', 'phone run reached the summary');
  await pg.click('[data-w=finish]'); await adv(pg, 400);
  const logP = (await st(pg)).logs[3];
  const norm = l => JSON.stringify({ ...l, id: 0, durationSec: 0 });
  if (SHOTS) console.log('  log', norm(logW));
  check(norm(logP) === norm(logW), 'watch log equals the phone log\nwatch ' + norm(logW) + '\nphone ' + norm(logP));
  noErrors(pg, 'phone reference run');
  await ph.c.close();
};

// Phone-mode question (last set ticked on the phone): the blocking sheet is mirrored on the watch; a watch answer
// closes it and moves on; with no answer anywhere it defaults after 90 s. Answering on the phone clears the watch.
T.phoneSheetMirrored = async () => {
  const { c, page } = await open();
  await page.evaluate(() => { document.querySelector('.hero [data-act=startWorkout]').click(); });
  await adv(page, 400);
  check(!(await W(page)).payload, 'intro (check-in) is not on the watch');
  let w;
  await page.click('[data-w=begin]'); await adv(page, 300);
  const tickAll = async () => { for (let i = 0; i < 12; i++) { const r = await page.$('#sets .setrow:not(.done) [data-w=check]'); if (!r) break; await r.click(); await adv(page, 200); } await adv(page, 900); };
  // exercise 1: answered on the watch
  let s = await st(page); const first = s.active.idx;
  await tickAll();
  s = await st(page);
  check(s.active.ask?.block && (await sheets(page)) === 1, 'phone sheet open (blocking)');
  w = await W(page); check(w.payload.phase === 'feel', 'mirrored on the watch');
  await tap(page, 'feel:hard');
  s = await st(page);
  check(s.active.items[first].feel === 'hard' && s.active.idx !== first && (await sheets(page)) === 0, 'watch answer closed the sheet and moved on');
  // exercise 2: answered on the phone
  const second = s.active.idx;
  await tickAll();
  check((await W(page)).payload.phase === 'feel', 'watch asks for exercise 2');
  await page.click('.feel-sheet [data-f=easy]'); await adv(page, 600);
  s = await st(page); w = await W(page);
  check(s.active.items[second].feel === 'easy' && w.payload.phase === 'ex', 'phone answer cleared the watch prompt');
  // exercise 3: nobody answers → default after 90 s
  const third = s.active.idx;
  await tickAll();
  check((await sheets(page)) === 1, 'sheet for exercise 3');
  await adv(page, 92e3);
  s = await st(page);
  check(s.active.items[third].feel === 'good' && s.active.idx !== third && (await sheets(page)) === 0, 'defaulted to good and moved on');
  // dismissing the sheet on the phone (scrim) drops a phone-mode question, as before
  const fourth = s.active.idx;
  await tickAll();
  if (await page.$('.feel-sheet')) {
    await page.click('.scrim', { position: { x: 10, y: 10 } }); await adv(page, 400);
    s = await st(page); w = await W(page);
    check(!s.active.ask && s.active.idx === fourth && w.payload.phase === 'ex' && w.payload.actions.some(a => a.id === 'nextex'), 'dismissed: back to Next on the watch');
  }
  noErrors(page, 'phoneSheetMirrored'); await c.close();
};

// The phone app was not running: the queued Start is applied when it opens (the "Tap to start" notification);
// stale starts are ignored; with a workout in progress Start resumes it, skipping the check-in screen.
T.startQueuedAndResume = async () => {
  let { c, page } = await open({ queue: [{ id: 'startToday', at: -60e3 }] });
  await adv(page, 500);
  let s = await st(page);
  check(s.active?.step === 'ex' && await page.$('.wk'), 'queued start applied on boot');
  check((await W(page)).payload?.phase === 'ex', 'watch got the workout');
  noErrors(page, 'queued start'); await c.close();

  ({ c, page } = await open({ queue: [{ id: 'startToday', at: -31 * 60e3 }] }));
  await adv(page, 500); s = await st(page);
  check(!s.active && !(await page.$('.wk')), 'start older than 30 min ignored');
  await c.close();

  ({ c, page } = await open({ autoWarmup: true }));
  await page.evaluate(() => { document.querySelector('.hero [data-act=startWorkout]').click(); });
  await adv(page, 400);
  await page.click('[data-w=menu]'); await adv(page, 300); await page.click('.sheet [data-m=pause]'); await adv(page, 600);
  let w = await W(page);
  check(w.widget.startLabel === 'Resume workout' && w.widget.activeWorkout, 'idle shows Resume: ' + w.widget.startLabel);
  await tap(page, 'startToday');
  s = await st(page); w = await W(page);
  check(s.active.step === 'ex' && await page.$('.wk') && !(await page.$('.routine, .rt')) && (await sheets(page)) === 0, 'resumed past the check-in and the warm-up gate');
  check(w.payload?.phase === 'ex', 'watch shows the workout after Resume');
  noErrors(page, 'resume'); await c.close();

  // rest day: no Start
  ({ c, page } = await open({ day: 'rest' }));
  w = await W(page); check(w.widget.startLabel === null, 'rest day: no Start label');
  await page.evaluate(() => window.__w.tap('startToday')); await adv(page, 400);
  check(!(await st(page)).active, 'rest day: nothing started');
  noErrors(page, 'rest day'); await c.close();
};

// Cardio day: Start cardio (timer running) → Pause/Resume → Finish → effort question → default "good" → saved.
T.cardioFromWatch = async () => {
  const { c, page } = await open({ day: 'cardio' });
  let w = await W(page);
  check(w.widget.startLabel === 'Start cardio', 'cardio label: ' + w.widget.startLabel);
  await tap(page, 'startToday');
  let s = await st(page); w = await W(page);
  check(s.active?.type === 'cardio' && s.active.cardio.runStart, 'cardio timer running');
  check(w.payload.phase === 'cardio' && w.payload.timerStartEpochMs && w.payload.actions.some(a => a.id === 'cpause'), 'watch cardio screen');
  await adv(page, 20 * 60e3);
  await tap(page, 'cpause'); w = await W(page); s = await st(page);
  check(!s.active.cardio.runStart && w.payload.actions.some(a => a.id === 'cstart'), 'paused');
  await tap(page, 'cstart'); await adv(page, 5 * 60e3);
  await tap(page, 'cfinish');
  w = await W(page); s = await st(page);
  check(w.payload.phase === 'feel' && s.active.ask?.kind === 'cardio' && (await sheets(page)) === 1, 'effort question on watch + phone');
  await tap(page, 'cfinish', { force: true }); // repeated Finish: still one question
  check((await sheets(page)) === 1, 'one sheet');
  await adv(page, 91e3);
  s = await st(page); w = await W(page);
  const l = s.logs[s.logs.length - 1];
  check(!s.active && l.type === 'cardio' && l.feel === 'good' && l.mins === 25, 'cardio saved with default effort: ' + JSON.stringify(l));
  check(w.payload === null && w.widget.todayDone && w.widget.startLabel === null, 'watch back to idle, done today');
  check(!(await page.$('.wk')) && (await sheets(page)) === 0, 'nothing left open');
  noErrors(page, 'cardioFromWatch'); await c.close();
};

const server = await startServer();
browser = await chromium.launch();
try {
  for (const [name, fn] of Object.entries(T)) {
    if (ONLY.length && !ONLY.includes(name)) continue;
    const t0 = Date.now();
    try { await fn(); console.log(`✓ ${name} (${Date.now() - t0} ms)`); } catch (e) { failures++; console.log(`✗ ${name}: ${e.message}`); }
  }
} finally { await browser.close(); server.kill(); }
console.log(failures ? `\n${failures} failed` : '\nall passed');
process.exit(failures ? 1 : 0);
