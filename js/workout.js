import { $, $$, I, toast, sheet, confirmSheet, haptic, beep, confetti, wakeLock } from './ui.js';
import { getState, mutate, save, latestWeight } from './store.js';
import * as C from './calc.js';
import { EX, EQUIP_LABEL } from './exercises.js';
import { weekNumber, prescribe, suggestLoad, lastLog, warmupFor, rpeText, allowed, isDeload } from './plan.js';
import { mountFigure } from './figure.js';
import { A, go, render } from './core.js';
import { mascotSVG } from './mascot.js';
import { cardioMinutes, animOf } from './views1.js';
import { restNotify, restCancel, buzz, wkShow, wkHide, wkActions } from './native.js';

let ov = null, fig = null, restT = null, holdT = null, cardioT = null;
const ac = () => getState().active;
const units = () => getState().settings.units;
const stepDisp = ex => units() === 'lb' ? (ex.inc >= 2 ? 5 : 2) : ex.inc;
const dW = kg => C.dispW(kg, units(), 1);

export function startWorkout(key, type) {
  const s = getState(), p = s.profile, wk = weekNumber(s.plan);
  if (s.active && !confirm('Replace your unfinished workout?')) return resumeWorkout();
  if (type === 'cardio') {
    const id = (s.plan.cardioOptions || [s.plan.cardio])[0] === s.plan.cardio ? s.plan.cardio : s.plan.cardio;
    mutate(st => { st.active = { key: 'cardio', type: 'cardio', name: 'Cardio', started: Date.now(), step: 'cardio', cardio: { id, mins: cardioMinutes(wk, p), elapsed: 0, runStart: null } }; });
  } else {
    const sess = s.plan.sessions[key], items = sess.items.map((it, n) => {
      const rx = prescribe(it, wk, s.plan.phase, p), ex = EX[it.id], sug = suggestLoad(s, it.id, rx), prev = lastLog(s.logs, it.id, 1)[0];
      const prevSets = prev ? prev.sets.filter(x => !x.warm) : [];
      const sets = [];
      if (n === 0 && it.role === 'c' && ex.kind === 'reps' && sug.w > 0) { const w = warmupFor(sug.w, ex); if (w) sets.push({ w: w.w, r: w.r, warm: true, done: false }); }
      for (let i = 0; i < rx.sets; i++) sets.push({ w: ex.kind === 'reps' ? sug.w : 0, r: ex.kind === 'time' ? rx.secs : Math.min(rx.hi, Math.max(rx.lo, prevSets[i]?.r ?? rx.hi)), done: false });
      return { id: it.id, role: it.role, rx, sug: { note: sug.note, first: !!sug.first, up: !!sug.up }, sets, feel: null, skipped: false };
    });
    mutate(st => { st.active = { key, type: 'lift', name: sess.name, started: Date.now(), step: 'intro', idx: 0, items, week: wk }; });
  }
  open();
}
export function resumeWorkout() { if (ac()) open(); }

function open() {
  if (ov) ov.remove();
  ov = document.createElement('div'); ov.className = 'wk'; document.body.appendChild(ov);
  document.body.style.overflow = 'hidden';
  wakeLock(true);
  wkActions(onAction).then(f => { offActs = f; });
  ov.addEventListener('click', onClick); ov.addEventListener('change', onChange);
  draw();
}
function close() {
  clearInterval(restT); clearInterval(holdT); clearInterval(cardioT); $('.restbar')?.remove(); fig?.destroy(); fig = null;
  wkHide(); offActs?.(); offActs = null; restEnd = null;
  ov?.remove(); ov = null; document.body.style.overflow = ''; wakeLock(false);
  render();
}

