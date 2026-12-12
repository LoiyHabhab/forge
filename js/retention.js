// Retention: rest-day passes (streak protection), milestone moments with Blaze, "Your week in review" story,
// and a guilt-free welcome back after a break (easy re-entry week).
// State lives in s.ret = { passUsed: [{ d, on }], passSeen, ms: { id: day }, wir: { monday: 1 }, wb: { key, shown, choice }, reentry: { from, until } }.
// The streak itself is still computed by views1.js streak(), which skips planned days covered by a pass.
import { $, toast, sheet, haptic, confetti, reducedMotion } from './ui.js';
import { getState, mutate } from './store.js';
import * as C from './calc.js';
import { A, render, go } from './core.js';
import { mascotSVG } from './mascot.js';
import { mondayOf } from './plan.js';
import * as E from './engine.js';
import { streak, entryFor, DAYS } from './views1.js';
import { fillSets } from './session.js';
import { tourOpen } from './polish.js';

const R = s => (s.ret && typeof s.ret === 'object' && !Array.isArray(s.ret) ? s.ret : (s.ret = {}));
const ret = s => (s.ret && typeof s.ret === 'object' ? s.ret : {});
const usedList = s => (Array.isArray(ret(s).passUsed) ? ret(s).passUsed.filter(p => p && typeof p.d === 'string') : []);
export const PASS_WEEKS = 4, PASS_MAX = 2, GAP_DAYS = 10, REENTRY_DAYS = 7, REENTRY_VOL = 0.6;
const signedW = (kg, u, dp = 1) => { const t = C.dispW(Math.abs(kg), u, dp); return (+t === 0 ? '±' : kg > 0 ? '+' : '−') + t + ' ' + C.uW(u); };

// ---------- rest-day passes ----------
// A "complete" week has ended and you did all its planned strength workouts (on any days you like; cardio days are a
// bonus, not required). Weeks with no strength planned count if you logged any planned training.
// Every 4th complete week earns a pass; you can hold at most 2 (extra ones are not banked).
export function passInfo(s, today = C.dayKey()) {
  const out = { balance: 0, earned: 0, weeks: 0, toNext: PASS_WEEKS };
  if (!s.plan || !s.profile) return out;
  const lifts = new Map(), days = new Set(), thisMon = mondayOf(today), ev = [];
  (s.logs || []).forEach(l => { days.add(l.d); if (l.type !== 'cardio') lifts.set(l.d, (lifts.get(l.d) || 0) + 1); });
  for (let mon = mondayOf(s.plan.start), guard = 0; mon < thisMon && guard < 600; mon = C.addDays(mon, 7), guard++) {
    let lift = 0, train = 0, done = 0, any = 0;
    for (let i = 0; i < 7; i++) {
      const k = C.addDays(mon, i); done += lifts.get(k) || 0; if (days.has(k)) any++;
      if (k < s.plan.start) continue; const t = entryFor(s, k).type; if (t === 'lift') lift++; if (t !== 'rest') train++;
    }
    if (lift ? done >= lift : train > 0 && any > 0) { out.weeks++; if (out.weeks % PASS_WEEKS === 0) ev.push({ at: C.addDays(mon, 7), t: 1 }); }
  }
  usedList(s).forEach(p => ev.push({ at: p.on || p.d, t: -1 }));
  ev.sort((a, b) => a.at.localeCompare(b.at) || b.t - a.t);
  let bal = 0; ev.forEach(e => { if (e.t > 0) { out.earned++; bal = Math.min(PASS_MAX, bal + 1); } else bal = Math.max(0, bal - 1); });
  out.balance = bal; out.toNext = PASS_WEEKS - (out.weeks % PASS_WEEKS);
  return out;
}
// The most recent missed planned day (in the last 3 days) that a pass would bridge, if it would save a streak.
export function streakAtRisk(s, today = C.dayKey()) {
  if (!s.plan || !(s.logs || []).length) return null;
  const used = new Set(usedList(s).map(p => p.d)), days = new Set(s.logs.map(l => l.d));
  for (let i = 1; i <= 3; i++) {
    const k = C.addDays(today, -i); if (k < s.plan.start) return null;
    if (entryFor(s, k).type === 'rest' || days.has(k) || used.has(k)) continue;
    const now = streak(s), withPass = streak({ ...s, ret: { ...ret(s), passUsed: [...usedList(s), { d: k, on: today }] } });
    return withPass > now && withPass >= 2 ? { d: k, now, kept: withPass } : null;
  }
  return null;
}
export function usePass(d, today = C.dayKey()) {
  const s = getState(); if (passInfo(s, today).balance < 1) return false;
  mutate(st => { const r = R(st); r.passUsed = [...usedList(st), { d, on: today }].slice(-40); });
  return true;
}
A.usePass = t => { if (usePass(t.dataset.d)) { haptic([20, 30, 20]); toast('Pass used — streak kept 🔥'); } render(); };
A.passSkip = t => { mutate(s => { s.dismissed['pass' + t.dataset.d] = 1; }); render(); };
A.passSeen = () => { mutate(s => { R(s).passSeen = passInfo(s).earned; }); render(); };
A.passInfo = () => {
  const s = getState(), pi = passInfo(s), st = streak(s);
  const sh = sheet(`<div class="ret-hero">${mascotSVG(st ? 'cheer' : 'ready', { size: 92, tier: st >= 30 ? 2 : st >= 7 ? 1 : 0 })}</div>
  <h2 style="text-align:center;margin-bottom:4px">${st ? st + '-day streak' : 'Start a streak'}</h2>
  <p class="muted small" style="text-align:center;margin-bottom:14px">Your streak counts planned training days in a row. Rest days never break it.</p>
  <div class="ret-passes">${[0, 1].map(i => `<span class="ret-pass ${i < pi.balance ? 'on' : ''}" aria-hidden="true">🎟️</span>`).join('')}<div><b>${pi.balance} of ${PASS_MAX} rest-day passes</b><span class="tiny">${pi.balance >= PASS_MAX ? 'Full — use one when life gets in the way.' : `Next pass after ${pi.toNext} more complete training week${pi.toNext === 1 ? '' : 's'}.`}</span></div></div>
  <ul class="dots small" style="margin:12px 0 16px"><li>Earn 1 pass for every ${PASS_WEEKS} weeks where you do all your planned workouts.</li><li>Missed a planned day? Use a pass within 3 days and your streak stays alive.</li><li>You can hold up to ${PASS_MAX}. Real rest still matters — passes are for busy days, not for skipping recovery.</li></ul>
  <button class="btn" data-ok>Got it</button>`, { label: 'Streak and rest-day passes' });
  sh.el.querySelector('[data-ok]').onclick = () => sh.close();
};

