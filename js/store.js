import { dayKey } from './calc.js';
import { EX } from './exercises.js';
const KEY = 'forge.gym.v1';
const PREV = 'forge.gym.prev'; // last-known-good on-device snapshot (refreshed at most once a day)
// Schema history: 1 = original; 2 = migrate() normalisation, plan overrides/edit flags, backup bookkeeping.
export const SCHEMA = 2;
export const blank = () => ({ v: SCHEMA, profile: null, plan: null, weights: [], measures: [], logs: [], daily: {}, food: { log: {}, custom: [], fav: [], recent: [] }, settings: { units: 'kg', sound: true, vibrate: true }, calAdjust: 0, active: null, dismissed: {}, created: Date.now() });
let state = blank();
const subs = new Set();
let t = null, dirty = false;
// Set when localStorage held data we could not read. While set, nothing is written back so the raw text survives.
export let loadError = null;
const errSubs = new Set();
export const onSaveError = f => (errSubs.add(f), () => errSubs.delete(f));
export const getState = () => state;

const isObj = x => !!x && typeof x === 'object' && !Array.isArray(x);
const isKey = k => typeof k === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(k);
const num = (v, d = 0) => (v !== null && v !== '' && Number.isFinite(+v) ? +v : d);
const addDaysLocal = (key, n) => { const [y, m, d] = key.split('-').map(Number); return dayKey(new Date(y, m - 1, d + n)); };

// Normalise any stored/imported state into the current schema. Never throws on odd shapes; drops what it can't use.
export function migrate(input) {
  const b = blank(), s = { ...b, ...(isObj(input) ? input : {}) };
  s.settings = { ...b.settings, ...(isObj(s.settings) ? s.settings : {}) };
  s.dismissed = isObj(s.dismissed) ? s.dismissed : {};
  if (b.food) s.food = isObj(s.food) ? { ...b.food, ...s.food, log: isObj(s.food.log) ? s.food.log : {} } : b.food;
  s.daily = isObj(s.daily) ? s.daily : {};
  // compact: drop empty daily rows (views create them lazily on read) and malformed keys
  for (const k of Object.keys(s.daily)) { const d = s.daily[k]; if (!isKey(k) || !isObj(d) || !(d.kcal || d.protein || d.water || d.steps || d.sleepMin || d.rhr || d.hrLow || d.hrv || d.bodyFat || d.leanKg)) delete s.daily[k]; else for (const f of ['kcal', 'protein', 'water', 'steps']) d[f] = Math.max(0, num(d[f])); } // views add to these: never NaN
  s.weights = (Array.isArray(s.weights) ? s.weights : []).filter(w => isObj(w) && isKey(w.d) && num(w.kg) > 20 && num(w.kg) < 500).map(w => ({ ...w, kg: +w.kg }));
  { const m = new Map(); s.weights.forEach(w => m.set(w.d, w)); s.weights = [...m.values()].sort((a, c) => a.d.localeCompare(c.d)); }
  s.measures = (Array.isArray(s.measures) ? s.measures : []).filter(m => isObj(m) && isKey(m.d));
  s.logs = (Array.isArray(s.logs) ? s.logs : []).filter(l => isObj(l) && isKey(l.d))
    .map((l, i) => ({ ...l, id: l.id ? String(l.id) : 'm' + i + Date.now().toString(36), name: l.name || (l.type === 'cardio' ? 'Cardio' : 'Workout'), ...(l.exercises !== undefined ? { exercises: Array.isArray(l.exercises) ? l.exercises.filter(e => isObj(e) && Array.isArray(e.sets)) : [] } : {}) }))
    .sort((a, c) => a.d.localeCompare(c.d));
  if (Array.isArray(s.coach)) s.coach = s.coach.slice(-100); else delete s.coach;
  if (!Array.isArray(s.aiLog)) delete s.aiLog;
  s.calAdjust = Math.max(-600, Math.min(600, num(s.calAdjust)));
  // profile: unusable without the numbers every calculation needs -> back to onboarding (history is kept)
  if (isObj(s.profile)) {
    const p = s.profile;
    if (!(num(p.weightKg) > 20 && num(p.heightCm) > 80 && num(p.age) > 5)) s.profile = null;
    else { p.weightKg = +p.weightKg; p.heightCm = +p.heightCm; p.age = +p.age; p.injuries = Array.isArray(p.injuries) ? p.injuries : []; p.equip = ['gym', 'dumbbells', 'bodyweight'].includes(p.equip) ? p.equip : 'gym'; p.experience = p.experience || 'beginner'; p.activity = p.activity || 'light'; p.sex = p.sex === 'male' ? 'male' : 'female'; if (!(num(p.goalKg) > 20)) p.goalKg = p.weightKg; }
  } else s.profile = null;
  s.plan = validPlan(s.plan) ? fixPlan(s.plan) : null;
  if (s.profile && !s.weights.length) s.weights = [{ d: s.plan?.start || dayKey(), kg: s.profile.weightKg }];
  if (s.active && !(isObj(s.active) && (s.active.type === 'cardio' ? isObj(s.active.cardio) : Array.isArray(s.active.items) && s.active.items.every(it => EX[it?.id])))) s.active = null;
  s.v = SCHEMA;
  return s;
}
function validPlan(p) { return isObj(p) && Array.isArray(p.sched) && p.sched.length === 7 && isObj(p.sessions) && isKey(p.start); }
function fixPlan(p) {
  for (const k of Object.keys(p.sessions)) { const ss = p.sessions[k]; if (!isObj(ss) || !Array.isArray(ss.items)) { delete p.sessions[k]; continue; } ss.key = k; ss.name = ss.name || 'Workout ' + k; ss.items = ss.items.filter(it => isObj(it) && EX[it.id]); }
  p.sched = p.sched.map((e, i) => { const x = isObj(e) ? { ...e, dow: i } : { dow: i, type: 'rest' }; if (!['lift', 'cardio', 'rest'].includes(x.type) || (x.type === 'lift' && !p.sessions[x.session]?.items.length)) return { dow: i, type: 'rest' }; return x; });
  if (!EX[p.cardio]) p.cardio = Object.values(EX).find(e => e.equip === 'cardio')?.id;
  // per-date overrides (skip today / move a workout): keep only recent, well-formed ones
  if (isObj(p.over)) { const cut = addDaysLocal(dayKey(), -21); for (const k of Object.keys(p.over)) { const o = p.over[k]; if (!isKey(k) || k < cut || !isObj(o) || (o.type === 'lift' && !p.sessions[o.session])) delete p.over[k]; } } else delete p.over;
  return p;
}

