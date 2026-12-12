// Manual plan editing: move workouts between weekdays, reorder/add/remove/swap exercises,
// and one-off "rest day instead" / "move to tomorrow" overrides. Every edit marks the plan
// (plan.edited) so an automatic rebuild asks before overwriting it.
import { $, $$, I, toast, sheet, haptic } from './ui.js';
import { getState, mutate } from './store.js';
import * as C from './calc.js';
import { EX, EXERCISES, EQUIP_LABEL } from './exercises.js';
import { allowed, prescribe, weekNumber, mondayOf } from './plan.js';
import { A, go, render } from './core.js';
import { DAYS, exRow, rxText, entryFor } from './views1.js';
import { syncReminders } from './native.js';

const MAX_ITEMS = 9;
const mark = p => { p.edited = Date.now(); };
const fits = (id, s) => allowed(EX[id], s.profile, s.plan.phase);
const entryTitle = (s, en) => en.type === 'lift' ? s.plan.sessions[en.session]?.name || 'Workout' : en.type === 'cardio' ? 'Cardio' : 'Rest';

// ---------- week editor (#/plan/edit) ----------
export function planEditView(host) {
  const s = getState(), today = C.dayKey(), monday = mondayOf(today), sched = s.plan.sched;
  const lifts = sched.map(x => x.type === 'lift');
  let streakMax = 0, run = 0; for (let i = 0; i < 14; i++) { run = lifts[i % 7] ? run + 1 : 0; streakMax = Math.max(streakMax, run); }
  const over = Object.entries(s.plan.over || {}).filter(([k]) => k >= today).sort();
  host.innerHTML = `<button class="back" data-go="/plan">${I.back} Plan</button>
  <div class="top"><div><h1>Edit your week</h1><div class="sub">Move workouts to the days that suit you</div></div></div>
  ${streakMax >= 3 ? '<div class="tip warn" style="margin-bottom:12px">You have 3+ lifting days in a row. Beginners recover better with a rest or cardio day in between.</div>' : ''}
  <div class="pe-week" role="list">${sched.map((en, i) => {
    const k = C.addDays(monday, i);
    return `<div class="pe-day ${en.type}" role="listitem"><div class="pe-dn"><b>${DAYS[i]}</b><small>${C.parseKey(k).getDate()}</small></div>
    <div class="grow"><b>${C.esc(entryTitle(s, en))}</b><span>${en.type === 'lift' ? s.plan.sessions[en.session].items.length + ' exercises' : en.type === 'cardio' ? 'Easy pace' : 'Recover'}</span></div>
    <div class="pe-btns"><button class="iconbtn pe-mv" data-act="peMoveDay" data-i="${i}" data-d="-1" ${i === 0 ? 'disabled' : ''} aria-label="Move ${DAYS[i]}'s ${C.esc(entryTitle(s, en))} to ${DAYS[i - 1] || ''}">${I.up}</button>
    <button class="iconbtn pe-mv" data-act="peMoveDay" data-i="${i}" data-d="1" ${i === 6 ? 'disabled' : ''} aria-label="Move ${DAYS[i]}'s ${C.esc(entryTitle(s, en))} to ${DAYS[i + 1] || ''}">${I.down}</button>
    <button class="iconbtn pe-mv" data-act="peDayType" data-i="${i}" aria-label="Change what happens on ${DAYS[i]}">${I.dots}</button></div></div>`;
  }).join('')}</div>
  <p class="tiny" style="margin:4px 2px 14px">Arrows swap a day with its neighbour. Your chosen training days and reminders follow these changes.</p>
  ${over.length ? `<div class="card"><h3>One-off changes</h3>${over.map(([k, o]) => `<div class="row sp" style="padding:6px 0"><span class="small">${C.fmtDate(k, { weekday: 'short', month: 'short', day: 'numeric' })} · ${o.skipped ? 'Rest instead' : o.moved ? 'Moved: ' + C.esc(entryTitle(s, o)) : C.esc(entryTitle(s, o))}</span><button class="btn sm sec" data-act="peUndoOver" data-k="${k}">Undo</button></div>`).join('')}</div>` : ''}
  <div class="card"><h3>Workouts</h3>${Object.values(s.plan.sessions).filter(ss => sched.some(x => x.session === ss.key)).map(ss => `<button class="ex-row" data-go="/session/${ss.key}/edit"><div class="grow"><b>${C.esc(ss.name)}</b><span>${ss.items.length} exercises${ss.items.some(it => !fits(it.id, s)) ? ' · <em class="pe-bad">check fit</em>' : ''}</span></div><span class="pe-edit">Edit</span></button>`).join('')}</div>
  <button class="btn" data-go="/plan">Done</button>`;
}