let restEnd = null, offActs = null;
function notif() {
  const a = ac(); if (!a || a.type !== 'lift' || a.step !== 'ex') return;
  const it = a.items[a.idx], ex = EX[it.id], n = it.sets.findIndex(x => !x.done), tot = it.sets.filter(x => !x.warm).length;
  const st = n >= 0 ? it.sets[n] : null, workN = it.sets.slice(0, Math.max(n, 0)).filter(x => !x.warm).length + 1;
  const detail = st ? (st.warm ? 'Warm-up set' : `Set ${Math.min(workN, tot)}/${tot}`) + (ex.kind === 'reps' && st.w ? ` · ${dW(st.w)} ${C.uW(units())} × ${st.r}` : ex.kind === 'time' ? ` · ${st.r}s hold` : ` · ${st.r} reps`) : 'All sets done — next exercise';
  const resting = restEnd && restEnd > Date.now();
  wkShow({ title: a.name + ' · ' + (a.idx + 1) + '/' + a.items.length, exercise: ex.name, detail: resting ? 'Resting — ' + detail : detail, setLabel: detail, restEndsAtEpochMs: resting ? restEnd : null, actions: resting ? [{ id: 'rest+30', label: '+30s' }, { id: 'skiprest', label: 'Skip rest' }] : st ? [{ id: 'setdone', label: 'Set done ✓' }] : [{ id: 'nextex', label: 'Next ›' }] });
}
function onAction(id) {
  const a = ac(); if (!a || !ov || a.step !== 'ex') return; const it = a.items[a.idx];
  if (id === 'setdone') { const i = it.sets.findIndex(x => !x.done); if (i < 0) return; const st = it.sets[i]; mutate(() => { st.done = true; }); haptic(25); refreshSets(); if (!it.sets.every(x => x.done)) startRest(st.warm ? 45 : it.rx.rest); else { clearRest(); notif(); } }
  else if (id === 'skiprest') clearRest();
  else if (id === 'rest+30' && $('.restbar')) { const b = $('.restbar [data-r="15"]'); b?.click(); b?.click(); }
  else if (id === 'nextex') finishEx();
}
function draw() {
  const a = ac(); if (!a || !ov) return;
  fig?.destroy(); fig = null; clearInterval(holdT);
  if (a.step === 'intro') return drawIntro(a);
  if (a.step === 'cardio') return drawCardio(a);
  if (a.step === 'done') return drawDone(a);
  drawEx(a);
  ov.scrollTop = 0; notif();
}
const topbar = (a, label) => `<div class="wk-top"><button class="iconbtn" data-w="menu" aria-label="Menu">${I.close}</button><div class="wk-prog"><i style="width:${a.type === 'lift' && a.items ? Math.round((a.idx + (a.step === 'ex' ? 0 : 0)) / a.items.length * 100) : 0}%"></i></div><span class="muted small" style="min-width:42px;text-align:right">${label}</span></div>`;

function drawIntro(a) {
  ov.innerHTML = `<div class="wk-in">${topbar(a, '')}<h1 style="font-size:28px;margin-bottom:4px">${C.esc(a.name)}</h1><p class="muted" style="margin-bottom:16px">${a.items.length} exercises · Week ${a.week}${isDeload(a.week) ? ' (deload)' : ''}</p>
  <div class="card"><h3>1 · Warm up (5 min)</h3><ul class="dots"><li>2–3 min easy walk or bike to raise your heart rate</li><li>10 arm circles each way, 10 bodyweight squats, 10 hip hinges</li><li>Your first exercise includes a lighter warm-up set automatically</li></ul></div>
  <div class="card"><h3>2 · Today's exercises</h3>${a.items.map((it, i) => `<div class="row" style="padding:7px 0"><span class="chip">${i + 1}</span><div class="grow"><b>${EX[it.id].name}</b><div class="muted small">${it.rx.kind === 'time' ? `${it.rx.sets} × ${it.rx.secs}s` : `${it.rx.sets} × ${it.rx.lo}–${it.rx.hi}`}</div></div></div>`).join('')}</div>
  <div class="tip" style="margin-bottom:16px">Tap an exercise's animation to see exactly how to do it. Stop any exercise that causes sharp or joint pain.</div>
  <button class="btn" data-w="begin">Let's begin</button></div>`;
}

