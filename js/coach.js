// AI coach chat: streamed replies with a stop button, local memory of key facts, situation-aware quick prompts.
import { $, I, toast, haptic, confirmSheet } from './ui.js';
import { getState, mutate } from './store.js';
import * as C from './calc.js';
import * as AI from './ai.js';
import { A, go, render } from './core.js';
import { mascotSVG } from './mascot.js';
import { EX } from './exercises.js';
import { calorieReview, readiness, detectStall } from './engine.js';
import { weekNumber, prescribe, isDeload } from './plan.js';
import { memorySheet } from './aiui.js';

export const md = t => C.esc(t).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/^#{1,4} (.+)$/gm, '<b>$1</b>').replace(/^\s*(?:[-•*]|\d+\.) (.+)$/gm, '<li>$1</li>').replace(/(<li>.*<\/li>\n?)+/g, m => '<ul class="dots">' + m.replace(/\n/g, '') + '</ul>').replace(/\n{2,}/g, '<br><br>').replace(/\n/g, '<br>');
const BASE = ['Build me a complete new plan', 'Review my last week', 'Is my weight loss on track?', 'What should I eat around workouts?'];

// Quick prompts that adapt to what is going on (missed week, plateau, new PR, flat weight, rough readiness, protein…)
export function smartPrompts(s, today = C.dayKey()) {
  if (!s.plan || !s.profile) return BASE;
  const out = [], lifts = s.logs.filter(l => l.type !== 'cardio'), last = lifts[lifts.length - 1];
  const since = last ? C.diffDays(today, last.d) : C.diffDays(today, s.plan.start);
  if (since >= 8 && C.diffDays(today, s.plan.start) >= 8) out.push(last ? `I haven't trained for ${since >= 14 ? Math.floor(since / 7) + ' weeks' : 'a week'} — how do I restart safely?` : 'I still haven\'t started — help me do my first workout');
  const pr = s.logs.filter(l => l.d >= C.addDays(today, -3) && l.prs?.length).pop();
  if (pr) out.push(`I set a new PR on ${pr.prs[0]}! What's next?`);
  try {
    const wk = weekNumber(s.plan, today);
    if (!isDeload(wk)) for (const ss of Object.values(s.plan.sessions)) { const it = ss.items.find(x => detectStall(s.logs, x.id, { today, prefs: s.exPrefs, rx: prescribe(x, wk, s.plan.phase, s.profile) })); if (it) { out.push(`I've plateaued on ${EX[it.id].name} — what should I change?`); break; } }
  } catch (e) { /* flags are optional */ }
  try { const rv = calorieReview(s, today); if (rv?.status === 'slow' || rv?.status === 'watch') out.push(s.plan.phase === 'cut' ? 'My weight has stalled — what should I do?' : 'My weight isn\'t going up — what should I change?'); else if (rv?.status === 'fast') out.push('Am I losing weight too fast?'); } catch (e) {}
  const rd = readiness(s.readiness?.[today]);
  if (rd && rd.mode !== 'normal') out.push('I slept badly and feel sore — should I still train today?');
  const dow = (new Date().getDay() + 6) % 7, todayPlan = s.plan.over?.[today] || s.plan.sched[dow];
  if (todayPlan?.type === 'lift' && !s.logs.some(l => l.d === today)) out.push('Walk me through today\'s workout');
  const days = [...Array(7)].map((_, i) => s.daily[C.addDays(today, -i - 1)]).filter(d => d?.protein > 0);
  const tg = C.stateTargets(s, s.weights[s.weights.length - 1]?.kg || s.profile.weightKg);
  if (days.length >= 3 && days.filter(d => d.protein >= tg.protein * 0.9).length < days.length / 2) out.push('How can I hit my protein target more easily?');
  return [...new Set([...out.slice(0, 3), ...BASE])].slice(0, 6);
}

// ---- live streaming state (survives re-renders and navigation) ----
let live = null; // { text, ctrl, status }
let pending = null; // question queued by "Explain this" before the coach view mounts
export const isBusy = () => !!live;

