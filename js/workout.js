import { $, $$, I, toast, sheet, confirmSheet, haptic, beep, confetti, wakeLock } from './ui.js';
import { getState, mutate, save, latestWeight } from './store.js';
import * as C from './calc.js';
import { EX, EQUIP_LABEL } from './exercises.js';
import { weekNumber, prescribe, lastLog, rpeText, allowed, isDeload, cardioChoices } from './plan.js';
import { loadStep, roundLoad, platesPerSide, readiness } from './engine.js';
import { buildItems, makeItem, applyReadiness, logEntry } from './session.js';
import { mountFigure } from './figure.js';
import { A, go, render } from './core.js';
import { mascotSVG } from './mascot.js';
import { cardioMinutes, animOf } from './views1.js';
import { restNotify, restCancel, buzz, wkShow, wkHide, wkActions, sleepHint, todayStart, pushWidgets } from './native.js';
import { warmupCard, beginGate, cooldownButton } from './warmup.js';
import { explainBtn } from './aiui.js';
import { reentryAdjust } from './retention.js';

let ov = null, fig = null, restT = null, holdT = null, cardioT = null;
const ac = () => getState().active;
const units = () => getState().settings.units;
const prefs = () => getState().exPrefs || {};
const isBWx = ex => ex.equip === 'bodyweight' || !!ex.bw; // timed holds with dumbbells (farmer's carry) still log weight
const dW = kg => C.dispW(kg, units(), 1);

// o.watch: started from the watch (phone in a pocket) — no blocking screens: straight to the first set (no check-in,
// no warm-up gate; today's check-in still applies if it was already done), cardio timer running. o.at = the tap's time.
export function startWorkout(key, type, o = {}) {
  const s = getState(), p = s.profile, wk = weekNumber(s.plan);
  if (s.active && (o.watch || !confirm('Replace your unfinished workout?'))) return resumeWorkout();
  const wx = o.watch ? { viaWatch: true, actAt: +o.at || 0 } : {};
  if (type === 'cardio') {
    const id = (s.plan.cardioOptions || [s.plan.cardio])[0] === s.plan.cardio ? s.plan.cardio : s.plan.cardio;
    mutate(st => { st.active = { key: 'cardio', type: 'cardio', name: 'Cardio', started: Date.now(), step: 'cardio', cardio: { id, mins: cardioMinutes(wk, p), elapsed: 0, runStart: o.watch ? Date.now() : null }, ...wx }; });
  } else {
    const sess = s.plan.sessions[key], today = C.dayKey();
    const items = buildItems(s, key, { today, week: wk, units: units() });
    reentryAdjust(s, items, { today, units: units(), prefs: prefs() }); // easy week after a long break (retention.js)
    const rdy = s.readiness?.[today] || null;
    if (readiness(rdy)) applyReadiness(items, rdy, units(), prefs());
    mutate(st => { st.active = { key, type: 'lift', name: sess.name, started: Date.now(), step: o.watch ? 'ex' : 'intro', idx: 0, items, week: wk, rdy, ...wx }; });
  }
  open();
}
export function resumeWorkout() { if (ac()) open(); }
// Watch idle screen "Start …" / "Resume" (ForgeWear → Quick-log queue → nativeui.js). Applied once per tap (s.watchAt),
// ignored when older than 30 min (e.g. the phone app was opened hours later). Returns what it did (for tests/logging).
export function watchStart(at = 0) {
  const s = getState(); if (!s.profile || !s.plan) return 'none';
  if (at && (at <= (s.watchAt || 0) || Date.now() - at > 30 * 60e3)) return 'stale';
  if (at) mutate(st => { st.watchAt = at; });
  const a = s.active, t = todayStart(s);
  if (a) {
    if (a.type === 'lift' && a.step === 'intro') mutate(() => { a.step = 'ex'; a.viaWatch = true; }); // skip the check-in / warm-up gate
    if (!ov) open(); else draw();
    return 'resumed';
  }
  if (!t) { toast(s.logs.some(l => l.d === C.dayKey()) ? 'Already trained today — nice work 💪' : 'Rest day today — nothing to start'); pushWidgets(true); return 'nothing'; }
  startWorkout(t.key, t.kind, { watch: true, at });
  return 'started';
}

function open() {
  if (ov) ov.remove();
  ov = document.createElement('div'); ov.className = 'wk'; document.body.appendChild(ov);
  document.body.style.overflow = 'hidden';
  wakeLock(true);
  offActs?.(); offActs = null; const tok = ++actTok; // never stack listeners when open() runs again
  wkActions(onAction).then(f => { if (tok === actTok && ov) offActs = f; else f(); });
  ov.addEventListener('click', onClick); ov.addEventListener('change', onChange);
  clearInterval(askT); askT = setInterval(askTick, 1000);
  draw();
  const q = ac()?.ask; if (q && !askDue()) feelSheet(q); // reopened with a question still open (reload, pause & resume)
}
function close() {
  clearInterval(restT); clearInterval(holdT); clearInterval(cardioT); clearInterval(askT); $('.restbar')?.remove(); fig?.destroy(); fig = null;
  closeFeel(); wkHide(); offActs?.(); offActs = null; restEnd = null;
  ov?.remove(); ov = null; document.body.style.overflow = ''; wakeLock(false);
  render();
}

