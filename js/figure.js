// Parametric side-view exercise figure renderer.
// Anim format (window.ANIMS[id]):
//  { poses:[{hip,neck,head,knee,foot,elbow,hand, kneeB?,footB?,elbowB?,handB?, toe?,toeB?, focus?, cue?, hold?}],
//    dur?:ms per transition, props?:{back,front,move:[{svg,to:[[dx,dy]...per pose],z:'back'|'front'}],cables:[{from:[x,y],to:'hand'|'handB'|[x,y]}]},
//    thumb?: poseIndex }
// Optional per pose: armLen / armLenB = [upper arm, forearm] length factors (default [1,1]) for limbs that point toward or away
// from the viewer (foreshortening), e.g. the wide elbows of a face pull seen from the side. Give them on every pose of an anim.
// props.move[i].sc = [scale per pose] (+ pivot:[x,y]) scales a moving prop (something coming toward the viewer).
// props.scroll = { step, gap }: ground marks that slide backward `step` px per pose step (walking on the spot), repeating every `gap`.
// All joints are [x,y] in a 260x190 viewBox; floor is y=170; figure faces right.
// Segment lengths are enforced by the renderer so poses only need approximate directions.
import { mount3D, supports3D } from './fig3d.js';
const NS = 'http://www.w3.org/2000/svg';
export const FLOOR = 170;
export const LEN = { torso: 46, thigh: 35, shin: 33, uarm: 27, farm: 25, head: 16 };

const norm = (a, b, len) => {
  const dx = b[0] - a[0], dy = b[1] - a[1], d = Math.hypot(dx, dy) || 1;
  return [a[0] + dx / d * len, a[1] + dy / d * len];
};
const lerp = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
const ease = t => t * t * t * (t * (t * 6 - 15) + 10);
const ONE = [1, 1], TOE = [11, 3];

export function solve(p) {
  const hip = p.hip;
  const neck = norm(hip, p.neck, LEN.torso);
  const head = norm(neck, p.head, LEN.head);
  const knee = norm(hip, p.knee, LEN.thigh);
  const foot = norm(knee, p.foot, LEN.shin);
  const kneeB = norm(hip, p.kneeB || p.knee, LEN.thigh);
  const footB = norm(kneeB, p.footB || p.foot, LEN.shin);
  const al = p.armLen || ONE, alB = p.armLenB || al;
  const elbow = norm(neck, p.elbow, LEN.uarm * al[0]);
  const hand = norm(elbow, p.hand, LEN.farm * al[1]);
  const elbowB = norm(neck, p.elbowB || p.elbow, LEN.uarm * alB[0]);
  const handB = norm(elbowB, p.handB || p.hand, LEN.farm * alB[1]);
  const toe = p.toe ? [foot[0] + p.toe[0], foot[1] + p.toe[1]] : [foot[0] + 11, foot[1] + 3];
  const toeB = p.toeB ? [footB[0] + p.toeB[0], footB[1] + p.toeB[1]] : (p.toe ? [footB[0] + p.toe[0], footB[1] + p.toe[1]] : [footB[0] + 11, footB[1] + 3]);
  return { hip, neck, head, knee, foot, kneeB, footB, elbow, hand, elbowB, handB, toe, toeB, focus: p.focus };
}

const dflt = (p, k) => k === 'toe' ? TOE : k === 'toeB' ? p.toe || TOE : k === 'armLen' ? ONE : k === 'armLenB' ? p.armLen || ONE : /B$/.test(k) ? p[k.slice(0, -1)] : null;
export function mix(a, b, t) {
  const out = {};
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
    if (['cue', 'hold'].includes(k)) continue;
    // a joint that one pose leaves out blends from / to what solve() would use for that pose (far side = near side, default
    // toe), not from the other pose's value: otherwise the limb teleports on the first frame of the transition
    const va = a[k] || dflt(a, k) || b[k], vb = b[k] || dflt(b, k) || a[k];
    if (Array.isArray(va)) out[k] = lerp(va, vb, t);
  }
  return out;
}

