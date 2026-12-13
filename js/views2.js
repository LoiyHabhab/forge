import { $, $$, I, toast, sheet, confirmSheet, haptic } from './ui.js';
import { recoveryCard } from './recovery.js';
import { getState, mutate, latestWeight, replaceAll, reset, exportJSON, addWeight } from './store.js';
import * as C from './calc.js';
import { EX, EXERCISES, EQUIP_LABEL, isHome } from './exercises.js';
import { generatePlan, trendSeries, lastLog } from './plan.js';
import { lineChart, bars, ring } from './charts.js';
import { mountFigure } from './figure.js';
import { exRow, animOf, streak } from './views1.js';
import { A, go, render } from './core.js';
import { mascotSVG } from './mascot.js';
import * as IN from './insights.js';
import * as H from './health.js';
import { buildReport } from './report.js';
import * as N from './native.js';
import { nativeSettings } from './nativeui.js';
import { watchSettings } from './watchui.js';
import * as AI from './ai.js';
import { aiSettingsExtra, explainCard } from './aiui.js';
import { bodyCard, openMeasureSheet } from './body.js';
import * as PH from './photos.js';
import { guardRebuild, misfits } from './planedit.js';
import { markBackedUp, backupStatus } from './backup.js';
import { dataToolsHTML, backupPayload, backupName } from './datatools.js';
import { guideLink, learnCard } from './guide.js';

export function switchPhase(phase) {
  mutate(s => { s.profile.phase = phase; s.plan = generatePlan(s.profile, phase, C.dayKey()); s.calAdjust = 0; s.active = null; s.maint = null; });
  toast(phase === 'build' ? 'Muscle-building plan ready 💪' : 'Fat-loss plan ready'); go('/today'); render();
}

