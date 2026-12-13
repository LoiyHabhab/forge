// Rep timing shared by the 2D and 3D exercise figures.
// Two modes:
//  - 'stroke': a normal lift. The poses 0..n-1 are one continuous stroke out and one back (no stop at the in-between poses),
//    with a hold at each end. With a `tempo` ("3-1-1" = lower · pause · lift, seconds) the stroke takes exactly that long, so
//    the animation itself teaches the tempo: the lowering (eccentric) half runs at a slow, even speed, the lift is quicker
//    with a soft start and a longer settle. Without a tempo the authored `dur` (ms per pose step) and pose `hold`s are used.
//  - 'steps': pose-to-pose with a stop at every pose (alternating sides, holds, rowing) or a constant-speed loop (`cycle`).
// Which half is the lowering: `anim.ecc` = 'out' (start -> last pose lowers the weight: squat, push-up, bench press) or
// 'back' (start is the stretched position: curls, rows, pulldowns, machines). When it is not given it is read from the cue of
// pose 0 (the text shown while returning to the start): "Press / Push / Stand / Drive / Rise ..." means the way back is the lift.
const clamp01 = t => t < 0 ? 0 : t > 1 ? 1 : t;
export const smoother = t => t * t * t * (t * (t * 6 - 15) + 10);
// trapezoid speed profile: speed ramps up over the first r1 of the time, is constant, ramps down over the last r2
export function trap(t, r1, r2) {
  t = clamp01(t);
  const v = 1 / (1 - r1 / 2 - r2 / 2);
  return t < r1 ? v * t * t / (2 * r1) : t <= 1 - r2 ? v * (t - r1 / 2) : 1 - v * (1 - t) * (1 - t) / (2 * r2);
}
export const easeEcc = t => trap(t, .16, .2);   // lowering: steady and controlled
export const easeCon = t => trap(t, .22, .5);   // lifting: accelerate, then a longer settle into the end position
const LIFT0 = /^\s*(press|push|stand|drive|rise|squeeze glutes, stand)/i;
export const eccOut = src => src.ecc ? src.ecc === 'out' : LIFT0.test(src.poses[0].cue || '');
export const parseTempo = t => /^\d-\d-\d$/.test(t || '') ? t.split('-').map(Number) : null;
const LABEL = { ecc: 'Lower', con: 'Lift', pause: 'Pause', rest: 'Rest' };

// src: the animation ({ poses, dur, cycle }). o: { tempo: 'e-p-c', reps: n }.
// Returns { mode, phases, reps, advance(dtMs) -> state, state }.  state: { a, b, e (pose a -> b, eased 0..1), u (pose index,
// fractional), cue (pose index whose cue to show now, or -1 = unchanged), ph / pt (index into `phases` and progress 0..1, tempo
// only), rep (1-based, tempo only), rest (set finished, resting), air (0..1 lungs: fills while lowering, empties on the lift; null = free breathing) }
export function timeline(src, o = {}) {
  const poses = src.poses, n = poses.length, dur = src.dur || 1300;
  const inner = poses.slice(1, -1).some(p => p.hold);
  const stroke = !src.cycle && n >= 2 && n <= 6 && !inner && src.stroke !== false;
  const st = { a: 0, b: 0, e: 0, u: 0, cue: 0, ph: -1, pt: 0, rep: 1, rest: false, air: null };
  if (!stroke) {
    const order = src.cycle ? Array.from({ length: n - 1 }, (_, i) => i) : (() => { const a = []; for (let i = 0; i < n; i++) a.push(i); for (let i = n - 2; i >= 1; i--) a.push(i); return a; })();
    let k = 0, tl = 0, cued = -1;
    return {
      mode: 'steps', phases: null, reps: 0, state: st,
      advance(dt) {
        tl += dt; st.cue = -1;
        for (let guard = 0; guard < 8; guard++) {
          const a = order[k % order.length], b = order[(k + 1) % order.length], hold = poses[a].hold || 0;
          if (tl < hold) { st.a = a; st.b = b; st.e = 0; st.u = a; return st; }
          if (cued !== k) { cued = k; st.cue = b; }
          const tt = Math.min(1, (tl - hold) / dur);
          st.a = a; st.b = b; st.e = src.cycle ? tt : smoother(tt); st.u = a + (b - a) * st.e;
          if (tt < 1) return st;
          tl -= hold + dur; k++;
        }
        return st;
      },
    };
  }
  const T = parseTempo(o.tempo), out = eccOut(src) ? 'ecc' : 'con', back = out === 'ecc' ? 'con' : 'ecc';
  const reps = T ? Math.max(1, Math.min(30, o.reps || 8)) : 0;
  const ms = k => T ? (k === 'ecc' ? T[0] : T[2]) * 1000 : dur * (n - 1);
  // segments of one rep: out stroke, hold at the last pose, stroke back, hold at the start
  const seg = [
    { k: out, ms: ms(out), dir: 1 },
    { k: 'pause', ms: T ? Math.max(T[1] * 1000, 140) : poses[n - 1].hold || 0, at: n - 1 },
    { k: back, ms: ms(back), dir: -1 },
    { k: 'pause', ms: T ? 380 : poses[0].hold || 0, at: 0 },
  ];
  const REST = 2400;
  // what the tempo strip shows, in the order it happens (a 0 s pause is left out)
  const phases = T ? [{ key: out, label: LABEL[out], secs: out === 'ecc' ? T[0] : T[2], seg: 0 }, ...(T[1] ? [{ key: 'pause', label: LABEL.pause, secs: T[1], seg: 1 }] : []), { key: back, label: LABEL[back], secs: back === 'ecc' ? T[0] : T[2], seg: 2 }] : null;
  const phOf = phases ? seg.map((_, i) => phases.findIndex(p => p.seg === i)) : null;
  let i = 3, tl = 0, lastCue = -1;
  const place = () => {
    const s = seg[i], len = i === 3 && st.rest ? REST : s.ms, t = len > 0 ? clamp01(tl / len) : 1;
    if (s.dir) {
      const e = (s.k === 'ecc' ? easeEcc : easeCon)(t), u = (s.dir > 0 ? e : 1 - e) * (n - 1);
      const a = s.dir > 0 ? Math.min(Math.floor(u), n - 2) : Math.min(Math.ceil(u), n - 1), b = a + s.dir, bb = Math.max(0, Math.min(n - 1, b));
      st.a = a; st.b = bb; st.e = clamp01(Math.abs(u - a)); st.u = u;
      st.air = s.k === 'ecc' ? e : 1 - e;
      if (lastCue !== bb) { lastCue = bb; st.cue = bb; }
    } else { st.a = st.b = s.at; st.e = 0; st.u = s.at; st.air = (seg[(i + 3) % 4].k === 'ecc') ? 1 : 0; }
    if (phases) { st.ph = phOf[i]; st.pt = t; }
  };
  st.cue = 0; st.air = out === 'ecc' ? 0 : 1; lastCue = 0;
  if (phases) { st.ph = -1; }
  return {
    mode: 'stroke', phases, reps, total: !!o.reps, state: st, out,
    advance(dt) {
      tl += dt; st.cue = -1;
      for (let guard = 0; guard < 8; guard++) {
        const len = i === 3 && st.rest ? REST : seg[i].ms;
        if (tl < len) break;
        tl -= len;
        if (i === 3) { if (st.rest) { st.rest = false; st.rep = 1; } }
        i = (i + 1) % 4;
        if (i === 3 && T) { if (st.rep >= reps) st.rest = true; else st.rep++; }
      }
      // the rep counter shows the rep in progress; it moves on when the next rep starts
      place();
      return st;
    },
  };
}
