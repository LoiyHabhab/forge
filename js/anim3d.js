// 3D data for the exercise viewer (js/fig3d.js). Same ids as window.ANIMS. See dev/ANIM_SPEC.md ("3D").
// The 2D side-view pose gives every joint's x,y; this file adds what a side view cannot encode:
//   all / poses[i] : lateral overrides per joint. number = |z| (mirrored left/right), [x,y,z] = full position (2D coords + z),
//                    <joint>D:[dx,dy] = nudge of the 2D target, toeOut = degrees, <joint>B = far-side specific.
//   st(P,ctx)      : static equipment as 3D primitives.   dyn(P,J,ctx) : moving equipment, attached to the solved joints J.
//   grip / gripB   : what the hands do: { ax, pn, r } = wrap a bar (axis, palm-facing direction, bar radius),
//                    { flat:1, pn, dir, d } = open hand on a surface, omitted = relaxed. May be a function (J, side).
//   mus / musSide  : working muscles that glow { quads:1, glutes:.6 } (names: js/fig3d-body.js MUS), 1 = near side only.
//   anim           : pose-timeline override for 3D only.
// Coordinates are the 2D viewBox ones (1 unit = 1 svg px ~ 1.2 cm, y down, floor contact y≈172) plus z (+z = figure's right).
// Materials: P.col.frame (powder coat) frame2 (anthracite) chrome steel pad (stitched vinyl) padR rubber grip plate weight iron
// plastic acc belt mat tread screen cable rack white.
(function () {
  const R = Math.PI / 180;
  const v = (p, z) => [p[0], p[1], z || 0];
  const off = (p, d) => [p[0] + d[0], p[1] + d[1], (p[2] || 0) + (d[2] || 0)];
  const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, ((a[2] || 0) + (b[2] || 0)) / 2];
  const FL = 170; // centre height of floor rails
  const both = fn => [fn(1), fn(-1)];
  const d2 = (J, J0, k) => [J[k][0] - J0[k][0], J[k][1] - J0[k][1]];

  /* ---------- equipment kit ---------- */
  const tube = (P, a, b, r, c) => P.cap(a, b, r == null ? 2 : r, c || P.col.frame);
  const rt = (P, a, b, th, w, c, o) => P.slab(a, b, th || 4.4, w || 6.4, 1.1, c || P.col.frame, o);   // rectangular frame tube
  const cable = (P, a, b) => P.cap(a, b, .45, P.col.cable, null, { ns: 1 });
  const grip = (P, a, b, r) => P.cap(a, b, r || 1.9, P.col.grip);
  const pulley = (P, c, r, ax) => [P.disc(c, ax || [0, 0, 1], r, 2.2, P.col.plastic, { bevel: .9 }), P.disc(c, ax || [0, 0, 1], r * .42, 2.9, P.col.chrome, { bevel: .5 })];
  const knob = (P, c, r, mk) => P.sph(c, r || 1.6, P.col.acc, mk ? { mk } : null); // mk = set-up callout shown by the viewer ("Weight pin", "Seat height")
  // cross foot on the floor with rubber end caps
  const footZ = (P, x, hw, z0) => [rt(P, [x, FL, (z0 || 0) - hw], [x, FL, (z0 || 0) + hw], 4, 5.6), ...[1, -1].map(g => P.box([x, FL, (z0 || 0) + g * (hw + .6)], [6.6, 4.8, 3.4], 1.3, P.col.rubber))];
  const railX = (P, x0, x1, z) => [rt(P, [x0, FL, z || 0], [x1, FL, z || 0], 4, 6)];
  function dumbbell(P, c, ax, s) {
    s = s || 1;
    const o = k => [c[0] + ax[0] * k, c[1] + ax[1] * k, (c[2] || 0) + ax[2] * k];
    return [P.cap(o(-6.2 * s), o(6.2 * s), 1.35, P.col.chrome, null, { tx: 2 }),
      ...[1, -1].flatMap(g => [P.hex(o(g * 8.6 * s), ax, 6 * s, 6.2 * s, P.col.rubber, { ro: .7 }), P.disc(o(g * 5.2 * s), ax, 2.3 * s, 1.2, P.col.chrome, { bevel: .4 }), P.disc(o(g * 11.75 * s), ax, 2.6 * s, .5, P.col.steel, { bevel: .2 })])];
  }
  const dbs = (P, J, ax, s) => dumbbell(P, J.hand, ax, s).concat(dumbbell(P, J.handB, ax, s));
  // olympic bar: knurled shaft, sleeves, bumper plates with a coloured ring, collars
  function barbell(P, c, Rp, half) {
    half = half || 91;
    const it = [P.cap([c[0], c[1], -half + 37], [c[0], c[1], half - 37], 1.3, P.col.chrome, null, { tx: 2 })];
    for (const s of [1, -1]) {
      const z = k => [c[0], c[1], s * k];
      it.push(P.disc(z(half - 36), [0, 0, 1], 2.9, 2.4, P.col.chrome, { bevel: .6 }), P.disc(z(half - 17.5), [0, 0, 1], 2.1, 35, P.col.steel, { bevel: .5 }));
      let zz = half - 33.6;
      const plate = (r, th, band) => { it.push(P.disc(z(zz + th / 2), [0, 0, 1], r, th, P.col.weight, { bevel: Math.min(1.2, th * .3), tp: band })); zz += th + .25; };
      if (Rp > 15) { plate(Rp, 4.6, [.71, 1, .24, .9]); plate(Rp, 4.6, [.71, 1, .24, .9]); plate(Rp * .62, 2.6, [.9, .9, .92, .7]); }
      else { plate(Rp, 3.4, [.9, .9, .92, .7]); plate(Rp * .72, 2.4, [.9, .9, .92, .5]); }
      it.push(P.disc(z(zz + 1.4), [0, 0, 1], 3.5, 2.8, P.col.chrome, { bevel: .7 }), P.cap(z(zz + 1.4), [c[0] + 4.6, c[1] - 1, s * (zz + 1.4)], .6, P.col.acc));
    }
    return it;
  }
  const barAt = (P, J, Rp, half) => barbell(P, mid(J.hand, J.handB), Rp, half);
  // selectorized weight stack (16 plates, numbered) on guide rods inside a 2-post tower. Returns static items + dyn(rise).
  // drv = [side, yEnd]: the drive cable runs from the top pulley over a second pulley and down beside the stack (side: +1 = +x) to
  // the height where the machine's linkage meets the tower. Results are cached (the items are immutable), dyn(rise) is per frame.
  const stackCache = new Map();
  function stack(P, x, yb, w, n, lift, pulleyY, drv) {
    const key = [x, yb, w, n, lift, pulleyY, drv || ''].join();
    let r = stackCache.get(key);
    if (!r) stackCache.set(key, r = stack0(P, x, yb, w, n, lift, pulleyY, drv));
    return r;
  }
  function stack0(P, x, yb, w, n, lift, pulleyY, drv) {
    const cx = x + w / 2, pt = 3, N = n * 2, Lf = lift * 2, hS = (N - Lf) * pt, top = yb - hS, st = [];
    if (drv) {
      const g = drv[0], xe = cx + g * (w / 2 + 1), x2 = xe - g * 3;
      if (drv[1] < pulleyY) st.push(cable(P, [cx + g * 4.2, pulleyY, 0], [cx + g * 4.2, drv[1], 0]));
      else st.push(pulley(P, [x2, pulleyY, 0], 3), cable(P, [cx, pulleyY - 4.2, 0], [x2, pulleyY - 3, 0]), cable(P, [xe, pulleyY, 0], [xe, drv[1], 0]));
    }
    st.push(P.box([cx, yb - hS / 2, 0], [w, hS, 25], .5, P.col.plate, { tp: [pt, Lf + 1, 0, 0] }));
    st.push(P.box([cx, (yb + 172) / 2, 0], [w + 12, 172 - yb, 33], 1.4, P.col.frame2), P.box([cx, yb - .5, 0], [w - 4, 1.4, 20], .5, P.col.rubber));
    for (const z of [7.5, -7.5]) st.push(P.cap([cx, yb, z], [cx, pulleyY + 6, z], .85, P.col.chrome));
    st.push(pulley(P, [cx, pulleyY, 0], 4.2));
    return {
      st, dyn(rise) {
        const y = top - rise;
        return [P.box([cx, y - Lf * pt / 2, 0], [w, Lf * pt, 25], .5, P.col.plate, { tp: [pt, 1, 0, 0] }),
          P.box([cx, y - Lf * pt - 1.2, 0], [w * .46, 2.6, 9], .8, P.col.steel), cable(P, [cx, y - Lf * pt - 2.4, 0], [cx, pulleyY + 4, 0]),
          P.cap([cx, y - pt / 2, 12], [cx, y - pt / 2, 15.6], .8, P.col.chrome), knob(P, [cx, y - pt / 2, 16.4], 1.5, 'Weight pin')];
      },
    };
  }
  const tower = (P, xa, xb, yTop) => [rt(P, [xa, FL, 0], [xa, yTop, 0], 4.6, 8), rt(P, [xb, FL, 0], [xb, yTop, 0], 4.6, 8),
    P.box([(xa + xb) / 2, yTop + .5, 0], [xb - xa + 7, 8, 13], 2.6, P.col.frame), footZ(P, xa, 19), footZ(P, xb, 19),
    P.box([(xa + xb) / 2, yTop + 14, 13.2], [xb - xa - 8, 9, .8], .4, P.col.frame2, { ns: 1 }), P.box([(xa + xb) / 2, yTop + 14, 13.7], [9, 2.2, .3], .15, P.col.acc, { ns: 1 })];
  // upholstered pads: stitched vinyl on a backing board
  const seatPad = (P, x0, x1, yTop, wd) => [P.slab([x0, yTop + 3.6, 0], [x1, yTop + 3.6, 0], 7.2, wd || 30, 3, P.col.pad),
    P.slab([x0 + 3, yTop + 7.5, 0], [x1 - 3, yTop + 7.5, 0], 1.5, (wd || 30) - 7, .6, P.col.frame2)];
  function backPad(P, a, b, wd, th) { // a,b = pad centre line; the backing board sits on the -x side
    const d = [b[0] - a[0], b[1] - a[1]], l = Math.hypot(d[0], d[1]) || 1, n = [d[1] / l, -d[0] / l], k = n[0] > 0 ? -1 : 1, t = th || 8;
    const sh = (p, q) => [p[0] + n[0] * k * q, p[1] + n[1] * k * q, 0];
    return [P.slab(v(a), v(b), t, wd || 28, 3.4, P.col.pad), P.slab(sh(mid(a, mid(a, b)), t * .52), sh(mid(b, mid(a, b)), t * .52), 1.5, (wd || 28) - 8, .6, P.col.frame2)];
  }
  const roller = (P, c, hw) => [P.cap([c[0], c[1], -hw], [c[0], c[1], hw], 5, P.col.padR), ...[1, -1].map(g => P.disc([c[0], c[1], g * (hw + 4.6)], [0, 0, 1], 3.2, 1, P.col.frame2, { bevel: .4 }))];
  function bench(P, x0, x1, yTop, zc, wd, legs) {
    const it = [P.slab([x0, yTop + 3.3, zc], [x1, yTop + 3.3, zc], 6.6, wd, 2.6, P.col.pad), P.slab([x0 + 4, yTop + 7, zc], [x1 - 4, yTop + 7, zc], 1.4, wd - 8, .5, P.col.frame2),
      rt(P, [legs[0] - 2, yTop + 10, zc], [legs[legs.length - 1] + 2, yTop + 10, zc], 4.6, 5.4)];
    for (const x of legs) it.push(rt(P, [x, yTop + 10, zc], [x, FL, zc], 4.4, 5.4), footZ(P, x, wd / 2 + 4, zc));
    return it;
  }
  const mat = (P, x0, x1, wd) => [P.slab([x0, 171.6, 0], [x1, 171.6, 0], 1.5, wd || 66, .7, P.col.mat, { ns: 1 })];
  // console with a lit screen facing the user (-x): a = lower edge, b = upper edge
  const consoleAt = (P, a, b, wd) => [P.slab(v(a), v(b), 3.6, wd, 1.6, P.col.plastic), P.slab(v(a), v(b), 4, wd - 5, 1, P.col.screen, { tp: [-1, 0, 0, 0] })];
  const AX = { z: [0, 0, 1], x: [1, 0, 0], y: [0, 1, 0] }, MED = [0, 0, -1], FWD = [1, 0, 0], BACK = [-1, 0, 0], DOWN = [0, 1, 0];
  const FLAT = (d, dir) => ({ flat: 1, pn: DOWN, dir: dir || FWD, d });

  const A = {};

  /* ================= machines ================= */
  // calf = calf raise on the same machine: feet low on the platform, the sled follows the balls of the feet
  const legPress = calf => {
    const s = [Math.SQRT1_2, -Math.SQRT1_2], n = [Math.SQRT1_2, Math.SQRT1_2], H = [92, 138];
    const L = (o, a, b, z) => [o[0] + s[0] * a + n[0] * b, o[1] + s[1] * a + n[1] * b, z || 0];
    const u = [Math.cos(-140 * R), Math.sin(-140 * R)], bn = [-.643, .766], E = [H[0] + 64 * Math.cos(-38 * R), H[1] + 64 * Math.sin(-38 * R)];
    // contact point under the ball of the foot (11 along the sole from the ankle, 6.2 below it), as distance along the sled travel from E
    const ballS = J => { const a = Math.atan2(J.toe[1] - J.foot[1], J.toe[0] - J.foot[0]) - 15.26 * R, c = Math.cos(a), q = Math.sin(a); return (J.foot[0] + 11 * c - 6.2 * q - E[0]) * s[0] + (J.foot[1] + 11 * q + 6.2 * c - E[1]) * s[1]; };
    return {
      mus: calf ? { calves: 1 } : { quads: 1, glutes: .7 }, grip: { ax: [3, 12, 0], pn: MED, r: 1.7 }, plant: calf ? false : undefined, fit: [.7, .7],
      all: calf ? { foot: 9, knee: 10, hand: 20, elbow: 22 } : { foot: 11, knee: 13, toeOut: 8, hand: 20, elbow: 22 },
      st(P, c) {
        const S = L(E, 6, 0), r0 = L(S, -46, 19), r1 = L(S, 56, 19);
        const bp0 = [H[0] + bn[0] * 15 + u[0] * 2, H[1] + bn[1] * 15 + u[1] * 2], bp1 = [bp0[0] + u[0] * 52, bp0[1] + u[1] * 52];
        return [
          both(g => [railX(P, 30, 238, g * 23), rt(P, v(r0, g * 23), v(r1, g * 23), 4.4, 5.6, P.col.frame), P.cap(v(L(r0, 3, -3.2), g * 23), v(L(r1, -3, -3.2), g * 23), 1.1, P.col.chrome),
            rt(P, v(r1, g * 23), [r1[0], FL, g * 23], 4.4, 5.6), rt(P, v(r0, g * 23), [r0[0] - 6, FL, g * 23], 4.4, 5.6),
            grip(P, [99, 139, g * 20], [102, 151, g * 20], 1.7), tube(P, [102, 151, g * 20], [100, 154, g * 14], 1.4, P.col.frame2),
            P.box([L(r1, -5, -3.5)[0], L(r1, -5, -3.5)[1], g * 23], [5, 5, 7], 1.4, P.col.rubber)]),
          footZ(P, 30, 26), footZ(P, 238, 26), rt(P, [r1[0], r1[1] + 3, -23], [r1[0], r1[1] + 3, 23], 4.4, 5.6),
          rt(P, [90, 156, 0], [90, FL, 0]), rt(P, [50, 128, 0], [50, FL, 0]), rt(P, [50, 130, 0], [76, 156, 0]), footZ(P, 50, 23), footZ(P, 90, 23),
          backPad(P, bp0, bp1, 32), P.slab([76, 152.6, 0], [107, 151.6, 0], 7.6, 32, 3.2, P.col.pad), P.slab([79, 156.6, 0], [104, 155.8, 0], 1.5, 25, .6, P.col.frame2),
          P.slab(v(off(bp1, [u[0] * 3, u[1] * 3])), v(off(bp1, [u[0] * 14, u[1] * 14])), 6.4, 20, 2.8, P.col.pad),
        ];
      },
      dyn(P, J, c) {
        const d = d2(J, c.J[0], 'foot'), S = calf ? L(E, ballS(J), 0) : off(L(c.J[0].foot, 6.3, 0), d), o = [];
        const pe = calf ? -9.1 : 17; // bottom edge of the footplate: for calf raises it is mounted higher, so the heels hang free below it
        o.push(P.slab(L(S, 1.1, pe - 40), L(S, 1.1, pe), 2.2, 52, .8, P.col.tread), P.slab(L(S, 3, pe - 39), L(S, 3, pe - 1), 2, 48, .8, P.col.frame2));
        for (const g of [1, -1]) {
          o.push(rt(P, L(S, 4, -15, g * 23), L(S, 27, -15, g * 23), 3.4, 4.6, P.col.frame2), rt(P, L(S, 4, 12, g * 23), L(S, 27, 12, g * 23), 3.4, 4.6, P.col.frame2), rt(P, L(S, 27, -16, g * 23), L(S, 27, 13, g * 23), 3.4, 4.6, P.col.frame2),
            P.cap(L(S, 15, -2, g * 23), L(S, 15, -2, g * 40), 1.9, P.col.chrome),
            P.disc(L(S, 15, -2, g * 29.4), [0, 0, 1], 16, 4.4, P.col.weight, { bevel: 1.2, tp: [.71, 1, .24, .9] }), P.disc(L(S, 15, -2, g * 34.2), [0, 0, 1], 16, 4.4, P.col.weight, { bevel: 1.2, tp: [.71, 1, .24, .9] }),
            P.disc(L(S, 15, -2, g * 37.6), [0, 0, 1], 3.2, 2, P.col.chrome, { bevel: .5 }),
            pulley(P, L(S, 8, 15.2, g * 23), 3), pulley(P, L(S, 23, 15.2, g * 23), 3));
        }
        o.push(rt(P, L(S, 27, -15, -23), L(S, 27, -15, 23), 3.4, 4.6, P.col.frame2), rt(P, L(S, 27, 12, -23), L(S, 27, 12, 23), 3.4, 4.6, P.col.frame2));
        return o;
      },
    };
  };
  A['leg-press'] = legPress(false);
  A['leg-press-calf-raise'] = legPress(true);

  // seat on a chrome post with a lime adjuster, standing on a base rail
  const seatBase = (P, xs, y, x0, x1, xf) => [P.cap([xs, y, 0], [xs, y + 10, 0], 1.8, P.col.chrome), rt(P, [xs, y + 8, 0], [xs, FL, 0], 5, 6.4), knob(P, [xs + 3.6, y + 12, 0], 1.5, 'Seat height'),
    rt(P, [x0, FL - 14, 0], [x1, FL - 14, 0], 4.4, 6.4), rt(P, [x1, FL - 14, 0], [x1, FL, 0], 4.4, 6.4), footZ(P, xf == null ? x1 : xf, 17)];

  A['chest-press-machine'] = (() => {
    const st = P => stack(P, 22, 166, 22, 8, 3, 46);
    return {
      mus: { chest: 1, triceps: .45, delts: .35 }, grip: { ax: AX.y, pn: MED, r: 2 },
      all: { hand: 25, foot: 12, knee: 12 },
      poses: [{ elbow: 37, elbowD: [2, -3] }, { elbow: 27 }],
      st(P, c) {
        const h = c.J[0].hand, y = h[1] + 25;
        return [tower(P, 18, 48, 40), stack(P, 22, 166, 22, 8, 3, 46, [1, y]).st, railX(P, 16, 150),
          rt(P, [48, y, -27], [48, y, 27], 4.4, 6), both(g => [P.cap([48, y, g * 27], [84, y, g * 27], 3.1, P.col.frame), P.disc([84.5, y, g * 27], [1, 0, 0], 3.5, 1.4, P.col.frame2, { bevel: .4 })]),
          seatBase(P, 100, 148, 48, 122), seatPad(P, 85, 121, 140.5), backPad(P, [84.7, 136], [80.7, 80]), rt(P, [79, 86, 0], [79, 150, 0], 4.4, 6.4), rt(P, [48, 120, 0], [79, 120, 0], 4, 6)];
      },
      dyn(P, J, c) {
        const d = d2(J, c.J[0], 'hand'), y = c.J[0].hand[1] + 25, o = st(P).dyn(Math.abs(d[0]) * .6);
        for (const k of ['hand', 'handB']) {
          const h = J[k], g = Math.sign(h[2]);
          o.push(P.cap([h[0] - 66, y, g * 27], [h[0] - 3, y, g * 27], 1.9, P.col.chrome), tube(P, [h[0] - 3, y, g * 27], [h[0], h[1] + 9, h[2]], 1.8, P.col.frame2),
            tube(P, off(h, [0, -9]), off(h, [0, 9]), 1.5, P.col.frame2), grip(P, off(h, [0, -6.5]), off(h, [0, 6.5]), 2));
        }
        return o;
      },
    };
  })();

  A['lat-pulldown'] = (() => {
    const st = P => stack(P, 26, 166, 22, 8, 3, 12);
    return {
      mus: { lats: 1, midback: .5, biceps: .4 }, grip: { ax: AX.z, pn: FWD, r: 1.6 },
      all: { hand: 37, foot: 11, knee: 11 }, lin: ['hand', 'handB', 'elbow', 'elbowB'],
      poses: [{ elbow: 30 }, { elbow: 41, elbowD: [-6, 4] }],
      st(P, c) {
        const px = c.J[0].hand[0] - 2;
        return [tower(P, 22, 52, 8), st(P).st, railX(P, 18, 150), rt(P, [52, 8, 0], [px + 6, 8, 0], 4.6, 6.4),
          pulley(P, [px, 12, 0], 4.4), seatBase(P, 100, 147, 52, 142), rt(P, [142, 121, 0], [142, 158, 0], 4.4, 6.4), P.cap([138, 118.5, -20], [138, 118.5, 20], 1.5, P.col.frame2),
          seatPad(P, 84, 118, 139.5), roller(P, [132, 118.5], 6).map(i => i), P.cap([132, 118.5, -19], [132, 118.5, 19], 5.2, P.col.padR), tube(P, [132, 118.5, 0], [142, 121, 0], 1.6, P.col.frame2)];
      },
      dyn(P, J, c) {
        const d = d2(J, c.J[0], 'hand'), h = mid(J.hand, J.handB), px = c.J[0].hand[0] - 2, o = st(P).dyn(Math.abs(d[1]) * .5);
        o.push(P.cap([h[0], h[1], -44], [h[0], h[1], 44], 1.6, P.col.chrome), both(g => [P.cap([h[0], h[1], g * 44], [h[0], h[1] + 8, g * 55], 1.6, P.col.chrome), grip(P, [h[0], h[1], g * 28], [h[0], h[1], g * 43.5], 2), grip(P, [h[0], h[1] + .4, g * 45], [h[0], h[1] + 7.6, g * 54.5], 2)]),
          P.cap([h[0], h[1] - 1, 0], [h[0], h[1] - 5.5, 0], 1.1, P.col.chrome), P.disc([h[0], h[1], 0], [0, 0, 1], 2.3, 3, P.col.steel, { bevel: .6 }), cable(P, [h[0], h[1] - 5.5, 0], [px, 16, 0]));
        return o;
      },
    };
  })();

  A['seated-row-machine'] = (() => {
    const st = P => stack(P, 212, 166, 22, 8, 3, 36);
    return {
      mus: { midback: 1, lats: .7, biceps: .4 }, grip: { ax: AX.y, pn: MED, r: 2 },
      all: { hand: 14, foot: 10, knee: 11 },
      poses: [{ elbow: 17 }, { elbow: 24 }],
      st(P, c) {
        const y = c.J[0].hand[1] - 13;
        return [tower(P, 208, 238, 30), stack(P, 212, 166, 22, 8, 3, 36, [-1, y]).st, railX(P, 70, 240),
          rt(P, [208, y, -14], [208, y, 14], 4.4, 6), both(g => [P.cap([150, y, g * 14], [208, y, g * 14], 3.1, P.col.frame), P.disc([149.5, y, g * 14], [1, 0, 0], 3.5, 1.4, P.col.frame2, { bevel: .4 })]),
          rt(P, [112, 101, 0], [150, 101, 0], 4, 6), rt(P, [150, 99, 0], [150, FL, 0], 4.4, 6.4), seatBase(P, 90, 148, 78, 150, 78), rt(P, [78, 156, 0], [78, FL, 0], 4.4, 6.4),
          P.slab([126, 170.6, 0], [140.6, 151.5, 0], 2.2, 36, .8, P.col.tread), seatPad(P, 74, 106, 140.5), P.slab([108.6, 80, 0], [108.6, 116, 0], 7, 22, 3.2, P.col.pad), P.slab([112.6, 84, 0], [112.6, 112, 0], 1.5, 15, .6, P.col.frame2)];
      },
      dyn(P, J, c) {
        const d = d2(J, c.J[0], 'hand'), y = c.J[0].hand[1] - 13, o = st(P).dyn(Math.abs(d[0]) * .6);
        for (const k of ['hand', 'handB']) {
          const h = J[k], g = Math.sign(h[2]);
          o.push(P.cap([h[0] + 4, y, g * 14], [h[0] + 62, y, g * 14], 1.9, P.col.chrome), tube(P, [h[0] + 4, y, g * 14], [h[0], h[1] - 9, h[2]], 1.8, P.col.frame2),
            tube(P, off(h, [0, -9]), off(h, [0, 8.5]), 1.5, P.col.frame2), grip(P, off(h, [0, -6.5]), off(h, [0, 6.5]), 2));
        }
        return o;
      },
    };
  })();

  A['shoulder-press-machine'] = (() => {
    const st = P => stack(P, 26, 166, 22, 8, 3, 28);
    return {
      mus: { delts: 1, triceps: .5 }, grip: { ax: AX.x, pn: MED, r: 2 },
      all: { hand: 28, foot: 12, knee: 12 },
      poses: [{ elbow: 36, elbowD: [-9, 2] }, { elbow: 31 }],
      st(P, c) {
        const cx = c.J[0].hand[0] + 14;
        return [tower(P, 22, 52, 22), stack(P, 26, 166, 22, 8, 3, 28, [1, 108]).st, railX(P, 18, 150), rt(P, [52, 22, 0], [cx, 22, 0], 4.6, 6.4), rt(P, [cx, 22, -35], [cx, 22, 35], 4.6, 6.4),
          both(g => [P.cap([cx, 22, g * 35], [cx, 124, g * 35], 1.9, P.col.chrome), rt(P, [cx, 124, g * 35], [cx - 6, 153, g * 16], 4, 5)]),
          seatBase(P, 101, 148, 52, 122), seatPad(P, 85, 121, 140.5), backPad(P, [85.7, 136], [82.7, 70]), rt(P, [81, 76, 0], [81, 150, 0], 4.4, 6.4), rt(P, [52, 110, 0], [81, 110, 0], 4, 6)];
      },
      dyn(P, J, c) {
        const d = d2(J, c.J[0], 'hand'), cx = c.J[0].hand[0] + 14, o = st(P).dyn(Math.abs(d[1]) * .6);
        for (const k of ['hand', 'handB']) {
          const h = J[k], g = Math.sign(h[2]);
          o.push(grip(P, off(h, [-6.5, 0]), off(h, [6.5, 0]), 2), tube(P, off(h, [-8, 0]), off(h, [8, 0]), 1.5, P.col.frame2), tube(P, off(h, [8, 0]), [cx, h[1], g * 35], 1.8, P.col.frame2), P.cap([cx, h[1] - 6, g * 35], [cx, h[1] + 7, g * 35], 3.6, P.col.frame));
        }
        return o;
      },
    };
  })();

  const P_unit = a => { const l = Math.hypot(a[0], a[1]) || 1; return [a[0] / l, a[1] / l]; };
  const legMachine = (curl) => {
    const st = P => stack(P, 22, 166, 22, 8, 3, 56), K = [133, 124];
    const pad = J => { // roller centre: in front of (extension) / behind (curl) the lower shin
      const d = P_unit([J.foot[0] - J.knee[0], J.foot[1] - J.knee[1]]), nrm = curl ? [-d[1], d[0]] : [d[1], -d[0]];
      const up = curl ? 3 : 8.5; // the extension roller sits on the lower shin, clear of the shoe
      return [J.foot[0] + nrm[0] * 9 - d[0] * up, J.foot[1] + nrm[1] * 9 - d[1] * up];
    };
    return {
      mus: curl ? { hams: 1, calves: .3 } : { quads: 1 }, grip: { ax: [4, 9, 0], pn: MED, r: 1.7 }, plant: false,
      all: { foot: 9, knee: 9, hand: 21, elbow: 22 },
      st(P, c) {
        const it = [tower(P, 18, 48, 50), stack(P, 22, 166, 22, 8, 3, 56, [1, 143]).st, railX(P, 16, 128),
          rt(P, [82, 142, 0], [82, FL, 0], 4.6, 6.4), rt(P, [48, 145, 0], [124, 145, 0], 4.4, 6.4), rt(P, [122, 145, 0], [122, FL, 0], 4.6, 6.4), footZ(P, 122, 25), knob(P, [88, 150, 3.6], 1.5, 'Back pad'),
          seatPad(P, 78, curl ? 120 : 126, 131.5, 34), backPad(P, [82.7, 127], [75.7, 75]), rt(P, [74, 80, 0], [80.5, 136, 0], 4.2, 6),
          both(g => [rt(P, [K[0], K[1], g * 23], [K[0] - 9, FL, g * 23], 4, 5), P.disc([K[0], K[1], g * 23], [0, 0, 1], 5, 3.6, P.col.frame2, { bevel: 1 }), P.disc([K[0], K[1], g * 25], [0, 0, 1], 2, 1.2, P.col.chrome, { bevel: .4 }),
            grip(P, [106, 121.5, g * 21], [110, 130.5, g * 21], 1.7), tube(P, [110, 130.5, g * 21], [110, 145, g * 17], 1.4, P.col.frame2), rt(P, [K[0] - 9, 145, g * 23], [K[0] - 9, 145, 0], 4, 5)])];
        if (curl) it.push(P.slab([119, 112.5, 0], [133, 112.5, 0], 7, 38, 3.2, P.col.pad), both(g => [tube(P, [K[0], K[1], g * 23], [K[0], 108, g * 23], 1.7, P.col.frame2), tube(P, [K[0], 108, g * 23], [127, 110, g * 19], 1.7, P.col.frame2)]));
        return it;
      },
      dyn(P, J, c) {
        const p = pad(J), p0 = pad(c.J[0]), o = st(P).dyn(Math.hypot(p[0] - p0[0], p[1] - p0[1]) * .6);
        o.push(P.cap([p[0], p[1], -16.5], [p[0], p[1], 16.5], 5, P.col.padR), P.cap([p[0], p[1], -23], [p[0], p[1], 23], 1.6, P.col.chrome));
        for (const g of [1, -1]) o.push(rt(P, [K[0], K[1], g * 23], [p[0], p[1], g * 23], 3, 3.6, P.col.frame2));
        return o;
      },
    };
  };
  A['leg-extension'] = legMachine(false);
  A['leg-curl'] = legMachine(true);

  A['tricep-pushdown'] = (() => {
    const st = P => stack(P, 170, 166, 22, 9, 3, 14);
    return {
      mus: { triceps: 1 }, grip: { ax: AX.z, pn: [-.5, 1, 0], r: 1.5 },
      all: { foot: 10, knee: 10, toeOut: 10, elbow: 19, hand: 11 },
      st: P => [tower(P, 166, 196, 8), st(P).st, rt(P, [134, 8, 0], [166, 8, 0], 4.6, 6.4), pulley(P, [140, 12, 0], 4.4), railX(P, 150, 200), footZ(P, 150, 14)],
      dyn(P, J, c) {
        const d = d2(J, c.J[0], 'hand'), m = mid(J.hand, J.handB), top = [m[0] + 1.5, m[1] - 7, 0], o = st(P).dyn(Math.abs(d[1]) * .6);
        o.push(cable(P, top, [140, 16, 0]), P.cap([m[0], m[1], -20], [m[0], m[1], 20], 1.35, P.col.chrome), both(g => grip(P, [m[0], m[1], g * 5.5], [m[0], m[1], g * 19], 1.7)),
          P.cap(off(m, [0, -.5]), top, 1, P.col.chrome), P.disc(v(m), [0, 0, 1], 2.2, 2.6, P.col.steel, { bevel: .6 }));
        return o;
      },
    };
  })();

  /* ================= cardio ================= */
  A['treadmill-incline-walk'] = (() => {
    const tn = Math.tan(7 * R), belt = x => 158 - tn * (x - 110) + 5.2; // top of the running belt
    return {
      all: { foot: 7, knee: 8, hand: 20.5, elbow: 20.5 }, grip: { pn: MED, curl: .55 },
      poses: [{}, { footD: [0, 2.4] }, {}, { footDB: [0, 2.4] }, {}], // mid-stance: the flat foot rests on the belt
      st(P) {
        const a = [38, belt(38) + 2.4], b = [194, belt(194) + 2.4], sl = (x, dy) => [x, belt(x) + dy];
        return [P.slab(v(a), v(b), 4.8, 42, 1, P.col.belt), P.slab(v(sl(40, 4.4)), v(sl(196, 4.4)), 5.4, 50, 1.6, P.col.frame2),
          both(g => [P.slab(v(sl(34, 1.6), g * 25.5), v(sl(200, 1.6), g * 25.5), 5.4, 8, 2, P.col.plastic), P.slab(v(sl(60, -1.3), g * 25.5), v(sl(190, -1.3), g * 25.5), .8, 6, .4, P.col.tread, { ns: 1 }),
            rt(P, [203, belt(203) + 2, g * 27], [189, 70, g * 27], 4.6, 6.4), P.cap([191, 82, g * 27], [116, 91, g * 27], 2.2, P.col.frame), grip(P, [150, 86.9, g * 27], [112, 91.5, g * 27], 2.5),
            P.box([46, 169, g * 24], [10, 6, 5], 1.6, P.col.rubber), P.disc([40, belt(40) + 3.6, g * 22.5], [0, 0, 1], 3.4, 4, P.col.frame2, { bevel: 1 })]),
          P.cap(v(sl(38, 2.4), -21), v(sl(38, 2.4), 21), 2.5, P.col.steel),
          P.box([204, (belt(204) - 9 + 172) / 2, 0], [34, 172 - belt(204) + 9, 58], 5, P.col.plastic), P.box([204, belt(204) - 9.4, 0], [22, 1.2, 40], .5, P.col.frame, { ns: 1 }),
          rt(P, [189, 71, -27], [189, 71, 27], 4.6, 6.4), consoleAt(P, [184, 78], [196, 54], 50), P.box([186.5, 80, 0], [5, 3, 44], 1.4, P.col.frame2), knob(P, [183, 76.5, 0], 1.7)];
      },
    };
  })();

  A['stationary-bike'] = (() => {
    const C = [118, 136];
    return {
      grip: { ax: AX.z, pn: DOWN, r: 1.9 }, plant: false, mus: { quads: .8 },
      all: { foot: 11, knee: 10.5, hand: 18, elbow: 21 },
      st: P => [footZ(P, 91, 24), footZ(P, 168, 24), railX(P, 91, 168), both(g => P.disc([173, 169.4, g * 20], [0, 0, 1], 2.6, 3, P.col.rubber, { bevel: .8 })),
        // drive housing with the flywheel guard
        P.slab([106, 150, 0], [160, 146, 0], 30, 11, 5, P.col.frame), P.disc([156, 140, 0], [0, 0, 1], 21, 11.6, P.col.frame, { bevel: 3 }), P.disc([156, 140, 0], [0, 0, 1], 15.5, 12.6, P.col.frame2, { bevel: 1 }), P.disc([156, 140, 0], [0, 0, 1], 4, 13.4, P.col.chrome, { bevel: .8 }),
        rt(P, [112, 140, 0], [100.5, 100, 0], 5.4, 7), P.cap([100.4, 100, 0], [99.2, 95.6, 0], 2, P.col.chrome), knob(P, [104.6, 108, 0], 1.7, 'Saddle height'),
        // saddle
        P.slab([83, 92, 0], [97, 91.6, 0], 4.6, 17, 2.2, P.col.pad, { tx: 0 }), P.slab([94, 92.3, 0], [108, 92.6, 0], 3.8, 7, 1.8, P.col.pad, { tx: 0 }),
        rt(P, [162, 150, 0], [150.5, 80, 0], 5.4, 7), P.cap([150.5, 80, 0], [147.2, 71.4, 0], 2, P.col.chrome), P.cap([146.6, 71, -22], [146.6, 71, 22], 1.6, P.col.chrome), both(g => grip(P, [146.6, 71, g * 10], [146.6, 71, g * 22.5], 1.9)),
        consoleAt(P, [149, 73], [156.5, 59.5], 17), tube(P, [150, 76, 0], [153, 68, 0], 1.6, P.col.frame2),
        P.disc([C[0], C[1], 0], [0, 0, 1], 8.6, 12.4, P.col.frame2, { bevel: 1.6 }), P.cap([C[0], C[1], -8.6], [C[0], C[1], 8.6], 1.9, P.col.chrome)],
      dyn(P, J) {
        const o = [];
        for (const [k, g] of [['foot', 1], ['footB', -1]]) {
          const p = off(J[k], [6, 3.6]);
          o.push(P.slab([C[0], C[1], g * 8.2], [p[0], p[1], g * 8.2], 2.8, 1.6, .7, P.col.chrome, { hint: [0, 0, 1] }), P.cap([p[0], p[1], g * 8], [p[0], p[1] + 2.2, g * 9.5], 1, P.col.steel),
            P.box([p[0], p[1] + 3.9, g * 12.2], [12, 2.6, 8.4], 1.1, P.col.tread), P.slab([p[0] - 2, p[1] + 1.4, g * 8.2], [p[0] - 2, p[1] + 1.4, g * 16.2], 1, 6, .5, P.col.rubber, { ns: 1 }));
        }
        return o;
      },
    };
  })();

  A['elliptical'] = (() => {
    const piv = [164, 104];
    return {
      grip: { ax: AX.y, pn: MED, r: 2 }, plant: false,
      all: { foot: 11, knee: 10.5, hand: 22, elbow: 22 },
      st: P => [railX(P, 46, 196), footZ(P, 46, 25), footZ(P, 196, 25),
        P.disc([50, 146, 0], [0, 0, 1], 21, 11, P.col.frame, { bevel: 3 }), P.disc([50, 146, 0], [0, 0, 1], 15, 12, P.col.frame2, { bevel: 1 }), P.disc([50, 146, 0], [0, 0, 1], 4.5, 24, P.col.chrome, { bevel: .8 }), P.box([50, 166, 0], [26, 8, 11], 3, P.col.frame),
        rt(P, [182, FL, 0], v(piv), 5.6, 7.4), rt(P, v(piv), [176.5, 60, 0], 5.6, 7.4), consoleAt(P, [170, 66], [181, 44], 30), P.box([172.5, 68, 0], [5, 3, 24], 1.4, P.col.frame2),
        P.cap(v(piv, -23.5), v(piv, 23.5), 2.4, P.col.chrome), both(g => [P.cap([62, FL - 3.6, g * 11.5], [150, FL - 3.6, g * 11.5], 1.5, P.col.chrome), P.disc(v(piv, g * 22), [0, 0, 1], 4, 3.4, P.col.frame2, { bevel: 1 })])],
      dyn(P, J) {
        const o = [];
        for (const [x, g] of [['', 1], ['B', -1]]) {
          const f = J['foot' + x], h = J['hand' + x], c = off(f, [4, 7.7]);
          const th = (-90 + 60 * J.t + (g < 0 ? 180 : 0)) * R;
          o.push(P.slab([c[0] - 14, c[1], g * 11.5], [c[0] + 12, c[1], g * 11.5], 2.6, 12.5, 1.2, P.col.tread), P.slab([c[0] - 14.5, c[1] - 2, g * 11.5], [c[0] - 14.5, c[1] + .5, g * 11.5], 1.4, 12.5, .6, P.col.plastic, { ns: 1 }),
            rt(P, [c[0] - 12, c[1] + 2.6, g * 11.5], [50 + 9 * Math.cos(th), 146 + 9 * Math.sin(th), g * 11.5], 2.6, 3.6, P.col.frame2), rt(P, [c[0] - 12, c[1] + 2.6, g * 11.5], [c[0] + 13, c[1] + 2.6, g * 11.5], 2.6, 3.6, P.col.frame2),
            P.disc([c[0] + 13, c[1] + 4.9, g * 11.5], [0, 0, 1], 3, 3, P.col.rubber, { bevel: .8 }),
            grip(P, off(h, [0, -8]), off(h, [0, 7]), 2), P.cap(off(h, [0, 7]), v(piv, g * 22), 1.8, P.col.frame));
        }
        return o;
      },
    };
  })();

  A['rowing-machine'] = {
    mus: { midback: .8, lats: .8, quads: .6 }, grip: { ax: AX.z, pn: DOWN, r: 1.9 }, plant: false, fit: [.7, .85], // keep the flywheel in the picture
    all: { foot: 9, knee: 10, hand: 10 },
    poses: [{ elbow: 17 }, { elbow: 17 }, { elbow: 18 }, { elbow: 25 }],
    st: P => [P.slab([22, 158.6, 0], [206, 158.6, 0], 5.2, 8.6, 1, P.col.steel), P.slab([24, 155.9, 0], [200, 155.9, 0], .5, 5.6, .2, P.col.chrome, { ns: 1 }),
      rt(P, [30, 161, 0], [30, FL, 0], 4, 6), footZ(P, 30, 23), rt(P, [196, 161, 0], [196, FL, 0], 4, 6), footZ(P, 196, 25),
      both(g => [P.slab([147.6, 166, g * 9.5], [163.6, 142, g * 9.5], 2.2, 12.5, .9, P.col.tread), tube(P, [158, 157, g * 9.5], [172, 161, 0], 1.6, P.col.frame2), P.slab([152, 150, g * 9.5], [152, 150, g * 9.5 + .1], .9, 4, .4, P.col.rubber, { ns: 1 })]),
      // flywheel cage
      P.disc([222, 136, 0], [0, 0, 1], 24, 14, P.col.frame2, { bevel: 3.4 }), P.disc([222, 136, 0], [0, 0, 1], 19, 15, P.col.plastic, { bevel: 1 }), P.disc([222, 136, 0], [0, 0, 1], 11, 16, P.col.frame, { bevel: 1 }), P.disc([222, 136, 0], [0, 0, 1], 3.6, 17, P.col.chrome, { bevel: .8 }),
      rt(P, [204, 158, 0], [222, 148, 0], 5, 7), rt(P, [224, 158, 0], [224, FL, 0], 4.4, 6), footZ(P, 224, 17), P.cap([204, 128, 0], [213, 140, 0], 1.7, P.col.frame2),
      consoleAt(P, [224, 114], [231, 98], 17), tube(P, [229, 111, 0], [224, 122, 0], 1.6, P.col.frame2)],
    dyn(P, J) {
      const h = mid(J.hand, J.handB);
      return [P.slab([J.hip[0] - 13, 151.6, 0], [J.hip[0] + 9, 151.6, 0], 5, 27, 2.4, P.col.pad, { tx: 0 }), P.box([J.hip[0] - 2, 155.2, 0], [13, 3, 13], 1.2, P.col.frame2),
        both(g => P.disc([J.hip[0] - 2 + g * 4, 156.4, 6.6], [0, 0, 1], 1.5, 1.4, P.col.rubber, { bevel: .4 })),
        P.cap([h[0], h[1], -21], [h[0], h[1], 21], 1.5, P.col.steel), both(g => grip(P, [h[0], h[1], g * 4.5], [h[0], h[1], g * 21], 1.9)), cable(P, [h[0] + 1.5, h[1], 0], [204, 128, 0])];
    },
  };

  /* ================= dumbbells ================= */
  A['goblet-squat'] = {
    mus: { quads: 1, glutes: .8 }, grip: { flat: 1, pn: MED, curl: .3 },
    all: { hand: 9.2, foot: 15, toeOut: 28 },
    poses: [{ knee: 14, elbow: 16 }, { knee: 18, elbow: 16 }, { knee: 23.5, elbow: 15 }],
    dyn(P, J) { const m = mid(J.hand, J.handB); return dumbbell(P, [m[0] + .5, m[1] + 6, 0], [0, 1, 0], 1.25); },
  };
  A['db-rdl'] = {
    mus: { hams: 1, glutes: .8, lowback: .4 }, grip: { ax: AX.z, pn: BACK },
    all: { hand: 15, elbow: 18.5, foot: 10, knee: 10.5, toeOut: 8 },
    poses: [{ handD: [9.5, 0] }, { handD: [8, 0] }, { handD: [6.5, 0] }],
    dyn: (P, J) => dbs(P, J, [0, 0, 1]),
  };
  A['db-bench-press'] = {
    mus: { chest: 1, triceps: .45, delts: .35 }, grip: { ax: AX.z, pn: FWD },
    all: { foot: 17, knee: 14, toeOut: 14 },
    poses: [{ elbow: [116, 138, 39.5], hand: [116.5, 113, 38.5] }, { elbow: [112, 121, 38], hand: [111.5, 96, 33] }, { elbow: [104, 103, 23], hand: [105, 77, 20.5] }],
    st: P => bench(P, 70, 160, 138.6, 0, 27, [84, 148]),
    dyn: (P, J) => dbs(P, J, [0, 0, 1]),
  };
  A['db-row'] = {
    mus: { lats: 1, midback: .7, biceps: .4 }, musSide: 1, grip: { ax: AX.x, pn: MED }, gripB: FLAT(2),
    all: { foot: 13, knee: 12.5, kneeB: 10, footB: 10, handB: 15, elbowB: 18, toeOut: 6 },
    poses: [{ hand: 21, elbow: 20 }, { hand: 22, elbow: 21.5 }, { hand: 23, elbow: 22 }],
    st: P => bench(P, 64, 196, 139.6, -13, 27, [80, 182]),
    dyn: (P, J) => dumbbell(P, J.hand, [1, 0, 0]),
  };
  A['db-shoulder-press'] = {
    mus: { delts: 1, triceps: .5 }, grip: { ax: AX.z, pn: FWD },
    all: { foot: 13, knee: 12.5, toeOut: 10 },
    poses: [{ elbow: [110, 103.5, 38.5], hand: [110.5, 78.5, 38] }, { elbow: [108.5, 84, 45], hand: [108, 59, 41] }, { elbow: [106, 58.5, 27], hand: [106, 33.6, 22.5] }],
    st: P => [backPad(P, [93.4, 137], [88.4, 78], 27, 7.5), P.slab([86, 143.2, 0], [130, 143.2, 0], 7, 29, 3, P.col.pad), P.slab([90, 147, 0], [126, 147, 0], 1.4, 21, .5, P.col.frame2),
      rt(P, [86, 150, 0], [130, 150, 0], 4.6, 5.4), rt(P, [88, 150, 0], [88, FL, 0], 4.4, 5.4), rt(P, [128, 150, 0], [128, FL, 0], 4.4, 5.4), footZ(P, 88, 18), footZ(P, 128, 18),
      rt(P, [88, 148, 0], [84.5, 100, 0], 3.6, 5, P.col.frame2), knob(P, [92, 152, 3.4], 1.5, 'Back rest')],
    dyn: (P, J) => dbs(P, J, [0, 0, 1]),
  };
  A['lateral-raise'] = {
    mus: { delts: 1 }, grip: { ax: AX.x, pn: [0, 1, -1] },
    all: { foot: 9.5, knee: 10, toeOut: 10 },
    poses: [{ elbow: [133.6, 79.3, 21.5], hand: [134.4, 104.2, 24.5] }, { elbow: [136.2, 71.4, 38], hand: [140, 87.9, 56.4] }, { elbow: [138.3, 55, 45.3], hand: [145.2, 59.5, 67.6] }],
    dyn: (P, J) => dbs(P, J, [1, 0, 0]),
  };
  A['bicep-curl'] = {
    mus: { biceps: 1 }, grip: { ax: AX.z, pn: 'flex' },
    all: { foot: 9.5, knee: 10, toeOut: 10, elbow: 19.5 },
    poses: [{ hand: 27.6 }, { hand: 23 }, { hand: 21.5 }],
    dyn: (P, J) => dbs(P, J, [0, 0, 1]),
  };
  A['reverse-lunge'] = {
    mus: { quads: 1, glutes: .8 }, musSide: 1, grip: { ax: AX.x, pn: MED },
    all: { foot: 7.5, knee: 8.5, hand: 24, elbow: 21.5, toeOut: 4 },
    poses: [{}, {}, { footDB: [0, 2.2] }], // back ankle low enough for the ball of the foot to plant
    dyn: (P, J) => dbs(P, J, [1, 0, 0]),
  };

  /* ================= bodyweight ================= */
  A['plank'] = { mus: { abs: 1, glutes: .4 }, grip: FLAT(2.1), all: { elbow: 19.5, hand: 14, foot: 6.5, knee: 7.5, handD: [0, 2.6], elbowD: [0, 2.6] }, st: P => mat(P, 46, 222) };
  // lying figures are lifted a little (xf) so the back rests on the mat instead of sinking into it
  const LIFT = d => ({ from: [0, 0, 0], to: [0, -d, 0], up: [0, -1, 0], fwd: [1, 0, 0] });
  A['glute-bridge'] = { mus: { glutes: 1, hams: .5 }, grip: FLAT(1.9), xf: LIFT(2.6), all: { foot: 10.5, knee: 11, hand: 25, elbow: 23.5, handD: [0, 3.4], elbowD: [0, 2.8], footD: [0, 1.3] }, st: P => mat(P, 26, 176) };
  A['incline-pushup'] = {
    mus: { chest: 1, triceps: .5, delts: .35 }, grip: FLAT(2.5),
    all: { hand: 25, foot: 6.5, knee: 7.5 },
    poses: [{ elbow: 24 }, { elbow: 35 }],
    st: P => [P.box([207, 130.2, 0], [34, 8, 118], 3, P.col.pad), P.box([207, 134.8, 0], [26, 1.6, 108], .6, P.col.frame2), both(g => [rt(P, [207, 136, g * 44], [207, FL, g * 44], 4.4, 5.4), rt(P, [190, FL, g * 44], [224, FL, g * 44], 4, 5.6),
      P.box([189.4, FL, g * 44], [3.4, 4.8, 6.6], 1.3, P.col.rubber), P.box([224.6, FL, g * 44], [3.4, 4.8, 6.6], 1.3, P.col.rubber)]), rt(P, [207, 139, -44], [207, 139, 44], 4.4, 5.4)],
  };
  A['pushup'] = { mus: { chest: 1, triceps: .5, delts: .35 }, grip: FLAT(4.8), all: { hand: 25, foot: 6.5, knee: 7.5 }, poses: [{ elbow: 24 }, { elbow: 35 }], st: P => mat(P, 62, 226) };
  A['dead-bug'] = { mus: { abs: 1 }, plant: false, xf: LIFT(2.7), all: { foot: 9, knee: 9.5 }, st: P => mat(P, 14, 200) };
  A['bird-dog'] = { mus: { lowback: 1, glutes: .7, abs: .4 }, grip: (J, x) => J['hand' + x][1] > 160 ? FLAT(4.3) : { pn: DOWN }, all: { hand: 17, elbow: 18, foot: 9, knee: 9 }, st: P => mat(P, 24, 206) };

  /* ================= barbell ================= */
  const hook = (P, x, y, z, dir) => [P.box([x + dir * 1.5, y + 1, z], [9, 9, 7.4], .8, P.col.frame2), P.box([x + dir * 6.5, y + 2.6, z], [5.6, 1.6, 6], .5, P.col.rubber), P.box([x + dir * 9.6, y - .6, z], [1.6, 8, 6], .6, P.col.frame2)];
  A['barbell-squat'] = {
    mus: { quads: 1, glutes: .8, lowback: .3 }, grip: { ax: AX.z, pn: FWD, r: 1.3 },
    all: { hand: 32, handD: [-5.4, 0], foot: 17, toeOut: 28 },
    poses: [{ knee: 16, elbow: 31 }, { knee: 20, elbow: 31 }, { knee: 25, elbow: 31 }],
    st: P => [both(g => [P.slab([156, FL - 2, g * 52], [156, 14, g * 52], 5.6, 5.6, .9, P.col.rack, { tp: [4.2, 1, 0, 0] }), P.slab([190, FL - 2, g * 52], [190, 14, g * 52], 5.6, 5.6, .9, P.col.rack, { tp: [4.2, 1, 0, 0] }),
      rt(P, [132, FL, g * 52], [198, FL, g * 52], 4.4, 6), P.box([131, FL, g * 52], [3.4, 5, 6.8], 1.3, P.col.rubber), rt(P, [156, 16, g * 52], [190, 16, g * 52], 4.4, 5.6),
      hook(P, 156, 60, g * 52, -1), rt(P, [162, 118, g * 52], [134, 118, g * 52], 3.6, 4.6, P.col.frame2), P.box([159, 118, g * 52], [9, 7, 7.4], .8, P.col.frame2), P.slab([160, 115.7, g * 52], [135, 115.7, g * 52], 1, 4, .4, P.col.rubber, { ns: 1 }),
      P.cap([190, 96, g * 55], [190, 96, g * 68], 2.1, P.col.chrome), P.disc([190, 96, g * 58.4], [0, 0, 1], 16, 3, P.col.weight, { bevel: 1, tp: [.9, .9, .92, .7] }), P.disc([190, 96, g * 61.6], [0, 0, 1], 12, 2.6, P.col.weight, { bevel: 1, tp: [.9, .9, .92, .7] })]),
    rt(P, [156, 16, -52], [156, 16, 52], 4.4, 5.6), rt(P, [190, 16, -52], [190, 16, 52], 4.4, 5.6), rt(P, [194, FL, -52], [194, FL, 52], 4.4, 6), P.cap([173, 13.6, -34], [173, 13.6, 34], 1.5, P.col.chrome)],
    dyn: (P, J) => barAt(P, J, 22),
  };
  A['bench-press'] = {
    mus: { chest: 1, triceps: .5, delts: .35 }, grip: { ax: AX.z, pn: FWD, r: 1.3 },
    all: { hand: 31, foot: 18, knee: 15, toeOut: 16 },
    poses: [{ elbow: 27 }, { elbow: 41, handD: [0, -3.2], elbowD: [-2, -6] }],
    st: P => [bench(P, 52, 140, 140.6, 0, 27, [64, 128]), both(g => [P.slab([62, FL - 2, g * 47], [62, 50, g * 47], 5.4, 5.4, .9, P.col.rack, { tp: [4.2, 1, 0, 0] }), rt(P, [48, FL, g * 47], [84, FL, g * 47], 4.4, 6),
      P.box([47, FL, g * 47], [3.4, 5, 6.8], 1.3, P.col.rubber), P.box([85, FL, g * 47], [3.4, 5, 6.8], 1.3, P.col.rubber), hook(P, 62, 84.6, g * 47, 1)]), rt(P, [62, FL, -47], [62, FL, 47], 4.4, 6), rt(P, [62, 146, -47], [62, 146, 47], 4, 5)],
    dyn: (P, J) => barAt(P, J, 22),
  };
  A['deadlift'] = {
    mus: { hams: 1, glutes: 1, lowback: .7 }, grip: { ax: AX.z, pn: BACK, r: 1.3 },
    all: { hand: 21.5, elbow: 20.5, foot: 9.5, knee: 10.5, toeOut: 12 },
    poses: [{}, {}, { handD: [2.6, 0] }],
    st: P => both(g => P.slab([104, 171.5, g * 68], [158, 171.5, g * 68], 1.4, 34, .6, P.col.rubber, { ns: 1, ro: .9 })),
    dyn: (P, J) => barAt(P, J, 22),
  };
  A['overhead-press'] = {
    mus: { delts: 1, triceps: .5 }, grip: { ax: AX.z, pn: FWD, r: 1.3 }, zoom: .93,
    all: { hand: 25, foot: 11, knee: 11, toeOut: 12 },
    poses: [{ elbow: 27 }, { elbow: [125, 51, 43] }, { elbow: 24 }],
    dyn: (P, J) => barAt(P, J, 13),
  };

  window.ANIMS3D = Object.assign(window.ANIMS3D || {}, A);
})();
