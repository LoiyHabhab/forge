// UI flows for the optional AI features: AI-built plan, coach memory, "Explain this" sheets and the Settings extras.
import { $, sheet, toast, haptic, confetti, confirmSheet } from './ui.js';
import { getState, mutate } from './store.js';
import * as AI from './ai.js';
import * as C from './calc.js';
import { A, go, render } from './core.js';
import { mascotSVG } from './mascot.js';
import { EX } from './exercises.js';
import { md } from './coach.js';

// opts: { auto:boolean (apply without asking), extra:string }
export async function aiBuildFlow(opts = {}) {
  const ctrl = new AbortController();
  const wait = sheet('<div style="text-align:center;padding:18px 0"><div class="mz-hero">' + mascotSVG('think', { size: 96 }) + '</div><h2 style="margin:8px 0 4px">Designing your plan…</h2><p class="muted small" id="aibst">Your coach is reading your profile and building a week that fits your goal, equipment and limits. This takes about 10–30 seconds.</p><button class="btn sec sm" style="margin:14px auto 0" data-x>Cancel</button></div>', { onClose: () => ctrl.abort() });
  wait.el.querySelector('[data-x]').onclick = () => wait.close();
  let v;
  try { v = await AI.buildPlan(opts.extra || '', { signal: ctrl.signal, onRetry: (c, ms) => { const el = $('#aibst', wait.el); if (el) el.textContent = `Anthropic is busy — retrying in ${Math.round(ms / 1000)} s…`; } }); }
  catch (e) { wait.close(); if (e.code !== 'aborted') toast(e.code === 'bad_request' ? 'The coach could not produce a valid plan. Your current plan is unchanged.' : AI.errText(e)); return false; }
  wait.close();
  if (opts.auto) { AI.applyPlan(v); haptic([30, 40, 30]); confetti(); toast('AI plan applied ✓'); render(); return true; }
  return new Promise(res => setTimeout(() => {
    const sh = sheet(`<h2 style="margin-bottom:6px">Your AI-built plan</h2><p class="small muted" style="margin-bottom:12px">${C.esc(v.rationale)}</p><ul class="dots" style="margin-bottom:14px">${AI.describePlan(v).map(x => `<li>${C.esc(x)}</li>`).join('')}</ul><div class="row"><button class="btn sec" data-n>Keep current plan</button><button class="btn" data-y>Use this plan</button></div><p class="tiny" style="margin-top:10px">You can undo this from Settings › AI Coach.</p>`, { onClose: () => res(false) });
    sh.el.querySelector('[data-n]').onclick = () => sh.close();
    sh.el.querySelector('[data-y]').onclick = () => { AI.applyPlan(v); haptic(20); toast('Plan updated ✓'); res(true); sh.close(); render(); };
  }, 300));
}
A.aiBuild = () => { if (!AI.hasKey()) return go('/coach'); return aiBuildFlow({ auto: getState().settings.aiAuto === 'auto' }); };
A.aiAutoSet = t => { mutate(s => { s.settings.aiAuto = t.dataset.v; }); render(); };
A.aiUndo = () => { AI.undoAI(); toast('Reverted to your previous plan'); render(); };
A.aiLogOk = () => { mutate(s => { (s.aiLog || []).forEach(x => { x.seen = true; }); }); render(); };

