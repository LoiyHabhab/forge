#!/usr/bin/env node
// UI tests for retention + data tools (Playwright + Chromium, faked clock).
//   NODE_PATH=$(npm root -g) node dev/test-retention-ui.mjs [--port 8404] [--shots DIR]
// Covers: rest-day pass keeps a streak, milestone sheet shown once, welcome-back flow + easy re-entry workout,
// week-in-review story, CSV export, password-protected export → restore (wrong + right password).
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const PORT = +arg('port', 8404), BASE = `http://localhost:${PORT}/`, SHOTS = arg('shots', '');
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const check = (c, m) => { if (!c) throw new Error(m); };
process.on('unhandledRejection', e => console.log(e));
const wait = ms => new Promise(r => setTimeout(r, ms));

const srv = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1'], { cwd: ROOT, stdio: 'ignore' });
for (let i = 0; i < 50; i++) { try { await fetch(BASE); break; } catch (e) { await wait(100); } }
const browser = await chromium.launch();
let fails = 0;

async function ctx(time) {
  const c = await browser.newContext({ viewport: { width: 390, height: 800 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, acceptDownloads: true });
  const page = await c.newPage(); page.errors = [];
  page.on('console', m => { if (m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text())) page.errors.push(m.text()); });
  page.on('pageerror', e => page.errors.push('pageerror: ' + e.message));
  if (time) await page.clock.install({ time: new Date(time) });
  return { c, page };
}
const shot = async (page, n) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, n + '.png') }); };
const state = page => page.evaluate(() => JSON.parse(localStorage.getItem('forge.gym.v1')));
const setState = (page, fn, a) => page.evaluate(([f, a]) => { const s = JSON.parse(localStorage.getItem('forge.gym.v1')); new Function('s', 'a', f)(s, a); localStorage.setItem('forge.gym.v1', JSON.stringify(s)); }, [fn, a]);

// Seed: plan started `weeks` weeks before this Monday; a lift log on every planned day from the start
// up to `lastOffset` days before today (inclusive), except days listed in `skip` (offsets).
async function seed(page, { weeks = 6, lastOffset = 1, skip = [], weights, measures } = {}) {
  await page.goto(BASE + '#/today'); await page.waitForSelector('#app *');
  await page.evaluate(async o => {
    const { generatePlan, mondayOf } = await import('./js/plan.js'), C = await import('./js/calc.js'), { EX } = await import('./js/exercises.js');
    const today = C.dayKey(), start = C.addDays(mondayOf(today), -7 * o.weeks);
    const prof = { name: 'Sam', units: 'kg', sex: 'male', age: 34, heightCm: 178, weightKg: 102, goalKg: 85, experience: 'beginner', days: 3, workDays: [0, 2, 4], workTime: '17:30', activity: 'light', equip: 'gym', injuries: [], barbell: false, phase: 'cut' };
    const plan = generatePlan(prof, 'cut', start), logs = [], skip = new Set(o.skip.map(n => C.addDays(today, -n)));
    let j = 0;
    for (let d = start; d <= C.addDays(today, -o.lastOffset); d = C.addDays(d, 1)) {
      const e = plan.sched[C.dow(d)]; if (e.type === 'rest' || skip.has(d)) continue;
      if (e.type === 'cardio') { logs.push({ id: 'c' + (j++), d, type: 'cardio', sessionKey: 'cardio', name: 'Brisk walk', mins: 20, feel: 'good', durationSec: 1200, exercises: [], volume: 0 }); continue; }
      const ss = plan.sessions[e.session];
      logs.push({ id: 'q' + (j++), d, type: 'lift', sessionKey: e.session, name: ss.name, durationSec: 2700, exercises: ss.items.map(it => ({ id: it.id, sets: [1, 2, 3].map(() => ({ w: EX[it.id].kind === 'reps' ? 40 : 0, r: 10, done: true })) })), volume: 3000, prs: [], week: 1 });
    }
    const weights = o.weights || [{ d: start, kg: 102 }, { d: C.addDays(start, 7), kg: 101.6 }, { d: C.addDays(start, 14), kg: 101.4 }, { d: C.addDays(today, -1), kg: 101 }];
    const st = { v: 2, profile: prof, plan, weights, measures: o.measures || [], logs, daily: {}, settings: { units: 'kg', sound: false, vibrate: false, tourDone: 1, seenBuild: window.FORGE_BUILD }, calAdjust: 0, active: null, dismissed: {}, created: Date.parse(start) };
    localStorage.clear(); localStorage.setItem('forge.gym.v1', JSON.stringify(st));
  }, { weeks, lastOffset, skip, weights, measures });
  await page.reload(); await page.waitForSelector('.view *'); await page.waitForTimeout(300);
}
async function run(name, fn) {
  const t = Date.now();
  try { await fn(); console.log(`✓ ${name} (${Date.now() - t} ms)`); } catch (e) { fails++; console.log(`✗ ${name}: ${e.message}`); }
}

