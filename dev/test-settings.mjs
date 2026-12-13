#!/usr/bin/env node
// Settings hub + sub-screens: exercises every control (js/settings.js and the cards other modules mount there).
//   NODE_PATH=$(npm root -g) node dev/test-settings.mjs [--port 8533] [--shots]
// Browser mode and a mocked Android app (ForgeNative / ForgeHealth plugins). Fails on any console/page error.
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const PORT = +arg('port', 8533), BASE = `http://localhost:${PORT}/`;
const SHOTS = process.argv.includes('--shots'), SHOT_DIR = path.join(ROOT, 'shots', 'settings');
if (SHOTS) fs.mkdirSync(SHOT_DIR, { recursive: true });
const CATS = ['profile', 'plan', 'nutrition', 'reminders', 'health', 'ai', 'data', 'feel', 'help', 'about'];

let fails = 0, passed = 0;
const check = (c, m) => { if (!c) throw new Error(m); };
async function step(name, fn) { try { await fn(); passed++; console.log('  ✓ ' + name); } catch (e) { fails++; console.log('  ✗ ' + name + ': ' + (process.env.DBG ? e.message : e.message.split('\n')[0])); } }

const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1'], { cwd: ROOT, stdio: 'ignore' });
for (let i = 0; i < 50; i++) { try { await fetch(BASE); break; } catch (e) { await new Promise(r => setTimeout(r, 100)); } }
const browser = await chromium.launch();

// Mocked Android shell: records plugin calls in window.__calls.
function nativeMock() {
  window.__calls = [];
  const ok = (n, v = {}) => (...a) => { window.__calls.push([n, a[0]]); return Promise.resolve(typeof v === 'function' ? v(...a) : v); };
  window.Capacitor = { Plugins: {
    ForgeNative: { saveFile: ok('saveFile', { path: 'Download/forge.json' }), shareFile: ok('shareFile'), pruneFiles: ok('pruneFiles'), hasNotificationPermission: ok('hasNotificationPermission', { granted: true }), requestNotificationPermission: ok('requestNotificationPermission', { granted: true }), scheduleReminders: ok('scheduleReminders'), cancelReminders: ok('cancelReminders'), getReminderHealth: ok('getReminderHealth', { notifications: true, channel: true, exactAlarms: false, battery: true, samsung: true }), openSystemSettings: ok('openSystemSettings'), notifyAt: ok('notifyAt'), cancelNotify: ok('cancelNotify'), setWidgetData: ok('setWidgetData'), consumeQuickActions: ok('consumeQuickActions', { actions: [] }), addListener: () => ({ remove() {} }), getWatchStatus: ok('getWatchStatus', { available: true, connected: true, appInstalled: true, watchName: 'Galaxy Watch7' }), syncWatch: ok('syncWatch'), getLaunchRoute: ok('getLaunchRoute', { route: null }), hideWorkout: ok('hideWorkout') },
    ForgeHealth: { isAvailable: ok('isAvailable', { available: true, status: 'available' }), hasPermission: ok('hasPermission', { granted: true }), requestPermission: ok('requestPermission', { granted: true, writeExercise: true, writeWeight: true, sleep: true, weight: true }), getSteps: ok('getSteps', { days: [] }), getWeights: ok('getWeights', { weights: [] }), writeWorkout: ok('writeWorkout'), writeWeight: ok('writeWeight'), getSleep: ok('getSleep', { nights: [] }), openSettings: ok('openSettings') },
  } };
}
async function open({ native = false, w = 390, h = 800, reduced = 'no-preference' } = {}) {
  const c = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, reducedMotion: reduced, acceptDownloads: true });
  if (native) await c.addInitScript(nativeMock);
  const page = await c.newPage(); page.errors = [];
  page.on('console', m => { if (m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text())) page.errors.push(m.text()); });
  page.on('pageerror', e => page.errors.push(e.message));
  await page.goto(BASE + '#/today'); await page.waitForSelector('#app *');
  await page.evaluate(async () => {
    const { generatePlan } = await import('./js/plan.js'), C = await import('./js/calc.js');
    const prof = { name: 'Sam', units: 'kg', sex: 'male', age: 34, heightCm: 178, weightKg: 102, goalKg: 85, experience: 'beginner', days: 3, workDays: [0, 2, 4], workTime: '17:30', activity: 'light', equip: 'gym', injuries: [], barbell: false, phase: 'cut' };
    const today = C.dayKey(), weights = [-20, -10, -3, 0].map(i => ({ d: C.addDays(today, i), kg: 102 + i * 0.05 }));
    localStorage.setItem('forge.gym.v1', JSON.stringify({ v: 2, profile: prof, plan: generatePlan(prof, 'cut', today), weights, measures: [], logs: [], daily: {}, settings: { units: 'kg', sound: false, vibrate: true, tourDone: 1 }, calAdjust: 0, active: null, dismissed: {}, created: Date.now() - 30 * 864e5 }));
  });
  await page.reload(); await page.waitForSelector('.view *'); await page.waitForTimeout(300);
  return { c, page };
}
// live app state (localStorage writes are debounced by store.js)
const st = page => page.evaluate(async () => JSON.parse(JSON.stringify((await import('./js/store.js')).getState())));
const go = async (page, h) => { await page.evaluate(x => { location.hash = x; }, h); await page.waitForTimeout(350); };
const toastText = page => page.evaluate(() => document.querySelector('.toast')?.textContent || '');
const shot = async (page, n) => { if (SHOTS) await page.screenshot({ path: path.join(SHOT_DIR, n + '.png') }); };

