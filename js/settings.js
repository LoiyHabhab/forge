// Settings: a hub (#/settings) with a profile header, search and category rows, and one sub-screen per category
// (#/settings/<cat>[/<section>]). Cards owned by other modules are still mounted here: nativeui.js (reminder
// fix-it, Health Connect extras), watchui.js (Galaxy Watch), aiui.js (AI cost/usage/memory), datatools.js
// (CSV, password protection, cloud tip), backup.js (restore). Old links (#/settings/backup, /coach, /steps, ...)
// are mapped onto the new sub-screens by ALIAS below.
import { $, $$, I, toast, confirmSheet, haptic, reducedMotion } from './ui.js';
import { getState, mutate, latestWeight, reset, storedBytes } from './store.js';
import * as C from './calc.js';
import { generatePlan } from './plan.js';
import { A, go, render } from './core.js';
import { mascotSVG } from './mascot.js';
import * as H from './health.js';
import * as N from './native.js';
import * as AI from './ai.js';
import * as PH from './photos.js';
import { nativeSettings } from './nativeui.js';
import { watchSettings } from './watchui.js';
import { aiSettingsExtra } from './aiui.js';
import { guardRebuild, misfits } from './planedit.js';
import { markBackedUp } from './backup.js';
import { backupPayload, backupName } from './datatools.js';
import { ARTICLES, GLOSS } from './guide.js';
import { buildReport } from './report.js';
import { switchPhase } from './views2.js';
import { showWhatsNew } from './polish.js';

// ---------- small helpers ----------
const esc = C.esc;
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const DAY = 864e5;
const ago = t => { if (!t) return 'never'; const d = Math.floor((Date.now() - t) / DAY); return d <= 0 ? 'today' : d === 1 ? 'yesterday' : d + ' days ago'; };
const wdOf = s => s.profile.workDays || s.plan.sched.filter(x => x.type === 'lift').map(x => x.dow);
const cdOf = s => (Array.isArray(s.profile.cardioDays) ? s.profile.cardioDays : s.plan.sched.filter(x => x.type === 'cardio').map(x => x.dow));
const planLift = s => s.plan.sched.filter(x => x.type === 'lift').map(x => x.dow).sort().join();
const planCardio = s => s.plan.sched.filter(x => x.type === 'cardio').map(x => x.dow).sort().join();
const dayList = a => (a.length ? [...a].sort((x, y) => x - y).map(i => DAYS[i]).join(' · ') : 'none');
const t12 = t => { try { const [h, m] = t.split(':').map(Number); return new Date(2000, 0, 1, h, m).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }); } catch (e) { return t; } };
const lsGet = (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : v; } catch (e) { return d; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} };
const EQUIP = { gym: 'Gym', dumbbells: 'Dumbbells', bodyweight: 'No gear' };
const ACT = { low: 'Mostly seated', light: 'On my feet some', moderate: 'Active' };
const modelName = s => (AI.MODELS.find(m => m[0] === AI.modelOf(s)) || [, ''])[1].split(' (')[0];
const remOf = s => ({ ...N.DEFAULT_REMINDERS, ...(s.settings.reminders || {}) });
const PLAN_DIRTY = 'stPlanDirty';
const planDirty = s => sessionStorage.getItem(PLAN_DIRTY) === '1' || [...wdOf(s)].sort().join() !== planLift(s) || [...cdOf(s)].sort().join() !== planCardio(s);
const markDirty = () => sessionStorage.setItem(PLAN_DIRTY, '1');

// ---------- icons (24px stroke, same style as ui.js) ----------
const P = d => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const IC = {
  user: P('<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0116 0"/>'),
  plan: P('<path d="M6.5 6.5v11M17.5 6.5v11M3 9v6M21 9v6M6.5 12h11"/>'),
  food: P('<path d="M12 7c-3-3-8-1-8 4 0 5 4 10 8 10s8-5 8-10c0-5-5-7-8-4z"/><path d="M12 7c0-2 1-4 3-5"/>'),
  bell: P('<path d="M6 16V11a6 6 0 0112 0v5l2 2H4z"/><path d="M10 21a2 2 0 004 0"/>'),
  heart: P('<path d="M12 20s-7-4.4-7-10a4 4 0 017-2.6A4 4 0 0119 10c0 5.6-7 10-7 10z"/><path d="M8 12h2l1-2 2 4 1-2h2"/>'),
  ai: P('<path d="M12 3l1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8z"/><path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z"/>'),
  data: P('<ellipse cx="12" cy="6" rx="8" ry="3"/><path d="M4 6v6c0 1.7 3.6 3 8 3s8-1.3 8-3V6"/><path d="M4 12v6c0 1.7 3.6 3 8 3s8-1.3 8-3v-6"/>'),
  feel: P('<path d="M4 7h10M18 7h2M4 17h4M12 17h8"/><circle cx="16" cy="7" r="2"/><circle cx="10" cy="17" r="2"/>'),
  help: P('<path d="M4 5a2 2 0 012-2h13v16H6a2 2 0 00-2 2z"/><path d="M4 19V5M9 7h6"/>'),
  about: P('<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.5"/>'),
  chev: P('<path d="M9 5l7 7-7 7"/>'),
  lock: P('<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 018 0v3"/>'),
  ext: P('<path d="M14 4h6v6M20 4l-9 9M19 14v5H5V5h5"/>'),
};