let restEnd = null, offActs = null, actTok = 0, askT = null, feelSh = null;
// ---- notification + Galaxy Watch payload (wkShow) ----
// phase: 'ex' (sets / rest) | 'feel' (how did it feel? — 3 answers) | 'done' (summary + Save & finish) | 'cardio'.
// actions: notification shows the first 3; the watch app shows up to 4. note: short confirmation shown on the watch.
const FEEL = { easy: 'Too easy', good: 'Just right', hard: 'Too hard' };
const FEEL_ACTS = [{ id: 'feel:easy', label: '😌 Too easy' }, { id: 'feel:good', label: '💪 Just right' }, { id: 'feel:hard', label: '🥵 Too hard' }];
const ASK_MS = 90e3; // unanswered "how did it feel?" with no rest running: counted as "Just right" after this
const volTxt = v => v ? Math.round(units() === 'lb' ? C.kgToLb(v) : v).toLocaleString() + ' ' + C.uW(units()) : '';
const cardioEl = c => c.elapsed + (c.runStart ? (Date.now() - c.runStart) / 1000 : 0);
function notif() {
  const a = ac(); if (!a || !ov) return;
  const q = a.ask, now = Date.now(), note = a.note && a.note.until > now ? a.note.text : null;
  if (a.type === 'cardio') {
    const c = a.cardio, ex = EX[c.id], el = cardioEl(c);
    if (q) return wkShow({ phase: 'feel', title: `Cardio · ${q.mins} min`, exercise: 'How was the effort?', detail: `${ex.name} · ${q.mins} min done`, setLabel: 'Pick one to save', restEndsAtEpochMs: null, actions: FEEL_ACTS, note });
    return wkShow({ phase: 'cardio', exId: ex.id, title: `Cardio · target ${c.mins} min`, exercise: ex.name, detail: c.runStart ? 'Easy pace — you can still talk' : el ? 'Paused at ' + C.mmss(el) : 'Tap Start when you begin', setLabel: c.runStart ? `Target ${c.mins} min` : el ? 'Paused · ' + C.mmss(el) : `Target ${c.mins} min`, restEndsAtEpochMs: null, timerStartEpochMs: c.runStart ? Math.round(c.runStart - c.elapsed * 1000) : null, timerElapsedMs: Math.round(el * 1000), actions: c.runStart ? [{ id: 'cpause', label: 'Pause' }, { id: 'cfinish', label: 'Finish' }] : [{ id: 'cstart', label: el ? 'Resume' : 'Start' }, { id: 'cfinish', label: 'Finish' }], note });
  }
  if (a.type !== 'lift' || a.step === 'intro') return;
  const resting = restEnd && restEnd > now;
  if (a.step === 'done') {
    const sm = summarize(a), mins = Math.max(1, Math.round((now - a.started) / 60000)), line = `${mins} min · ${sm.sets} set${sm.sets === 1 ? '' : 's'}${sm.vol ? ' · ' + volTxt(sm.vol) : ''}`;
    const summary = { mins, sets: sm.sets, volume: volTxt(sm.vol), prs: sm.prs.length };
    if (q) return wkShow({ phase: 'feel', title: 'Last one — ' + a.name, exercise: `How did ${EX[a.items[q.idx].id].name} feel?`, detail: line, setLabel: 'Then save your workout', restEndsAtEpochMs: null, actions: FEEL_ACTS, summary, note });
    return wkShow({ phase: 'done', title: 'Workout complete 🎉', exercise: a.name, detail: line + (sm.prs.length ? ` · ${sm.prs.length} PR${sm.prs.length > 1 ? 's' : ''} 🏆` : ''), setLabel: line, restEndsAtEpochMs: null, actions: [{ id: 'finish', label: 'Save & finish' }], summary, note });
  }
  if (a.step !== 'ex') return;
  const it = a.items[a.idx], ex = EX[it.id], n = it.sets.findIndex(x => !x.done), tot = it.sets.filter(x => !x.warm).length;
  const st = n >= 0 ? it.sets[n] : null, workN = it.sets.slice(0, Math.max(n, 0)).filter(x => !x.warm).length + 1;
  const detail = st ? (st.warm ? 'Warm-up set' : `Set ${Math.min(workN, tot)}/${tot}`) + (ex.kind === 'reps' && st.w ? ` · ${dW(st.w)} ${C.uW(units())} × ${st.r}` : ex.kind === 'time' ? ` · ${st.r}s hold` : ` · ${st.r} reps`) : 'All sets done — next exercise';
  const title = a.name + ' · ' + (a.idx + 1) + '/' + a.items.length;
  if (q && q.kind === 'lift') {
    const qn = EX[a.items[q.idx].id].name, next = q.idx === a.idx ? detail : `Next: ${ex.name} · ${detail}`;
    return wkShow({ phase: 'feel', title, exercise: `How did ${qn} feel?`, detail: resting ? 'Resting — ' + next : next, setLabel: next, restEndsAtEpochMs: resting ? restEnd : null, actions: resting ? [...FEEL_ACTS, { id: 'skiprest', label: 'Skip rest' }] : FEEL_ACTS, note });
  }
  wkShow({ phase: 'ex', exId: it.id, title, exercise: ex.name, detail: resting ? 'Resting — ' + detail : detail, setLabel: detail, restEndsAtEpochMs: resting ? restEnd : null, actions: resting ? [{ id: 'rest+30', label: '+30s' }, { id: 'skiprest', label: 'Skip rest' }] : st ? [{ id: 'setdone', label: 'Set done ✓' }] : [{ id: 'nextex', label: 'Next ›' }], note });
}
// Taps from the watch app or the workout notification (live event or the native queue, see native.js wkActions).
function onAction(id, at = 0) {
  const a = ac(); if (!a || !ov) return;
  // apply each tap once: the native queue replays taps that were also delivered live, and old taps from an earlier workout
  if (at) { if (at < (a.started || 0) || at <= (a.actAt || 0)) return; mutate(() => { a.actAt = at; }); }
  if (!a.viaWatch) mutate(() => { a.viaWatch = true; });
  if (id.startsWith('feel:')) return answerFeel(id.slice(5), 'watch');
  if (a.type === 'cardio') {
    if ((id === 'cstart' && !a.cardio.runStart) || (id === 'cpause' && a.cardio.runStart)) cardioToggle();
    else if (id === 'cfinish') cardioFinish(true);
    return;
  }
  if (a.step === 'done') { if (id === 'finish') saveLog(); return; }
  if (a.step !== 'ex') return;
  askDue(); // a deadline that passed while the phone slept
  const it = a.items[a.idx];
  if (id === 'setdone') watchSet(a, it);
  else if (id === 'skiprest') clearRest();
  else if (id === 'rest+30' && $('.restbar')) { const b = $('.restbar [data-r="15"]'); b?.click(); b?.click(); }
  else if (id === 'nextex') finishEx(true);
}
// "Done set" from the watch: same as ticking the next open set on the phone (PR pop, supersets, rest), and the
// last set moves on by itself (like the phone's auto-advance) — the feel question then runs alongside the rest.
function watchSet(a, it) {
  const i = it.sets.findIndex(x => !x.done); if (i < 0) return notif();
  const st = it.sets[i]; mutate(() => { st.done = true; }); haptic(25); checkPR(it, st);
  const pi = partner(a, a.idx), p = pi != null ? a.items[pi] : null;
  if (p && pending(p) && !st.warm) { if (a.idx < pi) clearRest(); else startRest(it.rx.rest); mutate(() => { a.idx = pi; }); return draw(); }
  refreshSets();
  if (!it.sets.every(x => x.done)) startRest(st.warm ? 45 : it.rx.rest); else finishEx(true);
}
function askTick() {
  const a = ac(); if (!a) return;
  if (a.ask && !a.ask.rest) askDue();
  if (a.note && a.note.until <= Date.now()) { mutate(() => { delete a.note; }); notif(); }
}
function draw() {
  const a = ac(); if (!a || !ov) return;
  fig?.destroy(); fig = null; clearInterval(holdT);
  if (a.step === 'intro') return drawIntro(a);
  if (a.step === 'cardio') return drawCardio(a);
  if (a.step === 'done') { drawDone(a); return notif(); }
  drawEx(a);
  ov.scrollTop = 0; notif();
}
const topbar = (a, label) => `<div class="wk-top"><button class="iconbtn" data-w="menu" aria-label="Menu">${I.close}</button><div class="wk-prog"><i style="width:${a.type === 'lift' && a.items ? Math.round((a.idx + (a.step === 'ex' ? 0 : 0)) / a.items.length * 100) : 0}%"></i></div><span class="muted small" style="min-width:42px;text-align:right">${label}</span></div>`;

