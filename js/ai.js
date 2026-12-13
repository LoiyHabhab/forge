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
// tape measurements: all rows when sharing full history, otherwise only first + latest; nulls trimmed per column order
function measuresCtx(s, full) {
  const rows = compactMeasures(s); if (!rows.length) return {};
  const pick = full ? rows : rows.length > 1 ? [rows[0], rows[rows.length - 1]] : rows;
  return { measurementColumns: MEASURE_COLS, measurements: pick };
}

export const MODELS = [['claude-haiku-5-5', 'Haiku 5.5 (cheapest, default)'], ['claude-sonnet-5-5', 'Sonnet 5.5 (smarter, costs more)'], ['claude-opus-5-5', 'Opus 5.5 (deepest, most expensive)']];
// US$ per million tokens (Anthropic list prices, checked Dec 2026): input, output, cache read, 5-minute cache write.
// Haiku 5.5 prices apply to prompts ≤ 100K tokens; the context below is capped far under that.
export const PRICES = { 'claude-haiku-5-5': { i: 0.10, o: 0.50, cr: 0.01, cw: 0.125 }, 'claude-sonnet-5-5': { i: 2, o: 10, cr: 0.10, cw: 2.5 }, 'claude-opus-5-5': { i: 4, o: 20, cr: 0.20, cw: 5 } };
export const hasKey = () => !!getState().settings.aiKey;
export const modelOf = s => (PRICES[s.settings.aiModel] ? s.settings.aiModel : MODELS[0][0]);

