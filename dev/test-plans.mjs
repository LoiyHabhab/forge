// Plan + home-exercise validation over equipment × experience × all 16 injury combos × days × phase (+ barbell, sex).
//   node dev/test-plans.mjs [show|ident]   — exits non-zero on any failure
const root = new URL('..', import.meta.url).href.replace(/\/$/, '');
const { EXERCISES, EX } = await import(root + '/js/exercises.js');
const { generatePlan, prescribe, allowed, suggestLoad, cardioChoices } = await import(root + '/js/plan.js');
const { bwNext, BW_NEXT } = await import(root + '/js/engine.js');
let err = 0; const bad = m => { err++; if (err < 60) console.log('ERR', m); };
const INJ = ['knee', 'back', 'shoulder', 'wrist'];
const injSets = [[]]; for (let m = 1; m < 16; m++) injSets.push(INJ.filter((_, i) => m & (1 << i))); // all 16 combos
// ---- content checks for home exercises ----
const home = EXERCISES.filter(e => e.home);
for (const e of home) {
  if (e.kind !== 'cardio' && e.equip !== 'bodyweight') bad(e.id + ' home but not bodyweight');
  if (e.kind === 'reps' && !(Array.isArray(e.reps) && e.reps[0] >= 3 && e.reps[1] > e.reps[0])) bad(e.id + ' reps range');
  if (e.kind === 'time' && !(Array.isArray(e.hold) && e.hold[1] > e.hold[0])) bad(e.id + ' hold range');
  if (e.kind !== 'cardio' && !/^(\d-\d-\d|hold)$/.test(e.tempo)) bad(e.id + ' tempo');
  for (const f of ['why', 'feel', 'breath', 'hurt']) if (!e[f]) bad(e.id + ' ' + f);
  if (e.setup.length < 2 || e.cues.length < 3 || e.mistakes.length < 3) bad(e.id + ' thin');
  if (e.side && !/per (leg|side)/i.test(e.note || '')) bad(e.id + ' side but note does not say per leg/side');
  if (e.regress && EX[e.regress] && e.equip === 'bodyweight' && EX[e.regress].equip !== 'bodyweight') bad(e.id + ' regress needs gear');
}
// ladders: every BW_NEXT target exists, is not easier, and regress points back down
for (const [from, to] of Object.entries(BW_NEXT)) for (const t of [].concat(to || [])) { if (!EX[t] || !EX[from]) bad('ladder ' + from + '->' + t); else if (EX[t].level < EX[from].level) bad('ladder easier ' + from + '->' + t); }
for (const [a, b] of [['wall-pushup', 'incline-pushup'], ['incline-pushup', 'knee-pushup'], ['knee-pushup', 'pushup'], ['chair-squat', 'bodyweight-squat'], ['bodyweight-squat', 'bw-split-squat'], ['bw-split-squat', 'bw-reverse-lunge'], ['glute-bridge', 'single-leg-glute-bridge'], ['reverse-crunch', 'lying-leg-raise']]) {
  if (bwNext(a, { equip: 'bodyweight' }) !== b) bad(`bwNext ${a} -> ${bwNext(a, { equip: 'bodyweight' })} (want ${b})`);
  if (EX[b].regress !== a) bad(`${b}.regress should be ${a}, is ${EX[b].regress}`);
}
if (bwNext('glute-bridge', { equip: 'dumbbells' }) !== 'hip-thrust') bad('bridge->hip thrust for dumbbells');
if (bwNext('wall-pushup', { equip: 'bodyweight', injuries: ['wrist'] }) !== null) bad('wrist ladder');
// ---- plans ----
let n = 0, ident = 0, sameDays = 0; const usage = {}, minBy = {}, maxBy = {}; const showKey = process.argv[2];
for (const equip of ['gym', 'dumbbells', 'bodyweight']) for (const experience of ['beginner', 'intermediate']) for (const phase of ['cut', 'build']) for (const days of [2, 3, 4, 5]) for (const injuries of injSets) for (const barbell of [false, true]) for (const sex of ['female', 'male']) {
  const p = { equip, experience, days, injuries, barbell, sex, weightKg: 95, heightCm: 170, workDays: [] }; n++;
  const plan = generatePlan(p, phase, '2026-12-14');
  const ss = Object.values(plan.sessions);
  if (equip === 'bodyweight' && ss.length !== days) bad('bodyweight session count ' + days + ' got ' + ss.length);
  if (plan.sched.filter(d => d.type === 'lift').length !== ss.length) bad('sched mismatch');
  for (const s of ss) {
    const ids = s.items.map(i => i.id), k = equip + '/' + experience;
    if (ids.length < 3) bad(`small session ${ids.length} ${JSON.stringify(p)} ${phase} ${s.key}`);
    if (new Set(ids).size !== ids.length) bad('dup in session ' + JSON.stringify(p) + ids);
    minBy[k] = Math.min(minBy[k] ?? 99, ids.length); maxBy[k] = Math.max(maxBy[k] ?? 0, ids.length);
    if (ids.length > 7) bad('too long ' + ids.length);
    for (const it of s.items) {
      const ex = EX[it.id]; if (!ex) { bad('bad id ' + it.id); continue; }
      if (!allowed(ex, p, phase)) bad(`not allowed ${it.id} ${JSON.stringify(p)}`);
      if (injuries.some(t => ex.avoid.includes(t))) bad('injury ' + it.id);
      if (equip === 'bodyweight' && ex.equip !== 'bodyweight') bad('gear in home plan ' + it.id);
      if (!it.role) bad('norole ' + it.id);
      for (const wk of [1, 2, 3, 6, 9]) {
        const rx = prescribe(it, wk, phase, p);
        if (rx.kind === 'time') { if (!(rx.secs >= 15 && rx.secs <= 60 && rx.sets >= 2)) bad('time rx ' + it.id + JSON.stringify(rx)); }
        else if (!(rx.sets >= 1 && rx.sets <= 6 && rx.lo >= 3 && rx.hi >= rx.lo && rx.hi <= 30 && rx.rest >= 30 && rx.rest <= 240)) bad('rx ' + it.id + JSON.stringify(rx));
        if (ex.equip === 'bodyweight' && ex.kind === 'reps' && ex.reps && (rx.lo !== ex.reps[0] || rx.hi !== ex.reps[1])) bad('bw range ignored ' + it.id);
      }
      const rx = prescribe(it, 3, phase, p), sl = suggestLoad({ profile: p, logs: [] }, it.id, rx);
      if (!(sl.w >= 0)) bad('load ' + it.id);
      usage[it.id] = (usage[it.id] || 0) + 1;
    }
  }
  const sigs = ss.map(x => x.items.map(i => i.id).sort().join()); if (new Set(sigs).size !== sigs.length) { ident++; if (showKey === 'ident') console.log('IDENT', JSON.stringify(p), phase, sigs); }
  const cc = cardioChoices(p); if (!cc.length) bad('no cardio');
  cc.forEach(c => { if (!EX[c] || EX[c].kind !== 'cardio') bad('cardio ' + c); if (injuries.some(t => EX[c].avoid.includes(t))) bad('cardio injury ' + c); if (equip !== 'gym' && !EX[c].home) bad('gym cardio for home ' + c); });
  if (showKey === 'show' && equip === 'bodyweight' && !injuries.length && !barbell && sex === 'female') { console.log(`\n== ${experience} ${phase} ${days}d  cardio: ${cc.join(', ')}`); ss.forEach(s => console.log(`  ${s.key} ${s.name}: ${s.items.map(i => { const r = prescribe(i, 3, phase, p); return i.id + (r.kind === 'time' ? ` ${r.sets}x${r.secs}s` : ` ${r.sets}x${r.lo}-${r.hi}`); }).join(', ')}`)); }
}
console.log('plans', n, '| plans with identical sessions', ident, '| items min/max', JSON.stringify(minBy), JSON.stringify(maxBy));
const homeIds = EXERCISES.filter(e => e.home && e.kind !== 'cardio').map(e => e.id);
console.log('home exercises never auto-picked:', homeIds.filter(id => !usage[id]).join(', ') || 'none');
console.log(err ? `FAILED ${err}` : 'ALL OK'); process.exit(err ? 1 : 0);