function bubble(m, i, all) {
  if (m.role === 'user') return `<div class="ai-b ai-u">${C.esc(m.text)}</div>`;
  if (m.err) return `<div class="ai-b ai-err" role="alert"><b>⚠ ${C.esc(m.text)}</b>${i === all.length - 1 ? `<div class="row" style="margin-top:8px">${['bad_key', 'forbidden', 'no_key'].includes(m.code) ? '<button class="btn sm sec" data-go="/settings/ai">Open AI settings</button>' : ''}${m.code !== 'no_key' ? '<button class="btn sm sec" data-act="retryChat">Try again</button>' : ''}</div>` : ''}</div>`;
  const pr = m.proposal;
  return `<div class="ai-b ai-a">${md(m.text)}${m.stopped ? '<div class="tiny ai-note">Stopped</div>' : ''}${m.cut ? '<div class="tiny ai-note">Answer was cut short — ask “continue” for the rest.</div>' : ''}${(m.mem || []).length ? `<button class="ai-mem-chip" data-act="aiMemory">🧠 Remembered: ${m.mem.map(C.esc).join(' · ')}</button>` : ''}${pr ? `<div class="hr"></div><b class="small">Proposed changes</b><ul class="dots">${pr.changes.map(c => `<li>${C.esc(AI.describe(c))}</li>`).join('')}</ul>${m.applied ? '<span class="chip good">Applied ✓</span>' : `<div class="row"><button class="btn sm" data-act="applyProp" data-i="${i}">Apply</button><button class="btn sm sec" data-act="dismissProp" data-i="${i}">No thanks</button></div>`}` : ''}</div>`;
}
const liveHTML = () => `<div class="ai-b ai-a ai-live" id="live" aria-live="polite" aria-busy="true">${live.text ? md(live.text) + '<span class="ai-caret" aria-hidden="true"></span>' : `<div class="mz-row ai-typing">${mascotSVG('think', { size: 44 })}<span>${C.esc(live.status || 'Coach is thinking…')}</span></div>`}</div>`;

export function coachView(host) {
  const s = getState();
  if (!AI.hasKey()) {
    host.innerHTML = `<button class="back" data-go="/today">${I.back} Back</button><div class="top"><div><h1>AI Coach</h1><div class="sub">Optional · powered by Claude</div></div></div>
    <div class="mz-hero">${mascotSVG('wave', { size: 120 })}</div><div class="card hero"><span class="tag">Off</span><h2>Meet your personal coach</h2><p>Ask anything, get a weekly review, snap a photo of a meal to log it, and let Claude suggest plan changes — based on your real weights, workouts and food. You approve every change. Everything else in Forge works without it.</p></div>
    <div class="card"><h3>How to connect</h3><ol class="steps"><li>Create an API key at <b>console.anthropic.com</b> (separate from a Claude.ai chat subscription; pay-as-you-go — with the default Haiku model a chat message typically costs well under 1¢).</li><li>Paste it below. It is stored only on this phone, sent only to Anthropic, and never included in backups or exports.</li></ol>
    <div class="field" style="margin-top:12px"><label for="k">Anthropic API key</label><input class="inp" id="k" type="password" placeholder="sk-ant-…" autocomplete="off" spellcheck="false"></div>
    <p class="tiny" style="margin-bottom:12px">When you chat, a summary of your profile (no name), weight trend, workouts, food log and plan is sent to Anthropic to personalise answers.</p><button class="btn" data-act="saveKey">Connect Claude</button></div>`;
    return;
  }
  const hist = s.coach || [], memN = (s.aiMemory || []).length;
  host.innerHTML = `<div class="row sp" style="margin-bottom:8px"><button class="back" style="margin:0" data-go="/today">${I.back} Back</button><div class="row" style="gap:4px"><button class="link ai-hbtn" data-act="aiMemory" aria-label="Coach memory, ${memN} items">🧠 Memory${memN ? ' · ' + memN : ''}</button><button class="link ai-hbtn" data-act="clearChat"${live ? ' disabled' : ''}>Clear</button></div></div><div class="top" style="margin-bottom:8px"><div><h1>AI Coach</h1><div class="sub">${(AI.MODELS.find(m => m[0] === AI.modelOf(s)) || [])[1] || ''}</div></div></div>
  <div id="chat" class="ai-chat">${hist.length || live ? hist.map(bubble).join('') + (live ? liveHTML() : '') : '<div class="mz-row">' + mascotSVG('wave', { size: 72 }) + '<div class="tip grow">Hi! I can see your plan, workouts, food log and progress. Ask me anything, or tap a suggestion below.</div></div>'}</div>
  ${live ? '' : `<div class="pill-row ai-sugg" style="margin-bottom:12px" id="sugg">${smartPrompts(s).map(p => `<button class="pill" data-act="askQ" data-q="${C.esc(p)}">${C.esc(p)}</button>`).join('')}</div>`}
  <form id="f" class="row ai-form"><input class="inp" id="q" placeholder="${live ? 'Coach is answering…' : 'Ask your coach…'}" autocomplete="off" style="flex:1" aria-label="Message"${live ? ' disabled' : ''}>${live ? '<button type="button" class="btn ai-stop" data-act="stopChat" aria-label="Stop answering">■ Stop</button>' : '<button class="btn ai-send" aria-label="Send">➤</button>'}</form>`;
  $('#f', host).onsubmit = e => { e.preventDefault(); const v = $('#q').value.trim(); if (v) send(v); };
  if (pending && !live) { const q = pending; pending = null; setTimeout(() => send(q), 0); }
  window.scrollTo(0, document.body.scrollHeight);
}
const onCoach = () => location.hash.startsWith('#/coach');
// Redraw only the chat screen (a full render() replays the page-enter animation on every message).
function redraw() { const host = document.getElementById('chat')?.closest('.view'); if (onCoach() && host) { const y = window.scrollY; coachView(host); window.scrollTo(0, y); } else render(); }
let raf = 0;
function paintLive() { if (raf) return; raf = requestAnimationFrame(() => { raf = 0; const el = document.getElementById('live'); if (el && live) { const nearBottom = window.innerHeight + window.scrollY > document.body.scrollHeight - 220; el.outerHTML = liveHTML(); if (nearBottom) window.scrollTo(0, document.body.scrollHeight); } }); }

