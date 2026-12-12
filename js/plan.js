import { EX } from './exercises.js';
import { addDays, dayKey, diffDays, dow, roundTo, e1rm } from './calc.js';

// ---------- slot libraries (ranked candidates; first one that fits equipment/injury/level wins) ----------
const S = {
  squat: ['leg-press', 'goblet-squat', 'goblet-box-squat', 'glute-bridge'],
  squatB: ['goblet-squat', 'leg-press', 'goblet-box-squat', 'glute-bridge'],
  lunge: ['reverse-lunge', 'split-squat', 'step-up', 'leg-extension', 'glute-bridge'],
  hinge: ['db-rdl', 'glute-bridge'],
  ham: ['leg-curl', 'lying-leg-curl', 'glute-bridge', 'db-rdl'],
  hpush: ['chest-press-machine', 'db-bench-press', 'incline-pushup'],
  hpushB: ['db-bench-press', 'chest-press-machine', 'incline-pushup'],
  hpull: ['seated-row-machine', 'db-row', 'chest-supported-row'],
  vpull: ['lat-pulldown', 'db-row'],
  vpush: ['shoulder-press-machine', 'db-shoulder-press'],
  lateral: ['lateral-raise'],
  tri: ['tricep-pushdown', 'incline-pushup'],
  bi: ['bicep-curl', 'hammer-curl'],
  coreA: ['plank', 'dead-bug'], coreB: ['dead-bug', 'bird-dog', 'pallof-press'], coreC: ['bird-dog', 'plank', 'side-plank'],
  // muscle-build upgrades (barbell used only when the user opts in)
  squatX: ['barbell-squat', 'leg-press', 'goblet-squat', 'glute-bridge'],
  hingeX: ['deadlift', 'db-rdl', 'glute-bridge'],
  hpushX: ['bench-press', 'db-bench-press', 'chest-press-machine', 'incline-pushup'],
  vpushX: ['overhead-press', 'db-shoulder-press', 'shoulder-press-machine'],
  // variety slots (common gym machines; fall back to the classic choice when the machine/equipment isn't available)
  squatH: ['hack-squat', 'leg-press', 'goblet-squat', 'glute-bridge'],
  squatS: ['smith-squat', 'leg-press', 'goblet-squat', 'glute-bridge'],
  hingeT: ['hip-thrust', 'db-rdl', 'glute-bridge'],
  hpushI: ['incline-db-press', 'db-bench-press', 'chest-press-machine', 'incline-pushup'],
  hpullC: ['cable-row', 'seated-row-machine', 'db-row'],
  vpullB: ['assisted-pullup', 'lat-pulldown', 'db-row'],
  biP: ['preacher-curl', 'bicep-curl', 'hammer-curl'],
  coreM: ['ab-crunch-machine', 'dead-bug', 'bird-dog'],
  backExt: ['back-extension', 'bird-dog'],
  // optional accessories / finishers: skipped when the machine isn't available
  fly: ['pec-deck'],
  rear: ['rear-delt-machine', 'cable-face-pull'],
  abd: ['hip-abduction'],
  add: ['hip-adduction'],
  calf: ['seated-calf-raise', 'leg-press-calf-raise', 'standing-calf-raise'],
};
const ROLE = { squat: 'c', squatB: 'c', lunge: 'c', hinge: 'c', ham: 'i', hpush: 'c', hpushB: 'c', hpull: 'c', vpull: 'c', vpush: 'c', lateral: 'i', tri: 'i', bi: 'i', coreA: 'core', coreB: 'core', coreC: 'core', squatX: 'c', hingeX: 'c', hpushX: 'c', vpushX: 'c',
  squatH: 'c', squatS: 'c', hingeT: 'c', hpushI: 'c', hpullC: 'c', vpullB: 'c', biP: 'i', coreM: 'core', backExt: 'i', fly: 'i', rear: 'i', abd: 'i', add: 'i', calf: 'i' };