// ---------- 1. rest-day pass keeps the streak; streak milestone shown exactly once ----------
await run('passes + streak + milestone once', async () => {
  const { c, page } = await ctx('2026-12-16T09:00:00'); // Wednesday; Monday 14th (planned) is missed
  await seed(page, { weeks: 6, lastOffset: 1, skip: [2] }); // trained every planned day except Mon 14th
  let s = await state(page);
  const pi = await page.evaluate(async () => { const R = await import('./js/retention.js'), { getState } = await import('./js/store.js'); const { streak } = await import('./js/views1.js'); return { ...R.passInfo(getState()), streak: streak(getState()), risk: R.streakAtRisk(getState()) }; });
  check(pi.weeks >= 4 && pi.balance === 1 && pi.earned === 1, 'expected 1 pass from 6 complete weeks: ' + JSON.stringify(pi));
  check(pi.streak === 1 && pi.risk?.d === '2026-12-14' && pi.risk.kept === s.logs.length, 'risk not detected: ' + s.logs.length + JSON.stringify(pi));
  await page.waitForSelector('[data-act=usePass]');
  check(await page.$('[data-act=passSeen]'), 'pass-earned card missing');
  check(!(await page.$('.sheet')), 'no sheet expected before using a pass');
  await page.locator('[data-act=usePass]').scrollIntoViewIfNeeded(); await page.evaluate(() => scrollBy(0, 200)); await shot(page, 'r1-pass-card');
  await page.click('[data-act=usePass]'); await page.waitForTimeout(300);
  s = await state(page);
  check(s.ret.passUsed?.[0]?.d === '2026-12-14', 'pass not stored');
  const chip = await page.textContent('.mz-chip'); check(chip.includes(String(s.logs.length)), 'streak chip not restored: ' + chip);
  check(!(await page.$('[data-act=usePass]')), 'pass card still shown');
  // streak ≥ 7 now → celebration sheet (once)
  await page.waitForSelector('.sheet.ret-sheet', { timeout: 4000 }); await page.waitForTimeout(500);
  check((await page.textContent('.sheet h2')).includes(s.logs.length >= 30 ? '30-day streak' : '7-day streak'), 'wrong milestone: ' + await page.textContent('.sheet h2'));
  await shot(page, 'r1-milestone');
  await page.click('.sheet [data-ok]'); await page.waitForTimeout(400);
  s = await state(page); check(s.ret.ms.s30 && s.ret.ms.s7 === 'quiet' && s.ret.ms.w10 === 'quiet' && !s.ret.ms.s60, 'milestones not recorded: ' + JSON.stringify(s.ret.ms));
  await page.reload(); await page.waitForTimeout(2200);
  check(!(await page.$('.sheet')), 'milestone sheet shown twice');
  // widget + AI context read the same streak
  const w = await page.evaluate(async () => { const N = await import('./js/native.js'), { getState } = await import('./js/store.js'); return N.widgetData(getState()).streak; });
  check(w === s.logs.length, 'widget streak ignores pass: ' + w);
  // no passes left → no offer, even with a new miss
  const bal = await page.evaluate(async () => (await import('./js/retention.js')).passInfo((await import('./js/store.js')).getState()).balance);
  check(bal === 0, 'balance should be 0 after use');
  await page.click('[data-act=passSeen]'); await page.waitForTimeout(200); check(!(await page.$('[data-act=passSeen]')), 'pass-earned card not dismissed');
  check(!page.errors.length, page.errors.join(' | ')); await c.close();
});

