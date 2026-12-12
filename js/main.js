import { $, $$, I, toast, sheet, confirmSheet, animateRings, countUp, haptic } from './ui.js';
import { getState, load, save, mutate, onChange, addWeight, latestWeight, daily, reset, replaceAll, exportJSON } from './store.js';
import * as C from './calc.js';
import { EX, EXERCISES } from './exercises.js';
import { generatePlan, weekNumber, prescribe, isDeload, weeklyReview, trendSeries, mondayOf } from './plan.js';
import { onboarding } from './onboarding.js';
import { coachView } from './coach.js';
import { todayView, planView, sessionView } from './views1.js';
import { progressView, libraryView, exerciseView, settingsView, logView } from './views2.js';
import { bodyView } from './body.js';
import { foodView } from './food.js';
import { startWorkout, resumeWorkout } from './workout.js';
import { A, go, render, setRender } from './core.js';
import { syncSteps, syncWeight } from './health.js';
import { syncReminders, pushWidgets, launchRoute } from './native.js';
import { weeklyAuto } from './ai.js';
import './aiui.js';
setRender(renderImpl);

const root = $('#app'), nav = $('#nav');
const NAV = [['today', 'Today', I.today], ['plan', 'Plan', I.plan], ['progress', 'Progress', I.progress], ['library', 'Library', I.library], ['settings', 'Settings', I.cog]];
let teardown = null;
let lastHash = null;
function renderImpl() {
  const keepY = lastHash === location.hash ? window.scrollY : 0; lastHash = location.hash;
  const s = getState();
  teardown?.(); teardown = null;
  const [, route = 'today', arg, arg2] = (location.hash.slice(1) || '/today').split('/');
  const view = s.profile ? route : 'onboarding';
  nav.classList.toggle('hide', view === 'onboarding');
  nav.innerHTML = `<div class="nav-in">${NAV.map(([k, l, ic]) => `<a href="#/${k}" class="${view === k || (k === 'library' && view === 'ex') || (k === 'plan' && view === 'session') || (k === 'progress' && (view === 'log' || view === 'body')) || (k === 'today' && view === 'food') ? 'on' : ''}">${ic}<span>${l}</span></a>`).join('')}</div>`;
  const map = { onboarding, today: todayView, plan: planView, session: sessionView, progress: progressView, library: libraryView, ex: exerciseView, settings: settingsView, log: logView, coach: coachView, body: bodyView, food: foodView };
  const fn = map[view] || todayView;
  root.innerHTML = '<div class="view"></div>';
  const host = root.firstElementChild;
  teardown = fn(host, arg, arg2) || null;
  animateRings(host);
  window.scrollTo(0, keepY);
}
document.addEventListener('click', e => {
  const t = e.target.closest('[data-act]');
  if (t && A[t.dataset.act]) { e.preventDefault(); A[t.dataset.act](t, e); }
  const g = e.target.closest('[data-go]'); if (g) { go(g.dataset.go); }
});
window.addEventListener('hashchange', render);

