// 3D data for the exercise viewer, set E (home / bodyweight work, js/anim-e.js). Same format as js/anim3d.js (see its header and
// dev/ANIM_SPEC.md "3D"). Home props: a sturdy chair, a wall, a table, a flight of stairs and a mat.
// bw-lateral-lunge and step-jacks are drawn from the front in 2D, so they get their own side-view timeline here (`anim`); the
// sideways travel of the trunk is `rz`, the turn of the shoulders in bicycle crunches and punches is `twist`.
(function () {
  const R = Math.PI / 180, PI = Math.PI, cos = Math.cos, sin = Math.sin;
  const both = fn => [fn(1), fn(-1)];
  const pol = (o, a, l) => [o[0] + l * cos(a * R), o[1] + l * sin(a * R)];
  // torso frame for torso angle t (deg, -90 = upright): u = hip->neck, f = the way the chest faces
  const frame = t => { const u = [cos(t * R), sin(t * R)]; return { u, f: [-u[1], u[0]] }; };
  const at = (o, u, a, f, b, z) => [o[0] + u[0] * a + f[0] * b, o[1] + u[1] * a + f[1] * b, z || 0];
  const xy = p => [p[0], p[1]];
  const sm = t => { t = Math.min(1, Math.max(0, t)); return t * t * (3 - 2 * t); };
  const pulse = (ph, a, b) => ph <= a || ph >= b ? 0 : sin(PI * (ph - a) / (b - a)) ** 2;
  function ik2(a, b, l1, l2, side) {
    const dx = b[0] - a[0], dy = b[1] - a[1], d = Math.min(Math.max(Math.hypot(dx, dy), Math.abs(l1 - l2) + .01), l1 + l2 - .01);
    const ang = Math.atan2(dy, dx) + side * Math.acos((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d));
    return [a[0] + l1 * cos(ang), a[1] + l1 * sin(ang)];
  }
  // side-view pose for a 3D-only timeline (same conventions as js/anim-e.js)
  function pose(o) {
    const p = { hip: xy(o.hip) };
    p.neck = o.neck ? xy(o.neck) : pol(p.hip, o.ta, 46);
    p.head = pol(p.neck, o.ta + (o.ht || 0), 16);
    p.foot = xy(o.foot); p.knee = o.knee ? xy(o.knee) : ik2(p.hip, p.foot, 35, 33, -1);
    p.hand = xy(o.hand); p.elbow = o.elbow ? xy(o.elbow) : ik2(p.neck, p.hand, 27, 25, 1);
    if (o.toe) p.toe = o.toe;
    return p;
  }
  // cue texts / holds / focus come from the 2D animation with the same pose count
  function cued(id, poses) {
    const src = ((window.ANIMS || {})[id] || {}).poses || [];
    poses.forEach((p, i) => { const s = src[i] || {}; if (s.cue) p.cue = s.cue; if (s.hold) p.hold = s.hold; });
    return poses;
  }
  const poses2 = id => ((window.ANIMS || {})[id] || {}).poses || [];
  const MED = [0, 0, -1], FWD = [1, 0, 0], DOWN = [0, 1, 0], UP = [0, -1, 0], AXZ = [0, 0, 1];
  const FLAT = (d, dir) => ({ flat: 1, pn: DOWN, dir: dir || FWD, d });
  const LIFT = d => ({ from: [0, 0, 0], to: [0, -d, 0], up: [0, -1, 0], fwd: [1, 0, 0] }); // lying figures rest on the mat instead of sinking into it

  /* ---------- home props ---------- */
  const mat = (P, x0, x1, wd) => [P.slab([x0, 171.6, 0], [x1, 171.6, 0], 1.5, wd || 66, .7, P.col.mat, { ns: 1 })];
  const SEAT = 134; // top of the seat cushion (about 43 cm)
  // sturdy wooden chair: back rest at xb, front edge of the seat at xf (either way round), mk = set-up callout on the back rest
  function chair(P, xb, xf, mk, wd) {
    const d = xf > xb ? 1 : -1, w = wd || 46, hz = w / 2 - 3, W = P.col.wood, cx = (xb + xf) / 2, len = Math.abs(xf - xb);
    return [P.box([cx, SEAT + 1.6, 0], [len, 3.2, w], 1.4, P.col.pad), P.box([cx, SEAT + 4.7, 0], [len - 2, 3, w - 2], .8, W),
      both(g => [P.box([xf - d * 3, (SEAT + 6 + 172) / 2, g * hz], [3.6, 172 - SEAT - 6, 3.6], .6, W), P.slab([xb + d * 1.6, 172, g * hz], [xb - d * 2.6, 84, g * hz], 3.6, 3.6, .6, W)]),
      P.box([xb - d * 2.2, 95, 0], [2.4, 13, w - 6], 1, W, mk ? { mk } : null), P.box([xb - d * 1.4, 114, 0], [2.4, 7, w - 6], 1, W),
      P.box([cx, 156, hz], [len - 6, 2.4, 2.4], .5, W), P.box([cx, 156, -hz], [len - 6, 2.4, 2.4], .5, W)];
  }
  // free-standing piece of wall whose face is at x, the room side toward d (+1 = the wall is on the +x side of its face)
  const wall = (P, x, d, mk) => [P.box([x + d * 5, 91, 0], [10, 162, 124], .8, P.col.wall, Object.assign({ nb: 1 }, mk ? { mk } : null)), P.box([x + d * 4.4, 168.6, 0], [10, 7, 124.6], .6, P.col.white, { nb: 1 })];

  const A = {};

  /* ================= squats and lunges ================= */
  A['bodyweight-squat'] = {
    mus: { quads: 1, glutes: .8 }, grip: { pn: DOWN, curl: .2 },
    all: { hand: 13, foot: 15, toeOut: 20 },
    poses: [{ knee: 14, elbow: 17 }, { knee: 18, elbow: 15 }, { knee: 22.5, elbow: 14 }],
  };
  // arms folded across the chest (same arm geometry as the back extension)
  const crossed = (hip, ta) => { const { u, f } = frame(ta), n = pol(hip, ta, 46); return { hand: at(n, u, -7, f, 12.8, -8), elbow: at(n, u, -24, f, 10, 17.5), handB: at(n, u, -12.5, f, 15.6, -8.5), elbowB: at(n, u, -27, f, 11, 18) }; };
  const crossGrip = J => { const l = Math.hypot(J.neck[0] - J.hip[0], J.neck[1] - J.hip[1]) || 1, w = [(J.neck[0] - J.hip[0]) / l, (J.neck[1] - J.hip[1]) / l]; return { flat: 1, pn: [w[1], -w[0], 0], dir: [w[0] * .55, w[1] * .55, -.83], d: 1.4, curl: .25 }; };
  A['chair-squat'] = {
    mus: { quads: 1, glutes: .8 }, grip: crossGrip, gaze: false,
    all: { foot: 9, knee: 10, toeOut: 8 },
    poses: [[[100, 124.6], -84], [[108, 117.5], -60], [[130, 98.3], -89]].map(([h, t]) => crossed(h, t)),
    st: P => [chair(P, 72, 112, 'Chair back against a wall'), wall(P, 68, -1)],
  };
  A['wall-sit'] = {
    mus: { quads: 1, glutes: .5 }, grip: { pn: MED, curl: .35 }, gaze: false,
    all: { foot: 9, knee: 9.5, hand: 19.5, elbow: 20, toeOut: 5 },
    st: P => wall(P, 74, -1, 'Back and head flat on the wall'),
  };
  const HIPS = { flat: 1, pn: MED, dir: [.55, .83, 0], d: 1.2, curl: .25 }; // hands resting on the hips
  A['bw-reverse-lunge'] = {
    mus: { quads: 1, glutes: .8 }, musSide: 1, grip: HIPS, gaze: false,
    all: { foot: 7.5, knee: 8.5, hand: 14.6, elbow: 28, toeOut: 4 },
    poses: [{}, {}, { footDB: [0, 2.2] }], // back ankle low enough for the ball of the foot to plant
  };
  A['bw-split-squat'] = {
    mus: { quads: 1, glutes: .8 }, musSide: 1, grip: HIPS, gaze: false,
    all: { foot: 9, knee: 9.5, hand: 14.6, elbow: 28, toeOut: 4 },
  };
  // Side lunge, authored from the side: the near (right) foot steps out to z 70, the pelvis travels 44 toward it (rz) and sits back
  A['bw-lateral-lunge'] = (() => {
    const D = [{ hip: [128, 98.3], ta: -89, rz: 0, f: [128, 166, 8] }, { hip: [123, 101.5], ta: -80, rz: 17, f: [128, 160.5, 40] }, { hip: [114, 116.5], ta: -60, rz: 44, f: [128, 166, 70] }];
    const arms = d => { const { u, f } = frame(d.ta), n = pol(d.hip, d.ta, 46); return { hand: at(n, u, -15, f, 14, 2.6), elbow: at(n, u, -23, f, 5, 22) }; };
    return {
      mus: { glutes: 1, quads: .7, adductors: .7 }, musSide: 1, grip: { pn: MED, curl: .55 }, gaze: false,
      anim: { poses: cued('bw-lateral-lunge', D.map(d => { const a = arms(d); return pose({ hip: d.hip, ta: d.ta, foot: [128, 166], hand: a.hand, elbow: a.elbow }); })) },
      all: { footB: 8, toeOut: 8 },
      poses: D.map((d, i) => Object.assign({ rz: d.rz, foot: d.f, knee: i ? [d.hip[0] + 24, d.hip[1] + 26, d.f[2] - 4] : 8, kneeB: i ? -d.rz * .4 : 8 }, arms(d))),
    };
  })();

  /* ================= floor work ================= */
  A['single-leg-glute-bridge'] = {
    mus: { glutes: 1, hams: .5 }, musSide: 1, grip: FLAT(1.9), xf: LIFT(2.6), plant: false,
    all: { foot: 9.5, knee: 10, footB: 9, kneeB: 9, hand: 25, elbow: 23.5, handD: [0, 3.4], elbowD: [0, 2.8], footD: [0, 1.3], footDB: [0, 0] },
    st: P => mat(P, 26, 180),
  };
  A['bw-good-morning'] = {
    mus: { hams: 1, glutes: .8, lowback: .5 }, grip: crossGrip, gaze: false,
    all: { foot: 9, knee: 9.5, toeOut: 8 },
    poses: [[[126, 98.3], -88], [[117.5, 99.5], -66], [[110, 101.2], -45]].map(([h, t]) => crossed(h, t)),
  };
  const QUAD = { grip: FLAT(4.3), all: { hand: 17, elbow: 18, foot: 9, knee: 9 }, st: P => mat(P, 36, 200), gaze: false };
  A['donkey-kick'] = Object.assign({ mus: { glutes: 1, hams: .4 }, musSide: 1 }, QUAD);
  A['fire-hydrant'] = (() => {
    const H = [100, 130.5], k = a => [H[0], H[1] + 35 * cos(a * R), 7.8 + 35 * sin(a * R)];
    return Object.assign({ mus: { glutes: 1, abs: .3 }, musSide: 1 }, QUAD, {
      poses: [{}, ...[26, 47].map(a => { const kn = k(a); return { knee: kn, foot: [kn[0] - 33, kn[1] + 1.5, kn[2]], kneeB: 9, footB: 9 }; })],
    });
  })();
  A['knee-pushup'] = { mus: { chest: 1, triceps: .5, delts: .35 }, grip: FLAT(4.8), all: { hand: 25, foot: 6.5, knee: 7.5 }, poses: [{ elbow: 24 }, { elbow: 30 }, { elbow: 35 }], st: P => mat(P, 70, 228) };
  A['wall-pushup'] = {
    mus: { chest: 1, triceps: .5, delts: .35 }, grip: { flat: 1, pn: FWD, dir: UP, d: 3.2 },
    all: { hand: 23, foot: 8, knee: 8.5 },
    poses: [{ elbow: 23 }, { elbow: 32, elbowD: [0, 5] }],
    st: P => wall(P, 204, 1, 'Hands at chest height'),
  };
  A['pike-pushup'] = (() => {
    const p2 = poses2('pike-pushup');
    return {
      mus: { delts: 1, triceps: .6 }, grip: FLAT(4.8), gaze: false,
      all: { hand: [180, 166, 19], foot: 7, knee: 7.5 },
      poses: [{ elbow: 21 }, { elbow: p2[1] ? [p2[1].elbow[0] - 12, p2[1].elbow[1] + 3, 31] : 30 }], // elbows back at about 45 degrees, not straight out
      st: P => mat(P, 66, 222),
    };
  })();
  A['chair-dip'] = {
    mus: { triceps: 1, delts: .4, chest: .3 }, grip: FLAT(2.2), gaze: false,
    all: { hand: 19, elbow: 19, foot: 8, knee: 8.5 },
    poses: [{}, { elbow: 20.5 }],
    st: P => [chair(P, 66, 104, 'Sturdy chair — back against a wall'), wall(P, 62, -1)],
  };
  A['table-row'] = (() => {
    const TY = 106, XE = 92, p2 = poses2('table-row');
    return {
      mus: { lats: 1, midback: .8, biceps: .5 }, grip: { ax: AXZ, pn: FWD, r: 2.25 }, gaze: false,
      all: { hand: [XE + 2.25, TY + 2.25, 19], foot: 9, knee: 9.5 },
      poses: [{ elbow: 21 }, { elbow: p2[1] ? [p2[1].elbow[0], p2[1].elbow[1], 37] : 34 }],
      st: P => [P.box([XE + 63, TY + 2.25, 0], [126, 4.5, 84], 1.6, P.col.wood, { mk: 'Solid, heavy table — test it first' }), P.box([XE + 63, TY + 7, 0], [104, 5, 66], .8, P.col.wood),
        [10, 116].map(x => both(g => P.box([XE + x, (TY + 4 + 172) / 2, g * 36], [5, 172 - TY - 4, 5], .8, P.col.wood)))],
    };
  })();
  A['prone-superman'] = (() => {
    const hip = [124, 162.6], TA = [-1, -5.5, -10];
    return {
      mus: { lowback: 1, glutes: .6, midback: .5 }, plant: false, xf: LIFT(2.4),
      grip: { flat: 1, pn: MED, dir: FWD, d: 0, curl: .2 },
      all: { foot: 7.5, knee: 7.5 },
      poses: TA.map(ta => { const n = pol(hip, ta, 46), lift = -ta - 1; return { elbow: [n[0] - 9.5, n[1] + 4.6 - lift, 42.4], hand: [n[0] + 14.8, n[1] + 5.6 - lift * 1.3, 36.4] }; }), // a W: elbows below the shoulders, hands beside the head
      st: P => mat(P, 34, 222, 92),
    };
  })();
  const SUPINE = { xf: LIFT(2.7), plant: false, grip: FLAT(1.9), all: { foot: 5.2, knee: 5.6, hand: 25, elbow: 23.5, handD: [0, 3.4], elbowD: [0, 2.8] }, st: P => mat(P, 34, 204) };
  A['lying-leg-raise'] = Object.assign({ mus: { abs: 1 } }, SUPINE);
  A['reverse-crunch'] = Object.assign({ mus: { abs: 1 } }, SUPINE);
  A['bicycle-crunch'] = (() => {
    const p2 = poses2('bicycle-crunch'), n = p2.length - 1;
    const side = ph => { const q = (ph % .5) / .5, e = sm(Math.min(1, q / .6)); return ph < .5 ? e : 1 - e; };
    return {
      mus: { abs: 1, obliques: .9 }, xf: LIFT(2.7), plant: false, spine: 4.5,
      grip: { flat: 1, pn: MED, dir: [-.9, -.4, 0], d: .4, curl: .3 },
      all: { foot: 7, knee: 7.5 },
      poses: p2.map((p, i) => {
        const tw = 1 - 2 * side((i % n) / n), hc = [p.neck[0] + (p.head[0] - p.neck[0]) * 13 / 16, p.neck[1] + (p.head[1] - p.neck[1]) * 13 / 16];
        return { twist: -24 * tw, hand: [hc[0] - 1, hc[1] + 1, 10.8], elbow: [p.neck[0] - 5, p.neck[1] - 5, 34] };
      }),
      st: P => mat(P, 34, 214),
    };
  })();

  /* ================= continuous loops ================= */
  A['mountain-climber'] = {
    mus: { abs: 1, delts: .4, quads: .3 }, grip: FLAT(2.2), gaze: false,
    all: { hand: 19, elbow: 19.5, foot: 7, knee: 7.5 },
    st: P => chair(P, 214, 176, 'Chair back against a wall'), // (the wall itself is left out: it would hide the athlete from the front)
  };
  A['march-in-place'] = { grip: { pn: MED, curl: .55 }, gaze: false, all: { foot: 7.5, knee: 8, hand: 21.5, elbow: 21, toeOut: 5 } };
  // Step jacks from the side: the stepping foot goes out to z 30, the arms sweep up in the frontal plane
  A['step-jacks'] = (() => {
    const N = 12, X = 128;
    const fn = ph => {
      const sn = pulse(ph, 0, .5), sb = pulse(ph, .5, 1), up = sn + sb, hip = [X, 98.2 + 4.4 * up], n = pol(hip, -89.5, 46), psi = (10 + 148 * up) * R, shy = n[1] + 3.2;
      const arm = { elbow: [n[0] - 1, shy + 27 * cos(psi), 17 + 27 * sin(psi)], hand: [n[0] + 2, shy + 51.4 * cos(psi), 17 + 51.4 * sin(psi) - 2 * up] };
      return { p: pose({ hip, ta: -89.5, foot: [X, 166], hand: [n[0] + 1.5, n[1] + 51.3] }),
        o: Object.assign({ rz: 6 * (sn - sb), foot: [X, 166 - 2.5 * sin(PI * sn), 8 + 22 * sn], footB: [X, 166 - 2.5 * sin(PI * sb), 8 + 22 * sb], knee: 8 + 12 * sn, kneeB: 8 + 12 * sb }, arm) };
    };
    const S = []; for (let i = 0; i <= N; i++) S.push(fn((i % N) / N));
    return {
      grip: { pn: FWD, curl: .25 }, gaze: false,
      anim: { poses: cued('step-jacks', S.map(s => s.p)) },
      all: { toeOut: 10 }, poses: S.map(s => s.o),
    };
  })();
  A['shadow-boxing'] = (() => {
    const N = poses2('shadow-boxing').length - 1 || 18;
    const poses = []; for (let i = 0; i <= N; i++) { const ph = (i % N) / N, jab = pulse(ph, .04, .4), cross = pulse(ph, .5, .94); poses.push({ twist: 30 * cross - 13 * jab, hand: 9 - 5 * cross, handB: 8 - 5 * jab, elbow: 17 - 4 * cross, elbowB: 16 - 4 * jab }); }
    return {
      grip: { pn: MED, curl: 1.15 }, gaze: false,
      all: { foot: 10, footB: 8, knee: 10.5, kneeB: 8.5, toeOut: 24, toeOutB: 6 }, poses,
    };
  })();
  // Stairs: the flight slides down and back two steps per stride cycle, exactly as fast as the planted foot (see js/anim-e.js)
  A['stair-climb'] = (() => {
    const RUN = 25, RISE = 15, X = 118, HY = 79, L = [X + 19, HY + 52], TREAD = L[1] + 6.2, N = (poses2('stair-climb').length - 1) || 14, RZ = -30;
    const railY = x => TREAD + (L[0] + 18.5 - x) * RISE / RUN - 75, rl = Math.hypot(RUN, RISE), JT = 4, XF = L[0] - 6.5 + JT * RUN;
    return {
      grip: { pn: MED, curl: .55 }, gripB: { ax: [RUN / rl, -RISE / rl, 0], pn: DOWN, r: 1.7 }, gaze: false, floorMat: false, fit: [.25, .2],
      all: { foot: 8, knee: 8.5, hand: 21, elbow: 21, toeOut: 4, handB: [X + 21, railY(X + 21), -RZ], elbowB: 24 },
      // the steps come out from under a landing 4 steps up and sink into the floor at the bottom, so nothing pops in or out
      st: P => [P.cap([40, railY(40), RZ], [XF + 8, railY(XF + 8), RZ], 1.7, P.col.wood, null, { nb: 1 }),
        P.box([XF + 32, (TREAD - JT * RISE + 173) / 2, -3], [64, 173 - TREAD + JT * RISE, 64], .7, P.col.wood, { nb: 1 }), P.box([XF + 32, TREAD - JT * RISE + .6, -3], [65.6, 1.6, 65], .5, P.col.tread, { nb: 1 })],
      dyn(P, J) {
        const k = 2 * J.t / N, o = [];
        for (let j = -5; j <= JT + 2; j++) {
          const jj = j - k, x = L[0] - 6.5 + jj * RUN, y = TREAD - jj * RISE;
          if (y > 171.4 || jj >= JT) continue;
          const far = jj > 2.5 ? { nb: 1 } : null;
          o.push(P.box([x + RUN / 2, (y + 173) / 2, -3], [RUN, 173 - y, 64], .7, P.col.wood, far), P.box([x + RUN / 2 + .8, y + .6, -3], [RUN + 1.6, 1.6, 65], .5, P.col.tread, far),
            P.cap([x + 12, y, RZ], [x + 12, railY(x + 12), RZ], .8, P.col.frame2, null, { nb: 1 }));
        }
        return o;
      },
    };
  })();

  window.ANIMS3D = Object.assign(window.ANIMS3D || {}, A);
})();