const RQ = [['sleep', 'Sleep last night', ['Poor', 'OK', 'Great']], ['sore', 'Muscle soreness', ['Very sore', 'A little', 'Fresh']], ['energy', 'Energy', ['Low', 'OK', 'High']]];
const loadTxt = it => { const ex = EX[it.id], w = it.sets.find(x => !x.warm)?.w; return !isBWx(ex) && w > 0 ? ` · ${dW(w)} ${C.uW(units())}${ex.equip === 'dumbbell' ? ' each' : ''}` : ''; };
function drawIntro(a) {
  const r = a.rdy || {}, rd = readiness(r);
  ov.innerHTML = `<div class="wk-in">${topbar(a, '')}<h1 style="font-size:28px;margin-bottom:4px">${C.esc(a.name)}</h1><p class="muted" style="margin-bottom:16px">${a.items.length} exercises · Week ${a.week}${isDeload(a.week) ? ' (deload)' : ''}</p>
  <div class="card rdy"><h3>How are you today? <span class="tiny">30 sec · optional</span></h3>
  ${RQ.map(([k, l, opts]) => `<div class="rdy-q"><div class="small muted">${l}</div><div class="seg">${opts.map((o, v) => `<button data-w="rdy" data-k="${k}" data-v="${v}" class="${r[k] === v ? 'on' : ''}">${o}</button>`).join('')}</div>${k === 'sleep' ? sleepHint() : ''}</div>`).join('')}
  ${rd ? `<div class="rdy-res ${rd.mode}"><b>${rd.title}</b><p class="small">${rd.msg}</p>${rd.changes.length ? `<ul class="dots small">${rd.changes.map(c => `<li>${c}</li>`).join('')}</ul>` : ''}${rd.mode === 'recover' ? '<button class="btn sm sec" data-w="walk" style="margin-top:8px">Do an easy 20-min walk instead</button>' : ''}</div>` : '<p class="tiny" style="margin-top:4px">I\'ll adjust today\'s sets and weights if you\'re run down — never upwards.</p>'}</div>
  ${warmupCard(a)}
  <div class="card"><h3>2 · Today's exercises</h3>${a.items.map((it, i) => `<div class="row" style="padding:7px 0"><span class="chip">${i + 1}</span><div class="grow"><b>${EX[it.id].name}</b><div class="muted small">${it.rx.kind === 'time' ? `${it.sets.filter(x => !x.warm).length} × ${it.rx.secs}s` : `${it.sets.filter(x => !x.warm).length} × ${it.rx.lo}–${it.rx.hi}`}${loadTxt(it)}${it.sug?.up && !it.adj ? ' <span class="up-tag">▲ heavier</span>' : ''}</div></div></div>`).join('')}</div>
  <div class="tip" style="margin-bottom:16px">Tap an exercise's animation to see exactly how to do it. Stop any exercise that causes sharp or joint pain.</div>
  <button class="btn" data-w="begin">Let's begin</button></div>`;
}
const partner = (a, i) => { const g = a.items[i]?.ss; if (!g) return null; const j = a.items.findIndex((x, k) => k !== i && x.ss === g); return j >= 0 ? j : null; };
const pending = it => !it.skipped && !(it.sets.length && it.sets.every(x => x.done));
function nextIdx(a) { for (let j = a.idx + 1; j < a.items.length; j++) if (pending(a.items[j])) return j; return null; }
function plateLine(it, ex) {
  if (ex.equip !== 'barbell') return '';
  const st = it.sets.find(x => !x.done) || it.sets[it.sets.length - 1]; if (!st?.w) return '';
  const pl = platesPerSide(st.w, units()), bar = units() === 'lb' ? '45 lb' : '20 kg';
  return pl ? `<div class="plates">Each side of the ${bar} bar: ${pl.length ? pl.map(p => `<i>${p}</i>`).join('') : '<span class="muted">empty bar</span>'}</div>` : '';
}
function drawEx(a) {
  const it = a.items[a.idx], ex = EX[it.id], s = getState(), seen = s.seen?.[it.id];
  const timeEx = ex.kind === 'time', bw = isBWx(ex);
  const curSet = it.sets.findIndex(x => !x.done);
  const pi = partner(a, a.idx), pIt = pi != null ? a.items[pi] : null;
  const last = nextIdx(a) == null && !(pIt && pending(pIt));
  const nWork = it.sets.filter(x => !x.warm).length;
  const pv = lastLog(s.logs, it.id, 1)[0];
  const upg = it.sug?.upgrade && EX[it.sug.upgrade] && allowed(EX[it.sug.upgrade], s.profile, s.plan.phase) && !a.items.some(x => x.id === it.sug.upgrade) ? EX[it.sug.upgrade] : null;
  const canSS = !pIt && a.idx < a.items.length - 1 && !a.items[a.idx + 1].ss && pending(a.items[a.idx + 1]);
  ov.innerHTML = `<div class="wk-in">${topbar(a, `${a.idx + 1} / ${a.items.length}`)}
  <div class="row sp" style="margin-bottom:10px"><div><h1 style="font-size:25px;letter-spacing:-.02em">${ex.name}</h1><div class="row wrap" style="gap:6px;margin-top:6px"><span class="chip acc">${ex.muscle}</span><span class="chip">${EQUIP_LABEL[ex.equip]}</span>${it.adj === 'deload' ? '<span class="chip warn">Deload</span>' : it.rmode ? '<span class="chip warn">Lighter today</span>' : ''}${pIt ? `<span class="chip ss">⇄ Superset · ${EX[pIt.id].name}</span>` : ''}</div></div></div>
  <div class="fig" id="fig"><div class="cue" id="cue"></div></div>
  <div class="card" style="margin:14px 0 12px;padding:14px"><div class="grid3" style="text-align:center"><div><b style="font-size:20px">${nWork}</b><div class="tiny">SETS</div></div><div><b style="font-size:20px">${timeEx ? it.rx.secs + 's' : it.rx.lo + '–' + it.rx.hi}</b><div class="tiny">${timeEx ? 'HOLD' : 'REPS'}${ex.side ? (ex.side === 'leg' ? ' / LEG' : ' / SIDE') : ''}</div></div><div><b style="font-size:20px">${pIt && a.idx < pi ? '0s' : it.rx.rest + 's'}</b><div class="tiny">REST</div></div></div>
  ${pv ? `<div class="small muted" style="margin-top:8px">Last time (${C.fmtDate(pv.d)}): <b style="color:var(--tx)">${pv.sets.filter(x => !x.warm).map(x => timeEx ? x.r + 's' : (x.w ? dW(x.w) + '×' : '') + x.r).join(' · ')}</b></div>${pv.note ? `<div class="small muted" style="margin-top:4px">📝 ${C.esc(pv.note)}</div>` : ''}` : ''}
  ${ex.tempo && !timeEx ? `<div class="hr"></div><div class="small muted">Tempo <b style="color:var(--tx)">${ex.tempo}</b> (lower · pause · lift, seconds)${it.rx.rpe ? ' · ' + rpeText(it.rmode === 'recover' ? 5 : it.rmode === 'easy' ? 7 : it.rx.rpe) : ''}</div>` : ''}</div>
  ${ex.why || ex.feel || ex.breath ? `<div class="cue-line">${ex.feel ? `<div><b>Feel it:</b> ${C.esc(ex.feel)}</div>` : ''}${ex.breath ? `<div><b>Breathe:</b> ${C.esc(ex.breath)}</div>` : ''}${ex.why && !seen ? `<div class="muted">${C.esc(ex.why)}</div>` : ''}</div>` : ''}
  ${it.sug?.note && (!bw || it.sug.mastered) ? `<div class="tip ${it.sug.up || it.sug.mastered ? '' : 'warn'}" style="margin-bottom:12px">${it.sug.up ? '📈 ' : '💡 '}${C.esc(it.sug.note)}${upg ? `<div style="margin-top:8px"><button class="btn sm" data-w="upg">Switch to ${upg.name}</button></div>` : ''}</div>` : ''}
  <details class="card" ${seen ? '' : 'open'} style="padding:14px"><summary style="font-weight:700;cursor:pointer;list-style:none;display:flex;justify-content:space-between">How to set up & do it <span class="link">▾</span></summary><div style="margin-top:12px"><ol class="steps">${ex.setup.map(x => `<li>${x}</li>`).join('')}</ol><div class="hr"></div><b class="small">Key cues</b><ul class="dots">${ex.cues.map(x => `<li>${x}</li>`).join('')}</ul><b class="small">Avoid</b><ul class="dots bad">${ex.mistakes.map(x => `<li>${x}</li>`).join('')}</ul>${ex.note ? `<div class="small muted" style="margin-top:8px">${ex.note}</div>` : ''}</div></details>
  <div class="card" style="padding:14px"><div class="setrow" style="margin-bottom:6px"><span></span>${bw ? '<div class="lbl"></div>' : `<button class="lbl unitbtn" data-w="incs" aria-label="Weight steps">${C.uW(units())}${ex.equip === 'dumbbell' ? ' each' : ''} ⚙</button>`}<div class="lbl">${timeEx ? 'sec' : 'reps'}</div><span></span></div><div id="sets">${setsHTML(it, ex, bw, timeEx, curSet)}</div>
  <div id="plates">${plateLine(it, ex)}</div>
  <div class="row" style="margin-top:8px"><button class="btn sm sec" data-w="addset">+ Set</button>${timeEx ? '<button class="btn sm" data-w="hold" style="margin-left:auto">▶ Start hold timer</button>' : ''}</div></div>
  <div class="wk-tools"><button class="btn sec sm" data-w="swap">${I.swap} Swap</button><button class="btn sec sm" data-w="skip">${I.skip} Skip</button><button class="btn sec sm ${it.note ? 'on' : ''}" data-w="note">📝 Note</button>${ex.hurt || ex.regress ? '<button class="btn sec sm" data-w="hurt">🩹 Hurts?</button>' : ''}${pIt ? '<button class="btn sec sm" data-w="ss">⇄ Unlink</button>' : canSS ? '<button class="btn sec sm" data-w="ss">⇄ Superset</button>' : ''}${explainBtn(it.id)}</div>
  <div class="row" style="margin-bottom:12px">${a.idx > 0 ? '<button class="btn sec sm" data-w="prev">‹ Back</button>' : ''}<button class="btn" data-w="next" style="flex:1">${last ? 'Finish workout' : pIt && pending(pIt) ? `Go to ${EX[pIt.id].name} ›` : 'Next exercise ›'}</button></div></div>`;
  fig = mountFigure($('#fig', ov), animOf(it.id), { cueEl: $('#cue', ov), tempo: timeEx ? '' : ex.tempo, reps: timeEx ? 0 : it.rx.hi });
}
function setsHTML(it, ex, bw, timeEx, curSet) {
  let n = 0;
  return it.sets.map((st, i) => {
    if (!st.warm) n++;
    const wv = dW(st.w);
    return `<div class="setrow ${st.warm ? 'w' : ''} ${i === curSet ? 'cur' : ''} ${st.done ? 'done' : ''}" data-i="${i}"><div class="n">${st.warm ? 'W' : n}</div>
    ${bw ? '<div class="lbl" style="text-transform:none;font-size:13px">BW</div>' : `<div class="num ${i === curSet ? 'cur' : ''}"><button data-w="step" data-f="w" data-d="-1" aria-label="Lighter">−</button><input data-f="w" inputmode="decimal" value="${wv}"><button data-w="step" data-f="w" data-d="1" aria-label="Heavier">+</button></div>`}
    <div class="num ${i === curSet ? 'cur' : ''}"><button data-w="step" data-f="r" data-d="-1">−</button><input data-f="r" inputmode="numeric" value="${st.r}"><button data-w="step" data-f="r" data-d="1">+</button></div>
    <button class="chk ${st.done ? 'on' : ''}" data-w="check" aria-label="Complete set">${I.check}</button></div>`;
  }).join('');
}
function refreshSets() { const a = ac(), it = a.items[a.idx], ex = EX[it.id]; $('#sets', ov).innerHTML = setsHTML(it, ex, isBWx(ex), ex.kind === 'time', it.sets.findIndex(x => !x.done)); const p = $('#plates', ov); if (p) p.innerHTML = plateLine(it, ex); }