// ---------------- browser ----------------
console.log('Browser');
{
  const { c, page } = await open();
  await step('hub: profile header, 10 categories with live status', async () => {
    await go(page, '#/settings');
    check((await page.textContent('.st-hero')).includes('Sam'), 'name missing in header');
    check((await page.$$('.st-groups .st-cat')).length === 10, 'expected 10 category rows');
    check((await page.textContent('[data-go="/settings/plan"]')).includes('Mon · Wed · Fri'), 'plan summary missing');
    check((await page.textContent('[data-go="/settings/reminders"]')).includes('Needs the Android app'), 'reminders should explain the Android app');
    await shot(page, 'hub');
  });
  await step('search filters and jumps to the right section with a highlight', async () => {
    await page.fill('#st-q', 'backup'); await page.waitForTimeout(100);
    check(await page.$('.st-groups[hidden]'), 'groups not hidden while searching');
    const hits = await page.$$eval('#st-res [data-go]', b => b.map(x => x.dataset.go));
    check(hits.includes('/settings/data/backup'), 'backup not found: ' + hits);
    await shot(page, 'search');
    await page.click('#st-res [data-go="/settings/data/backup"]'); await page.waitForTimeout(250);
    check(await page.evaluate(() => location.hash) === '#/settings/data/backup', 'did not navigate');
    check(await page.$('#st-backup.st-hl'), 'section not highlighted');
    await page.fill('#st-q', '').catch(() => {});
    await go(page, '#/settings'); await page.fill('#st-q', 'zzqx'); await page.waitForTimeout(100);
    check(await page.$('.st-empty'), 'no empty state'); await page.fill('#st-q', '');
    await page.fill('#st-q', 'units'); await page.keyboard.press('Enter'); await page.waitForTimeout(300);
    check((await page.evaluate(() => location.hash)).startsWith('#/settings/profile'), 'Enter did not open the first result');
    await page.click('.st-back'); await page.waitForTimeout(300);
    check(await page.inputValue('#st-q') === 'units' && await page.$('#st-res [data-go]'), 'search not kept when coming back');
    await page.fill('#st-q', ''); await page.waitForTimeout(50); check(!(await page.$('.st-groups[hidden]')), 'categories not back after clearing');
  });
  await step('old links map to the new sub-screens; Android Back returns to the hub', async () => {
    for (const [from, to] of [['#/settings/coach', 'AI coach'], ['#/settings/backup', 'Data & backup'], ['#/settings/steps', 'Health & devices'], ['#/settings/nope', 'Settings']]) {
      await go(page, from); check((await page.textContent('.view h1')).trim() === to, `${from} -> ${await page.textContent('.view h1')}`);
    }
    await go(page, '#/settings/feel'); check(await page.evaluate(() => window.__forgeBack()) === 'handled', 'back not handled');
    await page.waitForTimeout(250); check(await page.evaluate(() => location.hash) === '#/settings', 'back did not go to the hub');
  });
  await step('every sub-screen renders with a sticky back header and no dead Android controls', async () => {
    for (const cat of CATS) {
      await go(page, '#/settings/' + cat);
      check(await page.$('.st-head .st-back'), cat + ': no back button');
      check(!(await page.$('[data-act=remTog], #hcx, #watchcard')), cat + ': Android-only control shown in the browser');
      await shot(page, 'web-' + cat);
    }
  });
  await step('profile: name, goal validation, units, height/age, sex/activity save immediately', async () => {
    await go(page, '#/settings/profile');
    await page.fill('#st-name', 'Alex'); await page.press('#st-name', 'Tab'); await page.waitForTimeout(100);
    check((await st(page)).profile.name === 'Alex', 'name not saved');
    await page.fill('#st-gw', '20'); await page.press('#st-gw', 'Tab'); await page.waitForTimeout(100);
    check((await st(page)).profile.goalKg === 85, 'unrealistic goal accepted'); check(/realistic/.test(await toastText(page)), 'no validation toast');
    await page.fill('#st-gw', '80'); await page.press('#st-gw', 'Tab'); await page.waitForTimeout(100);
    check((await st(page)).profile.goalKg === 80, 'goal not saved');
    await page.fill('#st-age', '9'); await page.press('#st-age', 'Tab'); check((await st(page)).profile.age === 34, 'bad age accepted');
    await page.fill('#st-age', '35'); await page.press('#st-age', 'Tab'); await page.waitForTimeout(100); check((await st(page)).profile.age === 35, 'age not saved');
    await page.fill('#st-h', '180'); await page.press('#st-h', 'Tab'); await page.waitForTimeout(100); check((await st(page)).profile.heightCm === 180, 'height not saved');
    await page.click('[data-pseg=activity] [data-v=moderate]'); await page.waitForTimeout(150); check((await st(page)).profile.activity === 'moderate', 'activity not saved');
    await page.click('[data-pseg=sex] [data-v=female]'); await page.waitForTimeout(150); check((await st(page)).profile.sex === 'female', 'sex not saved');
    await page.click('[data-pseg=sex] [data-v=male]'); await page.waitForTimeout(150);
    await page.click('[data-units] [data-v=lb]'); await page.waitForTimeout(200);
    let s = await st(page); check(s.settings.units === 'lb' && s.profile.units === 'lb', 'units not saved');
    check(await page.$('#st-ft') && await page.$('#st-in'), 'height not shown in ft/in');
    check(Math.abs(+(await page.inputValue('#st-gw')) - 176.4) < 0.2, 'goal not converted to lb');
    await page.click('[data-units] [data-v=kg]'); await page.waitForTimeout(200);
  });
  await step('phase switch asks first (cancel keeps the phase)', async () => {
    await page.click('[data-act=phase]'); await page.waitForSelector('.sheet [data-n]'); await page.click('.sheet [data-n]'); await page.waitForTimeout(300);
    check((await st(page)).plan.phase === 'cut', 'phase changed after cancel');
  });
  await step('plan: days, cardio, time, equipment, joints, warm-up, then rebuild', async () => {
    await go(page, '#/settings/plan');
    check(!(await page.$('.st-dirty')), 'dirty banner shown before any change');
    await page.click('[data-swd="1"]'); await page.waitForTimeout(150);
    let s = await st(page); check(s.profile.workDays.join() === '0,1,2,4', 'training day not added');
    check(await page.$('.st-dirty'), 'no "changes not applied" banner');
    check(await page.$('[data-scd="1"][disabled]'), 'cardio on a strength day not disabled');
    await page.click('[data-scd="5"]'); await page.waitForTimeout(150); s = await st(page);
    check(Array.isArray(s.profile.cardioDays), 'cardio days not saved');
    await page.fill('#st-wt', '18:15'); await page.dispatchEvent('#st-wt', 'change'); await page.waitForTimeout(100);
    s = await st(page); check(s.profile.workTime === '18:15' && s.settings.reminders.workout.time === '18:15', 'workout time / reminder time not saved');
    await page.click('[data-pseg=equip] [data-v=dumbbells]'); await page.waitForTimeout(150); check((await st(page)).profile.equip === 'dumbbells', 'equipment not saved');
    await page.click('[data-pseg=experience] [data-v=intermediate]'); await page.waitForTimeout(150); check((await st(page)).profile.experience === 'intermediate', 'experience not saved');
    await page.click('[data-pseg=barbell] [data-v=true]'); await page.waitForTimeout(150); check((await st(page)).profile.barbell === true, 'barbell not saved');
    await page.click('[data-pinj=knee]'); await page.waitForTimeout(150); check((await st(page)).profile.injuries.includes('knee'), 'injury not saved');
    await page.click('[data-act=wuAutoSet]'); await page.waitForTimeout(150); check((await st(page)).settings.autoWarmup === true, 'warm-up not saved');
    check(await page.getAttribute('[data-act=wuAutoSet]', 'aria-checked') === 'true', 'switch state not reflected');
    await shot(page, 'plan-dirty');
    await page.click('[data-act=rebuild]'); await page.waitForTimeout(500);
    check((await page.evaluate(() => location.hash)) === '#/plan', 'rebuild did not open the plan');
    s = await st(page); check(s.plan.sched.filter(x => x.type === 'lift').length === 4, 'plan not rebuilt with 4 days');
    await go(page, '#/settings/plan'); check(!(await page.$('.st-dirty')), 'dirty banner still shown after rebuild');
  });
  await step('feel: switches persist; scroll position is kept on toggle', async () => {
    await page.setViewportSize({ width: 390, height: 500 });
    await go(page, '#/settings/feel');
    await page.click('[data-act=tog][data-k=sound]'); await page.waitForTimeout(150); check((await st(page)).settings.sound === true, 'sound not on');
    await page.click('[data-act=tog][data-k=vibrate]'); await page.waitForTimeout(150); check((await st(page)).settings.vibrate === false, 'vibration not off');
    await page.evaluate(() => { window.scrollTo(0, 0); document.querySelector('[data-act=glossTog]').scrollIntoView({ block: 'center' }); }); await page.waitForTimeout(100);
    const y0 = await page.evaluate(() => scrollY);
    await page.click('[data-act=glossTog]'); await page.waitForTimeout(200);
    check((await st(page)).settings.glossary === false, 'glossary not off');
    const y1 = await page.evaluate(() => scrollY); check(Math.abs(y1 - y0) < 2 && y0 > 100, `scroll jumped ${y0} -> ${y1}`);
    check(await page.$('.view.st-still'), 'toggle re-render animated the page');
    await page.click('[data-act=stLs][data-k="forge.fig3d"]'); await page.waitForTimeout(150);
    check(await page.evaluate(() => localStorage.getItem('forge.fig3d')) === '0', '3D default not saved');
    await page.click('[data-act=stLs][data-k="forge.figspeed"]'); await page.waitForTimeout(150);
    check(await page.evaluate(() => localStorage.getItem('forge.figspeed')) === '.5', 'slow motion not saved');
    await page.click('[data-act=stLs][data-k="forge.figghost"]'); await page.waitForTimeout(150);
    check(await page.evaluate(() => localStorage.getItem('forge.figghost')) === '0', 'ghost not saved');
    await page.setViewportSize({ width: 390, height: 800 });
  });
  await step('hub scroll position is restored when coming back from a sub-screen', async () => {
    await page.evaluate(() => sessionStorage.removeItem('stQ'));
    await page.setViewportSize({ width: 390, height: 500 });
    await go(page, '#/settings'); await page.evaluate(() => window.scrollTo(0, 300)); await page.waitForTimeout(80);
    await page.evaluate(() => document.querySelector('.st-groups [data-go="/settings/about"]').click()); await page.waitForTimeout(300);
    await page.click('.st-back'); await page.waitForTimeout(400);
    const y = await page.evaluate(() => scrollY); check(Math.abs(y - 300) < 4, 'hub scroll not restored: ' + y);
    await page.setViewportSize({ width: 390, height: 800 });
  });
  await step('AI: invalid key rejected, key saved, model/history/autonomy, consent reset, remove asks first', async () => {
    await go(page, '#/settings/ai');
    await page.fill('#k', 'hello'); await page.click('[data-act=saveKey]'); await page.waitForTimeout(100);
    check(!(await st(page)).settings.aiKey, 'bad key accepted');
    await page.fill('#k', 'sk-ant-api03-abcdefghijklmnop'); await page.click('[data-act=saveKey]'); await page.waitForTimeout(250);
    check((await st(page)).settings.aiKey, 'key not saved'); check(await page.$('#aim'), 'model picker not shown');
    await page.selectOption('#aim', 'claude-sonnet-5-5'); await page.waitForTimeout(100); check((await st(page)).settings.aiModel === 'claude-sonnet-5-5', 'model not saved');
    await page.click('[data-act=aiFull]'); await page.waitForTimeout(150); check((await st(page)).settings.aiFull === false, 'history share not off');
    await page.click('[data-act=aiAutoSet][data-v=auto]'); await page.waitForTimeout(150); check((await st(page)).settings.aiAuto === 'auto', 'auto not saved');
    await page.evaluate(() => { const s = JSON.parse(localStorage.getItem('forge.gym.v1')); s.settings.aiSnapOk = Date.now(); localStorage.setItem('forge.gym.v1', JSON.stringify(s)); }); await page.reload(); await page.waitForSelector('.st-sub');
    await page.click('[data-act=stSnapReset]'); await page.waitForTimeout(150); check(!(await st(page)).settings.aiSnapOk, 'consent not reset');
    await shot(page, 'ai-on');
    await page.click('[data-act=aiOff]'); await page.waitForSelector('.sheet [data-n]'); await page.click('.sheet [data-n]'); await page.waitForTimeout(300);
    check((await st(page)).settings.aiKey, 'key removed despite cancel');
    await page.click('[data-act=aiOff]'); await page.waitForSelector('.sheet [data-y]'); await page.click('.sheet [data-y]'); await page.waitForTimeout(300);
    check(!(await st(page)).settings.aiKey, 'key not removed');
  });
  await step('data: back up now downloads and updates status; CSV / password / cloud / restore sheets open; erase cancel keeps data', async () => {
    await page.setViewportSize({ width: 390, height: 800 });
    await go(page, '#/settings/data');
    const dl = page.waitForEvent('download'); await page.click('[data-act=export]'); await dl; await page.waitForTimeout(250);
    check((await st(page)).settings.lastBackup, 'lastBackup not set');
    check((await page.textContent('#st-backup')).includes('today'), 'status not refreshed');
    for (const a of ['csvSheet', 'bkLock', 'cloudTip', 'restore']) { await page.click(`[data-act=${a}]`); await page.waitForSelector('.sheet'); await page.waitForTimeout(150); await shot(page, 'sheet-' + a); await page.keyboard.press('Escape'); await page.waitForTimeout(350); check(!(await page.$('.sheet')), a + ' sheet did not close'); }
    await page.click('[data-act=wipe]'); await page.waitForSelector('.sheet [data-n]'); await shot(page, 'erase-confirm'); await page.click('.sheet [data-n]'); await page.waitForTimeout(300);
    check((await st(page)).profile?.name === 'Alex', 'data erased despite cancel');
  });
  await step("help: What's new sheet and tour replay", async () => {
    await go(page, '#/settings/help');
    await page.click('[data-act=stWhatsNew]'); await page.waitForSelector('.sheet .wn-row'); await page.click('.sheet [data-ok]'); await page.waitForTimeout(300);
    await page.click('[data-act=tourStart]'); await page.waitForSelector('.tour-tip', { timeout: 4000 }); await page.click('.tour-tip [data-t=skip]');
  });
  await step('no console errors (browser)', async () => check(!page.errors.length, page.errors.join(' | ')));
  await c.close();
}

