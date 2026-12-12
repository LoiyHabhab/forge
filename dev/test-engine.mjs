// Adaptive-engine simulation tests. Run: node dev/test-engine.mjs   (no browser, no deps)
// Simulates 12+ weeks of training & weigh-ins for several profiles and asserts the coaching engine stays sane.
import { generatePlan, weekNumber, isDeload, prescribe, allowed } from '../js/plan.js';
import { buildItems, applyReadiness, logEntry } from '../js/session.js';
import * as E from '../js/engine.js';
import * as C from '../js/calc.js';
import { EX } from '../js/exercises.js';

let fails = 0, checks = 0;
const failMsgs = [];
function ok(cond, msg) { checks++; if (!cond) { fails++; if (failMsgs.length < 60) failMsgs.push(msg); } }
const near = (a, b, eps = 0.011) => Math.abs(a - b) <= eps;
const isBW = ex => ex.equip === 'bodyweight' || !!ex.bw;

// deterministic RNG
function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }

const START = '2026-01-05'; // a Monday

function simulate(cfg) {
  const R = rng(cfg.seed || 7);
  const prof = { name: cfg.name, sex: cfg.sex, age: 32, heightCm: cfg.h, weightKg: cfg.kg, goalKg: cfg.goal, activity: 'light', experience: cfg.exp, equip: cfg.equip || 'gym', barbell: !!cfg.barbell, injuries: [], days: cfg.days, phase: cfg.phase };
  const s = { v: 1, profile: prof, plan: generatePlan(prof, cfg.phase, START), weights: [], measures: [], logs: [], daily: {}, settings: { units: cfg.units || 'kg' }, calAdjust: 0, dismissed: {}, exPrefs: {} };
  const units = s.settings.units;
  // "true" ability per exercise: the app's starter guess is deliberately conservative, so true strength is higher.
  const truth = {};
  const T = id => truth[id] || (truth[id] = { e1: null, growth: cfg.exp === 'beginner' ? 0.03 : 0.01, bwCap: 12 + Math.floor(R() * 3) });
  let trueKg = cfg.kg, tdeeBias = cfg.tdeeBias ?? 1;
  const events = { deloadSessions: 0, stalls: 0, stallFixes: 0, dietBreaks: 0, calAdj: [], gapReturns: [], upgrades: 0, readiness: 0 };
  const series = {}; // id -> [{d, w, adj, allTop, feel, why, sets}]
  const days = (cfg.weeks || 12) * 7;
  for (let i = 0; i < days; i++) {
    const today = C.addDays(START, i), wk = weekNumber(s.plan, today), dow = C.dow(today);
    const missed = (cfg.missWeeks || []).includes(wk);
    // ---- body weight model: true energy balance + daily water noise ----
    const tg = C.stateTargets(s, trueKg, today);
    ok(tg.kcal >= E.kcalFloor(prof), `${cfg.name} ${today}: kcal ${tg.kcal} below floor`);
    ok(Math.abs(s.calAdjust) <= 400, `${cfg.name}: calAdjust out of bounds ${s.calAdjust}`);
    const adapt = cfg.plateauFrom && wk >= cfg.plateauFrom ? cfg.plateauDrop : 0; // metabolic adaptation / under-reporting
    const trueTdee = C.bmr(prof, trueKg) * C.ACTIVITY[prof.activity] * tdeeBias - adapt;
    const eaten = cfg.eatExact === false ? tg.kcal + 150 : tg.kcal;
    trueKg += (eaten - trueTdee) / 7700;
    if (!missed && (dow % 2 === 0 || dow === 6)) { const water = (R() - 0.5) * 1.2; s.weights.push({ d: today, kg: Math.round((trueKg + water) * 10) / 10 }); s.profile.weightKg = s.weights[s.weights.length - 1].kg; }
    // ---- weekly review on Mondays (mirrors the Today card one-tap apply) ----
    if (dow === 0 && i > 0) {
      const rv = E.calorieReview(s, today);
      if (rv) {
        ok(isFinite(rv.rate) && isFinite(rv.pct), `${cfg.name} ${today}: review NaN`);
        if (rv.action === 'adjust' && rv.adj && Math.abs(s.calAdjust + rv.adj) <= 400) { s.calAdjust += rv.adj; events.calAdj.push([wk, rv.adj, rv.status]); }
        if (rv.action === 'dietBreak' && !E.maintActive(s, today)) { s.maint = { from: today, until: C.addDays(today, 13), why: 'break' }; events.dietBreaks++; const m = C.stateTargets(s, trueKg, today); ok(m.kcal === Math.round(m.tdee / 10) * 10 || m.kcal === E.kcalFloor(prof), `${cfg.name}: diet break not at maintenance (${m.kcal} vs ${m.tdee})`); }
        if (rv.status === 'early') ok(rv.adj === 0, `${cfg.name}: adjusted during first 2 weeks`);
        if (rv.status === 'floor') ok(!rv.adj, `${cfg.name}: tried to cut below floor`);
      }
      // scorecard for the week that just ended
      const sc = E.weekScorecard(s, C.addDays(today, -7), today);
      if (sc) {
        ok(sc.adherence >= 0 && sc.adherence <= 1 && isFinite(sc.score), `${cfg.name}: scorecard bad numbers`);
        ok(sc.focus.length >= 1 && sc.focus.length <= 2, `${cfg.name}: scorecard focus count ${sc.focus.length}`);
        const prevWk = weekNumber(s.plan, C.addDays(today, -7));
        if ((cfg.missWeeks || []).includes(prevWk)) ok(sc.done.lift === 0 && sc.focus[0].k === 'train', `${cfg.name}: missed week not flagged in scorecard`);
      }
    }
    // ---- training ----
    const e = s.plan.sched[dow]; if (e.type !== 'lift' || missed) continue;
    // stall check before training (one-tap fix chosen: deload first time, then rep range change)
    for (const it of s.plan.sessions[e.session].items) {
      const rx = prescribe(it, wk, s.plan.phase, prof);
      const st = E.detectStall(s.logs, it.id, { today, prefs: s.exPrefs, rx });
      if (!st) continue;
      events.stalls++;
      const fixes = E.stallFixes(st, rx, { units, prefs: s.exPrefs });
      ok(fixes.length >= 1, 'no stall fixes');
      const n = E.exerciseHistory(s.logs, it.id).length, pf = s.exPrefs[it.id] = s.exPrefs[it.id] || {};
      const fix = pf.fixed ? fixes.find(f => f.kind === 'reps') : fixes.find(f => f.kind === 'deload') || fixes[0];
      if (fix.kind === 'deload') { ok(fix.w < st.topW && fix.w >= st.topW * 0.79, `${cfg.name}: deload fix ${fix.w} vs ${st.topW}`); pf.reset = { w: fix.w, n, why: 'deload' }; }
      if (fix.kind === 'reps') { Object.values(s.plan.sessions).forEach(ss => ss.items.forEach(x => { if (x.id === it.id) x.rx = { lo: fix.lo, hi: fix.hi }; })); if (fix.w) pf.reset = { w: fix.w, n, why: 'reps' }; }
      if (process.env.DBG) console.log(cfg.name, today, it.id, JSON.stringify(st), JSON.stringify(fix), JSON.stringify(rx));
      pf.fixed = (pf.fixed || 0) + 1; events.stallFixes++;
    }
    const items = buildItems(s, e.session, { today, week: wk, units });
    // readiness: occasional bad nights
    if (cfg.badDays && R() < cfg.badDays) {
      const before = items.map(x => ({ n: x.sets.filter(y => !y.warm).length, w: x.base.w, hold: x.base.holdW }));
      const rd = applyReadiness(items, { sleep: 0, sore: 0, energy: 1 }, units, s.exPrefs);
      ok(rd.mode === 'recover', 'readiness mode');
      items.forEach((x, k) => { const ws = x.sets.filter(y => !y.warm); ok(ws.length <= 2, 'recover sets'); if (EX[x.id].kind === 'reps' && !EX[x.id].assist && ws[0]?.w > 0) ok(ws[0].w <= before[k].hold + 0.01, `${cfg.name}: recover load above normal`); });
      events.readiness++;
    }
    const log = { id: (Date.parse(today + 'T18:00:00Z')).toString(36), d: today, type: 'lift', sessionKey: e.session, exercises: [] };
    for (const it of items) {
      const ex = EX[it.id], rx = it.rx, t = T(it.id);
      const ws = it.sets.filter(x => !x.warm), warm = it.sets.filter(x => x.warm);
      // ---- per-session sanity ----
      const w = ws[0]?.w ?? 0;
      ok(isFinite(w) && w >= 0, `${cfg.name} ${it.id}: bad load ${w}`);
      for (let k = 1; k < warm.length; k++) ok(warm[k].w > warm[k - 1].w, `${cfg.name} ${it.id}: warm-ups not increasing`);
      warm.forEach(x => ok(x.w < w, `${cfg.name} ${it.id}: warm-up ${x.w} ≥ working ${w}`));
      if (ex.kind === 'reps' && !isBW(ex) && w > 0) {
        if (ex.equip === 'barbell') ok(E.platesPerSide(w, units) !== null, `${cfg.name}: unbuildable barbell load ${w}`);
        // realistic increments in the display unit
        const disp = units === 'lb' ? w / C.KG_PER_LB : w;
        const grid = units === 'lb' ? 2.5 : ex.equip === 'dumbbell' ? 1 : ex.equip === 'barbell' ? 2.5 : (ex.inc || 2.5);
        ok(Math.abs(disp / grid - Math.round(disp / grid)) < 0.02, `${cfg.name} ${it.id}: load ${disp.toFixed(2)} ${units} not on a ${grid} grid`);
        // warm-ups only when heavy (or first lift)
        if (warm.length && !it.wu?.first) ok(w >= 12, `${cfg.name} ${it.id}: warm-up ramp on a light non-first lift (${w})`);
      }
      // ---- simulated human ----
      if (ex.kind === 'reps' && !isBW(ex) && !ex.assist) {
        if (t.e1 == null) t.e1 = Math.max(w * 1.6, w + 5) * (cfg.strongerThanGuess || 1);
      }
      const eff = ex.assist ? Math.max(5, trueKg - w) : w;
      let feelAll = 'good', allTop = true, minR = 99;
      ws.forEach((st, k) => {
        let r;
        if (ex.kind === 'time') r = rx.secs;
        else if (isBW(ex)) r = Math.min(rx.hi, t.bwCap - k);
        else if (ex.assist) r = Math.min(rx.hi, Math.max(3, 6 + Math.floor((s.logs.length) / 4) - k));
        else { const max = Math.floor(30 * (t.e1 / eff - 1)); r = Math.max(0, Math.min(rx.hi, max - 2 - Math.floor(k / 2))); }
        st.r = r; st.done = true; minR = Math.min(minR, r); if (r < rx.hi) allTop = false;
      });
      warm.forEach(x => { x.done = true; });
      if (ex.kind === 'reps' && !isBW(ex) && !ex.assist) { const slack = Math.floor(30 * (t.e1 / Math.max(eff, 1) - 1)) - (ws[0]?.r || 0); feelAll = minR < rx.lo ? 'hard' : allTop && slack >= 5 ? 'easy' : 'good'; }
      it.feel = ex.kind === 'reps' && !isBW(ex) ? feelAll : null;
      const prev = (series[it.id] || []).slice(-1)[0];
      (series[it.id] = series[it.id] || []).push({ d: today, wk, w, adj: it.adj, allTop, feel: it.feel, up: it.sug.up, note: it.sug.note, reset: !!(s.exPrefs[it.id]?.reset && s.exPrefs[it.id].reset.n === E.exerciseHistory(s.logs, it.id).length), prev });
      if (process.env.DBG2 && it.id === process.env.DBG2 && cfg.units === "lb") console.log(today, wk, JSON.stringify(it.sug), JSON.stringify(it.base), it.adj, ws.map(x => x.w + "x" + x.r).join(" "), it.feel);
      if (it.adj === 'deload') events.deloadSessions++;
      if (it.sug.upgrade) events.upgrades++;
      log.exercises.push(logEntry(it));
      // strength adaptation (stallers stop progressing after a while; returning from a gap = small detraining)
      if (t.e1 != null) { const stalled = cfg.stallAfter && wk >= cfg.stallAfter && cfg.stallIds?.some(x => it.id.includes(x)); t.e1 *= 1 + (stalled ? 0 : t.growth / (cfg.days || 3)); t.growth *= 0.985; }
      if (isBW(ex) && R() < 0.5) t.bwCap++;
    }
    s.logs.push(log);
  }
  return { s, series, events, cfg };
}