// Sessions stay at <= 7 exercises and roughly <= 50 min (see sessionMinutes in views1.js).
const FAT = {
  2: [['A', 'Full Body A', ['squat', 'hpush', 'hpull', 'hinge', 'abd', 'coreA']], ['B', 'Full Body B', ['squatB', 'vpull', 'vpush', 'ham', 'calf', 'coreB']]],
  3: [['A', 'Full Body A', ['squat', 'hpush', 'hpull', 'hinge', 'abd', 'coreA']], ['B', 'Full Body B', ['lunge', 'vpull', 'vpush', 'ham', 'calf', 'coreB']], ['C', 'Full Body C', ['squatB', 'hpushB', 'vpull', 'hinge', 'tri', 'bi', 'coreC']]],
  4: [['U1', 'Upper Body A', ['hpush', 'hpull', 'vpush', 'vpull', 'tri', 'rear', 'coreA']], ['L1', 'Lower Body A', ['squat', 'hinge', 'ham', 'lunge', 'abd', 'coreB']], ['U2', 'Upper Body B', ['hpushB', 'vpull', 'hpullC', 'lateral', 'bi', 'fly', 'coreC']], ['L2', 'Lower Body B', ['squatB', 'hingeT', 'lunge', 'ham', 'add', 'calf', 'coreA']]],
};
const BUILD = {
  3: [['A', 'Full Body A', ['squatX', 'hpushX', 'hpull', 'hingeX', 'lateral', 'coreA']], ['B', 'Full Body B', ['hingeX', 'vpushX', 'vpull', 'lunge', 'biP', 'tri']], ['C', 'Full Body C', ['squatH', 'hpushI', 'hpullC', 'ham', 'rear', 'coreM']]],
  4: [['U1', 'Upper A (Strength)', ['hpushX', 'hpull', 'vpushX', 'vpull', 'tri', 'bi']], ['L1', 'Lower A (Strength)', ['squatX', 'hingeX', 'ham', 'lunge', 'coreA']], ['U2', 'Upper B (Volume)', ['hpushI', 'vpullB', 'hpullC', 'vpush', 'lateral', 'biP', 'tri']], ['L2', 'Lower B (Volume)', ['squatH', 'hingeT', 'lunge', 'ham', 'calf', 'coreM']]],
  5: [['U1', 'Upper A (Strength)', ['hpushX', 'hpull', 'vpushX', 'vpull', 'tri', 'bi']], ['L1', 'Lower A (Strength)', ['squatX', 'hingeX', 'ham', 'lunge', 'coreA']], ['U2', 'Upper B (Volume)', ['hpushI', 'vpullB', 'hpullC', 'vpush', 'lateral', 'biP', 'tri']], ['L2', 'Lower B (Volume)', ['squatH', 'hingeT', 'lunge', 'ham', 'calf', 'coreM']], ['F', 'Full Body + Core', ['squatS', 'hpush', 'vpull', 'rear', 'backExt', 'coreC']]],
};
const FILL = ['glute-bridge', 'dead-bug', 'bird-dog', 'standing-calf-raise', 'plank'];
const LAYOUT = { 2: [0, 3], 3: [0, 2, 4], 4: [0, 1, 3, 4], 5: [0, 1, 2, 4, 5] };

const LEVEL_CAP = { beginner: 2, intermediate: 3 };
const EQUIP_OK = { gym: ['machine', 'dumbbell', 'barbell', 'cable', 'bodyweight', 'cardio'], dumbbells: ['dumbbell', 'bodyweight', 'cardio'], bodyweight: ['bodyweight', 'cardio'] };

