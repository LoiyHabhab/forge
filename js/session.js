// Builds a guided workout (pure, no DOM) — shared by workout.js and dev/test-engine.mjs.
import { EX } from './exercises.js';
import { prescribe, isDeload } from './plan.js';
import { suggest, roundLoad, warmupSets, readinessAdjust, exerciseHistory, readiness } from './engine.js';

const REGION = { squat: 'lower', lunge: 'lower', hinge: 'lower', 'iso-quad': 'lower', 'iso-ham': 'lower', 'iso-calf': 'lower', 'iso-abd': 'lower', 'iso-add': 'lower', hpush: 'push', vpush: 'push', 'iso-chest': 'push', 'iso-delt': 'push', 'iso-tri': 'push', hpull: 'pull', vpull: 'pull', 'iso-bi': 'pull', 'iso-reardelt': 'pull' };
const isBW = ex => ex.equip === 'bodyweight' || !!ex.bw;

// opts: { today, week, units, prefs }
export function buildItems(state, sessKey, opts = {}) {
  const ctx = { warmed: new Set(), first: true };
  return state.plan.sessions[sessKey].items.map(it => makeItem(state, it, opts, ctx));
}
// One guided-workout item from a plan item ({ id, role, rx? }). ctx tracks warm-up state across the session.
export function makeItem(state, it, opts = {}, ctx = { warmed: new Set(), first: false }) {
  const plan = state.plan, p = state.profile, week = opts.week || 1;
  const units = opts.units || state.settings?.units || 'kg', prefs = opts.prefs || state.exPrefs || {};
  const rx = prescribe(it, week, plan.phase, p), ex = EX[it.id];
  const sug = suggest(state, it.id, rx, { today: opts.today, units, deload: isDeload(week), prefs });
  const hist = exerciseHistory(state.logs, it.id), prev = hist[hist.length - 1];
  // loaded holds/carries (e.g. farmer's carry): keep last weight, or start light (~15% bodyweight per hand)
  if (ex.kind === 'time' && ex.equip !== 'bodyweight') { const w = prev?.topW > 0 ? prev.topW : roundLoad((p.weightKg || 70) * (ex.start || 0.15), ex, units, prefs, 'down'); Object.assign(sug, { w, holdW: w, note: prev ? 'Same weight — walk tall for the full time.' : 'Starter weight — pick dumbbells you can hold with an upright posture for the whole time.' }); }
  const loaded = ex.kind === 'reps' && !isBW(ex) && sug.w > 0;
  let wu = null;
  if (loaded && it.role === 'c') { const reg = REGION[ex.pattern] || ex.pattern; wu = { first: ctx.first, feeler: ctx.warmed.has(reg) }; ctx.warmed.add(reg); ctx.first = false; }
  const item = {
    id: it.id, role: it.role, rx, wu,
    sug: { note: sug.note || '', why: sug.why || null, first: !!sug.first, up: !!sug.up, down: !!sug.down, upgrade: sug.upgrade || null, mastered: !!sug.mastered },
    base: { sets: rx.sets, w: sug.w, holdW: sug.holdW ?? sug.w, up: !!sug.up },
    adj: sug.adj || null, planW: sug.adj ? sug.holdW : undefined,
    prevReps: prev ? prev.work.map(s => s.r) : [], prevNote: prev?.note || '',
    best: hist.length ? Math.max(...hist.map(h => h.best)) : null,
    sets: [], feel: null, skipped: false, note: '',
  };
  fillSets(item, rx.sets, sug.w, units, prefs);
  return item;
}
// (re)build an item's set list for a working weight & set count; keeps the warm-up ramp in step with the load.
export function fillSets(item, nSets, w, units = 'kg', prefs) {
  const ex = EX[item.id], rx = item.rx, timeEx = ex.kind === 'time';
  const sets = item.wu ? warmupSets(w, ex, { units, prefs, first: item.wu.first, feeler: item.wu.feeler }).map(s => ({ ...s, warm: true, done: false })) : [];
  const up = item.sug.up && !item.adj;
  for (let i = 0; i < nSets; i++) {
    const last = item.prevReps[i] ?? item.prevReps[item.prevReps.length - 1];
    const r = timeEx ? rx.secs : last == null ? rx.hi : up || item.sug.why === 'gap' || item.sug.why === 'reset' ? rx.lo : Math.min(rx.hi, Math.max(rx.lo, last + (item.sug.down || item.adj ? 0 : 1)));
    sets.push({ w: ex.kind === 'reps' || ex.equip !== 'bodyweight' ? w : 0, r, done: false });
  }
  item.sets = sets;
}
// Apply a readiness check-in to exercises that haven't been started yet. Returns the readiness summary.
export function applyReadiness(items, answers, units = 'kg', prefs) {
  const rd = readiness(answers), mode = rd?.mode || 'normal';
  items.forEach(it => {
    if (it.sets.some(s => s.done) || it.skipped) return;
    const ex = EX[it.id], adj = readinessAdjust(it.base, mode, ex, units, prefs);
    it.rmode = mode === 'normal' ? null : mode;
    if (it.rmode) { it.adj = it.rmode; it.planW = it.base.holdW; } else if (it.adj === 'easy' || it.adj === 'recover') { it.adj = null; it.planW = undefined; }
    fillSets(it, adj.sets, adj.w, units, prefs);
  });
  return rd;
}
// Log entry for one exercise (what workout.js saves and what the engine reads back).
export function logEntry(it) {
  const sets = it.sets.filter(x => x.done).map(x => ({ w: x.w, r: x.r, warm: !!x.warm }));
  const e = { id: it.id, sets, feel: it.feel };
  if (it.note) e.note = it.note;
  if (it.adj) { e.adj = it.adj; e.planW = it.planW ?? it.base?.holdW; }
  return e;
}