function checkSeries(res) {
  const { series, cfg, s } = res; const units = s.settings.units;
  let grew = 0, tracked = 0;
  for (const [id, arr] of Object.entries(series)) {
    const ex = EX[id]; if (ex.kind !== 'reps' || isBW(ex)) continue;
    let ref = null; // previous normal (non-deload, non-readiness) session
    for (let k = 1; k < arr.length; k++) {
      const a = arr[k - 1], b = arr[k]; if (!a.adj) ref = a;
      if (!(a.w > 0 && b.w > 0) || !ref) continue;
      const step = E.loadStep(ex, ref.w, units, s.exPrefs);
      const gap = C.diffDays(b.d, a.d);
      if (ex.assist) { ok(Math.abs(b.w - ref.w) <= 2 * step + 0.01 || gap > 14 || b.reset, `${cfg.name} ${id}: assist jump ${ref.w}→${b.w}`); continue; }
      if (b.adj) { ok(b.w <= ref.w + 0.01, `${cfg.name} ${id} ${b.d}: ${b.adj} session heavier than normal ${ref.w}→${b.w}`); if (b.adj === 'deload' && !a.adj) res.events.deloadChecks = (res.events.deloadChecks || 0) + (b.w < a.w ? 1 : 0); continue; }
      const up = b.w - ref.w;
      // no absurd jumps: at most two steps, and a two-step jump only when it's ≤10%
      ok(up <= 2 * step + 0.01, `${cfg.name} ${id} ${b.d}: jump ${ref.w}→${b.w} (step ${step})`);
      if (up > step + 0.01) ok(up <= 0.1 * ref.w + 0.01, `${cfg.name} ${id} ${b.d}: double jump >10% ${ref.w}→${b.w}`);
      // no collapses: never more than ~25% down in one go (bar the smallest loads, where one step is a lot)
      ok(b.w >= ref.w * 0.74 - 0.01 || ref.w - b.w <= step + 0.01, `${cfg.name} ${id} ${b.d}: drop ${ref.w}→${b.w}`);
      // monotonic with progress: top reps on all sets at a normal session → next normal session not lighter
      if (ref === a && a.allTop && a.feel !== 'hard' && gap <= 14 && !b.reset) ok(b.w >= a.w - 0.01, `${cfg.name} ${id} ${b.d}: lighter after hitting top reps ${a.w}→${b.w}`);
      // re-entry after a long gap is lighter
      if (gap > 14) { ok(b.w <= ref.w * 0.91 + 0.01 || ref.w - b.w >= step - 0.01 || b.w <= E.minLoad(ex, units) || E.lighter(ref.w, 0.12, ex, units) === ref.w, `${cfg.name} ${id}: no ease-back after ${gap}-day gap ${ref.w}→${b.w}`); res.events.gapReturns.push([id, ref.w, b.w, gap]); }
    }
    const norm = arr.filter(x => !x.adj && x.w > 0);
    if (norm.length >= 6 && !ex.assist) { tracked++; if (norm[norm.length - 1].w > norm[0].w) grew++; ok(norm[norm.length - 1].w >= norm[0].w * 0.9, `${cfg.name} ${id}: ended much weaker ${norm[0].w}→${norm[norm.length - 1].w}`); }
  }
  return { grew, tracked };
}