export function allowed(ex, prof, phase) {
  if (!EQUIP_OK[prof.equip || 'gym'].includes(ex.equip)) return false;
  if (ex.equip === 'barbell' && !(prof.barbell && phase === 'build' && (prof.equip || 'gym') === 'gym')) return false;
  if ((prof.injuries || []).some(i => ex.avoid.includes(i))) return false;
  return ex.level <= (LEVEL_CAP[prof.experience] || 2);
}
function pick(slot, prof, phase, used) {
  for (const id of S[slot]) { const ex = EX[id]; if (!used.has(id) && allowed(ex, prof, phase)) return id; }
  return null; // nothing new fits (equipment/injury/level): skip the slot rather than repeat an exercise
}
export const cardioChoices = prof => {
  const g = (prof.equip || 'gym') === 'gym';
  return g ? ['treadmill-incline-walk', 'stationary-bike', 'elliptical'].map(id => EX[id]).filter(e => !(prof.injuries || []).some(i => e.avoid.includes(i))).map(e => e.id) : ['brisk-walk'];
};

export function generatePlan(prof, phase = prof.phase || 'cut', startKey = dayKey()) {
  const wd = [...new Set((prof.workDays || []).map(Number).filter(d => d >= 0 && d <= 6))].sort((a, b) => a - b).slice(0, 5);
  const days = wd.length >= 2 ? wd.length : Math.max(2, Math.min(5, prof.days || 3));
  const tpl = phase === 'build' ? BUILD[Math.max(3, days)] : FAT[Math.min(days, 4)];
  const sessions = {};
  tpl.forEach(([key, name, slots]) => {
    const used = new Set(); const items = [];
    slots.forEach(sl => { const id = pick(sl, prof, phase, used); if (id) { used.add(id); items.push({ id, role: ROLE[sl] }); } });
    // very limited setups (e.g. bodyweight + wrist issues) can leave a session almost empty: top it up with safe basics
    for (const id of FILL) { if (items.length >= 3) break; if (!used.has(id) && allowed(EX[id], prof, phase)) { used.add(id); items.push({ id, role: EX[id].pattern === 'core' ? 'core' : 'i' }); } }
    sessions[key] = { key, name, items, type: 'lift' };
  });
  const liftDows = wd.length >= 2 && wd.length === tpl.length ? wd : LAYOUT[tpl.length];
  const bmiHigh = prof.weightKg / Math.pow(prof.heightCm / 100, 2) >= 30;
  const wantCardio = phase === 'build' ? 1 : (bmiHigh ? 3 : 2);
  const sched = Array.from({ length: 7 }, (_, i) => ({ dow: i, type: 'rest' }));
  liftDows.forEach((d, i) => { sched[d] = { dow: d, type: 'lift', session: tpl[i][0] }; });
  const free = [0, 1, 2, 3, 4, 5, 6].filter(d => !liftDows.includes(d));
  // spread cardio away from each other & prefer weekend + days after rest
  const order = [5, 6, 1, 3, 2, 4, 0].filter(d => free.includes(d));
  order.slice(0, wantCardio).forEach(d => { sched[d] = { dow: d, type: 'cardio' }; });
  const cardio = cardioChoices(prof);
  return { phase, start: startKey, version: 1, sessions, sched, cardio: cardio[0], cardioOptions: cardio, generatedAt: Date.now() };
}

export const mondayOf = key => addDays(key, -dow(key));
export function weekNumber(plan, key = dayKey()) { return Math.max(1, Math.floor(diffDays(mondayOf(key), mondayOf(plan.start)) / 7) + 1); }
export const isDeload = w => w % 6 === 0;

