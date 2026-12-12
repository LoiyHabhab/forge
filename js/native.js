// Android-app-only features (ForgeNative plugin). All helpers are safe no-ops in a browser.
import { getState, mutate } from './store.js';
import * as C from './calc.js';
const P = () => window.Capacitor?.Plugins?.ForgeNative || null;
export const hasNative = () => !!P();

export async function saveBackup(text, name) {
  const p = P();
  if (p) { try { const r = await p.saveFile({ name, mime: 'application/json', text }); return { ok: true, path: r.path }; } catch (e) { try { await p.shareFile({ name, mime: 'application/json', text }); return { ok: true, shared: true }; } catch (e2) { return { ok: false }; } } }
  const b = new Blob([text], { type: 'application/json' }), a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = name; a.click(); return { ok: true };
}
export const shareBackup = async (text, name) => { const p = P(); if (!p) return saveBackup(text, name); try { await p.shareFile({ name, mime: 'application/json', text }); return { ok: true }; } catch (e) { return { ok: false }; } };

export const DEFAULT_REMINDERS = { workout: { on: false, time: '17:30' }, weigh: { on: false, time: '07:30' }, water: { on: false, time: '14:00' } };
export function reminderList(s) {
  const r = { ...DEFAULT_REMINDERS, ...(s.settings.reminders || {}) }, out = [], ps = s.plan?.sched || [];
  const hm = t => t.split(':').map(Number);
  if (r.workout.on) { const days = ps.filter(x => x.type !== 'rest').map(x => x.dow + 1); const [hh, mm] = hm(r.workout.time); out.push({ id: 1, hour: hh, minute: mm, days, title: 'Time to train 💪', body: "Today's workout is ready — it only takes ~40 minutes." }); }
  if (r.weigh.on) { const [hh, mm] = hm(r.weigh.time); out.push({ id: 2, hour: hh, minute: mm, days: [1, 4], title: 'Weigh-in', body: 'Quick morning weigh-in keeps your plan accurate.' }); }
  if (r.water.on) { const [hh, mm] = hm(r.water.time); out.push({ id: 3, hour: hh, minute: mm, days: [], title: 'Hydrate 💧', body: 'Grab a glass of water and log your steps.' }); }
  return out;
}
export async function syncReminders() {
  const p = P(); if (!p) return;
  const list = reminderList(getState());
  try { if (list.length) { if (!(await p.hasNotificationPermission()).granted) { const g = await p.requestNotificationPermission(); if (!g.granted) return false; } await p.scheduleReminders({ reminders: list }); } else await p.cancelReminders(); return true; } catch (e) { console.warn(e); return false; }
}
export const restNotify = (secs) => { const p = P(); if (p) p.notifyAt({ id: 100, atEpochMs: Date.now() + secs * 1000, title: 'Rest over 💥', body: 'Next set — go!' }).catch(() => {}); };
export const restCancel = () => { P()?.cancelNotify({ id: 100 }).catch(() => {}); };
export const buzz = pat => { const p = P(); if (p) p.vibrate({ pattern: pat }).catch(() => {}); else try { navigator.vibrate?.(pat); } catch (e) {} };