// ---------------- context (bounded) ----------------
const MAX_CTX_CHARS = 110000; // ≈ 30K tokens — keeps every call cheap
function stalls(s, today) {
  if (!s.plan) return [];
  const wk = weekNumber(s.plan, today); if (isDeload(wk)) return [];
  const seen = new Set(), out = [];
  Object.values(s.plan.sessions).forEach(ss => ss.items.forEach(it => {
    if (seen.has(it.id)) return; seen.add(it.id);
    try { const st = detectStall(s.logs, it.id, { today, prefs: s.exPrefs, rx: prescribe(it, wk, s.plan.phase, s.profile) }); if (st) out.push({ id: st.id, name: EX[st.id]?.name, sessionsWithoutNewBest: st.sessions, since: st.since, topWeightKg: st.bw ? undefined : st.topW }); } catch (e) { /* never let a flag break the chat */ }
  }));
  return out.slice(0, 6);
}
function nutrition(s, today) {
  const tg = C.stateTargets(s, latestWeight(s)), days = [...Array(14)].map((_, i) => s.daily[C.addDays(today, -i - 1)]).filter(d => d && (d.kcal || d.protein));
  if (!days.length) return { daysLogged14: 0 };
  const avg = k => Math.round(days.reduce((a, d) => a + (+d[k] || 0), 0) / days.length);
  return { daysLogged14: days.length, avgKcal: avg('kcal'), avgProtein: avg('protein'), kcalTarget: tg.kcal, proteinTarget: tg.protein, daysProteinHit: days.filter(d => d.protein >= tg.protein * 0.9).length, foodDiaryDays: days.filter(d => d.food).length };
}
function situation(s, today) {
  const lifts = s.logs.filter(l => l.type !== 'cardio'), last = lifts[lifts.length - 1];
  const rv = (() => { try { return calorieReview(s, today); } catch (e) { return null; } })();
  const rd = s.readiness ? Object.entries(s.readiness).filter(([d]) => d >= C.addDays(today, -14)).sort().map(([d, r]) => ({ d, sleep: r.sleep, sore: r.sore, energy: r.energy, mode: readiness(r)?.mode })) : [];
  const prs = s.logs.filter(l => l.d >= C.addDays(today, -7) && l.prs?.length).flatMap(l => l.prs.map(n => [l.d, n])).slice(-6);
  return {
    daysSinceLastWorkout: last ? C.diffDays(today, last.d) : null,
    workoutsLast7d: s.logs.filter(l => l.d > C.addDays(today, -7)).length,
    weightTrendReview: rv ? { status: rv.status, kgPerWeek: +rv.rate.toFixed(2), pctPerWeek: +rv.pct.toFixed(2), note: rv.msg } : undefined,
    plateaus: stalls(s, today), recentPRs_dateExercise: prs.length ? prs : undefined,
    readinessCheckins: rd.length ? rd : undefined, readinessScale: rd.length ? '0 = poor/very sore, 2 = good/not sore' : undefined,
    recovery7d: recoveryCompact(s), // Recovery page call (ready/easy/rest) from sleep, resting HR/HRV vs 4-week baseline, check-ins, sets vs 4-week avg
  };
}
export function buildContext(s, opts = {}) {
  const p = s.profile, wk = weekNumber(s.plan), today = C.dayKey(), full = opts.full ?? s.settings.aiFull !== false;
  const tg = C.stateTargets(s, latestWeight(s));
  const allTs = trendSeries(s.weights).map(x => [x.d, +x.kg.toFixed(1), +x.trend.toFixed(1)]);
  // full history of weigh-ins (downsampled to ≤150 points if very long), otherwise the last 28
  let ts = full ? allTs : allTs.slice(-28);
  if (ts.length > 150) { const k = Math.ceil(ts.length / 150); ts = ts.filter((_, i) => i % k === 0 || i === ts.length - 1); }
  const fmtSets = e => e.sets.filter(x => !x.warm).map(x => (x.w ? x.w + 'kg×' : '') + x.r).join(' ');
  const wlog = l => ({ d: l.d, name: l.name, type: l.type, mins: l.mins || Math.round((l.durationSec || 0) / 60), vol: l.volume || undefined, prs: l.prs?.length ? l.prs : undefined, ex: (l.exercises || []).map(e => ({ id: e.id, feel: e.feel || undefined, sets: fmtSets(e) })) });
  const recentN = opts.recentN ?? (full ? 40 : 10);
  const recent = s.logs.slice(-recentN).map(wlog);
  // older sessions: per-exercise progression (date + top set) so long-term trends stay visible without huge token use
  const prog = {};
  if (full) s.logs.slice(0, -recentN).forEach(l => (l.exercises || []).forEach(e => { const w = e.sets.filter(x => !x.warm && x.r > 0); if (!w.length) return; const top = w.reduce((a, b) => (C.e1rm(b.w || 0, b.r) > C.e1rm(a.w || 0, a.r) ? b : a)); (prog[e.id] = prog[e.id] || []).push([l.d, (top.w ? top.w + 'kg×' : '') + top.r]); }));
  const bestE = {};
  s.logs.forEach(l => (l.exercises || []).forEach(e => e.sets.filter(x => !x.warm && x.w > 0).forEach(x => { const v = C.e1rm(x.w, x.r); if (!bestE[e.id] || v > bestE[e.id].e1rm) bestE[e.id] = { e1rm: Math.round(v), set: x.w + 'kg×' + x.r, d: l.d }; })));
  const nDays = opts.nDays ?? (full ? 90 : 14), foodDays = opts.foodDays ?? (full ? 7 : 3);
  const dly = [...Array(nDays)].map((_, i) => { const k = C.addDays(today, -i), d = s.daily[k]; return d && (d.kcal || d.protein || d.steps || d.water) ? { d: k, kcal: d.kcal || undefined, protein: d.protein || undefined, steps: d.steps || undefined, waterL: d.water || undefined, carbs: d.food ? d.carbs : undefined, fat: d.food ? d.fat : undefined, foods: d.food && i < foodDays ? foodCompact(s, k) || undefined : undefined } : null; }).filter(Boolean).reverse();
  const steps = [...Array(14)].map((_, i) => (s.daily[C.addDays(today, -i)] || {}).steps || 0).filter(Boolean);
  const done = s.logs.length, firstLog = s.logs[0]?.d, weeksActive = firstLog ? Math.max(1, Math.ceil(C.diffDays(today, firstLog) / 7)) : 0;
  const plan = Object.fromEntries(Object.entries(s.plan.sessions).map(([k, v]) => [k, { name: v.name, items: v.items.map((it, i) => ({ i, id: it.id, role: it.role })) }]));
  const lib = EXERCISES.filter(e => allowed(e, p, s.plan.phase)).map(e => `${e.id}|${e.name}|${e.equip}|${e.pattern}|${e.muscle}`);
  const mem = (Array.isArray(s.aiMemory) ? s.aiMemory : []).map(m => `${m.d}: ${m.t}`);
  return {
    today, week: wk, planStarted: s.plan.start, phase: s.plan.phase, units: s.settings.units,
    coachMemory: mem.length ? mem : undefined,
    profile: { sex: p.sex, age: p.age, heightCm: p.heightCm, weightKg: latestWeight(s), startWeightKg: s.weights[0]?.kg, goalKg: p.goalKg, experience: p.experience, daysPerWeek: p.days, trainingDays: (p.workDays || []).map(d => ['Mon','Tue','Wed','Thu','Fri','Sat','Sun'][d]), usualWorkoutTime: p.workTime, equipment: p.equip, injuries: p.injuries, activity: p.activity },
    targets: { kcal: tg.kcal, protein: tg.protein, steps: tg.steps, calAdjust: s.calAdjust },
    situation: situation(s, today), nutrition14d: nutrition(s, today),
    schedule: s.plan.sched.map(x => x.type === 'lift' ? x.session : x.type), weightHistory_dateKgTrend: ts,
    ...measuresCtx(s, full),
    totalWorkouts: done, avgWorkoutsPerWeek: weeksActive ? +(done / weeksActive).toFixed(1) : 0, streakDays: streak(s), avgSteps14d: steps.length ? Math.round(steps.reduce((a, b) => a + b, 0) / steps.length) : null,
    dailyLogs: dly, personalBests: bestE, recentWorkouts: recent, olderProgressionByExercise: full && Object.keys(prog).length ? prog : undefined,
    currentPlan: plan, allowedExercises: lib,
  };
}
// JSON text of the context, shrunk step by step until it fits MAX_CTX_CHARS (very long histories)
export function contextText(s = getState()) {
  const steps = [{}, { recentN: 25, nDays: 60 }, { full: false }, { full: false, recentN: 6, nDays: 10, foodDays: 2 }];
  let j = '';
  for (const o of steps) { j = JSON.stringify(buildContext(s, o)); if (j.length <= MAX_CTX_CHARS) return j; }
  return j.slice(0, MAX_CTX_CHARS); // last resort: still bounded
}