const el = (n, attrs = {}, parent) => {
  const e = document.createElementNS(NS, n);
  for (const k in attrs) e.setAttribute(k, attrs[k]);
  if (parent) parent.appendChild(e);
  return e;
};
const line = (parent, cls, w) => el('line', { class: cls, 'stroke-width': w, 'stroke-linecap': 'round' }, parent);

function build(svg, anim) {
  svg.setAttribute('viewBox', anim.viewBox || '0 0 260 190'); // anim.viewBox: a little more room for movements that reach past the frame (same 260:190 shape)
  svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
  const g = {};
  el('rect', { x: 0, y: FLOOR + 3, width: 260, height: 2, rx: 1, class: 'fig-floor' }, svg);
  const pr = anim.props || {};
  if (pr.scroll) { // ground marks sliding past under a figure that walks on the spot
    const gap = pr.scroll.gap;
    g.scroll = el('g', { class: 'fig-ground' }, el('svg', { x: 0, y: 0, width: 260, height: 190 }, svg)); // nested svg = clipped to the viewBox
    for (let x = -gap, i = 0; x <= 260 + gap; x += gap / 2, i++) el('line', i % 2 ? { x1: x, y1: FLOOR + 7.5, x2: x - 3, y2: FLOOR + 11.5, class: 'fig-ground-s' } : { x1: x, y1: FLOOR + 7.5, x2: x - 6, y2: FLOOR + 15.5 }, g.scroll);
  }
  g.back = el('g', {}, svg);
  g.backMove = el('g', {}, svg);
  g.far = el('g', { class: 'fig-far' }, svg);
  g.far.append(...['thighB', 'shinB', 'toeLB', 'uarmB', 'farmB'].map(k => (g[k] = line(g.far, 'fig-limb', k.startsWith('uarm') || k.startsWith('farm') ? 5 : k === 'toeLB' ? 4 : 6.5))));
  g.torso = line(svg, 'fig-body', 11);
  g.near = el('g', {}, svg);
  ['thigh', 'shin', 'toeL'].forEach(k => (g[k] = line(g.near, 'fig-limb near', k === 'toeL' ? 4.5 : k === 'thigh' ? 8 : 6.5)));
  g.headC = el('circle', { r: 9.5, class: 'fig-head' }, svg);
  g.focus = el('circle', { r: 7, class: 'fig-focus' }, svg);
  g.arm = el('g', {}, svg);
  ['uarm', 'farm'].forEach(k => (g[k] = line(g.arm, 'fig-limb arm', 5.5)));
  g.hand = el('circle', { r: 3.4, class: 'fig-hand' }, svg);
  g.frontMove = el('g', {}, svg);
  g.front = el('g', {}, svg);
  g.cables = el('g', {}, svg);
  g.back.innerHTML = pr.back || '';
  g.front.innerHTML = pr.front || '';
  g.moves = (pr.move || []).map(m => {
    const grp = el('g', {}, m.z === 'front' ? g.frontMove : g.backMove);
    grp.innerHTML = m.svg;
    return { grp, m };
  });
  g.cableEls = (pr.cables || []).map(c => ({ c, ln: el('line', { class: 'fig-cable' }, c.z === 'back' ? g.backMove : g.cables) })); // z:'back' = behind the figure
  return g;
}

const set = (e, a, b) => { e.setAttribute('x1', a[0]); e.setAttribute('y1', a[1]); e.setAttribute('x2', b[0]); e.setAttribute('y2', b[1]); };

