// Token-budget regression test for every Anthropic call the app makes. All calls are mocked (Playwright route
// interception): nothing leaves the machine and no API key is needed. For each interaction it captures the exact request
// body the app would send, estimates its input tokens (text chars / 3.5, images by Anthropic's ceil(w/28)·ceil(h/28)
// formula) and fails if a call type exceeds its budget, if caching is applied where it cannot pay off (or missing where
// it does), or if a mocked reply no longer turns into the same result (quality guard).
//   NODE_PATH=$(npm root -g) node dev/test-ai-tokens.mjs [--port 8524] [--report] [--json out.json]
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const PORT = +arg('port', 8524), BASE = `http://127.0.0.1:${PORT}/`, REPORT = process.argv.includes('--report'), JSON_OUT = arg('json', '');
const KEY = 'sk-ant-api03-TESTKEY-abcdefghijklmnop';

// Per-call-type input budgets (estimated tokens, rich seeded state, default settings). Raise only with a reason.
const BUDGET = { chat: 4200, chatFollow: 5200, chatDetail: 6200, explain: 2600, describe: 2400, describeFix: 2900, snap: 2300, plan: 7500, weekly: 4200 };
const MAXTOK = { chat: 1500, explain: 1200, describe: 1400, snap: 1100, plan: 6000, weekly: 1500 };

// ---------- mocked SSE ----------
const ev = (type, data) => `event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`;
function sse(blocks, { stop = 'end_turn', usage = { input_tokens: 900, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 }, out = 150 } = {}) {
  let s = ev('message_start', { message: { id: 'msg_1', type: 'message', role: 'assistant', model: 'm', content: [], stop_reason: null, usage: { ...usage, output_tokens: 1 } } });
  blocks.forEach((b, i) => {
    if (b.type === 'text') { s += ev('content_block_start', { index: i, content_block: { type: 'text', text: '' } }); s += ev('content_block_delta', { index: i, delta: { type: 'text_delta', text: b.text } }); }
    else { s += ev('content_block_start', { index: i, content_block: { type: 'tool_use', id: b.id || 'toolu_' + i, name: b.name, input: {} } }); s += ev('content_block_delta', { index: i, delta: { type: 'input_json_delta', partial_json: JSON.stringify(b.input) } }); }
    s += ev('content_block_stop', { index: i });
  });
  s += ev('message_delta', { delta: { stop_reason: stop }, usage: { output_tokens: out } });
  return s + ev('message_stop', {});
}
const sseResp = body => ({ status: 200, headers: { 'content-type': 'text/event-stream', 'access-control-allow-origin': '*' }, body });
const toolNames = b => (b.tools || []).map(t => t.name);
function reply(b) {
  const names = toolNames(b), last = b.messages[b.messages.length - 1], lastText = typeof last.content === 'string' ? last.content : (last.content || []).map(c => c.text || '').join(' ');
  if (names.includes('log_described_meal')) return sseResp(sse([{ type: 'tool_use', name: 'log_described_meal', input: { meal: 'dinner', note: 'Restaurant values are approximate.', assumptions: ['1 tbsp butter on the potato'], items: [
    { name: 'Sirloin steak (6 oz)', dbId: '', grams: 170, kcal: 360, protein: 46, carbs: 0, fat: 19, confidence: 'medium', note: 'menu (raw) weight' },
    { name: 'Baked potato', dbId: 'potb', grams: 180, kcal: 167, protein: 4.5, carbs: 38, fat: 0.2, confidence: 'medium', note: '' },
    { name: 'Butter', dbId: 'butter', grams: 14, kcal: 100, protein: 0.1, carbs: 0, fat: 11.3, confidence: 'medium', note: '' }] } }], { stop: 'tool_use' }));
  if (names.includes('log_meal_estimate')) return sseResp(sse([{ type: 'tool_use', name: 'log_meal_estimate', input: { isFood: true, note: 'Oil is hard to judge.', items: [
    { name: 'Grilled chicken breast', grams: 150, kcal: 248, protein: 46, carbs: 0, fat: 5.4, confidence: 'high' },
    { name: 'White rice', grams: 180, kcal: 234, protein: 4.9, carbs: 51, fat: 0.5, confidence: 'medium' }] } }], { stop: 'tool_use' }));
  if (names.includes('create_plan')) {
    const ctx = JSON.parse(b.system[b.system.length - 1].text.replace(/^[^\n]*\n/, ''));
    const plan = ctx.currentPlan || ctx.plan, sched = ctx.schedule || ctx.sched; if (!plan) console.log(Object.keys(ctx));
    const keys = Object.keys(plan);
    const input = { rationale: 'A simple full-body plan.', sessions: keys.map(k => ({ key: k, name: plan[k].name || plan[k].n, items: (plan[k].items || plan[k].x).map(i => (typeof i === 'string' ? { id: i.split('/')[0], role: i.split('/')[1] } : { id: i.id, role: i.role })) })), schedule: sched.map((x, i) => x === 'cardio' || x === 'rest' ? { day: i + 1, type: x } : { day: i + 1, type: 'lift', session: x }) };
    return sseResp(sse([{ type: 'tool_use', name: 'create_plan', input }], { stop: 'tool_use' }));
  }
  // coach: a history question gets one get_details call first (only when the tool is offered)
  if (names.includes('get_details') && /again and again/.test(JSON.stringify(b.messages))) return sseResp(sse([{ type: 'tool_use', id: 'toolu_l' + b.messages.length, name: 'get_details', input: { what: 'workouts' } }], { stop: 'tool_use' }));
  if (names.includes('get_details') && /progressed|history|last two months/i.test(lastText) && last.content?.[0]?.type !== 'tool_result') return sseResp(sse([{ type: 'text', text: 'Let me look at your sessions.' }, { type: 'tool_use', id: 'toolu_d', name: 'get_details', input: { what: 'exercise', exercise: '__EX__' } }], { stop: 'tool_use' }));
  return sseResp(sse([{ type: 'text', text: 'You are on track: about 0.5 kg per week. Keep protein near target and add one set to rows next week.' }]));
}

