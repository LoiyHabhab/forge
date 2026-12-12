// Bridge to the native Forge Android app (Health Connect → Samsung Health / Galaxy Watch steps).
// In a normal browser/PWA the plugin doesn't exist and everything here is a no-op.
import { getState, mutate, daily, addWeight } from './store.js';
import * as C from './calc.js';

export const plugin = () => window.Capacitor?.Plugins?.ForgeHealth || null;
export const isNative = () => !!plugin();
let busy = false, lastRun = 0;
export const APK_URL = 'forge.apk';

export async function status() {
  const p = plugin(); if (!p) return { native: false };
  try { const a = await p.isAvailable(); const g = a.available ? await p.hasPermission() : { granted: false }; return { native: true, ...a, granted: !!g.granted }; }
  catch (e) { return { native: true, available: false, status: 'error', error: String(e?.message || e), granted: false }; }
}
export async function connect() {
  const p = plugin(); if (!p) return { ok: false, reason: 'not_native' };
  try { const r = await p.requestPermission(); if (r.granted) { mutate(s => { s.settings.stepsAuto = true; }); await syncSteps(true); } return { ok: !!r.granted, reason: r.status }; }
  catch (e) { return { ok: false, reason: String(e?.message || e) }; }
}
export async function syncSteps(force = false, days = 14) {
  const p = plugin(), s = getState();
  if (!p || !s.settings.stepsAuto || busy || (!force && Date.now() - lastRun < 60000)) return false;
  busy = true;
  try {
    if (!(await p.hasPermission()).granted) return false;
    const end = C.dayKey(), start = C.addDays(end, -days);
    const r = await p.getSteps({ start, end });
    mutate(st => { (r.days || []).forEach(x => { const d = daily(st, x.d); if (x.steps >= 0) { d.steps = Math.round(x.steps); d.stepsAuto = true; } }); st.settings.stepsSyncedAt = Date.now(); });
    lastRun = Date.now(); return true;
  } catch (e) { console.warn('step sync failed', e); return false; } finally { busy = false; }
}

export async function enableWeight() {
  const p = plugin(); if (!p) return false;
  try { const r = await p.requestPermission({ weight: true }); if (r.weight) { mutate(s => { s.settings.weightAuto = true; }); await syncWeight(true); return true; } } catch (e) {}
  return false;
}
// true while weights read from Health Connect are being added, so nativeui.js doesn't write them back
export let importingWeights = false;
export async function syncWeight(force = false) {
  const p = plugin(), s = getState(); if (!p || !s.settings.weightAuto) return false;
  try {
    if (!(await p.hasPermission()).weight) return false;
    const end = C.dayKey(), r = await p.getWeight({ start: C.addDays(end, -60), end });
    importingWeights = true;
    try { (r.records || []).forEach(x => { if (x.kg > 25 && x.kg < 400) addWeight(x.kg, x.d); }); } finally { importingWeights = false; }
    return !!(r.records || []).length;
  } catch (e) { return false; }
}