// ---------- milestones ----------
const WORK = [1, 5, 10, 25, 50, 100], STREAK = [7, 30, 60], BW = [2, 5, 10];
function lossDates(s) {
  // first day the weight TREND crossed each % of the starting weight (only when the goal is to lose)
  const p = s.profile, w0 = s.weights?.[0]?.kg; const out = {};
  if (!p || !w0 || !(p.goalKg < w0 - 0.5) || (s.weights || []).length < 4) return out;
  const ts = E.trendSeries(s.weights);
  BW.forEach(pc => { const hit = ts.find((x, i) => i >= 3 && x.trend <= w0 * (1 - pc / 100)); if (hit) out['bw' + pc] = { d: hit.d, kg: w0 - hit.trend }; });
  if (p.goalKg) { const g = ts.find((x, i) => i >= 3 && x.trend <= p.goalKg + 0.3); if (g) out.goal = { d: g.d }; }
  return out;
}
// All milestones reached so far: [{ id, cat, rank, d (day reached), title, body, mood, stat }]
export function milestones(s, today = C.dayKey()) {
  const out = [], logs = s.logs || [], u = s.settings?.units;
  WORK.forEach((n, i) => { if (logs.length >= n) out.push({ id: 'w' + n, cat: 'w', rank: i, d: logs[n - 1].d, mood: n === 1 ? 'celebrate' : 'cheer', stat: n + (n === 1 ? ' workout' : ' workouts'),
    title: n === 1 ? 'First workout done!' : `${n} workouts!`,
    body: { 1: 'The first one is the hardest — and you did it. Everything from here is building on this.', 5: 'Five sessions in. You\'re turning this into a habit, and most of the hard part is already behind you.', 10: 'Double digits! Your body is adapting: lifts feel smoother and the gym feels more familiar.', 25: 'Twenty-five workouts is a couple of months of showing up. That\'s what real change is made of.', 50: 'Fifty workouts. You\'re not "trying the gym" any more — you\'re someone who trains.', 100: 'One hundred workouts. Blaze is lost for words. Legendary consistency.' }[n] }); });
  const pr = logs.find(l => Array.isArray(l.prs) && l.prs.length);
  if (pr) out.push({ id: 'pr1', cat: 'pr', rank: 0, d: pr.d, mood: 'cheer', stat: '🏆 ' + C.esc(pr.prs[0]), title: 'Your first personal record!', body: 'You beat your best on a lift. That\'s measurable, real strength — and plenty more are coming.' });
  const st = streak(s);
  STREAK.forEach((n, i) => { if (st >= n) out.push({ id: 's' + n, cat: 's', rank: i, d: today, mood: 'celebrate', tier: n >= 30 ? 2 : 1, stat: '🔥 ' + st + ' days', title: `${n}-day streak!`, body: n === 7 ? 'Seven planned training days in a row. Momentum is on your side now.' : n === 30 ? 'Thirty training days without breaking the chain. That\'s rare — be proud.' : 'Sixty in a row. This isn\'t motivation any more, it\'s who you are.' }); });
  const ld = lossDates(s);
  BW.forEach((pc, i) => { const x = ld['bw' + pc]; if (x) out.push({ id: 'bw' + pc, cat: 'bw', rank: i, d: x.d, mood: 'cheer', stat: '−' + C.dispW(x.kg, u) + ' ' + C.uW(u) + ' trend', title: `${pc}% of your starting weight lost`, body: pc === 2 ? 'The trend is moving the right way — steady, sustainable progress. Keep the routine going.' : pc === 5 ? 'Five percent is a big milestone. Many people notice clothes fitting differently around here.' : 'Ten percent of your starting weight — a huge achievement built one week at a time.' }); });
  if (ld.goal && s.weights?.[0]?.kg > (s.profile?.goalKg || 0) + 0.5) out.push({ id: 'goal', cat: 'goal', rank: 0, d: ld.goal.d, mood: 'celebrate', tier: 2, stat: '🎯 ' + C.dispW(s.profile.goalKg, u) + ' ' + C.uW(u), title: 'Goal reached!', body: 'Your trend weight hit your goal. Take a moment — you earned this. When you\'re ready, check Today for what comes next.' });
  return out;
}
const CAT_ORDER = { goal: 0, bw: 1, s: 2, w: 3, pr: 4 };
// Next milestone to celebrate, or null. Milestones reached more than 3 days ago are marked seen quietly
// (so updating the app or importing old data never floods you with stale celebrations).
export function nextMilestone(s, today = C.dayKey()) {
  const seen = ret(s).ms || {}, all = milestones(s, today).filter(m => !seen[m.id]);
  if (!all.length) return { show: null, quiet: [] };
  const cut = C.addDays(today, -3), fresh = all.filter(m => m.d >= cut);
  fresh.sort((a, b) => CAT_ORDER[a.cat] - CAT_ORDER[b.cat] || b.rank - a.rank);
  const show = fresh[0] || null;
  // quiet: stale ones, plus lower tiers of the category being shown
  const quiet = all.filter(m => m.d < cut || (show && m.cat === show.cat && m.rank < show.rank)).map(m => m.id);
  return { show, quiet };
}
export function showMilestone(m) {
  const s = getState();
  mutate(st => { const r = R(st); r.ms = { ...(r.ms || {}), [m.id]: C.dayKey() }; });
  const sh = sheet(`<div class="ret-ms"><div class="ret-burst" aria-hidden="true"></div><div class="ret-hero">${mascotSVG(m.mood, { size: 132, tier: m.tier || 0, label: 'Blaze celebrating' })}</div>
  <span class="ov ret-ov">Milestone</span><h2>${m.title}</h2><div class="ret-stat">${m.stat}</div><p class="muted">${m.body}</p>
  <button class="btn" data-ok>Keep going</button>${m.cat === 's' ? '<button class="btn ghost" data-pass>About streaks &amp; passes</button>' : ''}</div>`, { label: 'Milestone: ' + m.title.replace(/<[^>]+>/g, '') });
  sh.el.classList.add('ret-sheet');
  sh.el.querySelector('[data-ok]').onclick = () => sh.close();
  const pb = sh.el.querySelector('[data-pass]'); if (pb) pb.onclick = () => { sh.close(); setTimeout(() => A.passInfo(), 260); };
  if (s.settings?.vibrate !== false) haptic([30, 40, 30, 40, 60]);
  setTimeout(confetti, 200);
  return sh;
}

