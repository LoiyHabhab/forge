// Parametric side-view exercise figure renderer.
// Anim format (window.ANIMS[id]):
//  { poses:[{hip,neck,head,knee,foot,elbow,hand, kneeB?,footB?,elbowB?,handB?, toe?,toeB?, focus?, cue?, hold?}],
//    dur?:ms per transition, props?:{back,front,move:[{svg,to:[[dx,dy]...per pose],z:'back'|'front'}],cables:[{from:[x,y],to:'hand'|'handB'|[x,y]}]},
//    thumb?: poseIndex }
// Optional per pose: armLen / armLenB = [upper arm, forearm] length factors (default [1,1]) for limbs that point toward or away
// from the viewer (foreshortening), e.g. the wide elbows of a face pull seen from the side. Give them on every pose of an anim.
// legLen / legLenB = [thigh, shin] and torsoLen = factor do the same for legs and trunk (front views, a knee lifted out to the side).
// props.move[i].sc = [scale per pose] (+ pivot:[x,y]) scales a moving prop (something coming toward the viewer).
// props.scroll = { step, gap }: ground marks that slide backward `step` px per pose step (walking on the spot), repeating every `gap`.
// props.clip = true: moving `back` props are clipped to the picture and the floor line (a flight of stairs sliding past).
// All joints are [x,y] in a 260x190 viewBox; floor is y=170; figure faces right.
// Segment lengths are enforced by the renderer so poses only need approximate directions.
import { mount3D, supports3D, MUS_LABEL } from './fig3d.js';
import { timeline } from './fig-time.js';
const NS = 'http://www.w3.org/2000/svg';
export const FLOOR = 170;
export const LEN = { torso: 46, thigh: 35, shin: 33, uarm: 27, farm: 25, head: 16 };

const norm = (a, b, len) => {
  const dx = b[0] - a[0], dy = b[1] - a[1], d = Math.hypot(dx, dy) || 1;
  return [a[0] + dx / d * len, a[1] + dy / d * len];
};
const lerp = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
const ONE = [1, 1], TOE = [11, 3];

export function solve(p) {
  const hip = p.hip;
  const ll = p.legLen || ONE, llB = p.legLenB || ll;
  const neck = norm(hip, p.neck, LEN.torso * (p.torsoLen ? p.torsoLen[0] : 1));
  const head = norm(neck, p.head, LEN.head);
  const knee = norm(hip, p.knee, LEN.thigh * ll[0]);
  const foot = norm(knee, p.foot, LEN.shin * ll[1]);
  const kneeB = norm(hip, p.kneeB || p.knee, LEN.thigh * llB[0]);
  const footB = norm(kneeB, p.footB || p.foot, LEN.shin * llB[1]);
  const al = p.armLen || ONE, alB = p.armLenB || al;
  const elbow = norm(neck, p.elbow, LEN.uarm * al[0]);
  const hand = norm(elbow, p.hand, LEN.farm * al[1]);
  const elbowB = norm(neck, p.elbowB || p.elbow, LEN.uarm * alB[0]);
  const handB = norm(elbowB, p.handB || p.hand, LEN.farm * alB[1]);
  const toe = p.toe ? [foot[0] + p.toe[0], foot[1] + p.toe[1]] : [foot[0] + 11, foot[1] + 3];
  const toeB = p.toeB ? [footB[0] + p.toeB[0], footB[1] + p.toeB[1]] : (p.toe ? [footB[0] + p.toe[0], footB[1] + p.toe[1]] : [footB[0] + 11, footB[1] + 3]);
  return { hip, neck, head, knee, foot, kneeB, footB, elbow, hand, elbowB, handB, toe, toeB, focus: p.focus };
}

const dflt = (p, k) => k === 'toe' ? TOE : k === 'toeB' ? p.toe || TOE : k === 'armLen' || k === 'legLen' || k === 'torsoLen' ? ONE : k === 'armLenB' ? p.armLen || ONE : k === 'legLenB' ? p.legLen || ONE : /B$/.test(k) ? p[k.slice(0, -1)] : null;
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

