import { $, $$, I, toast, sheet, confirmSheet, haptic } from './ui.js';
import { recoveryCard } from './recovery.js';
import { getState, mutate, latestWeight, addWeight } from './store.js';
import * as C from './calc.js';
import { EX, EXERCISES, EQUIP_LABEL, isHome } from './exercises.js';
import { generatePlan, trendSeries, lastLog } from './plan.js';
import { lineChart, bars, ring } from './charts.js';
import { mountFigure } from './figure.js';
import { exRow, animOf, streak } from './views1.js';
import { A, go, render } from './core.js';
import { mascotSVG } from './mascot.js';
import * as IN from './insights.js';
import { explainCard } from './aiui.js';
import { bodyCard, openMeasureSheet } from './body.js';
import { guideLink } from './guide.js';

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

let libF = { q: '', eq: 'all' };
export function libraryView(host) {
  const f = libF;
  host.innerHTML = `<div class="top"><div><h1>Exercises</h1><div class="sub">Tap any exercise for an animated how-to</div></div></div>${guideLink()}<div class="search">${I.search}<input class="inp" id="q" placeholder="Search exercises or muscles" value="${C.esc(f.q)}"></div><div class="pill-row" style="margin-bottom:14px" id="eqs">${[['all', 'All'], ['home', 'Home · no gear'], ['machine', 'Machines'], ['dumbbell', 'Dumbbells'], ['bodyweight', 'Bodyweight'], ['cable', 'Cable'], ['barbell', 'Barbell'], ['cardio', 'Cardio']].map(([k, l]) => `<button class="pill ${k === f.eq ? 'on' : ''}" data-k="${k}">${l}</button>`).join('')}</div><div id="list"></div>`;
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

// Settings (#/settings and its sub-screens) and its actions live in js/settings.js.