// ---------- welcome back after a break ----------
export function gapInfo(s, today = C.dayKey()) {
  const logs = s.logs || []; if (!s.plan || !logs.length) return null;
  const last = logs.reduce((a, l) => (l.d > a ? l.d : a), logs[0].d), days = C.diffDays(today, last);
  return days >= GAP_DAYS ? { last, days } : null;
}
export const reentryActive = (s, today = C.dayKey()) => { const r = ret(s).reentry; return r && r.from <= today && today <= r.until ? r : null; };
function wbPending(s, today) { const g = gapInfo(s, today); return g && ret(s).wb?.key !== g.last ? g : null; }
export function welcomeBackSheet() {
  const s = getState(), today = C.dayKey(), g = gapInfo(s, today); if (!g) return null;
  mutate(st => { const r = R(st); r.wbShown = g.last; });
  const p = s.profile, wks = Math.round(g.days / 7);
  const sh = sheet(`<div class="ret-ms"><div class="ret-hero">${mascotSVG('wave', { size: 120, label: 'Blaze waving hello' })}</div>
  <h2>Welcome back${p?.name ? ', ' + C.esc(p.name) : ''}!</h2>
  <p class="muted" style="margin-bottom:14px">It's been ${g.days < 14 ? g.days + ' days' : 'about ' + wks + ' weeks'} — and that's completely fine. Breaks happen. The fitness you built hasn't vanished, and it usually comes back faster than it took to build.</p>
  <div class="ret-opt rec"><b>Ease back in <span class="chip acc">Recommended</span></b><span>An easy re-entry week: about 60% of your usual sets, ${g.days > 14 ? 'weights eased back a little' : 'the same weights'}, no weight jumps. Back to normal after 7 days.</span></div>
  <button class="btn" data-wb="ease">Start my easy week</button>
  <button class="btn sec" data-wb="normal" style="margin-top:10px">Jump straight back in</button></div>`, { label: 'Welcome back' });
  sh.el.classList.add('ret-sheet');
  sh.el.onclick = e => { const b = e.target.closest('[data-wb]'); if (!b) return; chooseWB(b.dataset.wb, g); sh.close(); };
  return sh;
}
function chooseWB(choice, g = gapInfo(getState())) {
  const today = C.dayKey(); if (!g) return;
  mutate(st => { const r = R(st); r.wb = { key: g.last, choice, at: today }; if (choice === 'ease') r.reentry = { from: today, until: C.addDays(today, REENTRY_DAYS - 1), gap: g.days }; });
  haptic(20); toast(choice === 'ease' ? 'Easy week on — lighter sessions until ' + C.fmtDate(C.addDays(today, REENTRY_DAYS - 1)) : 'Welcome back! Normal plan it is 💪'); render();
}
A.wbChoose = t => chooseWB(t.dataset.v);
A.reentryEnd = () => { mutate(s => { const r = R(s); if (r.reentry) r.reentry.until = C.addDays(C.dayKey(), -1); }); toast('Back to your normal sessions'); render(); };
// Called from workout.js right after the session is built: trims volume to ~60% and blocks weight jumps.
// Loads after a long gap already come from engine.suggest() (gapFactor), so this only touches sets.
export function reentryAdjust(s, items, opts = {}) {
  const r = reentryActive(s, opts.today); if (!r) return false;
  const day = C.diffDays(opts.today || C.dayKey(), r.from) + 1;
  items.forEach(it => {
    if (!it.base || it.skipped) return;
    const b = it.base, sets = Math.min(b.sets, Math.max(2, Math.round(b.sets * REENTRY_VOL))), w = b.up && b.holdW != null ? b.holdW : b.w;
    it.base = { ...b, sets, w, up: false };
    it.sug = { ...it.sug, up: false, note: `Easy re-entry week (day ${day} of ${REENTRY_DAYS}): ${sets} set${sets === 1 ? '' : 's'} instead of ${b.sets}, leave 2–3 reps in the tank. ` + (it.sug?.note || '') };
    it.reentry = true;
    fillSets(it, sets, w, opts.units, opts.prefs);
  });
  return true;
}