function build(svg, anim, o = {}) {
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
  g.backMove = el('g', {}, pr.clip ? el('svg', { x: 0, y: 0, width: 260, height: FLOOR + 3 }, svg) : svg); // clip: moving props that run past the picture (a sliding flight of stairs)
  // range of motion: faint outlines of the start and the end position (live figures only; they fade near their own pose)
  g.ghosts = o.ghost && !anim.cycle && anim.poses.length > 1 ? [0, anim.poses.length - 1].map(i => {
    const gg = el('g', { class: 'fig-ghost' }, svg), s = solve(anim.poses[i]);
    for (const [a, b, w] of [[s.hip, s.neck, 9], [s.hip, s.knee, 6.5], [s.knee, s.foot, 5.5], [s.foot, s.toe, 4], [s.neck, s.elbow, 4.5], [s.elbow, s.hand, 4.5]]) set(line(gg, '', w), a, b);
    el('circle', { cx: s.head[0], cy: s.head[1], r: 8.5 }, gg);
    return { gg, i };
  }) : [];
  g.far = el('g', { class: 'fig-far' }, svg);
  g.far.append(...['thighB', 'shinB', 'toeLB', 'uarmB', 'farmB'].map(k => (g[k] = line(g.far, 'fig-limb', k.startsWith('uarm') || k.startsWith('farm') ? 5 : k === 'toeLB' ? 4 : 6.5))));
  g.torso = line(svg, 'fig-body', 11);
  g.near = el('g', {}, svg);
  ['thigh', 'shin', 'toeL'].forEach(k => (g[k] = line(g.near, 'fig-limb near', k === 'toeL' ? 4.5 : k === 'thigh' ? 8 : 6.5)));
  g.headC = el('circle', { r: 9.5, class: 'fig-head' }, svg);
  g.focus = el('circle', { r: 7, class: 'fig-focus' }, svg);
  g.arm = el('g', {}, svg);
  ['uarm', 'farm'].forEach(k => (g[k] = line(g.arm, 'fig-limb arm', 5.5)));
  g.handB = el('circle', { r: 2.9, class: 'fig-hand far' }, g.far);
  g.hair = el('path', { class: 'fig-hair' }, svg);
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
  g.handB.setAttribute('cx', s.handB[0]); g.handB.setAttribute('cy', s.handB[1]);
  { // hair: a cap over the back / top of the head, turned with the neck
    const a = Math.atan2(s.head[1] - s.neck[1], s.head[0] - s.neck[0]) * 180 / Math.PI + 90;
    g.hair.setAttribute('d', 'M-9.6 1.5A9.6 9.6 0 0 1 6.2 -7.4Q1 -5.5 -1.5 -1.5Q-5 -1 -6.2 4.6Q-9 4.5 -9.6 1.5Z');
    g.hair.setAttribute('transform', `translate(${s.head[0].toFixed(2)} ${s.head[1].toFixed(2)}) rotate(${a.toFixed(1)})`);
  }
  if (g.ghosts.length) { const u = idxF / (anim.poses.length - 1); for (const { gg, i } of g.ghosts) { const d = Math.abs(u - (i ? 1 : 0)), a = Math.min(1, Math.max(0, (d - .14) / .4)); gg.style.opacity = (a * a * (3 - 2 * a) * .2).toFixed(3); } }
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
let ticking = false, lastT = 0;
function tick(now) {
  const dt = Math.min(64, lastT ? now - lastT : 16); lastT = now;
  for (const f of [...active]) {
    if (!f.svg.isConnected) { active.delete(f); f.io && f.io.disconnect(); continue; }
    if (f.vis) f.step(dt);
  }
  if ([...active].some(f => f.vis) && !document.hidden) requestAnimationFrame(tick); else { ticking = false; lastT = 0; }
}
const kick = () => { if (!ticking && active.size && !document.hidden) { ticking = true; lastT = 0; requestAnimationFrame(tick); } };
document.addEventListener('visibilitychange', kick);

function mount2D(container, anim, opts) {
  const svg = el('svg', { class: 'fig-svg', role: 'img', 'aria-label': 'Exercise animation' });
  container.appendChild(svg);
  const g = build(svg, anim, { ghost: opts.ghost });
  const tl = timeline(anim, { tempo: opts.tempo, reps: opts.reps });
  let paused = false, speed = 1;
  const showCue = i => { if (opts.cue && anim.poses[i].cue) opts.cue(anim.poses[i].cue); };
  draw(g, anim, anim.poses[0], 0); showCue(0);
  if (opts.hud) opts.hud(tl.state, tl);
  const f = {
    svg, vis: true,
    step(dt) {
      if (paused) return;
      const st = tl.advance(dt * speed);
      if (st.cue >= 0) showCue(st.cue);
      draw(g, anim, st.e > 0 && st.e < 1 ? mix(anim.poses[st.a], anim.poses[st.b], st.e) : anim.poses[st.e >= 1 ? st.b : st.a], st.u);
      if (opts.hud) opts.hud(st, tl);
    },
  };
  // off-screen figures do not animate
  f.io = typeof IntersectionObserver !== 'undefined' ? new IntersectionObserver(es => { f.vis = es[es.length - 1].isIntersecting; kick(); }) : null;
  f.io && f.io.observe(svg);
  active.add(f); kick();
  return { destroy() { active.delete(f); f.io && f.io.disconnect(); svg.remove(); }, pause() { paused = true; }, play() { paused = false; }, setSpeed(v) { speed = v; }, timeline: tl, svg };
}

const LS_KEY = 'forge.fig3d';
const pref3D = () => { try { return localStorage.getItem(LS_KEY) !== '0'; } catch (e) { return true; } };
// A 3D scene exists when the exercise has an ANIMS3D entry, or needs none (no equipment drawn in 2D).
const has3D = (id, anim) => !!(window.ANIMS3D || {})[id] || !(anim.props && (anim.props.back || anim.props.front || (anim.props.move || []).length));

// Strip under the viewer: the tempo as it happens (Lift 1 s · Pause 1 s · Lower 3 s, the running phase fills up), a rep counter,
// and which muscles glow (primary = lime, secondary = softer).
function makeBar(id, o) {
  const mus = ((window.ANIMS3D || {})[id] || {}).mus || {}, names = Object.keys(mus).sort((a, b) => mus[b] - mus[a]);
  const bar = document.createElement('div'); bar.className = 'fig-bar';
  bar.innerHTML = '<div class="fig-tempo" hidden></div>' + (names.length && o.legend !== false ? `<div class="fig-legend" aria-label="Muscles worked">${names.map(n => `<span class="${mus[n] >= .9 ? 'm1' : 'm2'}"><i></i>${MUS_LABEL[n] || n}</span>`).join('')}<em>${names.some(n => mus[n] < .9) ? 'main · helping' : 'main'}</em></div>` : '');
  const tp = bar.firstChild;
  let built = null, phEls = [], repEl = null, lastPh = -2, lastRep = '', lastW = -1;
  return {
    el: bar,
    hud(st, tl) {
      if (built !== tl) { // (re)build for this timeline: 2D and 3D share the strip
        built = tl; lastPh = -2; lastRep = ''; lastW = -1;
        tp.hidden = !tl.phases;
        if (tl.phases) {
          tp.innerHTML = tl.phases.map(p => `<span class="ph ${p.key}" style="flex:${p.secs + .8}"><i></i><b>${p.label}</b> ${p.secs} s</span>`).join('') + '<span class="rep" aria-live="off"></span>';
          tp.setAttribute('aria-label', 'Tempo: ' + tl.phases.map(p => `${p.label.toLowerCase()} ${p.secs} seconds`).join(', '));
          phEls = [...tp.querySelectorAll('.ph')]; repEl = tp.querySelector('.rep');
        }
      }
      if (!tl.phases) return;
      if (st.ph !== lastPh) { phEls.forEach((e, i) => { e.classList.toggle('on', i === st.ph); e.classList.toggle('done', st.ph >= 0 ? i < st.ph : false); if (i !== st.ph) e.firstChild.style.transform = `scaleX(${st.ph >= 0 && i < st.ph ? 1 : 0})`; }); lastPh = st.ph; lastW = -1; }
      if (st.ph >= 0) { const w = Math.round(st.pt * 100); if (w !== lastW) { lastW = w; phEls[st.ph].firstChild.style.transform = `scaleX(${(w / 100).toFixed(2)})`; } }
      const r = st.rest ? 'Rest' : tl.total ? `Rep ${st.rep}/${tl.reps}` : `Rep ${st.rep}`;
      if (r !== lastRep) { lastRep = r; repEl.textContent = r; repEl.classList.toggle('rest', st.rest); }
    },
  };
}

// mountFigure(container, id, { cueEl, mode:'2d'|'3d', toggle:false, tempo:'3-0-1', reps:10, bar:false }) -> { destroy, pause, play, svg, mode, viewer }
// Default: interactive 3D viewer (js/fig3d.js) when WebGL works, with a small 2D/3D switch remembered in localStorage.
// Falls back to the 2D SVG renderer when WebGL is missing, fails to initialise, the context is lost, or a newer viewer needs the
// context (at most two 3D viewers are alive at once). tempo / reps drive the rep timing (js/fig-time.js) and the strip under the
// picture (tempo phases, rep counter, muscle legend); bar:false (or toggle:false, the compact embed) leaves the strip out.
export function mountFigure(container, id, opts = {}) {
  const anim = (window.ANIMS || {})[id];
  const cueEl = opts.cueEl;
  for (const c of [...container.childNodes]) if (c !== cueEl) c.remove();
  if (!anim) { container.insertAdjacentHTML('afterbegin', '<div class="fig-missing">Animation coming soon</div>'); return { destroy() {} }; }
  container.classList.add('fig-host');
  const cue = t => { if (cueEl) cueEl.textContent = t; };
  const bar = opts.bar === false || (opts.bar == null && opts.toggle === false) ? null : makeBar(id, opts);
  if (bar) container.after(bar.el);
  const common = { cue, tempo: opts.tempo, reps: opts.reps, hud: bar ? bar.hud : null };
  let can3D = has3D(id, anim) && supports3D();
  let mode = opts.mode || (can3D && pref3D() ? '3d' : '2d');
  if (!can3D) mode = '2d';
  let cur = null, paused = false, dead = false, btn = null;
  const start = () => {
    cur?.destroy(); cur = null;
    if (mode === '3d') {
      try {
        cur = mount3D(container, anim, (window.ANIMS3D || {})[id], { solve, mix }, Object.assign({
          onLost() { if (!dead) { can3D = false; mode = '2d'; start(); } },
          onEvict() { if (!dead) { mode = '2d'; start(); } }, // a newer viewer took the WebGL context: show the drawing, 3D stays available
        }, common));
      } catch (e) { console.warn('3D viewer unavailable, using 2D', e); can3D = false; mode = '2d'; }
    }
    if (!cur) cur = mount2D(container, anim, Object.assign({ ghost: opts.toggle !== false && opts.ghost !== false }, common));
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
    destroy() { dead = true; cur?.destroy(); cur = null; btn?.remove(); bar?.el.remove(); },
    pause() { paused = true; cur?.pause(); }, play() { paused = false; cur?.play(); },
    get svg() { return cur?.svg; }, get mode() { return mode; }, get viewer() { return mode === '3d' ? cur : null; }, get bar() { return bar?.el; },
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