// ---------- seeded states ----------
async function seed(page, kind) {
  await page.goto(BASE + '#/today'); await page.waitForSelector('#app *');
  await page.evaluate(async ({ kind, KEY }) => {
    const { generatePlan } = await import('./js/plan.js'), C = await import('./js/calc.js'), { EX } = await import('./js/exercises.js'), { FOODS } = await import('./js/fooddb.js');
    const today = C.dayKey(), rich = kind === 'rich', days = rich ? 56 : 2, start = C.addDays(today, -days);
    const prof = { name: 'Sam', units: 'kg', sex: 'male', age: 34, heightCm: 178, weightKg: 102, goalKg: 85, experience: 'beginner', days: 3, workDays: [0, 2, 4], workTime: '17:30', activity: 'light', equip: 'gym', injuries: rich ? ['knee'] : [], barbell: false, phase: 'cut' };
    const plan = generatePlan(prof, 'cut', start);
    let rnd = 7; const R = () => (rnd = (rnd * 9301 + 49297) % 233280) / 233280;
    const weights = [], daily = {}, logs = [], log = {}, readinessM = {}, measures = [];
    const pick = ['oatc', 'banana', 'egg', 'wbread', 'butter', 'chkb', 'ricew', 'salad', 'gyn', 'apple', 'salmon', 'pasta', 'coffee', 'milk2', 'almond'].map(id => FOODS.find(f => f.id === id)).filter(Boolean);
    for (let i = days; i >= 0; i--) {
      const d = C.addDays(today, -i);
      if (!rich) { if (i === 0) weights.push({ d, kg: 102 }); continue; }
      if (R() < 0.85) weights.push({ d, kg: +(102 - (days - i) * 0.07 + (R() - 0.5) * 0.8).toFixed(1) });
      const L = [];
      [['b', 2], ['l', 3], ['d', 3], ['s', 1]].forEach(([m, n]) => { for (let k = 0; k < n; k++) { const f = pick[Math.floor(R() * pick.length)], g = Math.round(60 + R() * 140); L.push({ i: 'e' + i + m + k, m, fid: f.id, n: f.n, q: g, u: 'g', g: 1, k: +(f.k * g / 100).toFixed(1), p: +(f.p * g / 100).toFixed(1), c: +(f.c * g / 100).toFixed(1), f: +(f.f * g / 100).toFixed(1), t: 0 }); } });
      log[d] = L; const t = L.reduce((a, e) => ({ k: a.k + e.k, p: a.p + e.p, c: a.c + e.c, f: a.f + e.f }), { k: 0, p: 0, c: 0, f: 0 });
      daily[d] = { kcal: Math.round(t.k), protein: Math.round(t.p), carbs: Math.round(t.c), fat: Math.round(t.f), food: 1, steps: Math.round(5000 + R() * 6000), water: 2 + Math.round(R() * 10) / 10, sleepMin: Math.round(380 + R() * 90), rhr: Math.round(62 + R() * 6) };
      if (i % 7 === 0) measures.push({ d, waist: +(104 - (days - i) * 0.05).toFixed(1), chest: 110, hips: 108, arm: 36, thigh: 62, neck: 41 });
      if (i < 14) readinessM[d] = { sleep: 1 + (i % 2), sore: 1, energy: 2 };
    }
    const keys = Object.keys(plan.sessions);
    if (rich) for (let j = 0; j < 24; j++) {
      const d = C.addDays(today, -days + 1 + Math.round(j * (days - 2) / 24)), key = keys[j % keys.length], ss = plan.sessions[key];
      logs.push({ id: 'w' + j, d, type: 'lift', sessionKey: key, name: ss.name, durationSec: 2900 + j * 10, volume: 4000 + j * 60, prs: j % 5 === 4 ? [EX[ss.items[0].id].name] : [], week: Math.floor(j / 3) + 1,
        exercises: ss.items.map(it => ({ id: it.id, feel: j % 4 === 0 ? 'easy' : undefined, sets: [{ w: EX[it.id].kind === 'reps' ? 10 : 0, r: 8, warm: true, done: true }, ...[1, 2, 3].map(k => ({ w: EX[it.id].kind === 'reps' ? 20 + j * 1.25 : 0, r: 10 - (k === 3 ? 1 : 0), done: true }))] })) });
      if (j % 4 === 1) logs.push({ id: 'c' + j, d, type: 'cardio', name: 'Incline walk', durationSec: 1800, exercises: [] });
    }
    logs.sort((a, b) => a.d.localeCompare(b.d));
    const now = Date.now(), H = 3600e3;
    const coach = rich ? [
      { role: 'user', text: 'How much protein should I eat?', t: now - 50 * H }, { role: 'assistant', text: 'Aim for about 160 g of protein a day. '.repeat(8), t: now - 50 * H },
      { role: 'user', text: 'My knee hurts on lunges', t: now - 26 * H }, { role: 'assistant', text: 'Swap lunges for leg press for now and see a physio if it persists. '.repeat(8), t: now - 26 * H },
      { role: 'user', text: 'Review my last week', t: now - 25 * H }, { role: 'assistant', text: 'Solid week: 3 sessions, protein close to target, weight down 0.6 kg. '.repeat(10), t: now - 25 * H },
      { role: 'user', text: 'Should I do cardio on rest days?', t: now - 4 * 60e3 }, { role: 'assistant', text: 'Yes, an easy 20–30 minute incline walk on rest days helps. '.repeat(5), t: now - 3 * 60e3 }] : [];
    const st = { v: 2, profile: prof, plan, weights, measures, logs, daily, readiness: readinessM, food: { log, custom: [], fav: [], recent: [] },
      aiMemory: rich ? [{ id: 'm1', t: 'Left knee hurts on deep lunges', d: C.addDays(today, -26), src: 'chat' }, { id: 'm2', t: "Doesn't eat pork", d: C.addDays(today, -40), src: 'you' }, { id: 'm3', t: 'Can only train after 17:00 on weekdays', d: C.addDays(today, -30), src: 'chat' }] : [],
      coach, settings: { units: 'kg', sound: false, vibrate: true, tourDone: 1, aiKey: KEY, aiSnapOk: 1 }, calAdjust: 0, active: null, dismissed: {}, created: Date.parse(start) };
    localStorage.clear(); localStorage.setItem('forge.gym.v1', JSON.stringify(st));
  }, { kind, KEY });
  await page.reload(); await page.waitForSelector('.view *'); await page.waitForTimeout(250);
}

