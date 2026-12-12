// AI coach: bring-your-own Anthropic API key, called directly from the device. Nothing goes through any server of ours.
import { getState, mutate, latestWeight } from './store.js';
import * as C from './calc.js';
import { EX, EXERCISES } from './exercises.js';
import { allowed, weekNumber, prescribe, trendSeries, mondayOf } from './plan.js';
import { streak } from './views1.js';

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
  const dly = [...Array(nDays)].map((_, i) => { const k = C.addDays(today, -i), d = s.daily[k]; return d && (d.kcal || d.protein || d.steps || d.water) ? { d: k, kcal: d.kcal || undefined, protein: d.protein || undefined, steps: d.steps || undefined, waterL: d.water || undefined } : null; }).filter(Boolean).reverse();
  const steps = [...Array(14)].map((_, i) => (s.daily[C.addDays(today, -i)] || {}).steps || 0).filter(Boolean);
  const done = s.logs.length, firstLog = s.logs[0]?.d, weeksActive = firstLog ? Math.max(1, Math.ceil(C.diffDays(today, firstLog) / 7)) : 0;
  const plan = Object.fromEntries(Object.entries(s.plan.sessions).map(([k, v]) => [k, { name: v.name, items: v.items.map((it, i) => ({ i, id: it.id, role: it.role })) }]));
  const lib = EXERCISES.filter(e => allowed(e, p, s.plan.phase)).map(e => `${e.id}|${e.name}|${e.equip}|${e.pattern}|${e.muscle}`);
  return {
    today, week: wk, planStarted: s.plan.start, phase: s.plan.phase, units: s.settings.units,
    profile: { sex: p.sex, age: p.age, heightCm: p.heightCm, weightKg: latestWeight(s), startWeightKg: s.weights[0]?.kg, goalKg: p.goalKg, experience: p.experience, daysPerWeek: p.days, equipment: p.equip, injuries: p.injuries, activity: p.activity },
    targets: { kcal: tg.kcal, protein: tg.protein, steps: tg.steps, calAdjust: s.calAdjust },
    schedule: s.plan.sched.map(x => x.type === 'lift' ? x.session : x.type), weightHistory_dateKgTrend: ts,
    waistCm: full ? (s.measures || []).map(m => [m.d, m.waist]) : undefined,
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