const PROFILES = [
  { name: 'F-beginner-cut-3d (missed wk5)', sex: 'female', kg: 92, h: 165, goal: 70, exp: 'beginner', phase: 'cut', days: 3, missWeeks: [5], seed: 1, badDays: 0.1 },
  { name: 'M-beginner-cut-4d (stalls)', sex: 'male', kg: 112, h: 180, goal: 88, exp: 'beginner', phase: 'cut', days: 4, stallAfter: 5, stallIds: ['press', 'pulldown', 'row'], seed: 2 },
  { name: 'M-intermediate-build-4d barbell', sex: 'male', kg: 78, h: 178, goal: 78, exp: 'intermediate', phase: 'build', days: 4, barbell: true, seed: 3 },
  { name: 'F-intermediate-build-3d dumbbells lb', sex: 'female', kg: 62, h: 168, goal: 62, exp: 'intermediate', phase: 'build', days: 3, equip: 'dumbbells', units: 'lb', seed: 4, badDays: 0.15 },
  { name: 'M-beginner-cut-3d bodyweight', sex: 'male', kg: 98, h: 175, goal: 82, exp: 'beginner', phase: 'cut', days: 3, equip: 'bodyweight', seed: 5 },
  { name: 'F-beginner-cut-3d 3-week break', sex: 'female', kg: 80, h: 160, goal: 65, exp: 'beginner', phase: 'cut', days: 3, missWeeks: [6, 7, 8], seed: 6 },
  { name: 'F-beginner-cut-3d long plateau', sex: 'female', kg: 85, h: 163, goal: 66, exp: 'beginner', phase: 'cut', days: 3, weeks: 16, plateauFrom: 6, plateauDrop: 450, seed: 8 },
  { name: 'F-small-cut-floor', sex: 'female', kg: 58, h: 152, goal: 52, exp: 'beginner', phase: 'cut', days: 2, weeks: 12, plateauFrom: 3, plateauDrop: 300, seed: 9 },
];

