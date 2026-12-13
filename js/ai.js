// AI coach: bring-your-own Anthropic API key, called directly from the device. Nothing goes through any server of ours.
// The key lives only in s.settings.aiKey on this device: it is stripped from every export/backup (store.exportJSON),
// never written to the console and never put into error messages.
import { getState, mutate, latestWeight } from './store.js';
import * as C from './calc.js';
import { EX, EXERCISES } from './exercises.js';
import { allowed, weekNumber, prescribe, trendSeries, isDeload } from './plan.js';
import { streak } from './views1.js';
import { foodCompact } from './food.js';
import { compactMeasures, MEASURE_COLS } from './body.js';
import { detectStall, calorieReview, readiness } from './engine.js';
import { recoveryCompact } from './recovery.js';
import { aiCandidates } from './describe.js';
export const MODELS = [['claude-haiku-5-5', 'Haiku 5.5 (cheapest, default)'], ['claude-sonnet-5-5', 'Sonnet 5.5 (smarter, costs more)'], ['claude-opus-5-5', 'Opus 5.5 (deepest, most expensive)']];
// US$ per million tokens (Anthropic list prices, checked Dec 2026): input, output, cache read, 5-minute cache write.
// Haiku 5.5 prices apply to prompts ≤ 100K tokens; the context below is capped far under that.
export const PRICES = { 'claude-haiku-5-5': { i: 0.10, o: 0.50, cr: 0.01, cw: 0.125 }, 'claude-sonnet-5-5': { i: 2, o: 10, cr: 0.10, cw: 2.5 }, 'claude-opus-5-5': { i: 4, o: 20, cr: 0.20, cw: 5 } };
export const hasKey = () => !!getState().settings.aiKey;
export const modelOf = s => (PRICES[s.settings.aiModel] ? s.settings.aiModel : MODELS[0][0]);
// Meal estimates (describe / photo) default to the cheapest model; the coach chat and plan build use the chosen model.
export const estModelOf = s => (s.settings.aiEstModel === 'same' ? modelOf(s) : MODELS[0][0]);

// ---------------- context: small by default, details on demand ----------------
// Each call type gets only the data it needs (numbers in dev/AI_TOKENS.md). Encodings are compact: short keys that the
// cached system prompt explains once, arrays instead of objects, rounded numbers, no empty fields. Older or set-by-set
// history is not sent up front; the coach asks for it with the get_details tool when a question needs it.
const MAX_CTX_CHARS = 24000; // hard cap (≈ 7K tokens) whatever the history length
const DOW = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const r1 = v => Math.round(v * 10) / 10;
const empty = v => v == null || v === '' || (Array.isArray(v) && !v.length) || (typeof v === 'object' && !Array.isArray(v) && !Object.keys(v).length);
const clean = o => Object.fromEntries(Object.entries(o).filter(([, v]) => !empty(v)));
// working sets → "20kg×10,10,9" (same load), "20kg×10 22.5kg×8" (mixed), "10,8" (bodyweight), "30s,30s" (holds)
export function setsTxt(sets, id) {
  const w = (sets || []).filter(x => !x.warm && x.r > 0); if (!w.length) return '';
  const rep = x => (EX[id]?.kind === 'time' ? x.r + 's' : x.r), ld = x => (x.w ? r1(x.w) + 'kg×' : '');
  return w.every(x => (x.w || 0) === (w[0].w || 0)) ? ld(w[0]) + w.map(rep).join(',') : w.map(x => ld(x) + rep(x)).join(' ');
}
// one workout → [date, name, minutes, [[id, sets, feel?]], PRs?]
const wRow = l => { const ex = (l.exercises || []).map(e => { const t = setsTxt(e.sets, e.id); return t ? (e.feel ? [e.id, t, e.feel] : [e.id, t]) : null; }).filter(Boolean); const r = [l.d, l.name, l.mins || Math.round((l.durationSec || 0) / 60)]; if (ex.length) r.push(ex); if (l.prs?.length) { if (!ex.length) r.push([]); r.push(l.prs); } return r; };
function prof(s, full) {
  const p = s.profile, kg = latestWeight(s);
  return clean({ sex: p.sex, age: p.age, cm: p.heightCm, kg: kg != null ? r1(kg) : null, startKg: s.weights[0]?.kg, goalKg: p.goalKg, exp: p.experience, liftDaysWk: p.days, on: (p.workDays || []).map(d => DOW[d]).join(' '), at: full ? p.workTime : null, equip: p.equip, injuries: p.injuries, activity: p.activity });
}
function targets(s) { const tg = C.stateTargets(s, latestWeight(s)); return clean({ kcal: tg.kcal, prot: tg.protein, steps: tg.steps, calAdj: s.calAdjust || null }); }
const memory = s => (Array.isArray(s.aiMemory) ? s.aiMemory : []).map(m => m.t);
function stalls(s, today) {
  if (!s.plan) return [];
  const wk = weekNumber(s.plan, today); if (isDeload(wk)) return [];
  const seen = new Set(), out = [];
  Object.values(s.plan.sessions).forEach(ss => ss.items.forEach(it => {
    if (seen.has(it.id)) return; seen.add(it.id);
    try { const st = detectStall(s.logs, it.id, { today, prefs: s.exPrefs, rx: prescribe(it, wk, s.plan.phase, s.profile) }); if (st) out.push(clean({ id: st.id, sessionsNoNewBest: st.sessions, since: st.since, topKg: st.bw ? null : st.topW })); } catch (e) { /* never let a flag break the chat */ }
  }));
  return out.slice(0, 6);
}
function nutrition(s, today) {
  const tg = C.stateTargets(s, latestWeight(s)), days = [...Array(14)].map((_, i) => s.daily[C.addDays(today, -i - 1)]).filter(d => d && (d.kcal || d.protein));
  if (!days.length) return { logged: 0 };
  const avg = k => Math.round(days.reduce((a, d) => a + (+d[k] || 0), 0) / days.length);
  return { logged: days.length, kcal: avg('kcal'), prot: avg('protein'), protHitDays: days.filter(d => d.protein >= tg.protein * 0.9).length, diaryDays: days.filter(d => d.food).length };
}
function situation(s, today) {
  const lifts = s.logs.filter(l => l.type !== 'cardio'), last = lifts[lifts.length - 1];
  const rv = (() => { try { return calorieReview(s, today); } catch (e) { return null; } })();
  const rd = s.readiness ? Object.entries(s.readiness).filter(([d]) => d >= C.addDays(today, -7)).sort().map(([d, r]) => [d, r.sleep, r.sore, r.energy]) : [];
  const lastRd = s.readiness?.[today] ? readiness(s.readiness[today])?.mode : null;
  const prs = s.logs.filter(l => l.d >= C.addDays(today, -7) && l.prs?.length).flatMap(l => l.prs.map(n => [l.d, n])).slice(-6);
  return clean({
    daysSinceLift: last ? C.diffDays(today, last.d) : null, workouts7d: s.logs.filter(l => l.d > C.addDays(today, -7)).length,
    weightTrend: rv ? { status: rv.status, kgWk: Math.round(rv.rate * 100) / 100, pctWk: Math.round(rv.pct * 100) / 100, note: rv.msg } : null,
    plateaus: stalls(s, today), prs7d: prs, readiness: rd, readyToday: lastRd, recovery: recoveryCompact(s),
  });
}
// weight: weekly [ending, avg kg, trend kg] for 12 weeks, monthly [YYYY-MM, avg] before that, plus the latest 3 weigh-ins
function weightCtx(s, today) {
  const ts = trendSeries(s.weights); if (!ts.length) return null;
  const wk = {}, mo = {}, cut = C.addDays(today, -84);
  ts.forEach(x => { if (x.d > cut) { const end = C.addDays(today, -7 * Math.floor(C.diffDays(today, x.d) / 7)); (wk[end] = wk[end] || []).push(x); } else (mo[x.d.slice(0, 7)] = mo[x.d.slice(0, 7)] || []).push(x); });
  const avg = a => r1(a.reduce((t, x) => t + x.kg, 0) / a.length);
  return clean({ mo: Object.entries(mo).slice(-12).map(([m, a]) => [m, avg(a)]), wk: Object.entries(wk).sort().map(([d, a]) => [d, avg(a), r1(a[a.length - 1].trend)]), last: s.weights.slice(-3).map(x => [x.d, r1(x.kg)]) });
}
// daily rows [date, kcal, protein, steps, water L, sleep h]; trailing empty columns trimmed
function dayRows(s, today, n) {
  return [...Array(n)].map((_, i) => { const k = C.addDays(today, -i), d = s.daily[k]; if (!d || !(d.kcal || d.protein || d.steps || d.water || d.sleepMin)) return null; const r = [k, d.kcal || null, d.protein || null, d.steps || null, d.water ? r1(d.water) : null, d.sleepMin ? r1(d.sleepMin / 60) : null]; while (r[r.length - 1] == null) r.pop(); return r; }).filter(Boolean).reverse();
}
function measRows(s, all) {
  const rows = compactMeasures(s); if (!rows.length) return null;
  const pick = all ? rows : rows.length > 1 ? [rows[0], rows[rows.length - 1]] : rows;
  return { cols: MEASURE_COLS, rows: pick.map(r => { r = [...r]; while (r[r.length - 1] == null) r.pop(); return r; }) };
}
function bests(s, ids) {
  const b = {};
  s.logs.forEach(l => (l.exercises || []).forEach(e => { if (ids && !ids.has(e.id)) return; e.sets.filter(x => !x.warm && x.w > 0 && x.r > 0).forEach(x => { const v = C.e1rm(x.w, x.r); if (!b[e.id] || v > b[e.id][2]) b[e.id] = [e.id, r1(x.w) + 'kg×' + x.r, Math.round(v), l.d]; }); }));
  return Object.values(b);
}
const planIds = s => new Set(Object.values(s.plan.sessions).flatMap(v => v.items.map(i => i.id)));
const planCtx = s => Object.fromEntries(Object.entries(s.plan.sessions).map(([k, v]) => [k, { n: v.name, x: v.items.map(it => it.id + '/' + it.role) }]));
const schedCtx = s => s.plan.sched.map(x => (x.type === 'lift' ? x.session : x.type));
const libOf = s => EXERCISES.filter(e => allowed(e, s.profile, s.plan.phase));
// allowed exercises grouped by movement pattern, ids only (ids are descriptive: "db-bench-press", "leg-press")
const libCtx = s => { const g = {}; libOf(s).forEach(e => { (g[e.pattern] = g[e.pattern] || []).push(e.id); }); return Object.fromEntries(Object.entries(g).map(([k, v]) => [k, v.join(' ')])); };
function foodsCtx(s, today) { const o = {}; [today, C.addDays(today, -1)].forEach(d => { const t = foodCompact(s, d); if (t) o[d] = t; }); return o; }
function totalsCtx(s, today) { const done = s.logs.length, first = s.logs[0]?.d, wks = first ? Math.max(1, Math.ceil(C.diffDays(today, first) / 7)) : 0; return clean({ workouts: done, perWk: wks ? r1(done / wks) : null, streak: streak(s) || null }); }