function drawEx(a) {
  const it = a.items[a.idx], ex = EX[it.id], s = getState(), seen = s.seen?.[it.id];
  const timeEx = ex.kind === 'time', bw = ex.equip === 'bodyweight' || ex.bw || timeEx;
  const curSet = it.sets.findIndex(x => !x.done);
  const last = a.idx === a.items.length - 1;
  ov.innerHTML = `<div class="wk-in">${topbar(a, `${a.idx + 1} / ${a.items.length}`)}
  <div class="row sp" style="margin-bottom:10px"><div><h1 style="font-size:25px;letter-spacing:-.02em">${ex.name}</h1><div class="row wrap" style="gap:6px;margin-top:6px"><span class="chip acc">${ex.muscle}</span><span class="chip">${EQUIP_LABEL[ex.equip]}</span></div></div></div>
  <div class="fig" id="fig"><div class="cue" id="cue"></div></div>
  <div class="card" style="margin:14px 0 12px;padding:14px"><div class="grid3" style="text-align:center"><div><b style="font-size:20px">${it.rx.sets}</b><div class="tiny">SETS</div></div><div><b style="font-size:20px">${timeEx ? it.rx.secs + 's' : it.rx.lo + '–' + it.rx.hi}</b><div class="tiny">${timeEx ? 'HOLD' : 'REPS'}</div></div><div><b style="font-size:20px">${it.rx.rest}s</b><div class="tiny">REST</div></div></div>
  ${(() => { const pv = lastLog(s.logs, it.id, 1)[0]; return pv ? `<div class="small muted" style="margin-top:8px">Last time (${C.fmtDate(pv.d)}): <b style="color:var(--tx)">${pv.sets.filter(x => !x.warm).map(x => timeEx ? x.r + 's' : (x.w ? dW(x.w) + '×' : '') + x.r).join(' · ')}</b></div>` : ''; })()}
  ${ex.tempo && !timeEx ? `<div class="hr"></div><div class="small muted">Tempo <b style="color:var(--tx)">${ex.tempo}</b> (lower · pause · lift, seconds)${it.rx.rpe ? ' · ' + rpeText(it.rx.rpe) : ''}</div>` : ''}</div>
  ${it.sug.note && !bw ? `<div class="tip ${it.sug.up ? '' : 'warn'}" style="margin-bottom:12px">${it.sug.up ? '📈 ' : '💡 '}${it.sug.note}</div>` : ''}
  <details class="card" ${seen ? '' : 'open'} style="padding:14px"><summary style="font-weight:700;cursor:pointer;list-style:none;display:flex;justify-content:space-between">How to set up & do it <span class="link">▾</span></summary><div style="margin-top:12px"><ol class="steps">${ex.setup.map(x => `<li>${x}</li>`).join('')}</ol><div class="hr"></div><b class="small">Key cues</b><ul class="dots">${ex.cues.map(x => `<li>${x}</li>`).join('')}</ul><b class="small">Avoid</b><ul class="dots bad">${ex.mistakes.map(x => `<li>${x}</li>`).join('')}</ul>${ex.note ? `<div class="small muted" style="margin-top:8px">${ex.note}</div>` : ''}</div></details>
  <div class="card" style="padding:14px"><div class="setrow" style="margin-bottom:6px"><span></span><div class="lbl">${bw ? '' : C.uW(units())}</div><div class="lbl">${timeEx ? 'sec' : 'reps'}</div><span></span></div><div id="sets">${setsHTML(it, ex, bw, timeEx, curSet)}</div>
  <div class="row" style="margin-top:8px"><button class="btn sm sec" data-w="addset">+ Set</button>${timeEx ? '<button class="btn sm" data-w="hold" style="margin-left:auto">▶ Start hold timer</button>' : ''}</div></div>
  <div class="row" style="margin-bottom:12px"><button class="btn sec sm" data-w="swap">${I.swap} Swap</button><button class="btn sec sm" data-w="skip">${I.skip} Skip</button><div style="flex:1"></div>${a.idx > 0 ? '<button class="btn sec sm" data-w="prev">‹ Back</button>' : ''}</div>
  <button class="btn" data-w="next">${last ? 'Finish workout' : 'Next exercise ›'}</button></div>`;
  fig = mountFigure($('#fig', ov), animOf(it.id), { cueEl: $('#cue', ov) });
}
function setsHTML(it, ex, bw, timeEx, curSet) {
  let n = 0;
  return it.sets.map((st, i) => {
    if (!st.warm) n++;
    const wv = dW(st.w);
    return `<div class="setrow ${st.warm ? 'w' : ''} ${i === curSet ? 'cur' : ''} ${st.done ? 'done' : ''}" data-i="${i}"><div class="n">${st.warm ? 'W' : n}</div>
    ${bw ? '<div class="lbl" style="text-transform:none;font-size:13px">BW</div>' : `<div class="num ${i === curSet ? 'cur' : ''}"><button data-w="step" data-f="w" data-d="-1">−</button><input data-f="w" inputmode="decimal" value="${wv}"><button data-w="step" data-f="w" data-d="1">+</button></div>`}
    <div class="num ${i === curSet ? 'cur' : ''}"><button data-w="step" data-f="r" data-d="-1">−</button><input data-f="r" inputmode="numeric" value="${st.r}"><button data-w="step" data-f="r" data-d="1">+</button></div>
    <button class="chk ${st.done ? 'on' : ''}" data-w="check" aria-label="Complete set">${I.check}</button></div>`;
  }).join('');
}
function refreshSets() { const a = ac(), it = a.items[a.idx], ex = EX[it.id]; $('#sets', ov).innerHTML = setsHTML(it, ex, ex.equip === 'bodyweight' || ex.bw || ex.kind === 'time', ex.kind === 'time', it.sets.findIndex(x => !x.done)); }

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

