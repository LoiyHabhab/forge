// Adaptive coaching engine — pure functions only (no DOM, no state writes) so it runs in the browser AND in node
// (see dev/test-engine.mjs). Loads are always stored in kg; `units` only decides which real-world increments exist.
import { EX } from './exercises.js';
import { e1rm, diffDays, addDays, dayKey, bmi, targets, KG_PER_LB, fmtDate } from './calc.js';

const LB = KG_PER_LB;
const r2 = v => Math.round(v * 100) / 100;
const isBW = ex => ex.equip === 'bodyweight' || !!ex.bw;
export const logTs = l => (l && l.id && /^[0-9a-z]{6,}$/.test(l.id) ? parseInt(l.id, 36) : 0);

// ---------- realistic increments ----------
// Smallest sensible jump for this exercise at this load (kg). A per-exercise override (prefs[id].inc, kg) wins:
// gyms differ (4.5 kg pins, 1.25 kg add-on plates, 2.5 kg dumbbell steps...).
export function loadStep(ex, w = 0, units = 'kg', prefs) {
  const custom = prefs?.[ex.id]?.inc; if (custom > 0) return custom;
  const lb = units === 'lb';
  if (ex.equip === 'barbell') return lb ? 5 * LB : 2.5; // smallest pair of plates
  if (ex.equip === 'dumbbell') return lb ? (w < 15 * LB - 0.01 ? 2.5 * LB : 5 * LB) : (w < 10 - 0.01 ? Math.min(ex.inc || 2, 2) : 2);
  if (ex.equip === 'machine' || ex.equip === 'cable') return lb ? (ex.inc >= 5 ? 10 * LB : 5 * LB) : (ex.inc || 5);
  return lb ? 5 * LB : (ex.inc || 2.5);
}
export const barKg = units => (units === 'lb' ? 45 * LB : 20);
export const minLoad = (ex, units = 'kg', prefs) => (ex.equip === 'barbell' ? barKg(units) : loadStep(ex, 0, units, prefs));
// Round to a load that actually exists on the gym floor (in the user's display unit), returned in kg.
export function roundLoad(w, ex, units = 'kg', prefs, mode = 'near') {
  if (!(w > 0) || !ex) return 0;
  const f = units === 'lb' ? 1 / LB : 1, st = loadStep(ex, w, units, prefs) * f;
  const x = w * f / st;
  const n = mode === 'down' ? Math.floor(x + 0.01) : mode === 'up' ? Math.ceil(x - 0.01) : Math.round(x); // 0.01 absorbs stored-kg rounding
  const v = Math.max(minLoad(ex, units, prefs) * f, n * st);
  return r2(v / f);
}
// ~`frac` lighter using real increments; if no real step lands within ~10% of that, keep the load (the caller cuts
// sets/reps instead) — dropping 15 → 10 kg on a machine is a 33% cut, not a deload.
export function lighter(w, frac, ex, units = 'kg', prefs) {
  if (!(w > 0)) return w;
  if (ex.assist) { const a = roundLoad(w / (1 - frac), ex, units, prefs); return a > w ? a : w; }
  const v = roundLoad(w * (1 - frac), ex, units, prefs);
  return v < w && v >= w * (1 - frac - 0.1) - 0.01 ? v : w;
}
// Barbell plate maths: plates per side (display unit), or null if the load can't be built exactly.
export function platesPerSide(w, units = 'kg') {
  const lb = units === 'lb', disp = lb ? w / LB : w, bar = lb ? 45 : 20;
  let side = (Math.round(disp * 100) / 100 - bar) / 2; if (side < -0.01) return null;
  const plates = lb ? [45, 35, 25, 10, 5, 2.5] : [25, 20, 15, 10, 5, 2.5, 1.25], out = [];
  for (const p of plates) while (side >= p - 1e-6) { out.push(p); side -= p; }
  return side > 0.05 ? null : out;
}

