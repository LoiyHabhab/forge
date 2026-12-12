// UX polish that sits on top of the views: per-route decorations (banners, "Not today?"),
// the first-run guided tour and the one-time "What's new" sheet.
import { $, $$, toast, sheet } from './ui.js';
import { getState, mutate, onSaveError } from './store.js';
import * as C from './calc.js';
import { A } from './core.js';
import { entryFor, doneOn } from './views1.js';
import { dayChangeBanner } from './planedit.js';

// ---------- per-view decorations (called by main.js after each render) ----------
export function decorate(view, host) {
  const s = getState(); if (!s.profile || !s.plan) return;
  if (view === 'today') {
    const hero = $('.hero', host); if (!hero) return;
    const extra = dayChangeBanner(s); // backup reminder is ranked inside Today's "For you" stack (js/today.js)
    if (extra) hero.insertAdjacentHTML('afterend', extra);
    const today = C.dayKey(), en = entryFor(s, today);
    if (!s.active && en.type !== 'rest' && !doneOn(s, today, en.type === 'cardio' ? 'cardio' : en.session) && !s.logs.some(l => l.d === today))
      ($('.hero-sub', hero) || hero).insertAdjacentHTML('beforeend', '<button class="btn sm ghost not-today" data-act="dayChange">Not today?</button>');
  }
  if (view === 'settings') {
    const app = $$('.card h3', host).find(h => h.textContent.trim() === 'App')?.parentElement;
    app?.insertAdjacentHTML('beforeend', '<button class="btn sec sm" style="margin-top:14px" data-act="tourStart">Replay the app tour</button>');
  }
}

