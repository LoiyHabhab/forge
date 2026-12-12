#!/usr/bin/env node
// Forge seeded UI fuzzer ("monkey test", Playwright + Chromium).
//   NODE_PATH=$(npm root -g) node dev/fuzz.mjs [--port 8431] [--seed 1] [--steps 600] [--only rich,old] [--headed]
// Starts from several stored states (fresh install, rich 6-week history, an old/partial schema, corrupted-ish data),
// then performs random but valid actions: taps any visible, hit-testable control (data-act / data-go / buttons / links /
// pills / segmented controls), fills inputs with odd values (empty, huge, negative, emoji, HTML), navigates routes,
// goes back, reloads, switches units, runs workouts. After actions it asserts:
//   no uncaught errors / rejections / console.error · stored state passes a schema sanity check · no horizontal
//   overflow · no NaN/Infinity/undefined/[object Object] in visible text · injected HTML never executes · the page
//   still answers within 5 s. A failing run prints the seed and the last actions so it can be replayed exactly.
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const PORT = +arg('port', 8431), BASE = `http://localhost:${PORT}/`;
const SEED = +arg('seed', 1), STEPS = +arg('steps', 600);
const ONLY = (arg('only', '') || '').split(',').filter(Boolean);
const log = (...a) => console.log(...a);

// ---------- deterministic PRNG ----------
function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

// ---------- server ----------
async function startServer() {
  try { await fetch(BASE); throw new Error(`port ${PORT} is already in use — pick another with --port`); } catch (e) { if (/already in use/.test(e.message)) throw e; }
  const p = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1'], { cwd: ROOT, stdio: 'ignore' });
  for (let i = 0; i < 50; i++) { try { await fetch(BASE); return p; } catch (e) { await new Promise(r => setTimeout(r, 100)); } }
  throw new Error('server did not start');
}

// Odd-but-plausible user input. The HTML payloads set window.__xss / add #xssmark if they are ever parsed as markup.
const ODD = ['', '0', '-5', '1e9', '99999999999', '3.14159', '  12  ', '0.0001', 'abc', '١٢٣', '😀💪🔥', 'Ñandú café', 'x'.repeat(400),
  '<img src=x onerror="window.__xss=1">', '<b id="xssmark">bold</b>', '"><svg onload="window.__xss=1">', "'; alert(1); //", '${1+1}', 'NaN', 'Infinity', '-0', '1,5', '12.5', '80', '2500', '150'];