export function progressView(host) {
  const s = getState(), u = s.settings.units, p = s.profile, today = C.dayKey();
  const range = +(sessionStorage.getItem('rng') || 90);
  const ts = trendSeries(s.weights).filter(x => range === 0 || C.diffDays(today, x.d) <= range);
  const cur = latestWeight(s), start = s.weights[0].kg, lw = C.dispW;
  const change = cur - start;
  const pts = ts.map(x => ({ d: x.d, y: +lw(x.kg, u, 1), y2: +lw(x.trend, u, 1) }));
  // heatmap 13 weeks
  const mon = C.addDays(today, -C.dow(today) - 12 * 7); let heat = '';
  for (let w = 0; w < 13; w++) for (let d = 0; d < 7; d++) { const k = C.addDays(mon, w * 7 + d); const ls = s.logs.filter(l => l.d === k); heat += `<i class="${k > today ? '' : ls.some(l => l.type === 'lift') ? 'l2' : ls.length ? 'c' : ''}" style="${k > today ? 'opacity:.3' : ''}"></i>`; }
  // heat grid: columns are weeks -> use grid-auto-flow column
  const wkVol = []; const labels = [];
  for (let i = 7; i >= 0; i--) { const m = C.addDays(C.addDays(today, -C.dow(today)), -i * 7), e = C.addDays(m, 6); wkVol.push(s.logs.filter(l => l.d >= m && l.d <= e && l.type === 'lift').length); labels.push(C.fmtDate(m, { month: 'numeric', day: 'numeric' })); }
  // PRs
  const best = {};
  s.logs.forEach(l => (l.exercises || []).forEach(e => { const ex = EX[e.id]; if (!ex || ex.kind !== 'reps' || ex.assist) return; e.sets.filter(x => !x.warm && x.w > 0).forEach(x => { const v = C.e1rm(x.w, x.r); if (!best[e.id] || v > best[e.id].v) best[e.id] = { v, w: x.w, r: x.r, d: l.d }; }); }));
  const prs = Object.entries(best).sort((a, b) => b[1].d.localeCompare(a[1].d));
  const b = C.bmi(cur, p.heightCm);
  // nutrition: last 14 days of logged calories / protein
  const nd = []; for (let i = 13; i >= 0; i--) { const k = C.addDays(today, -i), x = s.daily[k] || {}; nd.push({ k, kcal: +x.kcal || 0, p: +x.protein || 0, steps: +x.steps || 0 }); }
  const kd = nd.slice(0, -1).filter(x => x.kcal), // averages skip today (still in progress)
    avg = (a, f) => a.length ? Math.round(a.reduce((t, x) => t + f(x), 0) / a.length) : 0;
  const tg = C.stateTargets(s, cur), stepsOn = nd.filter(x => x.steps);
  const tab = sessionStorage.getItem('ptab') || (s.plan.phase === 'cut' ? 'body' : 'strength');
  const TABS = [['strength', 'Strength'], ['body', 'Body'], ['nutrition', 'Nutrition']];
  const parts = IN.progressCards(s, today, true);
  const more = (rows, n, label) => rows.length <= n ? rows.join('') : rows.slice(0, n).join('') + `<div class="more-rows">${rows.slice(n).join('')}</div><button class="btn sm ghost show-all" data-act="moreRows" data-l="${label}" aria-expanded="false">${label}</button>`;
  const emptyS = (mood, txt, btn = '') => `<div class="empty">${mascotSVG(mood, { size: 72 })}<div class="grow"><p class="muted small">${txt}</p>${btn}</div></div>`;
  const prRows = prs.map(([id, v]) => `<button class="ex-row" data-go="/ex/${id}"><div class="grow"><b>${EX[id].name}</b><span>${C.dispW(v.w, u)} ${C.uW(u)} × ${v.r} · est. 1RM ${C.dispW(v.v, u, 0)}</span></div><span class="muted small">${C.fmtDate(v.d)}</span></button>`);
  const hist = [...s.logs].reverse().slice(0, 30).map(l => `<button class="ex-row" data-go="/log/${l.id}"><div class="grow"><b>${C.esc(l.name)}</b><span>${C.fmtDate(l.d, { weekday: 'short', month: 'short', day: 'numeric' })} · ${l.type === 'cardio' ? (l.mins ?? Math.round((l.durationSec || 0) / 60)) + ' min' : Math.round((l.durationSec || 0) / 60) + ' min · ' + (l.exercises || []).reduce((a, e) => a + e.sets.filter(x => !x.warm).length, 0) + ' sets'}</span></div>${l.prs?.length ? '<span class="chip warn">PR</span>' : ''}</button>`);
  const panel = (k, html) => `<div class="ptab-p" id="pt-${k}" role="tabpanel" aria-labelledby="ptb-${k}" ${tab === k ? '' : 'hidden'}>${html}</div>`;
  host.innerHTML = `<div class="top"><div><h1>Progress</h1><div class="sub">${s.logs.length} workout${s.logs.length === 1 ? '' : 's'} logged · ${streak(s)} day streak</div></div><button class="iconbtn" data-act="logWeight" aria-label="Log weight">${I.scale}</button></div>
  <div class="ptabs"><div class="seg" role="tablist" aria-label="Progress sections">${TABS.map(([k, l]) => `<button role="tab" id="ptb-${k}" aria-controls="pt-${k}" aria-selected="${tab === k}" class="${tab === k ? 'on' : ''}" data-act="ptab" data-k="${k}">${l}</button>`).join('')}</div></div>
  ${panel('strength', `${parts.scorecard}${recoveryCard(s)}
  ${s.logs.length ? '' : `<div class="card">${emptyS('ready', 'No workouts yet. Your strength story starts with workout #1 — it’s waiting on the Today tab.', '<button class="btn sm" data-go="/today">Go to Today</button>')}</div>`}
  <div class="card"><h3>Consistency <span class="muted small">13 weeks</span></h3><div class="heat" role="img" aria-label="Training calendar, last 13 weeks" style="grid-auto-flow:column;grid-template-rows:repeat(7,1fr);grid-template-columns:repeat(13,1fr)">${heat}</div><div class="row small muted" style="margin-top:10px"><span class="chip acc">Strength</span><span class="chip good" style="background:rgba(56,225,196,.15);color:var(--acc2)">Cardio</span></div></div>
  <div class="card"><h3>Workouts per week</h3>${bars({ vals: wkVol, labels, max: Math.max(4, ...wkVol) })}</div>
  ${parts.strength}
  <div class="card"><h3>Personal records ${prs.length ? `<span class="muted small">${prs.length}</span>` : ''}</h3>${prs.length ? more(prRows, 5, `Show all ${prs.length} records`) : '<p class="muted small">Complete a workout to start tracking records.</p>'}</div>
  <div class="card"><h3>History</h3>${hist.length ? more(hist, 6, `Show ${hist.length - 6} more`) : '<p class="muted small">Finished workouts appear here.</p>'}</div>`)}
  ${panel('body', `<div class="grid3" style="margin-bottom:12px"><div class="stat"><b>${lw(cur, u)}</b><span>Now (${C.uW(u)})</span></div><div class="stat"><b style="color:${change <= 0 ? 'var(--good)' : 'var(--warn)'}">${change > 0 ? '+' : ''}${lw(change, u)}</b><span>Since start</span></div><div class="stat"><b>${b.toFixed(1)}</b><span>BMI</span></div></div>
  <div class="card"><h3>Weight trend<span class="seg" style="width:auto;padding:2px" id="rng">${[[30, '1M'], [90, '3M'], [0, 'All']].map(([v, l]) => `<button style="padding:5px 10px;font-size:12px" class="${range === v ? 'on' : ''}" data-act="rng" data-v="${v}">${l}</button>`).join('')}</span></h3>${s.weights.length > 1 ? lineChart({ pts, goal: s.plan.phase === 'cut' ? +lw(p.goalKg, u, 1) : undefined, fmt: v => v.toFixed(0), unit: ' ' + C.uW(u) }) + '<p class="tiny" style="margin-top:6px">Dots = daily weigh-ins. Line = smoothed trend (ignores water-weight noise).</p>' : emptyS('think', 'Weigh in a few mornings this week and your trend line appears here.', '<button class="btn sm" data-act="logWeight">Log weight</button>')}</div>
  ${bodyCard(s)}`)}
  ${panel('nutrition', `${IN.calorieCard(s, today)}
  <div class="card"><h3><span>Calories <span class="muted small">· 14 days</span></span><a data-go="/food">Food diary</a></h3>${kd.length ? `<div class="nut-avg"><div class="stat"><b>${avg(kd, x => x.kcal).toLocaleString()}</b><span>avg kcal</span></div><div class="stat"><b>${avg(kd, x => x.p)} g</b><span>avg protein</span></div><div class="stat"><b>${kd.length}</b><span>of 13 days logged</span></div></div>${bars({ vals: nd.map(x => x.kcal), labels: nd.map(x => C.parseKey(x.k).getDate()), h: 120, max: Math.max(tg.kcal * 1.2, ...nd.map(x => x.kcal)), fmt: v => v >= 1000 ? (v / 1000).toFixed(1) + 'k' : v })}<p class="tiny" style="margin-top:6px">Target ${tg.kcal.toLocaleString()} kcal · ${tg.protein} g protein a day.</p>` : emptyS('think', 'Log meals for a few days to see your calorie and protein averages here.', '<button class="btn sm" data-go="/food">Open food diary</button>')}</div>
  ${stepsOn.length ? `<div class="card"><h3>Daily steps <span class="muted small">14 days · avg ${avg(stepsOn, x => x.steps).toLocaleString()}</span></h3>${bars({ vals: nd.map(x => x.steps), labels: nd.map(x => C.parseKey(x.k).getDate()), h: 120, max: Math.max(...nd.map(x => x.steps), 1), fmt: v => v >= 1000 ? (v / 1000).toFixed(1) + 'k' : v })}</div>` : ''}`)}`;
}
A.ptab = t => {
  const k = t.dataset.k; sessionStorage.setItem('ptab', k);
  document.querySelectorAll('.ptabs [role=tab]').forEach(b => { const on = b === t; b.classList.toggle('on', on); b.setAttribute('aria-selected', on); });
  document.querySelectorAll('.ptab-p').forEach(p => { p.hidden = p.id !== 'pt-' + k; });
  const bar = document.querySelector('.ptabs'); if (bar && bar.getBoundingClientRect().top <= 1) window.scrollTo(0, bar.offsetTop - 0);
};
A.moreRows = t => { const box = t.parentElement, open = box.classList.toggle('more-open'); t.setAttribute('aria-expanded', open); t.textContent = open ? 'Show less' : t.dataset.l; };
A.rng = t => { sessionStorage.setItem('rng', t.dataset.v); render(); };
A.logMeasure = () => openMeasureSheet();