const SYSTEM = `You are Forge Coach, a friendly, precise personal-training coach inside a gym app. The user is a gym beginner whose first goal is gradual fat loss, then building muscle.
Rules: be concise and practical (short paragraphs, bullets). Base advice on the USER DATA JSON (their real tracked data: weights, workouts with every set, personal bests, daily food/steps logs, measurements, readiness check-ins, and "situation" flags such as plateaus, recent PRs and days since the last workout). "coachMemory" lists things the user told you in earlier chats (injuries, preferences, schedule limits) — always respect them. Never give medical diagnoses; for pain, dizziness, chest symptoms or injuries tell them to stop and see a doctor/physio. Keep progressions conservative (beginner: add weight only after hitting the top of the rep range on all sets). Never recommend crash diets: calories must stay above 1200 (women) / 1500 (men) and weekly loss ≤ 1% bodyweight. Prefer machines and dumbbells for a beginner unless context says otherwise. Only suggest exercises that appear in allowedExercises (use their exact ids). When you recommend concrete changes to the plan, call the propose_changes tool (the user must approve before anything changes) AND explain briefly in text. If the user just asks a question, answer without that tool.
Memory: when the user states a lasting personal fact that is not already in USER DATA or coachMemory (an injury or pain, foods they avoid or dislike, schedule or time limits, equipment they lack, a goal), call save_memory with short third-person facts. Only facts they said themselves, never your own advice. Always write your full text answer FIRST; tool calls go at the very end of your reply.`;
const TOOL = {
  name: 'propose_changes', description: 'Propose concrete edits to the user\'s plan for them to approve.',
  input_schema: { type: 'object', required: ['summary', 'changes'], properties: {
    summary: { type: 'string', description: 'One or two sentences describing the proposal.' },
    changes: { type: 'array', maxItems: 8, items: { type: 'object', required: ['op'], properties: {
      op: { type: 'string', enum: ['swap_exercise', 'add_exercise', 'remove_exercise', 'calorie_adjust'] },
      session: { type: 'string', description: 'Session key from currentPlan, e.g. A' }, index: { type: 'integer', description: 'Exercise index within the session' },
      exerciseId: { type: 'string' }, role: { type: 'string', enum: ['c', 'i', 'core'] }, kcal: { type: 'integer', description: 'Change to the calorie adjustment in kcal (−300..300)' }, why: { type: 'string' } } } } } },
};
const MEM_TOOL = {
  name: 'save_memory', strict: true,
  description: 'Remember lasting facts the user stated about themselves (injuries/pain, food preferences or intolerances, schedule constraints, equipment, goals) for future chats. Call at most once per reply, after your text.',
  input_schema: { type: 'object', additionalProperties: false, required: ['facts'], properties: { facts: { type: 'array', description: 'Short third-person facts, max ~15 words each, e.g. "Left knee hurts on deep squats".', items: { type: 'string' } } } },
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

// One streamed Messages call with retry/backoff on 429/529/5xx/timeouts (only while no text has arrived yet),
// connect + idle timeouts, user abort (opts.signal), live text callback (opts.onText) and retry notice (opts.onRetry).
// Returns { content, stop_reason, usage, text }. Errors are AIError; after text started they carry .partial.
export async function stream(body, { signal, onText, onRetry, retries = 2, connectMs = 45000, idleMs = 30000 } = {}) {
  const key = getState().settings.aiKey; if (!key) throw new AIError('no_key');
  for (let attempt = 0; ; attempt++) {
    if (signal?.aborted) throw new AIError('aborted');
    if (offline()) throw new AIError('offline');
    const ctrl = new AbortController(); let why = null, timer = null;
    const arm = ms => { clearTimeout(timer); timer = setTimeout(() => { why = 'timeout'; ctrl.abort(); }, D(ms)); };
    const onAbort = () => { why = 'aborted'; ctrl.abort(); }; signal?.addEventListener('abort', onAbort, { once: true });
    const msg = { content: [], stop_reason: null, usage: {} }; let text = '', retryAfter = 0;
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
        if (ev.type === 'message_start') Object.assign(msg.usage, ev.message?.usage || {});
        else if (ev.type === 'content_block_start') { const b = { ...ev.content_block }; if (b.type === 'tool_use') { b._j = ''; b.input = {}; } if (b.type === 'text') b.text = b.text || ''; if (b.type === 'thinking') b.thinking = b.thinking || ''; msg.content[ev.index] = b; }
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
      record(body.model, msg.usage);
      return msg;
    } catch (e0) {
      const e = e0 instanceof AIError ? e0 : new AIError(why || 'network');
      if (why === 'aborted' || e.code === 'aborted') { const a = new AIError('aborted'); a.partial = text; record(body.model, msg.usage); throw a; }
      if (!text && RETRY.has(e.code) && attempt < retries) {
        const delay = retryAfter || Math.round((attempt ? 4000 : 1500) * (0.8 + Math.random() * 0.4));
        onRetry?.(e.code, delay, attempt + 1);
        await wait(D(delay), signal);
        continue;
      }
      e.partial = text; throw e;
    } finally { clearTimeout(timer); signal?.removeEventListener('abort', onAbort); }
  }
}