// ---------- 2. welcome back after 20 days → easy re-entry week ----------
await run('welcome back + re-entry workout', async () => {
  const { c, page } = await ctx('2026-12-16T09:00:00');
  await seed(page, { weeks: 6, lastOffset: 20 });
  await page.waitForSelector('.sheet.ret-sheet', { timeout: 4000 }); await page.waitForTimeout(500);
  check((await page.textContent('.sheet h2')).startsWith('Welcome back'), 'welcome sheet missing');
  const txt = await page.textContent('.sheet'); check(!/fail|lazy|shame|guilt/i.test(txt.replace(/No guilt/i, '')), 'guilt wording');
  await shot(page, 'r2-welcome');
  // close without choosing → card stays on Today, sheet not shown again
  await page.keyboard.press('Escape'); await page.waitForTimeout(400);
  check(await page.$('[data-act=wbChoose][data-v=ease]'), 'welcome card missing after closing the sheet');
  await page.reload(); await page.waitForTimeout(2200); check(!(await page.$('.sheet')), 'welcome sheet shown twice');
  await shot(page, 'r2-welcome-card');
  await page.click('[data-act=wbChoose][data-v=ease]'); await page.waitForTimeout(300);
  let s = await state(page); check(s.ret.reentry?.from === '2026-12-16' && s.ret.reentry.until === '2026-12-22', 'reentry not stored');
  check(await page.$('[data-act=reentryEnd]'), 're-entry card missing');
  await shot(page, 'r2-reentry-card');
  await page.click('.hero [data-act=startWorkout]'); await page.waitForSelector('.wk'); await page.waitForTimeout(400);
  s = await state(page);
  const items = s.active.items, plan = s.plan.sessions[s.active.key].items;
  check(items.every(it => it.reentry), 'items not marked re-entry');
  const lifted = items.filter(it => it.sets.some(x => !x.warm && x.w > 0));
  check(items.every(it => it.sets.filter(x => !x.warm).length === Math.min(it.rx.sets, Math.max(2, Math.round(it.rx.sets * 0.6)))), 'sets not ~60%: ' + items.map(it => it.rx.sets + '→' + it.sets.filter(x => !x.warm).length).join(','));
  check(lifted.length && lifted.every(it => it.sug.why === 'gap' && it.sets.find(x => !x.warm).w < 40), 'engine gap easing not applied: ' + lifted.map(it => it.sug.why + ':' + it.sets.find(x => !x.warm).w).join(','));
  check(items[0].sug.note.startsWith('Easy re-entry week (day 1 of 7)'), 'note missing');
  await page.click('[data-w=begin]'); await page.waitForTimeout(400); await shot(page, 'r2-reentry-workout');
  check(plan.length === items.length, 'exercise count changed');
  check(!page.errors.length, page.errors.join(' | ')); await c.close();
});