// ---------- warm-up ramps ----------
// Only for loaded compound lifts heavy enough to need it. `first`: first lift of the day (always gets at least one
// light set); `feeler`: this body region is already warm, so a single ~70% set is enough.
const HEAVY = { barbell: 40, machine: 30, cable: 30, dumbbell: 12 };
export function warmupSets(w, ex, { units = 'kg', prefs, first = false, feeler = false } = {}) {
  if (!ex || ex.kind !== 'reps' || ex.assist || isBW(ex) || !(w > 0)) return [];
  const heavy = w >= (HEAVY[ex.equip] || 999), st = loadStep(ex, w, units, prefs);
  let plan;
  if (ex.equip === 'barbell') {
    const bar = barKg(units);
    if (w < bar * 1.4) plan = first ? [[bar, 10]] : [];
    else if (feeler) plan = [[0.7, 5]];
    else plan = [[bar, 10], [0.5, 8], [0.7, 5]].concat(w >= 60 ? [[0.85, 3]] : []);
  } else if (heavy) plan = feeler ? [[0.7, 5]] : [[0.5, 10], [0.75, 5]];
  else plan = first && w >= st * 3 ? [[0.5, 8]] : [];
  const out = []; let prev = 0;
  for (const [k, r] of plan) {
    const ww = k > 1 ? k : roundLoad(w * k, ex, units, prefs, 'down');
    if (ww < w - 1e-6 && ww > prev + 1e-6) { out.push({ w: ww, r }); prev = ww; }
  }
  return out;
}

// ---------- history helpers ----------
// Per-session history of one exercise, oldest → newest. best = session-best e1RM (or reps/secs for bodyweight).
export function exerciseHistory(logs, id) {
  const ex = EX[id], out = [];
  (logs || []).forEach(l => (l.exercises || []).forEach(e => {
    if (e.id !== id) return;
    const work = (e.sets || []).filter(s => !s.warm && s.r > 0); if (!work.length) return;
    const loaded = ex && ex.kind === 'reps' && !isBW(ex) && !ex.assist;
    const topW = ex?.assist ? Math.min(...work.map(s => s.w || 0)) : Math.max(...work.map(s => s.w || 0));
    const best = loaded ? Math.max(...work.map(s => e1rm(s.w || 0, s.r))) : ex?.assist ? -topW + Math.max(...work.map(s => s.r)) / 100 : Math.max(...work.map(s => s.r));
    out.push({ d: l.d, ts: logTs(l), work, topW, best, feel: e.feel || null, adj: e.adj || null, planW: e.planW, note: e.note || '' });
  }));
  return out.sort((a, b) => a.d.localeCompare(b.d) || a.ts - b.ts);
}
export const gapFactor = days => (days >= 56 ? 0.8 : days >= 28 ? 0.85 : days > 14 ? 0.9 : 1);