export function logView(host, id) {
  const s = getState(), l = s.logs.find(x => x.id === id), u = s.settings.units;
  if (!l) return go('/progress');
  host.innerHTML = `<button class="back" data-go="/progress">${I.back} Progress</button><div class="top"><div><h1>${C.esc(l.name)}</h1><div class="sub">${C.fmtDate(l.d, { weekday: 'long', month: 'long', day: 'numeric' })}</div></div></div>
  ${l.type === 'cardio' ? `<div class="card"><b style="font-size:22px">${l.mins ?? Math.round((l.durationSec || 0) / 60)} min</b><p class="muted small">Effort: ${l.feel || '–'}</p></div>` : (l.exercises || []).map(e => `<div class="card"><h3>${EX[e.id]?.name || e.id}</h3>${e.sets.map((x, i) => `<div class="row sp small" style="padding:3px 0"><span class="muted">${x.warm ? 'Warm-up' : 'Set ' + (i + 1 - e.sets.slice(0, i).filter(y => y.warm).length)}</span><b>${EX[e.id]?.kind === 'time' ? x.r + ' s' : (x.w ? C.dispW(x.w, u) + ' ' + C.uW(u) + ' × ' : '') + x.r}</b></div>`).join('')}</div>`).join('')}
  <button class="btn danger" data-act="delLog" data-id="${l.id}">Delete this workout</button>`;
}
A.delLog = async t => { if (await confirmSheet({ title: 'Delete workout?', body: 'This removes it from your history and progression.', ok: 'Delete', danger: true })) { mutate(s => { s.logs = s.logs.filter(l => l.id !== t.dataset.id); }); go('/progress'); } };

