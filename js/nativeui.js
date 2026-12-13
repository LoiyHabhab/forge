// Android-only extras (launcher shortcuts, Quick-log widget, reminder troubleshooting, Health Connect
// write-back + sleep). Everything is a no-op in a browser. Native contract: android-app/README.md.
// Top level only defines functions and A.* actions; initNative() (main.js) wires listeners after boot.
import { $, toast, sheet, haptic } from './ui.js';
import { getState, mutate, daily, onChange, latestWeight } from './store.js';
import * as C from './calc.js';
import { A, go, render } from './core.js';
import { entryFor } from './views1.js';
import { startWorkout, resumeWorkout, watchStart } from './workout.js';
import * as N from './native.js';
import * as H from './health.js';

const NP = () => window.Capacitor?.Plugins?.ForgeNative || null;
const HP = () => window.Capacitor?.Plugins?.ForgeHealth || null;
const has = (p, m) => !!p && typeof p[m] === 'function';
const busyUI = () => !!document.querySelector('.wk, .sheet');
const WATER_STEP = 0.25; // litres per tap

// ---------- launcher shortcuts & widget deep links (/do/...) ----------
function addWater(n = 1, d = C.dayKey()) {
  mutate(st => { const x = daily(st, d); x.water = +((+x.water || 0) + WATER_STEP * n).toFixed(2); });
}
const litres = v => String(+(+v || 0).toFixed(2));
function waterToast() {
  const s = getState(), tg = C.stateTargets(s, latestWeight(s));
  toast(`💧 +250 ml · ${litres(daily(s).water)} / ${tg.waterL.toFixed(1)} L today`);
}
export function routeAction(route) {
  const s = getState(); if (!s.profile || !s.plan) return; // onboarding first
  const what = route.split('/')[2];
  setTimeout(() => {
    if (what === 'water') { addWater(); haptic(10); waterToast(); if (!busyUI()) render(); return; }
    if (what === 'weight') { if (!document.querySelector('.wk') && location.hash !== '#/today') go('/today'); setTimeout(() => A.logWeight?.(), 250); return; }
    if (what === 'start') {
      if (getState().active) { if (!document.querySelector('.wk')) resumeWorkout(); return; }
      const today = C.dayKey(), e = entryFor(s, today);
      if (s.logs.some(l => l.d === today && (e.type !== 'lift' || l.sessionKey === e.session))) { go('/today'); toast('Already trained today — nice work 💪'); return; }
      if (e.type === 'lift' && s.plan.sessions[e.session]) return startWorkout(e.session, 'lift');
      if (e.type === 'cardio') return startWorkout('cardio', 'cardio');
      go('/today'); toast('Rest day today — a walk or a stretch is perfect'); return;
    }
    go('/today');
  }, 120);
}

// ---------- Quick-log widget: taps queued natively while the app was closed ----------
// Same queue carries the watch's idle-screen "Start …/Resume" (id 'startToday', ForgeWear.kt): the newest one is
// applied (workout.js watchStart: once per tap, ignored after 30 min).
const seenQuick = new Set();
function applyQuick(list) {
  const fresh = (list || []).filter(a => a && a.id && !seenQuick.has(a.id + '@' + a.at));
  if (!fresh.length) return;
  fresh.forEach(a => seenQuick.add(a.id + '@' + a.at));
  const start = fresh.filter(a => a.id === 'startToday').pop();
  if (start && getState().profile) setTimeout(() => watchStart(+start.at || 0), 0);
  const water = fresh.filter(a => a.id === 'water');
  if (!water.length || !getState().profile) return;
  // credit each tap to the day it happened (a tap at 23:59 belongs to that day)
  const byDay = {}; water.forEach(a => { const d = C.dayKey(new Date(a.at || Date.now())); byDay[d] = (byDay[d] || 0) + 1; });
  mutate(st => { Object.entries(byDay).forEach(([d, n]) => { const x = daily(st, d); x.water = +((+x.water || 0) + WATER_STEP * n).toFixed(2); }); });
  const n = water.length;
  toast(n === 1 ? '💧 +250 ml from your widget logged' : `💧 ${n} glasses from your widget logged (+${litres(n * WATER_STEP)} L)`);
  if (!busyUI()) render();
}
async function consumeQuick() { const p = NP(); if (!has(p, 'consumeQuickActions')) return; try { applyQuick((await p.consumeQuickActions()).actions); } catch (e) {} }