const rows = [];
for (const cfg of PROFILES) {
  const res = simulate(cfg), { grew, tracked } = checkSeries(res), ev = res.events, s = res.s;
  const lifts = s.logs.filter(l => l.type === 'lift').length;
  ok(lifts > 0, `${cfg.name}: no workouts`);
  // deloads happen (planned deload in week 6/12 if trained, or a stall-triggered reset)
  const trainedDeloadWeek = [6, 12].some(w => w <= (cfg.weeks || 12) && !(cfg.missWeeks || []).includes(w));
  if (trainedDeloadWeek && cfg.equip !== 'bodyweight') { ok(ev.deloadSessions > 0, `${cfg.name}: no deload sessions`); ok((ev.deloadChecks || 0) > 0, `${cfg.name}: no deload session was actually lighter`); }
  if (cfg.equip !== 'bodyweight' && !cfg.stallAfter && tracked) ok(grew / tracked >= 0.6, `${cfg.name}: only ${grew}/${tracked} lifts progressed`);
  if (cfg.stallAfter) ok(ev.stalls > 0 && ev.stallFixes > 0, `${cfg.name}: stalls not detected`);
  if (cfg.missWeeks?.length >= 3) ok(ev.gapReturns.length > 0, `${cfg.name}: no gap re-entry recorded`);
  if (cfg.plateauFrom && cfg.weeks >= 16) ok(ev.dietBreaks > 0 || ev.calAdj.some(a => a[1] < 0), `${cfg.name}: plateau never handled`);
  if (cfg.name.includes('floor')) ok(s.calAdjust >= -400, 'floor profile adjust');
  rows.push({ profile: cfg.name, workouts: lifts, progressed: `${grew}/${tracked}`, deloadSess: ev.deloadSessions, stalls: ev.stalls, fixes: ev.stallFixes, calAdj: ev.calAdj.map(a => `w${a[0]}:${a[1] > 0 ? '+' : ''}${a[1]}`).join(' ') || '–', dietBreaks: ev.dietBreaks, gapReturns: ev.gapReturns.length, bwUpgrades: ev.upgrades, kgEnd: s.weights.slice(-1)[0]?.kg });
  if (process.argv.includes('-v')) {
    console.log('\n== ' + cfg.name);
    for (const [id, arr] of Object.entries(res.series)) if (EX[id].kind === 'reps' && !isBW(EX[id])) console.log(id.padEnd(24), arr.map(x => x.w + (x.adj ? '*' : '') + (x.allTop ? '^' : '')).join(' '));
  }
}