// ---------- week in review ----------
function waistChange(s, mon, end) {
  const ms = (s.measures || []).filter(m => m && m.waist > 0 && m.d <= end).sort((a, b) => a.d.localeCompare(b.d));
  const cur = [...ms].reverse().find(m => m.d >= mon), prev = cur && [...ms].reverse().find(m => m.d < mon && C.diffDays(cur.d, m.d) <= 42);
  return cur && prev ? +(cur.waist - prev.waist).toFixed(1) : null;
}
export function weekReview(s, today = C.dayKey()) {
  const d = C.dow(today); if (d !== 6 && d !== 0) return null;
  if (!s.plan || !s.profile) return null;
  const mon = d === 6 ? mondayOf(today) : C.addDays(mondayOf(today), -7), end = C.addDays(mon, 6);
  if (end < s.plan.start) return null;
  const sc = E.weekScorecard(s, mon, today); if (!sc) return null;
  const logs = (s.logs || []).filter(l => l.d >= mon && l.d <= end);
  if (!sc.planned.lift && !logs.length) return null;
  const prs = [...new Set([...logs.flatMap(l => Array.isArray(l.prs) ? l.prs : []), ...sc.lifts.filter(l => l.pr).map(l => l.name)])];
  const mins = Math.round(logs.reduce((a, l) => a + (+l.durationSec || 0), 0) / 60);
  return { mon, end, thisWeek: d === 6, sc, logs: logs.length, prs, mins, waist: waistChange(s, mon, end), pass: passInfo(s, today), streak: streak(s) };
}
function kindWords(r) {
  const { sc } = r, pl = sc.planned.lift, dn = sc.done.lift;
  if (pl && dn >= pl) return r.prs.length ? 'Every planned workout done and new records set. This is exactly how results are built — same again next week.' : 'You did every planned workout. Consistency like this is what changes bodies. Same again next week!';
  if (dn > 0 || sc.done.cardio > 0) return `You showed up ${dn + sc.done.cardio} time${dn + sc.done.cardio === 1 ? '' : 's'} — and every session counts. ${pl ? `Next week, aim for ${pl}. Booking them like appointments helps.` : ''}`;
  return 'A quiet week — that\'s okay, life happens. One short workout is all it takes to restart. Blaze will be right here.';
}
export function weekReviewCard(s, today = C.dayKey()) {
  const r = weekReview(s, today); if (!r || ret(s).wir?.[r.mon]) return '';
  const { sc } = r;
  return `<div class="card ret-wir-card"><div class="row" style="align-items:center">${mascotSVG('wave', { size: 56 })}<div class="grow"><h3 style="margin-bottom:2px">Your week in review</h3><p class="small muted">${C.fmtDate(r.mon)} – ${C.fmtDate(r.end)} · ${sc.done.lift + sc.done.cardio} workout${sc.done.lift + sc.done.cardio === 1 ? '' : 's'}${r.prs.length ? ` · ${r.prs.length} PR${r.prs.length > 1 ? 's' : ''}` : ''}</p></div></div>
  <div class="row" style="margin-top:12px;gap:8px"><button class="btn sm" data-act="wirOpen" data-m="${r.mon}">▶ Watch your week</button><button class="btn sm ghost" data-act="wirDone" data-m="${r.mon}">Hide</button></div></div>`;
}
A.wirDone = t => { mutate(s => { const x = R(s); x.wir = { ...(x.wir || {}), [t.dataset.m]: 1 }; }); render(); };
A.wirOpen = () => openWeekStory();
export function openWeekStory(today = C.dayKey()) {
  const s = getState(), r = weekReview(s, today); if (!r) return null;
  const u = s.settings.units, sc = r.sc, w = sc.weight;
  const big = (v, l) => `<div class="wir-big"><b>${v}</b><span>${l}</span></div>`;
  const slides = [
    `<div class="wir-s">${mascotSVG('wave', { size: 120 })}<span class="ov">${r.thisWeek ? 'This week so far' : 'Last week'}</span><h2>Your week in review</h2><p class="muted">${C.fmtDate(r.mon, { weekday: 'short', month: 'short', day: 'numeric' })} – ${C.fmtDate(r.end, { weekday: 'short', month: 'short', day: 'numeric' })}</p><p class="tiny" style="margin-top:18px">Tap to continue</p></div>`,
    `<div class="wir-s">${mascotSVG(sc.done.lift ? 'lift' : 'ready', { size: 96 })}<span class="ov">Training</span>${big(sc.done.lift + (sc.planned.lift ? '<small>/' + sc.planned.lift + '</small>' : ''), 'workouts')}<div class="wir-row">${sc.done.cardio ? `<div><b>${sc.done.cardio}</b><span>cardio</span></div>` : ''}${r.mins ? `<div><b>${r.mins}</b><span>minutes</span></div>` : ''}<div><b>${r.streak}</b><span>day streak</span></div></div></div>`,
    `<div class="wir-s">${mascotSVG(r.prs.length ? 'cheer' : 'think', { size: 96 })}<span class="ov">Personal records</span>${r.prs.length ? big(r.prs.length, 'new PR' + (r.prs.length > 1 ? 's' : '') + ' 🏆') + `<ul class="wir-list">${r.prs.slice(0, 4).map(n => `<li>${C.esc(n)}</li>`).join('')}</ul>` : `<h2 style="margin-top:8px">No new records this time</h2><p class="muted">Strength builds in waves. Matching last week's numbers with better form is progress too.</p>`}</div>`,
    `<div class="wir-s">${mascotSVG('idle', { size: 96 })}<span class="ov">Body</span><div class="wir-grid">
      <div><b>${w.delta == null ? '–' : signedW(w.delta, u)}</b><span>weight trend${w.delta == null ? ' (2+ weigh-ins needed)' : ''}</span></div>
      <div><b>${r.waist == null ? '–' : (r.waist > 0 ? '+' : r.waist < 0 ? '−' : '±') + Math.abs(r.waist) + ' cm'}</b><span>waist${r.waist == null ? ' (not measured)' : ''}</span></div>
      <div><b>${sc.steps.avg == null ? '–' : sc.steps.avg.toLocaleString()}</b><span>avg steps / day</span></div>
      <div><b>${sc.weight.weighIns}</b><span>weigh-ins</span></div></div>
      <p class="tiny" style="margin-top:12px">Weekly changes wobble with water and salt. The trend over a month is what counts.</p></div>`,
    `<div class="wir-s">${mascotSVG('celebrate', { size: 120, tier: r.streak >= 30 ? 2 : r.streak >= 7 ? 1 : 0 })}<span class="ov">Blaze says</span><p class="wir-quote">${C.esc(kindWords(r))}</p>
      <p class="tiny" style="margin:10px 0 16px">🎟️ ${r.pass.balance} rest-day pass${r.pass.balance === 1 ? '' : 'es'} · ${r.pass.balance >= PASS_MAX ? 'full' : 'next after ' + r.pass.toNext + ' more complete week' + (r.pass.toNext === 1 ? '' : 's')}</p>
      <button class="btn" data-wir-done>Done</button></div>`,
  ];
  let i = 0;
  const sh = sheet(`<div class="wir" data-i="0"><div class="wir-bars" aria-hidden="true">${slides.map(() => '<i><b></b></i>').join('')}</div>
    <button class="wir-x" data-wir-x aria-label="Close">✕</button><div class="wir-stage no-gl" aria-live="polite"></div>
    <div class="wir-nav"><button class="btn sm sec" data-wir-prev>Back</button><button class="btn sm" data-wir-next>Next</button></div></div>`, { label: 'Your week in review' });
  sh.el.classList.add('wir-sheet');
  const stage = $('.wir-stage', sh.el), bars = [...sh.el.querySelectorAll('.wir-bars i')];
  const show = n => {
    i = Math.max(0, Math.min(slides.length - 1, n)); stage.innerHTML = slides[i];
    if (!reducedMotion()) { stage.classList.remove('in'); void stage.offsetWidth; stage.classList.add('in'); }
    bars.forEach((b, k) => b.classList.toggle('on', k <= i));
    sh.el.querySelector('[data-wir-prev]').style.visibility = i ? 'visible' : 'hidden';
    sh.el.querySelector('[data-wir-next]').style.display = i === slides.length - 1 ? 'none' : '';
    if (i === slides.length - 1) setTimeout(confetti, 150);
  };
  const done = () => { mutate(st => { const x = R(st); x.wir = { ...(x.wir || {}), [r.mon]: 1 }; }); sh.close(); render(); };
  sh.el.addEventListener('click', e => {
    if (e.target.closest('[data-wir-x]')) return sh.close();
    if (e.target.closest('[data-wir-done]')) return done();
    if (e.target.closest('[data-wir-prev]')) return show(i - 1);
    if (e.target.closest('[data-wir-next]')) return show(i + 1);
    if (e.target.closest('.wir-stage')) { const rc = stage.getBoundingClientRect(); show(e.clientX < rc.left + rc.width * 0.3 ? i - 1 : i + 1); }
  });
  show(0);
  return sh;
}