// ---------- measuring a captured request body ----------
const IMG = b => { const out = []; (b.messages || []).forEach(m => Array.isArray(m.content) && m.content.forEach(c => { if (c.type === 'image') out.push(c); })); return out; };
function measure(b, imgDims) {
  const strip = JSON.parse(JSON.stringify(b)); let imgTok = 0;
  (strip.messages || []).forEach(m => Array.isArray(m.content) && m.content.forEach(c => { if (c.type === 'image') { c.source.data = ''; } }));
  if (imgDims) imgTok = Math.ceil(imgDims.w / 28) * Math.ceil(imgDims.h / 28);
  const sys = JSON.stringify(strip.system || ''), tools = JSON.stringify(strip.tools || []), msgs = JSON.stringify(strip.messages || []);
  const sysText = (Array.isArray(strip.system) ? strip.system.map(x => x.text).join('') : String(strip.system || ''));
  const msgText = (strip.messages || []).map(m => typeof m.content === 'string' ? m.content : m.content.map(c => c.text || (c.content ? JSON.stringify(c.content) : '') || (c.input ? JSON.stringify(c.input) : '')).join('')).join('');
  const t = s => Math.ceil(s.length / 3.5);
  // cacheable prefix = tools + system blocks up to (and incl.) the last system block with cache_control
  const sysArr = Array.isArray(strip.system) ? strip.system : [];
  let bp = -1; sysArr.forEach((x, i) => { if (x.cache_control) bp = i; });
  const prefixChars = tools.length + (bp >= 0 ? sysArr.slice(0, bp + 1).map(x => x.text).join('').length : 0);
  const breakpoints = (sys.match(/cache_control/g) || []).length + (msgs.match(/cache_control/g) || []).length + (tools.match(/cache_control/g) || []).length + (strip.cache_control ? 1 : 0);
  const tok = t(sysText) + t(tools) + t(msgText) + imgTok;
  return { model: b.model, max_tokens: b.max_tokens, effort: b.output_config?.effort || '(default)', thinking: b.thinking?.type || '(default)', sysTok: t(sysText), toolsTok: t(tools), msgTok: t(msgText), imgTok, tok, prefixTok: bp >= 0 ? Math.ceil(prefixChars / 3.5) : 0, breakpoints, nMsgs: (b.messages || []).length, bytes: JSON.stringify(b).length };
}

