import { $, I, toast, haptic } from './ui.js';
import { getState, mutate } from './store.js';
import * as C from './calc.js';
import * as AI from './ai.js';
import { A, go, render } from './core.js';
import { mascotSVG } from './mascot.js';
import './aiui.js';

const md = t => C.esc(t).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/^\s*[-•] (.+)$/gm, '<li>$1</li>').replace(/(<li>.*<\/li>\n?)+/g, m => '<ul class="dots">' + m + '</ul>').replace(/\n{2,}/g, '<br><br>').replace(/\n/g, '<br>');
const PROMPTS = ['Build me a complete new plan', 'Review my last week', 'Is my weight loss on track?', 'Make my plan better for me', 'My knees feel sore — what should I change?', 'What should I eat around workouts?'];
let busy = false;

export function coachView(host) {
  const s = getState();
  if (!AI.hasKey()) {
    host.innerHTML = `<button class="back" data-go="/today">${I.back} Back</button><div class="top"><div><h1>AI Coach</h1><div class="sub">Powered by Claude</div></div></div>
    <div class="mz-hero">${mascotSVG('wave', { size: 120 })}</div><div class="card hero"><span class="tag">Set up</span><h2>Meet your personal coach</h2><p>Ask anything, get a weekly review, and let Claude suggest plan changes — based on your real weights, workouts and steps. You approve every change.</p></div>
    <div class="card"><h3>How to connect</h3><ol class="steps"><li>Create an API key at <b>console.anthropic.com</b> (separate from a Claude.ai chat subscription; usage is pay-as-you-go, typically a few cents per chat).</li><li>Paste it below. It is stored only on this phone and sent only to Anthropic.</li></ol>
    <div class="field" style="margin-top:12px"><label>Anthropic API key</label><input class="inp" id="k" type="password" placeholder="sk-ant-…" autocomplete="off"></div>
    <p class="tiny" style="margin-bottom:12px">When you chat, a summary of your profile (no name), weight trend, recent workouts and plan is sent to Anthropic to personalise answers.</p><button class="btn" data-act="saveKey">Connect Claude</button></div>`;
    return;
  }
  const hist = s.coach || [];
  host.innerHTML = `<div class="row sp" style="margin-bottom:8px"><button class="back" style="margin:0" data-go="/today">${I.back} Back</button><button class="link" data-act="clearChat">Clear</button></div><div class="top" style="margin-bottom:8px"><div><h1>AI Coach</h1><div class="sub">${(AI.MODELS.find(m => m[0] === (s.settings.aiModel || AI.MODELS[0][0])) || [])[1] || ''}</div></div></div>
  <div id="chat" style="display:flex;flex-direction:column;gap:10px;margin-bottom:12px">${hist.length ? hist.map(bubble).join('') : '<div class="mz-row">' + mascotSVG('wave', { size: 72 }) + '<div class="tip grow">Hi! I can see your plan and progress. Ask me anything, or tap a suggestion below.</div></div>'}</div>
  <div class="pill-row" style="margin-bottom:12px" id="sugg">${PROMPTS.map(p => `<button class="pill" data-act="askQ" data-q="${C.esc(p)}">${C.esc(p)}</button>`).join('')}</div>
  <form id="f" class="row" style="position:sticky;bottom:calc(86px + var(--safe-b));gap:8px"><input class="inp" id="q" placeholder="Ask your coach…" autocomplete="off" style="flex:1"><button class="btn" style="width:56px;padding:13px" aria-label="Send">➤</button></form>`;
  $('#f', host).onsubmit = e => { e.preventDefault(); const v = $('#q').value.trim(); if (v) send(v); };
  window.scrollTo(0, document.body.scrollHeight);
}
function bubble(m, i) {
  if (m.role === 'user') return `<div style="align-self:flex-end;max-width:88%;background:var(--acc);color:#0b1200;padding:10px 14px;border-radius:18px 18px 4px 18px;font-weight:600">${C.esc(m.text)}</div>`;
  const pr = m.proposal;
  return `<div style="align-self:flex-start;max-width:94%;background:var(--card);border:1px solid var(--line);padding:12px 14px;border-radius:18px 18px 18px 4px">${md(m.text)}${pr ? `<div class="hr"></div><b class="small">Proposed changes</b><ul class="dots">${pr.changes.map(c => `<li>${C.esc(AI.describe(c))}</li>`).join('')}</ul>${m.applied ? '<span class="chip good">Applied ✓</span>' : `<div class="row"><button class="btn sm" data-act="applyProp" data-i="${i}">Apply</button><button class="btn sm sec" data-act="dismissProp" data-i="${i}">No thanks</button></div>`}` : ''}</div>`;
}
async function send(text) {
  if (busy) return; busy = true; const chat = $('#chat');
  mutate(s => { s.coach = [...(s.coach || []), { role: 'user', text }].slice(-40); });
  render(); const c2 = $('#chat'); c2.insertAdjacentHTML('beforeend', '<div class="muted small mz-row" id="typing" style="align-self:flex-start">' + mascotSVG('think', { size: 52 }) + 'Coach is thinking…</div>'); window.scrollTo(0, document.body.scrollHeight);
  try {
    const r = await AI.ask(getState().coach);
    const auto = getState().settings.aiAuto === 'auto' && r.proposal?.changes?.length;
    if (auto) { const ok = AI.validate(r.proposal.changes).ok; if (ok.length) { mutate(s => { AI.snapshot(s); s.aiLog = [...(s.aiLog || []), { d: C.dayKey(), summary: r.text.slice(0, 200), changes: ok.map(AI.describe), seen: false }].slice(-10); }); AI.apply(ok); } }
    mutate(s => { s.coach = [...s.coach, { role: 'assistant', text: r.text, proposal: r.proposal, applied: !!auto }].slice(-40); });
  } catch (e) {
    const m = String(e.message), msg = m === 'bad_key' ? 'That API key was rejected. Check it in AI Coach settings.' : m === 'offline' ? "Couldn't reach Claude — check your connection." : m === 'rate' ? 'Rate limited — wait a moment and try again.' : 'Something went wrong (' + m + ').';
    mutate(s => { s.coach = [...s.coach, { role: 'assistant', text: msg }].slice(-40); });
  } finally { busy = false; render(); window.scrollTo(0, document.body.scrollHeight); }
}
A.askQ = t => { if (/complete new plan/i.test(t.dataset.q)) return A.aiBuild(); send(t.dataset.q); };
A.saveKey = () => { const k = $('#k').value.trim(); if (!/^sk-ant-/.test(k)) return toast('That doesn\'t look like an Anthropic key (sk-ant-…)'); mutate(s => { s.settings.aiKey = k; }); toast('Coach connected ✓'); render(); };
A.clearChat = () => { mutate(s => { s.coach = []; }); render(); };
A.applyProp = t => { const i = +t.dataset.i, m = getState().coach[i]; if (!m?.proposal) return; const v = AI.validate(m.proposal.changes).ok; AI.apply(v); mutate(s => { s.coach[i].applied = true; }); haptic(20); toast('Plan updated ✓'); render(); };
A.dismissProp = t => { const i = +t.dataset.i; mutate(s => { s.coach[i].proposal = null; }); render(); };