function onChange(e) {
  const inp = e.target.closest('input[data-f]'); if (!inp) return;
  const a = ac(), it = a.items[a.idx], i = +inp.closest('.setrow').dataset.i, f = inp.dataset.f;
  const v = parseFloat(inp.value.replace(',', '.')); if (isNaN(v) || v < 0) return refreshSets();
  setVal(it, i, f, f === 'w' ? C.parseW(v, units()) : Math.round(v));
  refreshSets();
}
function setVal(it, i, f, v) {
  mutate(() => { it.sets[i][f] = f === 'w' ? Math.round(v * 100) / 100 : v; if (f === 'w' && !it.sets[i].warm) for (let j = i + 1; j < it.sets.length; j++) if (!it.sets[j].done && !it.sets[j].warm) it.sets[j].w = it.sets[i].w; });
}
// next/previous real load on this exercise's grid (pins, plates, dumbbells, or the user's custom step)
function nudge(ex, w, d) {
  const u = units(), pf = prefs();
  if (d > 0) return w > 0 ? roundLoad(w + loadStep(ex, w, u, pf) * 0.999, ex, u, pf, 'down') : roundLoad(loadStep(ex, 0, u, pf), ex, u, pf);
  const min = ex.equip === 'barbell' ? roundLoad(1, ex, u, pf) : loadStep(ex, 0, u, pf);
  if (w <= min + 0.01) return ex.equip === 'barbell' ? w : 0;
  return roundLoad(w - loadStep(ex, w - 0.02, u, pf) * 0.999, ex, u, pf, 'up');
}
function checkPR(it, st) {
  const ex = EX[it.id];
  if (st.warm || it.best == null || it.prShown || ex.assist || ex.kind === 'time' || !(st.r > 0)) return;
  const bw = isBWx(ex), v = bw ? st.r : C.e1rm(st.w || 0, st.r);
  if (bw ? v <= it.best : v <= it.best * 1.005) return;
  mutate(() => { it.prShown = true; });
  const u = units(), el = document.createElement('div'); el.className = 'pr-pop';
  el.innerHTML = `${mascotSVG('cheer', { size: 64 })}<div><div class="tiny">NEW PERSONAL RECORD</div><b>${ex.name}</b><span>${bw ? `${st.r} reps (best was ${it.best})` : `${dW(st.w)} ${C.uW(u)} × ${st.r} · est. max ${C.dispW(it.best, u, 0)} → ${C.dispW(v, u, 0)}`}</span></div>`;
  document.body.appendChild(el); setTimeout(() => el.remove(), 3200);
  haptic([30, 50, 30, 50, 90]); if (getState().settings.sound) beep(1175, .09, 3); confetti();
}
function autoNext(it) { setTimeout(() => { const a = ac(); if (!a || !ov || a.step !== 'ex' || a.items[a.idx] !== it || !it.sets.every(x => x.done) || document.querySelector('.sheet') || a.ask) return; finishEx(); }, 750); }

