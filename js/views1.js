import { $, $$, I, toast, sheet, confirmSheet, haptic, countUp } from './ui.js';
import { getState, mutate, latestWeight, daily } from './store.js';
import * as C from './calc.js';
import { EX, EQUIP_LABEL } from './exercises.js';
import { weekNumber, prescribe, isDeload, weeklyReview, trendSeries, mondayOf, allowed, rpeText } from './plan.js';
import { ring, lineChart } from './charts.js';
import { thumbSVG } from './figure.js';
import { A, go, render } from './core.js';
import { mascotSVG } from './mascot.js';
import { foodTodayCard } from './food.js';
import * as IN from './insights.js';

export const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
export const animOf = id => EX[id]?.anim || id;
export function cardioMinutes(week, prof) { const base = C.bmi(prof.weightKg, prof.heightCm) >= 35 ? 15 : 20; return Math.min(45, base + 5 * Math.floor((week - 1) / 2)); }
export function entryFor(s, key) { return s.plan.over?.[key] || s.plan.sched[C.dow(key)]; } // one-off overrides (skip/move) win over the weekly template
export const doneOn = (s, key, sess) => s.logs.some(l => l.d === key && (sess == null || l.sessionKey === sess || (sess === 'cardio' && l.type === 'cardio')));
export function sessionMinutes(sess, week, phase, prof) { let m = 6; sess.items.forEach(it => { const rx = prescribe(it, week, phase, prof); m += rx.kind === 'cardio' ? 0 : (rx.sets || 3) * ((rx.rest || 60) + 40) / 60; }); return Math.round(m / 5) * 5; }
export function streak(s) {
  let n = 0, k = C.dayKey(); const start = s.plan.start;
  const pass = new Set((Array.isArray(s.ret?.passUsed) ? s.ret.passUsed : []).map(p => p?.d)); // rest-day passes (retention.js) bridge a missed day
  for (let i = 0; i < 400; i++, k = C.addDays(k, -1)) {
    if (k < start) break;
    const e = entryFor(s, k); if (e.type === 'rest' || pass.has(k)) continue;
    if (doneOn(s, k, e.type === 'cardio' ? 'cardio' : e.session) || s.logs.some(l => l.d === k)) n++; else if (k === C.dayKey()) continue; else break;
  }
  return n;
}
export const exRow = (id, sub, attr = '') => `<button class="ex-row" ${attr}><div class="ex-th">${thumbSVG(animOf(id))}</div><div class="grow"><b>${EX[id].name}</b><span>${sub}</span></div></button>`;
export const rxText = rx => rx.kind === 'cardio' ? '' : rx.kind === 'time' ? `${rx.sets} × ${rx.secs}s hold` : `${rx.sets} × ${rx.lo}–${rx.hi} reps`;

// Today lives in js/today.js
A.skipMiss = t => { mutate(s => { s.dismissed['miss' + t.dataset.k] = 1; }); render(); };
A.applyAdj = t => { mutate(s => { s.calAdjust += +t.dataset.adj; s.dismissed.rev = C.dayKey(); }); toast('Targets updated ✓'); render(); };
A.dismissAdj = () => { mutate(s => { s.dismissed.rev = C.dayKey(); }); render(); };
A.toBuild = async () => {
  const ok = await confirmSheet({ title: 'Start muscle-building phase?', body: 'Your plan switches to a strength split and calories rise slightly above maintenance. You can switch back any time in Settings.', ok: 'Switch' });
  if (!ok) return; const { switchPhase } = await import('./views2.js'); switchPhase('build');
};