export function libraryView(host) {
  const f = { q: '', eq: 'all' };
  host.innerHTML = `<div class="top"><div><h1>Exercises</h1><div class="sub">Tap any exercise for an animated how-to</div></div></div>${guideLink()}<div class="search">${I.search}<input class="inp" id="q" placeholder="Search exercises or muscles"></div><div class="pill-row" style="margin-bottom:14px" id="eqs">${[['all', 'All'], ['home', 'Home · no gear'], ['machine', 'Machines'], ['dumbbell', 'Dumbbells'], ['bodyweight', 'Bodyweight'], ['cable', 'Cable'], ['barbell', 'Barbell'], ['cardio', 'Cardio']].map(([k, l]) => `<button class="pill ${k === 'all' ? 'on' : ''}" data-k="${k}">${l}</button>`).join('')}</div><div id="list"></div>`;
  const list = $('#list', host);
  const draw = () => { const q = f.q.toLowerCase(); list.innerHTML = (f.eq === 'home' ? '<p class="tiny" style="margin:-4px 2px 10px">No gym needed. A few use a sturdy chair, a wall, a stair or a towel — each setup says exactly what.</p>' : '') + (EXERCISES.filter(e => (f.eq === 'all' || e.equip === f.eq || (f.eq === 'home' && isHome(e))) && (!q || (e.name + e.muscle + e.sec.join(' ')).toLowerCase().includes(q))).map(e => exRow(e.id, e.muscle + ' · ' + EQUIP_LABEL[e.equip], `data-go="/ex/${e.id}"`)).join('') || '<p class="muted">No matches.</p>'); };
  $('#q', host).oninput = e => { f.q = e.target.value; draw(); };
  $('#eqs', host).onclick = e => { const b = e.target.closest('[data-k]'); if (!b) return; f.eq = b.dataset.k; $$('#eqs .pill', host).forEach(x => x.classList.toggle('on', x === b)); draw(); };
  draw();
}

// exercise detail: "at a glance" (feel / breathe / tempo) and "if it hurts" (tip + safer alternative) — fields are optional
const AVOID_LABEL = { knee: 'knee', back: 'lower-back', shoulder: 'shoulder', wrist: 'wrist' };
function glance(ex) {
  const t = /^\d-\d-\d$/.test(ex.tempo || '') && ex.kind === 'reps' ? ex.tempo.split('-') : null;
  const rows = [['Feel it', ex.feel], ['Breathe', ex.breath], ['Tempo', t && `${ex.tempo} — lower ${t[0]} s · pause ${t[1]} s · lift ${t[2]} s`]].filter(r => r[1]);
  return rows.length ? `<div class="card" style="margin-top:14px"><h3>At a glance</h3>${rows.map(([k, v]) => `<div class="row" style="gap:12px;align-items:flex-start;padding:5px 0"><b class="small" style="flex:none;width:64px;color:var(--acc)">${k}</b><span class="small" style="color:#d5dcf0">${v}</span></div>`).join('')}</div>` : '<div style="margin-top:14px"></div>';
}
function hurtCard(ex) {
  const alt = ex.regress && EX[ex.regress];
  const caution = ex.avoid.length ? `<p style="margin-top:${ex.hurt ? 8 : 0}px">With ${ex.avoid.map(a => AVOID_LABEL[a] || a).join(' / ')} issues your plan leaves this out automatically.</p>` : '';
  if (!ex.hurt && !caution && !alt) return '';
  return `<div class="tip warn" style="margin-bottom:14px"><b>If it hurts</b><p style="margin-top:4px">${ex.hurt || 'Stop the set if you feel sharp or pinching pain.'}</p>${caution}<p class="tiny" style="margin-top:8px;color:inherit;opacity:.8">Mild muscle burn is normal; sharp, pinching or joint pain is not — stop and get it checked if it persists.</p></div>${alt ? `<div class="small muted" style="margin:0 0 6px 2px">Easier / safer alternative</div>${exRow(alt.id, alt.muscle + ' · ' + EQUIP_LABEL[alt.equip], `data-go="/ex/${alt.id}"`)}<div style="height:8px"></div>` : ''}`;
}
export function exerciseView(host, id) {
  const s = getState(), ex = EX[id], u = s.settings.units; if (!ex) return go('/library');
  const hist = lastLog(s.logs, id, 5);
  host.innerHTML = `<button class="back" onclick="if (history.length > 1) history.back(); else location.hash = '#/library'">${I.back} Back</button><h1 style="font-size:26px;letter-spacing:-.02em">${ex.name}</h1>${ex.why ? `<p class="muted small" style="margin-top:4px">${ex.why}</p>` : ''}<div class="row wrap" style="gap:6px;margin:8px 0 14px"><span class="chip acc">${ex.muscle}</span>${ex.sec.map(x => `<span class="chip">${x}</span>`).join('')}<span class="chip">${EQUIP_LABEL[ex.equip]}</span></div>
  <div class="fig" id="fig"><div class="cue" id="cue"></div></div>
  ${glance(ex)}
  <div class="card"><h3>Set up</h3><ol class="steps">${ex.setup.map(x => `<li>${x}</li>`).join('')}</ol></div>
  <div class="card"><h3>Form cues</h3><ul class="dots">${ex.cues.map(x => `<li>${x}</li>`).join('')}</ul></div>
  <div class="card"><h3>Common mistakes</h3><ul class="dots bad">${ex.mistakes.map(x => `<li>${x}</li>`).join('')}</ul></div>
  ${ex.note ? `<div class="tip" style="margin-bottom:14px">${ex.note}</div>` : ''}
  ${hurtCard(ex)}
  ${explainCard(id)}
  ${hist.length ? `<div class="card"><h3>Your recent sessions</h3>${hist.map(h => `<div class="row sp small" style="padding:4px 0"><span class="muted">${C.fmtDate(h.d)}</span><b>${h.sets.filter(x => !x.warm).map(x => (ex.kind === 'time' ? x.r + 's' : (x.w ? C.dispW(x.w, u) + '×' : '') + x.r)).join(' · ')}</b></div>`).join('')}</div>` : ''}`;
  const f = mountFigure($('#fig', host), animOf(id), { cueEl: $('#cue', host), tempo: ex.kind === 'reps' ? ex.tempo : '' });
  return () => f.destroy();
}