function onClick(e) {
  const b = e.target.closest('[data-w]'); if (!b) return;
  const a = ac(), w = b.dataset.w, it = a.items?.[a.idx];
  if (w === 'menu') return menu();
  if (w === 'begin') { const go = () => { if (ac() !== a) return; mutate(() => { a.step = 'ex'; }); draw(); }; if (beginGate(a, go)) return; return go(); }
  if (w === 'rdy') {
    const today = C.dayKey();
    mutate(st => { a.rdy = { ...(a.rdy || {}), [b.dataset.k]: +b.dataset.v }; if (readiness(a.rdy)) { st.readiness = st.readiness || {}; st.readiness[today] = { ...a.rdy }; const ks = Object.keys(st.readiness).sort(); ks.slice(0, Math.max(0, ks.length - 60)).forEach(k => delete st.readiness[k]); } });
    if (readiness(a.rdy) && a.items[0]?.base) mutate(() => { applyReadiness(a.items, a.rdy, units(), prefs()); });
    haptic(8); return drawIntro(a);
  }
  if (w === 'walk') { mutate(st => { st.active = null; }); close(); return startWorkout('cardio', 'cardio'); }
  if (w === 'step') {
    const row = b.closest('.setrow'), i = +row.dataset.i, f = b.dataset.f, d = +b.dataset.d, ex = EX[it.id];
    const st = it.sets[i];
    if (f === 'w') setVal(it, i, 'w', nudge(ex, st.w || 0, d));
    else setVal(it, i, 'r', Math.max(0, st.r + d * (ex.kind === 'time' ? 5 : 1)));
    haptic(6); return refreshSets();
  }
  if (w === 'check') {
    const row = b.closest('.setrow'), i = +row.dataset.i, st = it.sets[i];
    mutate(() => { st.done = !st.done; a.viaWatch = false; });
    if (!st.done) { refreshSets(); notif(); return; }
    haptic(25); checkPR(it, st);
    const pi = partner(a, a.idx), p = pi != null ? a.items[pi] : null;
    if (p && pending(p) && !st.warm) {
      // superset: A → B straight away, B → rest → A
      if (a.idx < pi) { clearRest(); toast('Superset → ' + EX[p.id].name); } else startRest(it.rx.rest);
      mutate(() => { a.idx = pi; }); draw(); return;
    }
    refreshSets();
    if (!it.sets.every(x => x.done)) startRest(st.warm ? 45 : it.rx.rest); else { clearRest(); autoNext(it); }
    notif(); return;
  }
  if (w === 'addset') { const l = it.sets[it.sets.length - 1] || { w: it.base?.w || 0, r: it.rx.hi }; mutate(() => it.sets.push({ w: l.w, r: l.r, done: false })); return refreshSets(); }
  if (w === 'skip') { mutate(() => { it.skipped = true; }); clearRest(); return nextEx(); }
  if (w === 'prev') { mutate(() => { a.idx--; }); clearRest(); return draw(); }
  if (w === 'next') { const pi = partner(a, a.idx); if (pi != null && pending(a.items[pi]) && !it.sets.every(x => x.done)) { mutate(() => { a.idx = pi; }); return draw(); } mutate(() => { a.viaWatch = false; }); return finishEx(); }
  if (w === 'swap') return swap(it);
  if (w === 'upg') return upgrade(it);
  if (w === 'note') return noteSheet(it);
  if (w === 'hurt') return hurtSheet(it);
  if (w === 'incs') return incSheet(it);
  if (w === 'ss') { const pi = partner(a, a.idx); mutate(() => { if (pi != null) { delete a.items[pi].ss; delete it.ss; } else { const g = 's' + Date.now().toString(36); it.ss = g; a.items[a.idx + 1].ss = g; } }); toast(pi != null ? 'Superset removed' : 'Superset on — alternate sets, rest after each pair'); return draw(); }
  if (w === 'hold') return holdTimer(it);
  if (w === 'finish') return saveLog();
  if (w === 'cstart') return cardioToggle();
  if (w === 'cfinish') return cardioFinish();
  if (w === 'cmin') { mutate(() => { a.cardio.mins = Math.max(5, a.cardio.mins + +b.dataset.d); }); return drawCardio(a); }
  if (w === 'cswap') return cardioSwap();
}