function onClick(e) {
  const b = e.target.closest('[data-w]'); if (!b) return;
  const a = ac(), w = b.dataset.w, it = a.items?.[a.idx];
  if (w === 'menu') return menu();
  if (w === 'begin') { mutate(() => { a.step = 'ex'; }); return draw(); }
  if (w === 'step') {
    const row = b.closest('.setrow'), i = +row.dataset.i, f = b.dataset.f, d = +b.dataset.d, ex = EX[it.id];
    const st = it.sets[i];
    if (f === 'w') { const nv = Math.max(0, C.parseW(+dW(st.w) + d * stepDisp(ex), units())); setVal(it, i, 'w', nv); }
    else setVal(it, i, 'r', Math.max(0, st.r + d * (ex.kind === 'time' ? 5 : 1)));
    haptic(6); return refreshSets();
  }
  if (w === 'check') {
    const row = b.closest('.setrow'), i = +row.dataset.i, st = it.sets[i];
    const ex = EX[it.id];
    mutate(() => { st.done = !st.done; });
    if (st.done) { haptic(25); const lastSet = it.sets.every(x => x.done); refreshSets(); if (!lastSet) startRest(st.warm ? 45 : it.rx.rest); else { clearRest(); toast('Exercise complete — nice work!'); } }
    else refreshSets();
    notif();
    return;
  }
  if (w === 'addset') { const l = it.sets[it.sets.length - 1]; mutate(() => it.sets.push({ w: l.w, r: l.r, done: false })); return refreshSets(); }
  if (w === 'skip') { mutate(() => { it.skipped = true; }); return nextEx(); }
  if (w === 'prev') { mutate(() => { a.idx--; }); clearRest(); return draw(); }
  if (w === 'next') return finishEx();
  if (w === 'swap') return swap(it);
  if (w === 'hold') return holdTimer(it);
  if (w === 'finish') return saveLog();
  if (w === 'cstart') return cardioToggle();
  if (w === 'cfinish') return cardioFinish();
  if (w === 'cmin') { mutate(() => { a.cardio.mins = Math.max(5, a.cardio.mins + +b.dataset.d); }); return drawCardio(a); }
  if (w === 'cswap') return cardioSwap();
}