// ---------- 3. week in review story (Sunday) ----------
await run('week in review story', async () => {
  const { c, page } = await ctx('2026-12-13T18:00:00'); // Sunday
  await seed(page, { weeks: 5, lastOffset: 0, measures: [{ d: '2026-11-30', waist: 104 }, { d: '2026-12-12', waist: 102.5 }], weights: [{ d: '2026-11-01', kg: 102 }, { d: '2026-12-05', kg: 101 }, { d: '2026-12-07', kg: 100.8 }, { d: '2026-12-10', kg: 100.4 }, { d: '2026-12-13', kg: 100.1 }] });
  await setState(page, "s.logs[s.logs.length-1].prs=['Leg press']; for (let i=7;i<=13;i++) s.daily['2026-12-'+String(i).padStart(2,'0')]={kcal:0,protein:0,water:0,steps:7000+i*10};");
  await page.reload(); await page.waitForTimeout(1800);
  if (await page.$('.sheet')) { await page.keyboard.press('Escape'); await page.waitForTimeout(400); } // a milestone may celebrate first
  await page.waitForSelector('[data-act=wirOpen]', { state: 'attached' }); if (!(await page.isVisible('[data-act=wirOpen]'))) await page.click('[data-act=fyMore]');
  await page.locator('[data-act=wirOpen]').scrollIntoViewIfNeeded(); await shot(page, 'r3-card');
  await page.click('[data-act=wirOpen]'); await page.waitForSelector('.wir-sheet');
  for (let i = 0; i < 5; i++) { await page.waitForTimeout(550); await shot(page, 'r3-story-' + i); if (i < 4) await page.click('.wir-sheet [data-wir-next]'); }
  const body = await page.textContent('.wir-sheet'); check(body.includes('Blaze says'), 'last slide missing');
  await page.click('.wir-sheet [data-wir-prev]'); await page.waitForTimeout(300);
  const bodyTxt = (await page.textContent('.wir-stage')).replace(/\s+/g, ' '); check(/−1\.5 cm/.test(bodyTxt) && /7,100/.test(bodyTxt), 'body slide numbers wrong: ' + bodyTxt);
  await page.click('.wir-sheet [data-wir-next]'); await page.waitForTimeout(300);
  await page.click('.wir-sheet [data-wir-done]'); await page.waitForTimeout(500);
  check(!(await page.$('[data-act=wirOpen]')), 'card still there after Done');
  check(!page.errors.length, page.errors.join(' | ')); await c.close();
});

// ---------- 4. CSV export ----------
await run('csv export', async () => {
  const { c, page } = await ctx('2026-12-16T09:00:00');
  await seed(page, { weeks: 2, lastOffset: 1 });
  await page.evaluate(() => { location.hash = '#/settings/data'; }); await page.waitForTimeout(500);
  await page.click('[data-act=csvSheet]'); await page.waitForSelector('.sheet [data-csv]'); await shot(page, 'r4-csv-sheet');
  const dl = page.waitForEvent('download'); await page.click('.sheet [data-csv=workouts]'); const d = await dl;
  const buf = fs.readFileSync(await d.path());
  check(buf[0] === 0xEF && buf[1] === 0xBB && buf[2] === 0xBF, 'no UTF-8 BOM');
  const txt = buf.toString('utf8').slice(1), lines = txt.split('\r\n');
  check(lines[0] === 'Date,Workout,Exercise,Set,Set type,Weight (kg),Reps,Seconds,Minutes,Feel', 'header: ' + lines[0]);
  check(/^\d{4}-\d{2}-\d{2},/.test(lines[1]) && d.suggestedFilename() === 'forge-workouts-2026-12-16.csv', 'row/filename: ' + lines[1] + ' ' + d.suggestedFilename());
  check(await page.$('.sheet [data-csv=food][disabled]'), 'empty food diary should be disabled');
  check(!page.errors.length, page.errors.join(' | ')); await c.close();
});