// ---------- categories: icon, colour, live one-line status ----------
const CATS = [
  { id: 'profile', t: 'Profile & goals', ic: 'user', col: '#7aa2ff', sum: s => `Goal ${C.dispW(s.profile.goalKg, s.settings.units)} ${C.uW(s.settings.units)} · ${s.plan.phase === 'build' ? 'Muscle building' : 'Fat loss'} · ${s.settings.units}` },
  { id: 'plan', t: 'Training plan', ic: 'plan', col: '#b6ff3c', sum: s => `${dayList(wdOf(s))} at ${t12(s.profile.workTime || '17:30')}` },
  { id: 'nutrition', t: 'Nutrition & targets', ic: 'food', col: '#ffb347', sum: s => { const t = C.stateTargets(s, latestWeight(s)); return `${t.kcal.toLocaleString()} kcal · ${t.protein} g protein${C.curPhase(s) === 'maint' ? ' · diet break' : ''}`; } },
  { id: 'reminders', t: 'Reminders', ic: 'bell', col: '#ff8a96', sum: s => { if (!N.hasNative()) return 'Needs the Android app'; const r = remOf(s), on = [['workout', 'Workout'], ['weigh', 'Weigh-in'], ['water', 'Water']].filter(([k]) => r[k].on); return on.length ? on.map(([k, l]) => `${l} ${t12(r[k].time)}`).join(' · ') : 'All off'; } },
  { id: 'health', t: 'Health & devices', ic: 'heart', col: '#4be38f', sum: s => (H.isNative() ? `Steps ${s.settings.stepsAuto ? 'connected' : 'not connected'}${s.settings.hcSleep ? ' · sleep' : ''} · Galaxy Watch` : 'Steps & watch need the Android app') },
  { id: 'ai', t: 'AI coach', ic: 'ai', col: '#38e1c4', sum: s => (s.settings.aiKey ? `On · ${modelName(s)} · ${(s.settings.aiAuto || 'ask') === 'auto' ? 'applies changes' : 'asks first'}` : 'Off · optional') },
  { id: 'data', t: 'Data & backup', ic: 'data', col: '#a99bff', sum: s => `Backup: ${ago(s.settings.lastBackup)}${s.settings.bkLock ? ' · password-protected' : ''}` },
  { id: 'feel', t: 'Appearance & feel', ic: 'feel', col: '#ff9ee0', sum: s => `Sounds ${s.settings.sound ? 'on' : 'off'} · vibration ${s.settings.vibrate === false ? 'off' : 'on'} · ${lsGet('forge.fig3d', '1') === '0' ? '2D' : '3D'} animations` },
  { id: 'help', t: 'Learn & help', ic: 'help', col: '#ffd166', sum: s => { const n = ARTICLES.filter(a => (s.guideRead || {})[a.id]).length; return `Gym 101 · ${n} of ${ARTICLES.length} read · app tour`; } },
  { id: 'about', t: 'About & privacy', ic: 'about', col: '#9aa6c2', sum: () => `Build ${window.FORGE_BUILD || 'dev'} · what stays on this phone` },
];
const CAT = Object.fromEntries(CATS.map(c => [c.id, c]));
// old section names / likely deep links -> [cat, section]
const ALIAS = { backup: ['data', 'backup'], restore: ['data', 'restore'], export: ['data', 'export'], erase: ['data', 'danger'], coach: ['ai'], key: ['ai'], steps: ['health', 'steps'], hc: ['health', 'hcx'], hcx: ['health', 'hcx'], watch: ['health', 'watchcard'], widgets: ['health', 'widgets'], notifications: ['reminders'], learn: ['help'], guide: ['help'], tour: ['help', 'tour'], app: ['feel'], appearance: ['feel'], units: ['profile', 'you'], phase: ['profile', 'goal'], training: ['plan'], targets: ['nutrition'], privacy: ['about', 'privacy'] };

// ---------- search index: [cat, section, label, extra keywords] ----------
const INDEX = [
  ['profile', 'you', 'Name', 'profile'], ['profile', 'you', 'Units (kg / lb)', 'units pounds kilograms metric imperial'],
  ['profile', 'goal', 'Goal weight', 'target lose weight'], ['profile', 'goal', 'Phase: fat loss or muscle building', 'cut bulk build switch goal'],
  ['profile', 'body', 'Height, age & sex', 'body bmr calories'], ['profile', 'body', 'Daily activity', 'job walking active'],
  ['plan', 'schedule', 'Training days', 'workout days week schedule'], ['plan', 'schedule', 'Cardio days', 'walk bike cardio'], ['plan', 'schedule', 'Workout time', 'time clock'],
  ['plan', 'setup', 'Equipment', 'gym dumbbells bodyweight home gear'], ['plan', 'setup', 'Experience', 'beginner intermediate level'], ['plan', 'setup', 'Barbell exercises', 'barbell squat bench'],
  ['plan', 'joints', 'Joint issues & injuries', 'knee back shoulder wrist pain injury'], ['plan', 'workout', 'Guided warm-up', 'warm up warmup'],
  ['plan', 'rebuild', 'Rebuild my plan', 'regenerate reset plan save'],
  ['nutrition', 'targets', 'Calorie & protein targets', 'kcal calories protein macros water steps'], ['nutrition', 'break', 'Diet break', 'maintenance plateau'],
  ['nutrition', 'food', 'Food diary', 'meals favourites custom foods'], ['nutrition', 'barcode', 'Barcode data (Open Food Facts)', 'barcode scanner attribution'],
  ['reminders', 'times', 'Workout reminder', 'notification alarm'], ['reminders', 'times', 'Weigh-in reminder', 'notification scale'], ['reminders', 'times', 'Water reminder', 'hydration drink notification'], ['reminders', 'times', 'Reminders not arriving?', 'fix battery exact alarm'],
  ['health', 'steps', 'Automatic steps (Health Connect)', 'samsung health steps sync'], ['health', 'hcx', 'Sleep, heart rate & body fat', 'health connect extras hrv resting sleep scale write workouts'],
  ['health', 'watchcard', 'Galaxy Watch', 'wear watch wearable'], ['health', 'widgets', 'Widgets & shortcuts', 'home screen widget launcher'], ['health', 'install', 'Install on Android', 'apk app download pwa'],
  ['ai', 'setup', 'AI coach & API key', 'claude anthropic key chat'], ['ai', 'model', 'AI model', 'haiku sonnet opus'], ['ai', 'auto', 'Ask first or apply automatically', 'autonomy auto changes'],
  ['ai', 'cost', 'AI cost & usage', 'price tokens money memory'], ['ai', 'consent', 'Meal photo consent', 'snap photo privacy'], ['ai', 'danger', 'Remove API key', 'delete key'],
  ['data', 'backup', 'Back up now', 'export json save download'], ['data', 'backup', 'Password-protect backups', 'encrypt lock'], ['data', 'backup', 'Keep a copy in the cloud', 'drive onedrive email'],
  ['data', 'export', 'Export spreadsheet (CSV)', 'excel sheets csv'], ['data', 'export', 'History for other AI assistants', 'chatgpt gemini markdown report copy'],
  ['data', 'restore', 'Restore from backup', 'import undo'], ['data', 'danger', 'Erase everything', 'delete reset wipe'],
  ['feel', 'sound', 'Sounds', 'beep audio'], ['feel', 'sound', 'Vibration', 'haptics buzz'], ['feel', 'anim', '3D or 2D exercise animations', 'figure viewer slow motion ghost'],
  ['feel', 'motion', 'Reduced motion', 'accessibility animation'], ['feel', 'terms', 'Explain terms', 'glossary jargon'],
  ['help', 'learn', 'Gym 101 guide', 'beginner articles learn'], ['help', 'learn', 'Glossary', 'terms rpe deload'], ['help', 'tour', 'Replay the app tour', 'tutorial'], ['help', 'tour', "What's new", 'changes update'],
  ['about', 'version', 'App version', 'build'], ['about', 'privacy', 'Privacy: what stays on this phone', 'data sent anthropic'], ['about', 'credits', 'Credits & disclaimer', 'medical license'],
];

