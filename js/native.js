// Android-app-only features (ForgeNative plugin). All helpers are safe no-ops in a browser.
import { getState, mutate } from './store.js';
import * as C from './calc.js';
import { assess } from './recoverylogic.js';
const P = () => window.Capacitor?.Plugins?.ForgeNative || null;
export const hasNative = () => !!P();

export async function saveBackup(text, name, mime = 'application/json') {
  const p = P();
  if (p) { try { const r = await p.saveFile({ name, mime, text }); return { ok: true, path: r.path }; } catch (e) { try { await p.shareFile({ name, mime, text }); return { ok: true, shared: true }; } catch (e2) { return { ok: false }; } } }
  const b = new Blob([text], { type: mime }), a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = name; a.click(); return { ok: true };
}
export const shareBackup = async (text, name, mime = 'application/json') => { const p = P(); if (!p) return saveBackup(text, name, mime); try { await p.shareFile({ name, mime, text }); return { ok: true }; } catch (e) { return { ok: false }; } };
// Binary files (images): base64 payload. Android writes to Downloads / opens the share sheet; browser callers fall back themselves.
export async function saveBinary(base64, name, mime) { const p = P(); if (!p) return { ok: false }; try { const r = await p.saveFile({ name, mime, base64 }); return { ok: true, path: r.path }; } catch (e) { return { ok: false }; } }
export async function shareBinary(base64, name, mime) { const p = P(); if (!p) return { ok: false }; try { await p.shareFile({ name, mime, base64 }); return { ok: true, shared: true }; } catch (e) { return { ok: false }; } }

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

// ---- ongoing workout notification (mirrors to Galaxy Watch) ----
let wkOn = false;
export function wkShow(p) { const n = P(); if (!n) return; (wkOn ? n.updateWorkout(p) : n.showWorkout(p)).catch(() => {}); wkOn = true; }
// force: also clear a notification / watch workout screen left behind by an earlier process (app killed mid-workout).
export function wkHide(force) { const n = P(); if (n && (wkOn || force)) n.hideWorkout().catch(() => {}); wkOn = false; }
export async function wkActions(cb) {
  const n = P(); if (!n) return () => {};
  // Older APKs both queued and emitted a notification-button tap, so the queue could replay a tap that was already
  // handled: pass the tap's timestamp (`at`) through so the caller applies each tap once whatever the APK version.
  const h = n.addListener?.('workoutAction', e => cb(e.id, +e.at || 0));
  try { const r = await n.consumeActions(); (r.actions || []).forEach(a => cb(a.id, +a.at || 0)); } catch (e) {}
  return () => { try { h?.remove?.(); } catch (e) {} };
}

// ---- Galaxy Watch app (Wear OS companion, android-app/android/wear) ----
// The watch mirrors the workout notification payload above; these are only for Settings → Galaxy Watch.
export async function watchStatus() {
  const n = P(); if (!n || typeof n.getWatchStatus !== 'function') return null;
  try { return await n.getWatchStatus(); } catch (e) { return { available: false, connected: false, appInstalled: false }; }
}
export const syncWatch = () => { const n = P(); if (n && typeof n.syncWatch === 'function') return n.syncWatch().then(() => true, () => false); return Promise.resolve(false); };