function draw(g, anim, pose, idxF) {
  const s = solve(pose);
  set(g.torso, s.hip, s.neck);
  set(g.thigh, s.hip, s.knee); set(g.shin, s.knee, s.foot); set(g.toeL, s.foot, s.toe);
  set(g.thighB, s.hip, s.kneeB); set(g.shinB, s.kneeB, s.footB); set(g.toeLB, s.footB, s.toeB);
  set(g.uarm, s.neck, s.elbow); set(g.farm, s.elbow, s.hand);
  set(g.uarmB, s.neck, s.elbowB); set(g.farmB, s.elbowB, s.handB);
  g.headC.setAttribute('cx', s.head[0]); g.headC.setAttribute('cy', s.head[1]);
  g.hand.setAttribute('cx', s.hand[0]); g.hand.setAttribute('cy', s.hand[1]);
  if (s.focus) { g.focus.setAttribute('cx', s.focus[0]); g.focus.setAttribute('cy', s.focus[1]); g.focus.style.display = ''; } else g.focus.style.display = 'none';
  const i0 = Math.floor(idxF), i1 = Math.min(i0 + 1, anim.poses.length - 1), f = idxF - i0;
  g.moves.forEach(({ grp, m }) => {
    const a = m.to[i0] || [0, 0], b = m.to[i1] || a;
    const d = lerp(a, b, f);
    let tr = `translate(${d[0].toFixed(2)} ${d[1].toFixed(2)})`;
    if (m.sc) { const s0 = m.sc[i0] ?? 1, k = s0 + ((m.sc[i1] ?? s0) - s0) * f, c = m.pivot || [0, 0]; tr += ` translate(${c[0]} ${c[1]}) scale(${k.toFixed(3)}) translate(${-c[0]} ${-c[1]})`; }
    grp.setAttribute('transform', tr);
  });
  if (g.scroll) { const sc = anim.props.scroll; g.scroll.setAttribute('transform', `translate(${(-((idxF * sc.step) % sc.gap)).toFixed(2)} 0)`); }
  g.cableEls.forEach(({ c, ln }) => {
    const t = c.to === 'hand' ? s.hand : c.to === 'handB' ? s.handB : c.to;
    const from = c.fromMove != null ? (() => { const m = g.moves[c.fromMove].m; const a = m.to[i0] || [0, 0], b = m.to[i1] || a, d = lerp(a, b, f); return [c.from[0] + d[0], c.from[1] + d[1]]; })() : c.from;
    set(ln, from, t);
  });
  return s;
}

// sequence index path: 0,1,..,n-1,n-2,..,1 (ping-pong), loops
function seq(n) { const a = []; for (let i = 0; i < n; i++) a.push(i); for (let i = n - 2; i >= 1; i--) a.push(i); return a; }

const active = new Set();
let ticking = false;
function tick(now) {
  for (const f of [...active]) {
    if (!f.svg.isConnected) { active.delete(f); continue; }
    f.step(now);
  }
  if (active.size && !document.hidden) requestAnimationFrame(tick); else ticking = false;
}
document.addEventListener('visibilitychange', () => { if (!document.hidden && active.size && !ticking) { ticking = true; requestAnimationFrame(tick); } });

function mount2D(container, anim, opts) {
  const svg = el('svg', { class: 'fig-svg', role: 'img', 'aria-label': 'Exercise animation' });
  container.appendChild(svg);
  const g = build(svg, anim);
  const order = anim.cycle ? Array.from({ length: anim.poses.length - 1 }, (_, i) => i) : seq(anim.poses.length);
  const dur = anim.dur || 1300;
  let k = 0, t0 = null, paused = false;
  const showCue = i => { if (opts.cue && anim.poses[i].cue) opts.cue(anim.poses[i].cue); };
  draw(g, anim, anim.poses[0], 0); showCue(0);
  const f = {
    svg,
    step(now) {
      if (paused) return;
      if (t0 === null) t0 = now;
      const a = order[k % order.length], b = order[(k + 1) % order.length];
      const hold = anim.poses[a].hold || 0;
      const el_ = now - t0;
      if (el_ < hold) { draw(g, anim, anim.poses[a], a); return; }
      const tt = Math.min(1, (el_ - hold) / dur);
      if (f._cuedK !== k) { f._cuedK = k; showCue(b); }
      const e = anim.cycle ? tt : ease(tt); // continuous cycles (bike, walking) must not pulse
      draw(g, anim, mix(anim.poses[a], anim.poses[b], e), a + (b - a) * e);
      if (tt >= 1) { k++; t0 = now; }
    },
  };
  active.add(f);
  if (!ticking) { ticking = true; requestAnimationFrame(tick); }
  return { destroy() { active.delete(f); svg.remove(); }, pause() { paused = true; }, play() { paused = false; t0 = null; }, svg };
}

