// Today screen: glance header (streak + rings), ONE primary action (hero), a ranked "For you" stack
// (max 2 cards visible, the rest behind "More"), then compact week/weight, food quick-add and coach entry.
import { I } from './ui.js';
import { getState, mutate, latestWeight, daily } from './store.js';
import * as C from './calc.js';
import { weekNumber, isDeload, trendSeries, mondayOf } from './plan.js';
import { ring } from './charts.js';
import { thumbSVG } from './figure.js';
import { A, render } from './core.js';
import { mascotSVG } from './mascot.js';
import { MEALS, dayEntries, totals } from './food.js';
import { backupReminder } from './backup.js';
import * as E from './engine.js';
import * as IN from './insights.js';
import { guideNudge } from './guide.js';
import { retentionCards } from './retention.js';
import { DAYS, animOf, entryFor, doneOn, streak, sessionMinutes, cardioMinutes } from './views1.js';

const FY_SHOW = 2;
const fmtN = n => n >= 10000 ? (n / 1000).toFixed(0) + 'k' : n >= 1000 ? (n / 1000).toFixed(1) + 'k' : String(Math.round(n || 0));

function glance(s, tg, d) {
  const kOver = d.kcal > tg.kcal * 1.1;
  const item = (attrs, pct, color, val, label, of) => `<button class="gl-i" ${attrs}>${ring({ pct, size: 64, stroke: 7, color, center: val })}<span class="gl-l">${label}</span><span class="gl-of">${of}</span></button>`;
  return `<div class="card glance">
  <div class="gl-rings">
  ${item(`data-go="/food" aria-label="Calories: ${d.kcal || 0} of ${tg.kcal}. Open food diary"`, d.kcal / tg.kcal, kOver ? 'var(--warn)' : 'var(--acc)', fmtN(d.kcal), 'Calories', `/ ${tg.kcal.toLocaleString()}`)}
  ${item(`data-go="/food" aria-label="Protein: ${d.protein || 0} of ${tg.protein} grams. Open food diary"`, d.protein / tg.protein, 'var(--acc2)', Math.round(d.protein || 0) + 'g', 'Protein', `/ ${tg.protein} g`)}
  ${item(`data-act="addWater" aria-label="Water: ${(+d.water).toFixed(1)} of ${tg.waterL.toFixed(1)} litres. Add 250 ml"`, d.water / tg.waterL, '#7aa2ff', (+d.water).toFixed(1), 'Water <i class="gl-plus">+</i>', `/ ${tg.waterL.toFixed(1)} L`)}
  ${item(`data-act="logDaily" aria-label="Steps: ${d.steps || 0} of ${tg.steps}. Log steps"`, d.steps / tg.steps, 'var(--warn)', fmtN(d.steps), 'Steps', `/ ${fmtN(tg.steps)}${d.stepsAuto ? ' · synced' : ''}`)}
  </div>
  <div class="gl-foot"><span class="tiny">Carbs ${tg.carbs} g · Fat ${tg.fat} g · Maint. ${tg.tdee.toLocaleString()} kcal</span><button class="link" data-act="logDaily">Log day</button></div></div>`;
}