// ---------- building blocks ----------
const badge = (c, sm) => `<span class="st-ic${sm ? ' sm' : ''}" style="--c:${c.col}">${IC[c.ic]}</span>`;
const sec = (id, title, body, foot = '') => `<section class="st-sec" id="st-${id}" aria-labelledby="st-${id}-h">${title ? `<h2 class="st-sh" id="st-${id}-h">${title}</h2>` : ''}${body}${foot ? `<p class="st-foot">${foot}</p>` : ''}</section>`;
const card = (rows, cls = '') => `<div class="card st-card ${cls}">${rows}</div>`;
const txt = (label, sub) => `<span class="st-l"><b>${label}</b>${sub ? `<span>${sub}</span>` : ''}</span>`;
const row = (label, sub, ctrl = '', cls = '') => `<div class="st-row ${cls}">${txt(label, sub)}${ctrl ? `<span class="st-c">${ctrl}</span>` : ''}</div>`;
// whole row is the switch (big target, one name for screen readers)
const sw = (on, label, sub, attrs) => `<button class="st-row st-tap" role="switch" aria-checked="${!!on}" ${attrs}>${txt(label, sub)}<span class="st-sw" aria-hidden="true"><i></i></span></button>`;
const link = (label, sub, attrs, val = '') => `<button class="st-row st-tap" ${attrs}>${txt(label, sub)}<span class="st-c st-val">${val}</span><span class="st-chev">${IC.chev}</span></button>`;
const seg = (attr, opts, cur, label) => `<div class="seg st-seg" role="group" aria-label="${label}" ${attr}>${opts.map(([v, l]) => `<button type="button" class="${String(cur) === String(v) ? 'on' : ''}" aria-pressed="${String(cur) === String(v)}" data-v="${v}">${l}</button>`).join('')}</div>`;
const block = (label, sub, ctrl) => `<div class="st-row st-block">${txt(label, sub)}<div class="st-ctl">${ctrl}</div></div>`;
const needApp = what => `<div class="st-row st-note">${mascotSVG('think', { size: 54 })}<span class="st-l"><b>Needs the Android app</b><span>${what} The Forge Android app is a small wrapper around this site.</span></span></div><div class="st-row"><a class="btn sm" href="${H.APK_URL}" download>Download Forge for Android</a></div>`;

// ---------- the view ----------
let lastKey = null, hubY = 0;
export function settingsView(host, arg, arg2) {
  const s = getState();
  let cat = arg, focus = arg2;
  if (cat && !CAT[cat]) { const a = ALIAS[cat]; cat = a?.[0]; focus = focus || a?.[1]; }
  const key = location.hash, same = key === lastKey, prev = lastKey; lastKey = key;
  if (same) host.classList.add('st-still'); // a toggle re-render: no entrance animation, scroll kept by main.js
  else if (prev?.startsWith('#/settings')) host.classList.add(cat ? 'st-in' : 'st-out');
  if (!cat) { hub(host, s, same, prev); return; }
  const c = CAT[cat];
  host.innerHTML = `<header class="st-head"><button class="st-back" data-go="/settings" aria-label="Back to Settings">${I.back}</button>${badge(c, true)}<h1>${c.t}</h1></header><div class="st-sub" data-cat="${cat}">${SUB[cat](s)}</div>`;
  wire(host, cat);
  MOUNT[cat]?.(host, s);
  if (focus && !same) queueMicrotask(() => highlight(host, focus));
}

function hub(host, s, same, prev) {
  const p = s.profile, u = s.settings.units, phase = C.curPhase(s);
  const cur = latestWeight(s), gl = phase === 'build' ? 'Building muscle' : phase === 'maint' ? 'Diet break' : 'Losing fat';
  const groups = [['profile', 'plan', 'nutrition'], ['reminders', 'health', 'ai'], ['data', 'feel'], ['help', 'about']];
  host.innerHTML = `<div class="top"><div><h1>Settings</h1><div class="sub">Everything is stored on this phone</div></div></div>
  <button class="card st-hero" data-go="/settings/profile" aria-label="Profile and goals: ${esc(p.name || 'You')}, ${gl}">
    <span class="st-blaze">${mascotSVG(phase === 'build' ? 'lift' : 'wave', { size: 64 })}</span>
    <span class="grow"><b>${esc(p.name || 'Hi there')}</b><span class="st-hero-goal">${gl} · ${C.dispW(cur, u)} → ${C.dispW(p.goalKg, u)} ${C.uW(u)}</span>
    <span class="st-chips"><span class="chip acc">${u === 'lb' ? 'lb' : 'kg'}</span><span class="chip">${(wdOf(s) || []).length} workouts / week</span>${s.settings.aiKey ? '<span class="chip good">AI on</span>' : ''}</span></span>
    <span class="st-chev">${IC.chev}</span></button>
  <div class="search st-search" role="search"><span aria-hidden="true">${I.search}</span><input class="inp" id="st-q" type="search" placeholder="Search settings — e.g. backup, units" aria-label="Search settings" autocomplete="off" enterkeyhint="search"></div>
  <div id="st-res" aria-live="polite"></div>
  <div class="st-groups">${groups.map(g => `<div class="card st-card st-hub">${g.map(id => { const c = CAT[id]; return `<button class="st-row st-tap st-cat" data-go="/settings/${id}">${badge(c)}${txt(c.t, esc(c.sum(s)))}<span class="st-chev">${IC.chev}</span></button>`; }).join('')}</div>`).join('')}</div>
  <p class="st-build">Forge · build ${esc(window.FORGE_BUILD || 'dev')}</p>`;
  const q = $('#st-q', host), res = $('#st-res', host), grp = $('.st-groups', host);
  const search = () => {
    const t = q.value.trim().toLowerCase();
    grp.hidden = !!t;
    if (!t) { res.innerHTML = ''; return; }
    const words = t.split(/\s+/);
    const hits = INDEX.filter(([c, , l, kw]) => { const h = (l + ' ' + kw + ' ' + CAT[c].t).toLowerCase(); return words.every(w => h.includes(w)); }).slice(0, 12);
    res.innerHTML = hits.length ? `<div class="card st-card st-hub">${hits.map(([c, sct, l]) => `<button class="st-row st-tap st-cat" data-go="/settings/${c}/${sct}">${badge(CAT[c], true)}${txt(esc(l), CAT[c].t)}<span class="st-chev">${IC.chev}</span></button>`).join('')}</div>`
      : `<div class="card st-empty">${mascotSVG('think', { size: 60 })}<p class="small muted">No setting matches “${esc(q.value.trim())}”. Try “backup”, “reminder” or “units”.</p></div>`;
  };
  q.oninput = search;
  q.onkeydown = e => { if (e.key === 'Enter') { const b = $('#st-res [data-go]', host); if (b) { e.preventDefault(); b.click(); } } };
  host.addEventListener('click', e => { if (e.target.closest('[data-go^="/settings/"]')) hubY = window.scrollY; });
  const qs = sessionStorage.getItem('stQ'); if (qs && !same && prev?.startsWith('#/settings/')) { q.value = qs; search(); }
  q.addEventListener('input', () => sessionStorage.setItem('stQ', q.value));
  if (!same && prev?.startsWith('#/settings/')) { const y = hubY; queueMicrotask(() => window.scrollTo(0, y)); }
  else if (!same) sessionStorage.removeItem('stQ');
}