// Global actions
A.startWorkout = (t) => { haptic(20); startWorkout(t.dataset.key, t.dataset.type); };
A.resume = () => resumeWorkout();
A.logWeight = () => {
  const s = getState(), u = s.settings.units, cur = latestWeight(s);
  const sh = sheet(`<h2 style="margin-bottom:12px">Log weight</h2><div class="field"><label>Today's weight (${C.uW(u)})</label><input class="inp" id="lw" type="number" inputmode="decimal" step="0.1" value="${C.dispW(cur, u)}"></div><p class="tiny" style="margin-bottom:14px">Tip: weigh yourself in the morning after the toilet, before eating. Your plan adapts to the <b>trend</b>, not single days.</p><button class="btn" id="lwok">Save</button>`);
  const inp = $('#lw', sh.el); setTimeout(() => { inp.focus(); inp.select(); }, 350);
  $('#lwok', sh.el).onclick = () => { const v = C.parseW(inp.value, u); if (!(v > 25 && v < 400)) return toast('Enter a realistic weight'); addWeight(v); sh.close(); toast('Weight saved ✓'); haptic(15); render(); };
};
A.logDaily = () => {
  const s = getState(), d = daily(s), u = s.settings.units;
  const tg = C.targets(s.profile, latestWeight(s), s.plan.phase, s.calAdjust);
  const sh = sheet(`<h2 style="margin-bottom:4px">Today's log</h2><p class="muted small" style="margin-bottom:14px">Targets: ${tg.kcal} kcal · ${tg.protein} g protein · ${tg.waterL.toFixed(1)} L water · ${tg.steps.toLocaleString()} steps</p>
  <div class="grid2">${d.food ? `<div class="field" style="grid-column:1/-1"><label>Food (from your food diary)</label><button class="btn sec" id="d-fd">${d.kcal} kcal · ${d.protein} g protein — open diary ›</button></div>` : `<div class="field"><label>Calories eaten</label><input class="inp" id="d-k" type="number" inputmode="numeric" value="${d.kcal || ''}" placeholder="0"></div><div class="field"><label>Protein (g)</label><input class="inp" id="d-p" type="number" inputmode="numeric" value="${d.protein || ''}" placeholder="0"></div>`}
  <div class="field"><label>Water (litres)</label><input class="inp" id="d-w" type="number" step="0.25" inputmode="decimal" value="${d.water || ''}" placeholder="0"></div><div class="field"><label>Steps</label><input class="inp" id="d-s" type="number" inputmode="numeric" value="${d.steps || ''}" placeholder="0"></div></div>
  <button class="btn" id="d-ok">Save</button>${d.food ? '' : '<button class="btn ghost" id="d-fd" style="margin-top:4px">Log meals in the food diary instead</button>'}`);
  $('#d-fd', sh.el).onclick = () => { sh.close(); go('/food'); };
  $('#d-ok', sh.el).onclick = () => { mutate(st => { const x = daily(st); if (!x.food) { x.kcal = +$('#d-k').value || 0; x.protein = +$('#d-p').value || 0; } x.water = +$('#d-w').value || 0; x.steps = +$('#d-s').value || 0; }); sh.close(); toast('Saved ✓'); render(); };
};
A.addWater = (t) => { mutate(st => { daily(st).water = +(daily(st).water + .25).toFixed(2); }); haptic(10); render(); };

// ------ boot ------
load();
if (!location.hash) location.hash = '#/today';
render();
onChange(() => pushWidgets());
launchRoute(r => { location.hash = '#' + r; });
document.addEventListener('visibilitychange', () => { if (!document.hidden) pushWidgets(); });
setTimeout(pushWidgets, 1200);
if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('./sw.js').catch(() => {});
const resync = async () => { if (!getState().profile) return; if (await weeklyAuto()) render(); await syncWeight(); if (await syncSteps()) { const h = location.hash; if (!document.querySelector('.wk') && !document.querySelector('.sheet') && /^#\/(today|progress)?$/.test(h)) render(); } };
document.addEventListener('visibilitychange', () => { if (!document.hidden) resync(); });
setTimeout(resync, 600); setTimeout(() => { if (getState().profile && getState().settings.reminders) syncReminders(); }, 1500);
const act = getState().active; if (act && getState().profile) { /* show resume banner via today view */ }

// Android hardware/gesture Back: the native shell calls window.__forgeBack() and exits/minimises only when it returns 'exit'.
window.__forgeBack = () => {
  if (document.querySelector('.sheet')) { document.querySelector('.scrim')?.click(); return 'handled'; }
  if (document.querySelector('.wk')) { document.querySelector('[data-w=menu]')?.click(); return 'handled'; }
  const ob = document.querySelector('[data-act=obBack]'); if (ob) { ob.click(); return 'handled'; }
  const h = location.hash.replace(/^#\/?/, '').split('/')[0] || 'today';
  if (['plan', 'progress', 'library', 'settings'].includes(h)) { location.hash = '#/today'; return 'handled'; }
  if (h !== 'today') { if (history.length > 1) history.back(); else location.hash = '#/today'; return 'handled'; }
  return 'exit';
};
