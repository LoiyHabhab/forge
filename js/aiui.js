// UI flows for the optional AI-built plan.
import { sheet, toast, haptic, confetti } from './ui.js';
import { getState, mutate } from './store.js';
import * as AI from './ai.js';
import * as C from './calc.js';
import { A, go, render } from './core.js';
import { mascotSVG } from './mascot.js';

const errText = m => m === 'bad_key' ? 'That API key was rejected.' : m === 'offline' ? "Couldn't reach Claude — check your connection." : m === 'rate' ? 'Rate limited — try again in a minute.' : m === 'no_key' ? 'Add your API key first (Settings → AI Coach).' : 'The coach could not produce a valid plan (' + m.slice(0, 120) + '). Your current plan is unchanged.';

// opts: { auto:boolean (apply without asking), extra:string }
export async function aiBuildFlow(opts = {}) {
  const wait = sheet('<div style="text-align:center;padding:18px 0"><div class="mz-hero">' + mascotSVG('think', { size: 96 }) + '</div><h2 style="margin:8px 0 4px">Designing your plan…</h2><p class="muted small">Your coach is reading your profile and building a week that fits your goal, equipment and limits. This takes about 10–20 seconds.</p></div>');
  let v;
  try { v = await AI.buildPlan(opts.extra || ''); } catch (e) { wait.close(); toast(errText(String(e.message))); return false; }
  wait.close();
  if (opts.auto) { AI.applyPlan(v); haptic([30, 40, 30]); confetti(); toast('AI plan applied ✓'); render(); return true; }
  return new Promise(res => setTimeout(() => {
    const sh = sheet(`<h2 style="margin-bottom:6px">Your AI-built plan</h2><p class="small muted" style="margin-bottom:12px">${C.esc(v.rationale)}</p><ul class="dots" style="margin-bottom:14px">${AI.describePlan(v).map(x => `<li>${C.esc(x)}</li>`).join('')}</ul><div class="row"><button class="btn sec" data-n>Keep current plan</button><button class="btn" data-y>Use this plan</button></div><p class="tiny" style="margin-top:10px">You can undo this from Settings → AI Coach.</p>`, { onClose: () => res(false) });
    sh.el.querySelector('[data-n]').onclick = () => sh.close();
    sh.el.querySelector('[data-y]').onclick = () => { AI.applyPlan(v); haptic(20); toast('Plan updated ✓'); res(true); sh.close(); render(); };
  }, 300));
}
A.aiBuild = () => aiBuildFlow({ auto: getState().settings.aiAuto === 'auto' });
A.aiAutoSet = t => { mutate(s => { s.settings.aiAuto = t.dataset.v; }); render(); };
A.aiUndo = () => { AI.undoAI(); toast('Reverted to your previous plan'); render(); };
A.aiLogOk = () => { mutate(s => { (s.aiLog || []).forEach(x => { x.seen = true; }); }); render(); };