function syncWorkDays(s) { const wd = s.plan.sched.filter(x => x.type === 'lift').map(x => x.dow); if (s.profile && wd.length) { s.profile.workDays = wd; s.profile.days = wd.length; } }
A.peMoveDay = t => {
  const i = +t.dataset.i, j = i + +t.dataset.d; if (j < 0 || j > 6) return;
  mutate(s => { const a = s.plan.sched; [a[i], a[j]] = [{ ...a[j], dow: i }, { ...a[i], dow: j }]; mark(s.plan); syncWorkDays(s); });
  haptic(10); syncReminders(); render();
  requestAnimationFrame(() => ($(`[data-act=peMoveDay][data-i="${j}"][data-d="${t.dataset.d}"]:not([disabled])`) || $(`[data-act=peMoveDay][data-i="${j}"]:not([disabled])`))?.focus());
};
A.peDayType = t => {
  const i = +t.dataset.i, s = getState(), cur = s.plan.sched[i];
  const used = new Set(s.plan.sched.filter(x => x.type === 'lift').map(x => x.session));
  const opts = [['rest', null, 'Rest day'], ['cardio', null, 'Cardio · easy pace'], ...Object.values(s.plan.sessions).map(ss => ['lift', ss.key, ss.name + (used.has(ss.key) && cur.session !== ss.key ? ' (again)' : '')])];
  const sh = sheet(`<h2 style="margin-bottom:6px">${DAYS[i]}</h2><p class="muted small" style="margin-bottom:12px">What should happen on this day each week?</p>${opts.map(([ty, k, l]) => `<button class="ex-row ${cur.type === ty && (ty !== 'lift' || cur.session === k) ? 'on' : ''}" data-ty="${ty}" data-k="${k || ''}"><div class="grow"><b>${C.esc(l)}</b></div></button>`).join('')}`);
  sh.el.onclick = e => {
    const b = e.target.closest('[data-ty]'); if (!b) return;
    const ty = b.dataset.ty, k = b.dataset.k;
    const after = s.plan.sched.map((x, n) => n === i ? { type: ty } : x);
    if (!after.some(x => x.type === 'lift')) return toast('Keep at least one workout day');
    if (after.filter(x => x.type === 'lift').length > 6) return toast('Keep at least one rest day');
    mutate(st => { st.plan.sched[i] = ty === 'lift' ? { dow: i, type: 'lift', session: k } : { dow: i, type: ty }; mark(st.plan); syncWorkDays(st); });
    sh.close(); syncReminders(); render();
  };
};
A.peUndoOver = t => { mutate(s => { delete s.plan.over[t.dataset.k]; }); toast('Change undone'); render(); };