const LS_KEY = 'forge.fig3d';
const pref3D = () => { try { return localStorage.getItem(LS_KEY) !== '0'; } catch (e) { return true; } };
// A 3D scene exists when the exercise has an ANIMS3D entry, or needs none (no equipment drawn in 2D).
const has3D = (id, anim) => !!(window.ANIMS3D || {})[id] || !(anim.props && (anim.props.back || anim.props.front || (anim.props.move || []).length));

// mountFigure(container, id, { cueEl, mode:'2d'|'3d', toggle:false }) -> { destroy, pause, play, svg, mode, viewer }
// Default: interactive 3D viewer (js/fig3d.js) when WebGL works, with a small 2D/3D switch remembered in localStorage.
// Falls back to the 2D SVG renderer when WebGL is missing, fails to initialise, or the context is lost.
export function mountFigure(container, id, opts = {}) {
  const anim = (window.ANIMS || {})[id];
  const cueEl = opts.cueEl;
  for (const c of [...container.childNodes]) if (c !== cueEl) c.remove();
  if (!anim) { container.insertAdjacentHTML('afterbegin', '<div class="fig-missing">Animation coming soon</div>'); return { destroy() {} }; }
  container.classList.add('fig-host');
  const cue = t => { if (cueEl) cueEl.textContent = t; };
  let can3D = has3D(id, anim) && supports3D();
  let mode = opts.mode || (can3D && pref3D() ? '3d' : '2d');
  if (!can3D) mode = '2d';
  let cur = null, paused = false, dead = false, btn = null;
  const start = () => {
    cur?.destroy(); cur = null;
    if (mode === '3d') {
      try {
        cur = mount3D(container, anim, (window.ANIMS3D || {})[id], { solve, mix }, { cue, onLost() { if (!dead) { can3D = false; mode = '2d'; start(); } } });
      } catch (e) { console.warn('3D viewer unavailable, using 2D', e); can3D = false; mode = '2d'; }
    }
    if (!cur) cur = mount2D(container, anim, { cue });
    if (paused) cur.pause();
    container.classList.toggle('fig-3d', mode === '3d');
    if (btn) { btn.hidden = !can3D; btn.textContent = mode === '3d' ? '2D' : '3D'; btn.setAttribute('aria-label', mode === '3d' ? 'Switch to 2D view' : 'Switch to 3D view'); container.appendChild(btn); }
  };
  if (opts.toggle !== false && can3D) {
    btn = document.createElement('button'); btn.type = 'button'; btn.className = 'fig-mode';
    btn.addEventListener('click', e => {
      e.stopPropagation();
      mode = mode === '3d' ? '2d' : '3d';
      try { localStorage.setItem(LS_KEY, mode === '3d' ? '1' : '0'); } catch (_) { }
      start();
    });
  }
  start();
  return {
    destroy() { dead = true; cur?.destroy(); cur = null; btn?.remove(); },
    pause() { paused = true; cur?.pause(); }, play() { paused = false; cur?.play(); },
    get svg() { return cur?.svg; }, get mode() { return mode; }, get viewer() { return mode === '3d' ? cur : null; },
  };
}

// Static preview (inline svg markup) for lists
export function thumbSVG(id) {
  const anim = (window.ANIMS || {})[id];
  return anim ? frameSVG(id, anim.thumb ?? Math.min(1, anim.poses.length - 1)) : '';
}
// One frame of the 2D animation as inline svg markup; idxF may be fractional (in-between of two poses, linear). Used by dev/ tools.
export function frameSVG(id, idxF) {
  const anim = (window.ANIMS || {})[id];
  if (!anim) return '';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('class', 'fig-svg thumb');
  const g = build(svg, anim), n = anim.poses.length - 1, i = Math.min(Math.floor(idxF), n), f = idxF - i;
  draw(g, anim, f > 0 && i < n ? mix(anim.poses[i], anim.poses[i + 1], f) : anim.poses[i], idxF);
  return svg.outerHTML;
}