// ---------- Health Connect write-back (opt-in) ----------
const importing = () => H.importingWeights;
const inflight = new Set(), failed = new Map(); // id -> time of last failure (retry after 10 min)
const backoff = k => Date.now() - (failed.get(k) || 0) < 10 * 60e3;
let wBase = null; // {d: kg} last weights seen for today/yesterday, so we only write user edits
const logTime = l => { const t = parseInt(l.id, 36); return t > 1.5e12 && t < 4e12 ? t : 0; };
function cardioKind(name = '') { const n = name.toLowerCase(); return /walk|hike|incline/.test(n) ? 'walking' : /bike|cycl|spin/.test(n) ? 'biking' : /run|jog|treadmill/.test(n) ? 'running' : /row/.test(n) ? 'rowing' : /ellip|cross/.test(n) ? 'elliptical' : /stair|step/.test(n) ? 'stairs' : 'other'; }
async function writeLog(l) {
  const p = HP(); if (!has(p, 'writeWorkout') || inflight.has(l.id) || backoff(l.id)) return;
  const end = logTime(l); if (!end) return;
  inflight.add(l.id);
  const start = end - Math.max(60, Math.min(6 * 3600, l.durationSec || (l.mins || 30) * 60)) * 1000;
  try {
    await p.writeWorkout({ id: 'forge-log-' + l.id, startEpochMs: start, endEpochMs: end, kind: l.type === 'lift' ? 'strength' : cardioKind(l.name), title: l.name || 'Workout' });
    mutate(st => { st.settings.hcWritten = [...(st.settings.hcWritten || []), l.id].slice(-30); });
  } catch (e) { failed.set(l.id, Date.now()); console.warn('HC write failed', e); } finally { inflight.delete(l.id); }
}
async function writeWeight(d, kg) {
  const p = HP(); if (!has(p, 'writeWeight')) return;
  const now = new Date(), at = d === C.dayKey(now) ? now.getTime() : new Date(d + 'T08:00:00').getTime();
  try { await p.writeWeight({ id: 'forge-weight-' + d, kg, atEpochMs: at }); } catch (e) { console.warn('HC weight write failed', e); }
}
function recentWeights(s) { const t = C.dayKey(), y = C.addDays(t, -1), o = {}; s.weights.forEach(w => { if (w.d === t || w.d === y) o[w.d] = w.kg; }); return o; }
function hcDiff(s) {
  const cur = recentWeights(s);
  if (!s.settings.hcWrite || !s.profile) { wBase = cur; return; }
  if (wBase === null || importing()) { wBase = cur; } // health.js is importing weights from Health Connect: not ours to write back
  else { for (const [d, kg] of Object.entries(cur)) if (wBase[d] !== kg) writeWeight(d, kg); wBase = cur; }
  const done = new Set(s.settings.hcWritten || []), since = Date.now() - 6 * 36e5;
  s.logs.slice(-5).forEach(l => { if (!done.has(l.id) && logTime(l) > since) writeLog(l); });
}

// ---------- sleep (opt-in, read-only hint for the readiness check-in) ----------
let sleepAt = 0;
async function syncSleep(force) {
  const p = HP(), s = getState(); if (!has(p, 'getSleep') || !s.settings.hcSleep || (!force && Date.now() - sleepAt < 10 * 60e3)) return;
  sleepAt = Date.now();
  try {
    const end = C.dayKey(), r = await p.getSleep({ start: C.addDays(end, -1), end });
    const n = (r.nights || []).find(x => x.d === end);
    mutate(st => { st.settings.hcSleepLast = n && n.mins > 0 ? { d: end, mins: Math.round(n.mins) } : null; });
  } catch (e) { /* permission revoked or Health Connect missing: simply no hint */ }
}

