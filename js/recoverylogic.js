// Recovery scoring: pure functions (no DOM, no state access) so they run in node tests (dev/test-recovery.mjs).
// Input is plain data: s.daily rows ({sleepMin, bed, deepMin, ..., rhr, hrLow, hrv}), s.logs and s.readiness.
// Philosophy: compare each signal with the user's OWN recent baseline, need enough data before judging,
// show gaps instead of guessing, and only ever recommend backing off — never training harder.
import { addDays, diffDays } from './calc.js';
import { readiness } from './engine.js';

// plausible ranges; anything outside is treated as a bad reading and ignored
export const LIM = { sleepMin: [60, 960], rhr: [30, 120], hrLow: [25, 120], hrv: [5, 300], bodyFat: [3, 70] };
export const BASE_DAYS = 28, MIN_BASE = 5, RECENT_DAYS = 3;

const num = v => (v !== null && v !== '' && v !== undefined && Number.isFinite(+v) ? +v : null);
export const median = a => { if (!a.length) return null; const x = [...a].sort((p, q) => p - q), m = x.length >> 1; return x.length % 2 ? x[m] : (x[m - 1] + x[m]) / 2; };
export const mean = a => (a.length ? a.reduce((t, v) => t + v, 0) / a.length : null);
export const sd = a => { if (a.length < 2) return 0; const m = mean(a); return Math.sqrt(a.reduce((t, v) => t + (v - m) ** 2, 0) / (a.length - 1)); };
const andList = a => (a.length <= 1 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1]);
const r0 = v => Math.round(v), r1 = v => Math.round(v * 10) / 10;
export const hm = mins => { const m = Math.round(mins); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} min`; };
export const hShort = mins => { const m = Math.round(mins); return `${Math.floor(m / 60)}h${String(m % 60).padStart(2, '0')}`; };

/** Valid values of daily[*][key] for days from..to (inclusive), ascending: [{d, v}]. */
export function series(daily, key, from, to) {
  const [lo, hi] = LIM[key] || [-Infinity, Infinity], out = [];
  for (let d = from; d <= to; d = addDays(d, 1)) { const v = num(daily?.[d]?.[key]); if (v != null && v >= lo && v <= hi) out.push({ d, v }); }
  return out;
}

// ---------- sleep ----------
export function sleepSignal(daily, today) {
  const wk = series(daily, 'sleepMin', addDays(today, -6), today), base = series(daily, 'sleepMin', addDays(today, -6 - BASE_DAYS), addDays(today, -7));
  const last = wk.find(x => x.d === today) || null; // night that ended this morning
  const avg = wk.length >= 3 ? mean(wk.map(x => x.v)) : null, baseAvg = base.length >= MIN_BASE ? mean(base.map(x => x.v)) : null;
  const beds = wk.map(x => num(daily[x.d].bed)).filter(v => v != null && v >= -720 && v < 720);
  const bedSd = beds.length >= 4 ? sd(beds) : null;
  const staged = wk.filter(x => num(daily[x.d].deepMin) != null);
  const deepAvg = staged.length >= 3 ? mean(staged.map(x => +daily[x.d].deepMin)) : null;
  const o = { k: 'sleep', label: 'Sleep', nights: wk.length, last: last?.v ?? null, avg, baseAvg, bedSd, deepAvg, stagedNights: staged.length, pts: wk };
  if (!wk.length) return { ...o, state: 'gap', text: 'No sleep data this week.' };
  const why = []; let state = 'good';
  const worse = s => { const rank = { good: 0, ok: 1, watch: 2, poor: 3 }; if (rank[s] > rank[state]) state = s; };
  if (last) { if (last.v < 300) { worse('poor'); why.push(`only ${hm(last.v)} of sleep last night`); } else if (last.v < 360) { worse('watch'); why.push(`a short night (${hm(last.v)})`); } }
  if (avg != null) {
    if (avg < 360) { worse('poor'); why.push(`averaging ${hm(avg)} a night this week`); }
    else if (avg < 400) { worse('watch'); why.push(`averaging ${hm(avg)} a night, a bit under the 7 h most adults need`); }
    else if (avg < 420) worse('ok');
  } else if (!last) return { ...o, state: 'gap', text: `Only ${wk.length} night${wk.length > 1 ? 's' : ''} of sleep data this week, and none for last night — not enough to judge.` };
  else if (state === 'good' && last.v < 420) state = 'ok';
  const parts = [];
  if (last) parts.push(`${hm(last.v)} last night`);
  if (avg != null) parts.push(`${hm(avg)} average over ${wk.length} nights`);
  return { ...o, state, why, text: parts.join(' · ') + '.' };
}

// ---------- resting heart rate (or the day's lowest heart rate as a stand-in) ----------
function baselineCompare(daily, key, today) {
  const raw = series(daily, key, addDays(today, -6 - BASE_DAYS), addDays(today, -7)).map(x => x.v);
  if (raw.length < MIN_BASE) return { base: null, baseN: raw.length };
  // drop wild readings (sensor glitches) before the baseline: > 3 robust SDs from the median
  const m0 = median(raw), mad = median(raw.map(v => Math.abs(v - m0))) || 1;
  const clean = raw.filter(v => Math.abs(v - m0) <= 4.5 * mad + (key === 'hrv' ? 0.1 * m0 : 2));
  const rec = series(daily, key, addDays(today, -(RECENT_DAYS - 1)), today);
  const recClean = rec.filter(x => Math.abs(x.v - m0) <= Math.max(6 * mad, key === 'hrv' ? 0.6 * m0 : 25));
  return { base: median(clean), baseSd: sd(clean), baseN: clean.length, dropped: raw.length - clean.length + rec.length - recClean.length, recent: recClean.length ? median(recClean.map(x => x.v)) : null, recentN: recClean.length };
}
export function hrSignal(daily, today) {
  const nR = series(daily, 'rhr', addDays(today, -6 - BASE_DAYS), today).length, nL = series(daily, 'hrLow', addDays(today, -6 - BASE_DAYS), today).length;
  const key = nR >= nL && nR > 0 ? 'rhr' : nL > 0 ? 'hrLow' : 'rhr';
  const name = key === 'rhr' ? 'Resting heart rate' : 'Lowest daily heart rate';
  const c = baselineCompare(daily, key, today), pts = series(daily, key, addDays(today, -13), today);
  const o = { k: 'hr', label: name, key, pts, ...c };
  if (!nR && !nL) return { ...o, state: 'gap', text: 'No resting heart-rate data.' };
  if (c.base == null) return { ...o, state: 'gap', text: `Building your baseline: ${c.baseN} of ${MIN_BASE} days needed from the 4 weeks before this one.` };
  if (c.recent == null) return { ...o, state: 'gap', text: 'No reading in the last 3 days.' };
  const diff = c.recent - c.base, watchT = Math.max(4, 1.5 * c.baseSd), poorT = Math.max(7, 2.5 * c.baseSd);
  const vs = `${r0(c.recent)} bpm vs your usual ${r0(c.base)}`;
  if (diff >= poorT) return { ...o, diff, state: 'poor', why: [`${name.toLowerCase()} is ${r0(diff)} bpm above your usual (${vs})`], text: `${vs} — clearly higher.` };
  if (diff >= watchT) return { ...o, diff, state: 'watch', why: [`${name.toLowerCase()} is ${r0(diff)} bpm above your usual (${vs})`], text: `${vs} — a little higher.` };
  return { ...o, diff, state: 'good', text: `${vs} — ${diff <= -2 ? 'lower than usual' : 'normal for you'}.` };
}

// ---------- HRV (RMSSD) ----------
export function hrvSignal(daily, today) {
  const c = baselineCompare(daily, 'hrv', today), pts = series(daily, 'hrv', addDays(today, -13), today), any = series(daily, 'hrv', addDays(today, -6 - BASE_DAYS), today).length;
  const o = { k: 'hrv', label: 'Heart-rate variability', pts, ...c };
  if (!any) return { ...o, state: 'gap', text: 'No HRV data.' };
  if (c.base == null) return { ...o, state: 'gap', text: `Building your baseline: ${c.baseN} of ${MIN_BASE} days needed from the 4 weeks before this one.` };
  if (c.recent == null) return { ...o, state: 'gap', text: 'No reading in the last 3 days.' };
  const pct = (c.recent - c.base) / c.base * 100, drop = c.base - c.recent;
  const vs = `${r0(c.recent)} ms vs your usual ${r0(c.base)}`;
  if (pct <= -25 && drop >= 1.5 * c.baseSd) return { ...o, pct, state: 'poor', why: [`HRV is ${r0(-pct)}% below your usual (${vs})`], text: `${vs} — clearly lower.` };
  if (pct <= -12 && drop >= 0.75 * c.baseSd) return { ...o, pct, state: 'watch', why: [`HRV is ${r0(-pct)}% below your usual (${vs})`], text: `${vs} — a little lower.` };
  return { ...o, pct, state: 'good', text: `${vs} — ${pct >= 5 ? 'higher than usual' : 'normal for you'}.` };
}

// ---------- check-ins (pre-workout readiness: sleep / sore / energy, 0..2) ----------
const ANS = { sleep: ['poor sleep', 'OK sleep', 'great sleep'], sore: ['very sore', 'a little sore', 'not sore'], energy: ['low energy', 'OK energy', 'high energy'] };
export function checkinSignal(rd, today) {
  const ents = Object.entries(rd || {}).filter(([d, r]) => d <= today && d >= addDays(today, -6) && readiness(r)).sort((a, b) => a[0].localeCompare(b[0]));
  const week = ents.map(([d, r]) => ({ d, mode: readiness(r).mode }));
  const o = { k: 'checkin', label: 'How you felt', week };
  const lastE = ents[ents.length - 1];
  if (!lastE || lastE[0] < addDays(today, -1)) return { ...o, state: 'gap', text: week.length ? `Last check-in was ${diffDays(today, lastE[0])} days ago — too old to use.` : 'No check-ins this week.' };
  const [d, r] = lastE, md = readiness(r).mode, when = d === today ? 'today' : 'yesterday';
  const said = ['sleep', 'sore', 'energy'].map(k => ANS[k][r[k]]).join(', ');
  const bad = ['sleep', 'sore', 'energy'].filter(k => r[k] === 0).map(k => (k === 'sore' ? 'feeling very sore' : ANS[k][0]));
  const base = { ...o, d, mode: md, text: `Check-in ${when}: ${said}.` };
  if (md === 'recover') return { ...base, state: 'poor', why: [`you reported ${andList(bad) || 'feeling run down'} ${when}`] };
  if (md === 'easy') return { ...base, state: 'watch', why: [`you reported ${andList(bad) || 'feeling a bit flat'} ${when}`] };
  return { ...base, state: 'good' };
}

// ---------- training load: working sets & volume this week vs the 4 weeks before ----------
export function workSets(l) { return (l.exercises || []).reduce((a, e) => a + (e.sets || []).filter(x => !x.warm && (+x.r || 0) > 0).length, 0); }
export function volumeOf(l) { if (+l.volume > 0) return +l.volume; return (l.exercises || []).reduce((a, e) => a + (e.sets || []).filter(x => !x.warm).reduce((t, x) => t + (+x.w || 0) * (+x.r || 0), 0), 0); }
export function loadSignal(logs, today) {
  const from = addDays(today, -6), bFrom = addDays(today, -6 - BASE_DAYS), bTo = addDays(today, -7);
  const L = (logs || []).filter(l => l && l.d && l.d <= today);
  const wk = L.filter(l => l.d >= from), base = L.filter(l => l.d >= bFrom && l.d <= bTo);
  const sum = (a, f) => a.reduce((t, l) => t + f(l), 0);
  const lifts = a => a.filter(l => l.type !== 'cardio');
  const sets = sum(lifts(wk), workSets), vol = sum(lifts(wk), volumeOf), cardioMin = sum(wk.filter(l => l.type === 'cardio'), l => +l.mins || 0);
  const days = new Set(lifts(wk).map(l => l.d)).size;
  const first = L.reduce((m, l) => (l.d < m ? l.d : m), today);
  // weeks of history inside the baseline window (a new user has fewer than 4)
  const wDays = Math.min(BASE_DAYS, diffDays(bTo, first) + 1), weeks = wDays / 7;
  const o = { k: 'load', label: 'Training load', sets, vol, cardioMin, workouts: wk.length, days, weeks };
  if (!L.length) return { ...o, state: 'gap', text: 'No workouts logged yet.' };
  if (wDays < 7) return { ...o, state: 'gap', text: `${wk.length} workout${wk.length === 1 ? '' : 's'}, ${sets} working sets this week. Your 4-week average appears after your first full week.` };
  const bSets = sum(lifts(base), workSets) / weeks, bVol = sum(lifts(base), volumeOf) / weeks;
  const ratio = bSets > 0 ? sets / bSets : null;
  const res = { ...o, avgSets: bSets, avgVol: bVol, ratio };
  const t = `${sets} working sets this week vs ${r0(bSets)} a week on average`;
  if (ratio != null && ratio >= 1.5 && sets - bSets >= 10) return { ...res, state: 'watch', why: [`training load jumped: ${t}`], text: `${t} — a big jump.` };
  if (days >= 6) return { ...res, state: 'watch', why: [`you lifted on ${days} of the last 7 days`], text: `${t}; lifted on ${days} of 7 days.` };
  return { ...res, state: ratio != null && ratio < 0.6 ? 'ok' : 'good', text: `${t}${ratio != null && ratio < 0.6 ? ' — a lighter week' : ''}.` };
}

// ---------- verdict ----------
export const VERDICT = {
  ready: { title: 'Ready to train', mascot: 'ready', short: 'Ready' },
  easy: { title: 'Take it easy', mascot: 'think', short: 'Take it easy' },
  rest: { title: 'Rest or move gently', mascot: 'sleepy', short: 'Rest' },
  unknown: { title: 'Not enough data yet', mascot: 'think', short: 'No data' },
};
/**
 * assess({daily, logs, readiness, today}, {checkin: false} to leave the check-in out, e.g. while it is being filled in)
 * -> {verdict, title, msg, drivers: [text], signals: {sleep, hr, hrv, checkin, load}, gaps: [k], n (signals with data), confidence}
 */
export function assess({ daily = {}, logs = [], readiness: rd = {}, today }, opts = {}) {
  const sig = { sleep: sleepSignal(daily, today), hr: hrSignal(daily, today), hrv: hrvSignal(daily, today), checkin: opts.checkin === false ? { k: 'checkin', label: 'How you felt', state: 'gap', text: '', off: true } : checkinSignal(rd, today), load: loadSignal(logs, today) };
  const list = Object.values(sig), have = list.filter(x => x.state !== 'gap');
  const poor = have.filter(x => x.state === 'poor'), watch = have.filter(x => x.state === 'watch');
  // resting HR and HRV move together (same nervous-system signal): both off counts once, at the worse level
  const auto = [sig.hr, sig.hrv].filter(x => x.state === 'poor' || x.state === 'watch');
  let nPoor = poor.length, nWatch = watch.length;
  if (auto.length === 2) { if (auto.every(x => x.state === 'poor')) nPoor -= 1; else if (auto.some(x => x.state === 'poor')) nWatch -= 1; else nWatch -= 1; }
  const verdict = !have.length ? 'unknown' : nPoor >= 2 || (nPoor >= 1 && nWatch >= 2) ? 'rest' : nPoor >= 1 || nWatch >= 2 ? 'easy' : 'ready';
  const drivers = [...poor, ...watch].flatMap(x => x.why || []);
  const n = have.length, confidence = n >= 4 ? 'high' : n >= 2 ? 'medium' : n ? 'low' : 'none';
  const cap = t => t.charAt(0).toUpperCase() + t.slice(1);
  let msg;
  if (verdict === 'unknown') msg = 'There isn’t enough data yet to judge your recovery. Follow your plan and listen to your body — the pre-workout check-in still adjusts each session.';
  else if (verdict === 'rest') msg = `${cap(andList(drivers))}. Several signals point the same way, so today is a good day to rest — or just walk and stretch. One easy day won’t cost you progress.`;
  else if (verdict === 'easy') msg = `${cap(andList(drivers))}. If you train, keep it lighter: fewer sets, no new personal bests, and stop every set with 3–4 reps left.`;
  else msg = drivers.length ? `Nothing says you need to back off. One thing to keep an eye on: ${drivers[0]}.` : 'Nothing in your data says you need to back off — train as planned.';
  if (verdict !== 'unknown' && confidence === 'low') msg += ` (Based on one signal only — ${have[0].label.toLowerCase()}.)`;
  return { verdict, ...VERDICT[verdict], msg, drivers, signals: sig, gaps: list.filter(x => x.state === 'gap' && !x.off).map(x => x.k), n, confidence };
}

/** Small JSON-friendly summary for the AI coach context and the text export. */
export function compact(a) {
  const s = a.signals, o = { verdict: a.verdict, confidence: a.confidence, drivers: a.drivers.length ? a.drivers : undefined };
  if (s.sleep.nights) Object.assign(o, { sleepNights7d: s.sleep.nights, sleepAvgH7d: s.sleep.avg != null ? r1(s.sleep.avg / 60) : undefined, sleepLastNightH: s.sleep.last != null ? r1(s.sleep.last / 60) : undefined, sleepAvgH4wBefore: s.sleep.baseAvg != null ? r1(s.sleep.baseAvg / 60) : undefined, bedtimeSdMin: s.sleep.bedSd != null ? r0(s.sleep.bedSd) : undefined });
  if (s.hr.base != null) Object.assign(o, { [s.hr.key === 'rhr' ? 'restingHrRecent' : 'lowestHrRecent']: s.hr.recent != null ? r0(s.hr.recent) : undefined, [s.hr.key === 'rhr' ? 'restingHrBaseline4w' : 'lowestHrBaseline4w']: r0(s.hr.base) });
  if (s.hrv.base != null) Object.assign(o, { hrvMsRecent: s.hrv.recent != null ? r0(s.hrv.recent) : undefined, hrvMsBaseline4w: r0(s.hrv.base) });
  if (s.load.workouts || s.load.avgSets) Object.assign(o, { setsThisWeek: s.load.sets, setsAvgPerWeek4w: s.load.avgSets != null ? r0(s.load.avgSets) : undefined, workoutsThisWeek: s.load.workouts });
  if (a.gaps.length) o.missing = a.gaps;
  return o;
}
