// Recovery scoring tests. Run: node dev/test-recovery.mjs   (no browser, no deps)
import * as R from '../js/recoverylogic.js';
import { addDays } from '../js/calc.js';

let fails = 0, checks = 0;
function ok(cond, msg) { checks++; if (!cond) { fails++; console.log('  ✗ ' + msg); } }
const T = '2026-12-12';
// deterministic RNG for noisy baselines
function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }
/** daily rows for the last n days ending today; f(i, d) returns the row (i = days ago) */
function mk(n, f) { const o = {}; for (let i = 0; i < n; i++) { const d = addDays(T, -i), r = f(i, d); if (r) o[d] = r; } return o; }
const liftLog = (d, sets, w = 50) => ({ id: d, d, type: 'lift', exercises: [{ id: 'leg-press', sets: [{ w: 20, r: 10, warm: true }, ...Array.from({ length: sets }, () => ({ w, r: 10 }))] }] });
const rdyAll = v => ({ sleep: v, sore: v, energy: v });

// ---- helpers
ok(R.median([3, 1, 2]) === 2 && R.median([1, 2, 3, 4]) === 2.5 && R.median([]) === null, 'median');
ok(R.mean([]) === null && R.sd([5]) === 0, 'mean/sd of tiny arrays');
ok(R.hm(425) === '7 h 05 min', 'hm format');

// ---- no data at all: nothing breaks, no verdict
{
  const a = R.assess({ today: T });
  ok(a.verdict === 'unknown' && a.n === 0 && a.confidence === 'none', 'empty -> unknown');
  ok(a.gaps.join() === 'sleep,hr,hrv,checkin,load', 'empty -> every signal is a gap: ' + a.gaps.join());
  ok(!/train harder|push/i.test(a.msg), 'empty message never pushes');
  const c = R.compact(a); ok(c.verdict === 'unknown' && c.missing.length === 5, 'compact of empty');
  ok(R.assess({ daily: null, logs: null, readiness: null, today: T }).verdict === 'unknown', 'null inputs tolerated');
}

// ---- sleep
{
  const good = R.sleepSignal(mk(7, () => ({ sleepMin: 460, bed: -60 })), T);
  ok(good.state === 'good' && good.nights === 7 && Math.abs(good.avg - 460) < 1e-9, 'sleep 7h40 every night is good');
  ok(good.bedSd === 0, 'bedtime sd 0 when consistent');
  const short = R.sleepSignal(mk(7, () => ({ sleepMin: 330 })), T);
  ok(short.state === 'poor' && /averaging 5 h 30/.test(short.why.join()), 'avg 5.5 h is poor');
  const lastBad = R.sleepSignal(mk(7, i => ({ sleepMin: i === 0 ? 270 : 470 })), T);
  ok(lastBad.state === 'poor' && /last night/.test(lastBad.why[0]), 'one 4.5 h night last night is poor even with a good week');
  const bit = R.sleepSignal(mk(7, () => ({ sleepMin: 385 })), T);
  ok(bit.state === 'watch', '6h25 avg is watch, got ' + bit.state);
  const two = R.sleepSignal(mk(7, i => (i >= 3 && i <= 4 ? { sleepMin: 300 } : null)), T);
  ok(two.state === 'gap' && /Only 2 nights/.test(two.text), 'two old nights only -> gap, not a guess');
  const onlyLast = R.sleepSignal({ [T]: { sleepMin: 450 } }, T);
  ok(onlyLast.state === 'good' && onlyLast.avg === null, 'just last night (7.5 h) -> usable, no average');
  const glitch = R.sleepSignal(mk(7, i => ({ sleepMin: i === 0 ? 20 : i === 1 ? 2000 : 450 })), T);
  ok(glitch.nights === 5 && glitch.last === null, 'implausible nights (20 min, 33 h) ignored');
  const strings = R.sleepSignal(mk(4, () => ({ sleepMin: '450', bed: 'x' })), T);
  ok(strings.nights === 4 && strings.bedSd === null, 'numeric strings ok, junk bedtimes ignored');
  const irregular = R.sleepSignal(mk(7, i => ({ sleepMin: 450, bed: i % 2 ? -150 : 90 })), T);
  ok(irregular.bedSd > 90, 'irregular bedtimes measured');
}

