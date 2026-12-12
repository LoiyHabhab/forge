// 3D data for the exercise viewer (js/fig3d.js). Same ids as window.ANIMS. See dev/ANIM_SPEC.md ("3D").
// The 2D side-view pose gives every joint's x,y; this file adds what a side view cannot encode:
//   all / poses[i] : lateral overrides per joint. number = |z| (mirrored left/right), [x,y,z] = full position (2D coords + z),
//                    <joint>D:[dx,dy] = nudge of the 2D target, toeOut = degrees, <joint>B = far-side specific.
//   st(P,ctx)      : static equipment as 3D primitives.   dyn(P,J,ctx) : moving equipment, attached to the solved joints J.
//   fz / fr        : lateral position / radius of the working-muscle glow.   anim : pose-timeline override for 3D only.
// Coordinates are the 2D viewBox ones (1 unit = 1 svg px, y down, floor contact y≈172) plus z (+z = figure's right).
(function () {
  const R = Math.PI / 180;
  const pol = (o, a, l) => [o[0] + l * Math.cos(a * R), o[1] + l * Math.sin(a * R)];
  const v = (p, z) => [p[0], p[1], z || 0];
  const off = (p, d) => [p[0] + d[0], p[1] + d[1], (p[2] || 0) + (d[2] || 0)];
  const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, ((a[2] || 0) + (b[2] || 0)) / 2];
  const FL = 170; // centre height of floor rails (r≈2)
  const both = fn => [fn(1), fn(-1)].flat();

  /* ---------- equipment kit ---------- */
  const tube = (P, a, b, r, c) => P.cap(a, b, r == null ? 2 : r, c || P.col.frame);
  function dumbbell(P, c, ax, s) {
    s = s || 1;
    const o = k => [c[0] + ax[0] * k, c[1] + ax[1] * k, (c[2] || 0) + ax[2] * k];
    return [P.cap(o(-6.5 * s), o(6.5 * s), 1.5, P.col.metal), P.disc(o(-8 * s), ax, 5.7 * s, 5.4 * s, P.col.weight, { bevel: 1.5, sp: .3 }), P.disc(o(8 * s), ax, 5.7 * s, 5.4 * s, P.col.weight, { bevel: 1.5, sp: .3 })];
  }
  const dbs = (P, J, ax, s) => dumbbell(P, J.hand, ax, s).concat(dumbbell(P, J.handB, ax, s));
  function barbell(P, c, Rp, half) {
    half = half || 90;
    const it = [P.cap([c[0], c[1], -half], [c[0], c[1], half], 1.5, P.col.metal, null, { sp: .6 })];
    for (const s of [1, -1]) {
      it.push(P.disc([c[0], c[1], s * 60], [0, 0, 1], 3.4, 3, P.col.metal), P.cap([c[0], c[1], s * 61], [c[0], c[1], s * half], 2.6, P.col.metal, null, { sp: .6 }),
        P.disc([c[0], c[1], s * 65], [0, 0, 1], Rp, 5, P.col.weight, { bevel: 2, sp: .35 }), P.disc([c[0], c[1], s * 65], [0, 0, 1], Rp * .62, 6.6, P.col.frame, { bevel: 1.5, sp: .3 }));
      if (Rp > 15) it.push(P.disc([c[0], c[1], s * 71.5], [0, 0, 1], Rp * .78, 4.4, P.col.weight, { bevel: 1.8, sp: .35 }));
      it.push(P.disc([c[0], c[1], s * (Rp > 15 ? 75.5 : 69.5)], [0, 0, 1], 4, 2.6, P.col.acc, { bevel: 1 }));
    }
    return it;
  }
  const barAt = (P, J, Rp, half) => barbell(P, mid(J.hand, J.handB), Rp, half);
  // selectorized weight stack inside a 2-post tower. Returns static items + dyn(rise).
  function stack(P, x, yb, w, n, lift, pulleyY) {
    const cx = x + w / 2, st = [], py = i => yb - (i + 1) * 6 + 2.5;
    for (let i = 0; i < n - lift; i++) st.push(P.box([cx, py(i), 0], [w, 5, 30], 1.3, P.col.weight, { sp: .3 }));
    st.push(P.box([cx, (yb - 1 + 172) / 2, 0], [w + 6, 172 - yb + 1, 34], 1.5, P.col.frame));
    for (const z of [9, -9]) st.push(P.cap([cx, yb, z], [cx, pulleyY, z], .9, P.col.metal));
    st.push(P.disc([cx, pulleyY, 0], [0, 0, 1], 3.6, 2.6, P.col.metal));
    return {
      st, dyn(rise) {
        const o = [];
        for (let i = n - lift; i < n; i++) o.push(P.box([cx, py(i) - rise, 0], [w, 5, 30], 1.3, P.col.weight, { sp: .3 }));
        o.push(P.cap([cx, py(n - 1) - 2.5 - rise, 0], [cx, pulleyY + 3, 0], .6, P.col.metal, null, { ns: 1 }));
        o.push(P.cap([cx, py(n - lift) - rise, 15], [cx, py(n - lift) - rise, 18.5], 1.3, P.col.acc)); // selector pin
        return o;
      },
    };
  }
  const tower = (P, xa, xb, yTop) => [tube(P, [xa, FL, 0], [xa, yTop, 0], 2.3), tube(P, [xb, FL, 0], [xb, yTop, 0], 2.3), tube(P, [xa, yTop, 0], [xb, yTop, 0], 2.3),
    tube(P, [xa, FL, -19], [xa, FL, 19], 2.2), tube(P, [xb, FL, -19], [xb, FL, 19], 2.2)];
  const seatPad = (P, x0, x1, yTop, wd) => P.slab([x0, yTop + 4, 0], [x1, yTop + 4, 0], 8, wd || 32, 3.6, P.col.pad);
  const backPad = (P, a, b, wd) => P.slab(v(a), v(b), 8.5, wd || 30, 4, P.col.pad);
  function bench(P, x0, x1, yTop, zc, wd, legs) {
    const it = [P.slab([x0, yTop + 3.2, zc], [x1, yTop + 3.2, zc], 6.4, wd, 2.8, P.col.pad)];
    for (const x of legs) it.push(tube(P, [x, yTop + 6, zc], [x, FL, zc]), tube(P, [x, FL, zc - wd / 2 - 2], [x, FL, zc + wd / 2 + 2]));
    it.push(tube(P, [legs[0], yTop + 8, zc], [legs[legs.length - 1], yTop + 8, zc], 1.6));
    return it;
  }
  const mat = (P, x0, x1, wd) => P.slab([x0, 171.9, 0], [x1, 171.9, 0], 1.8, wd || 64, .9, P.col.mat, { ns: 1, sp: .05 });
  const d2 = (J, J0, k) => [J[k][0] - J0[k][0], J[k][1] - J0[k][1]];

  const A = {};

  /* ================= machines ================= */
  A['leg-press'] = (() => {
    const s = [Math.SQRT1_2, -Math.SQRT1_2], n = [Math.SQRT1_2, Math.SQRT1_2], H = [92, 138];
    const L = (o, a, b, z) => [o[0] + s[0] * a + n[0] * b, o[1] + s[1] * a + n[1] * b, z || 0];
    const u = [Math.cos(-140 * R), Math.sin(-140 * R)], bn = [-.643, .766];
    return {
      all: { foot: 11, knee: 13, toeOut: 8, hand: 20, elbow: 22 },
      st(P, c) {
        const S = L(c.J[0].foot, 4, 0), r0 = L(S, -44, 19), r1 = L(S, 54, 19);
        const bp0 = [H[0] + bn[0] * 13.5 + u[0] * 2, H[1] + bn[1] * 13.5 + u[1] * 2], bp1 = [bp0[0] + u[0] * 52, bp0[1] + u[1] * 52];
        return [
          ...both(g => [tube(P, [30, FL, g * 21], [236, FL, g * 21]), tube(P, v(r0, g * 21), v(r1, g * 21), 2.2), tube(P, v(r1, g * 21), [r1[0], FL, g * 21]),
            tube(P, v(r0, g * 21), [r0[0], FL, g * 21]), P.cap([99, 139, g * 20], [102, 151, g * 20], 1.6, P.col.metal), tube(P, [102, 151, g * 20], [100, 153, g * 14], 1.4)]),
          tube(P, [30, FL, -21], [30, FL, 21]), tube(P, [236, FL, -21], [236, FL, 21]),
          tube(P, [90, 154, 0], [90, FL, 0]), tube(P, [52, 130, 0], [52, FL, 0]), tube(P, [52, 130, 0], [74, 153, 0]),
          backPad(P, bp0, bp1, 32), P.slab([76, 151, 0], [106, 150, 0], 8, 32, 3.6, P.col.pad),
        ];
      },
      dyn(P, J, c) {
        const d = d2(J, c.J[0], 'foot'), S = off(L(c.J[0].foot, 4.6, 0), d), o = [];
        o.push(P.slab(L(S, 2.2, -21), L(S, 2.2, 15), 4.4, 50, 2, P.col.pad, { sp: .25 }));
        for (const g of [1, -1]) {
          o.push(tube(P, L(S, 5, -15, g * 21), L(S, 26, -15, g * 21), 1.6), tube(P, L(S, 5, 12, g * 21), L(S, 26, 12, g * 21), 1.6), tube(P, L(S, 26, -15, g * 21), L(S, 26, 12, g * 21), 1.6),
            P.cap(L(S, 15, -2, g * 21), L(S, 15, -2, g * 34), 1.7, P.col.metal), P.disc(L(S, 15, -2, g * 28), [0, 0, 1], 13, 4.6, P.col.weight, { bevel: 1.8, sp: .35 }),
            P.disc(L(S, 15, -2, g * 28), [0, 0, 1], 5, 6, P.col.frame), P.disc(L(S, 8, 15.5, g * 21), [0, 0, 1], 3, 3, P.col.metal), P.disc(L(S, 23, 15.5, g * 21), [0, 0, 1], 3, 3, P.col.metal));
        }
        o.push(tube(P, L(S, 26, -15, -21), L(S, 26, -15, 21), 1.6), tube(P, L(S, 26, 12, -21), L(S, 26, 12, 21), 1.6));
        return o;
      },
    };
  })();

  A['chest-press-machine'] = (() => {
    const st = P => stack(P, 22, 166, 22, 8, 3, 46);
    return {
      all: { hand: 25, foot: 12, knee: 12 },
      poses: [{ elbow: 37, elbowD: [2, -3] }, { elbow: 27 }],
      st(P, c) {
        const h = c.J[0].hand, y = h[1] + 25;
        return [...tower(P, 18, 48, 40), ...st(P).st, tube(P, [16, FL, 0], [150, FL, 0]),
          tube(P, [48, y, -27], [48, y, 27], 2.2), ...both(g => [P.cap([48, y, g * 27], [84, y, g * 27], 3, P.col.frame)]),
          tube(P, [86, 148, 0], [86, FL, 0]), tube(P, [48, 152, 0], [120, 152, 0]), tube(P, [120, 152, 0], [120, FL, 0]), tube(P, [120, FL, -16], [120, FL, 16]),
          seatPad(P, 84, 120, 140.5), backPad(P, [86.5, 136], [82.5, 80])];
      },
      dyn(P, J, c) {
        const d = d2(J, c.J[0], 'hand'), y = c.J[0].hand[1] + 25, o = st(P).dyn(Math.abs(d[0]) * .6);
        for (const k of ['hand', 'handB']) {
          const h = J[k], g = Math.sign(h[2]);
          o.push(P.cap([h[0] - 66, y, g * 27], [h[0] - 3, y, g * 27], 1.7, P.col.metal), tube(P, [h[0] - 3, y, g * 27], [h[0], h[1] + 8, h[2]], 1.6),
            P.cap(off(h, [0, -7]), off(h, [0, 8]), 2.1, P.col.dark));
        }
        return o;
      },
    };
  })();

  A['lat-pulldown'] = (() => {
    const st = P => stack(P, 26, 166, 22, 8, 3, 12);
    return {
      all: { hand: 37, foot: 11, knee: 11 },
      poses: [{ elbow: 30 }, { elbow: 41, elbowD: [-6, 4] }],
      st(P, c) {
        const px = c.J[0].hand[0] - 2;
        return [...tower(P, 22, 52, 8), ...st(P).st, tube(P, [18, FL, 0], [150, FL, 0]), tube(P, [52, 8, 0], [px + 5, 8, 0], 2.3),
          P.disc([px, 12, 0], [0, 0, 1], 4.4, 3, P.col.metal), tube(P, [88, 148, 0], [88, FL, 0]), tube(P, [52, 152, 0], [142, 152, 0]),
          tube(P, [142, 119, 0], [142, FL, 0]), tube(P, [142, FL, -16], [142, FL, 16]), tube(P, [142, 119, 0], [133, 119, 0], 1.6),
          seatPad(P, 84, 118, 139.5), P.cap([132, 118.5, -19], [132, 118.5, 19], 5.2, P.col.pad)];
      },
      dyn(P, J, c) {
        const d = d2(J, c.J[0], 'hand'), h = mid(J.hand, J.handB), px = c.J[0].hand[0] - 2, o = st(P).dyn(Math.abs(d[1]) * .5);
        o.push(P.cap([h[0], h[1], -44], [h[0], h[1], 44], 1.6, P.col.metal, null, { sp: .6 }), P.cap([h[0], h[1], 44], [h[0], h[1] + 8, 55], 1.6, P.col.metal), P.cap([h[0], h[1], -44], [h[0], h[1] + 8, -55], 1.6, P.col.metal),
          P.cap([h[0], h[1], 0], [h[0], h[1] - 5, 0], 1.2, P.col.metal), P.cap([h[0], h[1] - 5, 0], [px, 16, 0], .6, P.col.metal, null, { ns: 1 }));
        return o;
      },
    };
  })();

  A['seated-row-machine'] = (() => {
    const st = P => stack(P, 212, 166, 22, 8, 3, 36);
    return {
      all: { hand: 14, foot: 10, knee: 11 },
      poses: [{ elbow: 17 }, { elbow: 24 }],
      st(P, c) {
        const y = c.J[0].hand[1] - 13;
        return [...tower(P, 208, 238, 30), ...st(P).st, tube(P, [70, FL, 0], [240, FL, 0]),
          tube(P, [208, y, -14], [208, y, 14], 2.2), ...both(g => [P.cap([150, y, g * 14], [208, y, g * 14], 3, P.col.frame)]),
          tube(P, [110, 101, 0], [150, 101, 0]), tube(P, [150, 101, 0], [150, FL, 0]), tube(P, [78, 148, 0], [78, FL, 0]), tube(P, [78, 152, 0], [150, 152, 0]), tube(P, [78, FL, -16], [78, FL, 16]),
          P.slab([126, 169, 0], [139, 152, 0], 3, 34, 1.4, P.col.pad), seatPad(P, 74, 106, 140.5), P.slab([106.5, 82, 0], [106.5, 116, 0], 7, 20, 3.4, P.col.pad)];
      },
      dyn(P, J, c) {
        const d = d2(J, c.J[0], 'hand'), y = c.J[0].hand[1] - 13, o = st(P).dyn(Math.abs(d[0]) * .6);
        for (const k of ['hand', 'handB']) {
          const h = J[k], g = Math.sign(h[2]);
          o.push(P.cap([h[0] + 4, y, g * 14], [h[0] + 62, y, g * 14], 1.7, P.col.metal), tube(P, [h[0] + 4, y, g * 14], [h[0], h[1] - 8, h[2]], 1.6), P.cap(off(h, [0, -8]), off(h, [0, 7]), 2.1, P.col.dark));
        }
        return o;
      },
    };
  })();

  A['shoulder-press-machine'] = (() => {
    const st = P => stack(P, 26, 166, 22, 8, 3, 28);
    return {
      fz: 21, fr: 11,
      all: { hand: 28, foot: 12, knee: 12 },
      poses: [{ elbow: 36, elbowD: [-9, 2] }, { elbow: 31 }],
      st(P, c) {
        const cx = c.J[0].hand[0] + 14;
        return [...tower(P, 22, 52, 22), ...st(P).st, tube(P, [18, FL, 0], [150, FL, 0]), tube(P, [52, 22, 0], [cx, 22, 0], 2.3), tube(P, [cx, 22, -35], [cx, 22, 35], 2.3),
          ...both(g => [P.cap([cx, 22, g * 35], [cx, 124, g * 35], 1.8, P.col.metal), tube(P, [cx, 124, g * 35], [cx - 6, 152, g * 16])]),
          tube(P, [86, 148, 0], [86, FL, 0]), tube(P, [52, 152, 0], [120, 152, 0]), tube(P, [120, 152, 0], [120, FL, 0]), tube(P, [120, FL, -16], [120, FL, 16]),
          seatPad(P, 84, 120, 140.5), backPad(P, [87.5, 136], [84.5, 72])];
      },
      dyn(P, J, c) {
        const d = d2(J, c.J[0], 'hand'), cx = c.J[0].hand[0] + 14, o = st(P).dyn(Math.abs(d[1]) * .6);
        for (const k of ['hand', 'handB']) {
          const h = J[k], g = Math.sign(h[2]);
          o.push(P.cap(off(h, [-6, 0]), off(h, [7, 0]), 2.1, P.col.dark), tube(P, off(h, [7, 0]), [cx, h[1], g * 35], 1.6), P.cap([cx, h[1] - 6, g * 35], [cx, h[1] + 7, g * 35], 3.6, P.col.frame));
        }
        return o;
      },
    };
  })();

  const legMachine = (curl) => {
    const st = P => stack(P, 22, 166, 22, 8, 3, 56), K = [133, 124];
    const pad = J => { // roller centre: in front of (extension) / behind (curl) the lower shin
      const d = P_unit([J.foot[0] - J.knee[0], J.foot[1] - J.knee[1]]), nrm = curl ? [-d[1], d[0]] : [d[1], -d[0]];
      return [J.foot[0] + nrm[0] * 9.2 - d[0] * 2, J.foot[1] + nrm[1] * 9.2 - d[1] * 2];
    };
    return {
      all: { foot: 9, knee: 9, hand: 21, elbow: 22 },
      st(P, c) {
        const it = [...tower(P, 18, 48, 50), ...st(P).st, tube(P, [16, FL, 0], [128, FL, 0]),
          tube(P, [82, 140, 0], [82, FL, 0]), tube(P, [48, 143, 0], [124, 143, 0]), tube(P, [122, 143, 0], [122, FL, 0]), tube(P, [122, FL, -24], [122, FL, 24]),
          seatPad(P, 78, curl ? 120 : 126, 131.5, 34), backPad(P, [84.5, 127], [77.5, 75]),
          ...both(g => [tube(P, [K[0], K[1], g * 23], [K[0] - 9, FL, g * 23]), P.disc([K[0], K[1], g * 23], [0, 0, 1], 4.2, 3.4, P.col.metal), P.cap([106, 131, g * 21], [110, 140, g * 21], 1.6, P.col.metal), tube(P, [K[0] - 9, 143, g * 23], [K[0] - 9, 143, 0], 1.6)])];
        if (curl) it.push(P.slab([120, 112.5, 0], [132, 112.5, 0], 7, 38, 3.4, P.col.pad), ...both(g => [tube(P, [K[0], K[1], g * 23], [K[0], 108, g * 23], 1.6), tube(P, [K[0], 108, g * 23], [127, 110, g * 19], 1.6)]));
        return it;
      },
      dyn(P, J, c) {
        const p = pad(J), p0 = pad(c.J[0]), o = st(P).dyn(Math.hypot(p[0] - p0[0], p[1] - p0[1]) * .6);
        o.push(P.cap([p[0], p[1], -17], [p[0], p[1], 17], 5.2, P.col.pad), P.cap([p[0], p[1], -23], [p[0], p[1], 23], 1.5, P.col.metal));
        for (const g of [1, -1]) o.push(P.cap([K[0], K[1], g * 23], [p[0], p[1], g * 23], 1.7, P.col.metal));
        return o;
      },
    };
  };
  const P_unit = a => { const l = Math.hypot(a[0], a[1]) || 1; return [a[0] / l, a[1] / l]; };
  A['leg-extension'] = legMachine(false);
  A['leg-curl'] = legMachine(true);

  A['tricep-pushdown'] = (() => {
    const st = P => stack(P, 170, 166, 22, 9, 3, 14);
    return {
      fz: 19, fr: 10,
      all: { foot: 10, knee: 10, toeOut: 10, elbow: 19 },
      poses: [{ hand: 6 }, { hand: 13 }],
      st: P => [...tower(P, 166, 196, 8), ...st(P).st, tube(P, [136, 8, 0], [166, 8, 0], 2.3), P.disc([140, 12, 0], [0, 0, 1], 4.4, 3, P.col.metal), tube(P, [120, FL, 0], [200, FL, 0])],
      dyn(P, J, c) {
        const d = d2(J, c.J[0], 'hand'), m = mid(J.hand, J.handB), top = [m[0] + 3, m[1] - 11, 0], o = st(P).dyn(Math.abs(d[1]) * .6);
        o.push(P.cap(top, [140, 16, 0], .6, P.col.metal, null, { ns: 1 }), P.sph(top, 1.8, P.col.metal));
        for (const k of ['hand', 'handB']) { const h = J[k]; o.push(P.cap(top, off(h, [-.5, 4.5]), 1.3, P.col.joint), P.sph(off(h, [-.6, 5.5]), 2.3, P.col.dark)); }
        return o;
      },
    };
  })();

  /* ================= cardio ================= */
  A['treadmill-incline-walk'] = (() => {
    const tn = Math.tan(7 * R), belt = x => 158 - tn * (x - 110);
    return {
      all: { foot: 7, knee: 8, hand: 26, elbow: 24 },
      st(P) {
        const a = [40, belt(40) + 3.4], b = [192, belt(192) + 3.4];
        return [P.slab(v(a), v(b), 5, 44, 2, P.col.belt, { sp: .05 }), ...both(g => [P.cap(v(a, g * 25), v(b, g * 25), 3.2, P.col.frame), tube(P, [48, belt(48) + 6, g * 25], [48, FL, g * 25]),
          tube(P, [200, belt(200), g * 26], [187, 72, g * 26], 2.2), P.cap([190, 84, g * 26], [108, 93, g * 26], 1.9, P.col.metal), P.cap([108, 93, g * 26], [106, 100, g * 26], 1.9, P.col.metal)]),
          P.cap(v(a, -25), v(a, 25), 3.6, P.col.metal), P.box([198, (belt(200) - 5 + 171) / 2, 0], [26, 171 - belt(200) + 5, 56], 4, P.col.frame), tube(P, [48, FL, -25], [48, FL, 25]),
          P.slab([177, 57, 0], [195, 73, 0], 7, 54, 3, P.col.pad), P.slab([176.2, 58.5, 0], [190.5, 71.2, 0], 7.6, 34, 2, P.col.dark, { sp: .7 }), tube(P, [187, 72, -26], [187, 72, 26], 2.2)];
      },
    };
  })();

  A['stationary-bike'] = (() => {
    const C = [118, 136];
    return {
      all: { foot: 11, knee: 10.5, hand: 18, elbow: 21 },
      st: P => [tube(P, [91, FL, -22], [91, FL, 22], 2.4), tube(P, [166, FL, -22], [166, FL, 22], 2.4), tube(P, [91, FL, 0], [166, FL, 0]),
        tube(P, [92, FL, 0], v(C)), tube(P, v(C), [100, 96, 0], 2.4), tube(P, v(C), [158, 140, 0]), tube(P, [166, FL, 0], [150, 78, 0], 2.4),
        P.slab([83, 91.5, 0], [106, 91.5, 0], 5.4, 15, 2.6, P.col.pad), P.disc([158, 140, 0], [0, 0, 1], 18, 7, P.col.weight, { bevel: 2.4, sp: .4 }), P.disc([158, 140, 0], [0, 0, 1], 5, 8.4, P.col.metal),
        P.cap([150, 78, 0], [147, 71, 0], 2.2, P.col.metal), P.cap([146, 71, -21], [146, 71, 21], 1.9, P.col.dark), P.slab([150, 64, 0], [156, 72, 0], 3, 13, 1.4, P.col.dark, { sp: .7 }),
        P.disc([C[0], C[1], 3.5], [0, 0, 1], 7.5, 1.6, P.col.metal), P.cap([C[0], C[1], -7], [C[0], C[1], 7], 2.2, P.col.metal)],
      dyn(P, J) {
        const o = [];
        for (const [k, g] of [['foot', 1], ['footB', -1]]) {
          const p = off(J[k], [6, 3.6]);
          o.push(P.cap([C[0], C[1], g * 7], [p[0], p[1], g * 7], 1.6, P.col.metal), P.box([p[0], p[1] + 1.6, g * 11.5], [11, 2.6, 8], 1.2, P.col.dark));
        }
        return o;
      },
    };
  })();

  A['elliptical'] = (() => {
    const piv = [164, 104];
    return {
      all: { foot: 11, knee: 10.5, hand: 22, elbow: 22 },
      st: P => [tube(P, [46, FL, 0], [196, FL, 0], 2.4), tube(P, [46, FL, -24], [46, FL, 24], 2.4), tube(P, [196, FL, -24], [196, FL, 24], 2.4),
        P.disc([50, 146, 0], [0, 0, 1], 19, 9, P.col.weight, { bevel: 2.6, sp: .4 }), P.disc([50, 146, 0], [0, 0, 1], 5, 23, P.col.metal), tube(P, [50, 165, 0], [50, FL, 0], 3),
        tube(P, [180, FL, 0], v(piv), 2.6), tube(P, v(piv), [176, 58, 0], 2.6), P.slab([167, 49, 0], [187, 61, 0], 7, 30, 3, P.col.pad), P.slab([166.6, 50.2, 0], [183, 60, 0], 7.6, 20, 2, P.col.dark, { sp: .7 }),
        P.cap(v(piv, -23), v(piv, 23), 2.4, P.col.metal), ...both(g => [P.cap([60, FL - 2, g * 11.5], [150, FL - 2, g * 11.5], 1.5, P.col.metal)])],
      dyn(P, J) {
        const o = [];
        for (const [x, g] of [['', 1], ['B', -1]]) {
          const f = J['foot' + x], h = J['hand' + x], c = off(f, [4, 6.4]);
          const th = (-90 + 60 * J.t + (g < 0 ? 180 : 0)) * R;
          o.push(P.slab([c[0] - 13, c[1], g * 11.5], [c[0] + 11, c[1], g * 11.5], 3.4, 12, 1.6, P.col.pad), P.cap([c[0] - 13, c[1] + 1, g * 11.5], [50 + 9 * Math.cos(th), 146 + 9 * Math.sin(th), g * 11.5], 1.5, P.col.metal),
            P.disc([c[0] + 12, c[1] + 4, g * 11.5], [0, 0, 1], 3, 3, P.col.metal),
            P.cap(off(h, [0, -7]), off(h, [0, 6]), 2.1, P.col.dark), P.cap(off(h, [0, 6]), v(piv, g * 22), 1.7, P.col.metal));
        }
        return o;
      },
    };
  })();

  A['rowing-machine'] = {
    all: { foot: 9, knee: 10, hand: 10 },
    poses: [{ elbow: 17 }, { elbow: 17 }, { elbow: 18 }, { elbow: 25 }],
    st: P => [P.slab([24, 158, 0], [206, 158, 0], 4.4, 9, 1.6, P.col.metal, { sp: .5 }), tube(P, [30, 160, 0], [30, FL, 0]), tube(P, [30, FL, -22], [30, FL, 22], 2.3), tube(P, [198, 160, 0], [198, FL, 0]), tube(P, [198, FL, -24], [198, FL, 24], 2.3),
      ...both(g => [P.slab([149, 162, g * 9.5], [162.5, 141.5, g * 9.5], 3, 12, 1.4, P.col.pad), tube(P, [156, 156, g * 9.5], [170, 160, 0], 1.5)]),
      P.disc([222, 136, 0], [0, 0, 1], 23, 15, P.col.weight, { bevel: 3, sp: .4 }), P.disc([222, 136, 0], [0, 0, 1], 15, 16.6, P.col.frame, { bevel: 1.4 }), P.disc([222, 136, 0], [0, 0, 1], 4.5, 18.5, P.col.metal),
      tube(P, [206, 158, 0], [222, 150, 0], 3), tube(P, [222, 158, 0], [222, FL, 0], 2.4), tube(P, [222, FL, -16], [222, FL, 16], 2.3), tube(P, [204, 128, 0], [212, 140, 0], 1.6),
      P.slab([226, 100, 0], [234, 112, 0], 3, 16, 1.4, P.col.dark, { sp: .7 }), tube(P, [232, 112, 0], [226, 124, 0], 1.5)],
    dyn(P, J) {
      const h = mid(J.hand, J.handB);
      return [P.box([J.hip[0] - 2, 152.5, 0], [22, 5.4, 26], 2.6, P.col.pad), P.box([J.hip[0] - 2, 156, 0], [12, 3, 13], 1.2, P.col.frame),
        P.cap([h[0], h[1], -20], [h[0], h[1], 20], 1.9, P.col.dark), P.cap([h[0] + 1.5, h[1], 0], [204, 128, 0], .6, P.col.metal, null, { ns: 1 })];
    },
  };

  /* ================= dumbbells ================= */
  A['goblet-squat'] = {
    all: { hand: 7.6, foot: 15, toeOut: 28 },
    poses: [{ knee: 14, elbow: 15 }, { knee: 18, elbow: 15 }, { knee: 23.5, elbow: 14 }],
    dyn(P, J) { const m = mid(J.hand, J.handB); return dumbbell(P, [m[0] + .5, m[1] + 7, 0], [0, 1, 0], 1.25); },
  };
  A['db-rdl'] = {
    all: { hand: 15, elbow: 18.5, foot: 10, knee: 10.5, toeOut: 8 },
    poses: [{ handD: [8.5, 0] }, { handD: [7, 0] }, { handD: [5.5, 0] }],
    dyn: (P, J) => dbs(P, J, [0, 0, 1]),
  };
  A['db-bench-press'] = {
    all: { foot: 17, knee: 14, toeOut: 14 },
    poses: [{ elbow: [116, 138, 39.5], hand: [116.5, 113, 38.5] }, { elbow: [112, 121, 38], hand: [111.5, 96, 33] }, { elbow: [104, 103, 23], hand: [105, 77, 20.5] }],
    st: P => bench(P, 70, 160, 137.4, 0, 28, [84, 148]),
    dyn: (P, J) => dbs(P, J, [0, 0, 1]),
  };
  A['db-row'] = {
    fz: 10, fr: 13,
    all: { foot: 13, knee: 12.5, kneeB: 10, footB: 10, handB: 15, elbowB: 18, toeOut: 6 },
    poses: [{ hand: 21, elbow: 20 }, { hand: 22, elbow: 21.5 }, { hand: 23, elbow: 22 }],
    st: P => bench(P, 64, 196, 139.6, -13, 27, [80, 182]),
    dyn: (P, J) => dumbbell(P, J.hand, [1, 0, 0]),
  };
  A['db-shoulder-press'] = {
    fz: 21, fr: 11,
    all: { foot: 13, knee: 12.5, toeOut: 10 },
    poses: [{ elbow: [110, 103.5, 38.5], hand: [110.5, 78.5, 38] }, { elbow: [108.5, 84, 45], hand: [108, 59, 41] }, { elbow: [106, 58.5, 27], hand: [106, 33.6, 22.5] }],
    st: P => [P.slab([95.2, 137, 0], [90.2, 78, 0], 7.5, 28, 3.4, P.col.pad), P.slab([86, 142.6, 0], [130, 142.6, 0], 7, 30, 3.2, P.col.pad), tube(P, [108, 146, 0], [108, FL, 0], 2.4),
      tube(P, [84, FL, 0], [132, FL, 0]), tube(P, [84, FL, -17], [84, FL, 17]), tube(P, [132, FL, -17], [132, FL, 17]), tube(P, [96, 140, 0], [100, 146, 0], 1.8)],
    dyn: (P, J) => dbs(P, J, [0, 0, 1]),
  };
  A['lateral-raise'] = {
    fz: 22, fr: 10.5,
    all: { foot: 9.5, knee: 10, toeOut: 10 },
    poses: [{ elbow: [133.6, 79.3, 21.5], hand: [134.4, 104.2, 23.5] }, { elbow: [136.2, 71.4, 38], hand: [140, 87.9, 56.4] }, { elbow: [138.3, 55, 45.3], hand: [145.2, 58, 69.1] }],
    dyn: (P, J) => dbs(P, J, [1, 0, 0]),
  };
  A['bicep-curl'] = {
    fz: 20, fr: 9.5,
    all: { foot: 9.5, knee: 10, toeOut: 10, elbow: 19.5 },
    poses: [{ hand: 25.5 }, { hand: 23 }, { hand: 21.5 }],
    dyn: (P, J) => dbs(P, J, [0, 0, 1]),
  };
  A['reverse-lunge'] = {
    all: { foot: 7.5, knee: 8.5, hand: 23, elbow: 21.5, toeOut: 4 },
    dyn: (P, J) => dbs(P, J, [1, 0, 0]),
  };

  /* ================= bodyweight ================= */
  A['plank'] = { all: { elbow: 19.5, hand: 14, foot: 6.5, knee: 7.5 }, st: P => [mat(P, 46, 216)] };
  A['glute-bridge'] = { all: { foot: 10.5, knee: 11, hand: 25, elbow: 23.5 }, st: P => [mat(P, 30, 172)] };
  A['incline-pushup'] = {
    all: { hand: 25, foot: 6.5, knee: 7.5 },
    poses: [{ elbow: 24 }, { elbow: 35 }],
    st: P => [P.box([207, 130.2, 0], [34, 8, 118], 3.4, P.col.pad), ...both(g => [tube(P, [207, 134, g * 44], [207, FL, g * 44]), tube(P, [192, FL, g * 44], [222, FL, g * 44])]), tube(P, [207, 137, -44], [207, 137, 44], 1.6)],
  };
  A['pushup'] = { all: { hand: 25, foot: 6.5, knee: 7.5 }, poses: [{ elbow: 24 }, { elbow: 35 }], st: P => [mat(P, 62, 226)] };
  A['dead-bug'] = { all: { foot: 9, knee: 9.5 }, st: P => [mat(P, 14, 200)] };
  A['bird-dog'] = { all: { hand: 17, elbow: 18, foot: 9, knee: 9 }, st: P => [mat(P, 24, 206)] };

  /* ================= barbell ================= */
  A['barbell-squat'] = {
    all: { hand: 32, handD: [-5.4, 0], foot: 17, toeOut: 28 },
    poses: [{ knee: 16, elbow: 31 }, { knee: 20, elbow: 31 }, { knee: 25, elbow: 31 }],
    st: P => [...both(g => [tube(P, [156, FL, g * 52], [156, 18, g * 52], 2.6), tube(P, [136, FL, g * 52], [176, FL, g * 52], 2.4), P.cap([156, 60, g * 52], [147, 60, g * 52], 1.7, P.col.metal), P.cap([147, 60, g * 52], [147, 53.5, g * 52], 1.7, P.col.metal),
      P.cap([160, 118, g * 52], [136, 118, g * 52], 1.8, P.col.metal)]), tube(P, [156, 18, -52], [156, 18, 52], 2.6), tube(P, [174, FL, -52], [174, FL, 52], 2.4)],
    dyn: (P, J) => barAt(P, J, 22),
  };
  A['bench-press'] = {
    all: { hand: 31, foot: 18, knee: 15, toeOut: 16 },
    poses: [{ elbow: 27 }, { elbow: 41, handD: [0, -3.2], elbowD: [-2, -6] }],
    st: P => [...bench(P, 52, 140, 139.4, 0, 28, [62, 128]), ...both(g => [tube(P, [62, FL, g * 47], [62, 52, g * 47], 2.6), tube(P, [50, FL, g * 47], [82, FL, g * 47], 2.4),
      P.cap([62, 84.5, g * 47], [75, 84.5, g * 47], 1.7, P.col.metal), P.cap([75, 84.5, g * 47], [75, 79.5, g * 47], 1.7, P.col.metal)]), tube(P, [62, FL, -47], [62, FL, 47], 2.4), tube(P, [62, 150, -47], [62, 150, 47], 2)],
    dyn: (P, J) => barAt(P, J, 22),
  };
  A['deadlift'] = {
    all: { hand: 21.5, elbow: 20.5, foot: 9.5, knee: 10.5, toeOut: 12 },
    poses: [{}, {}, { handD: [2.6, 0] }],
    dyn: (P, J) => barAt(P, J, 22),
  };
  A['overhead-press'] = {
    fz: 21, fr: 11,
    all: { hand: 25, foot: 11, knee: 11, toeOut: 12 },
    poses: [{ elbow: 27 }, { elbow: [125, 51, 43] }, { elbow: 24 }],
    dyn: (P, J) => barAt(P, J, 13, 84),
  };

  window.ANIMS3D = Object.assign(window.ANIMS3D || {}, A);
})();