function heroCard(s, today, e, wk, tg) {
  const p = s.profile, act = s.active;
  if (act) return `<div class="card hero"><span class="tag">In progress</span><h2>${C.esc(act.name)}</h2><p>You have an unfinished workout. Pick up where you left off.</p><button class="btn pulse hero-cta" data-act="resume">${I.play}Resume workout</button></div>`;
  const nextUp = () => { for (let i = 1; i < 8; i++) { const k = C.addDays(today, i), en = entryFor(s, k); if (en.type !== 'rest') return `${i === 1 ? 'Tomorrow' : DAYS[C.dow(k)]} · ${en.type === 'lift' ? C.esc(s.plan.sessions[en.session]?.name || 'Workout') : 'Cardio'}`; } return ''; };
  if (e.type === 'lift') {
    const sess = s.plan.sessions[e.session], done = doneOn(s, today, e.session);
    if (done) return `<div class="card hero done"><div class="row" style="align-items:center">${mascotSVG('cheer', { size: 64 })}<div class="grow"><span class="tag">Done today ✓</span><h2>${C.esc(sess.name)}</h2><p class="small">Great work. Eat your protein and sleep well — that's when muscle is built.${nextUp() ? ` Next: ${nextUp()}.` : ''}</p></div></div><div class="hero-sub"><button class="btn sm sec" data-act="startWorkout" data-key="${e.session}" data-type="lift">Train again</button><button class="btn sm ghost" data-go="/session/${e.session}">See exercises</button></div></div>`;
    const ths = sess.items.slice(0, 5).map(i => `<div class="ex-th">${thumbSVG(animOf(i.id))}</div>`).join('');
    return `<div class="card hero"><span class="tag">Today · Week ${wk}${isDeload(wk) ? ' · Deload' : ''}</span><h2>${C.esc(sess.name)}</h2><p>${sess.items.length} exercises · ~${sessionMinutes(sess, wk, s.plan.phase, p)} min${isDeload(wk) ? ' · lighter recovery week' : ''}</p>
    <div class="hero-th" aria-hidden="true">${ths}</div>
    <button class="btn hero-cta" data-act="startWorkout" data-key="${e.session}" data-type="lift">${I.play}Start workout</button><div class="hero-sub"><button class="btn sm ghost" data-go="/session/${e.session}">Preview</button></div></div>`;
  }
  if (e.type === 'cardio') {
    const done = doneOn(s, today, 'cardio'), mins = cardioMinutes(wk, p);
    if (done) return `<div class="card hero done"><div class="row" style="align-items:center">${mascotSVG('cheer', { size: 64 })}<div class="grow"><span class="tag">Done today ✓</span><h2>Cardio complete</h2><p class="small">Nice and steady. ${nextUp() ? `Next: ${nextUp()}.` : ''}</p></div></div><div class="hero-sub"><button class="btn sm sec" data-act="startWorkout" data-key="cardio" data-type="cardio">Log another</button></div></div>`;
    return `<div class="card hero"><span class="tag">Today · Cardio</span><h2>${mins} min easy cardio</h2><p>Zone 2 — a pace where you can still talk. Gentle on joints, great for fat loss. <b>Optional</b> — your strength days are what count.</p>
    <button class="btn hero-cta" data-act="startWorkout" data-key="cardio" data-type="cardio">${I.play}Start cardio</button><div class="hero-sub"></div></div>`;
  }
  return `<div class="card hero rest"><div class="row" style="align-items:center">${mascotSVG('sleepy', { size: 64 })}<div class="grow"><span class="tag">Rest day</span><h2>Recover &amp; move lightly</h2><p class="small">Aim for ${tg.steps.toLocaleString()} steps, stretch, hydrate and sleep 7–9 h.</p></div></div>
  ${nextUp() ? `<div class="hero-next"><span class="ov">Up next</span><b>${nextUp()}</b></div>` : ''}
  <button class="btn sec hero-cta" data-act="startWorkout" data-key="cardio" data-type="cardio">Add a bonus walk</button></div>`;
}

