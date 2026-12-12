// AI coach: bring-your-own Anthropic API key, called directly from the device. Nothing goes through any server of ours.
import { getState, mutate, latestWeight } from './store.js';
import * as C from './calc.js';
import { EX, EXERCISES } from './exercises.js';
import { allowed, weekNumber, prescribe, trendSeries, mondayOf, generatePlan } from './plan.js';
import { streak } from './views1.js';
import { foodCompact } from './food.js';
import { compactMeasures, MEASURE_COLS } from './body.js';
// tape measurements: all rows when sharing full history, otherwise only first + latest; nulls trimmed per column order
function measuresCtx(s, full) {
  const rows = compactMeasures(s); if (!rows.length) return {};
  const pick = full ? rows : rows.length > 1 ? [rows[0], rows[rows.length - 1]] : rows;
  return { measurementColumns: MEASURE_COLS, measurements: pick };
}

export const MODELS = [['claude-haiku-5-5', 'Haiku 5.5 (cheapest, default)'], ['claude-sonnet-5-5', 'Sonnet 5.5 (smarter, costs more)'], ['claude-opus-5-5', 'Opus 5.5 (deepest, most expensive)']];
export const hasKey = () => !!getState().settings.aiKey;

export function buildContext(s) {
  const p = s.profile, wk = weekNumber(s.plan), today = C.dayKey(), full = s.settings.aiFull !== false;
  const tg = C.targets(p, latestWeight(s), s.plan.phase, s.calAdjust);
  const allTs = trendSeries(s.weights).map(x => [x.d, +x.kg.toFixed(1), +x.trend.toFixed(1)]);
  // full history of weigh-ins (downsampled to ≤150 points if very long), otherwise the last 28
  let ts = full ? allTs : allTs.slice(-28);
  if (ts.length > 150) { const k = Math.ceil(ts.length / 150); ts = ts.filter((_, i) => i % k === 0 || i === ts.length - 1); }
  const fmtSets = e => e.sets.filter(x => !x.warm).map(x => (x.w ? x.w + 'kg×' : '') + x.r).join(' ');
  const wlog = l => ({ d: l.d, name: l.name, type: l.type, mins: l.mins || Math.round((l.durationSec || 0) / 60), vol: l.volume || undefined, prs: l.prs?.length ? l.prs : undefined, ex: (l.exercises || []).map(e => ({ id: e.id, feel: e.feel || undefined, sets: fmtSets(e) })) });
  const recentN = full ? 40 : 10;
  const recent = s.logs.slice(-recentN).map(wlog);
  // older sessions: per-exercise progression (date + top set) so long-term trends stay visible without huge token use
  const prog = {};
  if (full) s.logs.slice(0, -recentN).forEach(l => (l.exercises || []).forEach(e => { const w = e.sets.filter(x => !x.warm && x.r > 0); if (!w.length) return; const top = w.reduce((a, b) => (C.e1rm(b.w || 0, b.r) > C.e1rm(a.w || 0, a.r) ? b : a)); (prog[e.id] = prog[e.id] || []).push([l.d, (top.w ? top.w + 'kg×' : '') + top.r]); }));
  const bestE = {};
  s.logs.forEach(l => (l.exercises || []).forEach(e => e.sets.filter(x => !x.warm && x.w > 0).forEach(x => { const v = C.e1rm(x.w, x.r); if (!bestE[e.id] || v > bestE[e.id].e1rm) bestE[e.id] = { e1rm: Math.round(v), set: x.w + 'kg×' + x.r, d: l.d }; })));
  const nDays = full ? 90 : 14;
  const dly = [...Array(nDays)].map((_, i) => { const k = C.addDays(today, -i), d = s.daily[k]; return d && (d.kcal || d.protein || d.steps || d.water) ? { d: k, kcal: d.kcal || undefined, protein: d.protein || undefined, steps: d.steps || undefined, waterL: d.water || undefined, carbs: d.food ? d.carbs : undefined, fat: d.food ? d.fat : undefined, foods: full && d.food && i < 7 ? foodCompact(s, k) : undefined } : null; }).filter(Boolean).reverse();
  const steps = [...Array(14)].map((_, i) => (s.daily[C.addDays(today, -i)] || {}).steps || 0).filter(Boolean);
  const done = s.logs.length, firstLog = s.logs[0]?.d, weeksActive = firstLog ? Math.max(1, Math.ceil(C.diffDays(today, firstLog) / 7)) : 0;
  const plan = Object.fromEntries(Object.entries(s.plan.sessions).map(([k, v]) => [k, { name: v.name, items: v.items.map((it, i) => ({ i, id: it.id, role: it.role })) }]));
  const lib = EXERCISES.filter(e => allowed(e, p, s.plan.phase)).map(e => `${e.id}|${e.name}|${e.equip}|${e.pattern}|${e.muscle}`);
  return {
    today, week: wk, planStarted: s.plan.start, phase: s.plan.phase, units: s.settings.units,
    profile: { sex: p.sex, age: p.age, heightCm: p.heightCm, weightKg: latestWeight(s), startWeightKg: s.weights[0]?.kg, goalKg: p.goalKg, experience: p.experience, daysPerWeek: p.days, trainingDays: (p.workDays || []).map(d => ['Mon','Tue','Wed','Thu','Fri','Sat','Sun'][d]), usualWorkoutTime: p.workTime, equipment: p.equip, injuries: p.injuries, activity: p.activity },
    targets: { kcal: tg.kcal, protein: tg.protein, steps: tg.steps, calAdjust: s.calAdjust },
    schedule: s.plan.sched.map(x => x.type === 'lift' ? x.session : x.type), weightHistory_dateKgTrend: ts,
    ...measuresCtx(s, full),
    totalWorkouts: done, avgWorkoutsPerWeek: weeksActive ? +(done / weeksActive).toFixed(1) : 0, streakDays: streak(s), avgSteps14d: steps.length ? Math.round(steps.reduce((a, b) => a + b, 0) / steps.length) : null,
    dailyLogs: dly, personalBests: bestE, recentWorkouts: recent, olderProgressionByExercise: full && Object.keys(prog).length ? prog : undefined,
    currentPlan: plan, allowedExercises: lib,
  };
}
const SYSTEM = `You are Forge Coach, a friendly, precise personal-training coach inside a gym app. The user is a gym beginner whose first goal is gradual fat loss, then building muscle.
Rules: be concise and practical (short paragraphs, bullets). Base advice on the JSON context (it contains the user's full tracked history: weights, workouts with every set, personal bests, daily logs, measurements) (their real data). Never give medical diagnoses; for pain, dizziness, chest symptoms or injuries tell them to stop and see a doctor/physio. Keep progressions conservative (beginner: add weight only after hitting the top of the rep range on all sets). Never recommend crash diets: calories must stay above 1200 (women) / 1500 (men) and weekly loss ≤ 1% bodyweight. Prefer machines and dumbbells for a beginner unless context says otherwise. Only suggest exercises that appear in allowedExercises (use their exact ids). When you recommend concrete changes to the plan, call the propose_changes tool (the user must approve before anything changes) AND explain briefly in text. If the user just asks a question, answer without the tool.`;
const TOOL = {
  name: 'propose_changes', description: 'Propose concrete edits to the user\'s plan for them to approve.',
  input_schema: { type: 'object', required: ['summary', 'changes'], properties: {
    summary: { type: 'string', description: 'One or two sentences describing the proposal.' },
    changes: { type: 'array', maxItems: 8, items: { type: 'object', required: ['op'], properties: {
      op: { type: 'string', enum: ['swap_exercise', 'add_exercise', 'remove_exercise', 'calorie_adjust'] },
      session: { type: 'string', description: 'Session key from currentPlan, e.g. A' }, index: { type: 'integer', description: 'Exercise index within the session' },
      exerciseId: { type: 'string' }, role: { type: 'string', enum: ['c', 'i', 'core'] }, kcal: { type: 'integer', description: 'Change to the calorie adjustment in kcal (−300..300)' }, why: { type: 'string' } } } } } },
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
export async function ask(messages) {
  const s = getState(), key = s.settings.aiKey;
  if (!key) throw new Error('no_key');
  const ctx = buildContext(s);
  const body = { model: s.settings.aiModel || MODELS[0][0], max_tokens: 1800, system: SYSTEM + '\n\nUSER DATA (JSON):\n' + JSON.stringify(ctx), tools: [TOOL], messages: messages.slice(-14).map(m => ({ role: m.role, content: m.text })) };
  let r;
  try { r = await fetch('https://api.anthropic.com/v1/messages', { method: 'POST', headers: { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' }, body: JSON.stringify(body) }); }
  catch (e) { throw new Error('offline'); }
  if (!r.ok) { let t = ''; try { t = (await r.json()).error?.message || ''; } catch (e) {} throw new Error(r.status === 401 ? 'bad_key' : r.status === 429 ? 'rate' : 'http ' + r.status + ' ' + t); }
  const j = await r.json();
  const text = (j.content || []).filter(b => b.type === 'text').map(b => b.text).join('\n').trim();
  const tool = (j.content || []).find(b => b.type === 'tool_use' && b.name === 'propose_changes');
  let proposal = null;
  if (tool) { const v = validate(tool.input?.changes); proposal = { summary: String(tool.input?.summary || ''), changes: v.ok, rejected: v.bad.length }; if (!proposal.changes.length) proposal = null; }
  return { text: text || (proposal ? proposal.summary : '…'), proposal };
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

NOW: design the user's COMPLETE weekly plan by calling create_plan. Principles: beginner-friendly; first goal gradual fat loss (full-body or upper/lower, 2-4 lifting days matching daysPerWeek, machines/dumbbells first, 2-3 low-impact cardio days incl. incline walking/bike/elliptical when BMI is high), then muscle building when phase is 'build'. Balance push/pull/legs/core each week, one hip-hinge and one squat/leg-press pattern per lower session, no more than 8 exercises (≤ ~50 min) per session, rest days between hard days for the same muscles, exclude anything conflicting with injuries, use ONLY ids in allowedExercises. Optional per-exercise sets/reps/rest only where it improves the plan (beginner defaults: weeks 1-2 are handled by the app). Respect the user's daysPerWeek (lifting days) exactly, and when trainingDays is given put the lifting days on exactly those weekdays.`;
export function validatePlan(inp) {
  const s = getState(), errs = [], ids = new Set();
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
export async function buildPlan(extra = '') {
  const s = getState(), key = s.settings.aiKey; if (!key) throw new Error('no_key');
  const ctx = JSON.stringify(buildContext(s));
  let msgs = [{ role: 'user', content: 'Build my complete weekly plan.' + (extra ? ' Extra wishes: ' + extra : '') }], last = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    let r;
    try { r = await fetch('https://api.anthropic.com/v1/messages', { method: 'POST', headers: { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' }, body: JSON.stringify({ model: s.settings.aiModel || MODELS[0][0], max_tokens: 3000, system: PLAN_SYSTEM + '\n\nUSER DATA (JSON):\n' + ctx, tools: [PLAN_TOOL], tool_choice: { type: 'tool', name: 'create_plan' }, messages: msgs }) }); }
    catch (e) { throw new Error('offline'); }
    if (!r.ok) throw new Error(r.status === 401 ? 'bad_key' : r.status === 429 ? 'rate' : 'http ' + r.status);
    const j = await r.json(), tu = (j.content || []).find(b => b.type === 'tool_use');
    if (!tu) throw new Error('no_plan');
    last = validatePlan(tu.input);
    if (last.ok) return last;
    msgs = [...msgs, { role: 'assistant', content: j.content }, { role: 'user', content: [{ type: 'tool_result', tool_use_id: tu.id, is_error: true, content: 'Plan rejected: ' + last.errs.join('; ') + '. Call create_plan again with a corrected plan.' }] }];
  }
  throw new Error('invalid_plan: ' + (last?.errs || []).slice(0, 3).join('; '));
}
export function describePlan(v) {
  const n = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  return v.sched.map((d, i) => `${n[i]}: ${d.type === 'lift' ? v.sessions[d.session].name + ' (' + v.sessions[d.session].items.length + ' exercises)' : d.type === 'cardio' ? 'Cardio' : 'Rest'}`);
}
// weekly automatic review (only when the user enabled "auto" mode)
export async function weeklyAuto() {
  const s = getState(); if (!s.settings.aiKey || s.settings.aiAuto !== 'auto' || !s.plan) return false;
  const wk = weekNumber(s.plan); if ((s.settings.aiLastWeek || 0) >= wk || s.weights.length < 3) return false;
  mutate(st => { st.settings.aiLastWeek = wk; });
  try {
    const r = await ask([{ role: 'user', text: 'Weekly check-in: review my last week (weights, workouts, steps, nutrition logs) and, only if clearly warranted, propose small plan changes with propose_changes. Start your reply with one sentence summary.' }]);
    if (r.proposal?.changes?.length) { mutate(st => snapshot(st)); apply(r.proposal.changes); }
    mutate(st => { st.aiLog = [...(st.aiLog || []), { d: C.dayKey(), summary: r.text.slice(0, 280), changes: (r.proposal?.changes || []).map(describe), seen: false }].slice(-10); });
    return true;
  } catch (e) { return false; }
}