// watch: the move came from the watch / a notification button (phone likely in a pocket). Then the feel question never
// blocks: the workout moves on to the next exercise with a rest, the question is shown on the watch (and as a sheet on
// the phone) and is counted as "Just right" when that rest ends unanswered (or after ASK_MS when nothing follows).
// From the phone it stays the blocking sheet it always was, with ASK_MS as a safety net.
function finishEx(watch = false) {
  const a = ac(), it = a.items[a.idx], ex = EX[it.id];
  const worked = it.sets.some(x => x.done && !x.warm);
  clearRest();
  if (a.ask) answerFeel('good', 'default'); // an older question still open: settle it before the next one
  if (!worked) return nextEx();
  const needFeel = ex.kind === 'reps' && !isBWx(ex); // feel only drives rep-based loads
  if (!needFeel) mutate(() => { setSeen(it.id); });
  const pi = partner(a, a.idx), ss = pi != null;
  if (!watch) {
    if (!needFeel) return nextEx();
    mutate(() => { a.ask = { kind: 'lift', idx: a.idx, ss, at: Date.now(), until: Date.now() + ASK_MS, block: true }; });
    feelSheet(a.ask); return notif();
  }
  if (needFeel) mutate(() => { a.ask = { kind: 'lift', idx: a.idx, ss, at: Date.now() }; });
  const j = nextIdx(a);
  if (j == null) { mutate(() => { a.step = 'done'; if (a.ask) a.ask.until = Date.now() + ASK_MS; }); draw(); }
  else { mutate(() => { a.idx = j; }); draw(); startRest(it.rx.rest || 60); if (a.ask) mutate(() => { a.ask.rest = true; }); notif(); }
  if (a.ask) feelSheet(a.ask);
}
// The phone's "How did that feel?" sheet for the open question (a.ask). Closing it unanswered only drops a blocking
// (phone-mode) question, like before; a watch-mode question stays open on the watch until answered or defaulted.
function feelSheet(q) {
  closeFeel();
  const a = ac();
  if (q.kind === 'cardio') {
    const sh = feelSh = sheet(`<h2 style="margin-bottom:4px">${q.mins} min done!</h2><p class="muted small" style="margin-bottom:14px">How was the effort?</p><div class="feel"><button data-f="easy"><span>😌</span>Easy</button><button data-f="good"><span>💪</span>Just right</button><button data-f="hard"><span>🥵</span>Hard</button></div>`, { onClose: () => feelClosed(sh, q) });
    sh.el.classList.add('feel-sheet');
    sh.el.onclick = e => { const b = e.target.closest('[data-f]'); if (b) answerFeel(b.dataset.f, 'phone'); };
    return;
  }
  const nm = q.block ? (q.ss ? 'that superset' : 'that') : EX[a.items[q.idx].id].name;
  const sh = feelSh = sheet(`<h2 style="margin-bottom:4px">How did ${C.esc(nm)} feel?</h2><p class="muted small" style="margin-bottom:14px">I'll use this to set your next weight.${q.block ? '' : ' You can also answer on your watch.'}</p><div class="feel"><button data-f="easy"><span>😌</span>Too easy</button><button data-f="good"><span>💪</span>Just right</button><button data-f="hard"><span>🥵</span>Too hard</button></div><div class="row" style="margin-top:8px"><button class="btn ghost" data-f="more">+ One more set</button><button class="btn ghost" data-f="">Skip</button></div>`, { onClose: () => feelClosed(sh, q) });
  sh.el.classList.add('feel-sheet');
  sh.el.onclick = e => { const bt = e.target.closest('[data-f]'); if (bt) answerFeel(bt.dataset.f, 'phone'); };
}
function feelClosed(sh, q) {
  if (feelSh !== sh) return; feelSh = null;
  const a = ac(); if (a?.ask !== q || !q.block) return;
  mutate(() => { delete a.ask; }); notif();
}
function closeFeel() { const sh = feelSh; feelSh = null; sh?.close(); }
// how: 'phone' (sheet) | 'watch' (watch / notification button) | 'default' (no answer in time → "Just right")
function answerFeel(f, how) {
  const a = ac(), q = a?.ask; if (!q) return;
  if (q.kind === 'cardio') return cardioLog(a, q, f in FEEL ? f : 'good', how);
  const it = a.items[q.idx]; if (!it) { mutate(() => { delete a.ask; }); return notif(); }
  closeFeel();
  if (f === 'more') { // phone sheet only: back to that exercise for one more set
    const l = it.sets[it.sets.length - 1];
    mutate(() => { it.sets.push({ w: l.w, r: l.r, done: false }); delete a.ask; a.idx = q.idx; a.step = 'ex'; });
    if (q.block) { refreshSets(); return notif(); }
    clearRest(); return draw();
  }
  const v = f in FEEL ? f : null, pi = partner(a, q.idx), p = pi != null ? a.items[pi] : null;
  mutate(() => {
    it.feel = v; if (p && !p.feel && EX[p.id].kind === 'reps' && !isBWx(EX[p.id])) p.feel = v; setSeen(it.id); delete a.ask;
    if (how !== 'phone') a.note = { text: how === 'default' ? 'No answer — counted as “Just right”' : 'Saved: ' + FEEL[v], until: Date.now() + (how === 'default' ? 12e3 : 4e3) };
  });
  haptic(12);
  if (how === 'default') toast(`${EX[it.id].name}: no answer — counted as “Just right”`);
  if (q.block) setTimeout(() => { const b = ac(); if (b === a && b.step === 'ex' && b.idx === q.idx && !b.ask) nextEx(); }, 200);
  else notif();
}
// Deadline check: a question tied to a rest is due once that rest is over (ended, skipped); others after `until`.
function askDue() {
  const a = ac(), q = a?.ask; if (!q) return false;
  if (q.rest ? restEnd && restEnd > Date.now() : !(q.until && Date.now() >= q.until)) return false;
  answerFeel('good', 'default'); return true;
}
const setSeen = id => { const s = getState(); (s.seen = s.seen || {})[id] = true; };
function nextEx() {
  const a = ac(), j = nextIdx(a);
  if (j == null) { mutate(() => { a.step = 'done'; }); } else mutate(() => { a.idx = j; });
  draw();
}
const opts = a => ({ today: C.dayKey(), week: a.week, units: units() });
function replaceItem(a, it, id) {
  const s = getState(), ni = makeItem(s, { id, role: it.role }, opts(a));
  if (a.rdy && readiness(a.rdy)) applyReadiness([ni], a.rdy, units(), prefs());
  if (it.ss) ni.ss = it.ss;
  mutate(() => { Object.keys(it).forEach(k => delete it[k]); Object.assign(it, ni); });
}
function swap(it) {
  const s = getState(), cur = EX[it.id], a = ac();
  const used = new Set(a.items.map(x => x.id));
  const alts = Object.values(EX).filter(e => !used.has(e.id) && e.kind === cur.kind && allowed(e, s.profile, s.plan.phase) && (e.pattern === cur.pattern || cur.alt.includes(e.id)));
  const sh = sheet(`<h2 style="margin-bottom:6px">Swap ${cur.name}</h2><p class="muted small" style="margin-bottom:12px">Machine taken or doesn't feel right? Pick a similar exercise (this workout only).</p>${alts.length ? alts.map(e => `<button class="ex-row" data-pick="${e.id}"><div class="grow"><b>${e.name}</b><span>${e.muscle} · ${EQUIP_LABEL[e.equip]}</span></div></button>`).join('') : '<p class="muted">No alternatives available.</p>'}`);
  sh.el.onclick = ev => { const bt = ev.target.closest('[data-pick]'); if (!bt) return; replaceItem(a, it, bt.dataset.pick); sh.close(); draw(); };
}
function upgrade(it) {
  const a = ac(), from = it.id, to = it.sug.upgrade;
  replaceItem(a, it, to);
  mutate(st => { Object.values(st.plan.sessions).forEach(ss => { if (ss.items.some(x => x.id === to)) return; ss.items.forEach(x => { if (x.id === from) { x.id = to; delete x.rx; } }); }); });
  toast(`${EX[to].name} is now in your plan 💪`); haptic(20); draw();
}
function hurtSheet(it) {
  const s = getState(), ex = EX[it.id], a = ac(), rg = ex.regress && EX[ex.regress] && !a.items.some(x => x.id === ex.regress) && allowed(EX[ex.regress], s.profile, s.plan.phase) ? EX[ex.regress] : null;
  const sh = sheet(`<h2 style="margin-bottom:8px">If ${C.esc(ex.name)} hurts</h2><p class="small" style="margin-bottom:12px">${C.esc(ex.hurt || 'Stop the set. Mild muscle burn is normal; sharp, pinching or joint pain is not.')}</p><p class="tiny" style="margin-bottom:14px">Pain that persists or radiates needs a doctor or physio — don't train through it.</p>${rg ? `<button class="btn" data-x="rg">Switch to ${rg.name} (gentler)</button>` : ''}<button class="btn sec" data-x="skip" style="margin-top:8px">Skip this exercise today</button><button class="btn ghost" data-x="no" style="margin-top:4px">It's fine — continue</button>`);
  sh.el.onclick = e => { const x = e.target.closest('[data-x]')?.dataset.x; if (!x) return; sh.close(); if (x === 'rg') { replaceItem(a, it, rg.id); toast('Switched to ' + rg.name); draw(); } if (x === 'skip') { mutate(() => { it.skipped = true; }); clearRest(); nextEx(); } };
}
function noteSheet(it) {
  const sh = sheet(`<h2 style="margin-bottom:6px">Note · ${EX[it.id].name}</h2><p class="muted small" style="margin-bottom:10px">Seat height, grip, how it felt — shown next time you do this exercise.</p><textarea class="inp" id="wn" rows="3" maxlength="200" placeholder="e.g. Seat on 4, felt it in my lower back">${C.esc(it.note || '')}</textarea><button class="btn" id="wn-ok" style="margin-top:12px">Save note</button>`);
  $('#wn-ok', sh.el).onclick = () => { mutate(() => { it.note = $('#wn', sh.el).value.trim().slice(0, 200); }); sh.close(); draw(); };
}
function incSheet(it) {
  const ex = EX[it.id], u = units(), cur = prefs()[it.id]?.inc;
  const lb = u === 'lb', o = lb ? { dumbbell: [2.5, 5], barbell: [5, 10], machine: [5, 10, 15], cable: [2.5, 5, 10] }[ex.equip] || [5] : { dumbbell: [1, 2, 2.5], barbell: [1, 2.5, 5], machine: [2.5, 4.5, 5, 7], cable: [1.25, 2.5, 5] }[ex.equip] || [2.5, 5];
  const toKg = v => lb ? Math.round(C.lbToKg(v) * 1000) / 1000 : v;
  const sh = sheet(`<h2 style="margin-bottom:6px">Weight steps</h2><p class="muted small" style="margin-bottom:12px">What's the smallest jump on <b>${ex.name}</b> at your gym? I'll round suggestions and the −/+ buttons to it.</p><div class="pill-row"><button class="pill ${cur ? '' : 'on'}" data-inc="0">Auto (${+(loadStep(ex, it.base?.w || 0, u) / (lb ? C.KG_PER_LB : 1)).toFixed(2)} ${C.uW(u)})</button>${o.map(v => `<button class="pill ${cur && Math.abs(cur - toKg(v)) < 0.01 ? 'on' : ''}" data-inc="${v}">${v} ${C.uW(u)}</button>`).join('')}</div>`);
  sh.el.onclick = e => { const bt = e.target.closest('[data-inc]'); if (!bt) return; const v = +bt.dataset.inc; mutate(st => { const ep = st.exPrefs = st.exPrefs || {}, pf = ep[it.id] = { ...(ep[it.id] || {}) }; if (v) pf.inc = toKg(v); else delete pf.inc; }); sh.close(); toast('Weight steps saved ✓'); refreshSets(); };
}