// Seed states. Each runs inside the page (it can import the app's own modules).
const STATES = {
  fresh: null,
  rich: async () => {
    const { generatePlan } = await import('./js/plan.js'), C = await import('./js/calc.js'), { EX } = await import('./js/exercises.js');
    const today = C.dayKey(), days = 42, start = C.addDays(today, -days);
    const prof = { name: 'Sam <i>', units: 'kg', sex: 'male', age: 34, heightCm: 178, weightKg: 102, goalKg: 85, experience: 'beginner', days: 3, workDays: [0, 2, 4], workTime: '17:30', activity: 'light', equip: 'gym', injuries: [], barbell: false, phase: 'cut' };
    const plan = generatePlan(prof, 'cut', start), keys = Object.keys(plan.sessions);
    const weights = [], daily = {}, logs = [];
    for (let i = days; i >= 0; i--) { const d = C.addDays(today, -i); if (i % 2 === 0) weights.push({ d, kg: +(102 - (days - i) * 0.04).toFixed(1) }); if (i % 3 === 0) daily[d] = { kcal: 2100, protein: 150, water: 2.5, steps: 7000 }; }
    for (let j = 0; j < 12; j++) { const key = keys[j % keys.length], ss = plan.sessions[key]; logs.push({ id: 'z' + j, d: C.addDays(start, j * 3 + 1), type: 'lift', sessionKey: key, name: ss.name, durationSec: 2700, exercises: ss.items.map(it => ({ id: it.id, sets: [1, 2, 3].map(() => ({ w: EX[it.id].kind === 'reps' ? 20 + j : 0, r: 10, done: true })) })), volume: 3000, prs: [], week: 1 }); }
    logs.push({ id: 'cz', d: C.addDays(today, -1), type: 'cardio', name: 'Cardio', durationSec: 1500, cardio: { id: plan.cardio, mins: 25 } });
    const food = { log: { [today]: [{ id: 'f1', name: 'My <script>x</script> oats', kcal: 350, p: 12, c: 60, f: 6, meal: 'breakfast', q: 1 }] }, custom: [{ id: 'cu1', name: '<img src=x onerror="window.__xss=1">', kcal: 100, p: 5, c: 10, f: 2 }], fav: [], recent: [] };
    return { v: 2, profile: prof, plan, weights, measures: [{ d: start, waist: 104 }, { d: today, waist: 99 }], logs, daily, food, settings: { units: 'kg', sound: false, vibrate: true, tourDone: 1 }, calAdjust: 0, active: null, dismissed: {}, created: Date.parse(start) };
  },
  // An install from before schema 2: no version, lb units, numbers as strings, no food/measures/dismissed, plan without newer fields.
  old: async () => {
    const { generatePlan } = await import('./js/plan.js'), C = await import('./js/calc.js');
    const today = C.dayKey(), start = C.addDays(today, -20);
    const prof = { name: 'Al', units: 'lb', sex: 'female', age: '41', heightCm: '165', weightKg: '88', goalKg: '', experience: 'beginner', days: 2, workDays: [1, 4], activity: 'sedentary', equip: 'home', phase: 'cut' };
    const plan = generatePlan({ ...prof, equip: 'dumbbells', age: 41, heightCm: 165, weightKg: 88, goalKg: 75, injuries: [] }, 'cut', start);
    delete plan.over; delete plan.edited;
    return { profile: prof, plan, weights: [{ d: start, kg: '88' }, { d: today, kg: 87.2 }], logs: [{ d: C.addDays(today, -3), type: 'lift', name: 'Workout A', exercises: [{ id: plan.sessions[Object.keys(plan.sessions)[0]].items[0].id, sets: [{ w: '10', r: '8', done: true }] }] }], daily: { [today]: { kcal: '1800', water: 1 } }, settings: { units: 'lb' }, calAdjust: '50' };
  },
  // Survivable damage: junk rows, unknown exercise ids, wrong types, a broken active workout.
  corrupt: async () => {
    const { generatePlan } = await import('./js/plan.js'), C = await import('./js/calc.js');
    const today = C.dayKey(), start = C.addDays(today, -10);
    const prof = { name: null, units: 'kg', sex: 'x', age: 30, heightCm: 170, weightKg: 75, goalKg: 'abc', experience: 'beginner', days: 3, workDays: [0, 2, 4], injuries: 'knee', activity: 'light', equip: 'gym', phase: 'cut' };
    const plan = generatePlan({ ...prof, goalKg: 70, injuries: [] }, 'cut', start);
    const k0 = Object.keys(plan.sessions)[0]; plan.sessions[k0].items.push({ id: 'no-such-exercise' }, null);
    return { v: 2, profile: prof, plan, weights: [{ d: 'yesterday', kg: 70 }, { d: today, kg: 'x' }, null, { d: C.addDays(today, -2), kg: 76 }], measures: 'none', logs: [null, { d: C.addDays(today, -1), exercises: [{ id: 'nope', sets: [{}] }, 5], name: '' }, { d: 'bad' }], daily: { [today]: { kcal: 'lots', protein: null }, junk: 5 }, food: { log: [], custom: null }, settings: null, calAdjust: 9999, active: { type: 'lift', items: [{ id: 'gone' }] }, dismissed: [], coach: 'hi' };
  },
};

