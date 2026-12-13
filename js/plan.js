import { EX } from './exercises.js';
import { addDays, dayKey, diffDays, dow, roundTo, e1rm } from './calc.js';
import { suggest, calorieReview, trendSeries } from './engine.js';

// ---------- slot libraries (ranked candidates; first one that fits equipment/injury/level wins) ----------
const S = {
  squat: ['leg-press', 'goblet-squat', 'goblet-box-squat', 'glute-bridge'],
  squatB: ['goblet-squat', 'leg-press', 'goblet-box-squat', 'glute-bridge'],
  lunge: ['reverse-lunge', 'split-squat', 'step-up', 'leg-extension', 'glute-bridge'],
  hinge: ['db-rdl', 'glute-bridge'],
  ham: ['leg-curl', 'lying-leg-curl', 'single-leg-glute-bridge', 'glute-bridge', 'db-rdl'],
  hpush: ['chest-press-machine', 'db-bench-press', 'incline-pushup'],
  hpushB: ['db-bench-press', 'chest-press-machine', 'incline-pushup'],
  hpull: ['seated-row-machine', 'db-row', 'chest-supported-row'],
  vpull: ['lat-pulldown', 'db-row'],
  vpush: ['shoulder-press-machine', 'db-shoulder-press'],
  lateral: ['lateral-raise'],
  tri: ['tricep-pushdown', 'chair-dip', 'incline-pushup'],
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
  coreM: ['ab-crunch-machine', 'reverse-crunch', 'dead-bug', 'bird-dog'],
  backExt: ['back-extension', 'prone-superman', 'bird-dog'],
  // optional accessories / finishers: skipped when the machine isn't available
  fly: ['pec-deck', 'pushup'],
  rear: ['rear-delt-machine', 'cable-face-pull', 'prone-superman'],
  abd: ['hip-abduction', 'fire-hydrant'],
  add: ['hip-adduction'],
  calf: ['seated-calf-raise', 'leg-press-calf-raise', 'standing-calf-raise'],
  // ---- home / no equipment (profile.equip 'bodyweight'): intermediate order here, beginner order in SB ----
  hSquat: ['bodyweight-squat', 'chair-squat', 'wall-sit', 'glute-bridge'],
  hSquatB: ['bw-split-squat', 'bodyweight-squat', 'chair-squat', 'glute-bridge'],
  hLunge: ['bw-reverse-lunge', 'bw-split-squat', 'bw-lateral-lunge', 'chair-squat', 'single-leg-glute-bridge'],
  hLunge2: ['bw-lateral-lunge', 'bw-split-squat', 'bw-reverse-lunge', 'chair-squat', 'fire-hydrant'],
  hHinge: ['single-leg-glute-bridge', 'glute-bridge', 'bw-good-morning'],
  hHinge2: ['bw-good-morning', 'single-leg-glute-bridge', 'glute-bridge'],
  hPush: ['pushup', 'incline-pushup', 'knee-pushup', 'wall-pushup'],
  hPushB: ['pike-pushup', 'knee-pushup', 'incline-pushup', 'wall-pushup'],
  hTri: ['chair-dip', 'knee-pushup'],
  // pulling without gear: table rows only for experienced users (furniture must be solid; see its safety note); otherwise
  // prone supermans for the upper back, and bird dogs as the back-safe fallback
  hPull: ['table-row', 'prone-superman', 'bird-dog'],
  hPull2: ['prone-superman', 'table-row', 'bird-dog'],
  hAbd: ['fire-hydrant', 'donkey-kick'],
  hGlute: ['donkey-kick', 'fire-hydrant', 'single-leg-glute-bridge', 'glute-bridge'],
  hWall: ['wall-sit', 'chair-squat'],
  hCoreA: ['plank', 'dead-bug', 'reverse-crunch'],
  hCoreB: ['bicycle-crunch', 'dead-bug', 'bird-dog'],
  hCoreC: ['lying-leg-raise', 'reverse-crunch', 'dead-bug'],
  hCoreD: ['side-plank', 'bird-dog', 'plank'],
  hMC: ['mountain-climber', 'dead-bug', 'plank'],
};
// beginner order for home slots: easier rungs of each ladder first (missing = same as S)
const SB = {
  hSquatB: ['bw-split-squat', 'chair-squat', 'glute-bridge'],
  hLunge: ['bw-split-squat', 'chair-squat', 'single-leg-glute-bridge', 'glute-bridge'],
  hLunge2: ['bodyweight-squat', 'bw-split-squat', 'chair-squat', 'glute-bridge'],
  hHinge: ['glute-bridge', 'bw-good-morning'],
  hHinge2: ['bw-good-morning', 'glute-bridge'],
  hPush: ['incline-pushup', 'wall-pushup'],
  hPushB: ['incline-pushup', 'wall-pushup'],
  hTri: [],
  hPull2: ['bird-dog', 'prone-superman'],
  hCoreA: ['dead-bug', 'plank'],
  hCoreB: ['dead-bug', 'bird-dog'],
  hCoreC: ['reverse-crunch', 'dead-bug'],
};
const ROLE = { squat: 'c', squatB: 'c', lunge: 'c', hinge: 'c', ham: 'i', hpush: 'c', hpushB: 'c', hpull: 'c', vpull: 'c', vpush: 'c', lateral: 'i', tri: 'i', bi: 'i', coreA: 'core', coreB: 'core', coreC: 'core', squatX: 'c', hingeX: 'c', hpushX: 'c', vpushX: 'c',
  squatH: 'c', squatS: 'c', hingeT: 'c', hpushI: 'c', hpullC: 'c', vpullB: 'c', biP: 'i', coreM: 'core', backExt: 'i', fly: 'i', rear: 'i', abd: 'i', add: 'i', calf: 'i',
  hSquat: 'c', hSquatB: 'c', hLunge: 'c', hLunge2: 'c', hHinge: 'c', hHinge2: 'c', hPush: 'c', hPushB: 'c', hPull: 'c', hPull2: 'c', hTri: 'i', hAbd: 'i', hGlute: 'i', hWall: 'i',
  hCoreA: 'core', hCoreB: 'core', hCoreC: 'core', hCoreD: 'core', hMC: 'core' };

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
// Home (no equipment): full-body days so every session hits legs, push, pull/back and core; same templates for both
// phases (prescribe() sets reps/rest/effort per phase). Day E is a lighter full-body + conditioning day.
const HOME_DAYS = [['A', 'Full Body A', ['hSquat', 'hPush', 'hPull', 'hHinge', 'hAbd', 'hCoreA']], ['B', 'Full Body B', ['hLunge', 'hPushB', 'hPull2', 'hHinge2', 'calf', 'hCoreB']],
  ['C', 'Full Body C', ['hLunge2', 'hPush', 'hPull', 'hGlute', 'hTri', 'hWall', 'hCoreC']], ['D', 'Full Body D', ['hSquatB', 'hPushB', 'hPull2', 'hHinge2', 'hGlute', 'hCoreD']],
  ['E', 'Full Body E (lighter) + Conditioning', ['hSquat', 'hPush', 'hPull2', 'hAbd', 'hMC', 'hCoreB']]];