// ---------------- coach memory: view / edit / delete / add ----------------
export function memorySheet() {
  const sh = sheet('<div class="ai-memsh"></div>', { label: 'Coach memory' }), box = $('.ai-memsh', sh.el);
  let editing = null;
  const draw = () => {
    const s = getState(), L = Array.isArray(s.aiMemory) ? s.aiMemory : [], off = s.settings.aiMemOff === true;
    box.innerHTML = `<h2 style="margin-bottom:4px">🧠 Coach memory</h2><p class="small muted" style="margin-bottom:12px">Things you told the coach that it should always keep in mind — injuries, food preferences, schedule limits. Stored only on this phone and sent with each chat. Edit or delete anything.</p>
    ${L.length ? `<div class="ai-memlist">${L.map(m => editing === m.id ? `<div class="ai-mem ed"><textarea class="inp" id="me-t" rows="2" maxlength="200" aria-label="Edit memory">${C.esc(m.t)}</textarea><div class="row" style="gap:8px;margin-top:8px"><button class="btn sm" data-m="save" data-id="${m.id}">Save</button><button class="btn sm sec" data-m="cancel">Cancel</button></div></div>` : `<div class="ai-mem"><div class="grow"><div>${C.esc(m.t)}</div><span class="tiny">${C.fmtDate(m.d)}${m.src === 'you' ? ' · added by you' : ''}</span></div><button class="iconbtn" data-m="edit" data-id="${m.id}" aria-label="Edit">✎</button><button class="iconbtn" data-m="del" data-id="${m.id}" aria-label="Delete">✕</button></div>`).join('')}</div>` : `<div class="mz-row" style="margin-bottom:12px">${mascotSVG('think', { size: 56 })}<p class="small muted grow">Nothing yet. Tell the coach things like “my left knee hurts on squats” or “I can only train before 8 am” and it will remember them.</p></div>`}
    <form class="row" id="me-add" style="gap:8px;margin:12px 0"><input class="inp" id="me-n" maxlength="200" placeholder="Add a fact, e.g. I don't eat pork" style="flex:1" aria-label="New memory"><button class="btn sm">Add</button></form>
    <div class="row sp" style="margin-bottom:8px"><div><b>Learn from chats</b><div class="tiny">The coach saves facts you state while chatting.</div></div><button class="pill ${off ? '' : 'on'}" data-m="tog">${off ? 'Off' : 'On'}</button></div>
    ${L.length ? '<button class="link fd-del" data-m="clear" style="margin-top:6px">Delete all memories</button>' : ''}`;
    $('#me-add', box).onsubmit = e => { e.preventDefault(); const v = $('#me-n', box).value.trim(); if (v.length < 3) return toast('Write a short fact first'); if (!AI.remember([v], 'you').length) toast('Already remembered'); else haptic(8); draw(); render(); };
    if (editing) setTimeout(() => $('#me-t', box)?.focus(), 30);
  };
  box.addEventListener('click', async e => {
    const b = e.target.closest('[data-m]'); if (!b) return;
    const k = b.dataset.m, id = b.dataset.id;
    if (k === 'edit') { editing = id; return draw(); }
    if (k === 'cancel') { editing = null; return draw(); }
    if (k === 'save') { AI.editMemory(id, $('#me-t', box).value); editing = null; toast('Saved'); draw(); return render(); }
    if (k === 'del') { AI.forget(id); haptic(8); draw(); return render(); }
    if (k === 'tog') { mutate(s => { s.settings.aiMemOff = s.settings.aiMemOff !== true; }); return draw(); }
    if (k === 'clear' && await confirmSheet({ title: 'Delete all memories?', body: 'The coach forgets everything it saved. Your chat and data stay.', ok: 'Delete all', danger: true })) { mutate(s => { s.aiMemory = []; }); draw(); render(); }
  });
  draw();
  return sh;
}

