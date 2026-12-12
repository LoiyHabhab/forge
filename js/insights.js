// Coaching insight cards (Today / Progress) + their one-tap actions. Logic lives in engine.js; this file is UI only.
import { $, toast, sheet, haptic } from './ui.js';
import { getState, mutate } from './store.js';
import * as C from './calc.js';
import { EX } from './exercises.js';
import { generatePlan, weekNumber, prescribe, isDeload, allowed, mondayOf } from './plan.js';
import * as E from './engine.js';
import { ring } from './charts.js';
import { A, go, render } from './core.js';
import { mascotSVG } from './mascot.js';

const pctTxt = v => (v >= 0 ? '+' : '') + Math.round(v * 100) + '%';
const kgTxt = (kg, u, dp = 1) => C.dispW(kg, u, dp) + ' ' + C.uW(u);
const signed = (kg, u, dp = 1) => { const t = C.dispW(Math.abs(kg), u, dp); return (+t === 0 ? '±' : kg > 0 ? '+' : '−') + t + ' ' + C.uW(u); };

// ---------- phase transition ----------
export function phaseCard(s, today = C.dayKey()) {
  const ps = E.phaseSuggestion(s, today); if (!ps || (s.dismissed?.phase && s.dismissed.phase > today)) return '';
  const goal = ps.kind === 'goal';
  return `<div class="card ins-card good">${mascotSVG('cheer', { size: 64 })}<div class="grow"><h3 style="margin-bottom:4px">${goal ? '🎉 Goal reached!' : 'You\'re lean now'}</h3>
  <p class="small muted">${goal ? 'Your trend weight hit your goal. Time to build muscle — or set a new target.' : 'Your weight is at the lean end of healthy, so cutting further isn\'t recommended. Let\'s build strength and muscle instead.'}</p></div>
  <div class="row wrap" style="gap:8px;width:100%"><button class="btn sm" data-act="phaseSheet">Plan my muscle phase</button>${goal ? '<button class="btn sm sec" data-act="newGoal">Set a new goal</button>' : ''}<button class="btn sm ghost" data-act="phaseLater">Later</button></div></div>`;
}
A.phaseLater = () => { mutate(s => { s.dismissed.phase = C.addDays(C.dayKey(), 7); }); render(); };
A.phaseSheet = () => {
  const s = getState(), p = s.profile, u = s.settings.units, kg = E.trendSeries(s.weights).slice(-1)[0]?.trend || p.weightKg;
  const canBar = (p.equip || 'gym') === 'gym' && p.experience === 'intermediate';
  const now = C.stateTargets(s, kg), maint = C.targets(p, kg, 'maint'), bulk = C.targets(p, kg, 'build');
  const preview = bar => Object.values(generatePlan({ ...p, barbell: bar }, 'build', C.dayKey()).sessions).map(x => x.name);
  const sh = sheet(`<h2 style="margin-bottom:6px">Start your muscle-building phase</h2><p class="muted small" style="margin-bottom:14px">New strength-focused templates (4 sets on big lifts, 6–10 reps) and a small calorie surplus. Your lift history and progress carry over.</p>
  <div class="grid3" style="margin-bottom:12px"><div class="stat"><b>${now.kcal}</b><span>now</span></div><div class="stat"><b>${maint.kcal}</b><span>maintenance</span></div><div class="stat"><b>${bulk.kcal}</b><span>lean gain</span></div></div>
  <div class="field"><label>How to switch</label><div class="seg" id="ph-mode"><button class="on" data-m="bridge">2 weeks maintenance first</button><button data-m="now">Surplus now</button></div><p class="tiny" style="margin-top:6px">Recommended: eat at maintenance for 2 weeks after a diet, then the small surplus starts automatically. Aim to gain ~${kgTxt(kg * 0.003, u)}–${kgTxt(kg * 0.005, u)} a week.</p></div>
  ${canBar ? '<label class="row small" style="margin-bottom:12px;gap:10px"><input type="checkbox" id="ph-bar" ' + (p.barbell ? 'checked' : '') + '> Include barbell lifts (squat, bench, deadlift, overhead press)</label>' : ''}
  <div class="small muted" style="margin-bottom:6px">Your new week</div><div class="pill-row" id="ph-prev" style="margin-bottom:16px">${preview(!!p.barbell).map(n => `<span class="chip">${C.esc(n)}</span>`).join('')}</div>
  <button class="btn" id="ph-go">Start muscle phase</button>`);
  let mode = 'bridge';
  $('#ph-mode', sh.el).onclick = e => { const b = e.target.closest('[data-m]'); if (!b) return; mode = b.dataset.m; [...$('#ph-mode', sh.el).children].forEach(x => x.classList.toggle('on', x === b)); };
  const bar = $('#ph-bar', sh.el); if (bar) bar.onchange = () => { $('#ph-prev', sh.el).innerHTML = preview(bar.checked).map(n => `<span class="chip">${C.esc(n)}</span>`).join(''); };
  $('#ph-go', sh.el).onclick = () => {
    const today = C.dayKey();
    mutate(st => { st.profile.phase = 'build'; if (bar) st.profile.barbell = bar.checked; st.plan = generatePlan(st.profile, 'build', today); st.calAdjust = 0; st.active = null; st.maint = mode === 'bridge' ? { from: today, until: C.addDays(today, 13), why: 'bridge' } : null; });
    sh.close(); haptic([30, 40, 30]); toast('Muscle-building plan ready 💪'); go('/today'); render();
  };
};
A.newGoal = () => {
  const s = getState(), p = s.profile, u = s.settings.units, kg = E.trendSeries(s.weights).slice(-1)[0]?.trend || p.weightKg;
  const minKg = 20 * Math.pow(p.heightCm / 100, 2);
  const sh = sheet(`<h2 style="margin-bottom:6px">New goal weight</h2><p class="muted small" style="margin-bottom:12px">For your height, the lowest goal I'll plan for is ${kgTxt(Math.ceil(minKg), u, 0)} (BMI 20).</p><div class="field"><label>Goal (${C.uW(u)})</label><input class="inp" id="ng" type="number" inputmode="decimal" step="0.5" value="${C.dispW(Math.max(minKg, kg - 5), u, 0)}"></div><button class="btn" id="ng-ok">Keep losing</button>`);
  $('#ng-ok', sh.el).onclick = () => { const v = C.parseW($('#ng', sh.el).value, u); if (!(v >= minKg - 0.1 && v < kg - 0.5)) return toast(`Pick a goal between ${C.dispW(minKg, u, 0)} and ${C.dispW(kg - 0.5, u, 0)}`); mutate(st => { st.profile.goalKg = Math.round(v * 10) / 10; }); sh.close(); toast('New goal set ✓'); render(); };
};