// ---------- prescription ----------
export function prescribe(item, week, phase, prof) {
  const rx = prescribeBase(item, week, phase, prof), o = item.rx;
  if (o && rx.kind !== 'cardio') {
    const cl = (v, a, b) => Math.max(a, Math.min(b, Math.round(+v)));
    if (o.sets) rx.sets = cl(o.sets, 1, 6);
    if (rx.kind === 'reps') { if (o.lo) rx.lo = cl(o.lo, 3, 30); if (o.hi) rx.hi = cl(o.hi, rx.lo, 40); }
    if (o.rest) rx.rest = cl(o.rest, 30, 240);
  }
  return rx;
}
function prescribeBase(item, week, phase, prof) {
  const ex = EX[item.id], role = item.role;
  const deload = isDeload(week);
  const learn = week <= 2 && prof.experience === 'beginner';
  if (ex.kind === 'time') {
    const secs = Math.min(60, 20 + 5 * Math.floor((week - 1) / 1.5));
    return { sets: deload ? 2 : 3, kind: 'time', secs, rest: 45, note: 'Hold with perfect form. Stop when your hips sag.' };
  }
  if (ex.kind === 'cardio') return { kind: 'cardio' };
  if (ex.pattern === 'core') return { sets: deload ? 2 : learn ? 2 : 3, lo: 8, hi: 12, rest: 45, rpe: 6, note: ex.id === 'dead-bug' || ex.id === 'bird-dog' ? 'reps per side' : '' };
  if (phase === 'build') {
    const strength = role === 'c' && /(squat|deadlift|bench|press|rdl|row|pulldown)/.test(ex.id) && !item.volume;
    const base = role === 'c' ? { sets: 4, lo: 6, hi: 10, rest: 120 } : { sets: 3, lo: 10, hi: 15, rest: 60 };
    return { ...base, sets: deload ? base.sets - 1 : base.sets, rpe: deload ? 6 : 8.5, strength };
  }
  if (role === 'i') return { sets: deload ? 2 : learn ? 2 : 3, lo: 10, hi: 15, rest: 60, rpe: learn ? 5 : 8 };
  return { sets: deload ? 2 : learn ? 2 : 3, lo: learn ? 10 : 8, hi: 12, rest: 90, rpe: learn ? 5.5 : 7.5 };
}
export const rpeText = r => r <= 5.5 ? 'Easy — you could do 5+ more reps' : r <= 7.5 ? 'Moderate — about 3 reps left in the tank' : 'Hard — about 1–2 reps left in the tank';

// ---------- load suggestions ----------
export function lastLog(logs, id, n = 1) {
  const out = [];
  for (let i = logs.length - 1; i >= 0 && out.length < n; i--) { const e = (logs[i].exercises || []).find(x => x.id === id && x.sets.some(s => !s.warm && s.r > 0)); if (e) out.push({ ...e, d: logs[i].d }); }
  return out;
}
export function suggestLoad(state, id, rx) {
  const ex = EX[id], p = state.profile;
  if (ex.kind !== 'reps') return { w: 0, note: '' };
  if (ex.equip === 'bodyweight' || ex.bw) return { w: 0, note: 'Bodyweight' };
  const hist = lastLog(state.logs, id, 2);
  if (!hist.length) {
    const sexF = p.sex === 'female' ? 0.7 : 1;
    const expF = p.experience === 'beginner' ? 0.85 : 1.0;
    if (ex.assist) { // starter assistance: more help for beginners and (on average) for women
      const w = roundTo(p.weightKg * Math.min(0.85, ex.start + (p.sex === 'female' ? 0.1 : 0) + (p.experience === 'beginner' ? 0.1 : 0)), ex.inc);
      return { w, first: true, note: 'Starter assistance — more weight = more help. Pick an amount where the last rep still feels easy, adjust freely.' };
    }
    const raw = ex.start * p.weightKg * sexF * expF;
    const w = Math.max(ex.inc, roundTo(raw, ex.inc));
    return { w, first: true, note: 'Starter estimate — pick a weight where the last rep still feels easy (4+ reps left). Adjust up or down freely.' };
  }
  const h = hist[0]; const work = h.sets.filter(s => !s.warm && s.r > 0);
  if (ex.assist) return assistLoad(ex, h, work, rx);
  const w = Math.max(...work.map(s => s.w));
  const allTop = work.length >= rx.sets && work.every(s => s.r >= rx.hi);
  const anyLow = work.some(s => s.r < rx.lo);
  if (h.feel === 'hard' && !allTop) return { w: Math.max(ex.inc, w - ex.inc), note: 'You said it felt hard — dropping slightly so form stays crisp.' };
  if (allTop || h.feel === 'easy' && work.every(s => s.r >= rx.lo)) return { w: w + ex.inc, up: true, note: allTop ? 'You hit the top of the rep range on every set — time to go heavier!' : 'You said it felt easy — nudging the weight up.' };
  if (anyLow && hist[1] && hist[1].sets.some(s => !s.warm && s.r < rx.lo) && Math.max(...hist[1].sets.map(s => s.w)) >= w) return { w: Math.max(ex.inc, w - ex.inc), note: 'Two tough sessions in a row at this weight — a small drop will rebuild momentum.' };
  return { w, note: 'Same weight — beat last time\'s reps (' + work.map(s => s.r).join(', ') + ').' };
}
function assistLoad(ex, h, work, rx) {
  const w = Math.min(...work.map(s => s.w));
  const allTop = work.length >= rx.sets && work.every(s => s.r >= rx.hi);
  if (h.feel === 'hard' && !allTop) return { w: w + ex.inc, note: 'You said it felt hard — adding a little assistance so form stays crisp.' };
  if (allTop || h.feel === 'easy' && work.every(s => s.r >= rx.lo)) return { w: Math.max(0, w - ex.inc), up: true, note: allTop ? 'You hit the top of the rep range on every set — use a little less assistance!' : 'You said it felt easy — taking away a little assistance.' };
  return { w, note: 'Same assistance — beat last time\'s reps (' + work.map(s => s.r).join(', ') + ').' };
}
export const warmupFor = (w, ex) => (!ex.assist && w >= ex.inc * 3 ? { w: Math.max(ex.inc, roundTo(w * 0.5, ex.inc)), r: 8 } : null);

