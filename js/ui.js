import { getState } from './store.js';
export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const P = (d, extra = '') => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" ${extra}>${d}</svg>`;
export const I = {
  today: P('<path d="M3 11l9-8 9 8"/><path d="M5 10v10h5v-6h4v6h5V10"/>'),
  plan: P('<rect x="3" y="4" width="18" height="17" rx="3"/><path d="M8 2v4M16 2v4M3 10h18"/>'),
  train: P('<path d="M6.5 6.5v11M17.5 6.5v11M3 9v6M21 9v6M6.5 12h11"/>'),
  progress: P('<path d="M3 20h18"/><path d="M5 16l4-5 4 3 6-8"/>'),
  library: P('<circle cx="12" cy="12" r="9"/><path d="M10 8.5l5 3.5-5 3.5z"/>'),
  cog: P('<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 00.3 1.8l.1.1a2 2 0 11-2.8 2.8l-.1-.1a1.7 1.7 0 00-1.8-.3 1.7 1.7 0 00-1 1.5V21a2 2 0 11-4 0v-.1a1.7 1.7 0 00-1.1-1.5 1.7 1.7 0 00-1.8.3l-.1.1a2 2 0 11-2.8-2.8l.1-.1a1.7 1.7 0 00.3-1.8 1.7 1.7 0 00-1.5-1H3a2 2 0 110-4h.1a1.7 1.7 0 001.5-1.1 1.7 1.7 0 00-.3-1.8l-.1-.1a2 2 0 112.8-2.8l.1.1a1.7 1.7 0 001.8.3H9a1.7 1.7 0 001-1.5V3a2 2 0 114 0v.1a1.7 1.7 0 001 1.5 1.7 1.7 0 001.8-.3l.1-.1a2 2 0 112.8 2.8l-.1.1a1.7 1.7 0 00-.3 1.8V9a1.7 1.7 0 001.5 1H21a2 2 0 110 4h-.1a1.7 1.7 0 00-1.5 1z"/>'),
  check: P('<path d="M5 12.5l4.5 4.5L19 7.5" stroke-width="3"/>'),
  back: P('<path d="M15 5l-7 7 7 7"/>'),
  close: P('<path d="M6 6l12 12M18 6L6 18"/>'),
  search: P('<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/>'),
  play: P('<path d="M7 4l13 8-13 8z" fill="currentColor"/>'),
  swap: P('<path d="M7 4L3 8l4 4M3 8h14M17 20l4-4-4-4M21 16H7"/>'),
  flame: P('<path d="M12 2s5 4.5 5 9.5a5 5 0 01-10 0c0-2 1-3 2-4 0 2 1 3 2 3 0-3-1-5 1-8.5z" fill="currentColor" stroke="none"/>'),
  skip: P('<path d="M5 4l10 8-10 8zM19 5v14"/>'),
  plus: P('<path d="M12 5v14M5 12h14"/>'),
  info: P('<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.5"/>'),
  up: P('<path d="M6 15l6-6 6 6"/>'),
  down: P('<path d="M6 9l6 6 6-6"/>'),
  dots: P('<circle cx="5" cy="12" r="1.6" fill="currentColor"/><circle cx="12" cy="12" r="1.6" fill="currentColor"/><circle cx="19" cy="12" r="1.6" fill="currentColor"/>'),
  trash: P('<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>'),
  scale: P('<rect x="3" y="3" width="18" height="18" rx="4"/><path d="M8 9a5 5 0 018 0M12 9l2-2"/>'),
};
export const html = (tpl) => { const t = document.createElement('template'); t.innerHTML = tpl.trim(); return t.content; };
export function toast(msg) { document.querySelectorAll('.toast:not(.undo)').forEach(x => x.remove()); const e = document.createElement('div'); e.className = 'toast'; e.setAttribute('role', 'status'); e.setAttribute('aria-live', 'polite'); e.textContent = msg; document.body.appendChild(e); setTimeout(() => e.remove(), 2700); }
// Respects Settings › Vibration (falls back to on before state is loaded).
export function haptic(p = 15) { try { if (getState().settings?.vibrate === false) return; navigator.vibrate?.(p); } catch (e) {} }
let actx;
export function beep(freq = 880, dur = .12, n = 1) {
  try {
    actx = actx || new (window.AudioContext || window.webkitAudioContext)();
    for (let i = 0; i < n; i++) { const o = actx.createOscillator(), g = actx.createGain(); o.frequency.value = freq; o.type = 'sine'; g.gain.value = .0001; o.connect(g); g.connect(actx.destination); const t = actx.currentTime + i * (dur + .08); g.gain.exponentialRampToValueAtTime(.25, t + .01); g.gain.exponentialRampToValueAtTime(.0001, t + dur); o.start(t); o.stop(t + dur + .02); }
  } catch (e) {}
}
export function sheet(content, { onClose, label } = {}) {
  const opener = document.activeElement;
  const scrim = document.createElement('div'); scrim.className = 'scrim';
  const s = document.createElement('div'); s.className = 'sheet'; s.innerHTML = '<div class="grab" aria-hidden="true"></div>';
  s.setAttribute('role', 'dialog'); s.setAttribute('aria-modal', 'true'); s.tabIndex = -1;
  if (typeof content === 'string') s.insertAdjacentHTML('beforeend', content); else s.append(content);
  const h = s.querySelector('h2'); if (label) s.setAttribute('aria-label', label); else if (h) { h.id = h.id || 'sh' + Math.random().toString(36).slice(2, 8); s.setAttribute('aria-labelledby', h.id); }
  let closed = false;
  const onKey = e => { if (e.key === 'Escape' && s === [...document.querySelectorAll('.sheet')].pop()) { e.preventDefault(); close(); } };
  const close = () => { if (closed) return; closed = true; document.removeEventListener('keydown', onKey); s.style.transition = 'transform .25s'; s.style.transform = 'translateY(100%)'; scrim.style.opacity = 0; scrim.style.transition = 'opacity .25s'; setTimeout(() => { s.remove(); scrim.remove(); onClose?.(); if (opener?.isConnected && !document.querySelector('.sheet')) try { opener.focus({ preventScroll: true }); } catch (e) {} }, 240); };
  scrim.onclick = close; document.addEventListener('keydown', onKey); document.body.append(scrim, s);
  // move focus into the sheet (first field if any, else the sheet itself) so screen readers and keyboards land there
  requestAnimationFrame(() => { try { s.focus({ preventScroll: true }); } catch (e) {} });
  return { el: s, close };
}
export function confirmSheet({ title, body, ok = 'Confirm', danger = false }) {
  return new Promise(res => {
    const sh = sheet(`<h2 style="margin-bottom:8px">${title}</h2><p class="muted" style="margin-bottom:18px">${body}</p><div class="row"><button class="btn sec" data-n>Cancel</button><button class="btn ${danger ? 'danger' : ''}" data-y>${ok}</button></div>`, { onClose: () => res(false) });
    sh.el.querySelector('[data-n]').onclick = () => sh.close();
    sh.el.querySelector('[data-y]').onclick = () => { res(true); sh.el.querySelector('[data-n]').onclick = null; sh.close(); };
  });
}
export const reducedMotion = () => { try { return matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) { return false; } };
export function countUp(el, to, { dur = 900, dp = 0, suffix = '' } = {}) {
  if (reducedMotion()) { el.textContent = (+to).toFixed(dp) + suffix; return; }
  const t0 = performance.now(); const from = 0;
  const f = now => { const k = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - k, 3); el.textContent = (from + (to - from) * e).toFixed(dp) + suffix; if (k < 1 && el.isConnected) requestAnimationFrame(f); };
  requestAnimationFrame(f);
}
export function animateRings(root = document) { requestAnimationFrame(() => requestAnimationFrame(() => $$('.ring-v', root).forEach(c => c.setAttribute('stroke-dashoffset', c.dataset.off)))); }
export function confetti() {
  if (reducedMotion()) return;
  const c = document.createElement('canvas'); c.className = 'confetti'; document.body.appendChild(c);
  const ctx = c.getContext('2d'); const W = c.width = innerWidth * devicePixelRatio, H = c.height = innerHeight * devicePixelRatio;
  const cols = ['#b6ff3c', '#38e1c4', '#ffb347', '#ff6b7a', '#7aa2ff', '#fff'];
  const ps = Array.from({ length: 140 }, () => ({ x: W / 2 + (Math.random() - .5) * W * .3, y: H * .45, vx: (Math.random() - .5) * 16 * devicePixelRatio, vy: (-Math.random() * 18 - 6) * devicePixelRatio, s: (4 + Math.random() * 7) * devicePixelRatio, c: cols[Math.random() * cols.length | 0], r: Math.random() * 6, vr: (Math.random() - .5) * .4 }));
  let f = 0;
  (function loop() { ctx.clearRect(0, 0, W, H); ps.forEach(p => { p.x += p.vx; p.y += p.vy; p.vy += .5 * devicePixelRatio; p.r += p.vr; ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.r); ctx.fillStyle = p.c; ctx.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2); ctx.restore(); }); if (++f < 170) requestAnimationFrame(loop); else c.remove(); })();
}
let wl = null;
export async function wakeLock(on) { try { if (on) { wl = await navigator.wakeLock?.request('screen'); } else { await wl?.release(); wl = null; } } catch (e) {} }