export function settingsView(host) {
  const s = getState(), p = s.profile, u = s.settings.units;
  const seg = (k, opts, cur) => `<div class="seg" data-pseg="${k}">${opts.map(([v, l]) => `<button class="${String(cur) === String(v) ? 'on' : ''}" data-v="${v}">${l}</button>`).join('')}</div>`;
  host.innerHTML = `<div class="top"><div><h1>Settings</h1><div class="sub">Everything is stored on this device</div></div></div><div class="stagger">
  <div class="card"><h3>Profile & plan</h3>
  <div class="field"><label>Name</label><input class="inp" id="s-name" value="${C.esc(p.name || '')}"></div>
  <div class="field"><label>Goal weight (${C.uW(u)})</label><input class="inp" id="s-goal" type="number" step="0.1" inputmode="decimal" value="${C.dispW(p.goalKg, u)}"></div>
  <div class="field"><label>Training days <span class="muted small">pick 2–5</span></label><div class="seg wd">${['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((n, i) => `<button type="button" class="${wdOf(p, s).includes(i) ? 'on' : ''}" data-swd="${i}">${n}</button>`).join('')}</div></div>
  <div class="field"><label>Cardio days <span class="muted small">optional, easy walking/bike</span></label><div class="seg wd">${['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((n, i) => { const lift = wdOf(p, s).includes(i), on = cdOf(p, s).includes(i); return `<button type="button" class="${on ? 'on' : ''}" ${lift ? 'disabled style="opacity:.35"' : ''} data-scd="${i}">${n}</button>`; }).join('')}</div><p class="tiny" style="margin-top:6px">${cdOf(p, s).length ? 'Tap days to add or remove cardio. Saved when you rebuild the plan.' : 'No cardio days — only your strength days are scheduled.'}</p></div>
  <div class="field"><label>Usual workout time</label><input class="inp" id="s-wt" type="time" value="${p.workTime || '17:30'}"></div>
  <div class="field"><label>Equipment</label>${seg('equip', [['gym', 'Gym'], ['dumbbells', 'Dumbbells'], ['bodyweight', 'No gear']], p.equip)}</div>
  <div class="field"><label>Experience</label>${seg('experience', [['beginner', 'Beginner'], ['intermediate', 'Intermediate']], p.experience)}</div>
  <div class="field"><label>Daily activity</label>${seg('activity', [['low', 'Low'], ['light', 'Light'], ['moderate', 'Active']], p.activity)}</div>
  <div class="field"><label>Joint issues</label><div class="pill-row">${[['knee', 'Knees'], ['back', 'Lower back'], ['shoulder', 'Shoulders'], ['wrist', 'Wrists']].map(([k, l]) => `<button class="pill ${p.injuries.includes(k) ? 'on' : ''}" data-pinj="${k}">${l}</button>`).join('')}</div></div>
  <div class="field"><label>Barbell exercises (muscle phase)</label>${seg('barbell', [['false', 'Off'], ['true', 'I can use a barbell']], p.barbell)}</div>
  <button class="btn" data-act="rebuild">Save & rebuild my plan</button><p class="tiny" style="margin-top:8px">Rebuilding keeps all history. Your current week schedule is regenerated.</p></div>
  <div class="card"><h3>Phase</h3><p class="small muted" style="margin-bottom:10px">Current: <b style="color:var(--tx)">${s.plan.phase === 'cut' ? 'Fat loss' : 'Muscle building'}</b></p><button class="btn sec" data-act="phase">${s.plan.phase === 'cut' ? 'Switch to muscle building' : 'Switch to fat loss'}</button></div>
  ${learnCard(s)}
  <div class="card"><h3>App</h3><div class="field"><label>Units</label><div class="seg" data-useg>${[['kg', 'kg'], ['lb', 'lb']].map(([v, l]) => `<button class="${u === v ? 'on' : ''}" data-v="${v}">${l}</button>`).join('')}</div></div>
  <div class="row sp" style="margin-bottom:10px"><span>Sounds</span><button class="pill ${s.settings.sound ? 'on' : ''}" data-act="tog" data-k="sound">${s.settings.sound ? 'On' : 'Off'}</button></div>
  <div class="row sp"><span>Vibration</span><button class="pill ${s.settings.vibrate ? 'on' : ''}" data-act="tog" data-k="vibrate">${s.settings.vibrate ? 'On' : 'Off'}</button></div></div>
  ${N.hasNative() ? (() => { const r = { ...N.DEFAULT_REMINDERS, ...(s.settings.reminders || {}) }; const row = (k, l) => `<div class="row sp" style="margin-bottom:10px"><div><b>${l}</b></div><div class="row" style="gap:8px"><input class="inp" type="time" data-rt="${k}" value="${r[k].time}" style="width:118px;padding:8px 10px;font-size:15px"><button class="pill ${r[k].on ? 'on' : ''}" data-act="remTog" data-k="${k}">${r[k].on ? 'On' : 'Off'}</button></div></div>`; return `<div class="card"><h3>Reminders</h3>${row('workout', 'Workout days')}${row('weigh', 'Weigh-in (Mon & Thu)')}${row('water', 'Daily hydration')}</div>`; })() : ''}
  <div class="card" id="stepcard" aria-busy="true"><h3>Automatic steps</h3><div class="skel"></div><div class="skel w60"></div><div class="skel h44"></div></div>
  <div class="card"><h3>AI Coach (Claude)</h3>${s.settings.aiKey ? `<div class="field"><label>Model</label><select class="inp" id="aim">${AI.MODELS.map(([v, l]) => `<option value="${v}" ${(s.settings.aiModel || AI.MODELS[0][0]) === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div><div class="row sp" style="margin-bottom:12px"><div><b>Share full history</b><div class="tiny">All weigh-ins, workouts, bests &amp; daily logs. Off = last 10 workouts only (cheaper).</div></div><button class="pill ${s.settings.aiFull !== false ? 'on' : ''}" data-act="aiFull">${s.settings.aiFull !== false ? 'On' : 'Off'}</button></div><div class="field"><label>When the coach suggests plan changes</label><div class="seg">${[['ask', 'Ask me first'], ['auto', 'Apply automatically']].map(([k, l]) => `<button class="${(s.settings.aiAuto || 'ask') === k ? 'on' : ''}" data-act="aiAutoSet" data-v="${k}">${l}</button>`).join('')}</div><p class="tiny" style="margin-top:6px">${(s.settings.aiAuto || 'ask') === 'auto' ? 'Auto: changes are applied instantly within safe limits, and the coach reviews your week automatically once a week. You can always undo.' : 'Ask: nothing changes until you tap Apply.'}</p></div>
  <button class="btn sec" style="margin-bottom:10px" data-act="aiBuild">✨ Build my whole plan with AI</button>${s.planBackup ? '<button class="btn sec" style="margin-bottom:10px" data-act="aiUndo">↩ Undo last AI change</button>' : ''}
  ${aiSettingsExtra(s)}<div class="row"><button class="btn sm" data-go="/coach">Open coach</button><button class="btn sm sec" data-act="aiOff">Remove key</button></div>` : '<p class="small muted" style="margin-bottom:10px"><span class="chip">Off</span> Optional: chat with a coach that knows your data, snap meal photos, and get plan suggestions. Needs your own Anthropic API key.</p><button class="btn sec" data-go="/coach">Set up AI Coach</button>'}</div>
  <div class="card"><h3>Your data</h3>${backupStatus(s)}<button class="btn sec" data-act="export" style="margin-bottom:10px">${N.hasNative() ? 'Save backup to Downloads' : 'Export backup (JSON)'}</button>${N.hasNative() ? '<button class="btn sec" data-act="shareBk" style="margin-bottom:10px">Share backup…</button>' : ''}${dataToolsHTML(s)}<div class="tiny" style="margin:4px 0 6px">For other AI assistants (ChatGPT, Claude, Gemini…):</div><div class="row" style="margin-bottom:10px"><button class="btn sec sm" data-act="copyRpt">Copy as text</button><button class="btn sec sm" data-act="shareRpt">${N.hasNative() ? 'Share file' : 'Download .md'}</button></div><button class="btn sec" style="margin-bottom:10px" data-act="restore">Restore from backup…</button><button class="btn danger" data-act="wipe">Erase everything</button><p class="tiny" style="margin-top:8px">Back up regularly — clearing browser data deletes your history.</p></div>
  <div class="card"><h3>Install on Android</h3><p class="small muted">Open this page in Chrome → ⋮ menu → <b>Install app</b> (or "Add to Home screen"). It then runs full screen and works offline.</p></div>
  <p class="tiny" style="text-align:center">Barcode lookups: data © Open Food Facts contributors (openfoodfacts.org), ODbL — crowd-sourced estimates.</p>
  <p class="tiny" style="text-align:center">App build: ${window.FORGE_BUILD || 'dev'}</p>
  <p class="tiny" style="text-align:center;padding:8px 20px">Forge provides general fitness guidance, not medical advice. Stop if you feel sharp pain, dizziness or chest discomfort, and consult a doctor before starting if you have health conditions.</p></div>`;
  host.onchange = e => { if (e.target.id === 'aim') { mutate(st => { st.settings.aiModel = e.target.value; }); return; } const t = e.target.closest('[data-rt]'); if (!t) return; mutate(st => { const r = (st.settings.reminders = { ...N.DEFAULT_REMINDERS, ...(st.settings.reminders || {}) }); r[t.dataset.rt] = { ...r[t.dataset.rt], time: t.value || r[t.dataset.rt].time }; }); N.syncReminders(); toast('Reminder updated'); };
  host.onclick = e => {
    const sc = e.target.closest('[data-scd]'); if (sc && !sc.disabled) { const i = +sc.dataset.scd; mutate(st => { const a = cdOf(st.profile, st); st.profile.cardioDays = a.includes(i) ? a.filter(x => x !== i) : [...a, i].sort((x, y) => x - y); }); $$('[data-scd]').forEach(b => b.classList.toggle('on', cdOf(getState().profile, getState()).includes(+b.dataset.scd))); return; }
    const sw = e.target.closest('[data-swd]'); if (sw) { const i = +sw.dataset.swd; mutate(st => { let a = wdOf(st.profile, st); if (a.includes(i)) { if (a.length > 2) a = a.filter(x => x !== i); else toast('Pick at least 2 days'); } else if (a.length < 5) a = [...a, i].sort((x, y) => x - y); else toast('Max 5 lifting days'); st.profile.workDays = a; st.profile.days = a.length; }); $$('[data-swd]').forEach(b => b.classList.toggle('on', wdOf(getState().profile, getState()).includes(+b.dataset.swd))); return; }
    const sg = e.target.closest('[data-pseg] button'); if (sg) { let v = sg.dataset.v; const k = sg.parentElement.dataset.pseg; mutate(st => { st.profile[k] = k === 'days' ? +v : k === 'barbell' ? v === 'true' : v; }); $$('button', sg.parentElement).forEach(b => b.classList.toggle('on', b === sg)); return; }
    const inj = e.target.closest('[data-pinj]'); if (inj) { const k = inj.dataset.pinj; mutate(st => { const a = st.profile.injuries; st.profile.injuries = a.includes(k) ? a.filter(x => x !== k) : [...a, k]; }); inj.classList.toggle('on'); return; }
    const us = e.target.closest('[data-useg] button'); if (us) { mutate(st => { st.settings.units = us.dataset.v; st.profile.units = us.dataset.v; }); render(); }
  };
  nativeSettings(host);
  watchSettings(host);
  H.status().then(st => {
    const c = $('#stepcard', host); if (!c) return;
    const synced = s.settings.stepsSyncedAt ? new Date(s.settings.stepsSyncedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : null;
    let body;
    if (!st.native) body = `<p class="small muted" style="margin-bottom:12px">Pull steps automatically from your Galaxy Watch / Samsung Health. This needs the Forge Android app (a small wrapper around this site) — web browsers can't read step data.</p><a class="btn" href="${H.APK_URL}" download>Download Forge for Android</a><p class="tiny" style="margin-top:8px">After installing: allow "install unknown apps" for your browser, open Forge, then come back here and tap Connect. Your data is stored per app, so use Export → Import to move your history over.</p>`;
    else if (!st.available) body = `<p class="small muted" style="margin-bottom:12px">Health Connect isn't ready (${st.status}). Install or update it from Google Play, then tap Connect.</p><button class="btn" data-act="hcConnect">Connect</button>`;
    else if (!st.granted || !s.settings.stepsAuto) body = `<p class="small muted" style="margin-bottom:12px">Your watch syncs to Samsung Health, which shares with Health Connect. Allow Forge to read <b>steps</b> and your daily total fills in automatically.</p><button class="btn" data-act="hcConnect">Connect Health Connect</button><p class="tiny" style="margin-top:8px">In Samsung Health: Settings → Health Connect → allow Samsung Health to write Steps.</p>`;
    else body = `<div class="row sp" style="margin-bottom:10px"><span class="chip good">Connected</span><span class="muted small">${synced ? 'Last sync ' + synced : ''}</span></div><div class="row wrap"><button class="btn sec sm" data-act="hcSync">Sync now</button>${s.settings.weightAuto ? '<span class="chip good">Weight synced</span>' : '<button class="btn sec sm" data-act="hcWeight">Also sync weight</button>'}<button class="btn sec sm" data-act="hcOff">Disconnect</button></div>`;
    c.removeAttribute('aria-busy'); c.innerHTML = '<h3>Automatic steps</h3>' + body;
  });
}
A.hcConnect = async () => { const r = await H.connect(); toast(r.ok ? 'Steps connected ✓' : 'Not connected — allow Steps in Health Connect'); render(); };
A.hcSync = async () => { const ok = await H.syncSteps(true); toast(ok ? 'Steps synced ✓' : 'Sync failed'); render(); };
A.hcWeight = async () => { const ok = await H.enableWeight(); toast(ok ? 'Weight sync on ✓' : 'Weight permission not granted'); render(); };
A.hcOff = () => { mutate(s => { s.settings.stepsAuto = false; }); render(); };
A.remTog = async t => { const k = t.dataset.k; mutate(st => { const r = (st.settings.reminders = { ...N.DEFAULT_REMINDERS, ...(st.settings.reminders || {}) }); r[k] = { ...r[k], on: !r[k].on }; }); const ok = await N.syncReminders(); if (ok === false) { mutate(st => { st.settings.reminders[k].on = false; }); toast('Allow notifications for Forge in Android settings'); } render(); };
A.aiFull = () => { mutate(s => { s.settings.aiFull = s.settings.aiFull === false; }); render(); };
A.aiOff = () => { mutate(s => { delete s.settings.aiKey; s.coach = []; }); toast('Key removed'); render(); };
A.tog = t => { const k = t.dataset.k; mutate(s => { s.settings[k] = !s.settings[k]; }); render(); };
A.rebuild = async () => {
  const v = parseFloat($('#s-goal').value), u = getState().settings.units;
  const wt = $('#s-wt').value || '17:30', name = $('#s-name').value.trim();
  const how = await guardRebuild(); if (!how) return; // custom / AI-built plan: ask before overwriting
  mutate(s => { s.profile.workTime = wt; const r = (s.settings.reminders = { ...N.DEFAULT_REMINDERS, ...(s.settings.reminders || {}) }); r.workout = { ...r.workout, time: wt }; s.profile.name = name; if (v > 0) s.profile.goalKg = C.parseW(v, u); if (how === 'rebuild') { s.plan = generatePlan(s.profile, s.plan.phase, C.dayKey()); s.active = null; } });
  N.syncReminders();
  if (how === 'keep') { const bad = misfits(getState()); toast(bad.length ? `Saved. ${bad.length} exercise${bad.length > 1 ? 's' : ''} no longer fit — see Plan › Edit` : 'Settings saved ✓'); render(); return; }
  toast('Plan rebuilt ✓'); go('/plan');
};
A.phase = async () => { const pl = getState().plan, to = pl.phase === 'cut' ? 'build' : 'cut'; if (await confirmSheet({ title: 'Switch phase?', body: 'A new plan and calorie targets are generated. History is kept.' + (pl.edited || pl.aiBuilt ? ' <b>Your ' + (pl.aiBuilt ? 'AI-built' : 'customised') + ' plan will be replaced.</b>' : ''), ok: 'Switch' })) switchPhase(to); };
A.export = async () => { const pay = await backupPayload(); if (!pay) return; const r = await N.saveBackup(pay.text, backupName('forge-backup-' + C.dayKey(), pay.locked)); if (r.ok) markBackedUp(); toast(r.ok ? (r.path ? 'Saved to ' + r.path : 'Backup saved') : 'Could not save backup'); };
A.shareBk = async () => { const pay = await backupPayload(); if (!pay) return; const r = await N.shareBackup(pay.text, backupName('forge-backup-' + C.dayKey(), pay.locked)); if (r?.ok) markBackedUp(); };
A.wipe = async () => { if (await confirmSheet({ title: 'Erase everything?', body: 'All workouts, weights, measurements, progress photos and your plan will be deleted from this device.', ok: 'Erase', danger: true })) { reset(); try { await PH.clearAll(); } catch (e) {} location.hash = '#/today'; render(); } };

A.copyRpt = async () => { const t = buildReport(); try { await navigator.clipboard.writeText(t); toast('Copied — paste it into any AI chat'); } catch (e) { const a = document.createElement('textarea'); a.value = t; document.body.appendChild(a); a.select(); document.execCommand('copy'); a.remove(); toast('Copied — paste it into any AI chat'); } };
A.shareRpt = async () => { const n = 'forge-history-' + C.dayKey() + '.md'; await N.shareBackup(buildReport(), n, 'text/markdown'); };

function wdOf(p, s) { return p.workDays || s.plan.sched.filter(x => x.type === 'lift').map(x => x.dow); }

function cdOf(p, s) { return Array.isArray(p.cardioDays) ? p.cardioDays : s.plan.sched.filter(x => x.type === 'cardio').map(x => x.dow); }