// ---- resting HR vs own baseline
{
  const r = rng(1);
  const base = (i, extra = 0) => ({ rhr: Math.round(58 + (r() - 0.5) * 4) + (i < 3 ? extra : 0) });
  const norm = R.hrSignal(mk(35, i => base(i)), T);
  ok(norm.state === 'good' && Math.abs(norm.base - 58) <= 2, 'stable RHR is good, base≈58: ' + norm.base);
  const up = R.hrSignal(mk(35, i => base(i, 9)), T);
  ok(up.state === 'poor' && /above your usual/.test(up.why[0]), 'RHR +9 for 3 days is poor: ' + up.state);
  const bit = R.hrSignal(mk(35, i => base(i, 5)), T);
  ok(bit.state === 'watch', 'RHR +5 is watch: ' + bit.state + ' ' + bit.diff);
  const few = R.hrSignal(mk(10, i => base(i)), T);
  ok(few.state === 'gap' && /Building your baseline/.test(few.text), 'only 3 baseline days -> gap');
  const spike = R.hrSignal(mk(35, i => (i === 0 ? { rhr: 112 } : base(i))), T);
  ok(spike.state === 'good', 'single 112 bpm glitch today does not drive a verdict: ' + spike.state);
  const baseGlitch = R.hrSignal(mk(35, i => (i === 20 ? { rhr: 30 } : i === 15 ? { rhr: 119 } : { rhr: 60 })), T);
  ok(baseGlitch.base === 60 && baseGlitch.state === 'good', 'outliers in the baseline ignored');
  const stale = R.hrSignal(mk(35, i => (i < 5 ? null : base(i))), T);
  ok(stale.state === 'gap' && /last 3 days/.test(stale.text), 'no recent reading -> gap');
  const proxy = R.hrSignal(mk(35, i => ({ hrLow: 50 + (i < 3 ? 8 : 0) })), T);
  ok(proxy.key === 'hrLow' && proxy.state === 'poor' && /lowest daily heart rate/.test(proxy.why[0]), 'falls back to lowest daily HR');
  const out = R.hrSignal(mk(35, () => ({ rhr: 250 })), T);
  ok(out.state === 'gap', 'impossible values are not data');
  const noisy = R.hrSignal(mk(35, i => ({ rhr: i < 3 ? 66 : (i % 2 ? 56 : 66) })), T);
  ok(noisy.state === 'good', 'a noisy baseline raises the bar (66 is normal for someone swinging 56–66): ' + noisy.state);
}

// ---- HRV
{
  const r = rng(7);
  const row = (i, mult = 1) => ({ hrv: Math.round((45 + (r() - 0.5) * 6) * (i < 3 ? mult : 1)) });
  ok(R.hrvSignal(mk(35, i => row(i)), T).state === 'good', 'stable HRV is good');
  const low = R.hrvSignal(mk(35, i => row(i, 0.6)), T);
  ok(low.state === 'poor' && /below your usual/.test(low.why[0]), 'HRV -40% is poor: ' + low.state);
  const dip = R.hrvSignal(mk(35, i => row(i, 0.85)), T);
  ok(dip.state === 'watch', 'HRV -15% is watch: ' + dip.state + ' ' + dip.pct);
  ok(R.hrvSignal({}, T).state === 'gap', 'no HRV -> gap');
}