// ---- home-screen widgets ----
import { streak, entryFor, doneOn } from './views1.js';
import { weekNumber, mondayOf } from './plan.js';
import { latestWeight } from './store.js';
export function widgetData(s) {
  if (!s.profile || !s.plan) return null;
  const today = C.dayKey(), mon = mondayOf(today), sched = s.plan.sched, tg = C.stateTargets(s, latestWeight(s));
  const e = entryFor(s, today), names = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
  const doneOn = k => s.logs.some(l => l.d === k);
  const week = names.map((l, i) => { const k = C.addDays(mon, i), en = entryFor(s, k); let st = 'rest'; if (en.type !== 'rest') st = doneOn(k) ? 'done' : k === today ? 'today' : k < today && k >= s.plan.start ? 'missed' : 'planned'; else if (k === today) st = 'today'; return { l, s: st }; });
  const trained = doneOn(today), sess = e.type === 'lift' ? s.plan.sessions[e.session] : null;
  const steps = (s.daily[today] || {}).steps || 0;
  return { name: s.profile.name || '', streak: streak(s), trainedToday: trained, todayType: e.type, todayDone: e.type === 'rest' ? false : trained,
    todayTitle: sess ? sess.name : e.type === 'cardio' ? 'Cardio · easy pace' : 'Rest & recover', todaySub: sess ? sess.items.length + ' exercises' : e.type === 'cardio' ? 'Zone 2 — you can talk' : 'Walk, stretch, sleep',
    todayRoute: sess ? '/session/' + e.session : '/today', week, steps, stepsGoal: tg.steps, goalPct: Math.max(0, Math.min(1, steps / tg.steps)), weightText: C.dispW(latestWeight(s), s.settings.units) + ' ' + C.uW(s.settings.units),
    water: +(+(s.daily[today] || {}).water || 0).toFixed(2), waterGoal: tg.waterL, activeWorkout: !!s.active, startLabel: todayStart(s)?.label || null };
}
// What the watch's idle "Start" button does today (null = hide it): resume an unfinished workout, start today's
// session / cardio the same way the Today hero does, or nothing (rest day, or today's session already logged).
export function todayStart(s) {
  if (!s.profile || !s.plan) return null;
  if (s.active) return { kind: 'resume', label: 'Resume workout' };
  const today = C.dayKey(), e = entryFor(s, today);
  if (e.type === 'lift' && s.plan.sessions[e.session]) return doneOn(s, today, e.session) ? null : { kind: 'lift', key: e.session, label: 'Start ' + s.plan.sessions[e.session].name };
  if (e.type === 'cardio') return doneOn(s, today, 'cardio') ? null : { kind: 'cardio', key: 'cardio', label: 'Start cardio' };
  return null;
}
let wt = null;
// now: skip the debounce (e.g. right before hideWorkout, so the watch flips straight to "Done today ✓")
export function pushWidgets(now) { const n = P(); if (!n) return; clearTimeout(wt); const push = () => { const d = widgetData(getState()); if (d) n.setWidgetData(d).catch(() => {}); }; if (now === true) push(); else wt = setTimeout(push, 800); }
// Routes under /do/ are actions (launcher shortcuts, Quick-log widget), handled by nativeui.js.
let routeAction = null;
export const onRouteAction = f => { routeAction = f; };
export async function launchRoute(cb) {
  const n = P(); if (!n) return;
  const h = r => { if (!r) return; if (r.startsWith('/do/') && routeAction) routeAction(r); else cb(r.startsWith('/do/') ? '/today' : r); };
  try { const r = await n.getLaunchRoute(); h(r.route); } catch (e) {}
  try { n.addListener?.('route', e => h(e.route)); } catch (e) {}
}
// Readiness check-in: optional "your watch logged X h of sleep" hint (Settings → Health Connect extras), plus the
// Recovery page's call from sleep / heart rate / training load (the check-in itself left out). Hints only: never
// selects an answer or changes the readiness logic; the user still picks.
export function sleepHint() {
  const s = getState(), today = C.dayKey(), n = s.settings.hcSleepLast, row = s.daily?.[today] || {};
  const typed = +row.sleepMin >= 60 && !(row.hcx || []).includes('sleepMin') ? +row.sleepMin : 0; // the user's own entry wins
  const fromHc = !typed && s.settings.hcSleep && n && n.d === today && n.mins > 0;
  const mins = typed || (fromHc ? n.mins : 0);
  let out = '';
  if (mins) {
    const h = mins / 60, sug = h < 6 ? 'Poor' : h < 7 ? 'OK' : 'Great';
    out += `<div class="tiny rdy-sleep">${fromHc ? '⌚ Health Connect' : '📝 You logged'}: <b>${Math.floor(h)} h ${String(Math.round(mins % 60)).padStart(2, '0')} min</b> last night — by length alone that's about “${sug}”. You know how rested you feel.</div>`;
  }
  try {
    const a = assess({ daily: s.daily || {}, logs: s.logs || [], readiness: s.readiness || {}, today }, { checkin: false });
    const hasBody = ['sleep', 'hr', 'hrv'].some(k => a.signals[k].state !== 'gap');
    if (a.verdict !== 'unknown' && hasBody) {
      const tone = { ready: 'good', easy: 'warn', rest: 'bad' }[a.verdict];
      out += `<div class="tiny rdy-sleep">📊 Recovery data: <b class="${tone}">${a.title.toLowerCase()}</b>${a.drivers.length ? ' — ' + C.esc(a.drivers.slice(0, 2).join('; ')) : ''}. Details on Progress → Recovery.</div>`;
    }
  } catch (e) { /* hint only */ }
  return out;
}