// ---------- run ----------
function server() { return spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1'], { cwd: ROOT, stdio: 'ignore' }); }
const srv = server(); await new Promise(r => setTimeout(r, 700));
const browser = await chromium.launch();
const results = {}, fails = [];
const check = (c, m) => { if (!c) fails.push(m); };
async function scenario(kind) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 800 }, serviceWorkers: 'block' });
  const page = await ctx.newPage(); const errs = []; let reqs = [];
  page.on('pageerror', e => errs.push(e.message)); page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource|favicon/.test(m.text())) errs.push(m.text()); });
  let exId = '';
  await ctx.route('https://api.anthropic.com/**', async route => {
    const req = route.request(); if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' } });
    const b = JSON.parse(req.postData() || '{}'); reqs.push(b);
    const r = reply(b); r.body = r.body.replace('__EX__', exId); return route.fulfill(r);
  });
  await seed(page, kind);
  exId = await page.evaluate(async () => { const { getState } = await import('./js/store.js'); const s = getState(); return Object.values(s.plan.sessions)[0].items[0].id; });
  const R = results[kind] = {};
  const run = async (name, fn, settle = 0) => {
    reqs = []; let res; try { res = await page.evaluate(fn, exId); } catch (e) { res = { err: e.message }; }
    if (settle) await page.waitForTimeout(settle);
    R[name] = { reqs: reqs.slice(), res };
  };
  const now = Date.now();
  // 1) coach: a fresh question (what a user asks once a day)
  await run('chat', async () => { const AI = await import('./js/ai.js'); const { getState } = await import('./js/store.js'); const h = [...(getState().coach || []).filter(m => Date.now() - (m.t || 0) > 3600e3), { role: 'user', text: 'Is my weight loss on track?', t: Date.now() }]; const r = await AI.chat(h); return { text: r.text }; });
  // 2) coach follow-up inside the same chat session (history replayed)
  await run('chatFollow', async () => { const AI = await import('./js/ai.js'); const { getState } = await import('./js/store.js'); const r = await AI.chat([...(getState().coach || []), { role: 'user', text: 'And what should I eat before training?', t: Date.now() }]); return { text: r.text }; });
  // 3) coach history question (may use the on-demand detail tool)
  await run('chatDetail', async () => { const AI = await import('./js/ai.js'); const r = await AI.chat([{ role: 'user', text: 'How has my first exercise progressed over the last two months?', t: Date.now() }]); return { text: r.text }; });
  // 4) "Explain this" (exercise page)
  await run('explain', async id => { const { explainSheet } = await import('./js/aiui.js'); explainSheet(id, 'ex', 'load'); await new Promise(r => setTimeout(r, 1500)); document.querySelectorAll('.sheet').forEach(x => x.remove()); return {}; });
  // 5) describe a meal (UI path)
  await run('describe', async () => { const { openDescribe } = await import('./js/describe.js'); openDescribe({ text: 'for dinner I had a 6 oz steak from Outback with a baked potato with butter, a Caesar salad and one wing', auto: true }); await new Promise(r => setTimeout(r, 300)); const b = document.querySelector('.dm-sh [data-x=est]'); if (b) b.click(); await new Promise(r => setTimeout(r, 1500)); const names = [...document.querySelectorAll('.dm-sh .sn-item input[data-e=name]')].map(x => x.value); return { names, dbLinked: document.querySelectorAll('.dm-sh .sn-item').length }; });
  // 6) correction of that estimate
  await run('describeFix', async () => { const ta = document.querySelector('.dm-sh #dm-fix'); if (ta) { ta.value = 'the steak was 8 oz'; ta.dispatchEvent(new Event('input', { bubbles: true })); } const b = document.querySelector('.dm-sh [data-x=refine]'); if (b) b.click(); await new Promise(r => setTimeout(r, 1500)); document.querySelectorAll('.sheet').forEach(x => x.remove()); return { did: !!b }; });
  // 7) meal photo (UI path, real 4032x3024-style photo downscaled on the device)
  R.snap = { reqs: [] };
  {
    reqs = [];
    await page.evaluate(async () => { const { openSnap } = await import('./js/snap.js'); openSnap({}); });
    await page.waitForSelector('.sn-sh input[data-f]', { state: 'attached' });
    const big = await page.evaluate(async () => { const c = document.createElement('canvas'); c.width = 4032; c.height = 3024; const g = c.getContext('2d'); for (let i = 0; i < 300; i++) { g.fillStyle = `hsl(${i * 37 % 360},60%,${30 + i % 40}%)`; g.beginPath(); g.arc((i * 997) % 4032, (i * 613) % 3024, 40 + i % 200, 0, 7); g.fill(); } return c.toDataURL('image/jpeg', 0.9); });
    const buf = Buffer.from(big.split(',')[1], 'base64'), file = '/tmp/forge-tok-meal.jpg'; fs.writeFileSync(file, buf);
    await (await page.$('.sn-sh input[data-f]')).setInputFiles(file);
    await page.waitForTimeout(2500);
    const names = await page.$$eval('.sn-sh .sn-item', els => els.map(e => ({ n: e.querySelector('input[data-e=name]')?.value, db: /database|Numbers from/.test(e.textContent) })));
    R.snap = { reqs: reqs.slice(), res: { names } };
    await page.evaluate(() => document.querySelectorAll('.sheet').forEach(x => x.remove()));
  }
  // 8) AI plan build
  await run('plan', async () => { const AI = await import('./js/ai.js'); try { const v = await AI.buildPlan(''); return { ok: v.ok }; } catch (e) { return { err: e.code + ' ' + e.detail }; } });
  // 9) weekly automatic review (auto mode on, a new plan week)
  await run('weekly', async () => { const AI = await import('./js/ai.js'), { mutate } = await import('./js/store.js'); mutate(s => { s.settings.aiAuto = 'auto'; s.settings.aiLastWeek = 0; delete s.settings.aiLastAuto; }); const r = await AI.weeklyAuto(); return { r }; });
  // 10) weekly review must NOT fire again immediately / at load / without training since last review
  await run('weeklyAgain', async () => { const AI = await import('./js/ai.js'); return { r: await AI.weeklyAuto() }; });
  // 12) a model that keeps calling get_details: capped
  await page.evaluate(() => { window.__loop = true; });
  exId = '__LOOP__';
  await run('detailLoop', async () => { const AI = await import('./js/ai.js'); const r = await AI.chat([{ role: 'user', text: 'Show my history again and again', t: Date.now() }]); return { text: r.text }; });
  exId = await page.evaluate(async () => { const { getState } = await import('./js/store.js'); return Object.values(getState().plan.sessions)[0].items[0].id; });
  await run('chatNoFull', async () => { const AI = await import('./js/ai.js'), { mutate } = await import('./js/store.js'); mutate(s => { s.settings.aiFull = false; }); const r = await AI.chat([{ role: 'user', text: 'Is my weight loss on track?', t: Date.now() }]); mutate(s => { delete s.settings.aiFull; }); return { text: r.text }; });
  await run('usage', async () => { const { getState } = await import('./js/store.js'); return JSON.parse(JSON.stringify(getState().aiUsage)); });
  R.usage.res2 = await page.evaluate(async () => { (await import('./js/ai.js')).resetUsage(); const { getState } = await import('./js/store.js'); return getState().aiUsage; });
  // settings page renders the estimates + usage block
  await page.evaluate(() => { location.hash = '#/settings/ai/cost'; }); await page.waitForTimeout(900);
  R.settingsText = await page.evaluate(() => document.querySelector('.ai-cost')?.textContent || '');
  if (process.env.SHOTS) { await page.evaluate(() => document.querySelector('.ai-cost')?.scrollIntoView()); await page.screenshot({ path: process.env.SHOTS + '/settings-' + kind + '.png' }); }
  // 11) load + resync without any user action (auto mode on) must not call the API again
  reqs = []; await page.reload(); await page.waitForTimeout(1500); await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); await page.waitForTimeout(800);
  R.loadIdle = { reqs: reqs.slice(), res: {} };
  R.errors = errs; if (errs.length) console.log(kind, 'page errors:', errs);
  await ctx.close();
}
await scenario('rich');
await scenario('minimal');
await browser.close(); srv.kill();