// ---------- 5. password-protected export → restore ----------
await run('encrypted backup roundtrip', async () => {
  const { c, page } = await ctx('2026-12-16T09:00:00');
  await seed(page, { weeks: 3, lastOffset: 1 });
  const n0 = (await state(page)).logs.length;
  await page.evaluate(() => { location.hash = '#/settings/data'; }); await page.waitForTimeout(500);
  await shot(page, 'r5-settings');
  await page.click('[data-act=bkLock]'); await page.waitForSelector('#sp-1');
  await page.fill('#sp-1', 'short'); await page.fill('#sp-2', 'short'); await page.click('#sp-ok');
  check((await page.textContent('#sp-err')).includes('8 characters'), 'short password accepted');
  await page.fill('#sp-1', 'blue lemon tractor'); await page.fill('#sp-2', 'blue lemon tracter'); await page.click('#sp-ok');
  check((await page.textContent('#sp-err')).includes('match'), 'mismatch accepted');
  await page.fill('#sp-2', 'blue lemon tractor'); await page.click('#sp-ok');
  check((await page.textContent('#sp-err')).includes('Tick'), 'ack not required');
  await shot(page, 'r5-set-password');
  await page.check('#sp-ack'); await page.click('#sp-ok'); await page.waitForTimeout(900);
  let s = await state(page); check(s.settings.bkLock?.id && !JSON.stringify(s).includes('blue lemon'), 'lock not stored / password leaked');
  check((await page.getAttribute('[data-act=bkLock]','aria-checked')) === 'true', 'lock row not On');
  const dl = page.waitForEvent('download'); await page.click('[data-act=export]'); const d = await dl;
  const file = await d.path(), txt = fs.readFileSync(file, 'utf8');
  check(d.suggestedFilename().endsWith('-protected.json'), 'name: ' + d.suggestedFilename());
  check(txt.includes('forge-encrypted-backup') && !txt.includes('"profile"') && Object.keys(JSON.parse(txt)).join() === 'forge,v,created,note,kdf,cipher,data', 'export not encrypted');
  // wipe logs, restore with wrong then right password
  await setState(page, 's.logs = [];'); await page.reload(); await page.waitForTimeout(400);
  await page.evaluate(() => { location.hash = '#/settings/data'; }); await page.waitForTimeout(500);
  await page.click('[data-act=restore]'); await page.waitForSelector('#rs-f', { state: 'attached' });
  await page.setInputFiles('#rs-f', file); await page.waitForSelector('#ub-pw');
  await page.fill('#ub-pw', 'wrong password'); await page.click('#ub-ok'); await page.waitForFunction(() => document.querySelector('#ub-err')?.textContent.includes('Wrong password'), null, { timeout: 5000 });
  await shot(page, 'r5-wrong-password');
  await page.fill('#ub-pw', 'blue lemon tractor'); await page.click('#ub-ok');
  await page.waitForSelector('.sheet [data-y]'); await page.waitForTimeout(400); await shot(page, 'r5-confirm');
  await page.click('.sheet [data-y]'); await page.waitForTimeout(700);
  s = await state(page); check(s.logs.length === n0, `logs not restored ${s.logs.length}/${n0}`); check(s.settings.bkLock?.id, 'lock lost on restore');
  // "new device": key gone from IndexedDB → export asks for the password once, wrong one rejected
  await page.evaluate(async () => { await (await import('./js/cryptobackup.js')).clearKeys(); });
  await page.reload(); await page.evaluate(() => { location.hash = '#/settings/data'; }); await page.waitForTimeout(500);
  await page.click('[data-act=export]'); await page.waitForSelector('#ap-pw');
  await page.fill('#ap-pw', 'nope nope nope'); await page.click('#ap-ok'); await page.waitForFunction(() => document.querySelector('#ap-err')?.textContent.includes("doesn't match"), null, { timeout: 5000 });
  const dl2 = page.waitForEvent('download'); await page.fill('#ap-pw', 'blue lemon tractor'); await page.click('#ap-ok'); const d2 = await dl2;
  check(fs.readFileSync(await d2.path(), 'utf8').includes('forge-encrypted-backup'), 'second export not encrypted');
  // plain (old) backups still restore without a password prompt
  const plain = path.join(path.dirname(file), 'plain.json'); fs.writeFileSync(plain, JSON.stringify({ ...s, logs: s.logs.slice(0, 2) }));
  await page.click('[data-act=restore]'); await page.waitForSelector('#rs-f', { state: 'attached' }); await page.setInputFiles('#rs-f', plain);
  await page.waitForSelector('.sheet [data-y]'); check(!(await page.$('#ub-pw')), 'plain file asked for a password'); await page.click('.sheet [data-y]'); await page.waitForTimeout(600);
  s = await state(page); check(s.logs.length === 2 && s.settings.bkLock?.id, 'plain restore failed or dropped protection');
  // turning protection off
  await page.evaluate(() => { location.hash = '#/settings/data'; }); await page.waitForTimeout(500);
  await page.click('[data-act=bkLock]'); await page.waitForSelector('.sheet [data-l=off]'); await shot(page, 'r5-manage'); await page.click('.sheet [data-l=off]'); await page.waitForTimeout(500);
  check(!(await state(page)).settings.bkLock, 'protection not turned off');
  check(!page.errors.length, page.errors.join(' | ')); await c.close();
});

await browser.close(); srv.kill();
console.log(fails ? `\n${fails} failed` : '\nall passed');
process.exit(fails ? 1 : 0);