function highlight(host, id) {
  let tries = 0;
  const f = () => {
    const el = host.querySelector('#st-' + CSS.escape(id)) || host.querySelector('#' + CSS.escape(id));
    if (!el) { if (++tries < 12 && host.isConnected) setTimeout(f, 150); return; }
    const head = host.querySelector('.st-head')?.offsetHeight || 0;
    window.scrollTo({ top: Math.max(0, el.getBoundingClientRect().top + window.scrollY - head - 12), behavior: reducedMotion() ? 'auto' : 'smooth' });
    el.classList.remove('st-hl'); void el.offsetWidth; el.classList.add('st-hl');
    setTimeout(() => el.classList.remove('st-hl'), 2200);
  };
  f();
}

// ---------- sub-screens ----------
const SUB = {};
SUB.profile = s => {
  const p = s.profile, u = s.settings.units, ph = s.plan.phase;
  const hIn = u === 'lb'
    ? (() => { const inch = Math.round((p.heightCm || 170) / 2.54); return `<span class="st-pair"><input class="inp st-num" id="st-ft" type="number" inputmode="numeric" value="${Math.floor(inch / 12)}" aria-label="Height, feet"><small>ft</small><input class="inp st-num" id="st-in" type="number" inputmode="numeric" value="${inch % 12}" aria-label="Height, inches"><small>in</small></span>`; })()
    : `<span class="st-pair"><input class="inp st-num" id="st-h" type="number" inputmode="numeric" value="${Math.round(p.heightCm || '')}" aria-label="Height in centimetres"><small>cm</small></span>`;
  return sec('you', 'You', card(
    `<div class="st-row st-block"><label class="st-l" for="st-name"><b>Name</b><span>Blaze uses it to cheer you on.</span></label><div class="st-ctl"><input class="inp" id="st-name" value="${esc(p.name || '')}" maxlength="30" autocomplete="given-name" placeholder="Your first name"></div></div>`
    + block('Units', 'Weights everywhere in the app.', seg('data-units', [['kg', 'Kilograms (kg)'], ['lb', 'Pounds (lb)']], u, 'Units'))))
  + sec('goal', 'Goal', card(
    `<div class="st-row"><label class="st-l" for="st-goal"><b>Goal weight</b><span>Now ${C.dispW(latestWeight(s), u)} ${C.uW(u)} (trend). Change it any time.</span></label><span class="st-c st-pair"><input class="inp st-num" id="st-goal" type="number" step="0.1" inputmode="decimal" value="${C.dispW(p.goalKg, u)}"><small>${C.uW(u)}</small></span></div>`
    + row('Current phase', ph === 'cut' ? 'Fat loss: a gentle calorie deficit while you learn the lifts.' : 'Muscle building: a small surplus and progressive training.', `<span class="chip ${ph === 'cut' ? 'acc' : 'good'}">${ph === 'cut' ? 'Fat loss' : 'Muscle'}</span>`)
    + `<div class="st-row"><button class="btn sec sm" data-act="phase">${ph === 'cut' ? 'Switch to muscle building…' : 'Switch to fat loss…'}</button></div>`), 'Switching phase builds a new plan and new calorie targets. Your history is kept.')
  + sec('body', 'Body & activity', card(
    `<div class="st-row"><span class="st-l"><b>Height</b></span><span class="st-c">${hIn}</span></div>`
    + `<div class="st-row"><label class="st-l" for="st-age"><b>Age</b></label><span class="st-c st-pair"><input class="inp st-num" id="st-age" type="number" inputmode="numeric" value="${p.age || ''}"><small>years</small></span></div>`
    + block('Sex', 'Used only for the calorie formula.', seg('data-pseg="sex"', [['male', 'Male'], ['female', 'Female']], p.sex, 'Sex'))
    + block('Daily activity', 'Outside of workouts.', seg('data-pseg="activity"', [['low', 'Seated'], ['light', 'Some'], ['moderate', 'Active']], p.activity, 'Daily activity') + `<span class="st-hint">${C.ACTIVITY_LABEL[p.activity] || ''}</span>`)), 'These update your calorie and protein targets straight away.');
};

SUB.plan = s => {
  const p = s.profile, wd = wdOf(s), cd = cdOf(s), dirty = planDirty(s), pl = s.plan, bad = misfits(s);
  const guard = pl.aiBuilt || pl.edited ? `<div class="st-row st-note"><span class="chip warn">${pl.aiBuilt ? 'AI-built plan' : 'Customised plan'}</span><span class="st-l"><span>Rebuilding asks first: you can keep your plan and just save these settings.</span></span></div>` : '';
  return sec('schedule', 'Schedule', card(
    block('Training days', 'Pick 2–5 strength days.', `<div class="seg wd st-seg" role="group" aria-label="Training days">${DAYS.map((n, i) => `<button type="button" class="${wd.includes(i) ? 'on' : ''}" aria-pressed="${wd.includes(i)}" data-swd="${i}">${n}</button>`).join('')}</div>`)
    + block('Cardio days', cd.length ? 'Optional easy walking or bike. Tap to add or remove.' : 'None — only strength days are scheduled. Tap a day to add easy cardio.', `<div class="seg wd st-seg" role="group" aria-label="Cardio days">${DAYS.map((n, i) => { const lift = wd.includes(i), on = cd.includes(i); return `<button type="button" class="${on ? 'on' : ''}" aria-pressed="${on}" ${lift ? 'disabled aria-label="' + n + ' (strength day)"' : ''} data-scd="${i}">${n}</button>`; }).join('')}</div>`)
    + `<div class="st-row"><label class="st-l" for="st-wt"><b>Usual workout time</b><span>Also the time of the workout reminder.</span></label><span class="st-c"><input class="inp st-time" id="st-wt" type="time" value="${p.workTime || '17:30'}"></span></div>`))
  + sec('setup', 'Equipment & level', card(
    block('Equipment', '', seg('data-pseg="equip"', [['gym', 'Gym'], ['dumbbells', 'Dumbbells'], ['bodyweight', 'No gear']], p.equip, 'Equipment'))
    + block('Experience', '', seg('data-pseg="experience"', [['beginner', 'Beginner'], ['intermediate', 'Intermediate']], p.experience, 'Experience'))
    + block('Barbell exercises', 'Used in the muscle-building phase.', seg('data-pseg="barbell"', [['false', 'Not yet'], ['true', 'I can use a barbell']], p.barbell, 'Barbell exercises'))))
  + sec('joints', 'Joints', card(block('Joint issues', 'Forge avoids moves that load these joints.', `<div class="pill-row" role="group" aria-label="Joint issues">${[['knee', 'Knees'], ['back', 'Lower back'], ['shoulder', 'Shoulders'], ['wrist', 'Wrists']].map(([k, l]) => `<button class="pill ${p.injuries.includes(k) ? 'on' : ''}" aria-pressed="${p.injuries.includes(k)}" data-pinj="${k}">${l}</button>`).join('')}</div>`)
    + (bad.length ? `<div class="st-row st-note"><span class="chip warn">${bad.length} to swap</span><span class="st-l"><span>${esc(bad.slice(0, 3).join(', '))}${bad.length > 3 ? '…' : ''} no longer fit${bad.length === 1 ? 's' : ''}. Rebuild, or swap them in Plan › Edit.</span></span></div>` : '')), 'Pain is a signal to stop. Forge is not a substitute for a physio or doctor.')
  + sec('workout', 'During workouts', card(sw(!!s.settings.autoWarmup, 'Guided warm-up', 'Run the 5-minute warm-up automatically before every workout.', 'data-act="wuAutoSet"')))
  + sec('rebuild', 'Apply changes', card(guard
    + (dirty ? '<div class="st-row st-note st-dirty" role="status"><span class="st-dot" aria-hidden="true"></span><span class="st-l"><b>Changes not applied yet</b><span>Your plan still uses the old schedule or setup.</span></span></div>' : '')
    + `<div class="st-row st-btns"><button class="btn${dirty ? '' : ' sec'}" data-act="rebuild">Save & rebuild my plan</button><button class="btn ghost sm" data-go="/plan/edit">Edit the plan by hand</button></div>`), 'Rebuilding keeps all history. Your current week’s schedule is regenerated.');
};