// ---------- load suggestion ----------
// ctx: { today, units, deload, prefs }. Returns { w, note, first?, up?, down?, hold?, why, holdW, upgrade? }.
export function suggest(state, id, rx, ctx = {}) {
  const ex = EX[id], p = state.profile || {};
  const units = ctx.units || state.settings?.units || 'kg', today = ctx.today || dayKey(), prefs = ctx.prefs || state.exPrefs || {};
  if (!ex || ex.kind !== 'reps') return { w: 0, note: '' };
  const hist = exerciseHistory(state.logs, id);
  if (isBW(ex)) return bwSuggest(ex, hist, rx, p);
  const pf = prefs[id] || {};
  const out = core();
  // deload week: same reps, ~10% lighter. Logged as `adj` so it never drags the next baseline down.
  if (ctx.deload && out.w > 0 && !out.first) {
    const base = out.holdW ?? out.w, dw = lighter(base, 0.1, ex, units, prefs);
    return { ...out, w: dw, holdW: base, up: false, adj: 'deload', note: dw !== base ? 'Deload week — about 10% lighter and one set fewer. Smooth, perfect reps; you\'ll come back stronger.' : 'Deload week — same weight, one set fewer. Smooth, perfect reps; you\'ll come back stronger.' };
  }
  return out;

  function core() {
    if (pf.reset && pf.reset.n === hist.length) {
      const w = roundLoad(pf.reset.w, ex, units, prefs);
      return { w, holdW: w, why: 'reset', note: pf.reset.why === 'reps' ? 'New rep range — fresh weight to match. Own every rep.' : pf.reset.why === 'swap' ? 'Fresh start on this variation.' : 'Reset ~10% lighter to break the plateau — build back up from here.' };
    }
    if (!hist.length) return starter(ex, p, units, prefs);
    const last = hist[hist.length - 1];
    const ref = [...hist].reverse().find(h => !h.adj) || null; // ignore intentionally-light sessions for progression
    const gap = diffDays(today, last.d);
    if (!ref) { const w = roundLoad(last.planW || last.topW, ex, units, prefs); return { w, holdW: w, note: 'Back to your normal working weight.' }; }
    const prev = hist.filter(h => !h.adj && h !== ref).pop() || null;
    let res = ex.assist ? assistDecision(ex, ref, prev, rx, units, prefs) : decision(ex, ref, prev, rx, units, prefs);
    if (gap > 14) {
      const f = gapFactor(gap), base = ref.topW; // after a long break, start from the last weight actually lifted
      const w = lighter(base, 1 - f, ex, units, prefs);
      const eased = ex.assist ? w > base : w < base;
      res = { w, holdW: w, down: eased, why: 'gap', note: `It's been ${Math.round(gap / 7)} weeks since you last did this — easing back in ${eased ? 'at about ' + Math.round((ex.assist ? base / w : w / base) * 100) + '% of your last weight' : 'at the same weight, stopping each set 3 reps short'}. You'll be back to full strength within a couple of sessions.` };
    }
    return res;
  }
}
function starter(ex, p, units, prefs) {
  const kg = p.weightKg || 70;
  if (ex.assist) {
    const w = roundLoad(kg * Math.min(0.85, ex.start + (p.sex === 'female' ? 0.1 : 0) + (p.experience === 'beginner' ? 0.1 : 0)), ex, units, prefs);
    return { w, holdW: w, first: true, note: 'Starter assistance — more weight = more help. Pick an amount where the last rep still feels easy, adjust freely.' };
  }
  const raw = ex.start * kg * (p.sex === 'female' ? 0.7 : 1) * (p.experience === 'beginner' ? 0.85 : 1);
  const w = roundLoad(Math.max(raw, minLoad(ex, units, prefs)), ex, units, prefs, 'down');
  return { w, holdW: w, first: true, note: 'Starter estimate — pick a weight where the last rep still feels easy (4+ reps left). Adjust up or down freely; I\'ll learn from what you log.' };
}
const atTop = (h, rx, w) => { const s = h.work.filter(x => (x.w || 0) >= w - 0.01); return s.length >= rx.sets && s.every(x => x.r >= rx.hi); };
function decision(ex, ref, prev, rx, units, prefs) {
  const w = ref.topW, step = loadStep(ex, w, units, prefs), min = minLoad(ex, units, prefs);
  const work = ref.work.filter(s => (s.w || 0) >= w - 0.01), reps = work.map(s => s.r);
  const allTop = atTop(ref, rx, w), anyLow = ref.work.some(s => s.r < rx.lo);
  const hold = (note, extra) => ({ w, holdW: w, hold: true, note, ...extra });
  const upTo = (n, note) => { const nw = roundLoad(w + n * step, ex, units, prefs); return { w: nw, holdW: w, up: true, note }; };
  const stepDn = loadStep(ex, w - 0.02, units, prefs);
  if (ref.feel === 'hard' && !allTop) {
    const nw = roundLoad(w - stepDn, ex, units, prefs, 'down');
    return nw < w && nw >= min ? { w: nw, holdW: nw, down: true, note: 'You said it felt hard — dropping one step so form stays crisp.' } : hold('You said it felt hard — same weight, focus on clean reps.');
  }
  const rel = step / Math.max(w, 1e-6);
  if (allTop) {
    const prevTop = prev && prev.topW >= w - 0.01 && atTop(prev, rx, w);
    if (rel > 0.2 && !prevTop && ref.feel !== 'easy') return hold(`Top reps hit! The next jump (+${units === 'lb' ? Math.round(step / KG_PER_LB * 10) / 10 + ' lb' : r2(step) + ' kg'}) is big for this weight, so one more session here first — make every rep look the same.`, { ready: true });
    if (ref.feel === 'easy' && prevTop && prev.feel === 'easy' && 2 * step <= 0.1 * w) return upTo(2, 'Top reps two sessions running and it felt easy — jumping two steps.');
    return upTo(1, 'You hit the top of the rep range on every set — time to go heavier!');
  }
  if (ref.feel === 'easy' && reps.length && reps.every(r => r >= rx.lo) && reps.reduce((a, b) => a + b, 0) / reps.length >= (rx.lo + rx.hi) / 2 && rel <= 0.2) return upTo(1, 'You said it felt easy — nudging the weight up.');
  if (anyLow && prev && prev.work.some(s => s.r < rx.lo) && prev.topW >= w - 0.01) {
    const nw = roundLoad(w - stepDn, ex, units, prefs, 'down');
    if (nw < w && nw >= min) return { w: nw, holdW: nw, down: true, note: 'Two tough sessions in a row at this weight — a small drop will rebuild momentum.' };
  }
  return hold('Same weight — beat last time\'s reps (' + reps.join(', ') + ').');
}
function assistDecision(ex, ref, prev, rx, units, prefs) {
  const w = ref.topW, step = loadStep(ex, w, units, prefs), work = ref.work;
  const allTop = work.length >= rx.sets && work.every(s => s.r >= rx.hi);
  if (ref.feel === 'hard' && !allTop) { const nw = roundLoad(w + step, ex, units, prefs); return { w: nw, holdW: nw, note: 'You said it felt hard — adding a little assistance so form stays crisp.' }; }
  if (allTop || (ref.feel === 'easy' && work.every(s => s.r >= rx.lo))) {
    const nw = Math.max(0, w - step < step / 2 ? 0 : roundLoad(w - step, ex, units, prefs, 'down'));
    return { w: nw, holdW: w, up: true, note: nw === 0 ? 'Ready to try it unassisted — or keep the lightest assistance.' : allTop ? 'You hit the top of the rep range on every set — use a little less assistance!' : 'You said it felt easy — taking away a little assistance.' };
  }
  return { w, holdW: w, hold: true, note: 'Same assistance — beat last time\'s reps (' + work.map(s => s.r).join(', ') + ').' };
}
// Bodyweight: reps first, then a harder variation.
// A list = candidates in order; the first one the user's equipment and joints allow is offered (workout.js re-checks allowed()).
export const BW_NEXT = { 'incline-pushup': ['knee-pushup', 'pushup'], 'glute-bridge': ['hip-thrust', 'single-leg-glute-bridge'], 'standing-calf-raise': 'seated-calf-raise', 'back-extension': null,
  // home ladders: wall → incline → knee → full push-up; chair → squat → split squat → reverse lunge; bridge → single-leg
  'wall-pushup': 'incline-pushup', 'knee-pushup': 'pushup', 'chair-squat': 'bodyweight-squat', 'bodyweight-squat': 'bw-split-squat', 'bw-split-squat': 'bw-reverse-lunge',
  'reverse-crunch': 'lying-leg-raise', 'dead-bug': null };