// kind: 'chat' (coach question), 'review' (weekly check-in), 'explain' (one exercise), 'plan' (build a plan)
export function buildContext(s, kind = 'chat', exId = null) {
  const today = C.dayKey(), base = { today, wk: weekNumber(s.plan), phase: s.plan.phase, units: s.settings.units, mem: memory(s) };
  if (kind === 'explain') {
    const e = EX[exId] || {}, hist = s.logs.filter(l => (l.exercises || []).some(x => x.id === exId)).slice(-6).map(l => { const x = l.exercises.find(y => y.id === exId); return [l.d, setsTxt(x.sets, exId), x.feel].filter(v => v != null && v !== ''); });
    const inPlan = Object.entries(s.plan.sessions).flatMap(([k, v]) => v.items.map((it, i) => (it.id === exId ? `${k}#${i}/${it.role}` : null)).filter(Boolean));
    const it0 = Object.values(s.plan.sessions).flatMap(v => v.items).find(it => it.id === exId);
    let rx = null; try { const r = it0 && prescribe(it0, weekNumber(s.plan), s.plan.phase, s.profile); if (r && r.sets) rx = r.secs ? `${r.sets}×${r.secs}s` : `${r.sets}×${r.lo}-${r.hi}, RPE ${r.rpe}, rest ${r.rest}s`; } catch (err) { /* optional */ }
    const alts = libOf(s).filter(x => x.id !== exId && (x.pattern === e.pattern || x.muscle === e.muscle)).slice(0, 12).map(x => x.id);
    return clean({ ...base, p: prof(s), ex: clean({ id: exId, name: e.name, equip: e.equip, pattern: e.pattern, muscle: e.muscle, inPlan, rx }), hist, pb: bests(s, new Set([exId])), alts, plan: planCtx(s) });
  }
  if (kind === 'plan') {
    const lifts = s.logs.filter(l => l.type !== 'cardio');
    return clean({ ...base, p: prof(s, true), tg: targets(s), daysSinceLift: lifts.length ? C.diffDays(today, lifts[lifts.length - 1].d) : null, totals: totalsCtx(s, today), pb: bests(s), plan: planCtx(s), sched: schedCtx(s), lib: libOf(s).map(e => `${e.id}|${e.name}|${e.equip}|${e.pattern}|${e.muscle}`) });
  }
  const recent = kind === 'review' ? s.logs.filter(l => l.d > C.addDays(today, -8)).slice(-6) : s.logs.slice(-3);
  return clean({ ...base, p: prof(s, true), tg: targets(s), sit: situation(s, today), n14: nutrition(s, today), wt: weightCtx(s, today), meas: measRows(s, false), days: dayRows(s, today, kind === 'review' ? 8 : 14), foods: foodsCtx(s, today), totals: totalsCtx(s, today), recent: recent.map(wRow), pb: bests(s, planIds(s)), plan: planCtx(s), sched: schedCtx(s), lib: libCtx(s) });
}
// JSON text of the context, bounded (drops the bulkiest optional parts first if a history is extreme)
export function contextText(s = getState(), kind = 'chat', exId = null) {
  const c = buildContext(s, kind, exId); let j = JSON.stringify(c);
  for (const k of ['foods', 'days', 'recent', 'pb', 'wt', 'hist']) { if (j.length <= MAX_CTX_CHARS) break; delete c[k]; j = JSON.stringify(c); }
  return j.length <= MAX_CTX_CHARS ? j : j.slice(0, MAX_CTX_CHARS);
}
// get_details tool: more of the user's own data, on request (bounded)
const MAX_DETAIL_CHARS = 9000;
export function details(s, inp = {}) {
  const today = C.dayKey(), what = inp.what, n = Math.max(1, Math.min(+inp.days || 0 || ({ workouts: 10, days: 30, food: 7 })[what] || 10, what === 'days' ? 120 : what === 'food' ? 14 : 30));
  let out;
  if (what === 'workouts') out = { cols: '[date, name, minutes, [[exercise id, working sets, feel]], PRs]', rows: s.logs.slice(-n).map(wRow) };
  else if (what === 'exercise') { const id = String(inp.exercise || ''); out = EX[id] ? { id, name: EX[id].name, sessions: s.logs.filter(l => (l.exercises || []).some(x => x.id === id)).map(l => { const x = l.exercises.find(y => y.id === id); return [l.d, setsTxt(x.sets, id), x.feel].filter(v => v != null && v !== ''); }), best: bests(s, new Set([id]))[0] } : { error: 'unknown exercise id' }; }
  else if (what === 'days') out = { cols: '[date, kcal, protein g, steps, water L, sleep h]', rows: dayRows(s, today, n) };
  else if (what === 'food') { const o = {}; for (let i = 0; i < n; i++) { const d = C.addDays(today, -i), t = foodCompact(s, d); if (t) o[d] = t; } out = Object.keys(o).length ? o : { note: 'no food diary entries in that period' }; }
  else if (what === 'weights') { let ts = trendSeries(s.weights).map(x => [x.d, r1(x.kg), r1(x.trend)]); if (ts.length > 150) { const k = Math.ceil(ts.length / 150); ts = ts.filter((_, i) => i % k === 0 || i === ts.length - 1); } out = { cols: '[date, kg, trend kg]', rows: ts }; }
  else if (what === 'measurements') out = measRows(s, true) || { note: 'no tape measurements logged' };
  else out = { error: 'unknown "what"' };
  const j = JSON.stringify(out); return j.length > MAX_DETAIL_CHARS ? j.slice(0, MAX_DETAIL_CHARS) + '…(truncated)' : j;
}
const SYSTEM = `You are Forge Coach, a friendly, precise personal-training coach inside a gym app. The user is a gym beginner whose first goal is gradual fat loss, then building muscle.
Rules: be concise and practical — usually under 150 words, short paragraphs or bullets; go longer only when asked for a plan, a walkthrough or more detail. Base advice on USER DATA (their real tracked data). Never give medical diagnoses; for pain, dizziness, chest symptoms or injuries tell them to stop and see a doctor/physio. Keep progressions conservative (beginner: add weight only after hitting the top of the rep range on all sets). Never recommend crash diets: calories must stay above 1200 (women) / 1500 (men) and weekly loss ≤ 1% bodyweight. Prefer machines and dumbbells for a beginner unless the data says otherwise. Only suggest exercises whose ids appear in lib or alts. When you recommend concrete changes to the plan, call propose_changes (the user must approve before anything changes) AND explain briefly in text. If the user just asks a question, answer without that tool.
More data: if USER DATA lacks what the question needs (set-by-set or older workouts, one exercise's full history, food diary or daily logs beyond the last days, every weigh-in or tape measurement) and get_details is available, call get_details first, then answer. Don't call it when the summary is enough.
Memory: when the user states a lasting personal fact that is not already in USER DATA (an injury or pain, foods they avoid or dislike, schedule or time limits, equipment they lack, a goal), call save_memory with short third-person facts. Only facts they said themselves, never your own advice. Write your full text answer FIRST; propose_changes and save_memory go at the very end of your reply.
USER DATA keys (compact JSON; absent = not logged): today; wk = plan week; phase (cut = fat loss, build = muscle); units (show weights in these units); mem = facts the user told you earlier — always respect them; p = profile (kg = current weight, cm, startKg, goalKg, exp = experience, liftDaysWk, on = lifting weekdays, at = usual training time, equip, injuries, activity); tg = daily targets (kcal, prot = protein g, steps, calAdj = calorie adjustment); sit = situation (daysSinceLift, workouts7d, weightTrend review, plateaus, prs7d [date, exercise], readiness [date, sleep, soreness, energy] on 0-2 where 0 = poor/very sore and 2 = good, readyToday, recovery); n14 = last-14-day nutrition averages (logged = days logged, protHitDays, diaryDays); wt = weight (wk = [week ending, avg kg, trend kg], mo = [month, avg kg] for older months, last = latest weigh-ins [date, kg]); meas = tape measurements (cols + rows); days = daily logs [date, kcal, protein g, steps, water L, sleep h]; foods = food diary for today and yesterday; totals = workouts so far, perWk, streak; recent = latest workouts [date, name, minutes, [[exercise id, working sets as kg×reps, feel]], PRs]; pb = best sets [exercise id, set, estimated 1RM kg, date]; plan = sessions {key: {n = name, x = exercises in order as id/role, index 0 first; role c = compound, i = isolation, core}}; sched = Monday..Sunday (session key, cardio or rest); lib = allowed exercise ids by movement pattern (ids are descriptive); ex = the exercise asked about (inPlan = session#index/role, rx = this week's target sets×reps), hist = its recent sessions, alts = allowed alternatives.`;
const EPH = { type: 'ephemeral' };
const TOOL = {
  name: 'propose_changes', description: 'Propose concrete edits to the user\'s plan for them to approve.',
  input_schema: { type: 'object', required: ['summary', 'changes'], properties: {
    summary: { type: 'string', description: 'One or two sentences describing the proposal.' },
    changes: { type: 'array', maxItems: 8, items: { type: 'object', required: ['op'], properties: {
      op: { type: 'string', enum: ['swap_exercise', 'add_exercise', 'remove_exercise', 'calorie_adjust'] },
      session: { type: 'string', description: 'Session key from plan, e.g. A' }, index: { type: 'integer', description: 'Exercise index within the session (0 = first)' },
      exerciseId: { type: 'string' }, role: { type: 'string', enum: ['c', 'i', 'core'] }, kcal: { type: 'integer', description: 'Change to the calorie adjustment in kcal (−300..300)' }, why: { type: 'string' } } } } } },
};
const MEM_TOOL = {
  name: 'save_memory', strict: true,
  description: 'Remember lasting facts the user stated about themselves (injuries/pain, food preferences or intolerances, schedule constraints, equipment, goals) for future chats. Call at most once per reply, after your text.',
  input_schema: { type: 'object', additionalProperties: false, required: ['facts'], properties: { facts: { type: 'array', description: 'Short third-person facts, max ~15 words each, e.g. "Left knee hurts on deep squats".', items: { type: 'string' } } } },
};
const DETAIL_TOOL = {
  name: 'get_details',
  description: "Look up more of the user's tracked data when USER DATA is not enough. what: workouts (latest N with every working set), exercise (one exercise's full history; give its id), days (daily kcal/protein/steps/water/sleep for N days), food (food diary entries for N days), weights (every weigh-in with trend), measurements (all tape measurements).",
  input_schema: { type: 'object', additionalProperties: false, required: ['what'], properties: { what: { type: 'string', enum: ['workouts', 'exercise', 'days', 'food', 'weights', 'measurements'] }, exercise: { type: 'string', description: 'Exercise id (what = exercise)' }, days: { type: 'integer', description: 'How many recent workouts (default 10) or days (days: 30, food: 7)' } } },
};
export function validate(changes) {
  const s = getState(), ok = [], bad = [];
  for (const c of changes || []) {
    const sess = s.plan.sessions[c.session];
    if (c.op === 'calorie_adjust') { const k = Math.round(+c.kcal); if (isFinite(k) && Math.abs(k) <= 300 && Math.abs(s.calAdjust + k) <= 400) ok.push({ ...c, kcal: k }); else bad.push(c); continue; }
    const ex = EX[c.exerciseId];
    if (c.op === 'remove_exercise') { if (sess && sess.items[c.index] && sess.items.length > 3) ok.push(c); else bad.push(c); continue; }
    if (!ex || !allowed(ex, s.profile, s.plan.phase) || !sess) { bad.push(c); continue; }
    if (c.op === 'swap_exercise') { if (sess.items[c.index] && !sess.items.some((x, i) => x.id === ex.id && i !== c.index)) ok.push(c); else bad.push(c); }
    else if (c.op === 'add_exercise') { if (sess.items.length < 8 && !sess.items.some(x => x.id === ex.id)) ok.push({ ...c, role: c.role || (ex.pattern === 'core' ? 'core' : 'i') }); else bad.push(c); }
    else bad.push(c);
  }
  return { ok, bad };
}
export function describe(c) {
  const s = getState(), sess = s.plan.sessions[c.session];
  if (c.op === 'calorie_adjust') return `${c.kcal > 0 ? 'Add' : 'Cut'} ${Math.abs(c.kcal)} kcal/day`;
  if (c.op === 'swap_exercise') return `${sess.name}: swap ${EX[sess.items[c.index].id].name} → ${EX[c.exerciseId].name}`;
  if (c.op === 'add_exercise') return `${sess.name}: add ${EX[c.exerciseId].name}`;
  if (c.op === 'remove_exercise') return `${sess.name}: remove ${EX[sess.items[c.index].id].name}`;
  return c.op;
}
export function apply(changes) {
  mutate(s => {
    // removals/swaps by index first (descending index so indices stay valid), then adds
    const rm = changes.filter(c => c.op === 'remove_exercise').sort((a, b) => b.index - a.index);
    changes.filter(c => c.op === 'swap_exercise').forEach(c => { const it = s.plan.sessions[c.session].items[c.index]; if (it) s.plan.sessions[c.session].items[c.index] = { id: c.exerciseId, role: it.role }; });
    rm.forEach(c => s.plan.sessions[c.session].items.splice(c.index, 1));
    changes.filter(c => c.op === 'add_exercise').forEach(c => s.plan.sessions[c.session].items.push({ id: c.exerciseId, role: c.role }));
    changes.filter(c => c.op === 'calorie_adjust').forEach(c => { s.calAdjust += c.kcal; });
  });
}