const FILL = ['glute-bridge', 'dead-bug', 'bird-dog', 'standing-calf-raise', 'plank', 'wall-pushup', 'reverse-crunch', 'chair-squat'];
const LAYOUT = { 2: [0, 3], 3: [0, 2, 4], 4: [0, 1, 3, 4], 5: [0, 1, 2, 4, 5] };

const LEVEL_CAP = { beginner: 2, intermediate: 3 };
const EQUIP_OK = { gym: ['machine', 'dumbbell', 'barbell', 'cable', 'bodyweight', 'cardio'], dumbbells: ['dumbbell', 'bodyweight', 'cardio'], bodyweight: ['bodyweight', 'cardio'] };

export function allowed(ex, prof, phase) {
  if (!EQUIP_OK[prof.equip || 'gym'].includes(ex.equip)) return false;
  if (ex.equip === 'barbell' && !(prof.barbell && phase === 'build' && (prof.equip || 'gym') === 'gym')) return false;
  if ((prof.injuries || []).some(i => ex.avoid.includes(i))) return false;
  return ex.level <= (LEVEL_CAP[prof.experience] || 2);
}
function pick(slot, prof, phase, used, avoid) {
  const list = (prof.experience !== 'intermediate' && SB[slot]) || S[slot];
  // prefer not to stack two rungs of the same bodyweight ladder in one session (e.g. glute bridge + single-leg bridge)
  const bwl = e => e.equip === 'bodyweight' && e.pattern !== 'core';
  const near = id => bwl(EX[id]) && [...used].some(u => bwl(EX[u]) && (EX[u].regress === id || EX[id].regress === u));
  if (avoid) for (const id of list) { const ex = EX[id]; if (!used.has(id) && !avoid.has(id) && !near(id) && allowed(ex, prof, phase)) return id; }
  for (const id of list) { const ex = EX[id]; if (!used.has(id) && !near(id) && allowed(ex, prof, phase)) return id; }
  return null; // nothing new fits (equipment/injury/level): skip the slot rather than repeat an exercise
}
// Gym: the machines. Home (dumbbells / no gear): walking first (best for steps), then low-impact indoor options.
export const HOME_CARDIO = ['brisk-walk', 'march-in-place', 'step-jacks', 'shadow-boxing', 'stair-climb'];
export const cardioChoices = prof => {
  const g = (prof.equip || 'gym') === 'gym';
  const ok = (g ? ['treadmill-incline-walk', 'stationary-bike', 'elliptical'] : HOME_CARDIO).map(id => EX[id]).filter(e => !(prof.injuries || []).some(i => e.avoid.includes(i))).map(e => e.id);
  return ok.length ? ok : ['brisk-walk'];
};