// ---------------- "Explain this" (exercise page + workout screen) ----------------
const QS = [
  ['form', 'How do I do it with good form?', ex => `Explain how to do ${ex.name} (id ${ex.id}) with good form: the 3 most important cues for a beginner and the most common mistake to avoid.`],
  ['why', 'Why is it in my plan?', ex => `Why is ${ex.name} (id ${ex.id}) in my plan — what does it train and how does it help my current goal?`],
  ['load', 'What weight should I use?', ex => `What weight and reps should I aim for on ${ex.name} (id ${ex.id}) next time, based on my history? Keep it conservative.`],
  ['feel', "It doesn't feel right", ex => `${ex.name} (id ${ex.id}) doesn't feel right for me — I don't feel the target muscle or it's uncomfortable. What should I adjust, and what's a safer alternative from my allowed exercises if needed?`],
];
function workoutCtx(id) {
  const a = getState().active, it = a?.items?.find(x => x.id === id); if (!it?.rx) return '';
  const u = getState().settings.units, w = it.base?.w;
  return ` I'm doing it right now in my workout: today's target is ${it.rx.sets || ''} sets of ${it.rx.secs ? it.rx.secs + ' s' : it.rx.lo + '–' + it.rx.hi + ' reps'}${w ? ' at ' + C.dispW(w, u) + ' ' + C.uW(u) : ''}. Keep the answer short — I'm between sets.`;
}
export const explainBtn = id => (AI.hasKey() && EX[id] ? `<button class="btn sec sm" data-act="aiExplain" data-ex="${id}" data-where="wk">✨ Ask coach</button>` : '');
export const explainCard = id => (AI.hasKey() && EX[id] ? `<div class="card ai-ask"><h3>✨ Ask your coach</h3><div class="pill-row">${QS.map(([k, l]) => `<button class="pill" data-act="aiExplain" data-ex="${id}" data-q="${k}">${l}</button>`).join('')}</div></div>` : '');
export function explainSheet(id, where, qk) {
  const ex = EX[id]; if (!ex) return;
  if (!AI.hasKey()) return toast(AI.errText({ code: 'no_key' }));
  const sh = sheet('<div class="ai-exsh"></div>', { onClose: () => ctrl?.abort(), label: 'Ask your coach about ' + ex.name }), box = $('.ai-exsh', sh.el);
  let ctrl = null, turns = [];
  const base = (getState().coach || []).filter(m => !m.err).slice(-6); // earlier chat for continuity (sheet turns are appended separately)
  const head = `<h2 style="margin-bottom:10px">✨ ${C.esc(ex.name)}</h2>`;
  const convo = () => turns.map(t => t.role === 'user' ? `<div class="ai-b ai-u">${C.esc(t.short || t.text)}</div>` : `<div class="ai-b ai-a${t.err ? ' ai-err' : ''}">${t.err ? '⚠ ' + C.esc(t.text) : md(t.text)}</div>`).join('');
  const pick = () => { box.innerHTML = head + (turns.length ? `<div class="ai-chat">${convo()}</div>` : '<p class="small muted" style="margin-bottom:12px">Pick a question — your coach answers using your plan and history.</p>') + `<div class="ai-exq">${QS.map(([k, l]) => `<button class="ex-row" data-q="${k}"><div class="grow"><b>${l}</b></div><span class="chev" aria-hidden="true">›</span></button>`).join('')}</div><form class="row ai-form ai-form-sh" id="ax-f"><input class="inp" id="ax-q" placeholder="Or type your own question…" autocomplete="off" style="flex:1" aria-label="Question"><button class="btn ai-send" aria-label="Send">➤</button></form>`; $('#ax-f', box).onsubmit = e => { e.preventDefault(); const v = $('#ax-q', box).value.trim(); if (v) ask(`About ${ex.name} (id ${ex.id}): ${v}` + (where === 'wk' ? workoutCtx(id) : ''), v); }; };
  async function ask(q, short) {
    ctrl = new AbortController();
    turns.push({ role: 'user', text: q, short, t: Date.now() });
    const paint = (t, status) => { box.innerHTML = head + `<div class="ai-chat">${convo()}<div class="ai-b ai-a ai-live" aria-live="polite">${t ? md(t) + '<span class="ai-caret" aria-hidden="true"></span>' : `<div class="mz-row ai-typing">${mascotSVG('think', { size: 40 })}<span>${C.esc(status || 'Coach is thinking…')}</span></div>`}</div></div><button class="btn sec ai-stop" data-x="stop">■ Stop</button>`; };
    paint('');
    const hist = [...base, ...turns.filter(t => !t.err).map(t => ({ role: t.role, text: t.text, t: t.t }))];
    try {
      const r = await AI.chat(hist, { kind: 'explain', ex: id, signal: ctrl.signal, onText: t => paint(t), onRetry: (c, ms) => paint('', `Anthropic is busy — retrying in ${Math.round(ms / 1000)} s…`) });
      turns.push({ role: 'assistant', text: r.text, t: Date.now() });
      // keep the Q&A in the main coach chat so it can be continued there
      mutate(s => { s.coach = [...(s.coach || []), { role: 'user', text: short || q, t: Date.now() }, { role: 'assistant', text: r.text, t: Date.now(), mem: r.memory.length ? r.memory.map(m => m.t) : undefined }].slice(-40); });
    } catch (e) {
      if (e.partial) turns.push({ role: 'assistant', text: e.partial.trim() + (e.code === 'aborted' ? ' …' : ''), t: Date.now() });
      if (e.code !== 'aborted') turns.push({ role: 'assistant', text: AI.errText(e), err: true });
      else if (!e.partial) turns.pop();
    }
    ctrl = null;
    if (!sh.el.isConnected) return;
    pick();
    box.insertAdjacentHTML('beforeend', where === 'wk' ? '' : '<button class="btn sm sec" style="margin-top:10px" data-x="chat">Continue in coach chat ›</button>');
    sh.el.scrollTop = sh.el.scrollHeight;
  }
  box.addEventListener('click', e => {
    const b = e.target.closest('[data-q],[data-x]'); if (!b) return;
    if (b.dataset.x === 'stop') return ctrl?.abort();
    if (b.dataset.x === 'chat') { sh.close(); return go('/coach'); }
    const q = QS.find(x => x[0] === b.dataset.q); if (q && !ctrl) ask(q[2](ex) + (where === 'wk' ? workoutCtx(id) : ''), q[1]);
  });
  const q0 = QS.find(x => x[0] === qk);
  if (q0) ask(q0[2](ex) + (where === 'wk' ? workoutCtx(id) : ''), q0[1]); else pick();
}
A.aiExplain = t => explainSheet(t.dataset.ex, t.dataset.where || 'ex', t.dataset.q);

