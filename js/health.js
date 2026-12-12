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

// ---------- recovery extras (opt-in; Settings → Health Connect extras, js/nativeui.js) ----------
// Daily summaries only (one number per day), stored on s.daily[d]: sleepMin, bed, wake, deepMin, remMin, lightMin,
// awakeMin, rhr, hrLow, hrv, bodyFat, leanKg. d.hcx lists the keys that came from Health Connect: an import only
// fills empty fields or refreshes its own earlier imports, so a value the user typed is never overwritten.
// Each extra asks only for its own permissions, and only when its toggle is switched on.
export const EXTRAS = {
  hcRhr: { perms: { restingHeart: true, heart: true }, any: ['restingHeart', 'heart'], name: 'Resting heart rate' },
  hcHrv: { perms: { hrv: true }, any: ['hrv'], name: 'Heart-rate variability' },
  hcBody: { perms: { bodyFat: true, leanMass: true }, any: ['bodyFat', 'leanMass'], name: 'Body fat from your scale' },
};
const has = (p, m) => !!p && typeof p[m] === 'function';
/** Switch an extra on (asks Health Connect) -> {ok, granted: {perm: bool}, reason?}. Off is handled by the caller. */
export async function enableExtra(key) {
  const p = plugin(), x = EXTRAS[key]; if (!p || !x) return { ok: false, reason: 'not_native' };
  try {
    const r = await p.requestPermission({ steps: false, ...x.perms });
    const ok = x.any.some(k => r[k]);
    if (ok) { mutate(s => { s.settings[key] = true; }); await syncRecovery(true); }
    return { ok, granted: r, reason: r.status };
  } catch (e) { return { ok: false, reason: String(e?.message || e) }; }
}
export function putImported(row, k, v) {
  const mine = Array.isArray(row.hcx) ? row.hcx : [];
  if (row[k] != null && row[k] !== '' && !mine.includes(k)) return false; // typed by the user: keep it
  row[k] = v; if (!mine.includes(k)) row.hcx = [...mine, k];
  return true;
}
const inRange = (v, lo, hi) => typeof v === 'number' && isFinite(v) && v >= lo && v <= hi;
let recAt = 0, recQ = Promise.resolve(false);
// runs are queued (never overlap), so switching on a second extra while the first is still reading still imports it
export function syncRecovery(force = false) {
  if (!force && Date.now() - recAt < 10 * 60e3) return Promise.resolve(false);
  return (recQ = recQ.catch(() => false).then(() => recRun(force)));
}
async function recRun(force) {
  const p = plugin(), s = getState(), st = s.settings;
  if (!p || !(st.hcSleep || st.hcRhr || st.hcHrv || st.hcBody) || (!force && Date.now() - recAt < 10 * 60e3)) return false;
  recAt = Date.now();
  {
    let perm = {}; try { perm = await p.hasPermission(); } catch (e) { return false; }
    const end = C.dayKey(), get = async (on, m, days) => { if (!on || !has(p, m)) return null; try { return await p[m]({ start: C.addDays(end, -days), end }); } catch (e) { return null; } };
    const [sl, rh, hr, hv, bf, lm] = await Promise.all([
      get(st.hcSleep && perm.sleep, 'getSleep', 13), // last 14 nights
      get(st.hcRhr && perm.restingHeart, 'getRestingHeartRate', 34),
      get(st.hcRhr && perm.heart, 'getHeartRate', 34),
      get(st.hcHrv && perm.hrv, 'getHrv', 34),
      get(st.hcBody && perm.bodyFat, 'getBodyFat', 60),
      get(st.hcBody && perm.leanMass, 'getLeanMass', 60),
    ]);
    let n = 0;
    mutate(S => {
      const put = (d, k, v) => { if (putImported(daily(S, d), k, v)) n++; };
      (sl?.nights || []).forEach(x => { if (!inRange(x.mins, 60, 960)) return; put(x.d, 'sleepMin', Math.round(x.mins)); if (inRange(x.bed, -720, 719)) put(x.d, 'bed', x.bed); if (inRange(x.wake, -720, 719)) put(x.d, 'wake', x.wake); [['deep', 'deepMin'], ['rem', 'remMin'], ['light', 'lightMin'], ['awake', 'awakeMin']].forEach(([a, b]) => { if (inRange(x[a], 0, 960)) put(x.d, b, Math.round(x[a])); }); });
      (rh?.days || []).forEach(x => { if (inRange(x.bpm, 30, 120)) put(x.d, 'rhr', Math.round(x.bpm)); });
      (hr?.days || []).forEach(x => { if (x.d < end && inRange(x.min, 25, 120)) put(x.d, 'hrLow', Math.round(x.min)); }); // today's minimum isn't final yet
      (hv?.days || []).forEach(x => { if (inRange(x.ms, 5, 300)) put(x.d, 'hrv', Math.round(x.ms * 10) / 10); });
      (lm?.records || []).forEach(x => { if (inRange(x.kg, 15, 200)) put(x.d, 'leanKg', Math.round(x.kg * 10) / 10); });
      const seen = new Set(S.settings.hcBfDays || []);
      (bf?.records || []).forEach(x => {
        if (!inRange(x.pct, 3, 70)) return;
        put(x.d, 'bodyFat', Math.round(x.pct * 10) / 10);
        // body measurements: add the scale reading once per day, only when the user has no body-fat value that day
        // (a deleted import is not re-added: hcBfDays remembers what was imported)
        if (seen.has(x.d) || (S.measures || []).some(m => m.d === x.d && m.bf != null)) return;
        S.measures = [...(S.measures || []), { d: x.d, bf: Math.round(x.pct * 10) / 10, bfSrc: 'hc' }].sort((a, b) => a.d.localeCompare(b.d));
        seen.add(x.d); n++;
      });
      if (bf) S.settings.hcBfDays = [...seen].sort().slice(-120);
      S.settings.hcRecAt = Date.now();
    });
    return n > 0;
  }
}