export function load() {
  let raw = null;
  try { raw = localStorage.getItem(KEY); } catch (e) { loadError = { kind: 'storage', raw: null, error: String(e?.message || e) }; }
  if (raw) {
    try { const j = JSON.parse(raw); if (!isObj(j)) throw new Error('Saved data is not an object'); state = migrate(j); snapshotPrev(raw); const out = JSON.stringify(state); if (out !== raw) try { localStorage.setItem(KEY, out); } catch (e) {} }
    catch (e) { console.warn('load failed', e); loadError = { kind: 'corrupt', raw, error: String(e?.message || e) }; state = blank(); }
  }
  try { navigator.storage?.persist?.(); } catch (e) {}
  return state;
}
function snapshotPrev(raw) {
  try { const p = JSON.parse(localStorage.getItem(PREV) || 'null'); if (p && p.day === dayKey()) return; localStorage.setItem(PREV, JSON.stringify({ day: dayKey(), at: Date.now(), raw })); } catch (e) { try { localStorage.removeItem(PREV); } catch (e2) {} }
}
// The on-device snapshot (data as it was at the first launch of an earlier day), if one exists and parses.
export function prevSnapshot() {
  try { const p = JSON.parse(localStorage.getItem(PREV) || 'null'); if (!p?.raw) return null; const j = JSON.parse(p.raw); return isObj(j) && j.profile ? { at: p.at, day: p.day, data: j } : null; } catch (e) { return null; }
}
function write() {
  dirty = false;
  if (loadError?.kind === 'corrupt') return; // never overwrite unreadable data until the user has chosen what to do
  const txt = JSON.stringify(state);
  try { localStorage.setItem(KEY, txt); }
  catch (e) {
    // storage full: drop the snapshot copy first, then retry once
    try { localStorage.removeItem(PREV); localStorage.setItem(KEY, txt); return; } catch (e2) {}
    console.warn('save failed', e); errSubs.forEach(f => f(e));
  }
}
export function save(immediate) {
  clearTimeout(t); dirty = true;
  if (immediate) write(); else t = setTimeout(write, 150);
  subs.forEach(f => f(state));
}
export function flush() { if (dirty) { clearTimeout(t); write(); } }
// A pending debounced save must land before the page is hidden or killed (Android may kill a backgrounded WebView).
try { addEventListener('pagehide', flush); document.addEventListener('visibilitychange', () => { if (document.hidden) flush(); }); } catch (e) {}
export const onChange = f => (subs.add(f), () => subs.delete(f));
export function mutate(fn) { fn(state); save(); }
export function replaceAll(s) { state = migrate(s); loadError = null; save(true); }
export function reset() { state = blank(); loadError = null; save(true); }
export const exportJSON = () => JSON.stringify({ ...state, settings: { ...state.settings, aiKey: undefined } }, null, 1);
// Characters currently held in localStorage by the app (data + snapshot).
export const storedBytes = () => { try { return (localStorage.getItem(KEY) || '').length + (localStorage.getItem(PREV) || '').length; } catch (e) { return 0; } };
export function addWeight(kg, d = dayKey()) {
  mutate(s => { const i = s.weights.findIndex(w => w.d === d); if (i >= 0) s.weights[i].kg = kg; else s.weights.push({ d, kg }); s.weights.sort((a, b) => a.d.localeCompare(b.d)); if (s.profile) s.profile.weightKg = s.weights[s.weights.length - 1].kg; });
}
export const latestWeight = s => s.weights.length ? s.weights[s.weights.length - 1].kg : s.profile?.weightKg;
export const daily = (s, d = dayKey()) => s.daily[d] || (s.daily[d] = { kcal: 0, protein: 0, water: 0, steps: 0 });