// ---------- report + assertions ----------
const snapDims = b => { const im = IMG(b)[0]; if (!im) return null; const d = Buffer.from(im.source.data, 'base64'); for (let i = 2; i < d.length - 9;) { if (d[i] !== 0xff) { i++; continue; } const m = d[i + 1]; if (m >= 0xc0 && m <= 0xc3) return { h: d.readUInt16BE(i + 5), w: d.readUInt16BE(i + 7) }; i += 2 + d.readUInt16BE(i + 2); } return null; };
const rows = [];
for (const kind of ['rich', 'minimal']) {
  const R = results[kind];
  for (const [name, v] of Object.entries(R)) {
    if (name === 'errors' || !v?.reqs) continue;
    v.reqs.forEach((b, i) => { const m = measure(b, name === 'snap' ? snapDims(b) : null); rows.push({ kind, name: name + (v.reqs.length > 1 ? '#' + (i + 1) : ''), base: name, i, ...m }); });
  }
  check(!R.errors.length, `${kind}: page errors: ${R.errors.join(' | ')}`);
}
if (REPORT) {
  console.log('state    call            model              maxTok effort  sys  tools  msgs  img  ≈inTok  cachedPrefix bp');
  rows.forEach(r => console.log(`${r.kind.padEnd(8)} ${r.name.padEnd(15)} ${String(r.model).padEnd(18)} ${String(r.max_tokens).padStart(6)} ${String(r.effort).padEnd(7)} ${String(r.sysTok).padStart(5)} ${String(r.toolsTok).padStart(5)} ${String(r.msgTok).padStart(5)} ${String(r.imgTok).padStart(4)} ${String(r.tok).padStart(7)}  ${String(r.prefixTok).padStart(6)}     ${r.breakpoints}`));
}
if (JSON_OUT) fs.writeFileSync(JSON_OUT, JSON.stringify({ bodies: Object.fromEntries(Object.entries(results.rich).filter(([, v]) => v?.reqs).map(([n, v]) => [n, v.reqs.map(b => { const c = JSON.parse(JSON.stringify(b)); (c.messages || []).forEach(m => Array.isArray(m.content) && m.content.forEach(x => { if (x.type === "image") x.source.data = "(" + x.source.data.length + " b64 chars)"; })); return c; })])), rows, res: Object.fromEntries(Object.entries(results).map(([k, R]) => [k, Object.fromEntries(Object.entries(R).filter(([, v]) => v?.reqs).map(([n, v]) => [n, v.res]))])) }, null, 1));