// ----- rest timer -----
function clearRest() { clearInterval(restT); $('.restbar')?.remove(); restCancel(); const had = restEnd; restEnd = null; if (had && ov) { if (!askDue()) notif(); } }
function startRest(secs) {
  clearRest();
  const el = document.createElement('div'); el.className = 'restbar';
  let end = Date.now() + secs * 1000, total = secs;
  el.innerHTML = `<div class="grow"><div class="tiny" style="color:var(--acc)">REST</div><div class="t" id="rt">${C.mmss(secs)}</div></div><button class="btn sec sm" data-r="-15">−15</button><button class="btn sec sm" data-r="15">+15</button><button class="btn sm" data-r="0">Skip</button>`;
  document.body.appendChild(el); restNotify(secs); restEnd = end; notif();
  const tick = () => {
    const left = Math.ceil((end - Date.now()) / 1000);
    if (left <= 0) { clearInterval(restT); const t = $('#rt'); if (t) { t.textContent = 'Go!'; } if (getState().settings.sound) beep(988, .18, 2); if (getState().settings.vibrate) buzz([200, 80, 200]); restCancel(); restEnd = null; if (!askDue()) notif(); setTimeout(() => el.remove(), 1800); return; }
    const t = $('#rt'); if (t) t.textContent = C.mmss(left);
    if (left <= 3 && left > 0 && getState().settings.sound) beep(660, .06);
  };
  el.onclick = e => { const b = e.target.closest('[data-r]'); if (!b) return; const d = +b.dataset.r; if (d === 0) return clearRest(); end += d * 1000; restEnd = end; notif(); restNotify(Math.max(1, Math.ceil((end - Date.now()) / 1000))); tick(); };
  restT = setInterval(tick, 250);
}
// ----- timed hold -----
function holdTimer(it) {
  const i = it.sets.findIndex(x => !x.done); if (i < 0) return;
  const secs = it.sets[i].r; clearRest();
  const sh = sheet(`<div style="text-align:center"><div class="tiny" style="color:var(--acc)">HOLD · SET ${i + 1}</div><div class="timer-big" id="hc">3</div><p class="muted" id="hm">Get into position…</p><button class="btn sec" data-x style="margin-top:12px">Cancel</button></div>`, { onClose: () => clearInterval(holdT) });
  let phase = 'ready', t0 = Date.now(), count = 3;
  $('[data-x]', sh.el).onclick = () => { clearInterval(holdT); sh.close(); };
  holdT = setInterval(() => {
    const el = (Date.now() - t0) / 1000;
    if (phase === 'ready') { const c = Math.ceil(3 - el); if (c <= 0) { phase = 'hold'; t0 = Date.now(); beep(988, .2); haptic(60); $('#hm').textContent = 'Hold steady — breathe!'; } else $('#hc').textContent = c; }
    else { const left = Math.ceil(secs - el); if (left <= 0) { clearInterval(holdT); beep(988, .2, 2); haptic([150, 60, 150]); mutate(() => { it.sets[i].done = true; }); sh.close(); refreshSets(); if (!it.sets.every(x => x.done)) startRest(it.rx.rest); } else $('#hc').textContent = left; }
  }, 200);
}