// Ranked "For you" candidates. Lower p = more urgent. Rules: safety & data first, then things that changed your plan,
// then what needs a decision today, then reviews, then tips.
function forYou(s, today, e) {
  const out = [], add = (p, html) => { if (html) out.push({ p, html }); };
  add(0, backupReminder(s));
  retentionCards(s, today).forEach(c => add(c.p, c.html)); // welcome back, re-entry week, streak passes, week in review
  const r = E.calorieReview(s, today);
  if (r) add(r.status === 'fast' ? 0.5 : r.action || r.status === 'maint' || r.status === 'floor' ? 3.5 : 6, IN.calorieCard(s, today));
  const un = (s.aiLog || []).filter(x => !x.seen).slice(-1)[0];
  if (un) add(1, `<div class="card fy-ai"><h3>Your coach updated your plan</h3><p class="small" style="margin-bottom:${un.changes?.length ? 6 : 12}px">${C.esc(un.summary)}</p>${un.changes?.length ? `<ul class="dots" style="margin-bottom:12px">${un.changes.map(c => `<li>${C.esc(c)}</li>`).join('')}</ul>` : ''}<div class="row"><button class="btn sm" data-act="aiLogOk">Got it</button>${s.planBackup ? '<button class="btn sm sec" data-act="aiUndo">Undo</button>' : ''}</div></div>`);
  add(1.5, IN.phaseCard(s, today));
  if (!s.active && e.type !== 'lift') {
    const monday = mondayOf(today);
    for (let i = 0; i < C.dow(today); i++) { const k = C.addDays(monday, i), en = entryFor(s, k); if (k < s.plan.start || en.type !== 'lift' || s.dismissed['miss' + k] || s.logs.some(l => l.d >= monday && l.sessionKey === en.session)) continue;
      add(2, `<div class="card fy-miss"><h3>Missed ${DAYS[i]}'s workout</h3><p class="small muted" style="margin-bottom:12px">No stress — life happens. ${C.esc(s.plan.sessions[en.session].name)} is ready whenever you are; doing it today keeps your week on track.</p><div class="row"><button class="btn sm" data-act="startWorkout" data-key="${en.session}" data-type="lift">Do it today</button><button class="btn sm sec" data-act="skipMiss" data-k="${k}">Skip it</button></div></div>`); break; }
  }
  add(3, IN.coachCards(s, today));
  add(5, guideNudge(s));
  if (s.logs.length) add(4, IN.weekCard(s, today));
  // nutrition tip: afternoon, food is being logged, protein well behind
  const tg = C.stateTargets(s, latestWeight(s)), L = dayEntries(s, today), pr = totals(L).p, h = new Date().getHours();
  if (L.length && h >= 14 && pr < tg.protein * 0.45 && s.dismissed.ptip !== today)
    add(7, `<div class="card fy-tip"><h3>Protein is behind today <button class="link" data-act="ptipOk">Hide</button></h3><p class="small">${Math.round(pr)} of ${tg.protein} g so far. Easy wins: Greek yogurt, eggs, chicken, tuna, lentils or a protein shake.</p></div>`);
  return out.sort((a, b) => a.p - b.p);
}
A.ptipOk = () => { mutate(s => { s.dismissed.ptip = C.dayKey(); }); render(); };
A.fyMore = t => { const box = t.closest('.fy'), open = box.classList.toggle('open'); sessionStorage.setItem('fyOpen', open ? '1' : ''); t.setAttribute('aria-expanded', open); t.querySelector('span').textContent = open ? 'Show less' : t.dataset.more; };