// ---------- Settings: reminders troubleshooting + Health Connect extras ----------
const CHECKS = [
  ['notifications', 'Notifications allowed', 'Forge needs permission to show reminders at all.', 'Allow'],
  ['channel', '"Reminders" category on', 'Can be switched off separately in the app\'s notification settings.', 'Open'],
  ['exactAlarms', 'Exact alarms', 'Lets reminders and the rest timer fire on time even when the phone is idle.', 'Open'],
  ['battery', 'Battery: unrestricted', 'Battery optimisation can delay or drop alarms while the phone sleeps.', 'Fix'],
];
const TARGET = { notifications: 'notifications', channel: 'channel', exactAlarms: 'exactAlarm', battery: 'battery' };
async function reminderHealth() { const p = NP(); if (!has(p, 'getReminderHealth')) return null; try { return await p.getReminderHealth(); } catch (e) { return null; } }
function fixRows(h) {
  return CHECKS.map(([k, label, why, btn]) => { const ok = h[k] !== false; return `<div class="nfix-row"><span class="nfix-ic ${ok ? 'ok' : 'bad'}" aria-hidden="true">${ok ? '✓' : '!'}</span><div class="nfix-tx"><b>${label}</b><div class="tiny">${ok ? 'OK' : why}</div></div>${ok ? '<span class="chip good">OK</span>' : `<button class="btn sm" data-nfix="${k}">${btn}</button>`}</div>`; }).join('');
}
A.remFix = async () => {
  const h = await reminderHealth();
  if (!h) return toast('Update the Forge app to use this');
  const sh = sheet(`<h2 style="margin-bottom:6px">Reminders not arriving?</h2><p class="small muted" style="margin-bottom:12px" id="nfix-sum"></p><div id="nfix-list" class="nfix"></div>
  ${h.samsung ? '<div class="tip small" style="margin:12px 0">Samsung phones: Settings → Battery → <b>Background usage limits</b> → make sure Forge is not under <b>Sleeping</b> or <b>Deep sleeping apps</b> (add it to <b>Never sleeping apps</b>).</div>' : ''}
  <button class="btn sec" data-nfix="test" style="margin-top:6px">Send a test notification</button><p class="tiny" style="margin-top:8px">It arrives in about 5 seconds — lock the phone to check it wakes the screen.</p>`, { onClose: () => document.removeEventListener('visibilitychange', onVis) });
  const paint = x => { $('#nfix-list', sh.el).innerHTML = fixRows(x); const n = CHECKS.filter(([k]) => x[k] === false).length; $('#nfix-sum', sh.el).textContent = n ? `${n} setting${n > 1 ? 's' : ''} can stop reminders. Tap to fix — you'll come straight back here.` : 'Everything looks right. If a reminder still doesn\'t show, send a test below.'; };
  const onVis = async () => { if (!document.hidden && sh.el.isConnected) { const x = await reminderHealth(); if (x) paint(x); } };
  document.addEventListener('visibilitychange', onVis);
  paint(h);
  sh.el.addEventListener('click', async e => {
    const b = e.target.closest('[data-nfix]'); if (!b) return;
    const k = b.dataset.nfix, p = NP();
    if (k === 'test') { try { if (!(await p.hasNotificationPermission()).granted && !(await p.requestNotificationPermission()).granted) return toast('Allow notifications first'); await p.notifyAt({ id: 101, atEpochMs: Date.now() + 5000, title: 'Test reminder ✓', body: 'Reminders from Forge are working.' }); toast('Test sent — wait about 5 seconds'); } catch (er) { toast('Could not schedule the test'); } return; }
    if (k === 'notifications') { try { const g = await p.requestNotificationPermission(); if (g.granted) { N.syncReminders(); return onVis(); } } catch (er) {} }
    try { await p.openSystemSettings({ target: TARGET[k] }); } catch (er) { toast('Could not open settings'); }
  });
};
A.hcWriteTog = async () => {
  const s = getState(), p = HP();
  if (s.settings.hcWrite) { mutate(st => { st.settings.hcWrite = false; }); toast('Forge stopped writing to Health Connect'); return render(); }
  try {
    const r = await p.requestPermission({ steps: false, writeExercise: true, writeWeight: true });
    if (r.writeExercise || r.writeWeight) {
      // baseline: only workouts and weigh-ins from now on are written (no back-fill, no echo of imported weights)
      mutate(st => { st.settings.hcWrite = true; st.settings.hcWritten = [...new Set([...(st.settings.hcWritten || []), ...st.logs.map(l => l.id)])].slice(-30); });
      wBase = recentWeights(getState());
      toast(r.writeExercise && r.writeWeight ? 'Workouts & weigh-ins will be saved ✓' : r.writeExercise ? 'Workouts will be saved (weight not allowed)' : 'Weigh-ins will be saved (workouts not allowed)');
    } else toast('Not allowed — you can change this in Health Connect');
  } catch (e) { toast('Health Connect is not available'); }
  render();
};
A.hcSleepTog = async () => {
  const s = getState(), p = HP();
  if (s.settings.hcSleep) { mutate(st => { st.settings.hcSleep = false; st.settings.hcSleepLast = null; }); return render(); }
  try {
    const r = await p.requestPermission({ steps: false, sleep: true });
    if (r.sleep) { mutate(st => { st.settings.hcSleep = true; }); await syncSleep(true); H.syncRecovery(true); const n = getState().settings.hcSleepLast; toast(n ? `Last night: ${fmtMins(n.mins)} of sleep` : 'Sleep connected ✓ — no data for last night yet'); }
    else toast('Not allowed — you can change this in Health Connect');
  } catch (e) { toast('Health Connect is not available'); }
  render();
};
// Recovery extras (resting HR, HRV, scale body fat): each asks only for its own permissions when switched on.
const EXTRA_MSG = { hcRhr: 'Resting heart rate connected ✓', hcHrv: 'HRV connected ✓', hcBody: 'Body fat connected ✓ — scale readings fill days you haven’t logged' };
A.hcExtraTog = async t => {
  const k = t.dataset.k, s = getState(); if (!H.EXTRAS[k]) return;
  if (s.settings[k]) { mutate(st => { st.settings[k] = false; }); toast('Turned off — data already imported stays'); return render(); }
  const r = await H.enableExtra(k);
  if (r.ok) toast(k === 'hcRhr' && !r.granted.restingHeart ? 'Using your lowest daily heart rate (resting HR not allowed)' : EXTRA_MSG[k]);
  else toast(r.reason === 'not_native' || /unavailable|not_installed|unsupported/i.test(r.reason || '') ? 'Health Connect is not available' : 'Not allowed — you can change this in Health Connect');
  render();
};
const fmtMins = m => `${Math.floor(m / 60)} h ${String(Math.round(m % 60)).padStart(2, '0')} min`;