// Schema sanity, run on the parsed localStorage value. Returns a list of problems.
function sanity(s) {
  const bad = [], fin = v => typeof v === 'number' && Number.isFinite(v), key = k => /^\d{4}-\d{2}-\d{2}$/.test(k);
  if (!s || typeof s !== 'object') return ['state not an object'];
  if (s.v !== 2) bad.push('v=' + s.v);
  for (const k of ['weights', 'measures', 'logs']) if (!Array.isArray(s[k])) bad.push(k + ' not array');
  (s.weights || []).forEach(w => { if (!w || !key(w.d) || !fin(w.kg) || w.kg < 20 || w.kg > 500) bad.push('weight ' + JSON.stringify(w)); });
  (s.logs || []).forEach(l => { if (!l || !key(l.d) || !l.id) bad.push('log ' + JSON.stringify(l).slice(0, 80)); (l?.exercises || []).forEach(e => (e.sets || []).forEach(st => { if (st.w != null && st.w !== '' && !fin(+st.w)) bad.push('set w ' + st.w); })); });
  if (!s.daily || typeof s.daily !== 'object') bad.push('daily');
  else for (const [d, v] of Object.entries(s.daily)) { if (!key(d)) bad.push('daily key ' + d); for (const f of ['kcal', 'protein', 'water', 'steps']) if (v?.[f] != null && !(fin(v[f]) && v[f] >= 0)) bad.push(`daily ${d}.${f}=${v[f]}`); }
  if (!s.settings || !['kg', 'lb'].includes(s.settings.units)) bad.push('units ' + s.settings?.units);
  if (s.profile) { for (const f of ['weightKg', 'heightCm', 'age', 'goalKg']) if (!fin(s.profile[f])) bad.push('profile.' + f + '=' + s.profile[f]); }
  if (s.profile && !s.plan) bad.push('profile without plan');
  if (s.plan) { if (!Array.isArray(s.plan.sched) || s.plan.sched.length !== 7) bad.push('plan.sched'); }
  if (!fin(s.calAdjust)) bad.push('calAdjust ' + s.calAdjust);
  if (s.food) { if (typeof s.food.log !== 'object' || Array.isArray(s.food.log)) bad.push('food.log'); for (const [d, arr] of Object.entries(s.food.log || {})) if (!Array.isArray(arr)) bad.push('food.log ' + d); else arr.forEach(e => { const k = +(e?.k ?? e?.kcal); if (!(Number.isFinite(k) && k >= 0) || [e?.p, e?.c, e?.f].some(v => v != null && !(+v >= 0))) bad.push('food entry ' + JSON.stringify(e).slice(0, 80)); }); }
  return bad;
}

// ---------- in-page helpers ----------
// Pick hit-testable interactive elements (what a finger could actually tap right now).
const CANDIDATES = () => {
  const sel = 'button, a[href], [data-act], [data-go], [role=button], summary, label, input[type=checkbox], input[type=radio], [data-x], [data-w], [data-r], [data-t], [data-pick], [tabindex="0"]';
  const out = [];
  for (const el of document.querySelectorAll(sel)) {
    if (el.disabled || el.closest('[disabled]')) continue;
    if (el.matches('a[target=_blank], a[href^="http"], a[href^="mailto"], a[download], input[type=file]') || el.querySelector?.('input[type=file]')) continue;
    const r = el.getBoundingClientRect(); if (r.width < 2 || r.height < 2) continue;
    const x = r.left + r.width / 2, y = r.top + r.height / 2; if (x < 0 || y < 0 || x > innerWidth || y > innerHeight) continue;
    const hit = document.elementFromPoint(x, y); if (!hit || !(hit === el || el.contains(hit) || hit.contains(el))) continue;
    out.push(el);
  }
  return out;
};
const describe = el => { const a = el.dataset || {}; return `${el.tagName.toLowerCase()}${a.act ? '[act=' + a.act + ']' : ''}${a.go ? '[go=' + a.go + ']' : ''}${el.getAttribute('href') ? '[href=' + el.getAttribute('href') + ']' : ''}${Object.keys(a).filter(k => !['act', 'go'].includes(k)).slice(0, 2).map(k => `[${k}=${a[k]}]`).join('')} "${(el.textContent || el.getAttribute('aria-label') || '').trim().replace(/\s+/g, ' ').slice(0, 30)}"`; };