// ---------- calorie feedback ----------
export function calorieCard(s, today = C.dayKey()) {
  const r = E.calorieReview(s, today), u = s.settings.units;
  if (!r) return '';
  const tone = r.status === 'good' || r.status === 'maint' ? 'good' : r.status === 'early' || r.status === 'watch' ? '' : 'warn';
  const chip = { good: ['good', 'On track'], early: ['', 'Settling in'], watch: ['', 'Watching'], slow: ['warn', 'Adjust'], fast: ['warn', 'Adjust'], floor: ['warn', 'At minimum'], maint: ['good', 'Diet break'] }[r.status] || ['', ''];
  const shown = s.dismissed.rev !== today;
  let btns = '';
  if (shown && r.action === 'adjust' && r.adj && Math.abs((s.calAdjust || 0) + r.adj) <= 400) btns = `<button class="btn sm" data-act="applyAdj" data-adj="${r.adj}">Apply ${r.adj > 0 ? '+' : ''}${r.adj} kcal</button><button class="btn sm sec" data-act="dismissAdj">Not now</button>`;
  if (shown && r.action === 'dietBreak') btns = '<button class="btn sm" data-act="dietBreak">Start 2-week diet break</button><button class="btn sm sec" data-act="dismissAdj">Not now</button>';
  if (r.status === 'maint') btns = `<button class="btn sm sec" data-act="endBreak">${s.maint.why === 'bridge' ? 'Start surplus now' : 'End break early'}</button>`;
  const long = !btns && E.longCutTip(s, today);
  const exp = r.expected ? ` <span class="muted">(plan ≈ ${signed(r.expected, u, 2)})</span>` : '';
  return `<div class="card ins-card ${tone}"><h3>Calories & weight trend <span class="chip ${chip[0]}">${chip[1]}</span></h3>
  <p class="small">Trend: <b>${signed(r.rate, u, 2)}/week</b>${exp}. ${C.esc(r.msg)}</p>
  ${long ? `<p class="small muted" style="margin-top:8px">You've been dieting for ${long} weeks. A 1–2 week diet break at maintenance is a good idea before continuing.</p>` : ''}
  ${btns || long ? `<div class="row wrap" style="margin-top:12px;gap:8px">${btns || '<button class="btn sm sec" data-act="dietBreak">Take a diet break</button>'}</div>` : ''}</div>`;
}
A.dietBreak = () => { const today = C.dayKey(); mutate(s => { s.maint = { from: today, until: C.addDays(today, 13), why: 'break' }; s.dismissed.rev = today; }); toast('Diet break: maintenance calories for 2 weeks'); render(); };
A.endBreak = () => { mutate(s => { s.maint = null; }); toast('Back to your normal targets'); render(); };

// ---------- stalls & bodyweight upgrades ----------
function planIds(s) { const m = new Map(); Object.values(s.plan.sessions).forEach(ss => ss.items.forEach(it => { if (!m.has(it.id)) m.set(it.id, it); })); return m; }
function stallsFor(s, today) {
  const wk = weekNumber(s.plan, today), out = [];
  if (isDeload(wk)) return out;
  planIds(s).forEach((it, id) => {
    const rx = prescribe(it, wk, s.plan.phase, s.profile), st = E.detectStall(s.logs, id, { today, prefs: s.exPrefs, rx });
    if (!st) return;
    const cur = EX[id], used = new Set([...planIds(s).keys()]);
    const alts = [...(cur.alt || []), ...Object.values(EX).filter(e => e.pattern === cur.pattern).map(e => e.id)].filter((x, i, a) => a.indexOf(x) === i && EX[x] && !used.has(x) && EX[x].kind === cur.kind && allowed(EX[x], s.profile, s.plan.phase));
    out.push({ st, rx, fixes: E.stallFixes(st, rx, { units: s.settings.units, prefs: s.exPrefs, alts }) });
  });
  return out;
}
export function coachCards(s, today = C.dayKey()) {
  const u = s.settings.units;
  const all = stallsFor(s, today);
  return all.slice(0, 1).map(({ st, fixes }) => `<div class="card ins-card warn"><h3>Plateau · ${EX[st.id].name} <span class="chip warn">${st.sessions} sessions</span></h3>
  <p class="small" style="margin-bottom:10px">No new best since ${C.fmtDate(st.since)}${st.bw ? '' : ` (top weight ${kgTxt(st.topW, u)})`}. Totally normal — a small change restarts progress. Pick one:</p>
  ${fixes.map((f, i) => `<button class="ins-fix" data-act="stallFix" data-id="${st.id}" data-i="${i}"><b>${C.esc(f.label)}${f.w && f.kind !== 'swap' ? ` → ${kgTxt(f.w, u)}` : ''}</b><span>${C.esc(f.why)}</span></button>`).join('')}
  <div class="row sp"><button class="btn sm ghost" data-act="stallSnooze" data-id="${st.id}">Keep going as is</button>${all.length > 1 ? `<a class="link small" data-go="/progress">+${all.length - 1} more in Progress</a>` : ''}</div></div>`).join('');
}
A.stallFix = t => {
  const s = getState(), id = t.dataset.id, f = stallsFor(s, C.dayKey()).find(x => x.st.id === id)?.fixes[+t.dataset.i]; if (!f) return render();
  const n = E.exerciseHistory(s.logs, id).length;
  mutate(st => {
    const ep = st.exPrefs = st.exPrefs || {}, pf = ep[id] = { ...(ep[id] || {}) };
    if (f.kind === 'deload') pf.reset = { w: f.w, n, why: 'deload' };
    if (f.kind === 'reps') { Object.values(st.plan.sessions).forEach(ss => ss.items.forEach(x => { if (x.id === id) x.rx = { ...(x.rx || {}), lo: f.lo, hi: f.hi }; })); if (f.w) pf.reset = { w: f.w, n, why: 'reps' }; else pf.snooze = n; }
    if (f.kind === 'swap') Object.values(st.plan.sessions).forEach(ss => { if (ss.items.some(x => x.id === f.to)) return; ss.items.forEach(x => { if (x.id === id) { x.id = f.to; delete x.rx; } }); });
  });
  haptic(20); toast(f.kind === 'swap' ? `${EX[f.to].name} is in your plan now` : f.kind === 'deload' ? 'Deload set — next session is lighter' : `New rep range: ${f.lo}–${f.hi}`); render();
};
A.stallSnooze = t => { const s = getState(), id = t.dataset.id, n = E.exerciseHistory(s.logs, id).length; mutate(st => { const ep = st.exPrefs = st.exPrefs || {}; ep[id] = { ...(ep[id] || {}), snooze: n }; }); render(); };

// ---------- weekly scorecard ----------
function scorecardHTML(s, sc, title, dismiss) {
  const u = s.settings.units, w = sc.weight;
  const wTxt = w.delta == null ? '–' : signed(w.delta, u);
  const wSub = w.delta == null ? 'need 2+ weigh-ins' : sc.phase === 'cut' ? `plan ${signed(-Math.abs(w.expected), u)}` : sc.phase === 'build' ? `plan ${signed(w.expected, u)}` : 'maintenance';
  const lifts = sc.lifts.filter(l => l.delta != null && !l.adj && (l.pr || Math.abs(l.delta) >= 0.005)).slice(0, 3);
  return `<div class="card sc-card"><h3>${title}${dismiss ? `<button class="link" data-act="scDone" data-m="${sc.monday}">Got it</button>` : ''}</h3>
  <div class="row" style="gap:14px;margin-bottom:12px">${ring({ pct: sc.score / 100, size: 78, stroke: 9, color: sc.score >= 80 ? 'var(--good)' : sc.score >= 55 ? 'var(--acc)' : 'var(--warn)', center: String(sc.score), sub: 'score' })}
  <div class="grow sc-grid"><div><b>${sc.done.lift}/${sc.planned.lift}</b><span>workouts</span></div><div><b>${sc.done.cardio}${sc.planned.cardio ? '/' + sc.planned.cardio : ''}</b><span>cardio</span></div><div><b class="${w.verdict === 'good' ? 'g' : w.verdict ? 'w' : ''}">${wTxt}</b><span>${wSub}</span></div><div><b>${sc.streak}</b><span>wk streak 🔥</span></div></div></div>
  ${lifts.length ? `<div class="sc-lifts">${lifts.map(l => `<div class="row sp small"><span>${l.name}</span><b class="${l.delta > 0.004 ? 'g' : l.delta < -0.004 ? 'w' : ''}">${l.pr ? '🏆 ' : ''}${l.bw ? (l.now - l.was > 0 ? '+' : '') + Math.round(l.now - l.was) + ' reps' : pctTxt(l.delta)}</b></div>`).join('')}</div>` : ''}
  <div class="sc-focus">${sc.focus.map((f, i) => `<div><i>${i + 1}</i><span>${C.esc(f.t)}</span></div>`).join('')}</div></div>`;
}
// Auto-generated on Sunday (this week so far) and Monday/Tuesday (last week).
export function weekCard(s, today = C.dayKey()) {
  const d = C.dow(today); if (d !== 6 && d > 1) return '';
  const mon = d === 6 ? mondayOf(today) : C.addDays(mondayOf(today), -7);
  if (s.dismissed['sc' + mon] || C.addDays(mon, 6) < s.plan.start) return '';
  const sc = E.weekScorecard(s, mon, today); if (!sc || (!sc.planned.lift && !sc.done.lift)) return '';
  return scorecardHTML(s, sc, d === 6 ? 'This week\'s scorecard' : 'Last week\'s scorecard', true);
}
A.scDone = t => { mutate(s => { s.dismissed['sc' + t.dataset.m] = 1; }); render(); };

// ---------- Progress tab ----------
export function progressCards(s, today = C.dayKey(), split = false) {
  if (!s.plan) return split ? { scorecard: '', strength: '' } : '';
  const u = s.settings.units, thisMon = mondayOf(today);
  const key = sessionStorage.getItem('scw') === 'last' ? 'last' : 'this';
  const mon = key === 'last' ? C.addDays(thisMon, -7) : thisMon;
  const sc = C.addDays(mon, 6) >= s.plan.start ? E.weekScorecard(s, mon, today) : null;
  const seg = `<span class="seg" style="width:auto;padding:2px">${[['this', 'This wk'], ['last', 'Last wk']].map(([v, l]) => `<button style="padding:5px 10px;font-size:12px" class="${key === v ? 'on' : ''}" data-act="scw" data-v="${v}">${l}</button>`).join('')}</span>`;
  const stalled = new Set(stallsFor(s, today).map(x => x.st.id));
  const rows = [...planIds(s).keys()].map(id => {
    const ex = EX[id]; if (ex.kind !== 'reps' || ex.assist) return null;
    const h = E.exerciseHistory(s.logs, id); if (h.length < 2) return null;
    const first = h[0].best, best = Math.max(...h.map(x => x.best)), bw = ex.equip === 'bodyweight' || ex.bw;
    return { id, ex, n: h.length, gain: bw ? best - first : (best - first) / first, bw, best, top: h[h.length - 1].topW };
  }).filter(Boolean).sort((a, b) => b.gain - a.gain);
  const parts = progressParts(sc ? scorecardHTML(s, sc, `Weekly scorecard ${seg}`, false) : '', rows, stalled, u);
  return split ? parts : parts.scorecard + parts.strength;
}
function progressParts(scorecard, rows, stalled, u) {
  return { scorecard, strength: rows.length ? `<div class="card"><h3>Strength progress <span class="muted small">since your first session</span></h3>${rows.slice(0, 8).map(r => `<button class="ex-row" data-go="/ex/${r.id}"><div class="grow"><b>${r.ex.name}</b><span>${r.n} sessions${r.bw ? '' : ` · now ${kgTxt(r.top, u)} · est. max ${C.dispW(r.best, u, 0)}`}</span></div>${stalled.has(r.id) ? '<span class="chip warn">Plateau</span>' : `<b class="${r.gain > 0 ? 'g' : ''}" style="font-size:14px">${r.bw ? (r.gain > 0 ? '+' : '') + r.gain + ' reps' : pctTxt(r.gain)}</b>`}</button>`).join('')}</div>` : '' };
}
A.scw = t => { sessionStorage.setItem('scw', t.dataset.v); render(); };