const EQ_HOME = { gym: null, dumbbells: ['dumbbell', 'bodyweight'], bodyweight: ['bodyweight'] };
export function bwNext(id, p = {}) {
  const eq = EQ_HOME[p.equip || 'gym'], inj = p.injuries || [];
  return [].concat(BW_NEXT[id] || []).find(x => EX[x] && (!eq || eq.includes(EX[x].equip)) && !inj.some(t => EX[x].avoid.includes(t))) || null;
}
function bwSuggest(ex, hist, rx, p) {
  if (!hist.length) return { w: 0, note: 'Bodyweight' };
  const top = h => h.work.length >= rx.sets && h.work.every(s => s.r >= rx.hi);
  const n = hist.length, mastered = n >= 2 && top(hist[n - 1]) && top(hist[n - 2]);
  const last = hist[n - 1].work.map(s => s.r), next = mastered ? bwNext(ex.id, p) : null;
  if (next) return { w: 0, mastered: true, upgrade: next, note: `Top reps two sessions running — you're ready for ${EX[next].name}.` };
  if (mastered) return { w: 0, mastered: true, note: 'Mastered! Slow the lowering to 3–4 seconds, add a 2-second pause, or add 2 reps per set.' };
  return { w: 0, note: 'Bodyweight — beat last time (' + last.join(', ') + ').' };
}