// ---- check-ins
{
  ok(R.checkinSignal({ [T]: rdyAll(2) }, T).state === 'good', 'great check-in good');
  const rec = R.checkinSignal({ [T]: { sleep: 0, sore: 0, energy: 1 } }, T);
  ok(rec.state === 'poor' && /poor sleep and feeling very sore/.test(rec.why[0]), 'two zeros -> poor with reasons: ' + rec.why);
  ok(R.checkinSignal({ [addDays(T, -1)]: { sleep: 2, sore: 0, energy: 2 } }, T).state === 'watch', 'yesterday very sore -> watch');
  const old = R.checkinSignal({ [addDays(T, -3)]: rdyAll(0) }, T);
  ok(old.state === 'gap' && /3 days ago/.test(old.text), 'a 3-day-old check-in is not used');
  ok(R.checkinSignal({ [T]: { sleep: 1 } }, T).state === 'gap', 'incomplete check-in ignored');
  ok(R.checkinSignal({ [addDays(T, 1)]: rdyAll(0) }, T).state === 'gap', 'future check-in ignored');
}

// ---- training load
{
  const hist = [];
  for (let w = 1; w <= 4; w++) [1, 3, 5].forEach(k => hist.push(liftLog(addDays(T, -7 * w - k), 12)));
  const steady = R.loadSignal([...hist, ...[1, 3, 5].map(k => liftLog(addDays(T, -k + 1), 12))], T);
  ok(steady.state === 'good' && steady.sets === 36 && Math.abs(steady.avgSets - 36) < 2, 'steady 36 sets/wk good: ' + steady.sets + ' ' + steady.avgSets);
  ok(steady.vol === 36 * 500, 'volume excludes warm-ups');
  const jump = R.loadSignal([...hist, ...[0, 1, 2, 3, 4].map(k => liftLog(addDays(T, -k), 14))], T);
  ok(jump.state === 'watch' && /jumped/.test(jump.why[0]), 'sets ~2x the usual -> watch');
  const light = R.loadSignal([...hist, liftLog(T, 10)], T);
  ok(light.state === 'ok' && /lighter week/.test(light.text), 'lighter week is fine (never "do more")');
  const newbie = R.loadSignal([liftLog(addDays(T, -2), 12), liftLog(T, 12)], T);
  ok(newbie.state === 'gap' && /first full week/.test(newbie.text), 'new user: no baseline, no judgement');
  const daily6 = R.loadSignal([...hist, ...[0, 1, 2, 3, 4, 5].map(k => liftLog(addDays(T, -k), 6))], T);
  ok(daily6.state === 'watch' && /6 of the last 7/.test(daily6.why[0]), '6 lifting days in 7 -> watch');
  const cardio = R.loadSignal([...hist, ...[0, 1, 2, 3, 4, 5].map(k => ({ d: addDays(T, -k), type: 'cardio', mins: 30 }))], T);
  ok(cardio.state !== 'watch' && cardio.cardioMin === 180, 'daily walks are not "overtraining"');
  const partial = R.loadSignal([liftLog(addDays(T, -10), 12), liftLog(addDays(T, -13), 12), liftLog(T, 12)], T);
  ok(partial.state !== 'gap' && Math.round(partial.avgSets) === 24, 'one week of baseline counts as one week: ' + partial.avgSets);
}