// ---------- first-run guided tour (Today screen, 4 dismissible tips) ----------
const TOUR = [
  ['.hero', 'Today’s workout', 'Tap Start and Forge walks you through every set, weight and rest — with an animated how-to for each exercise.'],
  ['.week', 'Your week', 'Tap “Full plan” to see every session. You can move workouts to other days or edit the exercises.'],
  ['.glance', 'Today at a glance', 'Calories, protein, water and steps. Tap a ring to log — water adds 250 ml per tap. Targets adapt as your weight trend changes.'],
  ['#nav', 'Everything else', 'Progress charts, the exercise library and settings (including backups) live down here.'],
];
let tourEl = null, tourTimer = null;
export const tourOpen = () => !!tourEl;
export function endTour(save = true) {
  clearTimeout(tourTimer); $$('.tour-hl').forEach(e => e.classList.remove('tour-hl'));
  if (tourEl) { tourEl.remove(); tourEl = null; }
  document.removeEventListener('keydown', tourKey);
  if (save) mutate(s => { s.settings.tourDone = Date.now(); delete s.settings.tourForce; });
}
function tourKey(e) { if (e.key === 'Escape') endTour(); }
export function maybeTour(view) {
  clearTimeout(tourTimer); if (tourEl) endTour(false);
  const s = getState();
  if (view !== 'today' || !s.profile || s.settings.tourDone || s.active) return;
  if (s.logs.length >= 3 && !s.settings.tourForce) { mutate(st => { st.settings.tourDone = Date.now(); }); return; } // existing users already know the app
  tourTimer = setTimeout(() => { if (location.hash.replace(/^#\/?/, '').split('/')[0] in { '': 1, today: 1 } && !$('.sheet') && !$('.wk')) step(0); }, 900);
}
function step(i) {
  const [sel, title, body] = TOUR[i] || [];
  if (!sel) return endTour();
  let target = $(sel); if (target && sel.startsWith('[data-act')) target = target.closest('.card') || target;
  if (!target) return step(i + 1);
  $$('.tour-hl').forEach(e => e.classList.remove('tour-hl'));
  const fixed = getComputedStyle(target).position === 'fixed';
  if (!fixed) target.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  target.classList.add('tour-hl');
  if (!tourEl) { tourEl = document.createElement('div'); tourEl.className = 'tour'; tourEl.setAttribute('role', 'dialog'); tourEl.setAttribute('aria-live', 'polite'); document.body.appendChild(tourEl); document.addEventListener('keydown', tourKey); }
  tourEl.setAttribute('aria-label', `Tip ${i + 1} of ${TOUR.length}: ${title}`);
  tourEl.innerHTML = `<div class="tour-spot" aria-hidden="true"></div><div class="tour-tip"><div class="tour-n">${i + 1} / ${TOUR.length}</div><b>${title}</b><p>${body}</p><div class="row sp"><button class="btn sm ghost" data-t="skip">Skip tour</button><button class="btn sm" data-t="next">${i === TOUR.length - 1 ? 'Got it' : 'Next'}</button></div></div>`;
  tourEl.onclick = e => { const t = e.target.closest('[data-t]')?.dataset.t; if (t === 'skip') endTour(); else if (t === 'next') step(i + 1); };
  // The dimmed backdrop with a hole is its own fixed layer above everything (nav included), following the target
  // while it scrolls into view — a box-shadow on the target itself is clipped by overflow and stacking contexts.
  const spotEl = tourEl.firstElementChild, hole = (sel === '#nav' && target.querySelector('.nav-in')) || target, my = tourEl;
  spotEl.style.borderRadius = getComputedStyle(hole).borderRadius;
  const follow = () => { if (tourEl !== my || !spotEl.isConnected) return; const r = hole.getBoundingClientRect(); Object.assign(spotEl.style, { left: r.left - 4 + 'px', top: r.top - 4 + 'px', width: r.width + 8 + 'px', height: r.height + 8 + 'px' }); requestAnimationFrame(follow); };
  follow();
  const place = () => { if (!tourEl) return; const r = target.getBoundingClientRect(), tip = tourEl.querySelector('.tour-tip'), h = tip.offsetHeight, vh = innerHeight; const below = r.bottom + 12 + h < vh - 80; tip.style.top = Math.max(12, Math.min(vh - h - 12, below ? r.bottom + 12 : r.top - h - 12)) + 'px'; tip.dataset.side = below ? 'below' : 'above'; };
  place(); setTimeout(place, 420);
  setTimeout(() => tourEl?.querySelector('[data-t=next]')?.focus({ preventScroll: true }), 60);
}

// ---------- "What's new" (once per notes version, only after an update) ----------
const NOTES_V = 1;
const NOTES = [
  ['✏️', 'Edit your plan', 'Plan › Edit: move workouts to other days, reorder, add, remove or swap exercises.'],
  ['😴', 'Not today?', 'Swap today’s workout for a rest day or move it to tomorrow — your streak is safe.'],
  ['🛟', 'Safer data', 'Automatic weekly backups in the Android app, a backup reminder in the browser and one-tap restore.'],
  ['♿', 'Easier to use', 'Bigger tap targets, better contrast and screen-reader labels throughout.'],
];
export function maybeWhatsNew() {
  const build = window.FORGE_BUILD, s = getState();
  if (!build || !s.profile) return;
  const prev = s.settings.seenBuild;
  if (prev === build) return;
  const show = prev !== undefined || s.logs.length > 0 ? (s.settings.seenNotes || 0) < NOTES_V : false; // brand-new installs skip it
  mutate(st => { st.settings.seenBuild = build; st.settings.seenNotes = NOTES_V; });
  if (!show) return;
  setTimeout(() => {
    if ($('.sheet') || $('.wk') || tourEl) return;
    const sh = sheet(`<h2 style="margin-bottom:4px">What’s new</h2><p class="muted small" style="margin-bottom:14px">Forge was updated (build ${C.esc(build)}).</p>${NOTES.map(([i, t, b]) => `<div class="wn-row"><span class="wn-i" aria-hidden="true">${i}</span><div><b>${t}</b><p class="small muted">${b}</p></div></div>`).join('')}<button class="btn" style="margin-top:8px" data-ok>Nice</button>`);
    sh.el.querySelector('[data-ok]').onclick = () => sh.close();
  }, 1400);
}

// ---------- storage-full warning ----------
let warned = 0;
onSaveError(() => { if (Date.now() - warned < 60000) return; warned = Date.now(); toast('Storage is full — save a backup in Settings › Your data'); });
A.tourStart = () => { mutate(s => { delete s.settings.tourDone; s.settings.tourForce = true; }); location.hash = '#/today'; };