// ---------------- cost tracking & estimates ----------------
export function costOf(model, u = {}) {
  const P = PRICES[model] || PRICES[MODELS[0][0]];
  return ((u.input_tokens || 0) * P.i + (u.cache_read_input_tokens || 0) * P.cr + (u.cache_creation_input_tokens || 0) * P.cw + (u.output_tokens || 0) * P.o) / 1e6;
}
function record(model, u) {
  if (!u || !(u.input_tokens || u.output_tokens || u.cache_read_input_tokens || u.cache_creation_input_tokens)) return;
  const usd = costOf(model, u);
  mutate(s => { const a = s.aiUsage = s.aiUsage || { calls: 0, usd: 0 }; a.calls++; a.usd = +(a.usd + usd).toFixed(6); a.last = { usd: +usd.toFixed(6), in: u.input_tokens || 0, cr: u.cache_read_input_tokens || 0, cw: u.cache_creation_input_tokens || 0, out: u.output_tokens || 0, model, t: Date.now() }; });
}
const tok = str => Math.ceil(str.length / 3.3); // rough chars → tokens for JSON-heavy text
// Typical cost of one chat message, from the current context size and the model's list price.
export function chatEstimate(s = getState()) {
  if (!s.plan || !s.profile) return null;
  const model = modelOf(s), P = PRICES[model];
  const ctx = tok(contextText(s)) + tok(SYSTEM) + 900; // + tool definitions
  const out = 700, hist = 600; // typical reply incl. brief thinking; a short conversation so far
  const first = (ctx * P.cw + hist * P.i + out * P.o) / 1e6, next = (ctx * P.cr + hist * P.cw + out * P.o) / 1e6;
  return { model, ctxTokens: ctx, first, next };
}
// One meal photo: ~1.1K image tokens + ~4.5K-token food list (cache write) + ~1.4K output incl. thinking.
export function snapEstimate(model) { const P = PRICES[model] || PRICES[MODELS[0][0]]; return (4500 * P.cw + 1200 * P.i + 1400 * P.o) / 1e6; }
export const cents = usd => { const c = usd * 100; return c >= 10 ? Math.round(c) + '¢' : c >= 1 ? c.toFixed(1).replace(/\.0$/, '') + '¢' : c >= 0.01 ? (+c.toFixed(2)) + '¢' : '<0.01¢'; };