async function runState(browser, name, R) {
  const c = await browser.newContext({ viewport: { width: 390, height: 800 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
  // Only the app itself: the optional Anthropic / Open Food Facts calls are refused (also keeps the test offline).
  await c.route(u => !u.href.startsWith(BASE), r => r.abort());
  await c.addInitScript(() => { window.confirm = () => true; window.alert = () => {}; window.prompt = () => null; });
  const page = await c.newPage();
  const errors = [], trail = [];
  const IGN = [/favicon/i, /Failed to load resource/, /net::ERR_/];
  page.on('console', m => { if (m.type() === 'error' && !IGN.some(r => r.test(m.text()))) errors.push('console: ' + m.text()); });
  page.on('pageerror', e => errors.push('pageerror: ' + (e.stack || e.message).split('\n').slice(0, 3).join(' | ')));
  page.on('dialog', d => d.accept().catch(() => {}));
  page.on('download', d => d.cancel().catch(() => {}));
  await page.goto(BASE + '#/today'); await page.waitForSelector('#app *');
  if (STATES[name]) {
    const st = await page.evaluate(`(${STATES[name].toString()})()`);
    await page.evaluate(st => { localStorage.clear(); localStorage.setItem('forge.gym.v1', JSON.stringify(st)); }, st);
    await page.reload(); await page.waitForSelector('#app *');
  }
  await page.waitForTimeout(400);
  const pick = a => a[Math.floor(R() * a.length)];
  const routes = ['#/today', '#/plan', '#/plan/edit', '#/progress', '#/library', '#/settings', '#/food', '#/body', '#/recovery', '#/coach', '#/guide', '#/ex/leg-press', '#/ex/plank', '#/ex/nope', '#/log/zzz', '#/session/A', '#/session/A/edit', '#/session/Q', '#/nonsense/x/y'];
  let fails = [];
  const fail = msg => { fails.push(msg); };

  for (let step = 0; step < STEPS && fails.length === 0; step++) {
    const roll = R();
    let what = '';
    try {
      if (roll < 0.05) { // scripted flows that random taps rarely complete: log food, run through a workout
        const flow = pick(['food', 'quick', 'workout']); what = 'flow ' + flow;
        const v = pick(ODD), v2 = pick(ODD);
        what += ' ' + await page.evaluate(async ([flow, v, v2]) => {
          const W = ms => new Promise(r => setTimeout(r, ms)), q = sel => [...document.querySelectorAll(sel)].find(e => e.getBoundingClientRect().height), tap = async sel => { const e = q(sel); if (e) { e.click(); await W(120); } return !!e; };
          const set = (sel, val) => { const e = q(sel); if (e) { e.value = val; e.dispatchEvent(new Event('input', { bubbles: true })); } };
          if (document.querySelector('.wk') && flow !== 'workout') return 'skipped (in workout)';
          if (flow === 'food' || flow === 'quick') {
            document.querySelector('.scrim')?.click(); await W(300); location.hash = '#/food'; await W(300);
            if (!(await tap('[data-act=foodAdd]'))) return 'no add button';
            if (flow === 'quick') { await tap('[data-x=quick]'); set('#qk', v); set('#qp', v2); set('#qn', v2); await tap('[data-x=qsave]'); return 'quick ' + v + '/' + v2; }
            if (!(await tap('[data-x=pick]'))) { await tap('[data-t=browse]'); await tap('[data-x=cat]'); await tap('[data-x=pick]'); }
            const amt = q('.sheet input[type=number], .sheet input[inputmode]'); if (amt) { amt.value = v; amt.dispatchEvent(new Event('input', { bubbles: true })); }
            await tap('[data-x=save]'); return 'food amount ' + v;
          }
          if (!document.querySelector('.wk')) { document.querySelector('.scrim')?.click(); await W(300); location.hash = '#/today'; await W(400); if (!(await tap('[data-act=startWorkout]'))) return 'no start button'; await W(300); }
          for (let i = 0; i < 25; i++) { const b = q('.sheet .btn') && i % 3 === 0 ? '.sheet .btn' : pick2(); if (!b || !(await tap(b))) break; }
          function pick2() { const o = ['[data-w=begin]', '[data-w=check]', '[data-w=step]', '[data-w=next]', '[data-w=addset]', '[data-w=incs]', '.restbar [data-r]', '[data-w=cstart]', '[data-w=cfinish]', '[data-w=finish]']; return o.find(x => q(x)); }
          return 'workout steps';
        }, [flow, v, v2]);
      } else if (roll < 0.62) { // tap something
        const n = await page.evaluate(`(${CANDIDATES.toString()})().length`);
        if (!n) { what = 'no candidates → back'; await page.evaluate(() => { document.querySelector('.scrim')?.click(); }); }
        else {
          const i = Math.floor(R() * n);
          what = 'tap ' + await page.evaluate(([i, c, d]) => { const el = eval(c)()[i]; if (!el) return '?'; const t = eval(d)(el); el.click(); return t; }, [i, `(${CANDIDATES.toString()})`, `(${describe.toString()})`]);
        }
      } else if (roll < 0.82) { // fill an input
        const v = pick(ODD);
        what = 'fill ' + await page.evaluate(([v, r]) => {
          const els = [...document.querySelectorAll('input:not([type=file]):not([type=hidden]), textarea, select')].filter(e => { const b = e.getBoundingClientRect(); return b.width && b.height && !e.disabled; });
          if (!els.length) return '(none)';
          const el = els[Math.floor(r * els.length)];
          if (el.tagName === 'SELECT') { if (el.options.length) el.selectedIndex = Math.floor(r * 997) % el.options.length; }
          else if (el.type === 'checkbox' || el.type === 'radio') el.checked = !el.checked;
          else if (el.type === 'range') el.value = String(Math.floor(r * 100));
          else if (el.type === 'number') { try { el.value = v; } catch (e) {} }
          else if (el.type === 'date') el.value = r < .5 ? '' : '2026-0' + (1 + Math.floor(r * 9)) + '-15';
          else if (el.type === 'time') el.value = r < .3 ? '' : '07:3' + Math.floor(r * 9);
          else el.value = v;
          el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true }));
          if (r < 0.35) el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
          return `${el.id || el.name || el.className}=${JSON.stringify(el.value).slice(0, 40)}`;
        }, [v, R()]);
      } else if (roll < 0.90) { const r = pick(routes); what = 'route ' + r; await page.evaluate(h => { location.hash = h; }, r); }
      else if (roll < 0.94) { what = 'back'; await page.evaluate(() => { if (window.__forgeBack?.() === 'exit') location.hash = '#/today'; }); }
      else if (roll < 0.96) { what = 'history.back'; await page.goBack({ timeout: 3000 }).catch(() => {}); if (!page.url().startsWith(BASE)) { await page.goto(BASE + '#/today'); await page.waitForSelector('#app *'); } }
      else if (roll < 0.975) { what = 'reload'; await page.reload(); await page.waitForSelector('#app *', { timeout: 8000 }); }
      else if (roll < 0.99) { // switch units straight through the settings UI if it is visible, else via state + reload
        const u = R() < .5 ? 'lb' : 'kg'; what = 'units ' + u;
        await page.evaluate(async u => { const { mutate } = await import(new URL('js/store.js', document.baseURI).href), { render } = await import(new URL('js/core.js', document.baseURI).href); mutate(s => { s.settings.units = u; if (s.profile) s.profile.units = u; }); render(); }, u);
      } else { what = 'escape'; await page.keyboard.press('Escape'); }
    } catch (e) { if (!/Execution context was destroyed|navigation|Target closed/.test(e.message)) fail(`step ${step} (${what}) threw: ${e.message.split('\n')[0]}`); }
    trail.push(`${step}: ${what}`); if (trail.length > 40) trail.shift();
    await page.waitForTimeout(R() < 0.2 ? 350 : 60);
    if (errors.length) { fail(errors.join('\n   ')); break; }
    if (step % 10 === 9 || step === STEPS - 1) {
      let probe;
      try {
        probe = await Promise.race([page.evaluate(() => {
          const raw = localStorage.getItem('forge.gym.v1'); let st = null; try { st = JSON.parse(raw); } catch (e) {}
          const txt = document.body.innerText.replace(/["“][^"”\n]{0,80}["”]/g, '""'); // quoted text echoes what the fuzzer typed
          const weird = (txt.match(/.{0,30}(\bNaN\b|\bInfinity\b|\bundefined\b|\[object Object\]|\bnull (kg|lb|kcal|g)\b).{0,30}/) || [])[0];
          const sw = document.scrollingElement.scrollWidth, W = innerWidth;
          const wide = sw > W + 1 ? [...document.querySelectorAll('body *')].filter(e => e.getBoundingClientRect().right > W + 2 && !e.closest('svg,canvas,[style*="overflow"],.pill-row,.seg,.heat,.week')).slice(0, 3).map(e => e.tagName + '.' + e.className) : [];
          return { st, weird, sw, W, wide, xss: !!window.__xss || !!document.getElementById('xssmark'), hash: location.hash, raw: raw ? raw.length : 0 };
        }), new Promise((_, j) => setTimeout(() => j(new Error('page unresponsive for 5 s')), 5000))]);
      } catch (e) { if (/context was destroyed|navigation/.test(e.message)) continue; fail(e.message); break; }
      if (probe.xss) fail('injected HTML was rendered as markup (XSS) on ' + probe.hash);
      if (probe.weird) fail(`bad value in UI on ${probe.hash}: "${probe.weird.replace(/\s+/g, ' ')}"`);
      if (probe.sw > probe.W + 1) fail(`horizontal overflow ${probe.sw}>${probe.W} on ${probe.hash}: ${probe.wide.join(', ')}`);
      if (probe.raw) { const b = sanity(probe.st); if (b.length) fail('state sanity: ' + b.slice(0, 5).join('; ')); }
    }
  }
  const stats = await page.evaluate(() => { try { const s = JSON.parse(localStorage.getItem('forge.gym.v1')); return `${(s.logs || []).length} workouts, ${Object.values(s.food?.log || {}).flat().length} food entries, ${(s.weights || []).length} weigh-ins, units ${s.settings?.units}`; } catch (e) { return '?'; } }).catch(() => '?');
  await c.close();
  return { fails, trail, stats };
}

const server = await startServer();
const browser = await chromium.launch({ headless: !process.argv.includes('--headed') });
let bad = 0;
for (const name of Object.keys(STATES)) {
  if (ONLY.length && !ONLY.includes(name)) continue;
  const t = Date.now(), R = rng(SEED * 1000 + Object.keys(STATES).indexOf(name));
  let res;
  try { res = await runState(browser, name, R); } catch (e) { res = { fails: ['harness: ' + e.message], trail: [] }; }
  if (res.fails.length) { bad++; log(`✗ ${name} (seed ${SEED}, ${Date.now() - t} ms)\n   ${res.fails.join('\n   ')}\n   last actions:\n     ${res.trail.slice(-15).join('\n     ')}`); }
  else log(`✓ ${name} — ${STEPS} random actions, seed ${SEED} (${Date.now() - t} ms) · end state: ${res.stats}`);
}
await browser.close(); server.kill();
process.exit(bad ? 1 : 0);