// ----- cardio -----
function drawCardio(a) {
  const c = a.cardio, ex = EX[c.id], s = getState();
  ov.innerHTML = `<div class="wk-in">${topbar(a, '')}<h1 style="font-size:26px;margin-bottom:10px">${ex.name}</h1><div class="fig" id="fig"></div>
  <div class="card" style="margin:14px 0"><div class="timer-big" id="ct">${C.mmss(c.elapsed)}</div><div class="center muted small" style="text-align:center">Target <b style="color:var(--tx)">${c.mins} min</b> · easy pace (Zone 2 — you can talk in sentences)</div>
  <div class="row" style="margin-top:12px;justify-content:center"><button class="btn sec sm" data-w="cmin" data-d="-5">−5 min</button><button class="btn sec sm" data-w="cmin" data-d="5">+5 min</button></div></div>
  <button class="btn" data-w="cstart" id="cs">${c.runStart ? 'Pause' : c.elapsed ? 'Resume' : 'Start timer'}</button>
  <div class="row" style="margin:10px 0 14px"><button class="btn sec sm" data-w="cswap">${I.swap} ${(s.profile.equip || 'gym') === 'gym' ? 'Change machine' : 'Change activity'}</button><button class="btn sec sm" data-w="cfinish" style="margin-left:auto">Finish</button></div>
  <details class="card" style="padding:14px" open><summary style="font-weight:700;list-style:none">Setup & tips</summary><div style="margin-top:12px"><ol class="steps">${ex.setup.map(x => `<li>${x}</li>`).join('')}</ol><ul class="dots">${ex.cues.map(x => `<li>${x}</li>`).join('')}</ul></div></details>
  <div class="tip">Warm up for the first 3–5 minutes at an easier pace. Finish with a slow 2-minute cool-down.</div></div>`;
  fig = mountFigure($('#fig', ov), animOf(c.id));
  clearInterval(cardioT);
  const upd = () => { const e = c.elapsed + (c.runStart ? (Date.now() - c.runStart) / 1000 : 0); const t = $('#ct'); if (t) t.textContent = C.mmss(e); if (c.runStart && e >= c.mins * 60 && !c.beeped) { c.beeped = true; beep(988, .2, 3); haptic([300, 100, 300]); toast('Target reached — great job!'); } };
  cardioT = setInterval(upd, 500);
  notif();
}
function cardioToggle() { const a = ac(), c = a.cardio; mutate(() => { if (c.runStart) { c.elapsed += (Date.now() - c.runStart) / 1000; c.runStart = null; } else c.runStart = Date.now(); }); drawCardio(a); }
function cardioSwap() {
  const s = getState(), a = ac(), opts = s.plan.cardioOptions;
  const sh = sheet(`<h2 style="margin-bottom:10px">Choose cardio</h2>${[...new Set([...opts, ...cardioChoices(s.profile), ...((s.profile.equip || 'gym') === 'gym' ? ['brisk-walk', 'stationary-bike', 'elliptical', 'rowing-machine'] : ['brisk-walk'])])].filter(id => EX[id]).map(id => `<button class="ex-row" data-pick="${id}"><div class="grow"><b>${EX[id].name}</b><span>${[EX[id].impact === 'low' && 'Low impact', EX[id].needs].filter(Boolean).join(' · ')}</span></div></button>`).join('')}`);
  sh.el.onclick = e => { const b = e.target.closest('[data-pick]'); if (!b) return; mutate(() => { a.cardio.id = b.dataset.pick; }); sh.close(); drawCardio(a); };
}
// Effort question, then the log is saved. From the watch it never blocks: unanswered after ASK_MS → "Just right".
function cardioFinish(watch = false) {
  const a = ac(), c = a.cardio;
  if (a.ask) { if (!feelSh) feelSheet(a.ask); return notif(); }
  const el = cardioEl(c), mins = Math.max(1, Math.round(el / 60));
  mutate(() => { a.ask = { kind: 'cardio', at: Date.now(), until: Date.now() + ASK_MS, mins, el: Math.round(el), block: !watch }; if (watch) a.viaWatch = true; });
  feelSheet(a.ask); notif();
}
function cardioLog(a, q, f, how) {
  const c = a.cardio; closeFeel();
  mutate(st => { st.logs.push({ id: Date.now().toString(36), d: C.dayKey(), type: 'cardio', sessionKey: 'cardio', name: EX[c.id].name, mins: q.mins, feel: f, durationSec: q.el, exercises: [], volume: 0 }); st.active = null; });
  confetti(); haptic([30, 40, 30]); toast(how === 'default' ? `${q.mins} min logged ✓ (effort counted as “Just right”)` : `${q.mins} min logged ✓`);
  pushWidgets(true); close();
}

// ----- summary -----
function summarize(a) {
  const s = getState(), u = units(); let vol = 0, sets = 0; const prs = [], prd = [], exs = [];
  a.items.forEach(it => {
    const work = it.sets.filter(x => x.done && !x.warm); if (!work.length) return;
    const ex = EX[it.id]; sets += work.length;
    if (ex.kind === 'reps') { work.forEach(x => { vol += (x.w || 0) * x.r; }); }
    const val = x => ex.kind === 'reps' && x.w && !ex.assist ? C.e1rm(x.w, x.r) : x.r;
    const top = work.reduce((m, x) => (val(x) > val(m) ? x : m), work[0]), best = val(top);
    const prior = s.logs.flatMap(l => l.exercises || []).filter(e => e.id === it.id).flatMap(e => e.sets.filter(x => !x.warm)).map(val);
    if (prior.length && best > Math.max(...prior) + 0.01) { prs.push(ex.name); prd.push(`<b>${ex.name}</b> — ${ex.kind === 'time' ? top.r + 's' : (top.w && !isBWx(ex) ? dW(top.w) + ' ' + C.uW(u) + ' × ' : '') + top.r + (ex.kind === 'time' ? '' : ' reps')}`); }
    exs.push(logEntry(it));
  });
  return { vol, sets, prs, prd, exs };
}
function drawDone(a) {
  const sm = summarize(a), dur = Math.round((Date.now() - a.started) / 1000);
  const u = units(), skipped = a.items.filter(x => x.skipped).length;
  ov.innerHTML = `<div class="wk-in"><div style="text-align:center;padding:30px 0 10px"><div class="mz-hero">${mascotSVG(sm.prs.length ? 'cheer' : 'celebrate', { size: 150 })}</div><h1 style="font-size:30px;margin:6px 0">Workout complete!</h1><p class="muted">${C.esc(a.name)}${a.items.some(x => x.rmode) ? ' · adjusted for recovery' : ''}</p></div>
  <div class="grid3" style="margin:14px 0"><div class="stat"><b>${Math.max(1, Math.round(dur / 60))}</b><span>minutes</span></div><div class="stat"><b>${sm.sets}</b><span>sets</span></div><div class="stat"><b>${sm.vol ? Math.round(u === 'lb' ? C.kgToLb(sm.vol) : sm.vol).toLocaleString() : '–'}</b><span>${C.uW(u)} lifted</span></div></div>
  ${sm.prs.length ? `<div class="card pr-card"><h3>🏆 ${sm.prs.length} new personal record${sm.prs.length > 1 ? 's' : ''}</h3><ul class="dots">${sm.prd.map(p => `<li>${p}</li>`).join('')}</ul></div>` : ''}
  ${skipped ? `<p class="small muted" style="margin-bottom:10px">${skipped} exercise${skipped > 1 ? 's' : ''} skipped — no problem, your progression just waits for next time.</p>` : ''}
  <div class="tip" style="margin-bottom:14px">Eat protein within a few hours, drink water, and sleep well — that's when you grow stronger. Your next weights are already updated based on today.</div>
  ${cooldownButton()}<button class="btn" data-w="finish">Save workout</button></div>`;
  confetti(); haptic([40, 60, 40]);
}
function saveLog() {
  if (ac()?.ask) answerFeel('good', 'default'); // last exercise's feel still open (watch flow): default it first
  const a = ac(), sm = summarize(a), rd = readiness(a.rdy);
  mutate(st => { st.logs.push({ id: Date.now().toString(36), d: C.dayKey(), type: 'lift', sessionKey: a.key, name: a.name, durationSec: Math.round((Date.now() - a.started) / 1000), exercises: sm.exs, volume: Math.round(sm.vol), prs: sm.prs, week: a.week, ...(rd && rd.mode !== 'normal' ? { rdy: rd.mode } : {}) }); st.active = null; });
  toast('Workout saved ✓'); pushWidgets(true); close();
}
async function menu() {
  const sh = sheet(`<h2 style="margin-bottom:12px">Workout</h2><button class="btn sec" data-m="pause" style="margin-bottom:10px">Pause & exit (resume later)</button><button class="btn danger" data-m="discard" style="margin-bottom:10px">Discard workout</button><button class="btn ghost" data-m="x">Keep going</button>`);
  sh.el.onclick = async e => { const m = e.target.closest('[data-m]')?.dataset.m; if (!m) return; sh.close(); if (m === 'pause') { const a = ac(); if (a?.cardio?.runStart) mutate(() => { a.cardio.elapsed += (Date.now() - a.cardio.runStart) / 1000; a.cardio.runStart = null; }); close(); } if (m === 'discard') { mutate(st => { st.active = null; }); close(); } };
}