function finishEx() {
  const a = ac(), it = a.items[a.idx], ex = EX[it.id];
  const worked = it.sets.some(x => x.done && !x.warm);
  clearRest();
  if (!worked) return nextEx();
  if (ex.kind !== 'reps' || ex.equip === 'bodyweight' || ex.bw) { mutate(() => { setSeen(it.id); }); return nextEx(); }
  const sh = sheet(`<h2 style="margin-bottom:4px">How did that feel?</h2><p class="muted small" style="margin-bottom:14px">I'll use this to set your next weight.</p><div class="feel"><button data-f="easy"><span>😌</span>Too easy</button><button data-f="good"><span>💪</span>Just right</button><button data-f="hard"><span>🥵</span>Too hard</button></div><button class="btn ghost" data-f="" style="margin-top:8px">Skip</button>`);
  sh.el.onclick = e => { const bt = e.target.closest('[data-f]'); if (!bt) return; mutate(() => { it.feel = bt.dataset.f || null; setSeen(it.id); }); haptic(12); sh.close(); setTimeout(nextEx, 200); };
}
const setSeen = id => { const s = getState(); (s.seen = s.seen || {})[id] = true; };
function nextEx() {
  const a = ac();
  if (a.idx >= a.items.length - 1) { mutate(() => { a.step = 'done'; }); } else mutate(() => { a.idx++; });
  draw();
}
function swap(it) {
  const s = getState(), cur = EX[it.id], a = ac();
  const used = new Set(a.items.map(x => x.id));
  const alts = Object.values(EX).filter(e => !used.has(e.id) && e.kind === cur.kind && allowed(e, s.profile, s.plan.phase) && (e.pattern === cur.pattern || cur.alt.includes(e.id)));
  const sh = sheet(`<h2 style="margin-bottom:6px">Swap ${cur.name}</h2><p class="muted small" style="margin-bottom:12px">Machine taken or doesn't feel right? Pick a similar exercise (this workout only).</p>${alts.length ? alts.map(e => `<button class="ex-row" data-pick="${e.id}"><div class="grow"><b>${e.name}</b><span>${e.muscle} · ${EQUIP_LABEL[e.equip]}</span></div></button>`).join('') : '<p class="muted">No alternatives available.</p>'}`);
  sh.el.onclick = ev => { const bt = ev.target.closest('[data-pick]'); if (!bt) return; const id = bt.dataset.pick, rx = prescribe({ id, role: it.role }, a.week, s.plan.phase, s.profile), sug = suggestLoad(s, id, rx), ex = EX[id];
    mutate(() => { it.id = id; it.rx = rx; it.sug = { note: sug.note, first: !!sug.first, up: !!sug.up }; it.sets = Array.from({ length: rx.sets }, () => ({ w: ex.kind === 'reps' ? sug.w : 0, r: ex.kind === 'time' ? rx.secs : rx.hi, done: false })); });
    sh.close(); draw(); };
}