// ---------------- Android app (mocked plugins) ----------------
console.log('Android (mocked)');
{
  const { c, page } = await open({ native: true });
  await step('reminders: toggles schedule via the plugin, times save, fix-it sheet', async () => {
    await go(page, '#/settings/reminders');
    check(await page.$('[data-act=remTog][data-k=workout]'), 'no reminder switches');
    check(await page.$('#st-times input[data-rt=workout][disabled]'), 'time not disabled while off');
    await page.click('[data-act=remTog][data-k=workout]'); await page.waitForTimeout(250);
    let s = await st(page); check(s.settings.reminders.workout.on, 'workout reminder not on');
    check(await page.evaluate(() => window.__calls.some(([n]) => n === 'scheduleReminders')), 'scheduleReminders not called');
    await page.fill('input[data-rt=workout]', '06:45'); await page.dispatchEvent('input[data-rt=workout]', 'change'); await page.waitForTimeout(150);
    check((await st(page)).settings.reminders.workout.time === '06:45', 'reminder time not saved');
    await page.waitForSelector('.nfix-link .chip'); await shot(page, 'native-reminders');
    await page.click('[data-act=remFix]'); await page.waitForSelector('.sheet .nfix-row'); await page.click('.scrim'); await page.waitForTimeout(300);
    await page.click('[data-act=remTog][data-k=workout]'); await page.waitForTimeout(250);
    check(!(await st(page)).settings.reminders.workout.on, 'reminder not off');
  });
  await step('health: steps connect, Health Connect extras, Galaxy Watch, widgets', async () => {
    await go(page, '#/settings/health');
    await page.waitForSelector('#stepcard [data-act=hcConnect]'); await page.click('[data-act=hcConnect]'); await page.waitForTimeout(400);
    check((await st(page)).settings.stepsAuto, 'steps not connected');
    await page.waitForSelector('#hcx'); await page.waitForSelector('#watchcard[aria-busy=false]');
    check(await page.$('#st-widgets'), 'widgets help missing');
    await page.click('[data-act=hcWriteTog]'); await page.waitForTimeout(300); check((await st(page)).settings.hcWrite, 'write-back not on');
    await page.click('[data-act=hcSleepTog]'); await page.waitForTimeout(300); check((await st(page)).settings.hcSleep, 'sleep not on');
    await page.waitForSelector('#hcx'); await shot(page, 'native-health');
    await page.click('[data-act=hcOff]'); await page.waitForSelector('.sheet [data-y]'); await page.click('.sheet [data-y]'); await page.waitForTimeout(300);
    check(!(await st(page)).settings.stepsAuto, 'steps not disconnected');
    await go(page, '#/settings/health/hcx'); await page.waitForTimeout(900); check(await page.$('#hcx.st-hl'), 'deep link to Health Connect extras not highlighted');
  });
  await step('data: save backup to Downloads and Share via the plugin', async () => {
    await go(page, '#/settings/data');
    await page.click('[data-act=export]'); await page.waitForTimeout(300);
    check(await page.evaluate(() => window.__calls.some(([n, a]) => n === 'saveFile' && /forge-backup-/.test(a.name))), 'saveFile not called');
    await page.click('[data-act=shareBk]'); await page.waitForTimeout(300);
    check(await page.evaluate(() => window.__calls.some(([n]) => n === 'shareFile')), 'shareFile not called');
  });
  await step('hub summaries reflect native state', async () => {
    await go(page, '#/settings');
    check((await page.textContent('[data-go="/settings/reminders"]')).includes('All off'), 'reminders summary wrong');
    check((await page.textContent('[data-go="/settings/data"]')).includes('today'), 'backup summary wrong');
  });
  await step('no console errors (Android)', async () => check(!page.errors.length, page.errors.join(' | ')));
  await c.close();
}

// ---------------- small phone, reduced motion ----------------
console.log('360x640, reduced motion');
{
  const { c, page } = await open({ native: true, w: 360, h: 640, reduced: 'reduce' });
  await step('no horizontal overflow on hub or any sub-screen', async () => {
    for (const r of ['#/settings', ...CATS.map(x => '#/settings/' + x)]) {
      await go(page, r); await page.waitForTimeout(250);
      const sw = await page.evaluate(() => document.scrollingElement.scrollWidth); check(sw <= 361, `${r}: scrollWidth ${sw}`);
      await shot(page, 'small' + r.replace(/[#/]+/g, '_'));
    }
  });
  await step('no entrance animation with reduced motion', async () => {
    await go(page, '#/settings'); await page.click('[data-go="/settings/feel"]'); await page.waitForTimeout(50);
    check(await page.evaluate(() => getComputedStyle(document.querySelector('.view')).animationName) === 'none', 'animation runs with reduced motion');
  });
  await step('no console errors (small)', async () => check(!page.errors.length, page.errors.join(' | ')));
  await c.close();
}

await browser.close(); server.kill();
console.log(`\n${passed}/${passed + fails} passed`);
process.exit(fails ? 1 : 0);