// ---- verdicts
{
  const r = rng(3);
  const daily = (sleep, rhrUp, hrvMult) => mk(35, i => ({ sleepMin: i < 7 ? sleep : 450, rhr: Math.round(58 + (r() - 0.5) * 3) + (i < 3 ? rhrUp : 0), hrv: Math.round((45 + (r() - 0.5) * 4) * (i < 3 ? hrvMult : 1)) }));
  const fine = R.assess({ daily: daily(450, 0, 1), today: T, readiness: { [T]: rdyAll(2) } });
  ok(fine.verdict === 'ready' && fine.confidence === 'high' && !fine.drivers.length, 'all good -> ready, high confidence: ' + fine.verdict + ' ' + fine.confidence);
  ok(/train as planned/.test(fine.msg) && !/harder|more sets|push/i.test(fine.msg), 'ready message is "as planned", never "harder"');
  const hrOnly = R.assess({ daily: daily(450, 6, 0.85), today: T });
  ok(hrOnly.verdict === 'ready', 'RHR watch + HRV watch count as ONE autonomic signal -> still ready (with a note): ' + hrOnly.verdict);
  ok(/keep an eye on/.test(hrOnly.msg), 'ready-with-note mentions the signal');
  const shortSleep = R.assess({ daily: daily(320, 0, 1), today: T });
  ok(shortSleep.verdict === 'easy' && /averaging 5 h 20/.test(shortSleep.msg), 'short sleep alone -> easy, explained');
  const strained = R.assess({ daily: daily(320, 9, 0.6), today: T });
  ok(strained.verdict === 'rest' && strained.drivers.length >= 3, 'short sleep + high RHR + low HRV -> rest');
  ok(/rest/.test(strained.msg) && strained.mascot === 'sleepy', 'rest message & mascot');
  const autoOnly = R.assess({ daily: daily(450, 9, 0.6), today: T });
  ok(autoOnly.verdict === 'easy', 'RHR + HRV both poor count once -> easy, not rest: ' + autoOnly.verdict);
  const feel = R.assess({ daily: daily(450, 0, 1), today: T, readiness: { [T]: { sleep: 0, sore: 0, energy: 0 } } });
  ok(feel.verdict === 'easy' && /you reported/i.test(feel.msg), 'feeling awful with fine data -> easy (your feelings count)');
  const noCk = R.assess({ daily: daily(450, 0, 1), today: T, readiness: { [T]: rdyAll(0) } }, { checkin: false });
  ok(noCk.verdict === 'ready' && !noCk.gaps.includes('checkin'), 'checkin:false leaves the check-in out');
  const one = R.assess({ daily: { [T]: { sleepMin: 440 } }, today: T });
  ok(one.verdict === 'ready' && one.confidence === 'low' && /one signal only/.test(one.msg), 'a single signal is flagged as low confidence');
  const c = R.compact(strained);
  ok(c.verdict === 'rest' && c.sleepAvgH7d === 5.3 && c.restingHrBaseline4w >= 57 && c.hrvMsRecent < 35 && JSON.stringify(c).length < 700, 'compact summary is small and carries the numbers: ' + JSON.stringify(c));
}

// ---- randomized robustness: assess never throws and always returns a known verdict
{
  const r = rng(99), vs = new Set();
  for (let k = 0; k < 400; k++) {
    const daily = mk(40, () => (r() < 0.4 ? null : { sleepMin: r() < 0.1 ? 'x' : Math.round(r() * 900), rhr: r() < 0.5 ? Math.round(35 + r() * 60) : undefined, hrv: r() < 0.3 ? r() * 150 : null, bed: Math.round(r() * 1440 - 720) }));
    const logs = r() < 0.3 ? [] : Array.from({ length: Math.floor(r() * 30) }, () => liftLog(addDays(T, -Math.floor(r() * 40)), Math.floor(r() * 20)));
    const rd = r() < 0.5 ? {} : { [addDays(T, -Math.floor(r() * 3))]: { sleep: Math.floor(r() * 3), sore: Math.floor(r() * 3), energy: Math.floor(r() * 3) } };
    try { const a = R.assess({ daily, logs, readiness: rd, today: T }); vs.add(a.verdict); ok(R.VERDICT[a.verdict] && typeof a.msg === 'string' && !/NaN|undefined/.test(a.msg + Object.values(a.signals).map(x => x.text).join()), 'sane output #' + k + ': ' + a.msg); }
    catch (e) { ok(false, 'threw #' + k + ': ' + e.message); }
  }
  ok(vs.size >= 3, 'random data reaches several verdicts: ' + [...vs]);
}

console.log(`${checks - fails}/${checks} recovery checks passed`);
process.exit(fails ? 1 : 0);