// ---------- plateau / stall detection ----------
// Stalled = no new session-best e1RM in the last 3 normal sessions (needs ≥5 sessions, still active in last 3 weeks).
export function detectStall(logs, id, { today = dayKey(), prefs, rx } = {}) {
  const ex = EX[id]; if (!ex || ex.kind !== 'reps' || ex.assist) return null;
  const all = exerciseHistory(logs, id), hist = all.filter(h => !h.adj);
  if (hist.length < 5 || diffDays(today, all[all.length - 1].d) > 21) return null;
  const pf = prefs?.[id] || {};
  if (pf.snooze != null && all.length < pf.snooze + 3) return null;
  if (pf.reset && all.length < pf.reset.n + 4) return null;
  const recent = hist.slice(-3), before = hist.slice(0, -3);
  const peak = Math.max(...before.map(h => h.best)), recentBest = Math.max(...recent.map(h => h.best));
  if (recentBest > peak * 1.005) return null;
  // lifting heavier than ever (reps naturally dip after a jump) or capped by the rep target = progressing, not stalled
  if (Math.max(...recent.map(h => h.topW)) > Math.max(...before.map(h => h.topW)) + 0.01 && !isBW(ex)) return null;
  if (rx && recent.some(h => atTop(h, rx, h.topW))) return null;
  if (diffDays(recent[2].d, recent[0].d) < 6) return null; // 3 sessions crammed into a few days isn't a plateau
  let n = 0; for (let i = hist.length - 1; i >= 0 && hist[i].best <= peak * 1.005; i--) n++;
  return { id, sessions: n, topW: recent[recent.length - 1].topW, best: peak, bw: isBW(ex), since: recent[0].d };
}
// Concrete fixes for a stall. Returns the numbers; insights.js applies them to state.
export function stallFixes(stall, rx, { units = 'kg', prefs, alts = [] } = {}) {
  const ex = EX[stall.id], out = [];
  if (!stall.bw) {
    const dw = lighter(stall.topW, 0.1, ex, units, prefs);
    if (dw < stall.topW) out.push({ kind: 'deload', w: dw, label: 'Deload 10%', why: 'Drop ~10% and build back up — usually beats the old best within 2–3 weeks.' });
    const toHigh = rx.hi <= 12, heavy = rx.strength || (stall.role === 'c' && rx.lo <= 8);
    const lo = toHigh ? 12 : heavy ? 6 : 8, hi = toHigh ? 15 : heavy ? 8 : 10;
    const w = roundLoad(stall.topW * (1 + rx.hi / 30) / (1 + hi / 30), ex, units, prefs, 'down');
    out.push({ kind: 'reps', lo, hi, w, label: `Switch to ${lo}–${hi} reps`, why: toHigh ? 'Lighter weight, more reps: a new stimulus that\'s easy on the joints.' : 'Heavier weight, fewer reps: a new stimulus for strength.' });
  } else out.push({ kind: 'reps', lo: rx.hi, hi: rx.hi + 4, w: 0, label: `Aim for ${rx.hi}–${rx.hi + 4} reps`, why: 'Extend the rep target and slow the lowering to 3 seconds.' });
  if (alts[0]) out.push({ kind: 'swap', to: alts[0], label: `Swap to ${EX[alts[0]].name}`, why: 'A similar movement with a slightly different angle restarts progress.' });
  return out;
}

// ---------- readiness check-in ----------
// sleep / sore / energy: 0 = poor, 1 = ok, 2 = good ("sore": 0 = very sore, 2 = not sore).
export function readiness(r) {
  if (!r || [r.sleep, r.sore, r.energy].some(v => v == null)) return null;
  const score = r.sleep + r.sore + r.energy, zeros = [r.sleep, r.sore, r.energy].filter(v => v === 0).length;
  const mode = score <= 1 || zeros >= 2 ? 'recover' : zeros === 1 || score <= 2 ? 'easy' : 'normal';
  const why = [];
  if (r.sleep === 0) why.push('short or poor sleep slows recovery and reaction time');
  if (r.sore === 0) why.push('very sore muscles need a lighter day');
  if (r.energy === 0) why.push('low energy');
  const changes = mode === 'recover' ? ['2 sets per exercise', 'Weights about 10% lighter', 'Stop every set with 3–4 reps left'] : mode === 'easy' ? ['One fewer set on bigger exercises', 'No weight increases today', 'Stop sets with 2–3 reps left'] : [];
  const title = mode === 'recover' ? 'Recovery session' : mode === 'easy' ? 'Lighter session' : score >= 5 ? 'Primed — train as planned' : 'Good to go';
  const msg = mode === 'normal' ? (score >= 5 ? 'You\'re well recovered. Follow the plan and chase those rep targets.' : 'Normal session. Warm up well and follow the plan.')
    : `Adjusted because ${why.join(' and ') || 'you\'re not fully recovered'}. Showing up on a rough day still counts — this keeps progress going without digging a hole.`;
  return { mode, score, title, msg, changes, sore: r.sore === 0 };
}
// Adjust one exercise's working sets/load from its planned base for a readiness mode.
export function readinessAdjust(base, mode, ex, units = 'kg', prefs) {
  let { sets, w } = base;
  if (mode === 'easy') { if (sets >= 3) sets -= 1; if (base.up && base.holdW != null) w = base.holdW; }
  else if (mode === 'recover') {
    sets = Math.min(sets, 2);
    if (w > 0 && !isBW(ex) && ex.kind === 'reps') w = lighter(base.holdW ?? w, 0.1, ex, units, prefs);
  }
  return { sets, w };
}