// ---------- Today "For you" candidates (ranked by today.js) ----------
export function retentionCards(s, today = C.dayKey()) {
  const out = [];
  if (!s.plan || !s.profile) return out;
  const g = wbPending(s, today);
  if (g) out.push({ p: 0.8, html: `<div class="card ret-card">${mascotSVG('wave', { size: 56 })}<div class="grow"><h3 style="margin-bottom:4px">Welcome back!</h3><p class="small muted">${g.days} days since your last workout — no stress. Ease in with a lighter week, or pick up where you left off.</p></div>
    <div class="row wrap" style="gap:8px;width:100%"><button class="btn sm" data-act="wbChoose" data-v="ease">Easy re-entry week</button><button class="btn sm sec" data-act="wbChoose" data-v="normal">Normal plan</button></div></div>` });
  const re = reentryActive(s, today);
  if (re) { const day = C.diffDays(today, re.from) + 1; out.push({ p: 1.2, html: `<div class="card ret-card good"><div class="grow"><h3 style="margin-bottom:4px">Easy re-entry week · day ${day} of ${REENTRY_DAYS}</h3><p class="small muted">Lighter sessions (about 60% of your usual sets, no weight jumps) until ${C.fmtDate(re.until, { weekday: 'short', month: 'short', day: 'numeric' })}. Leave a few reps in the tank — you'll feel strong again quickly.</p></div><div class="row" style="width:100%"><button class="btn sm ghost" data-act="reentryEnd">I feel ready — end it early</button></div></div>` }); }
  const risk = streakAtRisk(s, today), pi = passInfo(s, today);
  if (risk && pi.balance > 0 && !s.dismissed['pass' + risk.d]) out.push({ p: 1.4, html: `<div class="card ret-card warm">${mascotSVG('think', { size: 56 })}<div class="grow"><h3 style="margin-bottom:4px">Keep your streak alive?</h3><p class="small muted">You missed ${DAYS[C.dow(risk.d)]}'s workout. Use a rest-day pass and your streak stays at <b>${risk.kept} days</b>. You have ${pi.balance} of ${PASS_MAX}.</p></div>
    <div class="row wrap" style="gap:8px;width:100%"><button class="btn sm" data-act="usePass" data-d="${risk.d}">🎟️ Use a pass</button><button class="btn sm sec" data-act="passSkip" data-d="${risk.d}">Not this time</button><button class="btn sm ghost" data-act="passInfo">How passes work</button></div></div>` });
  if (pi.earned > (+ret(s).passSeen || 0)) out.push({ p: 2.5, html: `<div class="card ret-card good"><div class="row" style="align-items:center"><span class="ret-ticket" aria-hidden="true">🎟️</span><div class="grow"><h3 style="margin-bottom:4px">You earned a rest-day pass</h3><p class="small muted">${PASS_WEEKS} complete training weeks! If life gets in the way of a planned workout, a pass keeps your streak alive. You have ${pi.balance} of ${PASS_MAX}.</p></div></div><div class="row" style="gap:8px;margin-top:10px"><button class="btn sm" data-act="passSeen">Nice!</button><button class="btn sm ghost" data-act="passInfo">How passes work</button></div></div>` });
  const wir = weekReviewCard(s, today); if (wir) out.push({ p: 2.2, html: wir });
  return out;
}

// ---------- automatic moments on Today (one at a time, never over another sheet, tour or workout) ----------
let momT = null;
export function maybeMoments() {
  clearTimeout(momT);
  momT = setTimeout(() => {
    const s = getState(), today = C.dayKey();
    if (!s.profile || !s.plan || s.active || !s.settings.tourDone || tourOpen() || document.querySelector('.sheet,.wk,.tour')) return;
    if (!/^#?\/?(today)?$/.test(location.hash.replace(/^#/, ''))) return;
    const g = wbPending(s, today);
    if (g && ret(s).wbShown !== g.last) { welcomeBackSheet(); return; }
    const { show, quiet } = nextMilestone(s, today);
    if (quiet.length) mutate(st => { const r = R(st); r.ms = { ...(r.ms || {}) }; quiet.forEach(id => { r.ms[id] = r.ms[id] || 'quiet'; }); });
    if (show) showMilestone(show);
  }, 1300);
}