// ---------- adaptive weekly review ----------
export function trendSeries(weights) {
  const s = [...weights].sort((a, b) => a.d.localeCompare(b.d)); const out = []; let t = null;
  s.forEach(x => { t = t == null ? x.kg : t + 0.25 * (x.kg - t); out.push({ d: x.d, kg: x.kg, trend: t }); });
  return out;
}
export function weeklyReview(state, today = dayKey()) {
  const p = state.profile; const ts = trendSeries(state.weights);
  if (ts.length < 3) return null;
  const at = k => { let r = null; ts.forEach(x => { if (x.d <= k) r = x; }); return r; };
  const now = at(today), prev = at(addDays(today, -7));
  if (!now || !prev || prev.d === now.d || diffDays(now.d, prev.d) < 5) return null;
  const rate = (now.trend - prev.trend) / (diffDays(now.d, prev.d) / 7); // kg/week
  const pct = rate / prev.trend * 100;
  const phase = state.plan?.phase || 'cut';
  let status, msg, adj = 0;
  if (phase === 'cut') {
    const tgt = (p.weightKg >= 0 ? 0.6 : 0.6);
    if (pct > -0.15) { status = 'slow'; adj = -100; msg = 'Weight trend is flat. If you\'ve been consistent for 2+ weeks, trim ~100 kcal or add 1,500 daily steps.'; }
    else if (pct < -1.1) { status = 'fast'; adj = +120; msg = 'Losing faster than recommended. Add ~120 kcal/day to protect muscle and energy.'; }
    else { status = 'good'; msg = 'On track — a steady, sustainable rate. Keep going.'; }
  } else {
    if (pct < 0.05) { status = 'slow'; adj = +120; msg = 'Weight isn\'t rising. Add ~120 kcal/day to fuel muscle growth.'; }
    else if (pct > 0.5) { status = 'fast'; adj = -120; msg = 'Gaining quickly — trim ~120 kcal/day to limit fat gain.'; }
    else { status = 'good'; msg = 'Lean-gain pace looks right.'; }
  }
  return { rate, pct, status, msg, adj, trend: now.trend };
}
