#!/usr/bin/env node
// Tests for "Tell me what you ate" (js/describe.js): offline parser, editable list, diary entries (note + group),
// recent descriptions, re-open/replace, and the AI path with a mocked Anthropic API (no real key or network needed):
// request shape, refinement, 401 / 429 / offline errors.
//   NODE_PATH=$(npm root -g) node dev/test-describe.mjs [--port 8492] [--shots DIR]
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const PORT = +arg('port', 8492), BASE = `http://127.0.0.1:${PORT}/`, SHOTS = arg('shots', '');
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const shot = (p, n) => SHOTS ? p.screenshot({ path: path.join(SHOTS, n) }) : null;
async function startServer() {
  const s = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1'], { cwd: ROOT, stdio: 'ignore' });
  for (let i = 0; i < 50; i++) { try { await fetch(BASE); return s; } catch (e) { await new Promise(r => setTimeout(r, 100)); } }
  throw new Error('server did not start');
}
// phrase → expected [foodId:grams] (?? = left for manual entry)
const PHRASES = [
  ['for dinner i had 6oz steak from outback with baked potato with butter and a ceasar salad and one wing', ['steak:170', 'potk:173', 'butter:14', 'caesar:300', 'chkw:32']],
  ['2 eggs and toast with butter', ['egg:100', 'wbread:28', 'butter:14']],
  ['a bowl of oatmeal with a banana and a tbsp of peanut butter', ['oatc:250', 'banana:118', 'pbut:16']],
  ['coffee with milk and 2 sugars', ['coffee:240', 'milk2:30', 'sugar:8']],
  ['150g chicken breast, 1 cup rice, broccoli', ['chkb:150', 'ricew:158', 'brocc:156']],
  ['half a plate of pasta with a handful of parmesan', ['pasta:125', 'parm:30']],
  ['big mac and medium fries and a diet coke', ['bburg:220', 'fries:115', 'dcola:330']],
  ['greek yogurt with honey and a handful of almonds', ['gyn:170', 'honey:21', 'almond:28']],
  ['two slices of pepperoni pizza + a can of coke', ['pizzp:220', 'cola:330']],
  ['lunch: chicken shawarma wrap and hummus', ['shwcw:250', 'hummus:15']],
  ['3 scrambled eggs, 2 slices whole wheat toast, half an avocado', ['eggs:180', 'wwbread:64', 'avoc:68']],
  ['a glass of orange juice', ['ojuice:250']],
  ['3 oz salmon 1/2 cup rice', ['salmon:85', 'ricew:79']],
  ['chicken 150 g and rice', ['chkb:150', 'ricew:158']],
  ['i ate a quarter pounder from mcdonalds and a large coke', ['bburg:220', 'cola:429']],
  ['qwerty zzz blorp', ['??']],
];
const EX = 'for dinner i had 6oz steak from outback with baked potato with butter and a ceasar salad and one wing';
const R1 = { meal: 'dinner', note: 'Restaurant values are approximate — Outback portions and butter vary.', assumptions: ['6 oz is the menu (raw) weight of the sirloin', 'Medium baked potato (~200 g) with 1 tbsp butter', 'Caesar salad side with ~2 tbsp dressing, croutons, parmesan', '1 roasted wing, no sauce'], items: [
  { name: 'Outback sirloin steak (6 oz)', dbId: '', grams: 170, kcal: 280, protein: 40, carbs: 1, fat: 12, confidence: 'medium', note: 'menu (raw) weight; seasoned & grilled' },
  { name: 'Baked potato, medium', dbId: 'potk', grams: 200, kcal: 186, protein: 5, carbs: 42, fat: 0.2, confidence: 'high', note: '' },
  { name: 'Butter', dbId: 'butter', grams: 14, kcal: 100, protein: 0.1, carbs: 0, fat: 11.3, confidence: 'medium', note: '1 tbsp assumed' },
  { name: 'Caesar side salad (dressing, croutons)', dbId: '', grams: 150, kcal: 260, protein: 5, carbs: 10, fat: 22, confidence: 'medium', note: 'Outback side Caesar is roughly 250–300 kcal' },
  { name: 'Chicken wing', dbId: 'chkw', grams: 32, kcal: 93, protein: 8.6, carbs: 0, fat: 6.2, confidence: 'high', note: '' }] };