// send a message (or re-run the last question with resend=true after an error)
export async function send(text, { resend = false } = {}) {
  if (live) return;
  if (!resend) mutate(s => { s.coach = [...(s.coach || []), { role: 'user', text, t: Date.now() }].slice(-40); });
  else mutate(s => { while (s.coach?.length && s.coach[s.coach.length - 1].err) s.coach.pop(); });
  const ctrl = new AbortController();
  live = { text: '', ctrl, status: 'Coach is thinking…' };
  redraw(); if (onCoach()) window.scrollTo(0, document.body.scrollHeight);
  try {
    const r = await AI.chat(getState().coach, {
      signal: ctrl.signal, onText: t => { live.text = t; paintLive(); },
      onRetry: (code, ms) => { live.status = (code === 'rate' ? 'Rate limited' : code === 'timeout' ? 'Slow connection' : 'Anthropic is busy') + ` — retrying in ${Math.max(1, Math.round(ms / 1000))} s…`; paintLive(); },
    });
    const auto = getState().settings.aiAuto === 'auto' && r.proposal?.changes?.length;
    if (auto) { const ok = AI.validate(r.proposal.changes).ok; if (ok.length) { mutate(s => { AI.snapshot(s); s.aiLog = [...(s.aiLog || []), { d: C.dayKey(), summary: r.text.slice(0, 200), changes: ok.map(AI.describe), seen: false }].slice(-10); }); AI.apply(ok); } }
    mutate(s => { s.coach = [...s.coach, { role: 'assistant', text: r.text, t: Date.now(), proposal: r.proposal, applied: !!auto, mem: r.memory.length ? r.memory.map(m => m.t) : undefined, cut: r.cut || undefined }].slice(-40); });
    if (r.memory.length && !onCoach()) toast('🧠 Coach remembered: ' + r.memory[0].t.slice(0, 40));
  } catch (e) {
    const part = (e.partial || '').trim();
    mutate(s => {
      if (part) s.coach.push({ role: 'assistant', text: part, t: Date.now(), stopped: e.code === 'aborted' || undefined });
      if (e.code !== 'aborted') s.coach.push({ role: 'assistant', text: AI.errText(e), err: true, code: e.code });
      else if (!part && s.coach[s.coach.length - 1]?.role === 'user') s.coach.pop(); // stopped before any answer: drop the question
      s.coach = s.coach.slice(-40);
    });
  } finally { live = null; redraw(); if (onCoach()) window.scrollTo(0, document.body.scrollHeight); }
}
// Queue a question for the coach screen and open it.
export function askCoach(q) { if (live) return toast('The coach is still answering — one moment'); pending = q; go('/coach'); }

A.askQ = t => { if (/complete new plan/i.test(t.dataset.q)) return A.aiBuild(); send(t.dataset.q); };
A.stopChat = () => { live?.ctrl.abort(); haptic(8); };
A.retryChat = () => { const lastUser = [...(getState().coach || [])].reverse().find(m => m.role === 'user'); if (lastUser) send(lastUser.text, { resend: true }); };
A.saveKey = () => { const el = $('#k'), k = el.value.trim(); if (!/^sk-ant-[\w-]{10,}$/.test(k)) return toast('That doesn\'t look like an Anthropic key (sk-ant-…)'); el.value = ''; mutate(s => { s.settings.aiKey = k; }); toast('Coach connected ✓'); render(); };
A.clearChat = async () => { if (live) return; if ((getState().coach || []).length && !(await confirmSheet({ title: 'Clear this chat?', body: 'The conversation is deleted. Things the coach remembered (🧠 Memory) are kept.', ok: 'Clear' }))) return; mutate(s => { s.coach = []; }); render(); };
A.applyProp = t => { const i = +t.dataset.i, m = getState().coach[i]; if (!m?.proposal) return; const v = AI.validate(m.proposal.changes).ok; AI.apply(v); mutate(s => { s.coach[i].applied = true; }); haptic(20); toast('Plan updated ✓'); render(); };
A.dismissProp = t => { const i = +t.dataset.i; mutate(s => { s.coach[i].proposal = null; }); render(); };
A.aiMemory = () => memorySheet();
