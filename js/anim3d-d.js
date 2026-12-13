// 3D data for the exercise viewer, set D (machines & accessories added in js/exercises2.js / js/anim-d.js). Same format as
// js/anim3d.js (see its header and dev/ANIM_SPEC.md "3D"). The four exercises that are drawn from the front / from behind in 2D
// (pec-deck, rear-delt-machine, hip-abduction, hip-adduction) get their own side-view pose timeline here (`anim`), because the
// 3D figure always faces +x and the camera can orbit; ab-crunch, hip-thrust, smith-squat and back-extension refine their poses.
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
  const AX = { z: [0, 0, 1], x: [1, 0, 0], y: [0, 1, 0] }, MED = [0, 0, -1], FWD = [1, 0, 0], BACK = [-1, 0, 0], DOWN = [0, 1, 0];
  const FLAT = (d, dir) => ({ flat: 1, pn: DOWN, dir: dir || FWD, d });
  const seatBase = (P, xs, y, x0, x1, xf) => [P.cap([xs, y, 0], [xs, y + 10, 0], 1.8, P.col.chrome), rt(P, [xs, y + 8, 0], [xs, FL, 0], 5, 6.4), knob(P, [xs + 3.6, y + 12, 0], 1.5, 'Seat height'),
    rt(P, [x0, FL - 14, 0], [x1, FL - 14, 0], 4.4, 6.4), rt(P, [x1, FL - 14, 0], [x1, FL, 0], 4.4, 6.4), footZ(P, xf == null ? x1 : xf, 17)];
  const hook = (P, x, y, z, dir) => [P.box([x + dir * 1.5, y + 1, z], [9, 9, 7.4], .8, P.col.frame2), P.box([x + dir * 6.5, y + 2.6, z], [5.6, 1.6, 6], .5, P.col.rubber), P.box([x + dir * 9.6, y - .6, z], [1.6, 8, 6], .6, P.col.frame2)];

  const mat = (P, x0, x1, wd) => [P.slab([x0, 171.6, 0], [x1, 171.6, 0], 1.5, wd || 66, .7, P.col.mat, { ns: 1 })];
  // re-position finished items: turn them by `yaw` degrees about the vertical axis through x = px, then shift them by dz
  // (yaw 90 turns a machine built along +x so that it stands on the athlete's far side and faces +z)
  const place = (items, px, yaw, dz) => {
    const c = Math.cos(yaw * R), q = Math.sin(yaw * R), pw = px - 130;
    return items.flat(3).filter(Boolean).map(it => {
      const M = new Float32Array(it.M);
      for (let k = 0; k < 16; k += 4) { const t = k === 12, x = M[k] - (t ? pw : 0), z = M[k + 2]; M[k] = x * c + z * q + (t ? pw : 0); M[k + 2] = -x * q + z * c + (t ? dz : 0); }
      return Object.assign({}, it, { M });
    });
  };
  // adjustable cable column: weight-stack tower at tx..tx+30 and, in front of it, an upright with a height-adjustable pulley
  // carriage. pul = [x, y] of the carriage pulley (the cable leaves it toward -x). High settings feed the pulley straight from the top.
  const colStack = (P, tx) => stack(P, tx + 4, 166, 22, 9, 3, 17);
  const column = (P, tx, pul) => {
    const xu = pul[0] + 7, cx = tx + 15, hi = pul[1] < 30;
    return [tower(P, tx, tx + 30, 8), colStack(P, tx).st, railX(P, xu - 5, tx + 2), footZ(P, xu - 2, 16),
      P.slab([xu, FL - 2, 0], [xu, 9, 0], 5.6, 5.6, .9, P.col.rack, { tp: [4.2, 1, 0, 0] }), rt(P, [xu - 3, 8, 0], [tx, 8, 0], 4.6, 6.4),
      P.box([xu, pul[1], 0], [8.6, 13, 8.6], 1.4, P.col.frame2), knob(P, [xu, pul[1] + 2, 5.6], 1.7, 'Pulley height'), both(g => P.box([pul[0] + 1.6, pul[1], g * 2.1], [9, 6.4, .8], .3, P.col.frame2)), pulley(P, [pul[0], pul[1], 0], 3.4),
      hi ? cable(P, [cx, 12.8, 0], [pul[0], pul[1] - 3.4, 0])
        : [pulley(P, [pul[0], 16.6, 0], 3.4), both(g => P.box([pul[0], 13.4, g * 2.1], [5, 8.4, .8], .3, P.col.frame2)), cable(P, [cx, 12.8, 0], [pul[0], 13.2, 0]), cable(P, [pul[0] + 3.4, 16.6, 0], [pul[0] + 3.4, pul[1], 0])]];
  };
  // point where the cable leaves the carriage pulley (underneath it) toward target t
  const exit = (pul, t) => { const d = P_unit([t[0] - pul[0], t[1] - pul[1]]), g = d[0] > 0 ? -1 : 1; return [pul[0] - d[1] * 3.4 * g, pul[1] + d[0] * 3.4 * g, 0]; };
  const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], (a[2] || 0) - (b[2] || 0));

  /* ---------- helpers ---------- */
  const cos = Math.cos, sin = Math.sin;
  const mad = (p, d, k) => [p[0] + d[0] * k, p[1] + d[1] * k, (p[2] || 0) + (d[2] || 0) * k];
  const lerp = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, (a[2] || 0) + ((b[2] || 0) - (a[2] || 0)) * t];
  const pol = (o, a, l) => [o[0] + l * cos(a * R), o[1] + l * sin(a * R)];
  // torso frame for torso angle t (deg, -90 = upright): u = hip->neck, f = the way the chest faces
  const frame = t => { const u = [cos(t * R), sin(t * R)]; return { u, f: [-u[1], u[0]] }; };
  const at = (o, u, a, f, b, z) => [o[0] + u[0] * a + f[0] * b, o[1] + u[1] * a + f[1] * b, z || 0];
  const xy = p => [p[0], p[1]];
  function ik2(a, b, l1, l2, side) {
    const dx = b[0] - a[0], dy = b[1] - a[1], d = Math.min(Math.max(Math.hypot(dx, dy), Math.abs(l1 - l2) + .01), l1 + l2 - .01);
    const ang = Math.atan2(dy, dx) + side * Math.acos((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d));
    return [a[0] + l1 * cos(ang), a[1] + l1 * sin(ang)];
  }
  // side-view pose for a 3D-only timeline (same conventions as js/anim-d.js)
  function pose(o) {
    const p = { hip: xy(o.hip) };
    p.neck = o.neck ? xy(o.neck) : pol(p.hip, o.ta, 46);
    p.head = pol(p.neck, o.ta + (o.ht || 0), 16);
    p.foot = xy(o.foot); p.knee = o.knee ? xy(o.knee) : ik2(p.hip, p.foot, 35, 33, -1);
    p.hand = xy(o.hand); p.elbow = o.elbow ? xy(o.elbow) : ik2(p.neck, p.hand, 27, 25, 1);
    if (o.handB) { p.handB = xy(o.handB); p.elbowB = o.elbowB ? xy(o.elbowB) : ik2(p.neck, p.handB, 27, 25, 1); }
    if (o.toe) p.toe = o.toe;
    return p;
  }
  // cue texts / holds come from the 2D animation (map[i] = index of the 2D pose whose cue pose i shows)
  function cued(id, poses, map) {
    const src = ((window.ANIMS || {})[id] || {}).poses || [];
    poses.forEach((p, i) => { const s = src[map ? map[i] : i] || {}; if (s.cue) p.cue = s.cue; if (s.hold && (i === 0 || i === poses.length - 1)) p.hold = s.hold; if (s.focus) p.focus = s.focus; });
    return poses;
  }
  const A = {};

  /* ================= pec deck / reverse pec deck ================= */
  // Overhead-pivot fly machine: two arms hang from bearings above the shoulders and swing in a horizontal arc.
  // rev = you sit facing the weight stack with the chest on a pad (rear delts).
  const flyMachine = rev => {
    const id = rev ? 'rear-delt-machine' : 'pec-deck';
    const H = [100, 133], ta = rev ? -86 : -93, N = pol(H, ta, 46), { u, f } = frame(ta);
    const PX = N[0] + 1.5, PZ = 20, RAD = 48, PY = 27, hy = N[1] + (rev ? 2 : 4);
    const phis = rev ? [101, 78, 54, 30, 8] : [6, 32, 58, 84, 109];
    const hp = a => [PX + RAD * sin(a * R), hy, PZ + RAD * cos(a * R)];
    const elb = a => { const h = hp(a), d = [h[0] - N[0], h[2] - 18], l = Math.hypot(d[0], d[1]); return [(N[0] + h[0]) / 2 - d[1] / l * 8, (N[1] + hy) / 2 + 3, (18 + h[2]) / 2 + d[0] / l * 8]; };
    const phi = h => Math.atan2(h[0] - PX, Math.abs(h[2]) - PZ);
    const tx = rev ? 186 : 22, stk = P => stack(P, tx + 4, 166, 22, 8, 3, 30), lz = rev ? 14 : 12;
    return {
      mus: rev ? { delts: 1, midback: .6, traps: .3 } : { chest: 1, delts: .35 },
      anim: { poses: cued(id, phis.map(a => pose({ hip: H, ta, ht: rev ? -4 : 0, foot: [137, 166], hand: hp(a), elbow: elb(a) })), [0, 1, 1, 2, 2]) },
      all: { foot: lz, knee: lz }, poses: phis.map(a => ({ hand: hp(a), elbow: elb(a) })),
      grip: (J, x) => { const a = phi(J['hand' + x]); return { ax: AX.y, pn: [cos(a), 0, -sin(a)], r: 2 }; },
      st(P) {
        const it = [tower(P, tx, tx + 30, 14), stack(P, tx + 4, 166, 22, 8, 3, 30, [rev ? -1 : 1, 16]).st, rt(P, [rev ? tx : tx + 30, 14, 0], [PX + (rev ? -3 : 3), 14, 0], 4.6, 6.4), rt(P, [PX, 14, -PZ - 5], [PX, 14, PZ + 5], 4.6, 6.4),
          both(g => [P.disc([PX, 20, g * PZ], AX.y, 5.4, 7, P.col.frame2, { bevel: 1.2 }), P.cap([PX, 22, g * PZ], [PX, PY, g * PZ], 1.7, P.col.chrome)])];
        if (rev) it.push(railX(P, 84, 190), footZ(P, 86, 17), P.cap([100, 148, 0], [100, 158, 0], 1.8, P.col.chrome), rt(P, [100, 156, 0], [100, FL, 0], 5, 6.4), knob(P, [96.4, 160, 0], 1.5, 'Seat height'),
          seatPad(P, 84, 117, 140.5, 28), P.slab(at(H, u, 19, f, 15.4), at(H, u, 42, f, 15.4), 7, 19, 3, P.col.pad), P.slab(at(H, u, 22, f, 19.3), at(H, u, 39, f, 19.3), 1.5, 12, .6, P.col.frame2),
          rt(P, at(H, u, 30, f, 21.6), [at(H, u, 30, f, 21.6)[0] + 3, FL, 0], 4.4, 6));
        else it.push(railX(P, 16, 150), seatBase(P, 100, 148, 52, 122), seatPad(P, 85, 121, 140.5), backPad(P, at(H, u, -1, f, -14.7), at(H, u, 60, f, -14.7), 26),
          rt(P, [80, 82, 0], [80, 150, 0], 4.4, 6.4), rt(P, [52, 120, 0], [80, 120, 0], 4, 6));
        return it;
      },
      dyn(P, J) {
        const o = stk(P).dyn(Math.abs(phi(J.hand) / R - phis[0]) * .22);
        for (const k of ['hand', 'handB']) {
          const h = J[k], g = h[2] < 0 ? -1 : 1;
          o.push(rt(P, [PX, PY, g * PZ], [h[0], PY, h[2]], 3.6, 4.8, P.col.frame, { hint: [0, 1, 0] }), P.disc([PX, PY, g * PZ], AX.y, 4.4, 5.6, P.col.frame2, { bevel: 1 }),
            tube(P, [h[0], PY, h[2]], off(h, [0, -8]), 1.9), grip(P, off(h, [0, -7.2]), off(h, [0, 7.2]), 2.1), P.disc(off(h, [0, 8]), AX.y, 2.7, 1.2, P.col.frame2, { bevel: .4 }));
        }
        return o;
      },
    };
  };
  A['pec-deck'] = flyMachine(false);
  A['rear-delt-machine'] = flyMachine(true);

  /* ================= hip abduction / adduction ================= */
  // Each leg sits in a swing arm (knee pad + footrest) that turns about a vertical axis under the hip joint.
  const hipMachine = out => {
    const id = out ? 'hip-abduction' : 'hip-adduction';
    const H = [96, 126], ta = -100, N = pol(H, ta, 46), { u, f } = frame(ta), HWD = 7.8, AY = 21;
    const al = out ? [8, 22, 36] : [32, 20, 7.5], KD = [34.8, -3.5], FD = [40.6, 28.9], HG = [H[0] + 3, H[1] + 4, 26], sg = out ? 1 : -1;
    // point of a leg unit swung out by a deg: d = [forward, down] from the hip joint, o = extra offset to the outside
    const lp = (a, d, o) => [H[0] + d[0] * cos(a * R) - (o || 0) * sin(a * R), H[1] + d[1], HWD + d[0] * sin(a * R) + (o || 0) * cos(a * R)];
    const ang = (J, x) => Math.atan2(Math.abs(J['knee' + x][2]) - HWD, J['knee' + x][0] - H[0]) / R;
    const stk = P => stack(P, 26, 166, 22, 8, 3, 62);
    return {
      mus: out ? { glutes: 1 } : { adductors: 1 }, grip: { ax: AX.x, pn: DOWN, r: 1.8 },
      anim: { poses: cued(id, al.map(() => pose({ hip: H, ta, foot: [H[0] + FD[0], H[1] + FD[1]], knee: [H[0] + KD[0], H[1] + KD[1]], hand: HG })) ) },
      all: { hand: HG, elbow: [N[0] - 8, (N[1] + HG[1]) / 2, 27] }, poses: al.map(a => ({ knee: lp(a, KD), foot: lp(a, FD), toeOut: a })),
      st: P => [tower(P, 22, 52, 56), stack(P, 26, 166, 22, 8, 3, 62, [1, 128]).st, railX(P, 20, 120), footZ(P, 120, 22), rt(P, [H[0] + 2, H[1] + 15, 0], [H[0] + 2, FL, 0], 5, 6.4), rt(P, [52, 130, 0], [H[0] - 15, 130, 0], 4, 6),
        seatPad(P, H[0] - 17, H[0] + 20, H[1] + 7.6, 34), backPad(P, at(H, u, -2, f, -14.7), at(H, u, 52, f, -14.7), 30), rt(P, at(H, u, 2, f, -20.5), at(H, u, 44, f, -20.5), 4.2, 6),
        rt(P, [H[0], H[1] + AY - 4, -13], [H[0], H[1] + AY - 4, 13], 4, 6, P.col.frame2),
        both(g => [P.disc([H[0], H[1] + AY, g * HWD], AX.y, 5.2, 5.4, P.col.frame2, { bevel: 1 }), grip(P, [HG[0] - 7, HG[1], g * 26], [HG[0] + 7, HG[1], g * 26], 1.8),
          tube(P, [HG[0] - 7, HG[1], g * 26], [HG[0] - 12, HG[1] + 7, g * 21], 1.5, P.col.frame2), tube(P, [HG[0] - 12, HG[1] + 7, g * 21], [HG[0] - 12, H[1] + 14, g * 13], 1.5, P.col.frame2)])],
      dyn(P, J) {
        const o = stk(P).dyn(Math.abs(ang(J, '') - al[0]) * .4);
        for (const [x, g] of [['', 1], ['B', -1]]) {
          const a = ang(J, x), m = p => [p[0], p[1], g * p[2]], d = [cos(a * R), 0, g * sin(a * R)], n = [-sin(a * R), 0, g * cos(a * R)], ft = J['foot' + x];
          const A1 = m(lp(a, [30, AY])), B = m(lp(a, [28, AY], sg * 9.8)), C = m(lp(a, [28, KD[1] * .8], sg * 9.8)), fy = [0, 7.5, 0], G = m(lp(a, [30, FD[1] + 9.4]));
          o.push(rt(P, [H[0], H[1] + AY, g * HWD], A1, 3.6, 5), tube(P, A1, B, 1.8, P.col.frame2), tube(P, B, off(C, [0, 4]), 1.8, P.col.frame2),
            P.slab(mad(C, d, -7.5), mad(C, d, 7.5), 12.5, 5.4, 2.4, P.col.pad, { hint: n }), P.slab(mad(off(C, [0, 0]), n, sg * 3), mad(off(C, [0, 0]), n, sg * 3.1), 9, 11, .6, P.col.frame2, { hint: d }),
            P.slab(off(mad(ft, d, -5), fy), off(mad(ft, d, 13.5), fy), 2.2, 11.5, .8, P.col.tread, { hint: n }),
            tube(P, A1, G, 1.9), tube(P, G, off(mad(ft, d, 12), [0, 9.4]), 1.9));
        }
        return o;
      },
    };
  };
  A['hip-abduction'] = hipMachine(true);
  A['hip-adduction'] = hipMachine(false);

  /* ================= seated cable row ================= */
  A['cable-row'] = (() => {
    const stk = P => stack(P, 206, 166, 22, 8, 3, 40), PU = [186, 121], s = [.371, -.928], n = [.928, .371]; // foot direction (toes up) / sole normal
    return {
      mus: { midback: 1, lats: .7, biceps: .4 }, grip: { ax: [.25, 1, 0], pn: MED, r: 1.7 }, plant: false,
      all: { hand: 6, foot: 10.5, knee: 11.5 }, poses: [{ elbow: 15 }, { elbow: 20 }, { elbow: 22.5 }],
      st(P, c) {
        const F = c.J[0].foot, pc = (k, b) => [F[0] + n[0] * (b || 7.5) + s[0] * k, F[1] + n[1] * (b || 7.5) + s[1] * k];
        return [tower(P, 202, 232, 34), stack(P, 206, 166, 22, 8, 3, 40, [-1, PU[1] + 4.4]).st, cable(P, [PU[0], PU[1] + 4.2, 0], [206, PU[1] + 4.4, 0]), railX(P, 58, 234), footZ(P, 62, 20),
          P.slab([56, 156.1, 0], [116, 156.1, 0], 7, 30, 2.8, P.col.pad), P.slab([60, 160, 0], [112, 160, 0], 1.5, 22, .6, P.col.frame2), rt(P, [62, 162, 0], [110, 162, 0], 4, 5.4), rt(P, [66, 162, 0], [66, FL, 0]), rt(P, [106, 162, 0], [106, FL, 0]),
          both(g => [P.slab(v(pc(-8), g * 10.5), v(pc(19), g * 10.5), 2.4, 13.5, .9, P.col.tread), tube(P, v(pc(3, 9), g * 10.5), [176, 160, g * 10.5], 1.8)]),
          rt(P, [176, 160, -14], [176, 160, 14], 4, 5), rt(P, [176, 160, 0], [176, FL, 0]),
          rt(P, [191, FL, 0], [191, PU[1] - 9, 0], 4.4, 6), P.box([188.5, PU[1], 0], [3, 12, 5], 1, P.col.frame2), pulley(P, v(PU), 4.2)];
      },
      dyn(P, J, c) {
        const d = d2(J, c.J[0], 'hand'), m = mid(J.hand, J.handB), ap = [m[0] + 13, m[1] + .6, 0], o = stk(P).dyn(Math.abs(d[0]) * .6);
        for (const k of ['hand', 'handB']) { const h = J[k], a = off(h, [-1.75, -7]), b = off(h, [1.75, 7]); o.push(grip(P, a, b, 1.7), tube(P, a, ap, 1.1, P.col.chrome), tube(P, b, ap, 1.1, P.col.chrome)); }
        o.push(P.disc(ap, AX.z, 1.9, 2.6, P.col.steel, { bevel: .5 }), cable(P, ap, [PU[0] - 3.4, PU[1] - 2.4, 0]));
        return o;
      },
    };
  })();

  /* ================= calf raises ================= */
  A['seated-calf-raise'] = (() => {
    const PV = [188, 150], SY = 152.2, K = [[126.9, 119.1], [126.2, 114.8], [125.4, 111.7]];
    const pad = J => { const k = mid(J.knee, J.kneeB); return [k[0] - 8, k[1] - 9.3]; };
    return {
      mus: { calves: 1 }, footY: SY, grip: FLAT(2.1),
      all: { foot: 9, knee: 9, elbow: 22 }, poses: K.map((k, i) => ({ hand: [k[0] - 9, k[1] - 9.3 - 6.8, 11.5], footD: [[-1.4, 0], [0, 0], [2.5, 0]][i] })),
      st: P => [railX(P, 62, 194), footZ(P, 66, 20), footZ(P, 190, 26), P.slab([75, 133.1, 0], [107, 133.1, 0], 7, 30, 2.8, P.col.pad), P.slab([79, 137, 0], [103, 137, 0], 1.5, 22, .6, P.col.frame2),
        rt(P, [91, 138, 0], [91, FL, 0], 5, 6.4), P.slab([144.6, SY + 1.4, 0], [161, SY + 1.4, 0], 2.8, 46, 1.3, P.col.tread), rt(P, [153, SY + 4, -18], [153, SY + 4, 18], 3.4, 5),
        both(g => [rt(P, [153, SY + 4, g * 18], [153, FL, g * 18], 4, 5), rt(P, [PV[0], FL, g * 23], [PV[0], PV[1] - 2, g * 23], 4.4, 5.6), P.disc([PV[0], PV[1], g * 23], AX.z, 4.8, 6.4, P.col.frame2, { bevel: 1 })]),
        P.cap([PV[0], PV[1], -24], [PV[0], PV[1], 24], 1.5, P.col.chrome), tube(P, [150, 166, 27], [139, 130, 27], 1.5, P.col.frame2), knob(P, [138.6, 128.6, 27], 1.9, 'Safety lever')],
      dyn(P, J) {
        const p = pad(J), o = [P.slab([p[0] - 7.5, p[1], 0], [p[0] + 7.5, p[1], 0], 7, 38, 3, P.col.pad), P.slab([p[0] - 5, p[1] - 3.9, 0], [p[0] + 5, p[1] - 3.9, 0], 1.4, 31, .5, P.col.frame2),
          P.cap([p[0] + 3, p[1] - 3.6, -23], [p[0] + 3, p[1] - 3.6, 23], 1.7, P.col.frame2)];
        for (const g of [1, -1]) {
          const a = [p[0] + 3, p[1] - 3.6, g * 23], w = lerp(a, [PV[0], PV[1], g * 23], .42);
          o.push(rt(P, a, [PV[0], PV[1], g * 23], 3.6, 4.6), P.cap([w[0], w[1] - 3, g * 24], [w[0], w[1] - 3, g * 38], 1.9, P.col.chrome),
            P.disc([w[0], w[1] - 3, g * 29], AX.z, 13, 3.4, P.col.weight, { bevel: 1, tp: [.9, .9, .92, .7] }), P.disc([w[0], w[1] - 3, g * 32.6], AX.z, 9.5, 2.6, P.col.weight, { bevel: 1, tp: [.9, .9, .92, .5] }),
            P.disc([w[0], w[1] - 3, g * 35.6], AX.z, 3.2, 2.2, P.col.chrome, { bevel: .6 }));
        }
        return o;
      },
    };
  })();
  A['standing-calf-raise'] = (() => {
    const SY = 152.2, RH = [127, 69, 29], N = [[103.6, 36], [104.2, 31.7], [108, 26.2]];
    return {
      mus: { calves: 1 }, footY: SY, grip: { ax: AX.x, pn: DOWN, r: 1.9 }, gripB: {},
      all: { foot: 8.5, knee: 8.5, toeOut: 4 },
      poses: N.map((n, i) => ({ footD: [[-1, 0], [0, 0], [3.7, 0]][i], hand: RH, elbow: [n[0] + 10, n[1] + 25, 31], handB: [n[0] + 3, n[1] + 50.5, 22.5], elbowB: [n[0] - 4, n[1] + 26, 23.5] })),
      st: P => [P.slab([110, SY + 1, 0], [172, SY + 1, 0], 2, 52, .9, P.col.tread), P.box([141, (SY + 2 + 172) / 2, 0], [59, 170 - SY, 48], 2.4, P.col.plastic), both(g => P.box([141, 170.6, g * 22], [62, 3, 5], 1.2, P.col.rubber)),
        P.cap([114, RH[1], RH[2]], [168, RH[1], RH[2]], 1.9, P.col.chrome), grip(P, [117, RH[1], RH[2]], [139, RH[1], RH[2]], 2.1),
        [126, 162].map(x => [rt(P, [x, RH[1] + 2, RH[2]], [x, FL, RH[2]], 4, 4), P.box([x, 170.8, RH[2]], [15, 2.4, 15], .9, P.col.frame2)]),
        P.sph([113.6, RH[1], RH[2]], 2.3, P.col.rubber), P.sph([168.4, RH[1], RH[2]], 2.3, P.col.rubber)],
    };
  })();

  /* ================= assisted pull-up ================= */
  A['assisted-pullup'] = (() => {
    const stk = P => stack(P, 176, 166, 22, 8, 3, 16), HB = [136, 18, 26];
    return {
      mus: { lats: 1, biceps: .5, midback: .4 }, grip: { ax: AX.z, pn: FWD, r: 1.6 }, plant: false,
      all: { hand: HB, knee: 9, foot: 9 }, poses: [{ elbow: [131, 44, 26] }, { elbow: [129, 58, 44] }, { elbow: [129, 62, 42] }],
      st: P => [tower(P, 172, 202, 8), stk(P).st, pulley(P, [167.2, 19, 0], 3.2), cable(P, [187, 11.8, 0], [167.2, 15.8, 0]), rt(P, [172, 19, 0], [168, 19, 0], 3, 4, P.col.frame2), both(g => [railX(P, 96, 204, g * 31), P.cap([136, 18, g * 14], [136, 18, g * 41], 1.6, P.col.chrome), P.cap([136, 18, g * 41], [136, 25, g * 50], 1.6, P.col.chrome),
        grip(P, [136, 18, g * 17], [136, 18, g * 34.5], 1.9), grip(P, [136, 19.2, g * 42.5], [136, 24.6, g * 49.5], 1.9), rt(P, [172, 10, g * 13], [139, 11, g * 37.8], 4, 5), tube(P, [139, 11, g * 37.8], [136, 18, g * 37.8], 1.8),
        P.slab([99, 141, g * 34], [121, 141, g * 34], 2.4, 13, .9, P.col.tread), rt(P, [110, 143, g * 33], [110, FL, g * 31], 4, 5), P.cap([164, 54, g * 9], [164, 167, g * 9], 1.2, P.col.chrome)]),
        rt(P, [98, FL, -31], [98, FL, 31], 4, 6), rt(P, [164, 54, -11], [164, 54, 11], 3.4, 4.6, P.col.frame2), rt(P, [164, 54, 0], [172, 54, 0], 3.4, 4.6, P.col.frame2)],
      dyn(P, J) {
        const y = (J.knee[1] + J.kneeB[1]) / 2 + 5.3 + 3.6;
        return [stk(P).dyn((J.neck[1] - 29) * .8), P.slab([97, y, 0], [133, y, 0], 7.2, 42, 3, P.col.pad), P.slab([101, y + 4, 0], [129, y + 4, 0], 1.5, 34, .6, P.col.frame2),
          rt(P, [116, y + 6.8, 0], [164, y + 6.8, 0], 4.4, 6), P.box([164, y + 4.8, 0], [7, 14, 24], 1.6, P.col.frame2), cable(P, [164, 19, 0], [164, y - 2, 0])];
      },
    };
  })();

  /* ================= hack squat ================= */
  A['hack-squat'] = (() => {
    const ta = -128, { u, f } = frame(ta), bk = [-f[0], -f[1]], AK = [158, 150], sd = [.894, -.447], sn = [.447, .894];
    const L = (o, a, b, z) => [o[0] + u[0] * a + bk[0] * b, o[1] + u[1] * a + bk[1] * b, z || 0];
    const NK = [[86.7, 62.6], [96.6, 75.2], [106.4, 87.8]], KZ = [14, 17, 20];
    return {
      mus: { quads: 1, glutes: .7 }, grip: { ax: [f[0], f[1], 0], pn: MED, r: 1.8 }, plant: false,
      all: { foot: 13, toeOut: 12 }, poses: NK.map((n, i) => ({ knee: KZ[i], hand: L(n, 3, -12, 27), elbow: L(n, -21, -9, 29) })),
      st(P) {
        const r0 = L(AK, 2, 27), r1 = L(AK, 128, 27), rm = L(AK, 70, 27), pc = (k, b) => [AK[0] + sn[0] * (b || 7.6) + sd[0] * k, AK[1] + sn[1] * (b || 7.6) + sd[1] * k];
        return [both(g => [railX(P, 58, 196, g * 24), rt(P, v(r0, g * 24), v(r1, g * 24), 4.4, 5.6), P.cap(v(L(r0, 3, -3), g * 24), v(L(r1, -3, -3), g * 24), 1, P.col.chrome),
          rt(P, v(r1, g * 24), [r1[0], FL, g * 24], 4.4, 5.6), rt(P, v(rm, g * 24), [rm[0], FL, g * 24], 4.4, 5.6), P.box(v(L(r0, 5, -3.4), g * 24), [5, 5, 7], 1.4, P.col.rubber),
          rt(P, v(pc(19, 10), g * 22), [pc(19, 10)[0] + 3, FL, g * 22], 4, 5), rt(P, v(pc(-5, 10), g * 22), [pc(-5, 10)[0], FL, g * 22], 4, 5)]),
          footZ(P, 60, 30), footZ(P, 194, 30), rt(P, [r1[0], r1[1] + 3, -24], [r1[0], r1[1] + 3, 24], 4.4, 5.6),
          P.slab(v(pc(-10)), v(pc(24)), 2.6, 58, 1, P.col.tread), P.slab(v(pc(-9, 9.6)), v(pc(23, 9.6)), 2, 52, .8, P.col.frame2)];
      },
      dyn(P, J) {
        const h = J.hip, n = J.neck, o = [P.slab(L(h, -7, 14.5), L(h, 46, 14.5), 8, 30, 3.2, P.col.pad), P.slab(L(h, -3, 18.9), L(h, 42, 18.9), 1.6, 23, .6, P.col.frame2),
          P.slab(L(h, 51, 14), L(h, 63, 14), 6.5, 19, 2.8, P.col.pad), rt(P, L(h, -9, 22.6, -24), L(h, -9, 22.6, 24), 3.6, 4.6, P.col.frame2), rt(P, L(h, 54, 22.6, -24), L(h, 54, 22.6, 24), 3.6, 4.6, P.col.frame2),
          rt(P, L(h, -9, 21.5), L(h, 60, 21.5), 3, 6, P.col.frame2)];
        for (const g of [1, -1]) o.push(rt(P, L(h, -12, 22.6, g * 24), L(h, 57, 22.6, g * 24), 3.6, 4.6, P.col.frame2),
          P.disc(L(h, -8, 24.6, g * 27.6), AX.z, 3.2, 2.4, P.col.rubber, { bevel: .7 }), P.disc(L(h, 53, 24.6, g * 27.6), AX.z, 3.2, 2.4, P.col.rubber, { bevel: .7 }),
          P.slab(L(n, 10.3, 9, g * 14.5), L(n, 10.3, -9.5, g * 14.5), 7, 11.5, 3, P.col.pad), tube(P, L(n, 12.5, 6, g * 15), L(n, 10, 21, g * 19), 1.8, P.col.frame2),
          grip(P, L(n, 3, -7.5, g * 27), L(n, 3, -16.5, g * 27), 1.9), tube(P, L(n, 3, -7.5, g * 27), L(n, 6, 4, g * 29), 1.5, P.col.frame2), tube(P, L(n, 6, 4, g * 29), L(n, 8, 21.5, g * 25), 1.5, P.col.frame2),
          P.cap(L(h, 30, 22.6, g * 26), L(h, 30, 22.6, g * 43), 1.9, P.col.chrome), P.disc(L(h, 30, 22.6, g * 32), AX.z, 15, 4, P.col.weight, { bevel: 1.2, tp: [.71, 1, .24, .9] }),
          P.disc(L(h, 30, 22.6, g * 36.2), AX.z, 10, 2.8, P.col.weight, { bevel: 1, tp: [.9, .9, .92, .6] }), P.disc(L(h, 30, 22.6, g * 39.4), AX.z, 3.2, 2.2, P.col.chrome, { bevel: .6 }));
        return o;
      },
    };
  })();

  /* ================= smith machine squat ================= */
  A['smith-squat'] = (() => {
    const BX = 111, BY = [57, 77, 95], TA = [-88, -76, -66], FT = [126, 166], Z = 56, HZ = 30;
    const neck = i => { const { u, f } = frame(TA[i]); return at([BX, BY[i]], u, 4.5, f, 11); };
    const mk = i => { const { u, f } = frame(TA[i]), n = neck(i); return pose({ hip: pol(n, TA[i] + 180, 46), neck: n, ta: TA[i], ht: i ? -8 : 0, foot: FT, hand: [BX, BY[i]], elbow: at(n, u, -21, f, -7) }); };
    return {
      mus: { quads: 1, glutes: .8 }, grip: { ax: AX.z, pn: FWD, r: 1.3 },
      anim: { poses: cued('smith-squat', [0, 1, 2].map(mk)) },
      all: { foot: [FT[0], FT[1], 17], toeOut: 26 },
      poses: [0, 1, 2].map(i => { const { u, f } = frame(TA[i]); return { knee: [16, 20, 24][i], hand: [BX, BY[i], HZ], elbow: at(neck(i), u, -22, f, -8, 33) }; }),
      st: P => {
        const pegs = []; for (let y = 38; y <= 134; y += 12) pegs.push(y);
        return [both(g => [rt(P, [82, FL, g * (Z + 4)], [150, FL, g * (Z + 4)], 4.4, 6), P.box([81, FL, g * (Z + 4)], [3.4, 5, 6.8], 1.3, P.col.rubber), P.box([151, FL, g * (Z + 4)], [3.4, 5, 6.8], 1.3, P.col.rubber),
          P.slab([98, FL - 2, g * (Z + 4)], [98, 12, g * (Z + 4)], 5.6, 5.6, .9, P.col.rack, { tp: [4.2, 1, 0, 0] }), P.cap([BX, 15, g * Z], [BX, FL - 4, g * Z], 1.5, P.col.chrome),
          rt(P, [96, 13, g * (Z + 2)], [BX + 5, 13, g * (Z + 2)], 4.4, 8), P.box([BX, FL - 4.5, g * (Z + 2)], [9, 5, 9], 1, P.col.frame2),
          pegs.map(y => P.cap([98, y, g * (Z + 1)], [98, y, g * (Z - 8)], .95, P.col.chrome)),
          P.box([BX, BY[2] + 11, g * Z], [8, 6, 8], 1.2, P.col.frame2), P.box([BX, BY[2] + 7.6, g * Z], [7, 1.2, 7], .5, P.col.rubber), knob(P, [BX + 5, BY[2] + 11, g * Z], 1.5, 'Safety stop'),
          rt(P, [98, 20, g * (Z + 4)], [126, 13, g * (Z + 4)], 3.4, 4.6)]),
        rt(P, [98, 13, -Z - 5], [98, 13, Z + 5], 4.4, 5.6), rt(P, [124, 13, -Z - 5], [124, 13, Z + 5], 4.4, 5.6), rt(P, [84, FL, -Z - 4], [84, FL, Z + 4], 4.4, 6)];
      },
      dyn(P, J) {
        const y = (J.hand[1] + J.handB[1]) / 2;
        return [barbell(P, [BX, y, 0], 14, 97), both(g => [P.box([BX, y, g * Z], [8.5, 11, 7], 1.8, P.col.frame2),
          P.slab([BX, y, g * (Z - 5.6)], [BX - 8.5, y - 8.5, g * (Z - 5.6)], 3.6, 1.8, .7, P.col.frame2), P.slab([BX - 8.5, y - 8.5, g * (Z - 5.6)], [BX - 10.6, y - 5.6, g * (Z - 5.6)], 2.6, 1.8, .7, P.col.frame2)])];
      },
    };
  })();

  /* ================= machine preacher curl ================= */
  A['preacher-curl'] = (() => {
    const stk = P => stack(P, 176, 166, 22, 8, 3, 50), NK = [104.5, 91], d = [cos(52 * R), sin(52 * R)], nd = [-d[1], d[0]], LZ = 33;
    // NK = the 3D shoulder joint (it sits a little below / ahead of the 2D neck point); the elbow EL is one upper-arm length down the
    // pad from it and stays there: the hands are placed on a circle around it so the upper arm rests on the pad for the whole curl
    const EL = [NK[0] + d[0] * 27, NK[1] + d[1] * 27], hd = a => [EL[0] + 25 * cos(a * R), EL[1] + 25 * sin(a * R), 12], ps = a => ({ hand: hd(a), elbow: [EL[0], EL[1], 15.5] });
    const pp = (s, b, z) => [NK[0] + d[0] * s + nd[0] * b, NK[1] + d[1] * s + nd[1] * b, z || 0]; // s along the upper arm from the shoulder, b below it
    return {
      mus: { biceps: 1 }, grip: { ax: AX.z, pn: 'flex', r: 1.5 },
      all: { foot: 12, knee: 12.5 }, poses: [ps(40), ps(-10), ps(-68)], lin: ['elbow', 'elbowB'],
      st: P => [tower(P, 172, 202, 44), stack(P, 176, 166, 22, 8, 3, 50, [-1, 165]).st, railX(P, 74, 204), footZ(P, 78, 18), seatPad(P, 76, 109, 139.5, 30), P.cap([92, 147, 0], [92, 157, 0], 1.8, P.col.chrome), rt(P, [92, 155, 0], [92, FL, 0], 5, 6.4), knob(P, [88.4, 159, 0], 1.5),
        P.slab(pp(19, 7.7), pp(38.5, 7.7), 6.4, 58, 2.8, P.col.pad), P.slab(pp(21.5, 12), pp(36, 12), 1.5, 50, .6, P.col.frame2), rt(P, pp(30, 13), [119, 150, 0], 4.4, 5.4), rt(P, [119, 148, 0], [119, FL, 0], 4.4, 5.4),
        both(g => [rt(P, [EL[0] + 1, EL[1] + 2, g * LZ], [EL[0] + 7, FL, g * LZ], 4, 5), P.disc(v(EL, g * LZ), AX.z, 5, 5.6, P.col.frame2, { bevel: 1 }), P.disc(v(EL, g * (LZ + 3)), AX.z, 2, 1.2, P.col.acc, { bevel: .4 }),
          P.box([EL[0] + 7.5, FL, g * LZ], [16, 4.4, 6], 1.3, P.col.frame)]), rt(P, [EL[0] + 7, 160, -LZ], [EL[0] + 7, 160, LZ], 4, 5)],
      dyn(P, J, c) {
        const h = mid(J.hand, J.handB), o = stk(P).dyn(Math.max(0, c.J[0].hand[1] - J.hand[1]) * .5), e = P_unit([h[0] - EL[0], h[1] - EL[1]]);
        o.push(P.cap([h[0], h[1], -LZ], [h[0], h[1], LZ], 1.4, P.col.chrome), both(g => [grip(P, [h[0], h[1], g * 5], [h[0], h[1], g * 20], 1.7),
          rt(P, [EL[0] - e[0] * 9, EL[1] - e[1] * 9, g * LZ], [h[0], h[1], g * LZ], 3, 3.8, P.col.frame2), P.disc([EL[0] - e[0] * 10, EL[1] - e[1] * 10, g * LZ], AX.z, 3.4, 4.6, P.col.frame2, { bevel: .8 })]));
        return o;
      },
    };
  })();
  function P_unit(a) { const l = Math.hypot(a[0], a[1]) || 1; return [a[0] / l, a[1] / l]; }

  /* ================= 45° back extension ================= */
  A['back-extension'] = (() => {
    const AK = [70, 148], HP = pol(AK, -45, 67), TA = [-45, -23, 0, 21, 42], s = [cos(45 * R), -sin(45 * R)], fl = [sin(45 * R), cos(45 * R)];
    const LL = (a, b, z) => [AK[0] + s[0] * a + fl[0] * b, AK[1] + s[1] * a + fl[1] * b, z || 0]; // a up along the legs from the ankle, b toward the front of the legs
    const arms = t => { const { u, f } = frame(t), n = pol(HP, t, 46); return { hand: at(n, u, -7, f, 12.8, -8), elbow: at(n, u, -24, f, 10, 17.5), handB: at(n, u, -12.5, f, 15.6, -8.5), elbowB: at(n, u, -27, f, 11, 18) }; };
    return {
      mus: { lowback: 1, glutes: .8, hams: .5 }, plant: false,
      grip: (J, x) => { const w = P_unit([J.neck[0] - J.hip[0], J.neck[1] - J.hip[1]]); return { flat: 1, pn: [w[1], -w[0], 0], dir: [w[0] * .55, w[1] * .55, -.83], d: 1.4, curl: .25 }; },
      anim: { poses: cued('back-extension', TA.map(t => { const a = arms(t); return pose({ hip: HP, ta: t, ht: 8, foot: AK, knee: pol(AK, -45, 33), toe: [5.6, 9.9], hand: a.hand, elbow: a.elbow, handB: a.handB, elbowB: a.elbowB }); }), [0, 1, 1, 2, 2]) },
      all: { foot: 9, knee: 9 }, poses: TA.map(arms),
      st: P => [railX(P, 54, 160), footZ(P, 58, 22), footZ(P, 156, 22), P.slab(LL(39, 13.9), LL(56, 13.9), 7.6, 42, 3.2, P.col.pad), P.slab(LL(41.5, 18.2), LL(53.5, 18.2), 1.5, 34, .6, P.col.frame2),
        P.slab(LL(-7.5, -7), LL(-7.5, 19), 2.4, 44, .9, P.col.tread), roller(P, LL(5, -8.3), 15), both(g => tube(P, LL(5, -8.3, g * 19.6), LL(-8, 4, g * 19.6), 1.7, P.col.frame2)),
        rt(P, LL(-9.4, 6), LL(53, 19.4), 4.6, 6.4), rt(P, LL(-9.4, 4), [LL(-9.4, 4)[0] - 2, FL, 0], 4.4, 6), rt(P, LL(50, 20), [136, FL, 0], 4.6, 6.4), knob(P, [126, 138, 3.8], 1.6, 'Pad height'),
        P.cap(LL(-9.4, 3, -20), LL(-9.4, 3, 20), 1.7, P.col.frame2)],
    };
  })();

  /* ================= ab crunch machine ================= */
  A['ab-crunch-machine'] = (() => {
    const stk = P => stack(P, 22, 166, 22, 8, 3, 46), H = [98, 132], FT = [136, 163], TA = [-97, -86, -75], BND = [0, 3.5, 6.8], DL = [0, 14, 28], PV = [95, 121], LZ = 29, HZ = 22;
    const f0 = frame(TA[0]), n0 = pol(H, TA[0], 46), h0 = at(n0, f0.u, 5, f0.f, 11);
    const rot = (p, a) => { const dx = p[0] - PV[0], dy = p[1] - PV[1]; return [PV[0] + dx * cos(a * R) - dy * sin(a * R), PV[1] + dx * sin(a * R) + dy * cos(a * R)]; };
    const dl = J => (Math.atan2(J.hand[1] - PV[1], J.hand[0] - PV[0]) - Math.atan2(h0[1] - PV[1], h0[0] - PV[0])) / R;
    const gax = a => [cos((a - 7) * R), sin((a - 7) * R), 0];
    const arms = i => { const { u, f } = frame(TA[i]), n = pol(H, TA[i], 46), h = rot(h0, DL[i]); return { hand: [h[0], h[1], HZ], elbow: at(n, u, -17, f, 17, 24) }; };
    return {
      mus: { abs: 1 }, spine: J => { const i = Math.min(Math.floor(J.t), BND.length - 2), e = J.t - i; return BND[i] + (BND[i + 1] - BND[i]) * e; },
      grip: J => ({ ax: gax(dl(J)), pn: MED, r: 1.8 }),
      anim: { poses: cued('ab-crunch-machine', [0, 1, 2].map(i => { const a = arms(i); return pose({ hip: H, ta: TA[i], ht: 6 + i * 17, foot: FT, toe: [11, 2], hand: a.hand, elbow: a.elbow }); })) },
      all: { foot: 10, knee: 11 }, poses: [0, 1, 2].map(arms),
      st: P => [tower(P, 18, 48, 40), stack(P, 22, 166, 22, 8, 3, 46, [1, 122]).st, railX(P, 16, 152), seatBase(P, 99, 147.5, 48, 151), seatPad(P, 83, 119, 139.6, 30), backPad(P, at(H, f0.u, -1, f0.f, -14.7), at(H, f0.u, 33, f0.f, -14.7), 27),
        rt(P, [80, 100, 0], [81, 150, 0], 4.4, 6.4), rt(P, [48, 124, 0], [80.5, 124, 0], 4, 6), roller(P, [144.8, 156.4], 15), tube(P, [146, 156.4, 0], [151, 158, 0], 1.7, P.col.frame2),
        rt(P, [PV[0] - 3, PV[1] + 22, -LZ], [PV[0] - 3, PV[1] + 22, LZ], 4, 5),
        both(g => [rt(P, [PV[0] - 1, PV[1], g * LZ], [PV[0] - 3, PV[1] + 22, g * LZ], 4, 5), P.disc(v(PV, g * LZ), AX.z, 5, 5.6, P.col.frame2, { bevel: 1 }), P.disc(v(PV, g * (LZ + 3)), AX.z, 2, 1.2, P.col.acc, { bevel: .4 })])],
      dyn(P, J) {
        const a = dl(J), ax = gax(a), q = rot([h0[0] - 15, h0[1] + 3], a), o = stk(P).dyn(Math.abs(a) * .5);
        for (const k of ['hand', 'handB']) {
          const h = J[k], g = h[2] < 0 ? -1 : 1, Q = [q[0], q[1], g * LZ];
          o.push(rt(P, v(PV, g * LZ), Q, 3.6, 4.6), tube(P, Q, mad(h, ax, -6.5), 1.8), grip(P, mad(h, ax, -6), mad(h, ax, 6), 2), P.disc(mad(h, ax, 6.6), ax, 2.6, 1.2, P.col.frame2, { bevel: .4 }));
        }
        o.push(P.cap([q[0], q[1], -LZ], [q[0], q[1], LZ], 1.8, P.col.frame));
        return o;
      },
    };
  })();

  /* ================= hip thrust (shoulders on a bench, dumbbell on the hips) ================= */
  A['hip-thrust'] = (() => {
    const C = [92, 136], FT = [160.3, 166], TH = [40, 20, 0], DW = 9, DF = 16; // dumbbell: DW up the trunk from the hip joint (in the hip crease, clear of the thighs), DF above the spine line // C = bench edge the upper back pivots on, TH = torso angle below horizontal
    const geo = th => { const u = [-cos(th * R), -sin(th * R)], f = [-u[1], u[0]], n = at(C, u, 12, f, 10.4), h = at(n, u, -46, f, 0), db = at(h, u, DW, f, DF); return { u, f, n, h, db }; };
    const arms = th => { const g = geo(th); return { hand: at(g.db, g.u, 0, g.f, 8.8, 11.6), elbow: at(g.n, g.u, -24, g.f, 13, 32) }; };
    return {
      mus: { glutes: 1, hams: .5 },
      grip: (J, x) => { const w = P_unit([J.neck[0] - J.hip[0], J.neck[1] - J.hip[1]]); return { flat: 1, pn: [w[1], -w[0], 0], dir: [-w[0] * .5, -w[1] * .5, -.86], d: 1.9, curl: .3 }; },
      anim: { poses: cued('hip-thrust', TH.map(th => { const g = geo(th), a = arms(th); return pose({ hip: g.h, neck: g.n, ta: Math.atan2(g.u[1], g.u[0]) / R, ht: 27, foot: FT, hand: a.hand, elbow: a.elbow }); })) },
      all: { foot: 10.5, knee: 11.5, toeOut: 6 }, poses: TH.map(arms),
      st: P => [P.box([78, 139.3, 0], [28, 6.6, 104], 2.6, P.col.pad), P.box([78, 143.4, 0], [21, 1.4, 96], .5, P.col.frame2), rt(P, [78, 146.4, -42], [78, 146.4, 42], 4.6, 5.4),
        both(g => [rt(P, [78, 146.4, g * 40], [78, FL, g * 40], 4.4, 5.4), rt(P, [63, FL, g * 40], [93, FL, g * 40], 4, 5.6), P.box([62.4, FL, g * 40], [3.4, 4.8, 6.6], 1.3, P.col.rubber), P.box([93.6, FL, g * 40], [3.4, 4.8, 6.6], 1.3, P.col.rubber)])],
      dyn(P, J) {
        const w = P_unit([J.neck[0] - J.hip[0], J.neck[1] - J.hip[1]]), f = [-w[1], w[0]];
        return dumbbell(P, at(J.hip, w, DW, f, DF), AX.z, 1.3);
      },
    };
  })();

  /* ================= incline dumbbell press ================= */
  A['incline-db-press'] = (() => {
    const H = [140, 131], ta = -140, { u, f } = frame(ta), N = pol(H, ta, 46), bk = [-f[0], -f[1]];
    const L = (a, b) => [H[0] + u[0] * a + bk[0] * b, H[1] + u[1] * a + bk[1] * b];
    const e0 = at(N, u, -17, f, -5.5, 38), e1 = at(N, u, -10, f, 7, 42), sp = L(34, 17.6);
    return {
      mus: { chest: 1, delts: .5, triceps: .45 }, grip: { ax: AX.z, pn: FWD },
      all: { foot: 17, knee: 14, toeOut: 14 },
      poses: [{ elbow: e0, hand: [e0[0] + .5, e0[1] - 25, 37] }, { elbow: e1, hand: [e1[0] - .5, e1[1] - 24.8, 39] }, { elbow: [N[0] + 1, N[1] - 26, 25], hand: [N[0] + 1.5, N[1] - 51, 17] }],
      st: P => [backPad(P, L(-1, 13.8), L(68, 13.8), 27, 7), rt(P, v(L(2, 19)), v(L(60, 19)), 4, 5.4), P.slab([H[0] - 6, H[1] + 11.3, 0], [H[0] + 24, H[1] + 10.3, 0], 7, 27, 3, P.col.pad),
        P.slab([H[0] - 2, H[1] + 15.2, 0], [H[0] + 20, H[1] + 14.4, 0], 1.4, 19, .5, P.col.frame2), rt(P, [102, FL, 0], [176, FL, 0], 4.4, 5.6), footZ(P, 104, 19), footZ(P, 174, 15),
        rt(P, [H[0] + 9, H[1] + 15, 0], [H[0] + 9, FL, 0], 4.4, 5.4), rt(P, v(sp), [sp[0] + 4, FL, 0], 4.4, 5.4), rt(P, v(L(4, 19)), [H[0] + 9, H[1] + 22, 0], 4, 5.4),
        knob(P, [sp[0] + 5.5, sp[1] + 14, 3.4], 1.6, 'Bench angle'), both(g => P.disc([100, 168.6, g * 14], AX.z, 3, 2.6, P.col.rubber, { bevel: .8 }))],
      dyn: (P, J) => dbs(P, J, [0, 0, 1]),
    };
  })();

  /* ================= set E: cable column, dumbbell and bodyweight accessories ================= */
  A['cable-face-pull'] = (() => {
    const PU = [170, 42], TX = 182, NX = 80, RL = 26, HP = [80, 99], NK = [80, 53]; // RL = length of one rope end (join -> hand)
    const join = J => {
      const m = mid(J.hand, J.handB), hz = Math.abs(J.hand[2] - J.handB[2]) / 2, d = Math.sqrt(Math.max(4, RL * RL - hz * hz)), w = P_unit([PU[0] - m[0], PU[1] - m[1]]);
      return [m[0] + w[0] * d, m[1] + w[1] * d, 0];
    };
    return {
      mus: { delts: 1, midback: .7, traps: .5 },
      grip: J => { const j = join(J), h = J.hand; return { ax: [j[0] - h[0], j[1] - h[1], -Math.abs(h[2])], pn: DOWN, r: 1.5 }; },
      // the 2D drawing foreshortens the arms, so the 3D figure gets its own plain side-view timeline; elbows stay above the shoulders
      anim: { poses: cued('cable-face-pull', [pose({ hip: HP, ta: -90, foot: [82, 166], hand: pol(NK, Math.atan2(PU[1] - NK[1], PU[0] - NK[0]) / R, 51.4) }),
        pose({ hip: HP, ta: -90, foot: [82, 166], hand: [107, 47] }), pose({ hip: HP, ta: -90, foot: [82, 166], hand: pol(pol(NK, 192, 27), -12, 25), elbow: pol(NK, 192, 27) })]) },
      lin: ['hand', 'handB', 'elbow', 'elbowB'],
      all: { foot: 9.5, knee: 10, toeOut: 8 },
      poses: [{ hand: 6.5, elbow: 15, handD: [-2.5, 0] }, { hand: [110, 46, 13], elbow: [97, 54, 35] }, { hand: [NX + 8, 43, 22], elbow: [NX - 6, 50, 42] }],
      st: P => column(P, TX, PU),
      dyn(P, J, c) {
        const j = join(J), o = colStack(P, TX).dyn(Math.max(0, dist(j, PU) - dist(join(c.J[0]), PU)) * .6);
        for (const k of ['hand', 'handB']) {
          const h = J[k], w = P.unit(P.sub(h, j)), e = mad(h, w, 5.5);
          o.push(P.cap(j, e, 1.35, P.col.grip), P.sph(mad(e, w, 1.2), 2.4, P.col.rubber));
        }
        o.push(P.disc(j, AX.z, 2, 2.6, P.col.steel, { bevel: .6 }), cable(P, j, exit(PU, j)));
        return o;
      },
    };
  })();

  A['straight-arm-pulldown'] = (() => {
    const PU = [168, 18], TX = 180;
    return {
      mus: { lats: 1, triceps: .4, abs: .3 }, grip: { ax: AX.z, pn: [-.6, .8, 0], r: 1.4 },
      all: { foot: 10, knee: 10.5, toeOut: 8, hand: 15.5, elbow: 18 },
      st: P => column(P, TX, PU),
      dyn(P, J, c) {
        const m = mid(J.hand, J.handB), w = P_unit([PU[0] - m[0], PU[1] - m[1]]), top = [m[0] + w[0] * 6, m[1] + w[1] * 6, 0], m0 = mid(c.J[0].hand, c.J[0].handB);
        const o = colStack(P, TX).dyn(Math.max(0, dist(m, PU) - dist(m0, PU)) * .5);
        o.push(P.cap([m[0], m[1], -25], [m[0], m[1], 25], 1.35, P.col.chrome), both(g => [grip(P, [m[0], m[1], g * 8], [m[0], m[1], g * 23], 1.7), P.disc([m[0], m[1], g * 25.4], AX.z, 2.3, 1, P.col.frame2, { bevel: .4 })]),
          P.cap(v(m), top, 1, P.col.chrome), P.disc(v(m), AX.z, 2.2, 2.6, P.col.steel, { bevel: .6 }), cable(P, top, exit(PU, m)));
        return o;
      },
    };
  })();

  // Pallof press: you stand side-on, so the column is turned to stand on the far (left) side with its pulley at chest height
  A['pallof-press'] = (() => {
    const PX = 121, PY = 67, ZC = -74, TX = PX + 12, EX = [PX, PY, ZC + 3.4];
    const put = it => place(it, PX, 90, ZC), ring = J => { const m = mid(J.hand, J.handB); return [m[0], m[1], -7.5]; };
    return {
      // both hands on one D-handle: the near hand wraps the grip, the far hand clasps over the near hand's fingers (a wider wrap
      // about the same axis), so the two hands no longer pass through each other
      mus: { obliques: 1, abs: .6, glutes: .3 }, grip: { ax: AX.y, pn: MED, r: 1.6 }, gripB: { ax: AX.y, pn: MED, r: 4.5 },
      // the 2D drawing is a front view; the 3D figure keeps a side-view timeline
      anim: { poses: cued('pallof-press', [pose({ hip: [110, 100], ta: -90, foot: [112, 166], hand: [121, 69] }), pose({ hip: [110, 100], ta: -90, foot: [112, 166], hand: [160.5, 67] })]) },
      all: { foot: 16, knee: 15.5, toeOut: 8, hand: 0 },
      poses: [{ elbow: [112, 80, 21.5] }, { elbow: 13 }],
      st: P => put(column(P, TX, [PX, PY])),
      dyn(P, J, c) {
        const m = mid(J.hand, J.handB), a = ring(J), o = put(colStack(P, TX).dyn(Math.max(0, dist(a, EX) - dist(ring(c.J[0]), EX)) * .9));
        o.push(grip(P, [m[0], m[1] - 6.2, 0], [m[0], m[1] + 6.2, 0], 1.7), tube(P, [m[0], m[1] - 6.6, 0], a, 1, P.col.chrome), tube(P, [m[0], m[1] + 6.6, 0], a, 1, P.col.chrome),
          P.disc(a, AX.x, 1.9, 2.4, P.col.steel, { bevel: .5 }), cable(P, a, EX));
        return o;
      },
    };
  })();

  A['chest-supported-row'] = (() => {
    const H = [100, 118], ta = -40, { u, f } = frame(ta), PO = 12.6; // PO = pad centre line, in front of the spine
    const L = (a, b, z) => at(H, u, a, f, b, z);
    return {
      mus: { midback: 1, lats: .7, delts: .35, biceps: .35 }, grip: { ax: AX.x, pn: MED },
      all: { foot: 10, knee: 10.5, toeOut: 4 },
      poses: [{ hand: 19.5, elbow: 18.5 }, { hand: 22, elbow: 23 }, { hand: 23.5, elbow: 24 }],
      st: P => [P.slab(L(7, PO), L(44, PO), 7, 24, 3, P.col.pad), P.slab(L(10, PO + 3.9), L(41, PO + 3.9), 1.5, 17, .6, P.col.frame2), rt(P, L(8, PO + 6.4), L(42, PO + 6.4), 4, 5.4),
        rt(P, L(10, PO + 6.4), [L(10, PO + 6.4)[0], FL, 0], 4.4, 5.4), rt(P, L(34, PO + 6.4), [L(34, PO + 6.4)[0] + 5, FL, 0], 4.4, 5.4), knob(P, [L(34, PO + 6.4)[0] + 3, 140, 3.4], 1.6, 'Seat height'),
        railX(P, 112, 152), footZ(P, 114, 18), footZ(P, 150, 18)],
      dyn: (P, J) => dbs(P, J, [1, 0, 0]),
    };
  })();

  A['farmers-carry'] = {
    mus: { forearms: 1, traps: .6, abs: .4 }, grip: { ax: AX.x, pn: MED },
    all: { foot: 8, knee: 8.5, hand: 24.5, elbow: 22, toeOut: 5, footD: [0, -.6] },
    scroll: 13, // the planted foot travels 13 back per pose step: the floor (a marked turf lane) slides past at that speed
    dyn: (P, J) => dbs(P, J, [1, 0, 0], 1.15),
  };

  A['brisk-walk'] = { grip: { pn: MED, curl: .55 }, all: { foot: 7.5, knee: 8, hand: 21.5, elbow: 21, toeOut: 5, footD: [0, -.7] }, scroll: 17, lane: 34 };

  A['lying-leg-curl'] = (() => {
    const H = [128, 112], K = pol(H, 170, 35), PT = 121.4, HG = [172, 141, 21], LZ = 18;
    const stk = P => stack(P, 18, 166, 22, 8, 3, 56);
    // roller on the back of the lower legs, just above the heels
    const padOf = J => { const k = mid(J.knee, J.kneeB), ft = mid(J.foot, J.footB), d = P_unit([ft[0] - k[0], ft[1] - k[1]]); return [ft[0] - d[1] * 9.4 - d[0] * 4, ft[1] + d[0] * 9.4 - d[1] * 4]; };
    return {
      mus: { hams: 1, calves: .3 }, plant: false, grip: { ax: AX.z, pn: DOWN, r: 1.8 },
      all: { foot: 8, knee: 8, hand: HG, elbow: [158, 129, 28] },
      st: P => [tower(P, 14, 44, 50), stack(P, 18, 166, 22, 8, 3, 56, [1, 150]).st, railX(P, 12, 182), footZ(P, 116, 20), footZ(P, 170, 20),
        P.slab([124, PT + 3.6, 0], [178, PT + 3.6, 0], 7.2, 28, 3, P.col.pad), P.slab([128, PT + 7.5, 0], [174, PT + 7.5, 0], 1.5, 21, .6, P.col.frame2),
        P.slab([125.5, PT + 4, 0], [101, PT + 8.4, 0], 7.2, 28, 3, P.col.pad), P.slab([122, PT + 8.4, 0], [104, PT + 11.6, 0], 1.5, 21, .6, P.col.frame2),
        rt(P, [103, PT + 14, 0], [177, PT + 10, 0], 4.4, 6), rt(P, [116, PT + 12, 0], [116, FL, 0], 4.4, 6), rt(P, [168, PT + 11, 0], [168, FL, 0], 4.4, 6), rt(P, [44, 150, 0], [116, 150, 0], 4, 6),
        rt(P, [104, PT + 14, -LZ], [104, PT + 14, LZ], 3.6, 4.6, P.col.frame2),
        both(g => [rt(P, [104, PT + 14, g * LZ], [K[0], K[1], g * LZ], 3.6, 4.6, P.col.frame2), P.disc([K[0], K[1], g * LZ], AX.z, 4.8, 5.4, P.col.frame2, { bevel: 1 }), P.disc([K[0], K[1], g * (LZ + 2.9)], AX.z, 2, 1.2, P.col.acc, { bevel: .4 }),
          grip(P, [HG[0], HG[1], g * 15], [HG[0], HG[1], g * 27], 1.9), tube(P, [HG[0], HG[1], g * 15], [168, PT + 14, g * 3], 1.6, P.col.frame2)])],
      dyn(P, J, c) {
        const p = padOf(J), o = stk(P).dyn(dist(p, padOf(c.J[0])) * .32);
        o.push(roller(P, p, 11.5), both(g => rt(P, [K[0], K[1], g * LZ], [p[0], p[1], g * LZ], 3.2, 4.2, P.col.frame2)));
        return o;
      },
    };
  })();

  // Side plank: authored as an upright standing pose (lower arm out to the side, forearm forward), then laid on its side with `xf`
  A['side-plank'] = (() => {
    const FZ = 8.7, EL = 3.5, SH = [130, 56.2, -17], from = [131, 166, 0], DIP = 13.5; // DIP = side bend (deg) at the bottom of the hip raise
    let cb = .94, sb = .33; // body line above the floor: lower shoulder 27 + EL up (elbow under it), outer edge of the lower shoe on the floor
    for (let i = 0; i < 8; i++) { sb = (27 + EL + (17 - FZ) * cb) / (166 - SH[1] + 6.2); cb = Math.sqrt(1 - sb * sb); }
    const elB = [SH[0], SH[1] + 27 * sb, 17 + 27 * cb], hdB = [elB[0] + 25, elB[1], elB[2]];
    const mk = () => pose({ hip: [130, 99], ta: -90, foot: [131, 166], hand: [134, 94], elbow: [124, 76], handB: hdB, elbowB: elB });
    return {
      mus: { obliques: 1, abs: .4, glutes: .4, delts: .3 }, plant: false,
      grip: (J, x) => x ? { flat: 1, pn: [0, sb, cb], dir: FWD, d: 1.9 } : { flat: 1, pn: MED, dir: DOWN, d: 1.6, curl: .35 },
      anim: { poses: cued('side-plank', [mk(), mk(), mk()], [0, 1, 2]) },
      all: { foot: 4.3, knee: 4.6, hand: [134, 94, 17.6], elbow: [123, 76, 31], handB: hdB, elbowB: elB },
      // hip raise: the timeline goes hips low (just off the mat) -> straight line -> hold; the trunk side-bends about the
      // supporting shoulder while the edge of the lower shoe stays on the floor
      xf: { from, to: [64, 172.2 - FZ * cb - 6.2 * sb, 0], up: [cb, -sb, 0], fwd: [0, 0, 1],
        bend: { contact: [131, 172.2, -FZ], ang: J => { const t = Math.min(1, Math.max(0, J.t)); return DIP * (1 - t * t * (3 - 2 * t)); } } },
      st: P => mat(P, 34, 214, 78),
    };
  })();

  A['split-squat'] = {
    mus: { quads: 1, glutes: .8 }, musSide: 1, grip: { ax: AX.x, pn: MED },
    all: { foot: 9, knee: 9.5, hand: 24, elbow: 21.5, toeOut: 4 },
    dyn: (P, J) => dbs(P, J, [1, 0, 0]),
  };

  A['step-up'] = (() => {
    const BY = 146.2; // box top: the 2D ankle on the box is at y 140, the sole 6.2 below it
    return {
      mus: { quads: 1, glutes: .8 }, musSide: 1, grip: { ax: AX.x, pn: MED },
      all: { foot: 8.5, knee: 9, hand: 24, elbow: 21.5, toeOut: 4 },
      poses: [{}, { footDB: [-10, -13] }, { footDB: [0, -3] }], // the trailing foot swings up clear of the front edge of the box
      st: P => [P.box([153, (BY + 2 + 172) / 2, 0], [50, 170 - BY, 54], 2.4, P.col.plastic), P.slab([128.5, BY + 1, 0], [177.5, BY + 1, 0], 2, 56, .9, P.col.tread),
        both(g => P.box([153, 170.6, g * 25], [52, 3, 5], 1.2, P.col.rubber))],
      dyn: (P, J) => dbs(P, J, [1, 0, 0]),
    };
  })();

  window.ANIMS3D = Object.assign(window.ANIMS3D || {}, A);
})();