SUB.nutrition = s => {
  const t = C.stateTargets(s, latestWeight(s)), ph = C.curPhase(s), adj = s.calAdjust || 0, m = s.maint, f = s.food || {};
  const tile = (v, l) => `<div class="st-tile"><b>${v}</b><span>${l}</span></div>`;
  return sec('targets', 'Daily targets', card(`<div class="st-tiles">${tile(t.kcal.toLocaleString(), 'kcal')}${tile(t.protein + ' g', 'protein')}${tile(t.waterL.toFixed(1) + ' L', 'water')}${tile(t.steps.toLocaleString(), 'steps')}</div>`
    + row('How these are set', `From your height, age, sex, weight trend and activity (Mifflin-St Jeor), ${ph === 'build' ? 'plus a small surplus for muscle' : ph === 'maint' ? 'at maintenance during the break' : 'minus a gentle deficit (never below a safe floor)'}.${adj ? ` Fine-tuned by ${adj > 0 ? '+' : ''}${adj} kcal from your weekly check-ins.` : ''}`)
    + link('Change what feeds these', 'Height, age, activity and goal', 'data-go="/settings/profile/body"')), 'Targets adapt to your weight trend each week. Forge never suggests crash diets.')
  + sec('break', 'Diet break', card(ph === 'maint' && m
    ? row('Diet break on', `Eat at maintenance until ${C.fmtDate(m.until)}. A small bump on the scale from water is normal.`, '<span class="chip good">Active</span>')
    : row('No diet break right now', s.plan.phase === 'cut' ? 'If progress stalls for weeks on a long diet, the weekly check-in suggests a 1–2 week break at maintenance.' : 'Diet breaks are only used during fat loss.', '<span class="chip">Off</span>')))
  + sec('food', 'Food diary', card(link('Open the food diary', `${(f.fav || []).length} favourites · ${(f.custom || []).length} custom foods`, 'data-go="/food"')))
  + sec('barcode', 'Barcode scanner', card(row('Product data © Open Food Facts', 'Crowd-sourced estimates under the Open Database License (ODbL). Only the barcode number is sent when you scan, never anything about you.')));
};

SUB.reminders = s => {
  if (!N.hasNative()) return sec('times', 'Reminders', card(needApp('Phone notifications for workouts, weigh-ins and water need the Android app — browsers can’t schedule them reliably.')));
  const r = remOf(s);
  const one = (k, l, sub) => `<div class="st-row st-rem"><span class="st-l"><b>${l}</b><span>${sub}</span></span><span class="st-c"><input class="inp st-time" type="time" data-rt="${k}" value="${r[k].time}" aria-label="${l} time" ${r[k].on ? '' : 'disabled'}><button class="st-sw-b" role="switch" aria-checked="${r[k].on}" aria-label="${l}" data-act="remTog" data-k="${k}"><span class="st-sw" aria-hidden="true"><i></i></span></button></span></div>`;
  return sec('times', 'When to nudge you', card(one('workout', 'Workout days', dayList(s.plan.sched.filter(x => x.type !== 'rest').map(x => x.dow))) + one('weigh', 'Weigh-in', 'Mon & Thu, before breakfast') + one('water', 'Hydration', 'Every day')), 'Turn a reminder on, then pick its time. Forge asks for notification permission the first time.');
};

SUB.health = s => {
  const nat = H.isNative();
  return sec('steps', 'Steps', `<div class="card st-card st-pad" id="stepcard" aria-busy="true"><div class="skel"></div><div class="skel w60"></div><div class="skel h44"></div></div>`)
    + (nat ? sec('widgets', 'Widgets & shortcuts', card(row('Quick-log widget', 'Long-press your home screen › Widgets › Forge: log water with one tap, even when the app is closed.') + row('App shortcuts', 'Long-press the Forge icon: Start workout, Log weight or Add water.')))
      : sec('install', 'Install on Android', card(row('Add Forge to your home screen', 'In Chrome: ⋮ menu › <b>Install app</b> (or “Add to Home screen”). It then runs full screen and works offline.') )));
};