/** Mounted by Settings › Reminders and › Health & devices (js/settings.js): adds the troubleshooting row and the Health Connect extras card. */
export function nativeSettings(host) {
  const np = NP(); if (!np) return;
  const remCard = host.querySelector('[data-act=remTog]')?.closest('.card');
  if (remCard && has(np, 'getReminderHealth')) {
    remCard.insertAdjacentHTML('beforeend', '<button class="nfix-link" data-act="remFix"><span>Reminders not arriving?</span><b>Fix it ›</b></button>');
    reminderHealth().then(h => { const n = h ? CHECKS.filter(([k]) => h[k] === false).length : 0; const l = remCard.querySelector('.nfix-link span'); if (n && l) l.innerHTML = `Reminders not arriving? <span class="chip warn" style="margin-left:4px">${n} to fix</span>`; });
  }
  const hp = HP(); if (!has(hp, 'writeWorkout')) return;
  H.status().then(st => {
    const anchor = host.querySelector('#stepcard'); if (!st.native || !st.available || !anchor?.isConnected || host.querySelector('#hcx')) return;
    const s = getState(), last = s.settings.hcSleepLast;
    const row = (act, on, title, sub, k) => `<div class="row sp" style="margin-bottom:12px;gap:12px"><div><b>${title}</b><div class="tiny">${sub}</div></div><button class="pill ${on ? 'on' : ''}" data-act="${act}"${k ? ` data-k="${k}"` : ''} aria-pressed="${on}">${on ? 'On' : 'Off'}</button></div>`;
    anchor.insertAdjacentHTML('afterend', `<div class="card" id="hcx"><h3>Health Connect extras</h3>
      ${row('hcWriteTog', !!s.settings.hcWrite, 'Save workouts & weigh-ins', 'Finished workouts (as exercise sessions) and weights you log in Forge appear in Samsung Health. Off by default.')}
      ${row('hcSleepTog', !!s.settings.hcSleep, 'Use sleep from your watch', `Last 14 nights (with sleep stages if your watch records them) for the Recovery page, and a hint in the pre-workout check-in — you still choose.${s.settings.hcSleep && last && last.d === C.dayKey() ? ' Last night: <b>' + fmtMins(last.mins) + '</b>.' : ''}`)}
      ${row('hcExtraTog', !!s.settings.hcRhr, 'Resting heart rate', 'Compared with your own 4-week normal on the Recovery page. Uses your lowest daily heart rate if your watch doesn’t share resting HR.', 'hcRhr')}
      ${row('hcExtraTog', !!s.settings.hcHrv, 'Heart-rate variability (HRV)', 'Only if your watch shares it. A drop below your normal can mean you need more recovery.', 'hcHrv')}
      ${row('hcExtraTog', !!s.settings.hcBody, 'Body fat from your scale', 'Smart-scale body fat % (and lean mass) fills days you haven’t measured yourself — never overwrites your entries.', 'hcBody')}
      <p class="tiny">Daily summaries only — Forge never reads raw heart-rate streams. Change or revoke access any time in <button class="link" data-act="hcOpen">Health Connect settings</button>.</p></div>`);
  });
}
A.hcOpen = () => { HP()?.openSettings?.().catch(() => toast('Could not open Health Connect')); };

// refresh recovery data; re-render the Recovery page / Progress if something new arrived and nothing is open on top
const recSync = () => H.syncRecovery().then(ch => { if (ch && !busyUI() && /^#\/(recovery|progress)/.test(location.hash)) render(); }).catch(() => {});
// ---------- boot ----------
export function initNative() {
  const np = NP(); if (!np) return;
  N.onRouteAction(routeAction);
  if (!document.querySelector('.wk')) N.wkHide(true); // a killed process leaves its ongoing notification + watch state; resume re-shows it
  consumeQuick();
  // consume (not just apply) on the live event too, so a tap is never replayed from the queue after a restart
  try { np.addListener?.('quickAction', () => consumeQuick()); } catch (e) {}
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { consumeQuick(); syncSleep(); recSync(); } });
  if (has(HP(), 'writeWorkout')) { onChange(s => { try { hcDiff(s); } catch (e) {} }); setTimeout(() => { hcDiff(getState()); syncSleep(); recSync(); }, 2500); }
}