export function generatePlan(prof, phase = prof.phase || 'cut', startKey = dayKey()) {
  const wd = [...new Set((prof.workDays || []).map(Number).filter(d => d >= 0 && d <= 6))].sort((a, b) => a - b).slice(0, 5);
  const days = wd.length >= 2 ? wd.length : Math.max(2, Math.min(5, prof.days || 3));
  const tpl = prof.equip === 'bodyweight' ? HOME_DAYS.slice(0, days) : phase === 'build' ? BUILD[Math.max(3, days)] : FAT[Math.min(days, 4)];
  const sessions = {};
  const build = (slots, avoid) => {
    const used = new Set(); const items = [];
    slots.forEach(sl => { const id = pick(sl, prof, phase, used, avoid); if (id) { used.add(id); items.push({ id, role: ROLE[sl] }); } });
    // very limited setups (e.g. bodyweight + wrist issues) can leave a session almost empty: top it up with safe basics
    const fill = avoid ? [...FILL.filter(id => !avoid.has(id)), ...FILL.filter(id => avoid.has(id))] : FILL;
    for (const id of fill) { if (items.length >= 3) break; if (!used.has(id) && allowed(EX[id], prof, phase)) { used.add(id); items.push({ id, role: EX[id].pattern === 'core' ? 'core' : 'i' }); } }
    return items;
  };
  const sig = items => items.map(i => i.id).sort().join();
  tpl.forEach(([key, name, slots]) => {
    let items = build(slots);
    // limited equipment/injuries can collapse two days into the same list: re-pick, preferring exercises other days don't use
    const prev = Object.values(sessions);
    if (prev.some(x => sig(x.items) === sig(items))) {
      const alt = build(slots, new Set(prev.flatMap(x => x.items.map(i => i.id))));
      if (!prev.some(x => sig(x.items) === sig(alt))) items = alt;
      else { const order = [...items].reverse(); if (order.length > 1) items = order; } // same pool: at least vary the order
    }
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
  const chosen = Array.isArray(prof.cardioDays) ? prof.cardioDays.map(Number).filter(d => free.includes(d)) : null; // user-picked cardio days (may be empty = none)
  (chosen || order.slice(0, wantCardio)).forEach(d => { sched[d] = { dow: d, type: 'cardio' }; });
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
  const per = ex.side === 'leg' ? 'per leg' : ex.side === 'side' ? 'per side' : '';
  if (ex.kind === 'time') {
    const [h0, h1] = ex.hold || [20, 60];
    const secs = Math.min(h1, h0 + 5 * Math.floor((week - 1) / 1.5));
    return { sets: deload ? 2 : 3, kind: 'time', secs, rest: 45, note: ex.pattern === 'carry' ? 'Walk tall and slow, shoulders down. Stop when your grip or posture slips.' : ex.id === 'mountain-climber' ? 'Steady steps, hips level. Slow down rather than lose form.' : 'Hold with perfect form. Stop when your hips sag.' + (per ? ' Time is ' + per + '.' : '') };
  }
  if (ex.kind === 'cardio') return { kind: 'cardio' };
  if (ex.pattern === 'core') { const [lo, hi] = ex.reps || [8, 12]; return { sets: deload ? 2 : learn ? 2 : 3, lo, hi, rest: 45, rpe: 6, note: per ? 'reps ' + per : '' }; }
  // bodyweight with a rep range (home exercises, push-ups, bridges, calf raises): more reps, slow tempo, stop 1–3 reps short of
  // failure; progress by reps, then tempo/pauses, then the next variation (engine.js BW_NEXT)
  if (ex.reps && ex.equip === 'bodyweight') {
    const [lo, hi] = ex.reps, main = role === 'c', build = phase === 'build';
    const sets = deload ? 2 : learn ? 2 : build && main ? 4 : 3;
    return { sets, lo, hi, rest: main ? (build ? 90 : 75) : 45, rpe: deload ? 6 : learn ? 5.5 : build ? 8.5 : 7.5, bw: true, note: [per && 'reps ' + per, 'Slow lowering; stop with 1–3 good reps left'].filter(Boolean).join(' · ') };
  }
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
// Adaptive load suggestion (see engine.js): equipment-aware increments, feel/RPE history, gap re-entry, deloads, resets.
// ctx: { today, units, deload } — all optional, so older callers keep working.
export function suggestLoad(state, id, rx, ctx = {}) { return suggest(state, id, rx, ctx); }
export const warmupFor = (w, ex) => (!ex.assist && w >= ex.inc * 3 ? { w: Math.max(ex.inc, roundTo(w * 0.5, ex.inc)), r: 8 } : null);

// ---------- adaptive weekly review ----------
export { trendSeries };
// Calorie feedback loop (engine.calorieReview): 14-day regression on raw weigh-ins, water-noise aware, waits 2 weeks
// before judging, needs 2 flat weeks before trimming, never goes below the safe floor, suggests diet breaks on long cuts.
export function weeklyReview(state, today = dayKey()) { return calorieReview(state, today); }