// ---------- session editor (#/session/KEY/edit) ----------
export function sessionEditView(host, key) {
  const s = getState(), sess = s.plan.sessions[key];
  if (!sess) return go('/plan/edit');
  const wk = weekNumber(s.plan), n = sess.items.length;
  host.innerHTML = `<button class="back" data-go="/session/${key}">${I.back} ${C.esc(sess.name)}</button>
  <div class="top"><div><h1>Edit workout</h1><div class="sub">${C.esc(sess.name)} · ${n} exercise${n === 1 ? '' : 's'}</div></div></div>
  ${sess.items.map((it, i) => { const rx = prescribe(it, wk, s.plan.phase, s.profile), ok = fits(it.id, s);
    return `<div class="pe-item ${ok ? '' : 'bad'}">${exRow(it.id, ok ? rxText(rx) || 'Timed' : 'Not a fit for your equipment / joints', `data-go="/ex/${it.id}"`)}
    <div class="pe-tools"><button class="iconbtn" data-act="peMove" data-key="${key}" data-i="${i}" data-d="-1" ${i === 0 ? 'disabled' : ''} aria-label="Move ${C.esc(EX[it.id].name)} up">${I.up}</button><button class="iconbtn" data-act="peMove" data-key="${key}" data-i="${i}" data-d="1" ${i === n - 1 ? 'disabled' : ''} aria-label="Move ${C.esc(EX[it.id].name)} down">${I.down}</button><button class="iconbtn" data-act="swapEx" data-key="${key}" data-i="${i}" aria-label="Swap ${C.esc(EX[it.id].name)}">${I.swap}</button><button class="iconbtn" data-act="peRemove" data-key="${key}" data-i="${i}" ${n <= 1 ? 'disabled' : ''} aria-label="Remove ${C.esc(EX[it.id].name)}">${I.trash}</button></div></div>`; }).join('')}
  <button class="btn sec" style="margin-top:6px" data-act="peAdd" data-key="${key}" ${n >= MAX_ITEMS ? 'disabled' : ''}>${I.plus} Add exercise</button>
  ${n >= 8 ? '<p class="tiny" style="margin-top:8px">Long sessions get tiring — 5–7 exercises is the sweet spot for most beginners.</p>' : ''}
  <button class="btn" style="margin-top:12px" data-go="/session/${key}">Done</button>`;
}
A.peMove = t => {
  const key = t.dataset.key, i = +t.dataset.i, j = i + +t.dataset.d;
  mutate(s => { const a = s.plan.sessions[key].items; if (j < 0 || j >= a.length) return; [a[i], a[j]] = [a[j], a[i]]; mark(s.plan); });
  haptic(10); render();
  requestAnimationFrame(() => ($(`[data-act=peMove][data-i="${j}"][data-d="${t.dataset.d}"]:not([disabled])`) || $(`[data-act=peMove][data-i="${j}"]:not([disabled])`))?.focus());
};
A.peRemove = t => {
  const key = t.dataset.key, i = +t.dataset.i, s = getState(), items = s.plan.sessions[key].items; if (items.length <= 1) return;
  const removed = items[i];
  mutate(st => { st.plan.sessions[key].items.splice(i, 1); mark(st.plan); });
  render(); undoToast(`Removed ${EX[removed.id].name}`, () => mutate(st => { st.plan.sessions[key].items.splice(i, 0, removed); }));
};
A.peAdd = t => {
  const key = t.dataset.key, s = getState(), used = new Set(s.plan.sessions[key].items.map(x => x.id));
  const list = EXERCISES.filter(e => e.equip !== 'cardio' && !used.has(e.id) && fits(e.id, s));
  const sh = sheet(`<h2 style="margin-bottom:6px">Add exercise</h2><p class="muted small" style="margin-bottom:10px">Only exercises that fit your equipment, level and joints are shown.</p><div class="search">${I.search}<input class="inp" id="pe-q" placeholder="Search" aria-label="Search exercises"></div><div id="pe-l"></div>`);
  const draw = q => { q = (q || '').toLowerCase(); $('#pe-l', sh.el).innerHTML = list.filter(e => !q || (e.name + e.muscle).toLowerCase().includes(q)).map(e => exRow(e.id, e.muscle + ' · ' + EQUIP_LABEL[e.equip], `data-pick="${e.id}"`)).join('') || '<p class="muted small">Nothing matches.</p>'; };
  draw(); $('#pe-q', sh.el).oninput = e => draw(e.target.value);
  sh.el.onclick = e => {
    const b = e.target.closest('[data-pick]'); if (!b) return; const ex = EX[b.dataset.pick];
    const role = ex.pattern === 'core' ? 'core' : ['squat', 'hinge', 'hpush', 'hpull', 'vpush', 'vpull', 'lunge'].includes(ex.pattern) ? 'c' : 'i';
    mutate(st => { st.plan.sessions[key].items.push({ id: ex.id, role }); mark(st.plan); });
    sh.close(); toast(`Added ${ex.name} ✓`); haptic(15); render();
  };
};
function undoToast(msg, undo) {
  $$('.toast.undo').forEach(x => x.remove());
  const e = document.createElement('div'); e.className = 'toast undo'; e.setAttribute('role', 'status');
  e.innerHTML = `<span>${C.esc(msg)}</span><button class="link" style="margin-left:12px">Undo</button>`;
  e.querySelector('button').onclick = () => { undo(); e.remove(); render(); };
  document.body.appendChild(e); setTimeout(() => e.remove(), 5000);
}