// ---------- focused unit checks ----------
{
  const lp = EX['leg-press'], db = EX['db-bench-press'], bb = EX['bench-press'], lat = EX['lateral-raise'];
  ok(E.roundLoad(47.3, lp) === 45, 'machine rounds to 5 kg pins');
  ok(E.roundLoad(9.4, db) === 10 && E.roundLoad(9.4, lat) === 9 && E.roundLoad(13.1, db) === 14, 'dumbbell ladder (exercise step <10 kg, 2 kg ≥10)');
  ok(near(E.roundLoad(10, bb, 'lb'), 45 * C.KG_PER_LB), 'barbell min = 45 lb bar');
  ok(E.roundLoad(61, bb) === 60 && E.roundLoad(12, bb) === 20, 'barbell 2.5 kg steps, bar minimum');
  ok(E.roundLoad(2.2, lat) === 2, 'small dumbbells 1 kg');
  ok(E.roundLoad(50, lp, 'kg', { 'leg-press': { inc: 4.5 } }) === 49.5, 'custom pin step 4.5');
  ok(JSON.stringify(E.platesPerSide(60)) === '[20]' && JSON.stringify(E.platesPerSide(72.5)) === '[25,1.25]', 'plate maths kg');
  ok(JSON.stringify(E.platesPerSide(135 * C.KG_PER_LB, 'lb')) === '[45]', 'plate maths lb');
  ok(E.warmupSets(20, lp, { first: false }).length === 0, 'no ramp for a light non-first machine lift');
  ok(E.warmupSets(80, lp, {}).length === 2, 'ramp for heavy machine');
  const ramp = E.warmupSets(100, bb, {}); ok(ramp.length === 4 && ramp[0].w === 20 && ramp.every((x, i) => !i || x.w > ramp[i - 1].w), 'barbell ramp 20 → 85%');
  ok(E.warmupSets(80, lp, { feeler: true }).length === 1, 'feeler set when region already warm');
  ok(E.warmupSets(30, EX['incline-pushup'], { first: true }).length === 0, 'no warm-up for bodyweight');
  ok(E.gapFactor(10) === 1 && E.gapFactor(20) === 0.9 && E.gapFactor(35) === 0.85 && E.gapFactor(70) === 0.8, 'gap factors');
  const rd = E.readiness({ sleep: 2, sore: 2, energy: 2 }); ok(rd.mode === 'normal', 'readiness normal');
  ok(E.readiness({ sleep: 0, sore: 2, energy: 1 }).mode === 'easy', 'readiness easy');
  ok(E.readiness({ sleep: 0, sore: 0, energy: 1 }).mode === 'recover', 'readiness recover');
  ok(E.readiness({ sleep: 1 }) === null, 'readiness incomplete');
  const ra = E.readinessAdjust({ sets: 3, w: 55, holdW: 50, up: true }, 'easy', lp); ok(ra.sets === 2 && ra.w === 50, 'easy: -1 set, no increase');
  const rr = E.readinessAdjust({ sets: 3, w: 50, holdW: 50 }, 'recover', lp); ok(rr.sets === 2 && rr.w === 45, 'recover: 2 sets, -10%');
  // starter estimates stay modest and on-grid
  const p = { sex: 'female', weightKg: 90, experience: 'beginner' };
  const st = E.suggest({ profile: p, logs: [], settings: { units: 'kg' } }, 'leg-press', { sets: 2, lo: 10, hi: 12 });
  ok(st.first && st.w > 0 && st.w <= 0.7 * 90 && st.w % 5 === 0, 'starter leg press ' + st.w);
  // stall on synthetic data
  const mk = (d, w, r) => ({ id: (Date.parse(d)).toString(36), d, type: 'lift', exercises: [{ id: 'leg-press', sets: [{ w, r }, { w, r }, { w, r }] }] });
  const logs = [mk('2026-02-01', 60, 10), mk('2026-02-04', 60, 11), mk('2026-02-08', 62.5, 10), mk('2026-02-11', 62.5, 9), mk('2026-02-15', 62.5, 9), mk('2026-02-18', 60, 10)];
  const stall = E.detectStall(logs, 'leg-press', { today: '2026-02-19' });
  ok(stall && stall.sessions >= 3, 'stall detected');
  ok(!E.detectStall(logs.slice(0, 4), 'leg-press', { today: '2026-02-12' }), 'no stall with little history');
  ok(!E.detectStall(logs, 'leg-press', { today: '2026-04-01' }), 'no stall when exercise inactive');
  const fx = E.stallFixes(stall, { lo: 8, hi: 12, sets: 3 }, { alts: ['hack-squat'] });
  ok(fx.map(f => f.kind).join() === 'deload,reps,swap' && fx[0].w === 55 && fx[1].lo === 12 && fx[1].w < 62.5, 'stall fixes ' + JSON.stringify(fx.map(f => [f.kind, f.w])));
  ok(!E.detectStall(logs, 'leg-press', { today: '2026-02-19', prefs: { 'leg-press': { snooze: 6 } } }), 'stall snoozed');
}

console.table(rows);
if (fails) { console.log(`\n✗ ${fails}/${checks} checks failed:`); failMsgs.forEach(m => console.log('  - ' + m)); process.exit(1); }
console.log(`\n✓ all ${checks} checks passed`);