// ---------- weight trend & calorie feedback ----------
export function trendSeries(weights) {
  const s = [...(weights || [])].sort((a, b) => a.d.localeCompare(b.d)); const out = []; let t = null, pd = null;
  s.forEach(x => {
    // EMA with ~10% smoothing per day (gaps count as several days), so one salty dinner barely moves the trend
    if (t == null) t = x.kg; else { const k = 1 - Math.pow(0.9, Math.max(1, diffDays(x.d, pd))); t = t + k * (x.kg - t); }
    pd = x.d; out.push({ d: x.d, kg: x.kg, trend: t });
  });
  return out;
}
// least-squares slope (kg/week) of raw weigh-ins in (end-days, end]
export function slopePerWeek(weights, end, days = 14) {
  const from = addDays(end, -days), pts = (weights || []).filter(w => w.d > from && w.d <= end);
  if (pts.length < 4 || diffDays(pts[pts.length - 1].d, pts[0].d) < days * 0.55) return null;
  const xs = pts.map(w => diffDays(w.d, from)), ys = pts.map(w => w.kg), n = pts.length;
  const mx = xs.reduce((a, b) => a + b) / n, my = ys.reduce((a, b) => a + b) / n;
  let num = 0, den = 0; xs.forEach((x, i) => { num += (x - mx) * (ys[i] - my); den += (x - mx) ** 2; });
  return den ? num / den * 7 : null;
}
export const kcalFloor = p => (p.sex === 'male' ? 1500 : 1200);
export const maintActive = (s, today = dayKey()) => !!(s.maint && s.maint.until >= today);
export const effPhase = (s, today = dayKey()) => (maintActive(s, today) ? 'maint' : s.plan?.phase || 'cut');

// Returns { rate, pct, status, msg, adj, trend, action, expected, noise, weeks } or null if there isn't enough data.
// status: early | good | watch | slow | fast | maint | floor;  action: adjust | dietBreak | steps | null
export function calorieReview(state, today = dayKey()) {
  const p = state.profile, ws = (state.weights || []).filter(w => w.d <= today); if (!p || !state.plan) return null;
  const ts = trendSeries(ws); if (ts.length < 4) return null;
  const now = ts[ts.length - 1], trend = now.trend, phase = effPhase(state, today);
  const rate = slopePerWeek(ws, today, 14); if (rate == null) return null;
  const pct = rate / trend * 100;
  const tg = targets(p, trend, phase === 'maint' ? 'maint' : phase, state.calAdjust || 0);
  const noise = Math.abs(now.kg - trend) / trend > 0.01;
  const noiseMsg = noise ? (now.kg > trend ? ' Today\'s weigh-in is above your trend — likely water (salt, carbs, a hard workout' + (p.sex === 'female' ? ', or your cycle' : '') + '), not fat.' : ' Today\'s weigh-in is below trend — likely water; the trend is what counts.') : '';
  // judge only from the start of this phase (or the end of the last diet break — regained water would look like gain)
  const phaseStart = [state.plan.start || ws[0].d, state.maint && state.maint.until < today ? state.maint.until : null].filter(Boolean).sort().pop();
  const weeksIn = Math.max(0, diffDays(today, phaseStart) / 7);
  const base = { rate, pct, trend, noise, adj: 0, action: null, expected: phase === 'cut' ? -tg.ratePerWeekKg : 0, weeks: 0 };
  if (phase === 'maint') return { ...base, status: 'maint', msg: `Diet break until ${fmtDate(state.maint.until)}: eat at maintenance. A 0.5–1 kg bump from water and glycogen is normal and fades when the cut resumes.${noiseMsg}` };
  if (weeksIn < 2) return { ...base, status: 'early', msg: (phase === 'cut' ? 'The first two weeks include a quick water/glycogen drop, so I won\'t change calories yet. Keep weighing in most mornings.' : 'Give it two weeks of weigh-ins before I judge the gain rate.') + noiseMsg };
  const prevRates = [7, 14].map(k => slopePerWeek(ws, addDays(today, -k), 14));
  if (phase === 'cut') {
    const isSlow = r => r != null && r / trend * 100 > -0.15;
    const goalNear = p.goalKg && trend - p.goalKg < 1;
    if (pct < -1.1) return { ...base, status: 'fast', adj: 120, action: 'adjust', msg: `Losing ${Math.abs(pct).toFixed(1)}% of body weight per week — faster than the safe ~0.5–1%. Add ~120 kcal/day to protect muscle, energy and mood.${noiseMsg}` };
    if (!isSlow(rate)) return { ...base, status: 'good', msg: `On track — a steady, sustainable rate.${noiseMsg}` };
    const weeks = 1 + (isSlow(prevRates[0]) ? 1 + (isSlow(prevRates[1]) ? 1 : 0) : 0);
    if (goalNear) return { ...base, weeks, status: 'good', msg: 'You\'re within 1 kg of your goal — a slower finish is normal. Keep going.' + noiseMsg };
    if (weeks < 2) return { ...base, weeks, status: 'watch', msg: `Flat week — often just water. If the trend is still flat next week, I'll suggest a change.${noiseMsg}` };
    const floor = kcalFloor(p), longCut = weeksIn >= 10;
    if (longCut && (weeks >= 3 || (state.calAdjust || 0) <= -100)) return { ...base, weeks, status: 'slow', action: 'dietBreak', msg: `${weeks} flat weeks after ${Math.round(weeksIn)} weeks of dieting. Rather than cutting deeper, take a 2-week diet break at maintenance: it restores energy, training performance and adherence, then the cut resumes.${noiseMsg}` };
    if (tg.kcal - 100 < floor + 1) return { ...base, weeks, status: 'floor', action: 'steps', msg: `Your calories are already at the safe minimum (${floor} kcal), so I won't lower them. Add ~2,000 daily steps instead, and double-check portion sizes and drinks.${noiseMsg}` };
    return { ...base, weeks, status: 'slow', adj: -100, action: 'adjust', msg: `Trend flat for ${weeks} weeks. Trim ~100 kcal/day (or add ~1,500 daily steps).${noiseMsg}` };
  }
  if (pct < 0.05) return { ...base, status: 'slow', adj: 120, action: 'adjust', msg: `Weight isn't rising. Add ~120 kcal/day to fuel muscle growth.${noiseMsg}` };
  if (pct > 0.5) return { ...base, status: 'fast', adj: -120, action: 'adjust', msg: `Gaining quickly — trim ~120 kcal/day to limit fat gain.${noiseMsg}` };
  return { ...base, status: 'good', msg: `Lean-gain pace looks right (aim ~0.25–0.5% per week).${noiseMsg}` };
}
// Weeks dieting without a break → proactive diet-break tip.
export function longCutTip(state, today = dayKey()) {
  if (effPhase(state, today) !== 'cut') return null;
  const since = state.maint?.until && state.maint.until > state.plan.start ? state.maint.until : state.plan.start;
  const wks = diffDays(today, since) / 7;
  return wks >= 12 ? Math.floor(wks) : null;
}

