import { dayKey } from './calc.js';
const KEY = 'forge.gym.v1';
export const blank = () => ({ v: 1, profile: null, plan: null, weights: [], measures: [], logs: [], daily: {}, food: { log: {}, custom: [], fav: [], recent: [] }, settings: { units: 'kg', sound: true, vibrate: true }, calAdjust: 0, active: null, dismissed: {}, created: Date.now() });
let state = blank();
const subs = new Set();
let t = null;
export const getState = () => state;
export function load() {
  try { const raw = localStorage.getItem(KEY); if (raw) state = { ...blank(), ...JSON.parse(raw) }; } catch (e) { console.warn('load failed', e); }
  try { navigator.storage?.persist?.(); } catch (e) {}
  return state;
}
export function save(immediate) {
  clearTimeout(t);
  const run = () => { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) { console.warn('save failed', e); } };
  if (immediate) run(); else t = setTimeout(run, 150);
  subs.forEach(f => f(state));
}
export const onChange = f => (subs.add(f), () => subs.delete(f));
export function mutate(fn) { fn(state); save(); }
export function replaceAll(s) { state = { ...blank(), ...s }; save(true); }
export function reset() { state = blank(); save(true); }
export const exportJSON = () => JSON.stringify({ ...state, settings: { ...state.settings, aiKey: undefined } }, null, 1);
export function addWeight(kg, d = dayKey()) {
  mutate(s => { const i = s.weights.findIndex(w => w.d === d); if (i >= 0) s.weights[i].kg = kg; else s.weights.push({ d, kg }); s.weights.sort((a, b) => a.d.localeCompare(b.d)); if (s.profile) s.profile.weightKg = s.weights[s.weights.length - 1].kg; });
}
export const latestWeight = s => s.weights.length ? s.weights[s.weights.length - 1].kg : s.profile?.weightKg;
export const daily = (s, d = dayKey()) => s.daily[d] || (s.daily[d] = { kcal: 0, protein: 0, water: 0, steps: 0 });
