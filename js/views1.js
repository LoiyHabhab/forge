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

export const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
export const animOf = id => EX[id]?.anim || id;
export function cardioMinutes(week, prof) { const base = C.bmi(prof.weightKg, prof.heightCm) >= 35 ? 15 : 20; return Math.min(45, base + 5 * Math.floor((week - 1) / 2)); }
export function entryFor(s, key) { return s.plan.sched[C.dow(key)]; }
export const doneOn = (s, key, sess) => s.logs.some(l => l.d === key && (sess == null || l.sessionKey === sess || (sess === 'cardio' && l.type === 'cardio')));
export function sessionMinutes(sess, week, phase, prof) { let m = 6; sess.items.forEach(it => { const rx = prescribe(it, week, phase, prof); m += rx.kind === 'cardio' ? 0 : (rx.sets || 3) * ((rx.rest || 60) + 40) / 60; }); return Math.round(m / 5) * 5; }
export function streak(s) {
  let n = 0, k = C.dayKey(); const start = s.plan.start;
  for (let i = 0; i < 400; i++, k = C.addDays(k, -1)) {
    if (k < start) break;
    const e = entryFor(s, k); if (e.type === 'rest') continue;
    if (doneOn(s, k, e.type === 'cardio' ? 'cardio' : e.session) || s.logs.some(l => l.d === k)) n++; else if (k === C.dayKey()) continue; else break;
  }
  return n;
}
export const exRow = (id, sub, attr = '') => `<button class="ex-row" ${attr}><div class="ex-th">${thumbSVG(animOf(id))}</div><div class="grow"><b>${EX[id].name}</b><span>${sub}</span></div></button>`;
export const rxText = rx => rx.kind === 'cardio' ? '' : rx.kind === 'time' ? `${rx.sets} × ${rx.secs}s hold` : `${rx.sets} × ${rx.lo}–${rx.hi} reps`;