// ---------- today: rest instead / move to tomorrow ----------
A.dayChange = () => {
  const s = getState(), today = C.dayKey(), en = entryFor(s, today), tm = C.addDays(today, 1), tEn = entryFor(s, tm);
  if (en.type === 'rest') return;
  const canMove = tEn.type !== 'lift';
  const sh = sheet(`<h2 style="margin-bottom:6px">Not feeling today?</h2><p class="muted small" style="margin-bottom:14px">Skipping once is fine — consistency over weeks is what counts. Feeling unwell or in pain? Rest.</p>
  <button class="ex-row" data-ch="rest"><div class="grow"><b>Rest day instead</b><span>Skip ${C.esc(entryTitle(s, en))} today. Your streak is not broken.</span></div></button>
  ${canMove ? `<button class="ex-row" data-ch="move"><div class="grow"><b>Move it to tomorrow</b><span>${DAYS[C.dow(tm)]}${tEn.type === 'cardio' ? ' (replaces cardio)' : ''}</span></div></button>` : `<p class="tiny" style="margin:4px 2px 10px">Tomorrow already has a workout, so it can't be moved there.</p>`}
  <button class="btn ghost" data-ch="x">Keep my plan</button>`);
  sh.el.onclick = e => {
    const c = e.target.closest('[data-ch]')?.dataset.ch; if (!c) return; sh.close(); if (c === 'x') return;
    mutate(st => { const o = (st.plan.over = st.plan.over || {}); o[today] = { dow: C.dow(today), type: 'rest', skipped: true, was: en.type === 'lift' ? en.session : en.type }; if (c === 'move') o[tm] = { ...en, dow: C.dow(tm), moved: today }; });
    toast(c === 'move' ? 'Moved to tomorrow ✓' : 'Enjoy the rest day'); haptic(15); render();
  };
};
A.undoDayChange = () => {
  const today = C.dayKey(), tm = C.addDays(today, 1);
  mutate(s => { if (!s.plan.over) return; delete s.plan.over[today]; if (s.plan.over[tm]?.moved === today) delete s.plan.over[tm]; });
  render();
};
// Banner shown on Today when today's plan was changed by the user.
export function dayChangeBanner(s) {
  const today = C.dayKey(), o = s.plan.over?.[today];
  if (!o) return '';
  const wasName = o.was && s.plan.sessions[o.was] ? s.plan.sessions[o.was].name : o.was === 'cardio' ? 'Cardio' : 'your workout';
  return `<div class="card pe-banner"><div class="row sp"><span class="small">${o.skipped ? `You swapped <b>${C.esc(wasName)}</b> for a rest day.` : o.moved ? `<b>${C.esc(entryTitle(s, o))}</b> was moved here from ${C.fmtDate(o.moved, { weekday: 'long' })}.` : 'Today was changed.'}</span>${o.skipped ? '<button class="btn sm sec" data-act="undoDayChange">Undo</button>' : ''}</div></div>`;
}

// ---------- rebuild guard ----------
// Resolves to 'rebuild', 'keep' (save profile only) or null (cancelled).
export function guardRebuild() {
  const s = getState(), p = s.plan;
  const why = [p?.aiBuilt && 'built by the AI coach', p?.edited && 'customised by you'].filter(Boolean);
  if (!why.length && !s.active) return Promise.resolve('rebuild');
  return new Promise(res => {
    let done = false; const fin = v => { if (!done) { done = true; res(v); } };
    const sh = sheet(`<h2 style="margin-bottom:8px">Replace your current plan?</h2><p class="muted" style="margin-bottom:14px">${why.length ? `Your plan was ${why.join(' and ')}. Rebuilding replaces it with a freshly generated one (history is kept).` : ''}${s.active ? ' Your unfinished workout will be discarded.' : ''}</p>
    <button class="btn" data-r="keep" style="margin-bottom:10px">Save settings, keep my plan</button><button class="btn sec" data-r="rebuild" style="margin-bottom:10px">Rebuild from scratch</button><button class="btn ghost" data-r="x">Cancel</button>`, { onClose: () => fin(null) });
    sh.el.onclick = e => { const r = e.target.closest('[data-r]')?.dataset.r; if (!r) return; fin(r === 'x' ? null : r); sh.close(); };
  });
}
// Exercises in the current plan that no longer fit the profile (e.g. a new joint issue was added).
export const misfits = s => Object.values(s.plan?.sessions || {}).flatMap(ss => ss.items.filter(it => !fits(it.id, s)).map(it => EX[it.id].name));