export function todayView(host) {
  const s = getState(), p = s.profile, u = s.settings.units, today = C.dayKey();
  const wk = weekNumber(s.plan, today), e = entryFor(s, today), cur = latestWeight(s);
  const tg = C.stateTargets(s, cur), d = daily(s, today);
  const hour = new Date().getHours(), greet = hour < 5 ? 'Good evening' : hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
  const ts = trendSeries(s.weights), trend = ts.length ? ts[ts.length - 1].trend : cur;
  const startW = s.weights[0]?.kg ?? cur, goal = p.goalKg;
  const prog = s.plan.phase === 'cut' && startW > goal ? Math.max(0, Math.min(1, (startW - trend) / (startW - goal))) : 0;
  const lastW = s.weights[s.weights.length - 1]?.d, daysSinceW = lastW ? C.diffDays(today, lastW) : 99;
  const st = streak(s), monday = mondayOf(today);
  const fy = forYou(s, today, e), open = sessionStorage.getItem('fyOpen') === '1';
  const moreLbl = `${fy.length - FY_SHOW} more for you`;
  const passed = new Set((Array.isArray(s.ret?.passUsed) ? s.ret.passUsed : []).map(p => p?.d)); // days bridged by a rest-day pass (retention.js)
  const weekStrip = DAYS.map((n, i) => { const k = C.addDays(monday, i), en = entryFor(s, k), dn = en.type !== 'rest' && s.logs.some(l => l.d === k), ps = !dn && en.type !== 'rest' && passed.has(k); return `<div class="day ${en.type} ${k === today ? 'today' : ''} ${dn ? 'done' : ''} ${ps ? 'pass' : ''}"${ps ? ' title="Covered by a rest-day pass"' : ''}><small>${n}</small><b>${C.parseKey(k).getDate()}</b><i></i>${ps ? '<span class="sr-only">covered by a rest-day pass</span>' : ''}</div>`; }).join('');
  const mt = m => totals(dayEntries(s, today).filter(x => x.m === m)).k;
  host.innerHTML = `<div class="stagger td">
  <header class="top td-top"><div class="grow"><div class="sub">${C.fmtDate(today, { weekday: 'long', month: 'long', day: 'numeric' })}</div><h1>${greet}${p.name ? ', ' + C.esc(p.name) : ''}</h1></div>
  <button class="chip mz-chip ${st ? 'warn' : ''}" data-act="passInfo" aria-label="${st ? st + ' day streak' : 'No streak yet'}. Streak and rest-day passes">${mascotSVG(!st ? 'ready' : s.logs.some(l => l.d === today) ? 'idle' : 'sleepy', { size: 34, tier: st >= 30 ? 2 : st >= 7 ? 1 : 0 })}<span>${st ? `<b>${st}</b> day${st === 1 ? '' : 's'}` : 'Let’s go'}</span></button></header>
  ${glance(s, tg, d)}
  ${heroCard(s, today, e, wk, tg)}
  ${fy.length ? `<section class="fy ${open ? 'open' : ''}" aria-label="For you"><div class="sec-h"><span class="ov">For you</span>${fy.length > FY_SHOW ? `<span class="tiny">${fy.length} updates</span>` : ''}</div>
    ${fy.slice(0, FY_SHOW).map(x => x.html).join('')}
    ${fy.length > FY_SHOW ? `<div class="fy-rest">${fy.slice(FY_SHOW).map(x => x.html).join('')}</div><button class="fy-more" data-act="fyMore" data-more="${moreLbl}" aria-expanded="${open}"><span>${open ? 'Show less' : moreLbl}</span><i aria-hidden="true">⌄</i></button>` : ''}</section>` : ''}
  <div class="card td-week"><h3>This week <a data-go="/plan">Full plan</a></h3><div class="week">${weekStrip}</div>
  <div class="hr"></div>
  <div class="row wt-row"><div class="grow"><span class="ov">Weight ${daysSinceW >= 3 ? '<span class="chip warn">Weigh-in due</span>' : ''}</span><div class="wt-v"><b>${C.dispW(cur, u)}</b> <small>${C.uW(u)}</small></div><div class="tiny">Trend ${C.dispW(trend, u)} · Goal ${C.dispW(goal, u)}${s.plan.phase === 'cut' ? ` · ${Math.round(prog * 100)}% there` : ''}</div></div>
  <button class="btn sm ${daysSinceW >= 3 ? '' : 'sec'}" data-act="logWeight">Log weight</button></div>
  ${s.plan.phase === 'cut' ? `<div class="pb" style="margin-top:10px" role="img" aria-label="${Math.round(prog * 100)}% of the way to your goal"><i style="width:${Math.round(prog * 100)}%"></i></div>` : ''}</div>
  <div class="card td-food"><h3>Food diary <a data-go="/food">Open</a></h3><div class="fd-mbtn">${MEALS.map(([m, n]) => `<button data-act="foodAdd" data-m="${m}" data-d="${today}"><span>${I.plus}</span><b>${n}</b><small>${mt(m) ? Math.round(mt(m)) + ' kcal' : 'Add'}</small></button>`).join('')}</div><button class="dm-tbtn" data-act="foodDescribe" data-d="${today}">✍️ Tell me what you ate</button></div>
  <button class="card td-coach" data-go="/coach">${mascotSVG('idle', { size: 44 })}<div class="grow"><b>Ask your AI coach</b><div class="muted small">Weekly review, plan tweaks, any question</div></div><span class="chev" aria-hidden="true">›</span></button>
  </div><div class="fab-cta" aria-hidden="true"></div>`;
  return stickyCta(host);
}

// When the hero's primary button scrolls out of view, a compact copy floats above the nav (thumb zone).
function stickyCta(host) {
  const cta = host.querySelector('.hero:not(.done):not(.rest) .hero-cta'), fab = host.querySelector('.fab-cta');
  if (!cta || !fab || !('IntersectionObserver' in window)) return null;
  const b = cta.cloneNode(true); b.classList.remove('pulse', 'hero-cta'); b.classList.add('sm'); b.tabIndex = -1; fab.appendChild(b);
  const io = new IntersectionObserver(([en]) => { const show = !en.isIntersecting && en.boundingClientRect.top < 0; fab.classList.toggle('on', show); fab.setAttribute('aria-hidden', String(!show)); b.tabIndex = show ? 0 : -1; }, { threshold: 0 });
  io.observe(cta);
  return () => io.disconnect();
}