// ----- rest timer -----
function clearRest() { clearInterval(restT); $('.restbar')?.remove(); restCancel(); const had = restEnd; restEnd = null; if (had && ov) notif(); }
function startRest(secs) {
  clearRest();
  const el = document.createElement('div'); el.className = 'restbar';
  let end = Date.now() + secs * 1000, total = secs;
  el.innerHTML = `<div class="grow"><div class="tiny" style="color:var(--acc)">REST</div><div class="t" id="rt">${C.mmss(secs)}</div></div><button class="btn sec sm" data-r="-15">−15</button><button class="btn sec sm" data-r="15">+15</button><button class="btn sm" data-r="0">Skip</button>`;
  document.body.appendChild(el); restNotify(secs); restEnd = end; notif();
  const tick = () => {
    const left = Math.ceil((end - Date.now()) / 1000);
    if (left <= 0) { clearInterval(restT); const t = $('#rt'); if (t) { t.textContent = 'Go!'; } if (getState().settings.sound) beep(988, .18, 2); if (getState().settings.vibrate) buzz([200, 80, 200]); restCancel(); restEnd = null; notif(); setTimeout(() => el.remove(), 1800); return; }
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
  <div class="row" style="margin:10px 0 14px"><button class="btn sec sm" data-w="cswap">${I.swap} Change machine</button><button class="btn sec sm" data-w="cfinish" style="margin-left:auto">Finish</button></div>
  <details class="card" style="padding:14px" open><summary style="font-weight:700;list-style:none">Setup & tips</summary><div style="margin-top:12px"><ol class="steps">${ex.setup.map(x => `<li>${x}</li>`).join('')}</ol><ul class="dots">${ex.cues.map(x => `<li>${x}</li>`).join('')}</ul></div></details>
  <div class="tip">Warm up for the first 3–5 minutes at an easier pace. Finish with a slow 2-minute cool-down.</div></div>`;
  fig = mountFigure($('#fig', ov), animOf(c.id));
  clearInterval(cardioT);
  const upd = () => { const e = c.elapsed + (c.runStart ? (Date.now() - c.runStart) / 1000 : 0); const t = $('#ct'); if (t) t.textContent = C.mmss(e); if (c.runStart && e >= c.mins * 60 && !c.beeped) { c.beeped = true; beep(988, .2, 3); haptic([300, 100, 300]); toast('Target reached — great job!'); } };
  cardioT = setInterval(upd, 500);
}
function cardioToggle() { const a = ac(), c = a.cardio; mutate(() => { if (c.runStart) { c.elapsed += (Date.now() - c.runStart) / 1000; c.runStart = null; } else c.runStart = Date.now(); }); drawCardio(a); }
function cardioSwap() {
  const s = getState(), a = ac(), opts = s.plan.cardioOptions;
  const sh = sheet(`<h2 style="margin-bottom:10px">Choose cardio</h2>${[...new Set([...opts, 'brisk-walk', 'stationary-bike', 'elliptical', 'rowing-machine'])].map(id => `<button class="ex-row" data-pick="${id}"><div class="grow"><b>${EX[id].name}</b><span>${EX[id].impact === 'low' ? 'Low impact' : ''}</span></div></button>`).join('')}`);
  sh.el.onclick = e => { const b = e.target.closest('[data-pick]'); if (!b) return; mutate(() => { a.cardio.id = b.dataset.pick; }); sh.close(); drawCardio(a); };
}
function cardioFinish() {
  const a = ac(), c = a.cardio; const el = c.elapsed + (c.runStart ? (Date.now() - c.runStart) / 1000 : 0);
  const mins = Math.max(1, Math.round(el / 60));
  const sh = sheet(`<h2 style="margin-bottom:4px">${mins} min done!</h2><p class="muted small" style="margin-bottom:14px">How was the effort?</p><div class="feel"><button data-f="easy"><span>😌</span>Easy</button><button data-f="good"><span>💪</span>Just right</button><button data-f="hard"><span>🥵</span>Hard</button></div>`);
  sh.el.onclick = e => { const b = e.target.closest('[data-f]'); if (!b) return; sh.close(); mutate(st => { st.logs.push({ id: Date.now().toString(36), d: C.dayKey(), type: 'cardio', sessionKey: 'cardio', name: EX[c.id].name, mins, feel: b.dataset.f, durationSec: Math.round(el), exercises: [], volume: 0 }); st.active = null; }); confetti(); haptic([30, 40, 30]); toast(`${mins} min logged ✓`); close(); };
}

// ----- summary -----
function summarize(a) {
  const s = getState(); let vol = 0, sets = 0; const prs = [], exs = [];
  a.items.forEach(it => {
    const work = it.sets.filter(x => x.done && !x.warm); if (!work.length) return;
    const ex = EX[it.id]; sets += work.length;
    if (ex.kind === 'reps') { work.forEach(x => { vol += (x.w || 0) * x.r; }); }
    let best = Math.max(...work.map(x => ex.kind === 'reps' && x.w ? C.e1rm(x.w, x.r) : x.r));
    const prior = s.logs.flatMap(l => l.exercises || []).filter(e => e.id === it.id).flatMap(e => e.sets.filter(x => !x.warm)).map(x => ex.kind === 'reps' && x.w ? C.e1rm(x.w, x.r) : x.r);
    if (prior.length && best > Math.max(...prior) + 0.01) prs.push(ex.name);
    exs.push({ id: it.id, sets: it.sets.filter(x => x.done).map(x => ({ w: x.w, r: x.r, warm: !!x.warm })), feel: it.feel });
  });
  return { vol, sets, prs, exs };
}
function drawDone(a) {
  const sm = summarize(a), dur = Math.round((Date.now() - a.started) / 1000);
  const u = units();
  ov.innerHTML = `<div class="wk-in"><div style="text-align:center;padding:30px 0 10px"><div class="mz-hero">${mascotSVG(sm.prs.length ? 'cheer' : 'celebrate', { size: 150 })}</div><h1 style="font-size:30px;margin:6px 0">Workout complete!</h1><p class="muted">${C.esc(a.name)}</p></div>
  <div class="grid3" style="margin:14px 0"><div class="stat"><b>${Math.max(1, Math.round(dur / 60))}</b><span>minutes</span></div><div class="stat"><b>${sm.sets}</b><span>sets</span></div><div class="stat"><b>${sm.vol ? Math.round(u === 'lb' ? C.kgToLb(sm.vol) : sm.vol).toLocaleString() : '–'}</b><span>${C.uW(u)} lifted</span></div></div>
  ${sm.prs.length ? `<div class="card" style="border-color:rgba(255,179,71,.45)"><h3>🎖 New personal records</h3><ul class="dots">${sm.prs.map(p => `<li>${p}</li>`).join('')}</ul></div>` : ''}
  <div class="tip" style="margin-bottom:14px">Eat protein within a few hours, drink water, and sleep well — that's when you grow stronger. Your next weights are already updated based on today.</div>
  <button class="btn" data-w="finish">Save workout</button></div>`;
  confetti(); haptic([40, 60, 40]);
}
function saveLog() {
  const a = ac(), sm = summarize(a);
  mutate(st => { st.logs.push({ id: Date.now().toString(36), d: C.dayKey(), type: 'lift', sessionKey: a.key, name: a.name, durationSec: Math.round((Date.now() - a.started) / 1000), exercises: sm.exs, volume: Math.round(sm.vol), prs: sm.prs, week: a.week }); st.active = null; });
  toast('Workout saved ✓'); close();
}
async function menu() {
  const sh = sheet(`<h2 style="margin-bottom:12px">Workout</h2><button class="btn sec" data-m="pause" style="margin-bottom:10px">Pause & exit (resume later)</button><button class="btn danger" data-m="discard" style="margin-bottom:10px">Discard workout</button><button class="btn ghost" data-m="x">Keep going</button>`);
  sh.el.onclick = async e => { const m = e.target.closest('[data-m]')?.dataset.m; if (!m) return; sh.close(); if (m === 'pause') { const a = ac(); if (a?.cardio?.runStart) mutate(() => { a.cardio.elapsed += (Date.now() - a.cardio.runStart) / 1000; a.cardio.runStart = null; }); close(); } if (m === 'discard') { mutate(st => { st.active = null; }); close(); } };
}