// ---------------- Settings › AI Coach extras (cost, usage, memory, privacy) ----------------
const KIND = { chat: 'Coach chat', explain: 'Ask coach (exercise)', review: 'Weekly review', describe: 'Described meals', snap: 'Meal photos', plan: 'Plan builds', other: 'Other' };
const ktok = n => (n >= 1e6 ? (n / 1e6).toFixed(2) + 'M' : n >= 1000 ? (n / 1000).toFixed(n >= 1e4 ? 0 : 1) + 'K' : String(n));
const mName = id => (AI.MODELS.find(m => m[0] === id) || [])[1]?.split(' (')[0] || id;
export function aiSettingsExtra(s) {
  if (!s.settings.aiKey) return '';
  let e = null; try { e = AI.estimates(s); } catch (err) {}
  const u = s.aiUsage || {}, M = u.mon && u.mon.m === C.dayKey().slice(0, 7) ? u.mon : null, memN = (Array.isArray(s.aiMemory) ? s.aiMemory : []).length;
  const coachCheap = AI.modelOf(s) === AI.MODELS[0][0];
  const est = e ? `<ul class="dots tiny ai-est">
    <li>Coach question: <b>${AI.usd(e.chatFirst)}</b> to start a chat, <b>${AI.usd(e.chatNext)}</b> per follow-up within 5 min (your summary, ~${ktok(e.ctxTok)} tokens, is cached)</li>
    <li>Describe a meal: <b>${AI.usd(e.describe)}</b> · meal photo: <b>${AI.usd(e.snap)}</b>${coachCheap ? '' : ` (${C.esc(mName(e.em))})`}</li>
    <li>AI plan build: <b>${AI.usd(e.plan)}</b> (once)</li>
    <li>Typical month — 1 coach question, 3 described meals and 1 photo a day: <b>about ${AI.usd(e.month)}</b></li></ul>` : '<p class="tiny">Costs depend on the model you pick.</p>';
  const byK = M ? Object.entries(M.by || {}).sort((a, b) => b[1].usd - a[1].usd).map(([k, v]) => `<li>${C.esc(KIND[k] || k)}: ${v.n} · ${ktok(v.tok)} tokens · ${AI.usd(v.usd)}</li>`).join('') : '';
  return `<div class="ai-cost"><b>What it costs</b> <span class="tiny">(${C.esc(mName(e?.model || AI.modelOf(s)))}, Anthropic list prices)</span>${est}
  <p class="tiny">Estimates: what is sent is measured from your data right now; reply length is assumed. Billed by Anthropic to your API account.</p>
  ${coachCheap ? '' : `<div style="margin:10px 0 12px"><b class="small">Meal estimates use</b><div class="tiny" style="margin-bottom:6px">Describe a meal and meal photos. ${C.esc(mName(AI.MODELS[0][0]))} is ~20–40× cheaper and handles this well.</div><div class="seg">${[['', 'Cheapest'], ['same', 'Coach model']].map(([k, l]) => `<button class="${(s.settings.aiEstModel || '') === k ? 'on' : ''}" data-act="aiEstSet" data-v="${k}">${C.esc(l)}</button>`).join('')}</div></div>`}
  <div class="ai-usage" style="margin-top:10px"><b class="small">Used this month</b>${M ? `<p class="tiny">${M.calls} request${M.calls === 1 ? '' : 's'} · ${ktok(M.in + M.cr + M.cw)} tokens in (${ktok(M.cr)} from cache) · ${ktok(M.out)} out · about <b>${AI.usd(M.usd)}</b></p><ul class="dots tiny">${byK}</ul>` : '<p class="tiny">Nothing yet this month.</p>'}
  ${u.prev ? `<p class="tiny">${C.esc(C.fmtDate(u.prev.m + '-01', { month: 'long', year: 'numeric' }))}: ${u.prev.calls} requests · ${ktok(u.prev.tok)} tokens · ${AI.usd(u.prev.usd)}</p>` : ''}
  ${u.calls ? `<p class="tiny">All time on this device${u.since ? ' since ' + C.esc(C.fmtDate(u.since)) : ''}: ${u.calls} requests · ${AI.usd(u.usd)}${u.last ? ` · last one ${AI.cents(u.last.usd)}${u.last.cr ? ` (${u.last.cr.toLocaleString()} tokens from cache)` : ''}` : ''}. <button class="link" data-act="aiUsageReset">Reset</button></p>` : ''}
  <p class="tiny">Counted from the token usage Anthropic reports with each answer; your Anthropic console shows the exact bill.</p></div></div>
  <div class="row sp" style="margin:12px 0"><div><b>Coach memory</b><div class="tiny">${memN ? memN + ' saved fact' + (memN === 1 ? '' : 's') : 'Facts you tell the coach (injuries, preferences)'}${s.settings.aiMemOff === true ? ' · learning off' : ''}</div></div><button class="btn sm sec" data-act="aiMemory" style="width:auto">Manage</button></div>
  <p class="tiny" style="margin-bottom:12px">🔒 Your key is stored only on this device, is sent only to Anthropic and is never included in backups, exports or reports. Meal photos are sent to Anthropic once for the estimate and are not kept by Forge.</p>`;
}
A.aiEstSet = t => { mutate(s => { if (t.dataset.v) s.settings.aiEstModel = t.dataset.v; else delete s.settings.aiEstModel; }); render(); };
A.aiUsageReset = async () => { if (await confirmSheet({ title: 'Reset the usage counter?', body: 'Only the counter on this phone is reset. Your Anthropic bill is not affected.', ok: 'Reset' })) { AI.resetUsage(); toast('Usage counter reset'); render(); } };
