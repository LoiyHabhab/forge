// Plain-text (Markdown) export of the whole training history, meant to be pasted/attached into any other AI assistant.
import { getState, latestWeight } from './store.js';
import * as C from './calc.js';
import { EX } from './exercises.js';
import { weekNumber, trendSeries } from './plan.js';
import { foodCompact, frequentFoods } from './food.js';
import { compactMeasures } from './body.js';
import { recoveryOf } from './recovery.js';
import { hm } from './recoverylogic.js';

const nm = id => EX[id]?.name || id;
export function buildReport(s = getState()) {
  const p = s.profile, u = s.settings.units === 'lb' ? 'lb' : 'kg', k = u === 'lb' ? 2.20462 : 1, f = v => (v == null ? '' : +(v * k).toFixed(1));
  const L = [];
  L.push('# Training history export (Forge gym app)', '', `Exported: ${C.dayKey()}. All weights in ${u}.`, '',
    '> Instructions for the AI assistant reading this: act as an experienced, careful strength & fat-loss coach. Use the data below (profile, weight trend, every logged set, personal bests, nutrition/steps) to review progress, spot stalls or imbalances, and recommend concrete changes to the plan, loads and calories. Keep progressions conservative for a beginner, never suggest crash diets, and flag anything that needs a doctor/physio.', '');
  L.push('## Profile', `- Sex: ${p.sex}, age ${p.age}, height ${p.heightCm} cm`, `- Current weight: ${f(latestWeight(s))} ${u}; start ${f(s.weights[0]?.kg)} ${u}; goal ${f(p.goalKg)} ${u}`,
    `- Experience: ${p.experience}; lifting days/week: ${p.days}; equipment: ${p.equip}; injuries/limits: ${(p.injuries || []).join(', ') || 'none'}; activity: ${p.activity}`,
    `- Phase: ${s.plan.phase}; plan week ${weekNumber(s.plan)} (started ${s.plan.start}); calorie adjustment ${s.calAdjust} kcal`, '');
  const dn = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  L.push('## Current weekly plan');
  s.plan.sched.forEach((d, i) => L.push(`- ${dn[i]}: ${d.type === 'lift' ? s.plan.sessions[d.session].name + ' → ' + s.plan.sessions[d.session].items.map(it => nm(it.id)).join(', ') : d.type}`));
  L.push('');
  const ts = trendSeries(s.weights);
  L.push('## Body weight (date, weight, smoothed trend)');
  ts.forEach(x => L.push(`- ${x.d}: ${f(x.kg)} (trend ${f(x.trend)})`));
  const ms = compactMeasures(s);
  if (ms.length) {
    L.push('', '## Body measurements (cm; body fat %, "est" = US Navy tape estimate)', '| date | waist | chest | hips | arm | thigh | neck | body fat |', '|---|---|---|---|---|---|---|---|');
    ms.forEach(r => L.push(`| ${r[0]} | ${r.slice(1, 7).map(v => (v == null ? '' : v)).join(' | ')} | ${r[7] == null ? '' : r[7] + (r[8] ? ' est' : '')} |`));
  }
  L.push('', '## Workouts (every working set: weight × reps; warm-ups excluded)');
  s.logs.forEach(l => {
    L.push(`### ${l.d} — ${l.name || l.type}${l.mins || l.durationSec ? ` (${l.mins || Math.round(l.durationSec / 60)} min)` : ''}${l.prs?.length ? ' — PRs: ' + l.prs.join(', ') : ''}`);
    (l.exercises || []).forEach(e => { const w = e.sets.filter(x => !x.warm); L.push(`- ${nm(e.id)}: ${w.map(x => (x.w ? f(x.w) + '×' : 'bw×') + x.r).join(', ') || '—'}${e.feel ? ` (felt ${e.feel})` : ''}`); });
    if (l.type === 'cardio' || l.cardio) L.push(`- cardio: ${JSON.stringify(l.cardio || {})}`);
  });
  const best = {};
  s.logs.forEach(l => (l.exercises || []).forEach(e => e.sets.filter(x => !x.warm && x.w > 0).forEach(x => { const v = C.e1rm(x.w, x.r); if (!best[e.id] || v > best[e.id].v) best[e.id] = { v, t: f(x.w) + '×' + x.r, d: l.d }; })));
  L.push('', '## Personal bests (estimated 1RM)');
  Object.entries(best).forEach(([id, b]) => L.push(`- ${nm(id)}: ${b.t} on ${b.d} (e1RM ≈ ${f(b.v)} ${u})`));
  const days = Object.keys(s.daily || {}).sort();
  L.push('', '## Daily log (calories, protein g, steps, water L; carbs/fat g when logged in the food diary)');
  days.forEach(d => { const x = s.daily[d]; if (x && (x.kcal || x.protein || x.steps || x.water)) L.push(`- ${d}: ${x.kcal || '–'} kcal, ${x.protein || '–'} g, ${x.steps || '–'} steps, ${x.water || '–'} L${x.food ? `, carbs ${x.carbs || 0} g, fat ${x.fat || 0} g` : ''}`); });
  const rec = (() => { try { return recoveryOf(s); } catch (e) { return null; } })();
  const recDays = days.filter(d => { const x = s.daily[d]; return x && (x.sleepMin || x.rhr || x.hrLow || x.hrv || x.bodyFat); }).slice(-35);
  if (rec && (rec.n || recDays.length)) {
    L.push('', '## Recovery (last 7 days vs the 4 weeks before; from Health Connect and/or typed by the user)');
    L.push(`- Overall: ${rec.title}${rec.drivers.length ? ' — ' + rec.drivers.join('; ') : ''} (${rec.n} of 5 signals, confidence ${rec.confidence})`);
    Object.values(rec.signals).forEach(x => { if (!x.off) L.push(`- ${x.label}: ${x.text || 'no data'}`); });
    if (recDays.length) {
      L.push('', '| date | sleep | deep | resting HR | lowest HR | HRV ms | body fat % |', '|---|---|---|---|---|---|---|');
      recDays.forEach(d => { const x = s.daily[d], v = k => (x[k] == null || x[k] === '' ? '' : x[k]); L.push(`| ${d} | ${x.sleepMin ? hm(x.sleepMin) : ''} | ${x.deepMin ? hm(x.deepMin) : ''} | ${v('rhr')} | ${v('hrLow')} | ${v('hrv')} | ${v('bodyFat')} |`); });
    }
  }
  const fdays = Object.keys(s.food?.log || {}).sort().slice(-60);
  if (fdays.length) {
    L.push('', '## Food diary (last ' + fdays.length + ' logged days; B/L/D/S = breakfast/lunch/dinner/snacks; values are typical database estimates)');
    fdays.forEach(d => { const t = foodCompact(s, d); if (t) L.push(`- ${d}: ${t}`); });
    const fq = frequentFoods(s); if (fq.length) L.push('', 'Most-logged foods: ' + fq.map(([n, c]) => `${n} ×${c}`).join(', '));
  }
  return L.join('\n') + '\n';
}