// ---------- phase transition ----------
export function phaseSuggestion(state, today = dayKey()) {
  const p = state.profile, ts = trendSeries(state.weights || []);
  if (!p || !state.plan || ts.length < 4) return null;
  const tr = ts[ts.length - 1].trend, b = bmi(tr, p.heightCm);
  if (state.plan.phase === 'cut') {
    if (p.goalKg && tr <= p.goalKg + 0.3) return { kind: 'goal', trend: tr };
    if (b < 20.5) return { kind: 'lean', trend: tr };
  }
  return null;
}

// ---------- weekly scorecard ----------
export function weekScorecard(state, monday, today = dayKey()) {
  const p = state.profile, plan = state.plan; if (!p || !plan) return null;
  const end = addDays(monday, 6), last = end < today ? end : today;
  const inPlan = k => k >= plan.start && k <= last;
  let plLift = 0, plCardio = 0;
  for (let i = 0; i < 7; i++) { const k = addDays(monday, i), e = plan.sched[i]; if (!inPlan(k)) continue; if (e.type === 'lift') plLift++; else if (e.type === 'cardio') plCardio++; }
  const ls = (state.logs || []).filter(l => l.d >= monday && l.d <= end);
  const doneLift = ls.filter(l => l.type === 'lift').length, doneCardio = ls.filter(l => l.type === 'cardio').length;
  // per-lift progress: best e1RM this week vs best before this week
  const lifts = [];
  const ids = [...new Set(ls.flatMap(l => (l.exercises || []).map(e => e.id)))];
  ids.forEach(id => {
    const ex = EX[id]; if (!ex || ex.kind !== 'reps' || ex.assist) return;
    const h = exerciseHistory(state.logs, id), cur = h.filter(x => x.d >= monday && x.d <= end), before = h.filter(x => x.d < monday);
    if (!cur.length) return;
    const now = Math.max(...cur.map(x => x.best)), was = before.length ? Math.max(...before.map(x => x.best)) : null;
    lifts.push({ id, name: ex.name, bw: isBW(ex), now, was, delta: was ? (now - was) / was : null, pr: was != null && now > was * 1.005, adj: cur.every(x => x.adj) });
  });
  lifts.sort((a, b) => (b.delta ?? -1) - (a.delta ?? -1));
  // weight
  const ts = trendSeries((state.weights || []).filter(w => w.d <= end));
  const at = k => { let r = null; ts.forEach(x => { if (x.d <= k) r = x; }); return r; };
  const w0 = at(addDays(monday, -1)), w1 = at(end);
  const wIns = (state.weights || []).filter(w => w.d >= monday && w.d <= end).length;
  const phase = effPhase(state, last);
  const tg = targets(p, w1?.trend || p.weightKg, phase, state.calAdjust || 0);
  const wDelta = w0 && w1 && w1.d > w0.d ? w1.trend - w0.trend : null;
  const expected = phase === 'cut' ? -tg.ratePerWeekKg : phase === 'build' ? (w1?.trend || p.weightKg) * 0.0035 : 0;
  let wVerdict = null;
  if (wDelta != null) {
    const loss = -wDelta, T = tg.ratePerWeekKg || 0.4;
    wVerdict = phase === 'cut' ? (loss < 0.3 * T ? 'slow' : loss > 2.2 * T ? 'fast' : 'good') : phase === 'build' ? (wDelta < 0 ? 'slow' : wDelta > expected * 2.5 ? 'fast' : 'good') : Math.abs(wDelta) < 0.6 ? 'good' : 'off';
  }
  // nutrition/steps logging
  const days = [...Array(7)].map((_, i) => state.daily?.[addDays(monday, i)]).filter(Boolean);
  const prot = days.filter(d => d.protein > 0), protHit = prot.filter(d => d.protein >= tg.protein * 0.9).length;
  const steps = days.filter(d => d.steps > 0), stepAvg = steps.length ? Math.round(steps.reduce((a, d) => a + d.steps, 0) / steps.length) : null;
  // adherence streak: consecutive weeks (ending this one) with ≥ planned-1 lift sessions
  let streak = 0;
  for (let w = 0; w < 52; w++) {
    const m = addDays(monday, -7 * w), e = addDays(m, 6); if (e < plan.start) break;
    let pl = 0; for (let i = 0; i < 7; i++) { const k = addDays(m, i); if (k >= plan.start && k <= (e < today ? e : today) && plan.sched[i].type === 'lift') pl++; }
    const dn = (state.logs || []).filter(l => l.d >= m && l.d <= e && l.type === 'lift').length;
    if (pl && dn >= Math.max(1, pl - 1)) streak++; else if (w === 0 && e >= today) continue; else break;
  }
  const adherence = plLift + plCardio ? Math.min(1, (Math.min(doneLift, plLift) + Math.min(doneCardio, plCardio) * 0.5) / (plLift + plCardio * 0.5)) : 1;
  // focus points (max 2, most important first)
  const focus = [];
  if (plLift && doneLift < plLift) focus.push({ k: 'train', t: doneLift === 0 ? 'Get one workout in — even a short one restarts the habit. Pick a fixed time and treat it like an appointment.' : `${plLift - doneLift} planned workout${plLift - doneLift > 1 ? 's' : ''} missed. Book them in your calendar like appointments — consistency beats perfection.` });
  if (wVerdict === 'slow' && phase === 'cut') focus.push({ k: 'weight', t: 'Weight trend is flat. Log your food honestly for 3 days — drinks, oils and weekend snacks hide calories.' });
  if (wVerdict === 'fast' && phase === 'cut') focus.push({ k: 'weight', t: 'Losing faster than planned. Eat at least your calorie target — fast loss costs muscle and energy.' });
  if (wIns < 3) focus.push({ k: 'weigh', t: `Only ${wIns} weigh-in${wIns === 1 ? '' : 's'} this week. Weigh 3+ mornings a week so I can tune your calories accurately.` });
  if (prot.length >= 3 && protHit < prot.length * 0.6) focus.push({ k: 'protein', t: `Protein hit on ${protHit}/${prot.length} days. Add an easy protein source to breakfast (Greek yogurt, eggs, a shake) to reach ${tg.protein} g.` });
  if (stepAvg != null && stepAvg < tg.steps * 0.7) focus.push({ k: 'steps', t: `Averaging ${stepAvg.toLocaleString()} steps. A 15-minute walk after one meal adds ~2,000.` });
  if (!focus.length) focus.push({ k: 'great', t: lifts.some(l => l.pr) ? 'Everything is on track and you set records. Same routine next week — try to beat one rep on each lift.' : 'Solid week. Next week, try to add one rep or one small weight step to each main lift.' });
  const score = Math.round(100 * (0.6 * adherence + 0.2 * Math.min(1, wIns / 3) + 0.2 * (wVerdict === 'good' ? 1 : wVerdict == null ? 0.5 : 0.3)));
  return { monday, end, complete: end < today, planned: { lift: plLift, cardio: plCardio }, done: { lift: doneLift, cardio: doneCardio }, adherence, lifts, weight: { start: w0?.trend ?? null, end: w1?.trend ?? null, delta: wDelta, expected, verdict: wVerdict, weighIns: wIns }, protein: { logged: prot.length, hit: protHit, target: tg.protein }, steps: { avg: stepAvg, target: tg.steps }, streak, focus: focus.slice(0, 2), score, phase };
}