export function planView(host) {
  const s = getState(), p = s.profile, today = C.dayKey(), wk = weekNumber(s.plan, today), monday = mondayOf(today);
  const phase = s.plan.phase;
  const blocks = phase === 'cut' ? [['Weeks 1–2', 'Adaptation: 2 light sets, learn every movement', 1, 2], ['Weeks 3–12+', '3 sets, double progression: add reps then weight', 3, 99]] : [['All weeks', '4 sets compounds, 3 sets accessories, 6–15 reps', 1, 99]];
  const ents = DAYS.map((n, i) => { const k = C.addDays(monday, i); return { n, i, k, en: entryFor(s, k) }; });
  const cnt = ty => ents.filter(x => x.en.type === ty).length, doneN = ents.filter(x => x.en.type !== 'rest' && s.logs.some(l => l.d === x.k)).length;
  host.innerHTML = `<div class="stagger"><div class="top"><div><h1>Your plan</h1><div class="sub">Week ${wk}${isDeload(wk) ? ' · Deload week' : ''} · ${phase === 'cut' ? 'Phase 1 · Fat loss' : 'Phase 2 · Muscle build'}</div></div><button class="btn sm sec" data-go="/plan/edit">Edit</button></div>
  <div class="pl-sum"><span class="chip acc">${cnt('lift')} strength</span><span class="chip" style="background:rgba(56,225,196,.14);color:var(--acc2)">${cnt('cardio')} cardio</span><span class="chip">${cnt('rest')} rest</span><span class="chip ${doneN ? 'good' : ''}">${doneN} of ${7 - cnt('rest')} done</span></div>
  ${isDeload(wk) ? '<div class="tip warn" style="margin-bottom:14px"><b>Deload week:</b> one fewer set per exercise and lighter effort. Recovery makes you stronger.</div>' : ''}
  ${ents.map(({ n, k, en }) => { const isT = k === today, dn = s.logs.some(l => l.d === k), ps = !dn && en.type !== 'rest' && (s.ret?.passUsed || []).some?.(p => p?.d === k);
    let title, sub, go_ = '';
    if (en.type === 'lift') { const ss = s.plan.sessions[en.session]; title = C.esc(ss.name); sub = ss.items.map(it => EX[it.id].name).slice(0, 3).join(' · ') + (ss.items.length > 3 ? ` +${ss.items.length - 3}` : ''); go_ = `data-go="/session/${en.session}"`; }
    else if (en.type === 'cardio') { title = 'Cardio · ' + cardioMinutes(wk, p) + ' min'; sub = EX[s.plan.cardio].name + ' · easy pace'; }
    else { title = 'Rest & recover'; sub = 'Walk, stretch, sleep well'; }
    const tagN = en.type === 'lift' ? 'button' : 'div';
    return `<${tagN} class="pl-day ${en.type} ${isT ? 'is-today' : ''} ${k < today && !isT ? 'past' : ''}" ${go_}><div class="day ${en.type} ${isT ? 'today' : ''} ${dn ? 'done' : ''} ${ps ? 'pass' : ''}"><small>${n}</small><b>${C.parseKey(k).getDate()}</b><i></i>${ps ? '<span class="sr-only">covered by a rest-day pass</span>' : ''}</div><div class="grow"><b>${title}${isT ? ' <span class="chip acc now">Today</span>' : ''}</b><span>${sub}</span></div>${en.type === 'lift' ? '<span class="chev" aria-hidden="true">›</span>' : ''}</${tagN}>`; }).join('')}
  <details class="card disc" style="margin-top:6px"><summary>How progression works</summary><div class="disc-b"><ul class="dots">${blocks.map(b => `<li><b>${b[0]}:</b> ${b[1]}</li>`).join('')}<li><b>Every 6th week</b> is a lighter deload.</li><li><b>Hit the top reps on every set</b> → the app raises your weight next time.</li><li>After each exercise tell me how it felt — I adjust loads from your answers.</li></ul></div></details></div>`;
}

export function sessionView(host, key) {
  const s = getState(), p = s.profile, sess = s.plan.sessions[key];
  if (!sess) return go('/plan');
  const wk = weekNumber(s.plan);
  host.innerHTML = `<button class="back" data-go="/plan">${I.back} Plan</button><div class="top"><div><h1>${C.esc(sess.name)}</h1><div class="sub">~${sessionMinutes(sess, wk, s.plan.phase, p)} min · Week ${wk}</div></div><button class="btn sm sec" data-go="/session/${key}/edit">Edit</button></div>
  ${sess.items.map((it, i) => { const rx = prescribe(it, wk, s.plan.phase, p); return `<div style="position:relative">${exRow(it.id, `${rxText(rx)} · rest ${rx.rest}s`, `data-go="/ex/${it.id}"`)}<button class="iconbtn" style="position:absolute;right:6px;top:50%;transform:translateY(-50%);width:44px;height:44px;border-radius:12px" data-act="swapEx" data-key="${key}" data-i="${i}" aria-label="Swap ${EX[it.id].name}">${I.swap}</button></div>`; }).join('')}
  <button class="btn" style="margin-top:12px" data-act="startWorkout" data-key="${key}" data-type="lift">Start workout</button></div>`;
}
A.swapEx = t => {
  const s = getState(), key = t.dataset.key, i = +t.dataset.i, it = s.plan.sessions[key].items[i], cur = EX[it.id];
  const used = new Set(s.plan.sessions[key].items.map(x => x.id));
  const alts = Object.values(EX).filter(e => e.id !== it.id && !used.has(e.id) && e.kind === cur.kind && e.pattern === cur.pattern && allowed(e, s.profile, s.plan.phase) || (cur.alt.includes(e.id) && !used.has(e.id) && allowed(e, s.profile, s.plan.phase)));
  const uniq = [...new Map(alts.map(e => [e.id, e])).values()];
  const sh = sheet(`<h2 style="margin-bottom:6px">Swap ${cur.name}</h2><p class="muted small" style="margin-bottom:14px">Similar exercises that fit your equipment and limits.</p>${uniq.length ? uniq.map(e => exRow(e.id, e.muscle + ' · ' + EQUIP_LABEL[e.equip], `data-pick="${e.id}"`)).join('') : '<p class="muted">No suitable alternatives available.</p>'}`);
  sh.el.onclick = ev => { const b = ev.target.closest('[data-pick]'); if (!b) return; mutate(st => { st.plan.sessions[key].items[i] = { id: b.dataset.pick, role: it.role }; st.plan.edited = Date.now(); }); sh.close(); toast('Swapped ✓'); render(); };
};