SUB.ai = s => {
  const k = s.settings.aiKey;
  if (!k) return sec('setup', 'Set up', card(`<div class="st-row st-note">${mascotSVG('think', { size: 60 })}<span class="st-l"><b>The AI coach is off</b><span>Optional: chat with a coach that knows your data, snap meal photos and get plan suggestions. It needs your own Anthropic API key (pay-as-you-go, usually cents per chat).</span></span></div>`
    + `<div class="st-row st-block"><label class="st-l" for="k"><b>Anthropic API key</b><span>Starts with sk-ant-. Create one at console.anthropic.com.</span></label><div class="st-ctl st-keyrow"><input class="inp" id="k" type="password" autocomplete="off" spellcheck="false" placeholder="sk-ant-…"><button class="btn sm" data-act="saveKey">Save key</button></div></div>`
    + link('Open the coach', 'See what it can do first', 'data-go="/coach"')), '🔒 The key stays on this phone, is sent only to Anthropic and is never included in backups or exports.');
  const auto = (s.settings.aiAuto || 'ask') === 'auto', snap = s.settings.aiSnapOk;
  return sec('setup', 'Coach', card(row('Connected', 'Your key is saved on this phone.', '<span class="chip good">On</span>') + link('Open the coach', 'Chat, plan reviews and suggestions', 'data-go="/coach"')))
    + sec('model', 'Model', card(`<div class="st-row st-block"><label class="st-l" for="aim"><b>AI model</b><span>Haiku is fast and cheapest; bigger models think harder and cost more.</span></label><div class="st-ctl"><select class="inp" id="aim">${AI.MODELS.map(([v, l]) => `<option value="${v}" ${AI.modelOf(s) === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div></div>`
      + sw(s.settings.aiFull !== false, 'Share full history', 'All weigh-ins, workouts, bests and daily logs. Off = last 10 workouts only (cheaper).', 'data-act="aiFull"')))
    + sec('auto', 'Plan changes', card(block('When the coach suggests changes', auto ? 'Applied instantly within safe limits, and the coach reviews your week once a week. You can always undo.' : 'Nothing changes until you tap Apply.', `<div class="seg st-seg" role="group" aria-label="When the coach suggests plan changes">${[['ask', 'Ask me first'], ['auto', 'Apply automatically']].map(([v, l]) => `<button class="${(auto ? 'auto' : 'ask') === v ? 'on' : ''}" aria-pressed="${(auto ? 'auto' : 'ask') === v}" data-act="aiAutoSet" data-v="${v}">${l}</button>`).join('')}</div>`)
      + `<div class="st-row st-btns"><button class="btn sec sm" data-act="aiBuild">✨ Build my whole plan with AI</button>${s.planBackup ? '<button class="btn sec sm" data-act="aiUndo">↩ Undo last AI change</button>' : ''}</div>`))
    + sec('cost', 'Cost, usage & memory', card(aiSettingsExtra(s), 'st-pad st-ai'))
    + sec('consent', 'Permissions', card(row('Meal photo consent', snap ? `Given ${C.fmtDate(C.dayKey(new Date(snap)))}. Reset to see the explanation again before the next photo.` : 'Asked the first time you snap a meal.', snap ? '<button class="btn sm sec" data-act="stSnapReset">Reset</button>' : '<span class="chip">Not asked yet</span>')))
    + sec('danger', 'Danger zone', card(row('Remove API key', 'Turns the coach off and deletes this chat. Saved coach memories stay.', '<button class="btn sm danger" data-act="aiOff">Remove</button>'), 'st-danger'));
};

SUB.data = s => {
  const nat = N.hasNative(), lock = s.settings.bkLock, auto = nat ? ` Automatic weekly copy ${s.settings.autoBackupAt ? 'saved ' + ago(s.settings.autoBackupAt) : 'pending'} (newest 3 kept in Downloads).` : ' Browsers can’t back up by themselves — Forge reminds you every 2 weeks.';
  const old = !s.settings.lastBackup || Date.now() - s.settings.lastBackup > 14 * DAY;
  return sec('backup', 'Backup', card(row('Last backup', esc(auto.trim()), `<span class="chip ${old ? 'warn' : 'good'}">${ago(s.settings.lastBackup)}</span>`)
    + `<div class="st-row st-btns"><button class="btn" data-act="export">${nat ? 'Save backup to Downloads' : 'Back up now (JSON file)'}</button>${nat ? '<button class="btn sec sm" data-act="shareBk">Share backup…</button>' : ''}</div>`
    + sw(!!lock, 'Protect backups with a password', lock ? 'On · backup files need your password to open.' : 'Off · anyone with a backup file can read it.', 'data-act="bkLock"')
    + link('Keep a copy in the cloud', nat ? 'Share backup… › Drive, OneDrive or email' : 'Upload the file to Drive, OneDrive or email', 'data-act="cloudTip"')), 'Clearing browser data or uninstalling deletes your history — keep a recent backup somewhere safe.')
  + sec('export', 'Export', card(link('Spreadsheet (CSV)', 'Workouts, weights, food and more for Excel or Sheets', 'data-act="csvSheet"')
    + block('History for other AI assistants', 'A readable summary for ChatGPT, Claude, Gemini… Your AI key is never included.', `<div class="row"><button class="btn sec sm" data-act="copyRpt">Copy as text</button><button class="btn sec sm" data-act="shareRpt">${nat ? 'Share file' : 'Download .md'}</button></div>`)))
  + sec('restore', 'Restore', card(link('Restore from backup…', 'From a file, an on-device snapshot, or undo the last restore', 'data-act="restore"')), `Stored on this phone: about ${Math.max(1, Math.round(storedBytes() / 1024))} KB (photos separately).`)
  + sec('danger', 'Danger zone', card(row('Erase everything', 'Deletes all workouts, weights, measurements, photos and your plan from this phone.', '<button class="btn sm danger" data-act="wipe">Erase…</button>'), 'st-danger'));
};

SUB.feel = s => {
  const rm = reducedMotion();
  return sec('sound', 'Sound & touch', card(sw(!!s.settings.sound, 'Sounds', 'Beeps for rest countdowns, warm-ups and finished workouts.', 'data-act="tog" data-k="sound"') + sw(s.settings.vibrate !== false, 'Vibration', 'Short buzzes on taps, set completion and timers.', 'data-act="tog" data-k="vibrate"')))
  + sec('anim', 'Exercise animations', card(sw(lsGet('forge.fig3d', '1') !== '0', '3D viewer', 'Drag to rotate. Off = the lighter 2D drawing (better on older phones).', 'data-act="stLs" data-k="forge.fig3d" data-on="1" data-off="0"')
    + sw(lsGet('forge.figspeed', '1') === '.5', 'Start in slow motion', 'Play every demo at half speed so you can follow the tempo.', 'data-act="stLs" data-k="forge.figspeed" data-on=".5" data-off="1"')
    + sw(lsGet('forge.figghost', '1') !== '0', 'Range-of-motion ghost', 'A faint outline shows the start and end of each rep (3D).', 'data-act="stLs" data-k="forge.figghost" data-on="1" data-off="0"')), 'The viewer’s own buttons change these too; set-up callouts are switched on per exercise.')
  + sec('motion', 'Motion', card(row('Reduced motion', rm ? 'Your phone asks for less motion, so Forge skips slides, confetti and count-ups.' : 'Forge follows your phone’s setting. To calm animations, turn on Android Settings › Accessibility › <b>Remove animations</b>.', `<span class="chip ${rm ? 'good' : ''}">${rm ? 'On' : 'Off'}</span>`)))
  + sec('terms', 'Words', card(sw(s.settings.glossary !== false, 'Explain terms', 'Dotted words like RPE or deload open a plain-language explanation.', 'data-act="glossTog"')));
};

SUB.help = s => {
  const n = ARTICLES.filter(a => (s.guideRead || {})[a.id]).length;
  return sec('learn', 'Learn', card(link('Gym 101 — beginner guide', n ? `${n} of ${ARTICLES.length} read` : `${ARTICLES.length} one-minute reads: etiquette, form, food, soreness…`, 'data-go="/guide"')
    + link('Glossary', `${Object.keys(GLOSS).length} gym words explained simply`, 'data-act="stGloss"')))
  + sec('tour', 'Get to know Forge', card(link('Replay the app tour', 'Four quick tips on the Today screen', 'data-act="tourStart"') + link('What’s new', 'Recent improvements', 'data-act="stWhatsNew"')))
  + sec('safety', 'Stay safe', card(row('Listen to your body', 'Stop if you feel sharp pain, dizziness or chest discomfort. If you have a health condition, check with a doctor before starting.')));
};

SUB.about = () => sec('version', 'Version', card(row('Forge', 'Your personal gym coach — works offline.', `<span class="chip">${esc(window.FORGE_BUILD || 'dev')}</span>`)))
  + sec('privacy', 'Privacy', card(`<div class="st-row st-block"><span class="st-l"><b>Stays on this phone</b><span>Your profile, plan, workouts, weights, food diary and settings (browser storage). Progress photos (separate on-device storage, never in backups). No account, no analytics, no ads.</span></span></div>`
    + `<div class="st-row st-block"><span class="st-l"><b>Leaves only when you use it</b><span><b>AI coach</b> (only with your own key): your messages, a summary of your data and meal photos go to Anthropic. <b>Barcode scan</b>: only the barcode number goes to Open Food Facts. <b>Backups</b>: only where you save or share them.</span></span></div>`
    + `<div class="st-row st-block"><span class="st-l"><b>Android app</b><span>Health Connect data is exchanged on the phone with Samsung Health; the Galaxy Watch talks to the phone directly.</span></span></div>`))
  + sec('credits', 'Credits', card(row('Food data', 'Barcode lookups: © Open Food Facts contributors (openfoodfacts.org), ODbL — crowd-sourced estimates.') + row('Not medical advice', 'Forge provides general fitness guidance. Consult a doctor before starting if you have health conditions.')));

// ---------- async / module mounts per sub-screen ----------
const MOUNT = {
  reminders: host => nativeSettings(host),
  health: (host, s) => { stepCard(host, s); nativeSettings(host); watchSettings(host); },
};
function stepCard(host, s) {
  H.status().then(st => {
    const c = $('#stepcard', host); if (!c) return;
    const synced = s.settings.stepsSyncedAt ? new Date(s.settings.stepsSyncedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : null;
    let body;
    if (!st.native) body = needApp('Pull steps automatically from your Galaxy Watch / Samsung Health. Web browsers can’t read step data.') + '<p class="st-foot st-in-card">After installing: allow “install unknown apps” for your browser, open Forge and tap Connect here. Data is stored per app, so move your history with Data &amp; backup › Back up, then Restore.</p>';
    else if (!st.available) body = row('Health Connect isn’t ready', `Status: ${esc(st.status || 'unknown')}. Install or update it from Google Play, then tap Connect.`) + '<div class="st-row"><button class="btn sm" data-act="hcConnect">Connect</button></div>';
    else if (!st.granted || !s.settings.stepsAuto) body = row('Automatic steps', 'Your watch syncs to Samsung Health, which shares with Health Connect. Allow Forge to read <b>steps</b> and your daily total fills in by itself.', '<span class="chip">Off</span>') + '<div class="st-row"><button class="btn sm" data-act="hcConnect">Connect Health Connect</button></div><p class="st-foot st-in-card">In Samsung Health: Settings › Health Connect › allow Samsung Health to write Steps.</p>';
    else body = row('Automatic steps', synced ? 'Last sync ' + synced : 'Connected', '<span class="chip good">Connected</span>') + sw(!!s.settings.weightAuto, 'Also sync weight', 'Weigh-ins from your smart scale fill in automatically.', s.settings.weightAuto ? 'data-act="stWeightInfo"' : 'data-act="hcWeight"') + `<div class="st-row st-btns"><button class="btn sec sm" data-act="hcSync">Sync now</button><button class="btn ghost sm" data-act="hcOff">Disconnect</button></div>`;
    c.removeAttribute('aria-busy'); c.classList.remove('st-pad'); c.innerHTML = body;
  });
}

// ---------- form wiring (inputs that save on change) ----------
function wire(host, cat) {
  host.onchange = e => {
    const t = e.target;
    if (t.id === 'aim') { mutate(st => { st.settings.aiModel = t.value; }); toast('Model: ' + modelName(getState())); return; }
    if (t.dataset.rt) { mutate(st => { const r = (st.settings.reminders = remOf(st)); r[t.dataset.rt] = { ...r[t.dataset.rt], time: t.value || r[t.dataset.rt].time }; }); N.syncReminders(); toast('Reminder time saved ✓'); return; }
    if (t.id === 'st-name') { const v = t.value.trim().slice(0, 30); mutate(st => { st.profile.name = v; }); toast(v ? `Hi ${v} 👋` : 'Name cleared'); return; }
    if (t.id === 'st-goal') return saveGoal(t);
    if (t.id === 'st-wt') { const wt = t.value || '17:30'; mutate(st => { st.profile.workTime = wt; const r = (st.settings.reminders = remOf(st)); r.workout = { ...r.workout, time: wt }; }); N.syncReminders(); toast('Workout time saved ✓'); return; }
    if (t.id === 'st-age') { const a = Math.round(+t.value); if (!(a >= 14 && a <= 90)) { toast('Enter an age between 14 and 90'); t.value = getState().profile.age || ''; return; } mutate(st => { st.profile.age = a; }); toast('Age saved · targets updated'); return; }
    if (t.id === 'st-h' || t.id === 'st-ft' || t.id === 'st-in') {
      const cm = t.id === 'st-h' ? +t.value : ((+$('#st-ft', host).value || 0) * 12 + (+$('#st-in', host).value || 0)) * 2.54;
      if (!(cm >= 120 && cm <= 230)) { toast('Enter a realistic height'); return; }
      mutate(st => { st.profile.heightCm = Math.round(cm); }); toast('Height saved · targets updated'); return;
    }
  };
  host.onclick = e => {
    const sc = e.target.closest('[data-scd]'); if (sc && !sc.disabled) { const i = +sc.dataset.scd; mutate(st => { const a = cdOf(st); st.profile.cardioDays = a.includes(i) ? a.filter(x => x !== i) : [...a, i].sort((x, y) => x - y); }); markDirty(); haptic(8); return render(); }
    const wdb = e.target.closest('[data-swd]'); if (wdb) { const i = +wdb.dataset.swd; let msg = ''; mutate(st => { let a = wdOf(st); if (a.includes(i)) { if (a.length > 2) a = a.filter(x => x !== i); else msg = 'Pick at least 2 days'; } else if (a.length < 5) a = [...a, i].sort((x, y) => x - y); else msg = 'Max 5 lifting days'; st.profile.workDays = a; st.profile.days = a.length; if (Array.isArray(st.profile.cardioDays)) st.profile.cardioDays = st.profile.cardioDays.filter(x => !a.includes(x)); }); if (msg) toast(msg); else { markDirty(); haptic(8); } return render(); }
    const sg = e.target.closest('[data-pseg] button'); if (sg) { const v = sg.dataset.v, k = sg.parentElement.dataset.pseg; mutate(st => { st.profile[k] = k === 'barbell' ? v === 'true' : v; }); if (cat === 'plan') markDirty(); else toast('Saved · targets updated'); haptic(8); return render(); }
    const inj = e.target.closest('[data-pinj]'); if (inj) { const k = inj.dataset.pinj; mutate(st => { const a = st.profile.injuries; st.profile.injuries = a.includes(k) ? a.filter(x => x !== k) : [...a, k]; }); markDirty(); haptic(8); return render(); }
    const us = e.target.closest('[data-units] button'); if (us) { if (getState().settings.units === us.dataset.v) return; mutate(st => { st.settings.units = us.dataset.v; st.profile.units = us.dataset.v; }); toast(us.dataset.v === 'lb' ? 'Showing pounds' : 'Showing kilograms'); return render(); }
  };
}
function saveGoal(t) {
  const s = getState(), u = s.settings.units, kg = C.parseW(parseFloat(t.value), u);
  if (!(kg >= 35 && kg <= 300)) { toast('Enter a realistic goal weight'); t.value = C.dispW(s.profile.goalKg, u); return; }
  if (s.profile.heightCm && C.bmi(kg, s.profile.heightCm) < 18.5) { toast('That goal is below a healthy BMI — please pick a higher goal'); t.value = C.dispW(s.profile.goalKg, u); return; }
  mutate(st => { st.profile.goalKg = kg; }); toast(`Goal saved: ${C.dispW(kg, u)} ${C.uW(u)} ✓`);
}

// ---------- actions (moved from views2.js; names unchanged) ----------
A.hcConnect = async () => { const r = await H.connect(); toast(r.ok ? 'Steps connected ✓' : 'Not connected — allow Steps in Health Connect'); render(); };
A.hcSync = async () => { const ok = await H.syncSteps(true); toast(ok ? 'Steps synced ✓' : 'Sync failed'); render(); };
A.hcWeight = async () => { const ok = await H.enableWeight(); toast(ok ? 'Weight sync on ✓' : 'Weight permission not granted'); render(); };
A.stWeightInfo = () => toast('To stop weight sync, remove Forge’s weight access in Health Connect');
A.hcOff = async () => { if (!(await confirmSheet({ title: 'Disconnect steps?', body: 'Forge stops reading steps automatically. Steps already imported stay.', ok: 'Disconnect' }))) return; mutate(s => { s.settings.stepsAuto = false; }); toast('Steps disconnected'); render(); };
A.remTog = async t => { const k = t.dataset.k; mutate(st => { const r = (st.settings.reminders = remOf(st)); r[k] = { ...r[k], on: !r[k].on }; }); const ok = await N.syncReminders(); if (ok === false) { mutate(st => { st.settings.reminders[k].on = false; }); toast('Allow notifications for Forge in Android settings'); } else toast(getState().settings.reminders[k].on ? 'Reminder on ✓' : 'Reminder off'); render(); };
A.aiFull = () => { mutate(s => { s.settings.aiFull = s.settings.aiFull === false; }); toast(getState().settings.aiFull !== false ? 'Sharing full history' : 'Sharing last 10 workouts only'); render(); };
A.aiOff = async () => { if (!(await confirmSheet({ title: 'Remove your API key?', body: 'The AI coach turns off and this chat is deleted. Things the coach remembered stay, and you can add a key again any time.', ok: 'Remove key', danger: true }))) return; mutate(s => { delete s.settings.aiKey; s.coach = []; }); toast('Key removed'); render(); };
A.stSnapReset = () => { mutate(s => { delete s.settings.aiSnapOk; }); toast('Photo consent reset'); render(); };
A.tog = t => { const k = t.dataset.k; mutate(s => { s.settings[k] = s.settings[k] === undefined && k === 'vibrate' ? false : !s.settings[k]; }); const on = getState().settings[k]; toast(`${k === 'sound' ? 'Sounds' : 'Vibration'} ${on ? 'on' : 'off'}`); if (on && k === 'vibrate') haptic(20); render(); };
A.stLs = t => { const on = t.getAttribute('aria-checked') !== 'true'; lsSet(t.dataset.k, on ? t.dataset.on : t.dataset.off); toast('Saved — used next time you open an exercise'); render(); };
A.stGloss = () => { go('/guide'); setTimeout(() => { const g = $$('.card h3').find(h => h.textContent.trim() === 'Glossary'); g?.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'start' }); }, 200); };
A.stWhatsNew = () => showWhatsNew();
A.rebuild = async () => {
  const how = await guardRebuild(); if (!how) return; // custom / AI-built plan: ask before overwriting
  if (how === 'rebuild') mutate(s => { s.plan = generatePlan(s.profile, s.plan.phase, C.dayKey()); s.active = null; });
  sessionStorage.removeItem(PLAN_DIRTY);
  N.syncReminders();
  if (how === 'keep') { const bad = misfits(getState()); toast(bad.length ? `Saved. ${bad.length} exercise${bad.length > 1 ? 's' : ''} no longer fit — see Plan › Edit` : 'Settings saved ✓'); render(); return; }
  toast('Plan rebuilt ✓'); go('/plan');
};
A.phase = async () => { const pl = getState().plan, to = pl.phase === 'cut' ? 'build' : 'cut'; if (await confirmSheet({ title: to === 'build' ? 'Switch to muscle building?' : 'Switch to fat loss?', body: 'A new plan and calorie targets are generated. History is kept.' + (pl.edited || pl.aiBuilt ? ' <b>Your ' + (pl.aiBuilt ? 'AI-built' : 'customised') + ' plan will be replaced.</b>' : ''), ok: 'Switch' })) switchPhase(to); };
A.export = async () => { const pay = await backupPayload(); if (!pay) return; const r = await N.saveBackup(pay.text, backupName('forge-backup-' + C.dayKey(), pay.locked)); if (r.ok) markBackedUp(); toast(r.ok ? (r.path ? 'Saved to ' + r.path : 'Backup saved ✓') : 'Could not save backup'); if (r.ok) render(); };
A.shareBk = async () => { const pay = await backupPayload(); if (!pay) return; const r = await N.shareBackup(pay.text, backupName('forge-backup-' + C.dayKey(), pay.locked)); if (r?.ok) { markBackedUp(); render(); } };
A.wipe = async () => {
  const s = getState();
  if (!(await confirmSheet({ title: 'Erase everything?', body: `All workouts, weights, measurements, progress photos and your plan will be deleted from this phone. This can’t be undone.${s.settings.lastBackup ? ` Your last backup was ${ago(s.settings.lastBackup)}.` : ' <b>You have never made a backup.</b>'}`, ok: 'Erase everything', danger: true }))) return;
  reset(); try { await PH.clearAll(); } catch (e) {} sessionStorage.removeItem(PLAN_DIRTY); location.hash = '#/today'; render();
};
A.copyRpt = async () => { const t = buildReport(); try { await navigator.clipboard.writeText(t); toast('Copied — paste it into any AI chat'); } catch (e) { const a = document.createElement('textarea'); a.value = t; document.body.appendChild(a); a.select(); document.execCommand('copy'); a.remove(); toast('Copied — paste it into any AI chat'); } };
A.shareRpt = async () => { const n = 'forge-history-' + C.dayKey() + '.md'; await N.shareBackup(buildReport(), n, 'text/markdown'); };