// budgets (rich state = worst realistic case) and structure
const first = (kind, n) => rows.find(r => r.kind === kind && r.base === n && r.i === 0);
const all = (kind, n) => rows.filter(r => r.kind === kind && r.base === n);
check(/Typical month/.test(results.rich.settingsText) && /Used this month/.test(results.rich.settingsText), 'settings shows estimates + monthly usage: ' + results.rich.settingsText.slice(0, 200));
for (const [n, lim] of Object.entries(BUDGET)) { const r = first('rich', n); check(r, `${n}: no request captured`); if (r) all('rich', n).forEach(x => check(x.tok <= lim, `${x.name}: ≈${x.tok} input tokens > budget ${lim}`)); }
for (const [n, lim] of Object.entries(MAXTOK)) all('rich', n).forEach(x => check(x.max_tokens <= lim, `${x.name}: max_tokens ${x.max_tokens} > ${lim}`));
rows.forEach(r => check(r.breakpoints <= 4, `${r.name}: ${r.breakpoints} cache breakpoints (max 4)`));
// caching only where it is re-read: coach (follow-ups, tool rounds) and plan (validation retry); none on one-shot estimates
['describe', 'describeFix', 'snap', 'weekly'].forEach(n => all('rich', n).forEach(x => check(x.breakpoints === 0, `${x.name}: one-shot call should not pay for a cache write (${x.breakpoints} breakpoints)`)));
['chat', 'chatFollow', 'explain'].forEach(n => { const x = first('rich', n); if (x) { check(x.breakpoints >= 1, `${n}: coach context should carry a cache breakpoint`); check(x.prefixTok >= 600, `${n}: cached prefix ≈${x.prefixTok} tok is below the 512-token minimum (+margin), cache would never hit`); } });
// estimates use effort low; coach uses low
['chat', 'describe', 'snap', 'explain'].forEach(n => all('rich', n).forEach(x => check(x.effort === 'low', `${x.name}: effort ${x.effort} (want low)`)));
// photo is downscaled to ≤ 784 px on the long edge → ≤ 28×21 = 588 image tokens
all('rich', 'snap').forEach(x => check(x.imgTok > 0 && x.imgTok <= 600, `snap: image ≈${x.imgTok} tokens (want ≤ 600)`));
// no automatic calls: weekly review fires once, never again right away, and nothing happens at load/resync
check(all('rich', 'weekly').length === 1 && results.rich.weekly.res.r === true, 'weekly review should run exactly once');
check(all('rich', 'weeklyAgain').length === 0, 'weekly review must not run twice in a week');
check(all('rich', 'loadIdle').length === 0 && all('minimal', 'loadIdle').length === 0, 'no API call at load/resync without a user action');
check(all('minimal', 'weekly').length === 0, 'weekly review must be skipped when the user has not trained');
// quality guards (mocked replies still become the same results)
check(results.rich.describe.res?.names?.length === 3, 'describe: 3 items from the mocked reply ' + JSON.stringify(results.rich.describe.res));
check(results.rich.snap.res?.names?.length === 2, 'snap: 2 items from the mocked reply ' + JSON.stringify(results.rich.snap.res));
check(results.rich.snap.res?.names?.some(x => x.db), 'snap: plain foods still link to the food database');
check(results.rich.plan.res?.ok === true, 'plan: valid plan from mocked reply ' + JSON.stringify(results.rich.plan.res));
check(/on track/.test(results.rich.chat.res?.text || ''), 'chat: reply text');
const ctxText = b => (!b ? '' : Array.isArray(b.system) ? b.system.map(x => x.text).join('\n') : '');
{
  const c = ctxText(results.rich.chat.reqs[0]);
  ['Left knee', 'pork'].forEach(w => check(c.includes(w), `chat context lost coach memory "${w}"`));
  const d = ctxText(results.rich.describe.reqs[0]) + JSON.stringify(results.rich.describe.reqs[0].messages);
  check(!/weight|workout|Left knee/i.test(JSON.stringify(results.rich.describe.reqs[0].messages)), 'describe must not include training data');
  check(/potb|butter/.test(d), 'describe: candidate food lines for the words used (potato, butter)');
  const e = ctxText(results.rich.explain.reqs[0]); check(/"ex":\{"id":"[a-z-]+"/.test(e) && /"hist":\[/.test(e) && !/"days":/.test(e), 'explain context = that exercise + its history, no daily logs');
  const p = ctxText(results.rich.plan.reqs[0]); check(/"lib":\["[a-z-]+\|/.test(p), 'plan context has the full exercise library lines');
  const cd = results.rich.chatDetail.reqs; check(cd.length === 2 && JSON.stringify(cd[1].messages).includes('tool_result'), 'history question: get_details round trip');
  check(!/"days":|"foods":/.test(p), 'plan context has no daily logs / food diary');
  // the detail-tool loop is capped (a model that keeps asking gets at most 3 requests per question)
  check(results.rich.detailLoop.reqs.length === 3, 'get_details loop capped at 3 requests, got ' + results.rich.detailLoop.reqs.length);
  check(!results.rich.chatNoFull.reqs[0].tools.some(t => t.name === 'get_details'), 'history lookups off → no get_details tool');
  check(!results.rich.weekly.reqs[0].tools.some(t => t.name === 'get_details'), 'automatic weekly review gets no get_details tool');
  // usage counter fed from response usage, per month and per feature
  const u = results.rich.usage.res; check(u && u.mon && u.mon.calls >= 10 && u.mon.by.chat && u.mon.by.describe && u.mon.by.snap && u.mon.by.plan && u.mon.in > 0 && u.mon.out > 0, 'monthly usage counter ' + JSON.stringify(u?.mon));
  check(results.rich.usage.res2?.calls === 0, 'usage reset');
  // replayed history: only this session (last 3 h), older turns dropped
  const hist = results.rich.chat.reqs[0].messages; check(hist.length === 1, 'fresh question does not replay yesterday\'s chat (' + hist.length + ' messages)');
  const fol = results.rich.chatFollow.reqs[0].messages; check(fol.length === 3, 'follow-up replays only the recent turns (' + fol.length + ')');
}
if (fails.length) { console.log('\nFAIL\n- ' + fails.join('\n- ')); process.exit(1); }
console.log('\nall token budgets and structure checks passed (' + rows.length + ' requests measured)');
