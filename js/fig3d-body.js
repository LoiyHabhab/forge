// Procedural human for the 3D exercise viewer (js/fig3d.js).
// The body is a set of swept "tubes": every tube is a planar bone chain (1-3 bones) with anatomical cross-sections
// (4 radii per station: flexion side / extension side / two lateral sides, superellipse exponent, centre offset) that are
// interpolated along each bone, closed with round caps and joined with rings that rotate about the joint, so elbows,
// knees and knuckles bend as one smooth skin without seams. Local ring geometry + normals are built once; per frame only
// the bone frames change (CPU skinning of ~7k vertices, a few hundred microseconds).
// World space here: X forward, Y up, Z = figure's right. Units ~ 1.2 cm (the figure is ~145 units tall).
const PI = Math.PI, D2R = PI / 180;
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const mad = (a, b, k) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = a => Math.hypot(a[0], a[1], a[2]);
const unit = a => { const l = len(a); return l > 1e-9 ? [a[0] / l, a[1] / l, a[2] / l] : [0, 1, 0]; };
const orth = (a, d) => mad(a, d, -dot(a, d));
function orthU(a, d, fb) {
  let o = orth(a, d);
  if (len(o) < 1e-3 && fb) o = orth(fb, d);
  if (len(o) < 1e-3) o = orth([d[1], d[2], d[0]], d);
  return unit(o);
}
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const sm = (a, b, x) => { x = clamp((x - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); };
const gs = (x, s) => Math.exp(-x * x / (s * s));
const hex = h => [parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255];

export const SKIN = hex('#c08a66');
const C = {
  skin: SKIN, shirt: hex('#e6e9ee'), shorts: hex('#27304a'), trim: hex('#161b2b'), sock: hex('#f2f2ef'),
  shoe: hex('#343842'), sole: hex('#f6f6f4'), tread: hex('#23262c'), hair: hex('#2b1d15'), lace: hex('#f4f4f2'),
};
export const BODY_COL = C;
// material ids (vertex attribute): 0 skin, 1 cloth, 2 shoe/rubber, 3 hair
const M_SKIN = 0, M_CLOTH = 1, M_SHOE = 2;

/* ---------- tube builder ---------- */
function keyAt(K, t, out) { // Catmull-Rom over key columns 1..6
  const n = K.length; let i = 0;
  while (i < n - 2 && t > K[i + 1][0]) i++;
  const k1 = K[i], k2 = K[i + 1] || k1, k0 = K[i - 1] || k1, k3 = K[i + 2] || k2, dt = k2[0] - k1[0];
  const u = dt > 0 ? clamp((t - k1[0]) / dt, 0, 1) : 0, u2 = u * u, u3 = u2 * u;
  const h00 = 2 * u3 - 3 * u2 + 1, h10 = u3 - 2 * u2 + u, h01 = -2 * u3 + 3 * u2, h11 = u3 - u2;
  for (let c = 1; c < 7; c++) {
    const m1 = (k2[c] - k0[c]) / ((k2[0] - k0[0]) || 1) * dt, m2 = (k3[c] - k1[c]) / ((k3[0] - k1[0]) || 1) * dt;
    out[c] = h00 * k1[c] + h10 * m1 + h01 * k2[c] + h11 * m2;
  }
  return out;
}
// S: { seg, warp?, nj, bones:[{L, n, keys:[[t, rFlex, rExt, rSide+, rSide-, exp, off]], cap0?, cap1?, brk?:[t]}], bump?(b,t,th), paint(b,t,th,x,y)->[r,g,b,mat,F,S], type }
function tube(S) {
  const seg = S.seg, rings = [], nb = S.bones.length, offs = [], tmp = [], tmp2 = [];
  let acc = 0;
  S.bones.forEach((B, b) => {
    const K = B.keys = B.keys.map(k => [k[0], k[1], k[2] ?? k[1], k[3] ?? k[1], k[4] ?? k[3] ?? k[1], k[5] ?? 2, k[6] ?? 0]);
    const t0 = K[0][0], t1 = K[K.length - 1][0];
    offs.push(acc); acc += B.L;
    if (B.cap0) for (const a of [90, 66, 44, 22]) rings.push({ b, t: t0 - B.cap0 * Math.sin(a * D2R), tk: t0, sc: Math.max(Math.cos(a * D2R), 2e-3), pole: a === 90 ? -1 : 0 });
    let ts = [];
    for (let i = 0; i <= B.n; i++) ts.push(t0 + (t1 - t0) * i / B.n);
    for (const br of B.brk || []) { ts = ts.filter((t, i) => i === 0 || i === ts.length - 1 || Math.abs(t - br) > .4); ts.push(br - .03, br + .03); }
    ts.sort((a, b2) => a - b2);
    for (const t of ts) rings.push({ b, t, tk: t, sc: 1, bk: (B.brk || []).some(x => Math.abs(x - .03 - t) < 1e-6) ? -1 : (B.brk || []).some(x => Math.abs(x + .03 - t) < 1e-6) ? 1 : 0 });
    if (B.cap1) for (const a of [22, 44, 66, 90]) rings.push({ b, t: t1 + B.cap1 * Math.sin(a * D2R), tk: t1, sc: Math.max(Math.cos(a * D2R), 2e-3), pole: a === 90 ? 1 : 0 });
    if (b < nb - 1) for (let k = 1; k <= S.nj; k++) rings.push({ b, t: t1, tk: t1, sc: 1, jf: k / (S.nj + 1) });
  });
  const nr = rings.length, nv = nr * seg;
  const loc = new Float32Array(nv * 5), stat = new Float32Array(nv * 7), meta = new Float32Array(nv * 3);
  const th = []; for (let j = 0; j < seg; j++) { const p = j / seg * 2 * PI; th.push(S.warp ? S.warp(p) : p); }
  rings.forEach((R, i) => {
    R.o = i * seg * 5; R.s = offs[R.b] + (R.jf != null ? S.bones[R.b].L : R.t);
    keyAt(S.bones[R.b].keys, R.tk, tmp);
    if (R.jf != null) { keyAt(S.bones[R.b + 1].keys, 0, tmp2); for (let c = 1; c < 7; c++) tmp[c] += (tmp2[c] - tmp[c]) * R.jf; }
    for (let j = 0; j < seg; j++) {
      const a = th[j] > PI ? th[j] - 2 * PI : th[j], c = Math.cos(a), s = Math.sin(a), e = 2 / tmp[5];
      let x = Math.sign(c) * Math.pow(Math.abs(c), e) * (c >= 0 ? tmp[1] : tmp[2]), y = Math.sign(s) * Math.pow(Math.abs(s), e) * (s >= 0 ? tmp[3] : tmp[4]);
      const l = Math.hypot(x, y) || 1, dr = S.bump ? S.bump(R.b, R.jf != null ? R.tk + R.jf * .01 : R.tk, a) : 0, k = (1 + dr / l) * R.sc;
      x = x * k + tmp[6]; y *= k;
      const v = i * seg + j;
      loc[v * 5] = x; loc[v * 5 + 1] = y;
      const p = S.paint(R.b, R.t, a, x - tmp[6], y);
      stat[v * 7] = p[4] ?? -1; stat[v * 7 + 1] = 0; stat[v * 7 + 2] = p[5] ?? 0; stat[v * 7 + 3] = p[3] || 0; stat[v * 7 + 4] = p[0]; stat[v * 7 + 5] = p[1]; stat[v * 7 + 6] = p[2];
      meta[v * 3] = R.b; meta[v * 3 + 1] = R.t; meta[v * 3 + 2] = a;
    }
  });
  // normals on the straightened tube (x, y, s): each ring uses neighbours on its own bone; joint rings blend the two bone ends
  const own = (i, k) => { const R = rings[k]; return R && R.jf == null && R.b === rings[i].b ? k : i; };
  const nrm = (i, j, o) => {
    const R = rings[i], ia = R.bk === 1 ? i : own(i, i - 1), ib = R.bk === -1 ? i : own(i, i + 1), ds = rings[ib].s - rings[ia].s;
    const jp = (i * seg + (j + 1) % seg) * 5, jm = (i * seg + (j + seg - 1) % seg) * 5, tx = loc[jp] - loc[jm], ty = loc[jp + 1] - loc[jm + 1];
    let nx, ny, nd;
    if (R.pole) { nx = ny = 0; nd = R.pole; }
    else if (Math.abs(ds) < 1e-4) { nx = ty; ny = -tx; nd = 0; }
    else { const a = (ia * seg + j) * 5, b = (ib * seg + j) * 5, sx = loc[b] - loc[a], sy = loc[b + 1] - loc[a + 1]; nx = ty * ds; ny = -tx * ds; nd = tx * sy - ty * sx; }
    const l = Math.hypot(nx, ny, nd) || 1;
    o[0] = nx / l; o[1] = ny / l; o[2] = nd / l; return o;
  };
  const na = [0, 0, 0], nb2 = [0, 0, 0];
  for (let i = 0; i < nr; i++) {
    const R = rings[i];
    let i0 = i, i1 = i;
    if (R.jf != null) { while (rings[i0].jf != null) i0--; while (rings[i1].jf != null) i1++; }
    for (let j = 0; j < seg; j++) {
      const v = (i * seg + j) * 5;
      nrm(i0, j, na);
      if (R.jf != null) { nrm(i1, j, nb2); for (let c = 0; c < 3; c++) na[c] += (nb2[c] - na[c]) * R.jf; const l = Math.hypot(na[0], na[1], na[2]) || 1; na[0] /= l; na[1] /= l; na[2] /= l; }
      loc[v + 2] = na[0]; loc[v + 3] = na[1]; loc[v + 4] = na[2];
    }
  }
  const idx = [];
  for (let i = 0; i < nr - 1; i++) for (let j = 0; j < seg; j++) {
    const a = i * seg + j, b = i * seg + (j + 1) % seg, c = a + seg, d = b + seg;
    idx.push(a, c, b, b, c, d);
  }
  return { seg, nb, rings, loc, stat, meta, idx, nv, type: S.type, L: S.bones.map(B => B.L) };
}
// write world positions + normals of tube T into out (6 floats / vertex) starting at float offset o
function evalTube(T, out, o, pts, h, ts, tw, rs) {
  const F = [], L = T.loc, seg = T.seg;
  for (let b = 0; b < T.nb; b++) { const d = unit(sub(pts[b + 1], pts[b])), e2 = orthU(h, d, [0, 0, 1]); F.push([d, cross(e2, d), e2]); }
  for (const R of T.rings) {
    const fb = F[R.b];
    let d = fb[0], e1 = fb[1], e2 = fb[2], Cx, Cy, Cz;
    if (R.jf == null) {
      const t = R.t * (ts ? ts[R.b] : 1), p = pts[R.b];
      Cx = p[0] + d[0] * t; Cy = p[1] + d[1] * t; Cz = p[2] + d[2] * t;
      if (tw && tw[R.b]) {
        const a = tw[R.b] * sm(0, 1, R.t / T.L[R.b]), ca = Math.cos(a), sa = Math.sin(a);
        const n1 = [e1[0] * ca + e2[0] * sa, e1[1] * ca + e2[1] * sa, e1[2] * ca + e2[2] * sa];
        e2 = [e2[0] * ca - e1[0] * sa, e2[1] * ca - e1[1] * sa, e2[2] * ca - e1[2] * sa]; e1 = n1;
      }
    } else {
      const g = F[R.b + 1], p = pts[R.b + 1], f = R.jf;
      d = unit([fb[0][0] + (g[0][0] - fb[0][0]) * f, fb[0][1] + (g[0][1] - fb[0][1]) * f, fb[0][2] + (g[0][2] - fb[0][2]) * f]);
      e2 = orthU(h, d, fb[2]); e1 = cross(e2, d); Cx = p[0]; Cy = p[1]; Cz = p[2];
    }
    const s = rs ? rs(R) : 1;
    for (let j = 0, k = R.o; j < seg; j++, k += 5) {
      const x = L[k] * s, y = L[k + 1] * s, nx = L[k + 2], ny = L[k + 3], nd = L[k + 4];
      out[o++] = Cx + e1[0] * x + e2[0] * y; out[o++] = Cy + e1[1] * x + e2[1] * y; out[o++] = Cz + e1[2] * x + e2[2] * y;
      out[o++] = e1[0] * nx + e2[0] * ny + d[0] * nd; out[o++] = e1[1] * nx + e2[1] * ny + d[1] * nd; out[o++] = e1[2] * nx + e2[2] * ny + d[2] * nd;
    }
  }
  return o;
}

/* ---------- anatomy ---------- */
const P_SKIN = [C.skin[0], C.skin[1], C.skin[2], M_SKIN], P_SHORT = [...C.shorts, M_CLOTH], P_SHIRT = [...C.shirt, M_CLOTH];
const SHIRT_HEM = 7.5, SHORT_HEM = 16.5, SOCK = 27.2;
// skin over a joint (elbow, knee cap) is a little darker and redder: k = 0..1
const tint = k => [C.skin[0] * (1 - .1 * k), C.skin[1] * (1 - .2 * k), C.skin[2] * (1 - .22 * k)];
function torsoSpec() {
  return {
    type: 'T', seg: 30, nj: 0,
    bones: [{
      L: 46, n: 40, cap0: 4.6, brk: [SHIRT_HEM],
      keys: [ // k above the hip line: front, back, half-width, -, exponent
        [-5, 6.0, 7.6, 8.0, , 2.2], [-1, 7.8, 9.8, 12.6, , 2.4], [3, 9.1, 10.6, 14.0, , 2.5], [9, 9.0, 9.5, 13.2, , 2.5], [16, 8.7, 8.3, 12.2, , 2.5],
        [24, 9.3, 8.8, 13.7, , 2.6], [31, 10.6, 9.9, 15.8, , 2.7], [37, 11.2, 10.4, 17.0, , 2.7], [42, 10.0, 9.8, 16.6, , 2.6],
        [45.5, 8.0, 8.7, 15.4, , 2.4], [47.6, 6.9, 7.8, 13.0, , 2.2], [49.4, 6.0, 6.8, 9.4, , 2.1], [51.2, 5.3, 5.7, 5.9, , 2], [54.5, 5.0, 5.3, 5.2, , 2],
      ],
    }],
    bump(b, t, a) {
      const A = Math.abs(a), back = PI - A;
      let d = 1.25 * gs(A - .55, .42) * gs(t - 36.5, 5.2) - .35 * gs(A, .12) * gs(t - 36, 6)   // pecs + sternum line
        + 2.0 * gs(back - .56, .5) * gs(t + 1.5, 6.5) - .25 * gs(back, .14) * gs(t + 3, 6)        // glutes + cleft
        - .55 * gs(back, .16) * sm(8, 16, t) * (1 - sm(36, 46, t))                               // spine furrow
        + .6 * gs(back - .62, .4) * gs(t - 37, 5)                                                // shoulder blades
        + .5 * gs(back - .5, .45) * gs(t - 46.5, 2.6)                                            // upper traps
        + .28 * gs(A - .3, .16) * (gs(t - 27, 2.2) + gs(t - 21.5, 2.2) + gs(t - 16, 2.2)) - .2 * gs(A, .08) * sm(12, 18, t) * (1 - sm(28, 33, t)); // abs
      if (t > SHIRT_HEM) {
        d = d * .8 + .32 + .45 * (1 - sm(SHIRT_HEM, SHIRT_HEM + 7, t));                           // fitted tank, slightly loose at the hem
        // soft drape folds in the fabric around the waist and flanks (real geometry, so they catch the light); none along the spine,
        // where the back lies on pads, and none across the chest
        const side = 1 - gs(back, .8), low = 1 - sm(24, 33, t);
        d += side * low * (.4 * Math.sin(a * 4 + t * .52) * gs(t - 13.5, 6.5) + .26 * Math.sin(a * 3 - t * .74 + 1.3) * gs(t - 21, 6));
      }
      else d += .25;
      return d;
    },
    paint(b, t, a) {
      if (t < SHIRT_HEM) return [...P_SHORT, -1, 0];
      const A = Math.abs(a), nl = 49.4 - 5.6 * gs(A, .62) - 2.2 * gs(PI - A, .75) - 1.6 * gs(A - 1.75, .42) * 0;
      return [...P_SHIRT, t - nl, 0];
    },
  };
}
const HAIR_KEYS = [[0, 20.9], [35, 20.5], [58, 18.6], [76, 15.2], [96, 13.8], [112, 11.4], [180, 10.3]];
function hairline(A) {
  const d = A / D2R; let i = 0;
  while (i < HAIR_KEYS.length - 2 && d > HAIR_KEYS[i + 1][0]) i++;
  const a = HAIR_KEYS[i], b = HAIR_KEYS[i + 1];
  return a[1] + (b[1] - a[1]) * sm(a[0], b[0], d);
}
function headSpec() {
  return {
    type: 'H', seg: 36, nj: 0, warp: p => p - .42 * Math.sin(p),
    bones: [{
      L: 26, n: 34, cap0: 2, cap1: 3.4,
      keys: [ // t above the neck base: front, back, half-width
        [-2, 5.2, 5.5, 5.4], [4.6, 5.0, 5.4, 5.2], [6.7, 5.7, 5.2, 4.7], [8.0, 7.5, 5.3, 5.0], [10.6, 7.9, 6.2, 5.9], [13.5, 8.0, 7.3, 6.3],
        [16.6, 7.95, 7.8, 6.5], [19.6, 7.6, 7.7, 6.4], [22, 6.4, 6.7, 5.6],
      ],
    }],
    bump(b, t, a) {
      const A = Math.abs(a), F = t - hairline(A);
      return 1.25 * gs(a, .23) * gs(t - 13, 1.7) + .7 * gs(a, .17) * sm(12.4, 14, t) * (1 - sm(15.6, 17.8, t))   // nose
        + .4 * gs(t - 17.2, 1.2) * (1 - sm(.7, 1.15, A)) - .22 * gs(A - .42, .3) * gs(t - 15.3, 1.3)             // brow, eye hollows
        + .3 * gs(A - .55, .35) * gs(t - 12.6, 1.8)                                                              // cheeks
        + sm(-.1, .9, F) * (.75 + .55 * sm(18, 23, t));                                                           // hair volume
    },
    paint(b, t, a) { return [...P_SKIN, t - hairline(Math.abs(a)), t]; },
  };
}
const earSpec = () => ({
  type: 'E', seg: 8, nj: 0,
  bones: [{ L: 4.4, n: 4, cap0: .7, cap1: .8, keys: [[0, .8, 1.3, .55], [1.5, 1.2, 1.9, .6], [3.2, 1.2, 1.9, .6], [4.4, .8, 1.3, .5]] }],
  paint: () => [...P_SKIN, -1, 0],
});
// arm: e1 = flexion side (biceps / inner forearm), e2 = hinge axis (lateral on the right arm, medial on the left)
function armSpec(mir) {
  const k = (t, f, b, lat, med, ex) => mir ? [t, f, b, med, lat, ex] : [t, f, b, lat, med, ex];
  return {
    type: 'A', seg: 16, nj: 5,
    bones: [
      { L: 27, n: 13, cap0: 3.7, keys: [k(0, 5.5, 5.7, 5.7, 5.0), k(5, 5.4, 5.6, 5.9, 4.8), k(10, 4.8, 5.1, 4.9, 4.5), k(15, 5.15, 4.95, 4.4, 4.3), k(21, 4.4, 4.4, 4.0, 3.9), k(27, 3.8, 4.0, 4.1, 4.0)] },
      { L: 20.4, n: 11, cap1: 1.2, keys: [k(0, 3.8, 4.0, 4.1, 4.0), k(4, 4.25, 3.8, 4.45, 4.2), k(9, 3.8, 3.5, 3.9, 3.8), k(15, 2.8, 2.7, 3.1, 3.0), k(20.4, 2.0, 2.0, 2.8, 2.8, 2.4)] },
    ],
    bump: (b, t, a) => b === 0 ? .35 * gs(t - 15, 5) * gs(a, .8) + .3 * gs(t - 13, 6) * gs(PI - Math.abs(a), .9) : 0,
    paint: (b, t, a) => [...tint(gs(PI - Math.abs(a), 1.1) * (b === 0 ? gs(t - 27, 3) : gs(t, 3))), M_SKIN, -1, 0], // elbow
  };
}
// leg: e1 = flexion side (hamstrings / calf), e2 = hinge axis (medial on the right leg)
function legSpec(mir) {
  const k = (t, back, front, med, lat, ex) => mir ? [t, back, front, lat, med, ex] : [t, back, front, med, lat, ex];
  return {
    type: 'L', seg: 18, nj: 6,
    bones: [
      { L: 35, n: 15, cap0: 8, brk: [SHORT_HEM], keys: [k(0, 8.8, 8.5, 7.5, 6.8), k(6, 8.7, 9.1, 7.7, 7.9), k(14, 8.2, 9.0, 7.5, 7.8), k(24, 7.0, 7.7, 6.6, 6.8), k(31, 5.7, 6.2, 5.7, 5.7), k(35, 5.2, 5.4, 5.4, 5.4)] },
      { L: 33, n: 15, brk: [SOCK], cap1: 1.5, keys: [k(0, 5.2, 5.4, 5.4, 5.4), k(5, 5.8, 4.8, 5.3, 5.2), k(10, 6.6, 4.4, 5.6, 5.3), k(18, 5.1, 3.9, 4.4, 4.3), k(26, 3.4, 3.2, 3.15, 3.15), k(31, 2.95, 2.95, 2.9, 2.9), k(33, 3.0, 3.0, 3.15, 3.15)] },
    ],
    bump(b, t, a) {
      const back = Math.abs(a), front = PI - back;
      if (b === 0) return (t < SHORT_HEM ? .5 + .2 * Math.sin(a * 3 + t * .85) * sm(3, 9, t) * (1 - gs(back, .7)) : 0) + .45 * gs(front, .5) * gs(t - 34.6, 2.4) + .3 * gs(front - .5, .4) * gs(t - 27, 5); // shorts: looser, with folds (not under the thigh, which rests on seats)
      return (t > SOCK ? .28 : 0) + .4 * gs(front, .5) * gs(t - .4, 2.4) + .25 * gs(front, .25) * sm(4, 10, t) * (1 - sm(22, 30, t));
    },
    paint: (b, t, a) => b === 0 && t < SHORT_HEM ? [...P_SHORT, -1, 0] : b === 1 && t > SOCK ? [...C.sock, M_CLOTH, -1, 0] : [...tint(gs(PI - Math.abs(a), 1) * (b === 0 ? gs(t - 35, 3.2) : gs(t, 3.2))), M_SKIN, -1, 0], // knee cap
  };
}
// shoe: chain runs along the sole (under the ankle -> ball -> toe tip), e1 = up
const shoeUpper = () => ({
  type: 'S', seg: 14, nj: 2,
  bones: [
    { L: 11, n: 12, cap0: 1.5, keys: [[-5.2, 3.5, 2.2, 2.9, , 2.3, 3.4], [-2.6, 4.7, 2.2, 3.5, , 2.3, 3.4], [.8, 4.6, 2.2, 3.8, , 2.3, 3.4], [4.5, 3.2, 2.2, 4.2, , 2.4, 3.4], [8, 2.0, 2.1, 4.55, , 2.5, 3.3], [11, 1.35, 2.0, 4.6, , 2.5, 3.2]] },
    { L: 6.2, n: 5, cap1: 2.1, keys: [[0, 1.35, 2.0, 4.6, , 2.5, 3.2], [3.4, .95, 1.9, 4.2, , 2.5, 3.0], [6.2, .6, 1.6, 3.1, , 2.4, 2.75]] },
  ],
  paint(b, t, a) {
    const tt = b ? 11 + t : t;
    return [...C.shoe, M_SHOE, (.5 - Math.abs(a)) * 3 - 8 * (1 - sm(.5, 1.6, tt) * (1 - sm(9.2, 10.4, tt))), tt];
  },
});
const shoeSole = () => ({
  type: 'S', seg: 14, nj: 2,
  bones: [
    { L: 11, n: 8, cap0: 1.3, keys: [[-5.7, 1.45, 1.4, 3.15, , 3.6, 1.4], [-2, 1.4, 1.4, 3.8, , 3.6, 1.4], [4, 1.25, 1.25, 4.3, , 3.6, 1.25], [11, 1.1, 1.1, 4.95, , 3.6, 1.1]] },
    { L: 6.4, n: 4, cap1: 2.1, keys: [[0, 1.1, 1.1, 4.95, , 3.6, 1.1], [3.5, 1.0, 1.0, 4.55, , 3.4, 1.1], [6.4, .9, .9, 3.3, , 3, 1.3]] },
  ],
  paint: (b, t, a, x) => x < -.35 ? [...C.tread, M_SHOE, -1, 0] : [...C.sole, M_SHOE, -1, 0],
});
// shoulder bridge (upper trapezius -> deltoid): a short 2-bone tube from beside the base of the neck through the shoulder joint
// and a third of the way down the upper arm. It bends with the arm like any other joint, so a raised arm flows into the top of
// the torso instead of leaving a notch between the arm and the neck. The half next to the neck wears the shirt (armhole seam), the rest is skin.
const DL0 = 9, DL1 = 13;
const deltSpec = () => ({
  type: 'D', seg: 14, nj: 5,
  bones: [
    { L: DL0, n: 4, cap0: 4.2, keys: [[0, 5.5], [4.5, 6.0], [DL0, 6.15]] },
    { L: DL1, n: 7, cap1: 2.4, keys: [[0, 6.15], [3.5, 6.0], [8, 5.2], [DL1, 3.7]] },
  ],
  paint: (b, t) => b === 0 ? [...P_SHIRT, (t - 4.4) * .5, 0] : [...P_SKIN, -1, 0],
});
const palmSpec = () => ({
  type: 'P', seg: 12, nj: 0,
  bones: [{ L: 6.2, n: 5, cap0: .9, cap1: .9, keys: [[0, 1.3, 1.3, 2.75, , 2.5], [2, 1.5, 1.3, 3.5, , 2.6], [4.5, 1.35, 1.2, 3.75, , 2.7], [6.2, 1.05, 1.05, 3.6, , 2.7]] }],
  paint: () => [...P_SKIN, -1, 0],
});
const fingerSpec = (r0, Ls) => ({
  type: 'F', seg: 6, nj: 2,
  bones: Ls.map((L, i) => ({ L, n: 2, cap0: i === 0 ? r0 * .8 : 0, cap1: i === Ls.length - 1 ? r0 * .7 : 0, keys: [[0, r0 * (1 - i * .08)], [L, r0 * (1 - (i + 1) * .08)]] })),
  paint: () => [...P_SKIN, -1, 0],
});
const FL = [2.9, 2.0, 1.7], TL = [3.0, 2.5, 2.1], FOFF = [2.55, .85, -.85, -2.55], FSC = [.96, 1.04, .98, .8];

// working-muscle regions: [tube type, bone, t0, t1, centre angle (deg; 0 = front of torso / flexion side of a limb), half-width (deg)]
const MUS = {
  quads: [['L', 0, 2, 35, 180, 100]], hams: [['L', 0, 5, 34, 0, 85]], glutes: [['T', 0, -10, 10, 180, 95], ['L', 0, -9, 9, 0, 100]], calves: [['L', 1, 1, 21, 0, 95]],
  chest: [['T', 0, 28.5, 44.5, 0, 80]], abs: [['T', 0, 8, 31, 0, 55]], lats: [['T', 0, 18, 43, 122, 52], ['T', 0, 18, 43, -122, 52]], midback: [['T', 0, 27, 48, 180, 78]],
  adductors: [['L', 0, 3, 31, 90, 62, 1], ['L', 0, 3, 31, -90, 62, -1]], lowback: [['T', 0, 7, 26, 180, 58]], delts: [['A', 0, -7, 15.5, 90, 190, 1], ['A', 0, -7, 15.5, -90, 190, -1], ['D', 1, -6, 14, 0, 360]], biceps: [['A', 0, 8, 27, 0, 82]], triceps: [['A', 0, 7, 27, 180, 88]], traps: [['T', 0, 40, 51, 180, 85]],
  obliques: [['T', 0, 7, 27, 80, 44], ['T', 0, 7, 27, -80, 44]], forearms: [['A', 1, 2, 20, 0, 180]],
};

let BODY = null;
export function getBody() {
  if (BODY) return BODY;
  const defs = {
    torso: tube(torsoSpec()), head: tube(headSpec()), ear: tube(earSpec()), armR: tube(armSpec(false)), armL: tube(armSpec(true)),
    legR: tube(legSpec(false)), legL: tube(legSpec(true)), up: tube(shoeUpper()), sole: tube(shoeSole()), palm: tube(palmSpec()),
    fin: tube(fingerSpec(.8, FL)), thumb: tube(fingerSpec(.98, TL)), delt: tube(deltSpec()),
  };
  // instance list; groups are contiguous index ranges drawn with their own secondary colour
  const order = [['torso', 'torso'], ['head', 'head'], ['ear', 'earR'], ['ear', 'earL'],
    ['armR', 'armR', 1], ['armL', 'armL', -1], ['delt', 'deltR', 1], ['delt', 'deltL', -1], ['legR', 'legR', 1], ['legL', 'legL', -1],
    ...[1, -1].flatMap(s => [['palm', 'palm' + s, s], ...[0, 1, 2, 3].map(i => ['fin', 'fin' + s + i, s]), ['thumb', 'thumb' + s, s]]),
    ['up', 'upR'], ['sole', 'soleR'], ['up', 'upL'], ['sole', 'soleL']];
  const inst = {}, groups = { torso: [0, 0], head: [0, 0], limbs: [0, 0], shoes: [0, 0] };
  let nv = 0, ni = 0;
  for (const [d, name, side] of order) {
    const T = defs[d], g = name === 'torso' ? 'torso' : /^(head|ear)/.test(name) ? 'head' : /^(up|sole)/.test(name) ? 'shoes' : 'limbs';
    if (!groups[g][1]) groups[g][0] = ni;
    groups[g][1] += T.idx.length;
    inst[name] = { T, v: nv, side: side || 0 }; nv += T.nv; ni += T.idx.length;
  }
  const stat = new Float32Array(nv * 7), idx = new Uint16Array(ni);
  let io = 0;
  for (const [, name] of order) {
    const I = inst[name];
    stat.set(I.T.stat, I.v * 7);
    for (const k of I.T.idx) idx[io++] = k + I.v;
  }
  return BODY = { inst, nv, stat, idx, groups };
}
// per-vertex glow weights for a set of muscles { name: weight }, side: 0 both, 1 near (right) only, -1 far only
export function glowWeights(mus, side) {
  const B = getBody(), g = new Float32Array(B.nv);
  for (const name in B.inst) {
    const I = B.inst[name], T = I.T;
    if (side && I.side && I.side !== side) continue;
    for (const m in mus || {}) for (const [ty, b, t0, t1, ac, aw, sd] of MUS[m] || []) {
      if (ty !== T.type || (sd && sd !== I.side)) continue;
      const e = (t1 - t0) * .36;
      for (let v = 0; v < T.nv; v++) {
        if (T.meta[v * 3] !== b) continue;
        const t = T.meta[v * 3 + 1];
        let da = Math.abs(T.meta[v * 3 + 2] - ac * D2R); if (da > PI) da = 2 * PI - da;
        const w = sm(t0, t0 + e, t) * (1 - sm(t1 - e, t1, t)) * (aw > 200 ? 1 : sm(aw * D2R, aw * D2R * .3, da)) * mus[m];
        if (w > g[I.v + v]) g[I.v + v] = w;
      }
    }
  }
  return g;
}

/* ---------- posing ---------- */
function hinge(A, B, Cc, pole) {
  const d1 = unit(sub(B, A)), d2 = unit(sub(Cc, B));
  return unit(mad(cross(d1, d2), cross(orthU(pole, d1, [0, 0, 1]), d1), .3));
}
const CA = 11 / Math.hypot(11, 3), SA = 3 / Math.hypot(11, 3);
// J: world-space joints. O: { hands: { '': spec, B: spec }, breath, floorY }. Writes 6 floats / vertex into out.
export function poseBody(J, O, out) {
  const B = getBody(), I = B.inst, ev = (n, pts, h, ts, tw, rs) => evalTube(I[n].T, out, I[n].v * 6, pts, h, ts, tw, rs);
  const u = unit(sub(J.neck, J.hip)), f = [u[1], -u[0], 0], br = O.breath || 0;
  // torso + head
  ev('torso', [J.hip, mad(J.hip, u, 46)], [0, 0, -1], null, null, br ? R => 1 + br * sm(17, 30, R.t) * (1 - sm(43, 50, R.t)) : null);
  if (O.spine) { // rounded (flexed) spine: bow the straight torso backward between hip and neck, rings stay perpendicular to the curve
    const bnd = O.spine, kk = PI / 46, T = I.torso.T;
    for (let i = 0, o = I.torso.v * 6; i < T.nv; i++, o += 6) {
      const px = out[o] - J.hip[0], py = out[o + 1] - J.hip[1], t = px * u[0] + py * u[1], x = px * f[0] + py * f[1], tc = clamp(t, 0, 46);
      const gp = bnd * kk * Math.cos(kk * tc), g = bnd * Math.sin(kk * tc) + gp * (t - tc), n = 1 / Math.hypot(1, gp);
      const tu = t + x * gp * n, tf = x * n - g;
      out[o] = J.hip[0] + u[0] * tu + f[0] * tf; out[o + 1] = J.hip[1] + u[1] * tu + f[1] * tf;
      const nu = out[o + 3] * u[0] + out[o + 4] * u[1], nf = out[o + 3] * f[0] + out[o + 4] * f[1], mu = (nu + nf * gp) * n, mf = (nf - nu * gp) * n;
      out[o + 3] = u[0] * mu + f[0] * mf; out[o + 4] = u[1] * mu + f[1] * mf;
    }
  }
  const tw = O.twist || 0, ctw = Math.cos(tw), stw = Math.sin(tw);
  if (tw) { // shoulder girdle turned about the spine: the trunk twists progressively from the pelvis (fixed) up to the shoulders
    const T = I.torso.T;
    for (let i = 0, o = I.torso.v * 6; i < T.nv; i++, o += 6) {
      const px = out[o] - J.hip[0], py = out[o + 1] - J.hip[1], pz = out[o + 2] - J.hip[2], t = px * u[0] + py * u[1], a = px * f[0] + py * f[1];
      const w = tw * sm(5, 40, t), c = Math.cos(w), q = Math.sin(w), a2 = a * c + pz * q;
      out[o] = J.hip[0] + u[0] * t + f[0] * a2; out[o + 1] = J.hip[1] + u[1] * t + f[1] * a2; out[o + 2] = J.hip[2] + pz * c - a * q;
      const nt = out[o + 3] * u[0] + out[o + 4] * u[1], na = out[o + 3] * f[0] + out[o + 4] * f[1], nz = out[o + 5], na2 = na * c + nz * q;
      out[o + 3] = u[0] * nt + f[0] * na2; out[o + 4] = u[1] * nt + f[1] * na2; out[o + 5] = nz * c - na * q;
    }
  }
  const uh = unit(sub(J.head, J.neck)), fh = [uh[1], -uh[0], 0], nb = mad(J.neck, u, .5);
  ev('head', [nb, mad(nb, uh, 26)], [0, 0, -1]);
  for (const s of [1, -1]) {
    const e0 = add(mad(mad(nb, uh, 12.3), fh, -.5), [0, 0, s * 6.35]), ed = unit(add(mad(uh, fh, -.2), [0, 0, s * .2]));
    ev(s > 0 ? 'earR' : 'earL', [e0, mad(e0, ed, 4.4)], [0, 0, 1]);
  }
  for (const [x, sg, sfx] of [['', 1, 'R'], ['B', -1, 'L']]) {
    /* arm */
    const sh = J['sh' + x], el = J['elbow' + x], hd = J['hand' + x];
    const hA = hinge(sh, el, hd, add(add(mul(f, -1), mul(u, -.35)), [0, 0, sg * .25]));
    const d2 = unit(sub(hd, el)), e1f = cross(orthU(hA, d2), d2);
    const H = handPose(el, hd, d2, e1f, (O.hands || {})[x] || {}, sg, f);
    const pnp = orthU(H.pn, d2, e1f), psi = Math.atan2(dot(cross(e1f, pnp), d2), dot(e1f, pnp));
    ev('arm' + sfx, [sh, el, hd], hA, [1, H.wrist / 20.4], [0, psi]);
    { // shoulder bridge: fuller and higher the more the upper arm is raised (the deltoid / trapezius bunch up toward the neck)
      const ad = unit(sub(el, sh)), up = dot(ad, u), rz = sm(-.8, .3, up), a0 = add(mad(mad(nb, u, -4.4 + 3.4 * sm(-.2, .9, up)), f, sg * 6.6 * stw), [0, 0, sg * 6.6 * ctw]);
      const k = .72 + .28 * rz, k0 = k * (.92 + .1 * sm(.1, .9, up));
      ev('delt' + sfx, [a0, sh, mad(sh, ad, DL1)], hinge(a0, sh, el, f), [len(sub(sh, a0)) / DL0, 1], null, R => R.b === 0 && R.jf == null ? k0 + (k - k0) * R.t / DL0 : k);
    }
    ev('palm' + sg, [H.W, H.K], H.lat, [len(sub(H.K, H.W)) / 6.2]);
    H.fingers.forEach((pts, i) => ev('fin' + sg + i, pts, H.lat, [0, 1, 2].map(k => len(sub(pts[k + 1], pts[k])) / FL[k])));
    ev('thumb' + sg, H.thumb, H.th, [0, 1, 2].map(k => len(sub(H.thumb[k + 1], H.thumb[k])) / TL[k]));
    /* leg */
    const hj = J['hj' + x], kn = J['knee' + x], ft = J['foot' + x], toe = J['toe' + x];
    const hL = hinge(hj, kn, ft, mad(f, u, .15));
    ev('leg' + sfx, [hj, kn, ft], hL);
    /* shoe */
    const td = unit(sub(toe, ft)), n = orthU(cross(td, hL), td, [0, 1, 0]);
    let s = mad(mul(td, CA), n, SA), m = mad(mul(n, CA), td, -SA), tdir = s;
    const fy = O.floorY ?? -2.2, Hh = ft[1] - fy;
    // on the toes (heel raised), or heel hanging below the edge of a step (O.heel): keep the ball of the foot on the surface, toe box flat
    if (O.plant !== false && ((Hh > 7.2 && Hh < 12.6 && toe[1] - fy < 5.5 && s[1] < -.15) || (O.heel && Hh > .2 && Hh < 5.9 && s[1] > .04))) {
      const g = unit([s[0], 0, s[2]]), a = Math.asin(Hh / 12.63) - Math.atan2(6.2, 11), ca = Math.cos(a), sa = Math.sin(a);
      s = [g[0] * ca, -sa, g[2] * ca]; m = [g[0] * sa, ca, g[2] * sa]; tdir = g;
    }
    const lat = cross(s, m), p0 = mad(ft, m, -6.2), p1 = mad(p0, s, 11);
    // a toe box that would point down through the floor (stepping back onto the toes) bends at the ball of the foot instead
    if (O.plant !== false && p1[1] + tdir[1] * 6.3 < fy) { const ty = clamp((fy - p1[1]) / 6.3, -1, 1), g = unit([tdir[0], 0, tdir[2]]), h = Math.sqrt(1 - ty * ty); tdir = [g[0] * h, ty, g[2] * h]; }
    const p2 = mad(p1, tdir, 6.3);
    ev('up' + sfx, [p0, p1, p2], lat); ev('sole' + sfx, [p0, p1, p2], lat);
  }
}
// hand placement. spec: { ax, pn, r } grip around a bar | { flat:1, pn, dir, d, curl } open hand | {} relaxed. Vectors in world space.
function handPose(el, hd, fd, flex, spec, sg, f) {
  let pn, hf, lat, W, K, wrist = 20.4; const fingers = [];
  let thumb, th;
  const hint = spec.pn === 'flex' ? flex : spec.pn === 'ext' ? mul(flex, -1) : spec.pn;
  if (spec.ax) {
    const ax = unit(spec.ax), r = spec.r || 1.4, R = r + .85;
    hf = orthU(fd, ax, flex);
    pn = cross(ax, hf); if (dot(pn, hint || flex) < 0) pn = mul(pn, -1);
    lat = cross(hf, pn);
    const at = (phi, o, rr) => add(mad(hd, lat, o), add(mul(pn, -Math.cos(phi) * (rr || R)), mul(hf, Math.sin(phi) * (rr || R))));
    const p0 = 32 * D2R;
    W = mad(mad(hd, fd, -4.7), pn, -(r + 1) * .45); K = at(p0, 0, r + 1.15);
    for (let i = 0; i < 4; i++) {
      let phi = p0; const pts = [at(phi, FOFF[i] * sg)];
      for (let k = 0; k < 3; k++) { phi += 2 * Math.asin(Math.min(1, FL[k] * FSC[i] / (2 * R))); pts.push(at(phi, FOFF[i] * sg)); }
      fingers.push(pts);
    }
    const o = sg * 4.25, R2 = R + .2;
    thumb = [add(mad(mad(W, lat, sg * 2.7), hf, 1.3), mul(pn, .2)), at(-52 * D2R, o, R2), at(-112 * D2R, o * .96, R2), at(-166 * D2R, o * .9, R2)];
    th = mul(lat, -1);
  } else {
    pn = spec.flat ? unit(spec.pn || [0, -1, 0]) : orthU(hint || [0, 0, -sg], fd, f);
    hf = spec.dir ? orthU(spec.dir, pn, fd) : orthU(fd, pn, f);
    lat = cross(hf, pn);
    const perp = 1 - Math.abs(dot(hf, fd)), c = spec.curl ?? (spec.flat ? .1 : .4);
    const pc = mad(mad(hd, hf, 3.3 * perp), pn, spec.d || 0);
    W = mad(pc, hf, -3.3); K = mad(pc, hf, 2.9);
    wrist = clamp(dot(sub(W, el), fd) + perp * 1.2, 16, 30);
    for (let i = 0; i < 4; i++) {
      const pts = [mad(mad(K, lat, FOFF[i] * sg), hf, -.4 - Math.abs(FOFF[i]) * .12)];
      for (let k = 0; k < 3; k++) { const a = c * (k + 1) * (1 + i * .12); pts.push(mad(pts[k], add(mul(hf, Math.cos(a)), mul(pn, Math.sin(a))), FL[k] * FSC[i])); }
      fingers.push(pts);
    }
    const t0 = add(mad(mad(W, lat, sg * 2.6), hf, 1.2), mul(pn, .3));
    const d1 = unit(add(add(mul(hf, .72), mul(lat, sg * .62)), mul(pn, .2 + c * .5))), d2 = unit(add(add(mul(hf, .9), mul(lat, sg * .3)), mul(pn, .25 + c * .6)));
    thumb = [t0, mad(t0, d1, TL[0])]; thumb.push(mad(thumb[1], d2, TL[1])); thumb.push(mad(thumb[2], unit(mad(d2, pn, c * .5)), TL[2]));
    th = unit(cross(d1, d2).map((v, i) => v + lat[i] * .2));
  }
  return { pn, hf, lat, W, K, wrist, fingers, thumb, th };
}