export function todayView(host) {
  const s = getState(), p = s.profile, u = s.settings.units, today = C.dayKey();
  const wk = weekNumber(s.plan, today), e = entryFor(s, today), cur = latestWeight(s);
  const tg = C.targets(p, cur, s.plan.phase, s.calAdjust), d = daily(s, today);
  const hour = new Date().getHours(), greet = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
  const ts = trendSeries(s.weights), trend = ts.length ? ts[ts.length - 1].trend : cur;
  const startW = s.weights[0]?.kg ?? cur, goal = p.goalKg;
  const prog = s.plan.phase === 'cut' && startW > goal ? Math.max(0, Math.min(1, (startW - trend) / (startW - goal))) : 0;
  const review = weeklyReview(s, today);
  const lastW = s.weights[s.weights.length - 1]?.d, daysSinceW = lastW ? C.diffDays(today, lastW) : 99;
  const st = streak(s);
  const monday = mondayOf(today);
  let hero = '';
  const act = s.active;
  if (act) hero = `<div class="card hero"><span class="tag">In progress</span><h2>${C.esc(act.name)}</h2><p>You have an unfinished workout. Pick up where you left off.</p><button class="btn pulse" style="margin-top:14px" data-act="resume">Resume workout</button></div>`;
  else if (e.type === 'lift') {
    const sess = s.plan.sessions[e.session], done = doneOn(s, today, e.session);
    hero = `<div class="card hero"><span class="tag">${done ? 'Completed ✓' : 'Today · Week ' + wk + (isDeload(wk) ? ' · Deload' : '')}</span><h2>${sess.name}</h2><p>${sess.items.length} exercises · ~${sessionMinutes(sess, wk, s.plan.phase, p)} min${isDeload(wk) ? ' · lighter recovery week' : ''}</p>
    <div class="row" style="margin:12px 0 4px">${sess.items.slice(0, 5).map(i => `<div class="ex-th" style="width:56px;height:42px;border-radius:10px">${thumbSVG(animOf(i.id))}</div>`).join('')}</div>
    <button class="btn" style="margin-top:12px" data-act="startWorkout" data-key="${e.session}" data-type="lift">${done ? 'Train again' : 'Start workout'}</button><button class="btn ghost" style="margin-top:4px" data-go="/session/${e.session}">Preview exercises</button></div>`;
  } else if (e.type === 'cardio') {
    const done = doneOn(s, today, 'cardio'), mins = cardioMinutes(wk, p);
    hero = `<div class="card hero"><span class="tag">${done ? 'Completed ✓' : 'Today · Cardio'}</span><h2>${mins} min easy cardio</h2><p>Zone 2 — a pace where you can still talk. Great for fat loss and recovery, gentle on joints.</p>
    <button class="btn" style="margin-top:14px" data-act="startWorkout" data-key="cardio" data-type="cardio">${done ? 'Log another' : 'Start cardio'}</button></div>`;
  } else {
    hero = `<div class="card hero"><span class="tag">Rest day</span><h2>Recover & move lightly</h2><p>Muscle is built while you rest. Aim for ${tg.steps.toLocaleString()} steps, stretch, hydrate and sleep 7–9 hours.</p><button class="btn sec" style="margin-top:14px" data-act="startWorkout" data-key="cardio" data-type="cardio">Add a bonus walk</button></div>`;
  }
  let catchup = '';
  if (!act && e.type !== 'lift') {
    for (let i = 0; i < C.dow(today); i++) { const k = C.addDays(monday, i), en = s.plan.sched[i]; if (k < s.plan.start || en.type !== 'lift' || s.dismissed['miss' + k] || s.logs.some(l => l.d >= monday && l.sessionKey === en.session)) continue;
      catchup = `<div class="card" style="border-color:rgba(255,179,71,.4)"><h3>Missed ${DAYS[i]}'s workout</h3><p class="small muted" style="margin-bottom:12px">No stress — life happens. ${s.plan.sessions[en.session].name} is ready whenever you are; doing it today keeps your week on track.</p><div class="row"><button class="btn sm" data-act="startWorkout" data-key="${en.session}" data-type="lift">Do it today</button><button class="btn sm sec" data-act="skipMiss" data-k="${k}">Skip it</button></div></div>`; break; }
  }
  let report = '';
  if (C.dow(today) === 6 || C.dow(today) === 0) {
    const m0 = C.dow(today) === 0 ? C.addDays(monday, -7) : monday, m1 = C.addDays(m0, 6);
    const ls = s.logs.filter(l => l.d >= m0 && l.d <= m1), planned = s.plan.sched.filter(x => x.type !== 'rest').length;
    const days = [...Array(7)].map((_, i) => daily(s, C.addDays(m0, i)));
    const stepD = days.filter(x => x.steps), prD = days.filter(x => x.protein);
    const wts = s.weights.filter(w => w.d >= m0 && w.d <= m1);
    const wd = wts.length > 1 ? wts[wts.length - 1].kg - wts[0].kg : null;
    if (ls.length || wts.length) report = `<div class="card"><h3>${C.dow(today) === 0 ? 'Last week' : 'This week'} in review</h3><div class="grid2" style="gap:10px"><div class="stat"><b>${ls.length}/${planned}</b><span>sessions done</span></div><div class="stat"><b>${Math.round(ls.reduce((a, l) => a + (l.durationSec || (l.mins || 0) * 60), 0) / 60)} min</b><span>training time</span></div><div class="stat"><b>${stepD.length ? Math.round(stepD.reduce((a, x) => a + x.steps, 0) / stepD.length).toLocaleString() : '–'}</b><span>avg steps</span></div><div class="stat"><b>${wd == null ? '–' : (wd > 0 ? '+' : '') + C.dispW(wd, u, 1) + ' ' + C.uW(u)}</b><span>weight change</span></div></div><p class="small muted" style="margin-top:10px">${ls.length >= planned ? '🔥 Perfect week — every session done!' : ls.length >= planned - 1 ? 'Great consistency. Keep the momentum.' : 'Every session counts. Aim for one more next week.'}${prD.length ? ` Protein target hit on ${prD.filter(x => x.protein >= tg.protein * .9).length}/${prD.length} logged days.` : ''}</p></div>`;
  }
  const nextLift = (() => { for (let i = 1; i < 8; i++) { const k = C.addDays(today, i), en = entryFor(s, k); if (en.type !== 'rest') return { k, en }; } })();
  const weekStrip = DAYS.map((n, i) => { const k = C.addDays(monday, i), en = s.plan.sched[i], dn = en.type !== 'rest' && s.logs.some(l => l.d === k); return `<div class="day ${en.type} ${k === today ? 'today' : ''} ${dn ? 'done' : ''}"><small>${n}</small><b>${C.parseKey(k).getDate()}</b><i></i></div>`; }).join('');
  host.innerHTML = `<div class="stagger">
  <div class="top"><div><h1>${greet}${p.name ? ', ' + C.esc(p.name) : ''}</h1><div class="sub">${C.fmtDate(today, { weekday: 'long', month: 'long', day: 'numeric' })}</div></div><div class="chip mz-chip ${st ? 'warn' : ''}" style="font-size:14px">${mascotSVG(!st ? 'ready' : s.logs.some(l => l.d === today) ? 'idle' : 'sleepy', { size: 34, tier: st >= 30 ? 2 : st >= 7 ? 1 : 0 })}${st} day${st === 1 ? '' : 's'}</div></div>
  ${hero}
  ${(() => { const un = (s.aiLog || []).filter(x => !x.seen).slice(-1)[0]; return un ? `<div class="card" style="border-color:rgba(56,225,196,.4)"><h3>🤖 Your coach updated your plan</h3><p class="small" style="margin-bottom:${un.changes?.length ? 6 : 12}px">${C.esc(un.summary)}</p>${un.changes?.length ? `<ul class="dots" style="margin-bottom:12px">${un.changes.map(c => `<li>${C.esc(c)}</li>`).join('')}</ul>` : ''}<div class="row"><button class="btn sm" data-act="aiLogOk">Got it</button>${s.planBackup ? '<button class="btn sm sec" data-act="aiUndo">Undo</button>' : ''}</div></div>` : ''; })()}
  ${catchup}
  ${s.plan.phase === 'cut' && trend <= goal && s.weights.length > 3 ? `<div class="card" style="border-color:rgba(75,227,143,.4)"><h3>🎉 Goal reached!</h3><p class="muted small" style="margin-bottom:12px">Your trend weight hit your goal. Ready to start building muscle? I'll switch you to a strength-focused plan with a small calorie surplus.</p><button class="btn" data-act="toBuild">Start muscle phase</button></div>` : ''}
  ${report}
  <button class="card" data-go="/coach" style="width:100%;text-align:left;display:flex;gap:14px;align-items:center">${mascotSVG('idle', { size: 46 })}<div class="grow"><b>Ask your AI coach</b><div class="muted small">Weekly review, plan tweaks, any question</div></div><span style="color:var(--tx3)">›</span></button>
  <div class="card"><h3>This week <a data-go="/plan">Full plan</a></h3><div class="week">${weekStrip}</div></div>
  ${review ? `<div class="card" style="border-color:${review.status === 'good' ? 'rgba(75,227,143,.35)' : 'rgba(255,179,71,.4)'}"><h3>Weekly check-in <span class="chip ${review.status === 'good' ? 'good' : 'warn'}">${review.status === 'good' ? 'On track' : review.status === 'slow' ? 'Adjust' : 'Adjust'}</span></h3><p class="small">Trend: <b>${review.rate >= 0 ? '+' : ''}${C.dispW(review.rate, u, 2)} ${C.uW(u)}/week</b>. ${review.msg}</p>${review.adj && s.dismissed.rev !== today && Math.abs(s.calAdjust + review.adj) <= 400 ? `<div class="row" style="margin-top:12px"><button class="btn sm" data-act="applyAdj" data-adj="${review.adj}">Apply ${review.adj > 0 ? '+' : ''}${review.adj} kcal</button><button class="btn sm sec" data-act="dismissAdj">Not now</button></div>` : ''}</div>` : ''}
  <div class="card"><h3>Weight ${daysSinceW >= 3 ? '<span class="chip warn">Weigh-in due</span>' : ''}</h3>
  <div class="row sp"><div><div class="big"><span id="wv">${C.dispW(cur, u)}</span> <small style="font-size:16px;color:var(--tx2)">${C.uW(u)}</small></div><div class="muted small">Trend ${C.dispW(trend, u)} · Goal ${C.dispW(goal, u)}</div></div>
  ${s.plan.phase === 'cut' ? ring({ pct: prog, size: 84, stroke: 9, center: Math.round(prog * 100) + '%', sub: 'to goal' }) : ''}</div>
  <button class="btn sec" style="margin-top:14px" data-act="logWeight">Log today's weight</button></div>
  ${foodTodayCard(s, tg)}
  <div class="card"><h3>Daily targets <a data-act="logDaily">Log</a></h3>
  <div class="grid2" style="gap:14px 10px">
  <div class="row">${ring({ pct: d.kcal / tg.kcal, size: 72, stroke: 8, color: 'var(--acc)', center: d.kcal || '0', sub: 'kcal' })}<div class="small"><b>${tg.kcal}</b><br><span class="muted">calories</span></div></div>
  <div class="row">${ring({ pct: d.protein / tg.protein, size: 72, stroke: 8, color: 'var(--acc2)', center: (d.protein || 0) + 'g', sub: 'protein' })}<div class="small"><b>${tg.protein} g</b><br><span class="muted">protein</span></div></div>
  <div class="row">${ring({ pct: d.water / tg.waterL, size: 72, stroke: 8, color: '#7aa2ff', center: (+d.water).toFixed(1), sub: 'litres' })}<div class="small"><b>${tg.waterL.toFixed(1)} L</b><br><button class="link" data-act="addWater">+250 ml</button></div></div>
  <div class="row">${ring({ pct: d.steps / tg.steps, size: 72, stroke: 8, color: 'var(--warn)', center: d.steps >= 1000 ? (d.steps / 1000).toFixed(1) + 'k' : d.steps || '0', sub: 'steps' })}<div class="small"><b>${tg.steps.toLocaleString()}</b><br><span class="muted">${d.stepsAuto ? 'steps · synced' : 'steps'}</span></div></div></div>
  <div class="hr"></div><div class="macro"><div><b>${tg.carbs} g</b><span>carbs</span></div><div><b>${tg.fat} g</b><span>fat</span></div><div><b>${tg.tdee}</b><span>maintenance kcal</span></div></div></div>
  ${nextLift && e.type === 'rest' ? `<div class="card"><h3>Up next</h3><div class="row sp"><b>${DAYS[C.dow(nextLift.k)]} · ${nextLift.en.type === 'lift' ? s.plan.sessions[nextLift.en.session].name : 'Cardio'}</b><span class="muted small">${C.fmtDate(nextLift.k)}</span></div></div>` : ''}
  </div>`;
}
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
  host.innerHTML = `<div class="stagger"><div class="top"><div><h1>Your plan</h1><div class="sub">Week ${wk}${isDeload(wk) ? ' · Deload week' : ''} · ${phase === 'cut' ? 'Phase 1 · Fat loss' : 'Phase 2 · Muscle build'}</div></div></div>
  ${isDeload(wk) ? '<div class="tip warn" style="margin-bottom:14px"><b>Deload week:</b> one fewer set per exercise and lighter effort. Recovery makes you stronger.</div>' : ''}
  ${DAYS.map((n, i) => { const k = C.addDays(monday, i), en = s.plan.sched[i], isT = k === today, dn = s.logs.some(l => l.d === k);
    let title, sub, go_ = '';
    if (en.type === 'lift') { const ss = s.plan.sessions[en.session]; title = ss.name; sub = ss.items.map(it => EX[it.id].name).slice(0, 3).join(' · ') + (ss.items.length > 3 ? ' …' : ''); go_ = `data-go="/session/${en.session}"`; }
    else if (en.type === 'cardio') { title = 'Cardio · ' + cardioMinutes(wk, p) + ' min'; sub = EX[s.plan.cardio].name + ' · easy pace'; }
    else { title = 'Rest & recover'; sub = 'Walk, stretch, sleep well'; }
    return `<button class="ex-row" style="${isT ? 'border-color:var(--acc)' : ''}" ${go_}><div class="day ${en.type} ${isT ? 'today' : ''} ${dn ? 'done' : ''}" style="width:54px;flex:none;padding:8px 0"><small>${n}</small><b>${C.parseKey(k).getDate()}</b><i></i></div><div class="grow"><b>${title}</b><span>${sub}</span></div>${en.type === 'lift' ? '<span style="color:var(--tx3)">›</span>' : ''}</button>`; }).join('')}
  <div class="card" style="margin-top:6px"><h3>How progression works</h3><ul class="dots">${blocks.map(b => `<li><b>${b[0]}:</b> ${b[1]}</li>`).join('')}<li><b>Every 6th week</b> is a lighter deload.</li><li><b>Hit the top reps on every set</b> → the app raises your weight next time.</li><li>After each exercise tell me how it felt — I adjust loads from your answers.</li></ul></div></div>`;
}

export function sessionView(host, key) {
  const s = getState(), p = s.profile, sess = s.plan.sessions[key];
  if (!sess) return go('/plan');
  const wk = weekNumber(s.plan);
  host.innerHTML = `<button class="back" data-go="/plan">${I.back} Plan</button><div class="top"><div><h1>${sess.name}</h1><div class="sub">~${sessionMinutes(sess, wk, s.plan.phase, p)} min · Week ${wk}</div></div></div>
  ${sess.items.map((it, i) => { const rx = prescribe(it, wk, s.plan.phase, p); return `<div style="position:relative">${exRow(it.id, `${rxText(rx)} · rest ${rx.rest}s`, `data-go="/ex/${it.id}"`)}<button class="iconbtn" style="position:absolute;right:8px;top:50%;transform:translateY(-50%);width:36px;height:36px;border-radius:12px" data-act="swapEx" data-key="${key}" data-i="${i}" aria-label="Swap exercise">${I.swap}</button></div>`; }).join('')}
  <button class="btn" style="margin-top:12px" data-act="startWorkout" data-key="${key}" data-type="lift">Start workout</button></div>`;
}
A.swapEx = t => {
  const s = getState(), key = t.dataset.key, i = +t.dataset.i, it = s.plan.sessions[key].items[i], cur = EX[it.id];
  const used = new Set(s.plan.sessions[key].items.map(x => x.id));
  const alts = Object.values(EX).filter(e => e.id !== it.id && !used.has(e.id) && e.kind === cur.kind && e.pattern === cur.pattern && allowed(e, s.profile, s.plan.phase) || (cur.alt.includes(e.id) && !used.has(e.id) && allowed(e, s.profile, s.plan.phase)));
  const uniq = [...new Map(alts.map(e => [e.id, e])).values()];
  const sh = sheet(`<h2 style="margin-bottom:6px">Swap ${cur.name}</h2><p class="muted small" style="margin-bottom:14px">Similar exercises that fit your equipment and limits.</p>${uniq.length ? uniq.map(e => exRow(e.id, e.muscle + ' · ' + EQUIP_LABEL[e.equip], `data-pick="${e.id}"`)).join('') : '<p class="muted">No suitable alternatives available.</p>'}`);
  sh.el.onclick = ev => { const b = ev.target.closest('[data-pick]'); if (!b) return; mutate(st => { st.plan.sessions[key].items[i] = { id: b.dataset.pick, role: it.role }; }); sh.close(); toast('Swapped ✓'); render(); };
};