// ---------------- transport: errors, retries, timeouts, streaming ----------------
const API = 'https://api.anthropic.com/v1/messages';
export class AIError extends Error { constructor(code, detail = '') { super(code); this.code = code; this.detail = String(detail || '').slice(0, 200); } }
// User-facing text for every failure mode. Never includes the key.
export function errText(e) {
  const c = e?.code || String(e?.message || e);
  return ({
    no_key: 'AI is off — add your Anthropic API key in Settings › AI Coach.',
    offline: "You're offline. The AI coach needs internet — everything else in Forge works offline.",
    network: "Couldn't reach Anthropic — check your connection and try again.",
    timeout: 'Claude took too long to answer. Try again in a moment.',
    bad_key: 'Your API key was rejected. Check or replace it in Settings › AI Coach.',
    forbidden: "This API key isn't allowed to use that model. Try another model in Settings › AI Coach.",
    rate: 'Too many requests (or your monthly spend limit was reached). Wait a minute and try again.',
    overloaded: "Anthropic's servers are busy right now. Try again in a minute.",
    server: 'Anthropic had a temporary problem. Try again in a minute.',
    refusal: "The coach can't help with that one. Try rephrasing, or ask about training, food or recovery.",
    bad_request: 'The request was refused' + (e?.detail ? ': ' + e.detail : '.'),
    aborted: 'Stopped.',
  })[c] || 'Something went wrong (' + String(c).slice(0, 80) + ').';
}
const RETRY = new Set(['rate', 'overloaded', 'server', 'timeout']);
// Tests may set window.__forgeAIDelay (a multiplier) to shorten waits/timeouts.
const D = ms => ms * (typeof window !== 'undefined' && window.__forgeAIDelay != null ? window.__forgeAIDelay : 1);
const wait = (ms, signal) => new Promise((res, rej) => { const t = setTimeout(res, ms); signal?.addEventListener('abort', () => { clearTimeout(t); rej(new AIError('aborted')); }, { once: true }); });
const statusCode = r => r === 401 ? 'bad_key' : r === 403 ? 'forbidden' : r === 429 ? 'rate' : r === 529 ? 'overloaded' : r >= 500 ? 'server' : 'bad_request';
const errType = t => t === 'overloaded_error' ? 'overloaded' : t === 'rate_limit_error' ? 'rate' : t === 'authentication_error' ? 'bad_key' : t === 'permission_error' ? 'forbidden' : t === 'invalid_request_error' ? 'bad_request' : 'server';
const offline = () => typeof navigator !== 'undefined' && navigator.onLine === false;