// ---------------- coach chat (streamed, cached) ----------------
// History → API messages: text only (failed turns skipped, consecutive same-role turns merged), user first and last.
function apiMessages(hist) {
  const out = [];
  hist.filter(m => !m.err && (m.text || '').trim()).slice(-16).forEach(m => {
    const role = m.role === 'user' ? 'user' : 'assistant', last = out[out.length - 1];
    if (last && last.role === role) last.text += '\n\n' + m.text; else out.push({ role, text: m.text });
  });
  while (out.length && out[0].role !== 'user') out.shift();
  while (out.length && out[out.length - 1].role !== 'user') out.pop();
  return out.map((m, i) => ({ role: m.role, content: i === out.length - 1 ? [{ type: 'text', text: m.text, cache_control: { type: 'ephemeral' } }] : m.text }));
}
// Prompt caching: the stable instructions + the large user-data block end in a cache breakpoint (5-minute TTL), and the
// latest user turn carries a second one, so follow-up questions re-read everything before them at the cache-read price
// (10% of input on Haiku, 5% on Sonnet/Opus). Nothing time-varying (clock time, random ids) sits before the breakpoint.
function chatBody(s, messages) {
  return {
    model: modelOf(s), max_tokens: 4000, output_config: { effort: 'low' },
    system: [{ type: 'text', text: SYSTEM }, { type: 'text', text: 'USER DATA (JSON):\n' + contextText(s), cache_control: { type: 'ephemeral' } }],
    tools: s.settings.aiMemOff === true ? [TOOL] : [TOOL, MEM_TOOL], messages,
  };
}
const replayable = content => content.filter(b => b.type !== 'text' || b.text);
// Returns { text, proposal, memory: [saved facts], cut }
export async function chat(hist, opts = {}) {
  const s = getState(); if (!s.settings.aiKey) throw new AIError('no_key');
  const messages = apiMessages(hist); if (!messages.length) throw new AIError('bad_request', 'empty question');
  const body = chatBody(s, messages);
  let msg = await stream(body, opts), text = msg.text.trim(), tools = msg.content.filter(b => b.type === 'tool_use');
  // A reply that is only a tool call (no text): send the tool result back once so the coach finishes its answer.
  if (!text && msg.stop_reason === 'tool_use' && tools.length) {
    const cont = { ...body, messages: [...messages, { role: 'assistant', content: replayable(msg.content) }, { role: 'user', content: tools.map(t => ({ type: 'tool_result', tool_use_id: t.id, content: t.name === 'save_memory' ? 'Saved.' : 'Shown to the user for approval.' })) }] };
    msg = await stream(cont, opts); text = msg.text.trim(); tools = [...tools, ...msg.content.filter(b => b.type === 'tool_use')];
  }
  if (msg.stop_reason === 'refusal' && !text) throw new AIError('refusal');
  const prop = tools.find(b => b.name === 'propose_changes'), memT = tools.find(b => b.name === 'save_memory');
  let proposal = null;
  if (prop?.input) { const v = validate(prop.input.changes); proposal = { summary: String(prop.input.summary || ''), changes: v.ok, rejected: v.bad.length }; if (!proposal.changes.length) proposal = null; }
  const memory = memT?.input && s.settings.aiMemOff !== true ? remember(memT.input.facts, 'chat') : [];
  return { text: text || (proposal ? proposal.summary : memory.length ? 'Noted — I\'ll remember that.' : '…'), proposal, memory, cut: msg.stop_reason === 'max_tokens' };
}
// non-UI helper (weekly auto review)
export const ask = hist => chat(hist);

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
    items: { type: 'array', description: 'One entry per distinct food/drink, at most 8.', items: { type: 'object', additionalProperties: false, required: ['name', 'dbId', 'grams', 'kcal', 'protein', 'carbs', 'fat', 'confidence'], properties: {
      name: { type: 'string', description: 'Short plain name, e.g. "Grilled chicken breast"' },
      dbId: { type: 'string', description: 'id from FOOD DATABASE that is the same food, or "" if none is' },
      grams: { type: 'number', description: 'Estimated edible weight in grams (ml for drinks)' },
      kcal: { type: 'number' }, protein: { type: 'number' }, carbs: { type: 'number' }, fat: { type: 'number' },
      confidence: { type: 'string', enum: ['low', 'medium', 'high'] },
    } } },
  } },
};
const MEAL_SYSTEM = `You estimate food from a meal photo for a calorie diary. Identify each distinct food or drink, estimate its edible weight in grams (use plate, cutlery and hands for scale; list visible cooking oil, sauce or dressing as separate items when significant) and its calories, protein, carbs and fat for that weight. Use typical home/restaurant values and do not under-estimate. Pick the matching dbId from FOOD DATABASE (format id|name|kcal per 100 g) only when it is the same food, otherwise "". Confidence: high = clearly visible, standard portion; medium = some guessing; low = hidden, mixed or unclear. Always answer by calling log_meal_estimate (no other text). If the photo shows no food, call it with isFood false and no items.`;
export async function snapMeal(dataB64, { signal, onRetry, foods = [] } = {}) {
  const s = getState(); if (!s.settings.aiKey) throw new AIError('no_key');
  const body = {
    model: modelOf(s), max_tokens: 3000, output_config: { effort: 'medium' },
    system: [{ type: 'text', text: MEAL_SYSTEM }, { type: 'text', text: 'FOOD DATABASE:\n' + foods.join('\n'), cache_control: { type: 'ephemeral' } }],
    tools: [MEAL_TOOL], tool_choice: { type: 'auto' },
    messages: [{ role: 'user', content: [{ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: dataB64 } }, { type: 'text', text: 'Estimate this meal (grams).' }] }],
  };
  const msg = await stream(body, { signal, onRetry, connectMs: 60000, idleMs: 45000 });
  if (msg.stop_reason === 'refusal') throw new AIError('refusal');
  const tu = msg.content.find(b => b.type === 'tool_use' && b.name === 'log_meal_estimate');
  if (!tu?.input) throw new AIError('bad_request', 'no estimate came back — try another photo');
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
      dbId: { type: 'string', description: 'id from FOOD DATABASE only when it is the same plain food prepared the same way, else ""' },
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
6. dbId: the FOOD DATABASE line (id|name|kcal per 100 g) that is the same plain food prepared the same way (a boiled egg, a banana, white rice, a slice of white toast); "" for restaurant or branded items, mixed dishes or when the preparation differs.
7. confidence: high = clear food and amount; medium = typical portion assumed; low = vague, unusual or restaurant-specific.
8. assumptions: only real assumptions the person may want to correct, short, most important first.
9. A CORRECTION message comes with the previous estimate (possibly edited by the person): apply the correction and return the full updated list, keeping the other items as they are.
If there is no food in the text, return no items and explain in note. Always answer only by calling log_described_meal.`;
export function describeEstimate(model) { const P = PRICES[model] || PRICES[MODELS[0][0]]; return (4700 * P.cw + 500 * P.i + 1300 * P.o) / 1e6; }
export async function describeMeal(text, { signal, onRetry, foods = [], prev = null, fix = '' } = {}) {
  const s = getState(); if (!s.settings.aiKey) throw new AIError('no_key');
  const desc = String(text || '').trim().slice(0, 600); if (!desc) throw new AIError('bad_request', 'describe what you ate first');
  let ask = 'What I ate: ' + desc;
  if (prev && fix) ask += '\n\nPrevious estimate (after my edits): ' + JSON.stringify(prev).slice(0, 4000) + '\n\nCORRECTION: ' + String(fix).trim().slice(0, 300);
  const body = {
    model: modelOf(s), max_tokens: 3000, output_config: { effort: 'medium' },
    system: [{ type: 'text', text: DESC_SYSTEM }, { type: 'text', text: 'FOOD DATABASE:\n' + foods.join('\n'), cache_control: { type: 'ephemeral' } }],
    tools: [DESC_TOOL], tool_choice: { type: 'auto' },
    messages: [{ role: 'user', content: ask }],
  };
  const msg = await stream(body, { signal, onRetry, connectMs: 45000, idleMs: 40000 });
  if (msg.stop_reason === 'refusal') throw new AIError('refusal');
  const tu = msg.content.find(b => b.type === 'tool_use' && b.name === 'log_described_meal');
  if (!tu?.input) throw new AIError('bad_request', 'no estimate came back — try rephrasing');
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

NOW: design the user's COMPLETE weekly plan by calling create_plan (you must call it). Principles: beginner-friendly; first goal gradual fat loss (full-body or upper/lower, 2-4 lifting days matching daysPerWeek, machines/dumbbells first, 2-3 low-impact cardio days incl. incline walking/bike/elliptical when BMI is high), then muscle building when phase is 'build'. Balance push/pull/legs/core each week, one hip-hinge and one squat/leg-press pattern per lower session, no more than 8 exercises (≤ ~50 min) per session, rest days between hard days for the same muscles, exclude anything conflicting with injuries or coachMemory, use ONLY ids in allowedExercises. Optional per-exercise sets/reps/rest only where it improves the plan (beginner defaults: weeks 1-2 are handled by the app). Respect the user's daysPerWeek (lifting days) exactly, and when trainingDays is given put the lifting days on exactly those weekdays.`;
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
// a missing or invalid call is retried once.
export async function buildPlan(extra = '', opts = {}) {
  const s = getState(); if (!s.settings.aiKey) throw new AIError('no_key');
  const ctx = contextText(s), ask0 = 'Build my complete weekly plan.' + (extra ? ' Extra wishes: ' + extra : '');
  let msgs = [{ role: 'user', content: ask0 }], last = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    const j = await stream({ model: modelOf(s), max_tokens: 8000, system: [{ type: 'text', text: PLAN_SYSTEM }, { type: 'text', text: 'USER DATA (JSON):\n' + ctx, cache_control: { type: 'ephemeral' } }], tools: [PLAN_TOOL], tool_choice: { type: 'auto' }, messages: msgs }, { ...opts, idleMs: 60000 });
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
// weekly automatic review (only when the user enabled "auto" mode)
export async function weeklyAuto() {
  const s = getState(); if (!s.settings.aiKey || s.settings.aiAuto !== 'auto' || !s.plan || offline()) return false;
  const wk = weekNumber(s.plan); if ((s.settings.aiLastWeek || 0) >= wk || s.weights.length < 3) return false;
  mutate(st => { st.settings.aiLastWeek = wk; });
  try {
    const r = await ask([{ role: 'user', text: 'Weekly check-in: review my last week (weights, workouts, steps, nutrition logs) and, only if clearly warranted, propose small plan changes with propose_changes. Start your reply with one sentence summary.' }]);
    if (r.proposal?.changes?.length) { mutate(st => snapshot(st)); apply(r.proposal.changes); }
    mutate(st => { st.aiLog = [...(st.aiLog || []), { d: C.dayKey(), summary: r.text.slice(0, 280), changes: (r.proposal?.changes || []).map(describe), seen: false }].slice(-10); });
    return true;
  } catch (e) { return false; }
}