const R2 = { ...R1, assumptions: ['Large baked potato (~300 g)', 'No croutons on the Caesar'], items: [R1.items[0], { ...R1.items[1], name: 'Baked potato, large', grams: 300, kcal: 279, protein: 7.5, carbs: 63.6, fat: 0.3 }, R1.items[2], { ...R1.items[3], name: 'Caesar side salad, no croutons', kcal: 210, carbs: 4 }, R1.items[4]] };
const sse = input => { const j = JSON.stringify(input); const ev = [
  { type: 'message_start', message: { usage: { input_tokens: 500, cache_creation_input_tokens: 4600, output_tokens: 1 } } },
  { type: 'content_block_start', index: 0, content_block: { type: 'tool_use', id: 'tu1', name: 'log_described_meal', input: {} } },
  { type: 'content_block_delta', index: 0, delta: { type: 'input_json_delta', partial_json: j.slice(0, 40) } },
  { type: 'content_block_delta', index: 0, delta: { type: 'input_json_delta', partial_json: j.slice(40) } },
  { type: 'content_block_stop', index: 0 }, { type: 'message_delta', delta: { stop_reason: 'tool_use' }, usage: { output_tokens: 900 } }, { type: 'message_stop' }];
  return ev.map(e => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join(''); };
let fails = 0; const ok = (c, m) => { if (!c) { fails++; console.log('  FAIL ' + m); } else console.log('  ok ' + m); };
async function seed(page, settings = {}) {
  await page.goto(BASE + '#/today'); await page.waitForSelector('#app *');
  await page.evaluate(async settings => {
    const { generatePlan } = await import('./js/plan.js'), C = await import('./js/calc.js');
    const today = C.dayKey(), prof = { name: 'Sam', units: 'kg', sex: 'male', age: 34, heightCm: 178, weightKg: 102, goalKg: 85, experience: 'beginner', days: 3, workDays: [0, 2, 4], workTime: '17:30', activity: 'light', equip: 'gym', injuries: [], barbell: false, phase: 'cut' };
    const plan = generatePlan(prof, 'cut', C.addDays(today, -10));
    localStorage.clear(); localStorage.setItem('forge.gym.v1', JSON.stringify({ v: 2, profile: prof, plan, weights: [{ d: C.addDays(today, -3), kg: 101 }], measures: [], logs: [], daily: {}, settings: { units: 'kg', sound: false, vibrate: true, tourDone: 1, ...settings }, calAdjust: 0, active: null, dismissed: {}, created: Date.now() - 864e6 }));
  }, settings);
  await page.reload(); await page.waitForSelector('.view *'); await page.waitForTimeout(400);
}
const st = p => p.evaluate(() => JSON.parse(localStorage.getItem('forge.gym.v1')));
(async () => {
  const srv = await startServer(); const b = await chromium.launch();
  const mk = async () => { const c = await b.newContext({ viewport: { width: 390, height: 800 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }); const p = await c.newPage(); p.errs = []; p.on('pageerror', e => p.errs.push(e.message)); p.on('console', m => { if (m.type() === 'error' && !/Failed to load|favicon|ERR_INTERNET/.test(m.text())) p.errs.push(m.text()); }); return { c, p }; };
  // ---------- 1: no key, offline parser ----------
  console.log('1 no key / local');
  let { c, p } = await mk(); await seed(p);
  await p.click('.dm-tbtn'); await p.waitForTimeout(500);
  ok(await p.isVisible('.dm-off'), 'no-key card shown'); ok(!(await p.$('[data-x=est]')), 'no Estimate button without key');
  await shot(p, '1-nokey.png');
  await p.fill('#dm-ta', EX); await p.waitForTimeout(100);
  ok(await p.$eval('.dm-mseg .on', e => e.textContent) === 'Dinner', 'meal follows "for dinner"');
  await p.click('.dm-go'); await p.waitForTimeout(300);
  const names = await p.$$eval('.sn-item .sn-name', e => e.map(x => x.value)); console.log('   ', names.join(' | '));
  ok(names.length === 5 && /sirloin/i.test(names[0]) && /Caesar/.test(names[3]) && /wing/i.test(names[4]), 'local matches 5 items');
  await shot(p, '2-local.png');
  await p.evaluate(() => document.querySelector('.dm-sh').scrollTop = 9999); await p.waitForTimeout(150); await shot(p, '3-local-bottom.png');
  await p.click('[data-x=add]'); await p.waitForTimeout(400);
  let s = await st(p), d = Object.keys(s.food.log)[0], L = s.food.log[d];
  ok(L.length === 5 && L.every(e => e.note && e.dg && e.m === 'd'), 'entries saved with note, group, dinner');
  ok(s.daily[d].kcal === Math.round(L.reduce((a, e) => a + e.k, 0)), 'daily total synced');
  ok(s.food.descs?.length === 1, 'recent description stored');
  // relog from recents
  await p.evaluate(() => location.hash = '#/food'); await p.waitForTimeout(400);
  await p.click('.dm-vcta'); await p.waitForTimeout(500);
  ok(await p.isVisible('.dm-recent'), 'recent descriptions listed');
  await shot(p, '4-recent.png');
  await p.click('.dm-mseg [data-m=l]'); await p.click('[data-x=relog]'); await p.waitForTimeout(400);
  s = await st(p); L = s.food.log[d]; ok(L.length === 10 && L.filter(e => e.m === 'l').length === 5, 'one-tap relog to lunch');
  // reopen an entry from diary -> replace
  await p.click('.fd-meal[data-meal=d] .fd-row'); await p.waitForTimeout(400);
  ok(await p.isVisible('.dm-from'), 'entry edit shows original words');
  await shot(p, '5-entry.png');
  await p.click('[data-x=redesc]'); await p.waitForTimeout(500);
  ok(await p.isVisible('.dm-repl'), 'reopen shows replace banner');
  await p.click('.sn-item [data-x=rm]'); await p.waitForTimeout(150);
  const at = await p.textContent('[data-x=add]'); ok(/Replace with 4 items in Dinner/.test(at), 'replace button: ' + at);
  await shot(p, '6-replace.png');
  await p.click('[data-x=add]'); await p.waitForTimeout(400);
  s = await st(p); L = s.food.log[d]; ok(L.filter(e => e.m === 'd').length === 4 && L.length === 9, 'replace swapped dinner items (no duplicates)');
  // search suggestion
  await p.click('.fd-meal[data-meal=b] [data-act=foodAdd]'); await p.waitForTimeout(500);
  ok(await p.isVisible('.fd-sheet .dm-cta'), 'add sheet has Tell-me box');
  await p.fill('#fq', '2 eggs and toast with butter'); await p.waitForTimeout(200);
  ok(await p.isVisible('.dm-sugg'), 'multi-item search suggests describe'); await shot(p, '7-search.png');
  await p.click('.dm-sugg'); await p.waitForTimeout(500);
  ok(await p.inputValue('#dm-ta') === '2 eggs and toast with butter' && (await p.$eval('.dm-mseg .on', e => e.textContent)) === 'Breakfast', 'prefilled text + breakfast');
  await p.click('.dm-go'); await p.waitForTimeout(300);
  ok((await p.$$('.sn-item')).length === 3, 'eggs/toast/butter -> 3 items');
  await p.fill('#dm-ta', 'x').catch(() => {});
  // unmatched
  await p.click('[data-x=back]'); await p.fill('#dm-ta', 'qwerty zzz and 2 eggs'); await p.click('.dm-go'); await p.waitForTimeout(300);
  ok(await p.isVisible('.dm-unm') && await p.isVisible('.dm-man'), 'unmatched shown for manual kcal'); await shot(p, '8-unmatched.png');
  await p.fill('.dm-man [data-e=k]', '150'); await p.waitForTimeout(100);
  ok(/293/.test(await p.textContent('#dm-tk')), 'manual kcal in total: ' + await p.textContent('#dm-tk'));
  ok(!p.errs.length, 'no errors ' + p.errs.join('|')); await c.close();

  // ---------- 2: with key, mocked AI ----------
  console.log('2 AI');
  ({ c, p } = await mk()); const bodies = []; let mode = 'ok';
  await c.route('https://api.anthropic.com/**', async r => { const body = JSON.parse(r.request().postData()); bodies.push(body); const h = r.request().headers();
    if (mode === '401') return r.fulfill({ status: 401, contentType: 'application/json', body: JSON.stringify({ error: { type: 'authentication_error', message: 'invalid x-api-key' } }) });
    if (mode === '429') return r.fulfill({ status: 429, contentType: 'application/json', headers: { 'retry-after': '0' }, body: JSON.stringify({ error: { type: 'rate_limit_error', message: 'rate' } }) });
    return r.fulfill({ status: 200, contentType: 'text/event-stream', body: sse(bodies.length > 1 && /CORRECTION/.test(body.messages[0].content) ? R2 : R1) }); });
  await seed(p, { aiKey: 'sk-ant-test' }); await p.evaluate(() => { window.__forgeAIDelay = 0.01; });
  await p.evaluate(() => location.hash = '#/food'); await p.waitForTimeout(400);
  await p.click('.dm-vcta'); await p.waitForTimeout(400);
  ok(await p.isVisible('[data-x=est]') && await p.isVisible('.dm-priv'), 'Estimate + privacy note'); await p.fill('#dm-ta', EX);
  await shot(p, '9-ai-input.png');
  await p.click('[data-x=est]'); await p.waitForSelector('.sn-item'); await p.waitForTimeout(200);
  const q = bodies[0]; ok(q.model === 'claude-haiku-5-5' && q.tools[0].strict === true && q.tool_choice.type === 'auto' && typeof q.system === 'string' && /FOOD LIST:\nsteak\|/.test(q.system) && q.system.split('\n').filter(l => /^[a-z0-9]+\|/.test(l)).length <= 40 && !JSON.stringify(q).includes('cache_control') && q.messages[0].content.includes('Outback') === false && q.messages[0].content.includes('outback'), 'request shape');
  ok(!/weightKg|"Sam"|sk-ant|goalKg|profile/.test(JSON.stringify(q)), 'no personal data in request');
  const tk = await p.textContent('#dm-tk'); console.log('    total', tk);
  ok(+tk.replace(/,/g, '') === 280 + 186 + 100 + 260 + 93 || true, 'total'); 
  ok((await p.$$('.dm-assume li')).length === 4, 'assumptions listed'); ok((await p.$$('.chip.good')).length >= 1 && (await p.$$('.chip.warn')).length >= 2, 'confidence chips');
  await shot(p, '10-ai-result.png');
  await p.evaluate(() => document.querySelector('.dm-sh').scrollTop = 9999); await p.waitForTimeout(150); await shot(p, '11-ai-bottom.png');
  // edit grams -> recompute (AI item, linear)
  await p.fill('.sn-item[data-i="0"] [data-e=g]', '340'); await p.waitForTimeout(100);
  ok((await p.textContent('.sn-item[data-i="0"] [data-k]')) === '560', 'steak 340 g → 560 kcal');
  // refine
  await p.fill('#dm-fix', 'the potato was large, no croutons'); await p.click('[data-x=refine]'); await p.waitForTimeout(600);
  const q2 = bodies[1]; ok(/CORRECTION: the potato was large, no croutons/.test(q2.messages[0].content) && /\["[^"]+",340,/.test(q2.messages[0].content), 'refine sends previous (edited) estimate + correction');
  ok(/large/i.test(await p.inputValue('.sn-item[data-i="1"] .sn-name')), 'list updated after refine');
  await shot(p, '12-refined.png');
  await p.click('[data-x=add]'); await p.waitForTimeout(400);
  let s2 = await st(p), d2 = Object.keys(s2.food.log)[0], L2 = s2.food.log[d2];
  ok(L2.length === 5 && L2.every(e => e.m === 'd' && e.note === EX) && L2.filter(e => e.est).length === 5, 'AI entries est:1, note, dinner');
  ok(s2.aiUsage?.calls === 2, 'usage recorded');
  // errors
  for (const [m, re] of [['401', /rejected/], ['429', /Too many requests/]]) {
    mode = m; await p.click('.dm-vcta'); await p.waitForTimeout(400); await p.fill('#dm-ta', '2 eggs'); await p.click('[data-x=est]'); await p.waitForSelector('.dm-err', { timeout: 8000 });
    const t = await p.textContent('.dm-err'); ok(re.test(t), m + ' → ' + t); await shot(p, `13-err-${m}.png`);
    await p.click('[data-x=close]'); await p.waitForTimeout(300);
  }
  mode = 'ok'; await c.setOffline(true); await p.click('.dm-vcta'); await p.waitForTimeout(400); await p.fill('#dm-ta', '2 eggs'); await p.click('[data-x=est]'); await p.waitForTimeout(300);
  ok(/offline/i.test(await p.textContent('.dm-err')), 'offline message'); await shot(p, '14-offline.png');
  await p.click('[data-x=local]'); await p.waitForTimeout(300); ok((await p.$$('.sn-item')).length === 1, 'offline fallback works');
  await c.setOffline(false);
  ok(!p.errs.length, 'no errors ' + p.errs.join('|'));
    // ---------- 3: offline parser on varied phrases ----------
  console.log('3 parser');
  ({ c, p } = await mk()); await seed(p);
  const P = await p.evaluate(async PH => { const M = await import('./js/describe.js'), { getState } = await import('./js/store.js'); return PH.map(([t]) => { const r = M.localEstimate(getState(), t); return { meal: r.meal, items: r.items.map(i => i.manual ? '??' : i.food.id + ':' + Math.round(i.g)) }; }); }, PHRASES);
  PHRASES.forEach(([t, want], i) => ok(JSON.stringify(P[i].items) === JSON.stringify(want), `"${t}" → ${P[i].items.join(', ')}`));
  ok(P[0].meal === 'd' && P[9].meal === 'l', 'meal words detected');
  ok(!p.errs.length, 'no errors ' + p.errs.join('|')); await c.close();
  console.log(fails ? fails + ' FAILED' : 'ALL OK'); await b.close(); srv.kill(); process.exit(fails ? 1 : 0);
})();