// One streamed Messages call with connect + idle timeouts, user abort (opts.signal), live text callback (opts.onText) and
// retry notice (opts.onRetry). Automatic retries (max 2) only where they cannot double the bill: HTTP 429/529/5xx and
// connect timeouts (nothing processed), or an overloaded/server error event before the model produced any content. Never
// after content started, and never on an idle timeout once the stream is open (the request may still be running and
// billed) — the user gets "Try again" instead. Responses that produced content (also stopped or failed ones) are added
// to the local usage counter under opts.kind.
// Returns { content, stop_reason, usage, text }. Errors are AIError; after text started they carry .partial.
export async function stream(body, { signal, onText, onRetry, retries = 2, connectMs = 45000, idleMs = 30000, kind = 'other' } = {}) {
  const key = getState().settings.aiKey; if (!key) throw new AIError('no_key');
  for (let attempt = 0; ; attempt++) {
    if (signal?.aborted) throw new AIError('aborted');
    if (offline()) throw new AIError('offline');
    const ctrl = new AbortController(); let why = null, timer = null;
    const arm = ms => { clearTimeout(timer); timer = setTimeout(() => { why = 'timeout'; ctrl.abort(); }, D(ms)); };
    const onAbort = () => { why = 'aborted'; ctrl.abort(); }; signal?.addEventListener('abort', onAbort, { once: true });
    const msg = { content: [], stop_reason: null, usage: {} }; let text = '', retryAfter = 0, started = false, made = false;
    try {
      arm(connectMs);
      let r;
      try { r = await fetch(API, { method: 'POST', signal: ctrl.signal, headers: { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' }, body: JSON.stringify({ ...body, stream: true }) }); }
      catch (e) { throw new AIError(why || (offline() ? 'offline' : 'network')); }
      if (!r.ok) {
        let detail = ''; try { detail = (await r.json())?.error?.message || ''; } catch (e) {}
        retryAfter = Math.min(20, +(r.headers.get('retry-after') || 0) || 0) * 1000;
        throw new AIError(statusCode(r.status), detail);
      }
      arm(idleMs);
      const rd = r.body.getReader(), dec = new TextDecoder(); let buf = '';
      const handle = raw => {
        const data = raw.split(/\r?\n/).filter(l => l.startsWith('data:')).map(l => l.slice(5).replace(/^ /, '')).join('\n');
        if (!data || data === '[DONE]') return;
        let ev; try { ev = JSON.parse(data); } catch (e) { return; }
        if (ev.type === 'message_start') { started = true; Object.assign(msg.usage, ev.message?.usage || {}); }
        else if (ev.type === 'content_block_start') { made = true; const b = { ...ev.content_block }; if (b.type === 'tool_use') { b._j = ''; b.input = {}; } if (b.type === 'text') b.text = b.text || ''; if (b.type === 'thinking') b.thinking = b.thinking || ''; msg.content[ev.index] = b; }
        else if (ev.type === 'content_block_delta') {
          const b = msg.content[ev.index], d = ev.delta || {}; if (!b) return;
          if (d.type === 'text_delta') { b.text += d.text; text += d.text; onText?.(text); }
          else if (d.type === 'input_json_delta') b._j += d.partial_json || '';
          else if (d.type === 'thinking_delta') b.thinking += d.thinking || '';
          else if (d.type === 'signature_delta') b.signature = (b.signature || '') + (d.signature || '');
        } else if (ev.type === 'content_block_stop') { const b = msg.content[ev.index]; if (b?.type === 'tool_use') { try { b.input = b._j ? JSON.parse(b._j) : {}; } catch (e) { b.input = null; } delete b._j; } }
        else if (ev.type === 'message_delta') { if (ev.delta?.stop_reason) msg.stop_reason = ev.delta.stop_reason; Object.assign(msg.usage, ev.usage || {}); }
        else if (ev.type === 'error') throw new AIError(errType(ev.error?.type), ev.error?.message);
      };
      for (;;) {
        let chunk; try { chunk = await rd.read(); } catch (e) { throw new AIError(why || 'network'); }
        if (chunk.done) break;
        arm(idleMs);
        buf += dec.decode(chunk.value, { stream: true });
        let m; while ((m = /\r?\n\r?\n/.exec(buf))) { const raw = buf.slice(0, m.index); buf = buf.slice(m.index + m[0].length); handle(raw); }
      }
      if (buf.trim()) handle(buf);
      if (why) throw new AIError(why);
      if (!msg.stop_reason) throw new AIError('network', 'the answer was cut off');
      msg.content = msg.content.filter(Boolean); msg.text = text;
      record(body.model, msg.usage, kind);
      return msg;
    } catch (e0) {
      const e = e0 instanceof AIError ? e0 : new AIError(why || 'network');
      if (why === 'aborted' || e.code === 'aborted') { const a = new AIError('aborted'); a.partial = text; record(body.model, msg.usage, kind); throw a; }
      if (made) record(body.model, msg.usage, kind);
      if (!made && RETRY.has(e.code) && !(started && e.code === 'timeout') && attempt < retries) {
        const delay = retryAfter || Math.round((attempt ? 4000 : 1500) * (0.8 + Math.random() * 0.4));
        onRetry?.(e.code, delay, attempt + 1);
        await wait(D(delay), signal);
        continue;
      }
      e.partial = text; throw e;
    } finally { clearTimeout(timer); signal?.removeEventListener('abort', onAbort); }
  }
}

// ---------------- usage counter & cost estimates ----------------
export function costOf(model, u = {}) {
  const P = PRICES[model] || PRICES[MODELS[0][0]];
  return ((u.input_tokens || 0) * P.i + (u.cache_read_input_tokens || 0) * P.cr + (u.cache_creation_input_tokens || 0) * P.cw + (u.output_tokens || 0) * P.o) / 1e6;
}
// Fed only from the `usage` Anthropic returns with each response; kept on this device (s.aiUsage), per calendar month.
function record(model, u, kind = 'other') {
  if (!u || !(u.input_tokens || u.output_tokens || u.cache_read_input_tokens || u.cache_creation_input_tokens)) return;
  const usd = costOf(model, u), tin = u.input_tokens || 0, cr = u.cache_read_input_tokens || 0, cw = u.cache_creation_input_tokens || 0, out = u.output_tokens || 0, m = C.dayKey().slice(0, 7);
  mutate(s => {
    const a = s.aiUsage = s.aiUsage || { calls: 0, usd: 0 }; a.calls++; a.usd = +(a.usd + usd).toFixed(6);
    a.last = { usd: +usd.toFixed(6), in: tin, cr, cw, out, model, kind, t: Date.now() };
    if (!a.mon || a.mon.m !== m) { if (a.mon) a.prev = { m: a.mon.m, calls: a.mon.calls, usd: a.mon.usd, tok: a.mon.in + a.mon.cr + a.mon.cw + a.mon.out }; a.mon = { m, calls: 0, usd: 0, in: 0, cr: 0, cw: 0, out: 0, by: {} }; }
    const M = a.mon; M.calls++; M.usd = +(M.usd + usd).toFixed(6); M.in += tin; M.cr += cr; M.cw += cw; M.out += out;
    const k = M.by[kind] = M.by[kind] || { n: 0, usd: 0, tok: 0 }; k.n++; k.usd = +(k.usd + usd).toFixed(6); k.tok += tin + cr + cw + out;
  });
}
export function resetUsage() { mutate(s => { s.aiUsage = { calls: 0, usd: 0, since: C.dayKey() }; }); }
const tokOf = x => Math.ceil((typeof x === 'string' ? x : JSON.stringify(x)).length / 3.5); // rough chars → tokens
const sysTok = b => tokOf(b.tools || []) + tokOf(typeof b.system === 'string' ? b.system : (b.system || []).map(x => x.text).join(''));
// Typical output per call incl. low-effort thinking. These are ESTIMATES (the app cannot know them before a real call).
export const OUT_EST = { chat: 350, describe: 500, snap: 350, plan: 2200, review: 450 };
export const PHOTO_TOK = 588; // a 784×588 photo: ceil(784/28)·ceil(588/28) = 28·21 image tokens
const SAMPLE_MEAL = 'for dinner I had a 6 oz steak with a baked potato with butter and a side salad';
// Per-feature cost from the request bodies the app would really send right now (same builders), at list prices.
export function estimates(s = getState()) {
  if (!s.plan || !s.profile) return null;
  const model = modelOf(s), em = estModelOf(s), P = PRICES[model], PE = PRICES[em], q = 25;
  const cb = chatBody(s, [{ role: 'user', content: [{ type: 'text', text: 'Is my weight loss on track?' }] }], 'chat'), pre = sysTok(cb), o = OUT_EST;
  const chatFirst = (pre * P.cw + q * P.i + o.chat * P.o) / 1e6;
  const chatNext = (pre * P.cr + (q + o.chat) * P.cw + o.chat * P.o) / 1e6; // earlier turns re-read from cache, last turn written
  const db = describeBody(s, 'What I ate: ' + SAMPLE_MEAL, describeFoods(s, SAMPLE_MEAL)), dIn = sysTok(db) + tokOf(db.messages);
  const describe = (dIn * PE.i + o.describe * PE.o) / 1e6;
  const sIn = sysTok(snapBody(s, '')) + PHOTO_TOK + 10, snap = (sIn * PE.i + o.snap * PE.o) / 1e6;
  const pIn = sysTok(planBody(s, [{ role: 'user', content: 'Build my complete weekly plan.' }])), plan = (pIn * P.cw + 15 * P.i + o.plan * P.o) / 1e6;
  return { model, em, ctxTok: pre, chatFirst, chatNext, describe, describeTok: dIn, snap, snapTok: sIn, plan, planTok: pIn, month: 30 * chatFirst + 90 * describe + 30 * snap };
}
export const snapEstimate = () => estimates()?.snap || 0;
export const describeEstimate = () => estimates()?.describe || 0;
export const chatEstimate = (s = getState()) => { const e = estimates(s); return e && { model: e.model, ctxTokens: e.ctxTok, first: e.chatFirst, next: e.chatNext }; };
export const cents = usd => { const c = usd * 100; return c >= 10 ? Math.round(c) + '¢' : c >= 1 ? c.toFixed(1).replace(/\.0$/, '') + '¢' : c >= 0.01 ? (+c.toFixed(2)) + '¢' : '<0.01¢'; };
export const usd = v => (v >= 1 ? '$' + v.toFixed(2) : cents(v));

// ---------------- coach chat (streamed, cached) ----------------
// History → API messages. Only the current chat session is replayed: turns from the last 3 hours, at most 8, text only
// (failed turns skipped, proposals/tool payloads never replayed, older assistant replies shortened). Lasting facts from
// older chats live in coach memory instead. Consecutive same-role turns are merged; user first and last.
const WIN = 3 * 3600e3, KEEP = 8, LONG = 1200;
function apiMessages(hist, now = Date.now()) {
  const L = hist.filter(m => !m.err && (m.text || '').trim()); let lu = -1; L.forEach((m, i) => { if (m.role === 'user') lu = i; });
  if (lu < 0) return [];
  const sel = L.slice(0, lu + 1).filter((m, i) => i === lu || (m.t && now - m.t <= WIN)).slice(-KEEP), out = [];
  sel.forEach(m => {
    const role = m.role === 'user' ? 'user' : 'assistant', last = out[out.length - 1];
    if (last && last.role === role) last.text += '\n\n' + m.text; else out.push({ role, text: m.text });
  });
  while (out.length && out[0].role !== 'user') out.shift();
  let la = -1; out.forEach((m, i) => { if (m.role === 'assistant') la = i; });
  return out.map((m, i) => {
    const text = m.role === 'assistant' && i !== la && m.text.length > LONG ? m.text.slice(0, LONG) + ' …' : m.text;
    return { role: m.role, content: i === out.length - 1 ? [{ type: 'text', text, cache_control: EPH }] : text };
  });
}
// Prompt caching (5-minute TTL), 3 of the 4 allowed breakpoints, all on byte-stable content:
//  1. tools + instructions (identical for every coach call),  2. + the user-data block (identical within a chat session),
//  3. the latest user turn, so a follow-up or a get_details round re-reads everything before it at the cache-read price
//     (10% of input on Haiku 5.5, 5% on Sonnet/Opus 5.5). Every prefix is above the 512-token minimum of these models.
// Nothing time-varying (clock time, random ids) sits before a breakpoint; the date inside USER DATA changes once a day.
const MAXTOK = { chat: 1500, review: 1500, explain: 1000 };
function coachTools(s, kind) { const t = [TOOL]; if (s.settings.aiMemOff !== true) t.push(MEM_TOOL); if (kind !== 'review' && s.settings.aiFull !== false) t.push(DETAIL_TOOL); return t; }
// The automatic weekly review is a one-shot call (no follow-up, no lookups), so it carries no breakpoint: a cache write
// costs 1.25× input and would never be read.
function chatBody(s, messages, kind = 'chat', exId = null) {
  const cc = kind === 'review' ? {} : { cache_control: EPH };
  if (kind === 'review') messages = messages.map(m => (Array.isArray(m.content) ? { ...m, content: m.content.map(({ cache_control, ...b }) => b) } : m));
  return {
    model: modelOf(s), max_tokens: MAXTOK[kind] || 1500, output_config: { effort: 'low' },
    system: [{ type: 'text', text: SYSTEM, ...cc }, { type: 'text', text: 'USER DATA (JSON):\n' + contextText(s, kind, exId), ...cc }],
    tools: coachTools(s, kind), messages,
  };
}
const replayable = content => content.filter(b => b.type !== 'text' || b.text);
// opts.kind: 'chat' | 'explain' (opts.ex = exercise id) | 'review'. Returns { text, proposal, memory: [saved facts], cut }
export async function chat(hist, opts = {}) {
  const s = getState(); if (!s.settings.aiKey) throw new AIError('no_key');
  const kind = opts.kind || 'chat', messages = apiMessages(hist); if (!messages.length) throw new AIError('bad_request', 'empty question');
  const body = chatBody(s, messages, kind, opts.ex);
  let convo = body.messages, text = '', tools = [], msg = null, looked = 0;
  // At most 3 requests: the answer, plus up to two rounds that answer get_details (or finish a tool-only reply).
  for (let round = 0; round < 3; round++) {
    const pre = text ? text + '\n\n' : '';
    msg = await stream({ ...body, messages: convo }, { ...opts, kind, onText: opts.onText && (t => opts.onText(pre + t)) });
    const t = msg.text.trim(); if (t) text = pre + t;
    const tu = msg.content.filter(b => b.type === 'tool_use'); tools.push(...tu);
    const wantsData = tu.some(b => b.name === 'get_details');
    if (msg.stop_reason !== 'tool_use' || !tu.length || (!wantsData && text) || round === 2) break;
    convo = [...convo, { role: 'assistant', content: replayable(msg.content) }, { role: 'user', content: tu.map(b => ({ type: 'tool_result', tool_use_id: b.id, content: b.name === 'get_details' ? (looked++ < 2 ? details(getState(), b.input || {}) : 'No more lookups for this question; answer with what you have.') : b.name === 'save_memory' ? 'Saved.' : 'Shown to the user for approval.' })) }];
  }
  if (msg.stop_reason === 'refusal' && !text) throw new AIError('refusal');
  const prop = [...tools].reverse().find(b => b.name === 'propose_changes'), memT = tools.find(b => b.name === 'save_memory');
  let proposal = null;
  if (prop?.input) { const v = validate(prop.input.changes); proposal = { summary: String(prop.input.summary || ''), changes: v.ok, rejected: v.bad.length }; if (!proposal.changes.length) proposal = null; }
  const memory = memT?.input && s.settings.aiMemOff !== true ? remember(memT.input.facts, 'chat') : [];
  return { text: text || (proposal ? proposal.summary : memory.length ? 'Noted — I\'ll remember that.' : '…'), proposal, memory, cut: msg.stop_reason === 'max_tokens' };
}
// non-UI helper (weekly auto review)
export const ask = (hist, opts) => chat(hist, opts);

// ---------------- coach memory (stored only on this device, s.aiMemory) ----------------
const MEM_MAX = 30, nrm = t => String(t || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
export function remember(facts, src = 'chat') {
  const added = [];
  mutate(s => {
    const L = s.aiMemory = Array.isArray(s.aiMemory) ? s.aiMemory : [];
    (Array.isArray(facts) ? facts : []).slice(0, 5).forEach(f => {
      const t = String(f || '').replace(/\s+/g, ' ').trim().slice(0, 200); if (t.length < 3) return;
      if (L.some(m => nrm(m.t) === nrm(t))) return;
      const m = { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 5), t, d: C.dayKey(), src };
      L.push(m); added.push(m);
    });
    while (L.length > MEM_MAX) L.shift();
  });
  return added;
}
export function forget(id) { mutate(s => { s.aiMemory = (s.aiMemory || []).filter(m => m.id !== id); }); }
export function editMemory(id, t) { t = String(t || '').replace(/\s+/g, ' ').trim().slice(0, 200); if (!t) return forget(id); mutate(s => { const m = (s.aiMemory || []).find(x => x.id === id); if (m) { m.t = t; m.src = 'you'; } }); }

// ---------------- snap your meal (photo → estimated items) ----------------
// The photo is downscaled on the device and sent once inside this request; Forge never stores it.
const MEAL_TOOL = {
  name: 'log_meal_estimate', strict: true,
  description: 'Report the foods visible in the meal photo with estimated portions and macros.',
  input_schema: { type: 'object', additionalProperties: false, required: ['isFood', 'items', 'note'], properties: {
    isFood: { type: 'boolean', description: 'false if the photo shows no food or drink' },
    note: { type: 'string', description: 'One short sentence for the user about what was hard to judge (hidden oil, sauce, portion depth). Empty string if nothing to add.' },
    items: { type: 'array', description: 'One entry per distinct food/drink, at most 8.', items: { type: 'object', additionalProperties: false, required: ['name', 'grams', 'kcal', 'protein', 'carbs', 'fat', 'confidence'], properties: {
      name: { type: 'string', description: 'Short plain name, e.g. "Grilled chicken breast"' },
      grams: { type: 'number', description: 'Estimated edible weight in grams (ml for drinks)' },
      kcal: { type: 'number' }, protein: { type: 'number' }, carbs: { type: 'number' }, fat: { type: 'number' },
      confidence: { type: 'string', enum: ['low', 'medium', 'high'] },
    } } },
  } },
};
const MEAL_SYSTEM = `You estimate food from a meal photo for a calorie diary. Identify each distinct food or drink, estimate its edible weight in grams (use plate, cutlery and hands for scale; list visible cooking oil, sauce or dressing as separate items when significant) and its calories, protein, carbs and fat for that weight. Use typical home/restaurant values and do not under-estimate. Name plain foods plainly ("White rice", "Fried egg") so they can be matched to the food list. Confidence: high = clearly visible, standard portion; medium = some guessing; low = hidden, mixed or unclear. Always answer by calling log_meal_estimate (no other text). If the photo shows no food, call it with isFood false and no items.`;
// One-shot call: no cache breakpoint (a 5-minute cache write costs 1.25× and photos are minutes-to-hours apart), no food
// list (foods are matched to the database on the phone by name afterwards), photo ≤ 784 px (≈ 588 image tokens).
export function snapBody(s, dataB64) {
  return {
    model: estModelOf(s), max_tokens: 1100, output_config: { effort: 'low' },
    system: MEAL_SYSTEM, tools: [MEAL_TOOL], tool_choice: { type: 'auto' },
    messages: [{ role: 'user', content: [{ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: dataB64 } }, { type: 'text', text: 'Estimate this meal (grams).' }] }],
  };
}
// Identical estimate requests within 10 minutes (double tap, back and "Estimate" again) reuse the first answer.
const memo = new Map();
export const forgetEstimates = () => memo.clear();
function once(body, run) {
  const k = JSON.stringify(body); let h = 2166136261; for (let i = 0; i < k.length; i++) h = Math.imul(h ^ k.charCodeAt(i), 16777619);
  const key = (h >>> 0) + ':' + k.length, hit = memo.get(key), now = Date.now();
  if (hit && now - hit.t < 600e3) return hit.p;
  for (const [x, v] of memo) if (now - v.t >= 600e3) memo.delete(x);
  const p = run(); memo.set(key, { p, t: now }); p.catch(() => memo.delete(key));
  return p;
}
export async function snapMeal(dataB64, { signal, onRetry } = {}) {
  const s = getState(); if (!s.settings.aiKey) throw new AIError('no_key');
  const body = snapBody(s, dataB64);
  const msg = await once(body, () => stream(body, { signal, onRetry, connectMs: 60000, idleMs: 45000, kind: 'snap' }));
  if (msg.stop_reason === 'refusal') throw new AIError('refusal');
  const tu = msg.content.find(b => b.type === 'tool_use' && b.name === 'log_meal_estimate');
  if (!tu?.input) throw new AIError('bad_request', msg.stop_reason === 'max_tokens' ? 'the estimate was cut off — try a photo with fewer foods' : 'no estimate came back — try another photo');
  const inp = tu.input, num = (v, mx) => (Number.isFinite(+v) && +v >= 0 ? Math.min(mx, +v) : 0);
  const items = (Array.isArray(inp.items) ? inp.items : []).slice(0, 8).map(x => ({ name: String(x?.name || 'Food').slice(0, 60), dbId: String(x?.dbId || ''), grams: num(x?.grams, 3000), kcal: num(x?.kcal, 5000), protein: num(x?.protein, 400), carbs: num(x?.carbs, 800), fat: num(x?.fat, 400), confidence: ['low', 'medium', 'high'].includes(x?.confidence) ? x.confidence : 'low' })).filter(x => x.grams > 0 || x.kcal > 0);
  return { isFood: inp.isFood !== false && items.length > 0, items, note: String(inp.note || '').slice(0, 200) };
}

// ---------------- describe your meal (plain words → estimated items) ----------------
// Only the typed description (and, for a correction, the previous estimate) is sent; nothing else about the user.
const DESC_TOOL = {
  name: 'log_described_meal', strict: true,
  description: 'Report every food and drink in the description with estimated portions in grams and macros for that portion.',
  input_schema: { type: 'object', additionalProperties: false, required: ['items', 'assumptions', 'meal', 'note'], properties: {
    meal: { type: 'string', enum: ['breakfast', 'lunch', 'dinner', 'snack', 'unknown'], description: 'Meal named in the text, else "unknown"' },
    note: { type: 'string', description: 'One short sentence for the person (e.g. that restaurant values are approximate). Empty string if nothing to add.' },
    assumptions: { type: 'array', description: 'Short phrases (max ~10 words) the person can check, e.g. "1 tbsp butter on the potato". At most 6.', items: { type: 'string' } },
    items: { type: 'array', description: 'One entry per food or drink, at most 10.', items: { type: 'object', additionalProperties: false, required: ['name', 'dbId', 'grams', 'kcal', 'protein', 'carbs', 'fat', 'confidence', 'note'], properties: {
      name: { type: 'string', description: 'Short plain name incl. brand/restaurant when given, e.g. "Outback sirloin steak (6 oz)"' },
      dbId: { type: 'string', description: 'id from FOOD LIST only when it is the same plain food prepared the same way, else ""' },
      grams: { type: 'number', description: 'Portion weight in grams (ml for drinks)' },
      kcal: { type: 'number' }, protein: { type: 'number' }, carbs: { type: 'number' }, fat: { type: 'number' },
      confidence: { type: 'string', enum: ['low', 'medium', 'high'] },
      note: { type: 'string', description: 'Very short basis or caveat for this item, or ""' },
    } } },
  } },
};
const DESC_SYSTEM = `You turn a person's plain-words description of what they ate into calorie-diary items. They are a beginner tracking food to lose fat; realistic numbers help them more than flattering ones.
1. Items: list every food and drink mentioned. Add-ons the person names (butter, oil, dressing, sauce, mayo, cheese, sour cream, sugar or milk in a drink) are separate items. A composed dish (Caesar salad, burrito, pad thai, sandwich) is ONE item that includes its usual parts (dressing, croutons, cheese, cooking oil); say what you included in assumptions. If the person excludes something ("no croutons", "dressing on the side, didn't use it") leave it out. Never invent foods they did not mention.
2. Portions → grams as eaten (ml for drinks): 1 oz = 28.35 g, 1 lb = 453.6 g, 1 cup ≈ 240 ml (solids by density: cooked rice ≈ 160 g, cooked pasta ≈ 140 g), 1 tbsp butter ≈ 14 g, 1 tbsp oil ≈ 13.5 g, 1 tbsp dressing ≈ 15 g, 1 slice bread ≈ 30–40 g, 1 chicken wing ≈ 30–35 g edible meat and skin, a handful of nuts ≈ 28 g, half a plate of rice or pasta ≈ 180 g, a medium baked potato ≈ 175–200 g. Count words ("one", "a couple", "a few" = 3). Size words (small/large) scale the typical portion. With no amount, use one typical adult portion (a restaurant portion for restaurant food). Menu weights for steaks and burgers are raw weights: keep the stated weight as grams so the person recognises it, but give macros for the cooked, as-served portion and say "menu (raw) weight" in that item's note.
3. Restaurants and brands (Outback, McDonald's, Chipotle, Starbucks, Subway, etc.): use the chain's typical published nutrition for that item and size when you know it, otherwise typical restaurant values. Restaurant food usually has more butter, oil and sauce than home cooking: do not under-estimate. Say in note that restaurant values are approximate.
4. Hidden calories: include cooking fat, basting butter and the dressing or sauce a dish normally comes with, and mention them in assumptions (e.g. "Caesar dressing ~2 tbsp + croutons").
5. Macros for the item's grams; kcal should be close to 4×protein + 4×carbs + 9×fat.
6. dbId: the FOOD LIST line (id|name|kcal per 100 g; candidates picked from the app's food database for these words) that is the same plain food prepared the same way (a boiled egg, a banana, white rice, a slice of white toast); "" for restaurant or branded items, mixed dishes or when the preparation differs.
7. confidence: high = clear food and amount; medium = typical portion assumed; low = vague, unusual or restaurant-specific.
8. assumptions: only real assumptions the person may want to correct, short, most important first.
9. A CORRECTION message comes with the previous estimate (possibly edited by the person): apply the correction and return the full updated list, keeping the other items as they are.
If there is no food in the text, return no items and explain in note. Always answer only by calling log_described_meal.`;
// Food-list candidates for the words used (local search on the phone, ≤ 40 lines instead of all ~360).
export const describeFoods = (s, text, extra = '') => aiCandidates(s, text, extra);
// One-shot call: no cache breakpoint (see snapBody); only the typed words (+ the previous estimate for a correction).
export function describeBody(s, ask, foods) {
  return {
    model: estModelOf(s), max_tokens: 1400, output_config: { effort: 'low' },
    system: DESC_SYSTEM + '\n\nFOOD LIST:\n' + (foods.length ? foods.join('\n') : '(no close matches)'),
    tools: [DESC_TOOL], tool_choice: { type: 'auto' }, messages: [{ role: 'user', content: ask }],
  };
}
export async function describeMeal(text, { signal, onRetry, prev = null, fix = '' } = {}) {
  const s = getState(); if (!s.settings.aiKey) throw new AIError('no_key');
  const desc = String(text || '').trim().slice(0, 600); if (!desc) throw new AIError('bad_request', 'describe what you ate first');
  let ask = 'What I ate: ' + desc;
  const prevC = prev && fix ? prev.map(x => [x.name, x.grams, Math.round(x.kcal), x.protein, x.carbs, x.fat]) : null;
  if (prevC) ask += '\n\nPrevious estimate after my edits, as [name, grams, kcal, protein, carbs, fat]: ' + JSON.stringify(prevC).slice(0, 3000) + '\n\nCORRECTION: ' + String(fix).trim().slice(0, 300);
  const body = describeBody(s, ask, describeFoods(s, desc, prevC ? fix + ', ' + prev.map(x => x.name).join(', ') : ''));
  const msg = await once(body, () => stream(body, { signal, onRetry, connectMs: 45000, idleMs: 40000, kind: 'describe' }));
  if (msg.stop_reason === 'refusal') throw new AIError('refusal');
  const tu = msg.content.find(b => b.type === 'tool_use' && b.name === 'log_described_meal');
  if (!tu?.input) throw new AIError('bad_request', msg.stop_reason === 'max_tokens' ? 'the estimate was cut off — try fewer foods at once' : 'no estimate came back — try rephrasing');
  const inp = tu.input, num = (v, mx) => (Number.isFinite(+v) && +v >= 0 ? Math.min(mx, +v) : 0);
  const items = (Array.isArray(inp.items) ? inp.items : []).slice(0, 10).map(x => ({ name: String(x?.name || 'Food').slice(0, 60), dbId: String(x?.dbId || ''), grams: num(x?.grams, 3000), kcal: num(x?.kcal, 5000), protein: num(x?.protein, 400), carbs: num(x?.carbs, 800), fat: num(x?.fat, 400), confidence: ['low', 'medium', 'high'].includes(x?.confidence) ? x.confidence : 'low', note: String(x?.note || '').slice(0, 120) })).filter(x => x.grams > 0 || x.kcal > 0);
  const meal = { breakfast: 'b', lunch: 'l', dinner: 'd', snack: 's' }[inp.meal] || null;
  return { items, assumptions: (Array.isArray(inp.assumptions) ? inp.assumptions : []).map(a => String(a || '').trim().slice(0, 120)).filter(Boolean).slice(0, 6), meal, note: String(inp.note || '').slice(0, 200) };
}

// ---------------- AI-built plan (optional) ----------------
const PLAN_TOOL = {
  name: 'create_plan', description: 'Create the complete weekly training plan for this user.',
  input_schema: { type: 'object', required: ['rationale', 'sessions', 'schedule'], properties: {
    rationale: { type: 'string', description: '2-4 sentences explaining the plan to the user in plain language.' },
    sessions: { type: 'array', minItems: 2, maxItems: 6, items: { type: 'object', required: ['key', 'name', 'items'], properties: {
      key: { type: 'string', description: 'Single capital letter A-F' }, name: { type: 'string' },
      items: { type: 'array', minItems: 3, maxItems: 8, items: { type: 'object', required: ['id'], properties: {
        id: { type: 'string', description: 'Exact exercise id from allowedExercises' }, role: { type: 'string', enum: ['c', 'i', 'core'], description: 'c = compound, i = isolation/accessory, core' },
        sets: { type: 'integer' }, repsLo: { type: 'integer' }, repsHi: { type: 'integer' }, restSec: { type: 'integer' } } } } } } },
    schedule: { type: 'array', minItems: 7, maxItems: 7, description: 'Exactly 7 entries, Monday (day 1) to Sunday (day 7).', items: { type: 'object', required: ['day', 'type'], properties: {
      day: { type: 'integer', minimum: 1, maximum: 7 }, type: { type: 'string', enum: ['lift', 'cardio', 'rest'] }, session: { type: 'string', description: 'Session key when type is lift' } } } },
    cardioExerciseId: { type: 'string', description: 'Preferred cardio exercise id' },
  } },
};
const PLAN_SYSTEM = SYSTEM + `

NOW: design the user's COMPLETE weekly plan by calling create_plan (you must call it). Principles: beginner-friendly; first goal gradual fat loss (full-body or upper/lower, 2-4 lifting days matching p.liftDaysWk, machines/dumbbells first, 2-3 low-impact cardio days incl. incline walking/bike/elliptical when BMI is high), then muscle building when phase is 'build'. Balance push/pull/legs/core each week, one hip-hinge and one squat/leg-press pattern per lower session, no more than 8 exercises (≤ ~50 min) per session, rest days between hard days for the same muscles, exclude anything conflicting with injuries or mem, use ONLY ids in lib (lines id|name|equipment|pattern|muscle). Optional per-exercise sets/reps/rest only where it improves the plan (beginner defaults: weeks 1-2 are handled by the app). Respect p.liftDaysWk (lifting days) exactly, and when p.on is given put the lifting days on exactly those weekdays.`;
export function validatePlan(inp) {
  const s = getState(), errs = [];
  const sessions = {}; const arr = Array.isArray(inp?.sessions) ? inp.sessions : [];
  if (arr.length < 2 || arr.length > 6) errs.push('sessions must be 2-6');
  arr.forEach(se => {
    const key = String(se.key || '').toUpperCase().slice(0, 1);
    if (!/[A-F]/.test(key) || sessions[key]) { errs.push('bad/duplicate session key ' + se.key); return; }
    const used = new Set(), items = [];
    (se.items || []).forEach(it => {
      const ex = EX[it.id];
      if (!ex || !allowed(ex, s.profile, s.plan.phase)) { errs.push(`exercise ${it.id} is not allowed/available`); return; }
      if (used.has(it.id)) { errs.push(`${it.id} duplicated in session ${key}`); return; }
      used.add(it.id);
      const item = { id: it.id, role: ['c', 'i', 'core'].includes(it.role) ? it.role : (ex.pattern === 'core' ? 'core' : 'c') };
      const rx = {}; if (it.sets) rx.sets = it.sets; if (it.repsLo) rx.lo = it.repsLo; if (it.repsHi) rx.hi = it.repsHi; if (it.restSec) rx.rest = it.restSec;
      if (Object.keys(rx).length && ex.kind !== 'cardio') item.rx = rx;
      items.push(item);
    });
    if (items.length < 3 || items.length > 8) errs.push(`session ${key} needs 3-8 valid exercises (has ${items.length})`);
    sessions[key] = { key, name: String(se.name || 'Session ' + key).slice(0, 40), items, type: 'lift' };
  });
  const sched = Array.from({ length: 7 }, (_, i) => ({ dow: i, type: 'rest' }));
  (inp?.schedule || []).forEach(d => { const i = (+d.day) - 1; if (i < 0 || i > 6) return; if (d.type === 'lift') { const k = String(d.session || '').toUpperCase(); if (!sessions[k]) errs.push(`day ${d.day} references missing session ${d.session}`); else sched[i] = { dow: i, type: 'lift', session: k }; } else if (d.type === 'cardio') sched[i] = { dow: i, type: 'cardio' }; });
  const lifts = sched.filter(x => x.type === 'lift').length;
  if (lifts < 2 || lifts > 5) errs.push('lifting days must be 2-5');
  const wdp = s.profile.workDays || [];
  if (wdp.length >= 2 && sched.some((x, i) => (x.type === 'lift') !== wdp.includes(i))) errs.push('lifting days must be exactly the user\'s chosen weekdays (' + wdp.map(d => d + 1).join(',') + ', Monday=1)');
  if (lifts !== s.profile.days && Math.abs(lifts - s.profile.days) > 1) errs.push(`user wants ${s.profile.days} lifting days, plan has ${lifts}`);
  const used = new Set(sched.filter(x => x.type === 'lift').map(x => x.session)); Object.keys(sessions).forEach(k => { if (!used.has(k)) delete sessions[k]; });
  let cardio = EX[inp?.cardioExerciseId]; if (!cardio || cardio.kind !== 'cardio' || !allowed(cardio, s.profile, s.plan.phase)) cardio = null;
  return { ok: !errs.length, errs, sessions, sched, cardio: cardio?.id, rationale: String(inp?.rationale || '') };
}
export function snapshot(s) { s.planBackup = { plan: JSON.parse(JSON.stringify(s.plan)), calAdjust: s.calAdjust, at: Date.now() }; }
export function undoAI() { mutate(s => { if (!s.planBackup) return; s.plan = s.planBackup.plan; s.calAdjust = s.planBackup.calAdjust; s.planBackup = null; s.aiLog = []; }); }
export function applyPlan(v, why) {
  mutate(s => { snapshot(s); s.plan.sessions = v.sessions; s.plan.sched = v.sched; if (v.cardio) s.plan.cardio = v.cardio; s.plan.aiBuilt = true; s.aiLog = [...(s.aiLog || []), { d: C.dayKey(), summary: why || v.rationale.slice(0, 200), seen: false }].slice(-10); });
}
// Forced tool_choice is rejected by the newest Sonnet/Opus models, so create_plan is requested via the prompt (auto);
// a missing or invalid call is retried once (the cached instructions + data are then re-read at the cache price).
// Plan context = profile, targets, limits, memory, current plan, bests and the full allowed library — no daily logs.
function planBody(s, msgs) {
  return { model: modelOf(s), max_tokens: 6000, output_config: { effort: 'medium' }, system: [{ type: 'text', text: PLAN_SYSTEM }, { type: 'text', text: 'USER DATA (JSON):\n' + contextText(s, 'plan'), cache_control: EPH }], tools: [PLAN_TOOL], tool_choice: { type: 'auto' }, messages: msgs };
}
export async function buildPlan(extra = '', opts = {}) {
  const s = getState(); if (!s.settings.aiKey) throw new AIError('no_key');
  const ask0 = 'Build my complete weekly plan.' + (extra ? ' Extra wishes: ' + String(extra).slice(0, 300) : '');
  let msgs = [{ role: 'user', content: ask0 }], last = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    const j = await stream(planBody(s, msgs), { ...opts, idleMs: 60000, kind: 'plan' });
    const tu = j.content.find(b => b.type === 'tool_use' && b.name === 'create_plan');
    if (!tu) { msgs = [{ role: 'user', content: ask0 + ' Answer only by calling the create_plan tool.' }]; continue; }
    last = validatePlan(tu.input || {});
    if (last.ok) return last;
    msgs = [...msgs, { role: 'assistant', content: replayable(j.content) }, { role: 'user', content: [{ type: 'tool_result', tool_use_id: tu.id, is_error: true, content: 'Plan rejected: ' + last.errs.join('; ') + '. Call create_plan again with a corrected plan.' }] }];
  }
  throw new AIError('bad_request', last ? 'invalid plan: ' + last.errs.slice(0, 3).join('; ') : 'no plan came back');
}
export function describePlan(v) {
  const n = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  return v.sched.map((d, i) => `${n[i]}: ${d.type === 'lift' ? v.sessions[d.session].name + ' (' + v.sessions[d.session].items.length + ' exercises)' : d.type === 'cardio' ? 'Cardio' : 'Rest'}`);
}
// Weekly automatic review — only in "auto" mode, never at load without a reason. It runs at most once per plan week and
// at least 6 days apart, only when online, with ≥ 3 weigh-ins and at least one workout logged since the last review
// (nothing new → nothing to review → no call). It is marked done before the call, so a failure is not retried in a loop.
export function weeklyDue(s = getState(), today = C.dayKey()) {
  if (!s.settings.aiKey || s.settings.aiAuto !== 'auto' || !s.plan || offline()) return false;
  const wk = weekNumber(s.plan); if ((s.settings.aiLastWeek || 0) >= wk || s.weights.length < 3) return false;
  const lastD = s.settings.aiLastAuto || null; if (lastD && C.diffDays(today, lastD) < 6) return false;
  return s.logs.some(l => l.d > (lastD || C.addDays(today, -8)));
}
export async function weeklyAuto() {
  const s = getState(); if (!weeklyDue(s)) return false;
  const wk = weekNumber(s.plan), today = C.dayKey();
  mutate(st => { st.settings.aiLastWeek = wk; st.settings.aiLastAuto = today; });
  try {
    const r = await ask([{ role: 'user', t: Date.now(), text: 'Weekly check-in: review my last week (weights, workouts, steps, nutrition logs) and, only if clearly warranted, propose small plan changes with propose_changes. Start your reply with one sentence summary.' }], { kind: 'review' });
    if (r.proposal?.changes?.length) { mutate(st => snapshot(st)); apply(r.proposal.changes); }
    mutate(st => { st.aiLog = [...(st.aiLog || []), { d: C.dayKey(), summary: r.text.slice(0, 280), changes: (r.proposal?.changes || []).map(describe), seen: false }].slice(-10); });
    return true;
  } catch (e) { return false; }
}
