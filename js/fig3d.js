// 3D orbit viewer for the exercise animations.
// Renderer: a small purpose-built WebGL1 renderer instead of a vendored three.js (~45KB of code, nothing to fetch, no parse
// cost on a phone WebView). Equipment is made of analytic primitives (rounded box / capsule / sphere, bevelled cylinder, hex
// prism) shaped in the vertex shader and drawn with per-item materials: powder coat, chrome, brushed steel, rubber, stitched
// vinyl, weight-stack plates with numbered labels... (procedural patterns in the fragment shader + one small canvas atlas).
// The athlete is a procedurally generated skinned mesh (js/fig3d-body.js). Lighting is key / fill / rim + hemisphere + a fake
// studio environment for reflections, with blurred top-down contact shadows on a rubber gym floor.
// Poses come from the 2D side-view animations (x,y = sagittal plane) plus lateral (z) rules and the per-exercise overrides /
// 3D props in js/anim3d.js (window.ANIMS3D).
// Authoring space ("S-space"): x,y exactly as in the 2D viewBox (y down, floor y=170), z = lateral, +z = near side
// (the figure's right). World space: X = x-130, Y = 170-y, Z = z.
import { getBody, glowWeights, poseBody, SKIN, BODY_COL } from './fig3d-body.js';
import { timeline } from './fig-time.js';

const D2R = Math.PI / 180;
export const SW = 17, HW = 7.8;          // shoulder / hip-joint half widths
const L1 = 35, L2 = 33, A1 = 27, A2 = 25; // thigh, shin, upper arm, forearm (same as 2D LEN)
const FLOOR_Y = -2.2;                     // world Y of the floor (soles end ~2px below y=170)

/* ---------- vector helpers ---------- */
const add = (a, b) => [a[0] + b[0], a[1] + b[1], (a[2] || 0) + (b[2] || 0)];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], (a[2] || 0) - (b[2] || 0)];
const mul = (a, k) => [a[0] * k, a[1] * k, (a[2] || 0) * k];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const vlen = a => Math.hypot(a[0], a[1], a[2] || 0);
const unit = a => { const l = vlen(a) || 1; return [a[0] / l, a[1] / l, (a[2] || 0) / l]; };
const lerp3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, (a[2] || 0) + ((b[2] || 0) - (a[2] || 0)) * t];
const W = p => [p[0] - 130, 170 - p[1], p[2] || 0];
const ease = t => t * t * t * (t * (t * 6 - 15) + 10); // smootherstep: zero velocity and acceleration at both ends of a rep
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

/* ---------- materials + primitives (inputs in S-space) ---------- */
const hex = h => [parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255];
// ro = roughness, me = metalness, tx = procedural pattern (see FS), tp = pattern parameters
const mat = (c, ro, me, tx, tp) => ({ c: hex(c), ro, me: me || 0, tx: tx || 0, tp: tp || [0, 0, 0, 0] });
const COL = {
  frame: mat('#d3d7de', .38, .3), frame2: mat('#3b404b', .42, .25), chrome: mat('#eef1f6', .1, 1), steel: mat('#b4bac5', .34, 1, 9),
  pad: mat('#1d1f25', .46, 0, 1, [1.5, 0, 0, 0]), padR: mat('#1d1f25', .5), rubber: mat('#16171b', .82), grip: mat('#17181c', .7, 0, 2),
  plate: mat('#30343d', .42, .7, 3, [3, 1, 0, 0]), weight: mat('#1a1b1f', .62, 0, 7), iron: mat('#2a2d34', .5, .5), plastic: mat('#23262e', .28),
  acc: mat('#b6ff3c', .45), belt: mat('#131419', .78, 0, 4, [.5, 0, 0, 0]), mat: mat('#2b5c6e', .9, 0, 8), tread: mat('#1c1d22', .6, 0, 5),
  screen: mat('#0b0d12', .15, 0, 6, [1, 0, 0, 0]), cable: mat('#111216', .5), rack: mat('#d3d7de', .38, .3, 10), white: mat('#eceef1', .5),
  wood: mat('#8a6b4c', .62), wall: mat('#aeb4c2', .92), // home props: chair / table / stairs, a piece of painted wall
  skin: { c: SKIN, ro: .55, me: 0, tx: 0, tp: [0, 0, 0, 0], sk: 1 },
};
for (const k in COL) COL[k].n = k; // material name, carried on every item as `mn` (dev/anim-sanity.js looks for pads, plates, mats)
COL.metal = COL.chrome; COL.dark = COL.grip; COL.joint = COL.skin; COL.fig = COL.skin;
function basis(Yv, hint) {
  const Y = unit(Yv);
  let Z = hint || [0, 0, 1];
  Z = sub(Z, mul(Y, dot(Z, Y)));
  if (vlen(Z) < 1e-3) { Z = [1, 0, 0]; Z = sub(Z, mul(Y, dot(Z, Y))); }
  Z = unit(Z);
  return [cross(Y, Z), Y, Z];
}
function item(mesh, B, T, h, r, c, o) {
  const [X, Y, Z] = B, m = c && c.c ? c : { c: c || COL.frame.c, ro: .5, me: 0, tx: 0, tp: COL.frame.tp };
  const it = { mesh, M: new Float32Array([X[0], X[1], X[2], 0, Y[0], Y[1], Y[2], 0, Z[0], Z[1], Z[2], 0, T[0], T[1], T[2], 1]), h, r, c: m.c, ro: m.ro, me: m.me, tx: m.tx, tp: m.tp, sk: m.sk || 0, mn: m.n || '' };
  return o ? Object.assign(it, o) : it;
}
const P = {
  col: COL, mat, add, sub, mul, unit, lerp: lerp3, vlen, D2R,
  // capsule from a to b, radius r0 at a and r1 at b
  cap(a, b, r0, c, r1, o) {
    const A = W(a), Bw = W(b), d = sub(Bw, A), L = vlen(d);
    return item(0, basis(L > 1e-6 ? d : [0, 1, 0], o && o.hint ? [o.hint[0], -o.hint[1], o.hint[2] || 0] : null), mul(add(A, Bw), .5), [0, L / 2, 0], [r0, r1 ?? r0], c, o);
  },
  sph(c0, r, c, o) { return item(0, [[1, 0, 0], [0, 1, 0], [0, 0, 1]], W(c0), [0, 0, 0], [r, r], c, o); },
  // rounded slab whose long axis runs a->b; thick = size across (in the plane of the axis and `hint`-normal), width = size along hint (default z)
  slab(a, b, thick, width, rad, c, o) {
    const A = W(a), Bw = W(b), d = sub(Bw, A), L = vlen(d);
    const hint = o && o.hint ? [o.hint[0], -o.hint[1], o.hint[2] || 0] : null;
    rad = Math.min(rad, thick / 2, width / 2, L / 2);
    return item(0, basis(d, hint), mul(add(A, Bw), .5), [thick / 2 - rad, L / 2 - rad, width / 2 - rad], [rad, rad], c, o);
  },
  // axis-aligned rounded box: centre, full sizes [sx,sy,sz]
  box(c0, s, rad, c, o) {
    rad = Math.min(rad, s[0] / 2, s[1] / 2, s[2] / 2);
    return item(0, [[1, 0, 0], [0, 1, 0], [0, 0, 1]], W(c0), [s[0] / 2 - rad, s[1] / 2 - rad, s[2] / 2 - rad], [rad, rad], c, o);
  },
  // bevelled cylinder: centre, axis direction (S-space), radius, full thickness
  disc(c0, axis, R, th, c, o) {
    const bv = Math.min(o && o.bevel != null ? o.bevel : 1, R, th / 2);
    return item(1, basis([axis[0], -axis[1], axis[2] || 0], o && o.hint ? [o.hint[0], -o.hint[1], o.hint[2] || 0] : null), W(c0), [R - bv, th / 2 - bv, R - bv], [bv, bv], c, o);
  },
  // chamfered hexagonal prism (dumbbell heads, nuts): centre, axis, corner radius, full thickness
  hex(c0, axis, R, th, c, o) {
    return item(2, basis([axis[0], -axis[1], axis[2] || 0], o && o.hint ? [o.hint[0], -o.hint[1], o.hint[2] || 0] : null), W(c0), [R, th / 2, R], [0, 0], c, o);
  },
};

/* ---------- 3D pose from the 2D solved pose ---------- */
function ik(R, T, l1, l2, H, pole) {
  const d = sub(T, R), L = vlen(d), dir = L > 1e-6 ? mul(d, 1 / L) : [0, 1, 0];
  const dd = clamp(L, Math.abs(l1 - l2) + .01, l1 + l2 - .01);
  const a = (l1 * l1 - l2 * l2 + dd * dd) / (2 * dd), h = Math.sqrt(Math.max(0, l1 * l1 - a * a));
  let p = sub(H, R); p = sub(p, mul(dir, dot(p, dir)));
  if (vlen(p) < .05) { p = sub(pole, mul(dir, dot(pole, dir))); }
  p = unit(p);
  return [add(add(R, mul(dir, a)), mul(p, h)), Math.abs(dd - L) < 1e-6 ? T : add(R, mul(dir, dd))];
}
// Per-pose lateral data (ANIMS3D all/poses) -> signed 3D offsets from that pose's 2D-solved joints. Offsets (not absolute
// targets) are what gets interpolated, so the 2D forward-kinematic arcs are kept and the overrides blend smoothly on top.
function resolve(s, o) {
  o = o || {};
  // rz = lateral shift of the whole pelvis / trunk (side lunge: the feet keep their absolute z, hands and elbows travel with the
  // trunk); twist = degrees the shoulder girdle is turned about the spine (+ = near / right shoulder forward)
  const sw = o.sh ?? SW, hw = o.hipw ?? HW, D = { sw, hw, toeOut: o.toeOut || 0, toeOutB: o.toeOutB ?? o.toeOut ?? 0, rz: o.rz || 0, twist: o.twist || 0 };
  for (const [sg, x] of [[1, ''], [-1, 'B']]) {
    const g = k => o[k + x] ?? o[k];
    const one = (k, dz) => {
      const ov = g(k), nd = g(k + 'D') || [0, 0], p = s[k + x];
      return Array.isArray(ov) ? [ov[0] - p[0] + nd[0], ov[1] - p[1] + nd[1], sg * ov[2]] : [nd[0], nd[1], sg * (ov ?? dz)];
    };
    const h = D['hand' + x] = one('hand', sw);
    D['elbow' + x] = one('elbow', g('hand') != null ? (Math.abs(h[2]) + sw) / 2 : sw);
    const f = D['foot' + x] = one('foot', hw);
    D['knee' + x] = one('knee', Math.abs(f[2]));
  }
  return D;
}
function mixD(a, b, t) {
  const out = {};
  for (const k in a) out[k] = Array.isArray(a[k]) ? lerp3(a[k], b[k], t) : a[k] + (b[k] - a[k]) * t;
  return out;
}
// pin = { hand|handB|foot|footB: [x,y,z] }: exact targets that replace the interpolated ones (contacts that do not move between two poses)
export function pose3D(s, D, pin, lift) {
  const rz = D.rz || 0, tw = (D.twist || 0) * D2R, ct = Math.cos(tw), st = Math.sin(tw);
  const J = { hip: [s.hip[0], s.hip[1], rz], neck: [s.neck[0], s.neck[1], rz], head: [s.head[0], s.head[1], rz], twist: tw };
  const tg = k => pin && pin[k] ? pin[k] : [s[k][0] + D[k][0], s[k][1] + D[k][1], D[k][2] + (rz && /^(hand|elbow)/.test(k) ? rz : 0)];
  const u = unit(sub(J.neck, J.hip)), f = [-u[1], u[0], 0];
  for (const [sg, x] of [[1, ''], [-1, 'B']]) {
    // scapular motion: the shoulder girdle protracts / retracts with the reach and elevates when the arm goes overhead
    const ht = tg('hand' + x), r = sub(ht, J.neck), pr = clamp(dot(r, f) / 45, -.5, 1) * 2.3, elv = clamp((dot(r, u) - 6) / 40, 0, 1);
    // the glenohumeral joint sits a little below the base of the neck (the 2D figure hangs its arms from the neck point)
    const up = elv * 4.6 - 3.2 + (lift || 0), sl = sg * (D.sw - elv * 1.4), fo = pr * ct + sl * st;
    const sh = [J.neck[0] + f[0] * fo + u[0] * up, J.neck[1] + f[1] * fo + u[1] * up, rz + sl * ct - pr * st];
    const [el, hd] = ik(sh, ht, A1, A2, tg('elbow' + x), [-1, 1, 0]);
    J['sh' + x] = sh; J['elbow' + x] = el; J['hand' + x] = hd;
    const hj = [J.hip[0], J.hip[1], rz + sg * D.hw];
    const [kn, ft] = ik(hj, tg('foot' + x), L1, L2, tg('knee' + x), [1, 0, 0]);
    J['hj' + x] = hj; J['knee' + x] = kn; J['foot' + x] = ft;
    const t2 = s['toe' + x], f2 = s['foot' + x], tv = [t2[0] - f2[0], t2[1] - f2[1]], out = D['toeOut' + x] * D2R;
    J['toe' + x] = [ft[0] + tv[0] * Math.cos(out), ft[1] + tv[1], ft[2] + sg * Math.abs(tv[0]) * Math.sin(out)];
    J['miss' + x] = [vlen(sub(hd, ht)), vlen(sub(ft, tg('foot' + x)))];
  }
  return J;
}
const JK = ['hip', 'neck', 'head', 'sh', 'shB', 'elbow', 'elbowB', 'hand', 'handB', 'hj', 'hjB', 'knee', 'kneeB', 'foot', 'footB', 'toe', 'toeB'];

/* ---------- GL ---------- */
function meshRBox(n) {
  // unit sphere split into 8 octant patches (attribute aC = corner sign), stitched with edge strips and face quads:
  // local = aC*halfExtent + aN*radius gives sphere / capsule / rounded box from one mesh.
  const C = [], Nn = [], I = [], idx = {};
  let v = 0;
  const key = (o, i, j) => o * 1000 + i * 30 + j;
  const sg = o => [(o & 1) ? -1 : 1, (o & 2) ? -1 : 1, (o & 4) ? -1 : 1];
  for (let o = 0; o < 8; o++) {
    const s = sg(o);
    for (let i = 0; i <= n; i++) for (let j = 0; j <= n - i; j++) {
      const k = n - i - j, nv = unit([i * s[0], j * s[1], k * s[2]]);
      C.push(s[0], s[1], s[2]); Nn.push(nv[0], nv[1], nv[2]); idx[key(o, i, j)] = v++;
    }
    for (let i = 0; i < n; i++) for (let j = 0; j < n - i; j++) {
      I.push(idx[key(o, i, j)], idx[key(o, i + 1, j)], idx[key(o, i, j + 1)]);
      if (j < n - i - 1) I.push(idx[key(o, i + 1, j)], idx[key(o, i + 1, j + 1)], idx[key(o, i, j + 1)]);
    }
  }
  const ij = (ax, t) => ax === 0 ? [0, t] : ax === 1 ? [t, 0] : [t, n - t]; // boundary where component ax == 0
  for (let ax = 0; ax < 3; ax++) for (let o = 0; o < 8; o++) {
    if (o & (1 << ax)) continue;
    const o2 = o | (1 << ax);
    for (let t = 0; t < n; t++) {
      const a = ij(ax, t), b = ij(ax, t + 1);
      const p = idx[key(o, a[0], a[1])], q = idx[key(o, b[0], b[1])], p2 = idx[key(o2, a[0], a[1])], q2 = idx[key(o2, b[0], b[1])];
      I.push(p, q, p2, q, q2, p2);
    }
  }
  const pole = ax => ax === 0 ? [n, 0] : ax === 1 ? [0, n] : [0, 0];
  for (let ax = 0; ax < 3; ax++) for (const sd of [0, 1]) {
    const a1 = (ax + 1) % 3, a2 = (ax + 2) % 3, pl = pole(ax);
    const q = [0, 1 << a1, (1 << a1) | (1 << a2), 1 << a2].map(m => idx[key(m | (sd << ax), pl[0], pl[1])]);
    I.push(q[0], q[1], q[2], q[0], q[2], q[3]);
  }
  return { C: new Float32Array(C), N: new Float32Array(Nn), I: new Uint16Array(I) };
}
function meshCyl(seg, bev) {
  const C = [], Nn = [], I = [];
  let v = 0;
  for (const s of [1, -1]) {
    const base = v;
    for (let b = 0; b <= bev; b++) {
      const a = (b / bev) * Math.PI / 2, nr = Math.cos(a), ny = Math.sin(a) * s;
      for (let i = 0; i <= seg; i++) { const t = i / seg * 2 * Math.PI; C.push(Math.cos(t), s, Math.sin(t)); Nn.push(Math.cos(t) * nr, ny, Math.sin(t) * nr); v++; }
    }
    for (let b = 0; b < bev; b++) for (let i = 0; i < seg; i++) {
      const p = base + b * (seg + 1) + i, q = p + seg + 1;
      I.push(p, q, p + 1, p + 1, q, q + 1);
    }
    const ring = base + bev * (seg + 1);
    C.push(0, s, 0); Nn.push(0, s, 0); const c = v++;
    for (let i = 0; i < seg; i++) I.push(c, ring + i, ring + i + 1);
  }
  const r0 = 0, r1 = (bev + 1) * (seg + 1) + 1; // first rings (radial normals) of the top and bottom halves form the side wall
  for (let i = 0; i < seg; i++) I.push(r0 + i, r0 + i + 1, r1 + i, r0 + i + 1, r1 + i + 1, r1 + i);
  return { C: new Float32Array(C), N: new Float32Array(Nn), I: new Uint16Array(I) };
}
function meshHex() { // flat-shaded chamfered hexagonal prism in unit space (scaled by uH, radius unused)
  const C = [], Nn = [], I = [], by = .8, br = .86;
  const quad = (p, n) => { const b = C.length / 3; for (const q of p) { C.push(q[0], q[1], q[2]); Nn.push(n[0], n[1], n[2]); } I.push(b, b + 1, b + 2, b, b + 2, b + 3); };
  for (let i = 0; i < 6; i++) {
    const a0 = i * Math.PI / 3, a1 = a0 + Math.PI / 3, am = a0 + Math.PI / 6, c0 = [Math.cos(a0), Math.sin(a0)], c1 = [Math.cos(a1), Math.sin(a1)], m = [Math.cos(am), Math.sin(am)];
    quad([[c0[0], -by, c0[1]], [c1[0], -by, c1[1]], [c1[0], by, c1[1]], [c0[0], by, c0[1]]], [m[0], 0, m[1]]);
    for (const s of [1, -1]) {
      quad([[c0[0], s * by, c0[1]], [c1[0], s * by, c1[1]], [c1[0] * br, s, c1[1] * br], [c0[0] * br, s, c0[1] * br]], unit([m[0], s * .8, m[1]]));
      const b = C.length / 3; C.push(0, s, 0, c0[0] * br, s, c0[1] * br, c1[0] * br, s, c1[1] * br); Nn.push(0, s, 0, 0, s, 0, 0, s, 0); I.push(b, b + 1, b + 2);
    }
  }
  return { C: new Float32Array(C), N: new Float32Array(Nn), I: new Uint16Array(I) };
}
const PREC = `#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
`;
// shared lighting: linear-space key / fill / rim + hemisphere, fake studio environment for reflections, soft tone curve
const LIGHT = `const vec3 LK=vec3(.44,.74,.51),LF=vec3(-.66,.25,.71),LR=vec3(-.35,.45,-.82);
vec3 env(vec3 r,float ro){float y=r.y;
vec3 c=mix(vec3(.012,.015,.026),vec3(.4,.45,.56),smoothstep(-.3,.02,y));
c=mix(c,vec3(.085,.1,.145),smoothstep(.02,.42,y));
c+=vec3(1.5,1.45,1.36)*smoothstep(.6,.9,y);
c+=vec3(.7,.82,1.)*smoothstep(.55,.92,dot(r,vec3(-.55,.2,.81)))*.8;
c+=vec3(1.,.95,.86)*smoothstep(.78,.97,dot(r,LK))*1.3;
return mix(c,vec3(.2,.22,.28),ro*ro);}
vec3 shade(vec3 N,vec3 V,vec3 P,vec3 alb,float ro,float me,float skin,float cloth){
float w=.16+.3*skin+.22*cloth,nl=dot(N,LK),d=max((nl+w)/(1.+w),0.);
float df=max(dot(N,LF)*.6+.4,0.),dr=max(dot(N,LR),0.);
float ao=.62+.38*smoothstep(-2.,46.,P.y);
vec3 dif=mix(vec3(.065,.07,.105),vec3(.31,.34,.43),N.y*.5+.5)*ao+vec3(1.28,1.2,1.08)*mix(d*d,d,skin*.7)+vec3(.3,.42,.7)*df*.26+vec3(.5,.66,1.)*dr*.5;
dif+=skin*vec3(.5,.11,.05)*smoothstep(-.5,.05,nl)*smoothstep(.5,.0,nl)*.42;
float nv=max(dot(N,V),0.),fr=pow(1.-nv,5.),g=1.-ro,sh=mix(260.,6.,sqrt(ro));
float sp=pow(max(dot(N,normalize(LK+V)),0.),sh)*(sh+6.)/36.*g*smoothstep(-.1,.2,nl);
vec3 f0=mix(vec3(.04),alb,me),F=f0+(1.-f0)*fr;
vec3 c=alb*dif*(1.-me)+env(reflect(-V,N),ro)*F*mix(g*g,1.,me)*ao+vec3(1.,.96,.9)*sp*mix(vec3(.22),alb+.15,me);
return c+cloth*alb*fr*.45+skin*alb*fr*.25;}
vec3 tone(vec3 c){return sqrt(1.-exp(-c*1.3));}
`;
const VS = `attribute vec3 aC,aN;uniform mat4 uVP,uM;uniform vec3 uH;uniform vec2 uR;varying vec3 vN,vW,vL,vLN;
void main(){float r=mix(uR.x,uR.y,aC.y*.5+.5);vec3 l=aC*uH+aN*r;vec4 w=uM*vec4(l,1.);vW=w.xyz;vN=(uM*vec4(aN,0.)).xyz;vL=l;vLN=aN;gl_Position=uVP*w;}`;
// uMt: roughness, metalness, pattern id, skin.  Patterns: 1 stitched pad, 2 knurled grip, 3 weight-stack plates + labels, 4 moving belt,
// 5 diamond tread, 6 console screen, 7 weight plate face, 8 foam mat, 9 brushed steel, 10 rack holes
const FS = PREC + `varying vec3 vN,vW,vL,vLN;uniform vec3 uEye,uCol,uHf;uniform vec4 uMt,uTp;uniform vec2 uRf;uniform sampler2D uTex,uNz;uniform float uTime;
` + LIGHT + `void main(){vec3 N=normalize(vN),V=normalize(uEye-vW),alb=uCol*uCol,emi=vec3(0.);float ro=uMt.x,me=uMt.y,tx=uMt.z;
if(tx>.5){vec3 a=abs(vLN),he=uHf+uRf.x;vec2 p,h2;
if(a.x>a.y&&a.x>a.z){p=vL.yz;h2=he.yz;}else if(a.y>a.z){p=vL.xz;h2=he.xz;}else{p=vL.xy;h2=he.xy;}
if(tx<1.5){float dE=min(h2.x-abs(p.x),h2.y-abs(p.y)),seam=1.-smoothstep(.1,.34,abs(dE-uTp.x));
float n=texture2D(uNz,p*.13).r;alb*=.82+.36*n;alb=mix(alb,vec3(.42,.44,.48),seam*step(.34,fract((p.x+p.y)*.85))*.6);
ro+=seam*.25-smoothstep(uTp.x,uTp.x+2.5,dE)*.06;}
else if(tx<2.5){float an=atan(vLN.z,vLN.x),k=sin(an*7.+vL.y*4.2)*sin(an*7.-vL.y*4.2);alb*=1.+.3*k;ro-=.1*k;}
else if(tx<3.5){float py=(he.y-vL.y)/uTp.x,fy=fract(py),row=floor(py);
float g=smoothstep(0.,.1,fy)*smoothstep(1.,.9,fy);alb*=mix(.12,1.,g);N=normalize(N+vec3(0.,(smoothstep(.22,0.,fy)-smoothstep(.78,1.,fy))*.7,0.));
if(a.z>.7&&abs(vL.x)<3.3){vec4 t=texture2D(uTex,vec2((vL.x*sign(vLN.z)/6.6+.5)*.25,(uTp.y-1.+row+fy)/16.));alb=mix(alb,t.rgb*t.rgb,t.a);me*=1.-t.a;}}
else if(tx<4.5){float t=vL.y*.02+uTime*uTp.x;float n=texture2D(uNz,vec2(vL.z*.05,t)).r;alb*=.7+.7*n;
alb+=vec3(.2)*smoothstep(.985,.995,fract(t*.55))*step(abs(vL.z),he.z-3.)*step(.5,a.x);}
else if(tx<5.5){vec2 q=p*.55;float d=abs(fract(q.x+q.y)-.5)+abs(fract(q.x-q.y)-.5);float k=smoothstep(.3,.55,d);alb*=.6+.7*k;ro-=.15*k;}
else if(tx<6.5){if(vLN.x*uTp.x>.6){vec2 uv=vec2(.5-vL.z/he.z*.5*uTp.x,.5-vL.y/he.y*.5);vec2 b=abs(uv-.5);
if(max(b.x,b.y)<.44){vec3 t=texture2D(uTex,vec2(.25+uv.x*.75,uv.y*.5)).rgb;emi=t*t*1.5;alb=vec3(.004);ro=.08;}}}
else if(tx<7.5){float rr=length(vL.xz)/he.x,fl=step(.7,a.y);
alb=mix(alb,uTp.rgb*uTp.rgb,fl*smoothstep(.012,.0,abs(rr-.86)-.035)*uTp.w);
alb*=1.-.45*fl*(smoothstep(.02,.0,abs(rr-.74))+smoothstep(.02,.0,abs(rr-.42)));
alb=mix(alb,vec3(.55),fl*step(.5,fract(atan(vL.z,vL.x)*2.546+.25))*smoothstep(.03,.01,abs(rr-.58)-.03)*.35);
float hub=fl*step(rr,.3);alb=mix(alb,vec3(.6,.62,.66),hub);me=mix(me,1.,hub);ro=mix(ro,.3,hub);}
else if(tx<8.5){float n=texture2D(uNz,p*.21).g;alb*=.8+.4*n;alb*=.92+.08*step(.5,fract(p.y*.5));}
else if(tx<9.5){float n=texture2D(uNz,vec2(vL.y*.013,atan(vLN.z,vLN.x)*1.3+vL.x*.4)).r;alb*=.86+.28*n;ro+=(n-.5)*.16;}
else{float q=(a.z>a.x)?vL.x:vL.z;vec2 hq=vec2((fract(vL.y/uTp.x)-.5)*uTp.x,q);alb*=1.-.88*smoothstep(uTp.y,uTp.y-.35,length(hq))*step(a.y,.5);}}
vec3 c=shade(N,V,vW,alb,ro,me,uMt.w,0.)+emi;gl_FragColor=vec4(tone(c),1.);}`;
// athlete: world-space skinned vertices; aK = (colour-B field, glow weight, stripe coordinate, material), aCl = base colour
const BVS = `attribute vec3 aP,aNn,aCl;attribute vec4 aK;uniform mat4 uVP;varying vec3 vN,vW,vC;varying vec4 vK;
void main(){vW=aP;vN=aNn;vC=aCl;vK=aK;gl_Position=uVP*vec4(aP,1.);}`;
const BFS = PREC + `varying vec3 vN,vW,vC;varying vec4 vK;uniform vec3 uEye,uColB;uniform vec4 uB;uniform sampler2D uNz;
` + LIGHT + `void main(){vec3 N=normalize(vN),V=normalize(uEye-vW),alb=vC*vC;float m=vK.w;
float f=smoothstep(-.07,.07,vK.x);if(uB.y>0.)f*=.35+.65*step(.42,fract(vK.z*uB.y));
alb=mix(alb,uColB*uColB,f);m=mix(m,uB.x,f);
float skin=1.-smoothstep(0.,.6,m),cloth=1.-smoothstep(0.,.6,abs(m-1.)),hair=smoothstep(2.4,3.,m);
float ro=mix(mix(.6,.52,skin),.95,cloth);
if(hair>.5){float n=texture2D(uNz,vec2(vK.z*.03,atan(N.z,N.x)*2.)).r;alb*=.6+.9*n;ro=.42;}
if(uB.z<0.){float a=vK.y,t=vK.z,sk=1.-f;
float eye=smoothstep(1.,.62,length(vec2((a-.4)/.135,(t-15.45)/.5)));
float brow=smoothstep(.34,.12,abs(t-17.2-(a-.42)*.3))*smoothstep(.17,.25,a)*smoothstep(.72,.6,a);
float mouth=smoothstep(.2,.06,abs(t-10.25-a*a*1.2))*smoothstep(.3,.2,a);
alb=mix(alb,vec3(.012,.008,.007),eye*sk*.94);alb=mix(alb,uColB*uColB*.8,brow*sk*.85);alb=mix(alb,alb*vec3(.55,.3,.3),mouth*sk*.8);
ro=mix(ro,.25,eye*sk);}
vec3 c=shade(N,V,vW,alb,ro,0.,skin,cloth+hair*.6);
float g=vK.y*max(uB.z,0.);if(g>0.){vec3 lime=vec3(.47,1.,.045);float nv=max(dot(N,V),0.),l=max(dot(N,LK)*.5+.5,0.);
g*=g*(3.-2.*g);float rim=pow(1.-nv,2.2);float lu=dot(c,vec3(.3,.59,.11));c=mix(c,lime*(lu*1.4+.03)+c*.1,g*(.5+.14*uB.w))+lime*g*rim*(.16+.2*uB.w);}
gl_FragColor=vec4(tone(c),1.);}`;
// shadow map pass (top-down coverage, screen-blended) for items and for the athlete
const SFS = `precision mediump float;uniform float uA;void main(){gl_FragColor=vec4(uA);}`;
const SBVS = `attribute vec3 aP;uniform mat4 uVP;void main(){gl_Position=uVP*vec4(aP,1.);}`;
const QVS = `attribute vec2 aP;varying vec2 vU;void main(){vU=aP*.5+.5;gl_Position=vec4(aP,0.,1.);}`;
const QFS = `precision mediump float;varying vec2 vU;uniform sampler2D uT;uniform vec2 uD;
void main(){float s=texture2D(uT,vU).a*.2+(texture2D(uT,vU+uD).a+texture2D(uT,vU-uD).a)*.17+(texture2D(uT,vU+uD*2.).a+texture2D(uT,vU-uD*2.).a)*.12+(texture2D(uT,vU+uD*3.2).a+texture2D(uT,vU-uD*3.2).a)*.07+(texture2D(uT,vU+uD*4.6).a+texture2D(uT,vU-uD*4.6).a)*.04;gl_FragColor=vec4(s);}`;
// floor: speckled rubber gym flooring in a soft pool of light, blurred contact shadows, fading out into the card background
const FVS = `attribute vec2 aP;uniform mat4 uVP;uniform vec4 uC,uRm;varying vec2 vP;void main(){vP=uRm.xy+aP*uRm.zw;gl_Position=uVP*vec4(vP.x,uC.y,vP.y,1.);}`;
// uLn = (half width of a walking lane or 0, how far the ground has scrolled past, spacing of the lane's cross marks): for walking on
// the spot the whole floor pattern slides backward under the feet and a turf lane with hash marks makes the travel readable.
const FFS = PREC + `varying vec2 vP;uniform vec4 uC,uSc,uMat,uRm;uniform vec3 uLn;uniform sampler2D uSh,uNz;
void main(){float r=length(vP-uC.xz)/uC.w;
vec2 uv=(vP-uSc.xy)*uSc.z+.5;float s=texture2D(uSh,uv).a*step(abs(uv.x-.5),.5)*step(abs(uv.y-.5),.5);
vec2 q=vP+vec2(uLn.y,0.);
float n=texture2D(uNz,q*.031).r,n2=texture2D(uNz,q*.23).g,n3=texture2D(uNz,q*.11).b;
vec3 base=vec3(.021,.025,.039)*(.8+.4*n);base+=vec3(.07,.085,.12)*smoothstep(.62,.9,n2)*(.35+.65*n3);
vec2 tl=abs(fract(q/(uLn.x>0.?uLn.z*2.:84.)+.5)-.5);base*=1.-.45*smoothstep(.492,.499,max(tl.x,tl.y));
if(uLn.x>0.){float az=abs(vP.y),in_=smoothstep(uLn.x+.6,uLn.x-.6,az);
vec3 turf=vec3(.012,.05,.03)*(.55+.9*n2)+vec3(.0,.02,.008)*n;
base=mix(base,turf,in_);
float edge=smoothstep(1.3,.5,abs(az-uLn.x+2.2));
float fx=abs(fract(q.x/uLn.z)-.5)*uLn.z,hash=smoothstep(1.4,.6,fx)*in_*smoothstep(uLn.x-2.2,uLn.x-7.,az)*step(uLn.x*.5,az);
float mid=smoothstep(1.,.3,abs(fract(q.x/uLn.z+.5)-.5)*uLn.z)*smoothstep(4.5,3.5,az);
base=mix(base,vec3(.42,.46,.44)*(.7+.5*n),max(max(edge,hash),mid)*.9);}
if(uMat.z>0.){vec2 dm=abs(vP-uMat.xy)-uMat.zw+6.;float sdm=length(max(dm,0.))+min(max(dm.x,dm.y),0.)-6.;
vec3 rb=vec3(.0105,.0115,.0145)*(.75+.5*n2)+vec3(.02,.022,.026)*smoothstep(.72,.95,n3)*n;
base=mix(base,rb,smoothstep(.6,-.6,sdm));base+=vec3(.05,.058,.075)*smoothstep(1.3,.2,abs(sdm+1.2))*.55;base*=1.-.35*smoothstep(5.,0.,sdm)*step(0.,sdm);}
float pool=smoothstep(1.25,0.,r);vec3 c=base*(.95+2.1*pool*pool)+vec3(.016,.024,.044)*pool;
c*=1.-s*.86;vec2 e=(uRm.zw-abs(vP-uRm.xy));float wl=min(e.x,e.y);c*=.7+.3*smoothstep(0.,60.,wl);
c=mix(c,vec3(.007,.011,.03),smoothstep(1.,2.6,r)*.8);gl_FragColor=vec4(sqrt(c),1.);}`;

// gym room behind the scene: the far walls of a big box around the floor (ray / box exit point), kept dark and low in contrast
// so the athlete stays the subject: mirror wall with panel seams, baseboard, dumbbell rack / squat rack / cable tower silhouettes,
// windows on the opposite wall, a thin accent line under the ceiling.
const GVS = `attribute vec2 aP;uniform vec3 uF,uRt,uUp;varying vec3 vD;varying vec2 vS;void main(){vD=uF+aP.x*uRt+aP.y*uUp;vS=aP;gl_Position=vec4(aP,0.,1.);}`;
const GFS = PREC + `varying vec3 vD;varying vec2 vS;uniform vec3 uEye;uniform vec4 uRm;
float bx(vec2 p,vec2 c,vec2 h){vec2 d=abs(p-c)-h;return max(d.x,d.y);}
float fl(float d,float w){return 1.-smoothstep(0.,w,d);}
void main(){vec3 d=normalize(vD),o=uEye-vec3(uRm.x,0.,uRm.y);vec3 hi=vec3(uRm.z,330.,uRm.w),lo=vec3(-uRm.z,-2.2,-uRm.w);
vec3 t3=(mix(lo,hi,step(0.,d))-o)/(d+vec3(1e-5));float t=min(t3.x,min(t3.y,t3.z));vec3 p=o+d*t;
vec3 c;float y=p.y+2.2;
if(t3.y<=t3.x&&t3.y<=t3.z){vec2 q=abs(fract(p.xz/150.)-.5);c=vec3(.03,.04,.07)+vec3(.1,.11,.13)*fl(max(q.x-.4,q.y-.08),.05)*step(0.,d.y);}
else{float xw=step(t3.x,t3.z),s=mix(p.x,p.z,xw),sd=mix(sign(d.z),sign(d.x),xw);
float W=mix(uRm.z,uRm.w,xw);
c=mix(vec3(.1,.145,.27),vec3(.07,.1,.2),smoothstep(0.,300.,y));
float mir=fl(bx(vec2(s,y),vec2(0.,96.),vec2(W-46.,72.)),1.5),win=0.,sil=0.;
if(sd<0.){float seam=1.-fl(abs(fract(s/104.)-.5)*104.-51.,1.2);
vec3 m=mix(vec3(.15,.215,.37),vec3(.105,.15,.275),smoothstep(24.,168.,y))+vec3(.05,.06,.08)*fl(abs(fract((s+y*.8)/260.)-.5)-.05,.12);
c=mix(c,m*(.72+.28*seam),mir);
if(xw<.5){float rk=fl(bx(vec2(s,y),vec2(-uRm.z*.52,38.),vec2(64.,1.6)),1.)+fl(bx(vec2(s,y),vec2(-uRm.z*.52,62.),vec2(64.,1.6)),1.)+fl(bx(vec2(abs(s+uRm.z*.52),y),vec2(60.,34.),vec2(2.2,36.)),1.);
float sx=abs(s+uRm.z*.52);vec2 g=vec2(fract(sx/17.)*17.-8.5,min(abs(y-47.),abs(y-71.)));rk+=fl(length(g)-5.6,1.)*step(sx,58.);
float pr=fl(bx(vec2(abs(s-uRm.z*.5)-38.,y),vec2(0.,68.),vec2(3.,70.)),1.)+fl(bx(vec2(s,y),vec2(uRm.z*.5,136.),vec2(41.,3.)),1.)+fl(bx(vec2(s,y),vec2(uRm.z*.5,84.),vec2(62.,1.3)),1.)
+fl(length(vec2(abs(s-uRm.z*.5)-56.,y-84.))-13.,1.);sil=min(1.,rk+pr);}
else{float tw=fl(bx(vec2(abs(s-uRm.w*.3)-17.,y),vec2(0.,80.),vec2(3.,82.)),1.)+fl(bx(vec2(s,y),vec2(uRm.w*.3,160.),vec2(22.,4.)),1.)+fl(bx(vec2(s,y),vec2(uRm.w*.3,40.),vec2(10.,40.)),1.)
+fl(bx(vec2(s,y),vec2(-uRm.w*.42,30.),vec2(46.,4.)),1.)+fl(bx(vec2(abs(s+uRm.w*.42)-36.,y),vec2(0.,15.),vec2(2.4,15.)),1.);sil=min(1.,tw);}
c=mix(c,vec3(.05,.072,.14),sil*.8);}
else{float wn=fl(bx(vec2(fract(s/170.)*170.-85.,y),vec2(0.,128.),vec2(58.,84.)),1.5);c=mix(c,mix(vec3(.13,.18,.3),vec3(.2,.25,.37),smoothstep(60.,210.,y)),wn*.8);
c=mix(c,vec3(.045,.063,.12),fl(abs(bx(vec2(fract(s/170.)*170.-85.,y),vec2(0.,128.),vec2(58.,84.)))-1.2,1.)*.9+wn*fl(abs(y-128.)-1.,1.)*.6);}
c=mix(c,vec3(.032,.045,.09),fl(y-9.,.8));
c+=vec3(.36,.5,.09)*fl(abs(y-218.)-1.1,1.)*.5+vec3(.05,.07,.012)*fl(abs(y-218.),26.);}
c*=mix(1.,.6,smoothstep(.6,1.5,length(vS)));
gl_FragColor=vec4(c,1.);}`;
// translucent "ghost" of the start / end position (range of motion): rim-lit shell, fades out as the athlete reaches that position
const HVS = `attribute vec3 aP,aNn;attribute float aW;uniform mat4 uVP;varying vec3 vN,vW;varying float vA;void main(){vW=aP;vN=aNn;vA=aW;gl_Position=uVP*vec4(aP,1.);}`;
const HFS = PREC + `varying vec3 vN,vW;varying float vA;uniform vec3 uEye,uCol;uniform float uA;
void main(){float nv=abs(dot(normalize(vN),normalize(uEye-vW))),rim=1.-nv;gl_FragColor=vec4(uCol,(.09+.42*rim*rim)*uA*vA);}`;

function program(gl, vs, fs, attrs) {
  const mk = (t, src) => { const s = gl.createShader(t); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error('shader: ' + gl.getShaderInfoLog(s)); return s; };
  const p = gl.createProgram(), a = mk(gl.VERTEX_SHADER, vs), b = mk(gl.FRAGMENT_SHADER, fs);
  gl.attachShader(p, a); gl.attachShader(p, b); attrs.forEach((n, i) => gl.bindAttribLocation(p, i, n)); gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error('link: ' + gl.getProgramInfoLog(p));
  gl.deleteShader(a); gl.deleteShader(b);
  const u = {}, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < n; i++) { const nm = gl.getActiveUniform(p, i).name; u[nm] = gl.getUniformLocation(p, nm); }
  return { p, u };
}
function persp(fov, asp, n, f) { const t = 1 / Math.tan(fov / 2); return [t / asp, 0, 0, 0, 0, t, 0, 0, 0, 0, (f + n) / (n - f), -1, 0, 0, 2 * f * n / (n - f), 0]; }
function lookAt(e, c) {
  const z = unit(sub(e, c)), x = unit(cross([0, 1, 0], z)), y = cross(z, x);
  return [x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -dot(x, e), -dot(y, e), -dot(z, e), 1];
}
function mmul(a, b) { const o = new Float32Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3]; return o; }
// canvas atlas: weight-stack number stickers (left quarter, 16 rows) + console screen (right, top half)
function atlas() {
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const g = c.getContext('2d');
  g.textAlign = 'center'; g.textBaseline = 'middle';
  for (let i = 0; i < 16; i++) {
    g.fillStyle = '#eef0f2'; g.beginPath(); g.roundRect ? g.roundRect(8, i * 16 + 3.5, 48, 9, 2.5) : g.rect(8, i * 16 + 3.5, 48, 9); g.fill();
    g.fillStyle = '#15171c'; g.font = '700 9px system-ui,Arial,sans-serif'; g.fillText(String((i + 1) * 5), 32, i * 16 + 8.5);
  }
  g.fillStyle = '#0a0d14'; g.fillRect(64, 0, 192, 128);
  g.strokeStyle = '#b6ff3c'; g.lineWidth = 7; g.lineCap = 'round'; g.beginPath(); g.arc(112, 62, 30, -Math.PI * .5, Math.PI * .95); g.stroke();
  g.strokeStyle = '#27324d'; g.beginPath(); g.arc(112, 62, 30, Math.PI * 1.05, Math.PI * 1.4); g.stroke();
  g.fillStyle = '#f2f5fa'; g.font = '700 22px system-ui,Arial,sans-serif'; g.fillText('24', 112, 60);
  g.fillStyle = '#8fa0c4'; g.font = '700 9px system-ui,Arial,sans-serif'; g.fillText('MIN', 112, 76);
  g.textAlign = 'left';
  [['#b6ff3c', 150], ['#4fb4ff', 96], ['#ff7a59', 122]].forEach(([col, wd], i) => {
    g.fillStyle = '#1b2438'; g.fillRect(160, 28 + i * 30, 84, 8); g.fillStyle = col; g.fillRect(160, 28 + i * 30, wd * .5, 8);
    g.fillStyle = '#c9d3e8'; g.font = '700 10px system-ui,Arial,sans-serif'; g.fillText(['5.2 km', '312 kcal', '128 bpm'][i], 160, 20 + i * 30);
  });
  return c;
}

let _ok = null;
export function supports3D() {
  if (_ok != null) return _ok;
  try {
    const c = document.createElement('canvas'), gl = c.getContext('webgl', { failIfMajorPerformanceCaveat: false });
    _ok = !!gl; gl && gl.getExtension('WEBGL_lose_context')?.loseContext();
  } catch (e) { _ok = false; }
  return _ok;
}

const ICON = {
  pause: '<svg viewBox="0 0 16 16"><rect x="3.5" y="3" width="3.2" height="10" rx="1"/><rect x="9.3" y="3" width="3.2" height="10" rx="1"/></svg>',
  play: '<svg viewBox="0 0 16 16"><path d="M4.5 2.8v10.4a.6.6 0 0 0 .9.5l8.2-5.2a.6.6 0 0 0 0-1L5.4 2.3a.6.6 0 0 0-.9.5z"/></svg>',
  ghost: '<svg viewBox="0 0 16 16"><circle cx="5.2" cy="3.4" r="2"/><path d="M3 6.6h4.4v8H3z" /><g opacity=".45"><circle cx="11" cy="6.4" r="2"/><path d="M8.8 9.4h4.4v5.2H8.8z"/></g></svg>',
  pin: '<svg viewBox="0 0 16 16"><path d="M8 1.2a4.6 4.6 0 0 0-4.6 4.6c0 3.3 4.6 9 4.6 9s4.6-5.7 4.6-9A4.6 4.6 0 0 0 8 1.2zm0 6.4a1.8 1.8 0 1 1 0-3.6 1.8 1.8 0 0 1 0 3.6z"/></svg>',
};
const VIEWS = { side: [0, 9], front: [78, 11], back: [-102, 11], free: [40, 24] }; // front/back sit slightly off-axis so equipment in line with the body doesn't hide it
const SHN = 256; // shadow map size

// Live viewers, oldest first. Browsers allow only a handful of WebGL contexts per page (and each costs GPU memory), so at most
// MAX_LIVE exist at a time: mounting another one evicts the oldest (its owner falls back to the 2D drawing via opts.onEvict).
const LIVE = [], MAX_LIVE = 2;
export const liveCount = () => LIVE.length;
const lsGet = (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : v; } catch (e) { return d; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch (e) { } };
export const MUS_LABEL = { quads: 'Quads', hams: 'Hamstrings', glutes: 'Glutes', calves: 'Calves', chest: 'Chest', abs: 'Abs', lats: 'Lats', midback: 'Mid back', adductors: 'Inner thighs', lowback: 'Lower back', delts: 'Shoulders', biceps: 'Biceps', triceps: 'Triceps', traps: 'Traps', obliques: 'Obliques', forearms: 'Forearms' };

// deps: { solve, mix } from figure.js (2D pose solver / interpolation).
// opts: { cue(text), onLost(), onEvict(), hud(state, timeline), tempo: 'e-p-c', reps }
export function mount3D(container, anim, a3, deps, opts = {}) {
  a3 = a3 || {};
  while (LIVE.length >= MAX_LIVE) LIVE[0].evict();
  const root = document.createElement('div'); root.className = 'f3d';
  const cv = document.createElement('canvas'); cv.className = 'f3d-cv'; cv.setAttribute('role', 'img'); cv.setAttribute('aria-label', 'Exercise animation, 3D. Drag to rotate, pinch to zoom, double-tap to reset.'); root.appendChild(cv);
  const gl = cv.getContext('webgl', { antialias: true, alpha: true, stencil: false, depth: true, powerPreference: 'low-power' });
  if (!gl) throw new Error('no webgl');
  const body = getBody(), res = [];
  let prog, bprog, sprog, sbprog, qprog, fprog, gprog, hprog, meshes, fbuf, bdyn, bstat, bidx, texA, texN, shT, shF;
  const bverts = new Float32Array(body.nv * 6), bst = new Float32Array(body.stat);
  bst.set(body.stat);
  { const g = glowWeights(a3.mus, a3.musSide || 0); for (let i = 0; i < body.nv; i++) bst[i * 7 + 1] = g[i]; }
  { const H = body.inst.head, m = H.T.meta; for (let i = 0; i < H.T.nv; i++) bst[(H.v + i) * 7 + 1] = Math.abs(m[i * 3 + 2]); } // head: |angle from the face midline| for the painted face
  try {
    prog = program(gl, VS, FS, ['aC', 'aN']); sprog = program(gl, VS, SFS, ['aC', 'aN']);
    bprog = program(gl, BVS, BFS, ['aP', 'aNn', 'aK', 'aCl']); sbprog = program(gl, SBVS, SFS, ['aP']);
    qprog = program(gl, QVS, QFS, ['aP']); fprog = program(gl, FVS, FFS, ['aP']); gprog = program(gl, GVS, GFS, ['aP']); hprog = program(gl, HVS, HFS, ['aP', 'aNn', 'aW']);
    const buf = (target, data, usage) => { const b = gl.createBuffer(); gl.bindBuffer(target, b); gl.bufferData(target, data, usage || gl.STATIC_DRAW); res.push(() => gl.deleteBuffer(b)); return b; };
    meshes = [meshRBox(6), meshCyl(28, 3), meshHex()].map(m => ({ c: buf(gl.ARRAY_BUFFER, m.C), n: buf(gl.ARRAY_BUFFER, m.N), i: buf(gl.ELEMENT_ARRAY_BUFFER, m.I), count: m.I.length }));
    fbuf = buf(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]));
    bdyn = buf(gl.ARRAY_BUFFER, bverts, gl.DYNAMIC_DRAW); bstat = buf(gl.ARRAY_BUFFER, bst); bidx = buf(gl.ELEMENT_ARRAY_BUFFER, body.idx);
    const tex = (src, w, h, rep, mip) => {
      const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
      if (w) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, src); else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src);
      const wr = rep ? gl.REPEAT : gl.CLAMP_TO_EDGE;
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wr); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wr);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mip ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
      if (mip) gl.generateMipmap(gl.TEXTURE_2D);
      res.push(() => gl.deleteTexture(t)); return t;
    };
    texA = tex(atlas(), 0, 0, false, true);
    const nz = new Uint8Array(64 * 64 * 4); let sd = 1234567;
    for (let i = 0; i < nz.length; i++) { sd = (sd * 1103515245 + 12345) & 0x7fffffff; nz[i] = sd >> 16 & 255; }
    texN = tex(nz, 64, 64, true, true);
    shT = [0, 1].map(() => tex(null, SHN, SHN)); shF = shT.map(t => { const f = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0); res.push(() => gl.deleteFramebuffer(f)); return f; });
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error('fbo');
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    for (const p of [prog, sprog, bprog, sbprog, qprog, fprog, gprog, hprog]) res.push(() => gl.deleteProgram(p.p));
  } catch (e) { gl.getExtension('WEBGL_lose_context')?.loseContext(); throw e; }

  /* ----- poses / props ----- */
  // a3.xf = { from, to, up, fwd }: rigid placement of the whole figure (S-space). The pose is authored upright in the sagittal plane
  // as usual; the solved joints and the skinned body are then moved so that `from` lands on `to`, the figure's up axis (hip->neck
  // of an upright pose) points along `up` and its facing direction along `fwd` (side-lying exercises such as the side plank).
  const toW = J => { const o = {}; for (const k of JK) o[k] = W(J[k]); return o; };
  const XF = a3.xf ? (() => {
    const u = unit(a3.xf.up), f0 = a3.xf.fwd, f = unit(sub(f0, mul(u, dot(f0, u)))), r = cross(u, f), o = a3.xf.from, t = a3.xf.to;
    const M = [f, mul(u, -1), r]; // images of the S-space axes x (forward), y (down), z (right)
    const pt = p => { const d = [p[0] - o[0], p[1] - o[1], (p[2] || 0) - (o[2] || 0)]; return [0, 1, 2].map(k => t[k] + M[0][k] * d[0] + M[1][k] * d[1] + M[2][k] * d[2]); };
    const g = [1, -1, 1], Mw = M.map((c, i) => c.map((v, k) => v * g[i] * g[k])), ow = W(o), tw = W(t); // same transform in world space (y up)
    // a3.xf.bend = { ang: J => degrees, contact: [x,y,z] }: side bend at the waist for side-lying work (side plank hip raise). The
    // supporting (far) arm stays where it is, the trunk + head + free arm turn about the supporting shoulder (so the hip sinks
    // toward the floor) and the legs turn about the hip just enough to keep `contact` (the edge of the lower shoe) on the floor.
    // All parts move rigidly, so segment lengths are unchanged; only the pelvis skin is blended between trunk and legs.
    let bend = null;
    if (a3.xf.bend) {
      const dn = [0, -M[1][1], M[2][1]], C0 = W(a3.xf.bend.contact), grp = new Uint8Array(body.nv), wl = new Float32Array(body.nv); // dn: world "down" in the figure's own (Y up, Z right) frame
      for (const nm in body.inst) {
        const I = body.inst[nm], g = /^(leg|up|sole)/.test(nm) ? 1 : /^(armL|palm-1|fin-1|thumb-1)/.test(nm) ? 2 : 0;
        for (let i = 0; i < I.T.nv; i++) { grp[I.v + i] = g; wl[I.v + i] = g === 1 ? 1 : nm === 'torso' ? .55 * (1 - ((t) => { t = clamp((t - 2) / 14, 0, 1); return t * t * (3 - 2 * t); })(I.T.meta[i * 3 + 1])) : 0; }
      }
      const KL = /^(hj|knee|foot|toe)/, KF = /^(elbowB|handB)$/;
      bend = {
        // state for one frame from the upright joints Jw (world frame): trunk rotation b about the shoulder, leg rotation g about the hip
        at(J, Jw) {
          const b = a3.xf.bend.ang(J) * D2R, cb = Math.cos(b), sb = Math.sin(b), S = Jw.shB, H = Jw.hip;
          const hy = S[1] + (H[1] - S[1]) * cb - (H[2] - S[2]) * sb, hz = S[2] + (H[1] - S[1]) * sb + (H[2] - S[2]) * cb;
          const vy = C0[1] - H[1], vz = C0[2] - H[2], A = vy * dn[1] + vz * dn[2], B = vy * dn[2] - vz * dn[1], K = (C0[1] - hy) * dn[1] + (C0[2] - hz) * dn[2];
          const a0 = Math.atan2(B, A), da = Math.acos(clamp(K / Math.hypot(A, B), -1, 1)), g = Math.abs(a0 + da) < Math.abs(a0 - da) ? a0 + da : a0 - da;
          return { cb, sb, S, H, hy, hz, cg: Math.cos(g), sg: Math.sin(g) };
        },
        // moves p (and a direction n, if given) in place: w = share of the leg transform (1 legs, 0 trunk)
        mv(B, p, o, w, n) {
          const y = p[o + 1], z = p[o + 2];
          let ty = B.S[1] + (y - B.S[1]) * B.cb - (z - B.S[2]) * B.sb, tz = B.S[2] + (y - B.S[1]) * B.sb + (z - B.S[2]) * B.cb;
          if (w > 0) { const ly = B.hy + (y - B.H[1]) * B.cg - (z - B.H[2]) * B.sg, lz = B.hz + (y - B.H[1]) * B.sg + (z - B.H[2]) * B.cg; ty += (ly - ty) * w; tz += (lz - tz) * w; }
          p[o + 1] = ty; p[o + 2] = tz;
          if (n) { const c = B.cb + (B.cg - B.cb) * w, q = B.sb + (B.sg - B.sb) * w, ny = p[o + 4], nz = p[o + 5]; p[o + 4] = ny * c - nz * q; p[o + 5] = ny * q + nz * c; }
        },
        joint(B, k, p) { if (KF.test(k)) return p; const w = W(p); bend.mv(B, w, 0, KL.test(k) ? 1 : 0); return [w[0] + 130, 170 - w[1], w[2]]; },
        grp, wl,
      };
    }
    const verts = (b, B) => {
      for (let i = 0, v = 0; i < b.length; i += 6, v++) {
        if (B && bend.grp[v] !== 2) bend.mv(B, b, i, bend.wl[v], 1);
        const x = b[i] - ow[0], y = b[i + 1] - ow[1], z = b[i + 2] - ow[2], nx = b[i + 3], ny = b[i + 4], nz = b[i + 5];
        for (let k = 0; k < 3; k++) { b[i + k] = tw[k] + Mw[0][k] * x + Mw[1][k] * y + Mw[2][k] * z; b[i + 3 + k] = Mw[0][k] * nx + Mw[1][k] * ny + Mw[2][k] * nz; }
      }
    };
    return { pt, verts, bend };
  })() : null;
  const src = a3.anim ? Object.assign({}, anim, a3.anim) : anim;
  const poses = src.poses, np = poses.length;
  // the 2D drawing may foreshorten arms (armLen); the 3D figure has real depth, so it always solves with the full limb lengths
  const full = p => p.armLen || p.armLenB || p.legLen || p.legLenB || p.torsoLen ? Object.assign({}, p, { armLen: null, armLenB: null, legLen: null, legLenB: null, torsoLen: null }) : p;
  const s2 = poses.map(p => deps.solve(full(p)));
  const ovs = poses.map((_, i) => resolve(s2[i], Object.assign({}, a3.all, a3.poses && a3.poses[i])));
  const tline = timeline(src, { tempo: opts.tempo, reps: opts.reps });
  // Planted contacts: the 2D in-betweens are forward-kinematic (joint targets are blended, then the segment lengths re-applied),
  // which lets a hand or foot wander a few units between two poses even when both poses put it on the same spot. Where the 3D
  // target of a hand / foot is the same in two neighbouring poses it is held exactly there for the whole transition.
  const PK = ['hand', 'handB', 'foot', 'footB'];
  const absT = poses.map((_, i) => { const o = {}; for (const k of PK.concat('elbow', 'elbowB', 'knee', 'kneeB')) o[k] = [s2[i][k][0] + ovs[i][k][0], s2[i][k][1] + ovs[i][k][1], ovs[i][k][2]]; return o; });
  const pins = new Map();
  const pinOf = (a, b) => {
    const key = a * 64 + b; let p = pins.get(key);
    if (p === undefined) { p = null; for (const k of PK) if (vlen(sub(absT[a][k], absT[b][k])) < .8) (p = p || {})[k] = lerp3(absT[a][k], absT[b][k], .5); pins.set(key, p); }
    return p;
  };
  // secondary motion. Head: the eyes follow the load a little; the head tips (in the sagittal plane, at most ~6 degrees) by a share
  // of how far the direction neck -> hands has turned since the start position, so pose 0 is exactly as authored. a3.gaze: false = off.
  const handAng = J => { const x = (J.hand[0] + J.handB[0]) / 2 - J.neck[0], y = (J.hand[1] + J.handB[1]) / 2 - J.neck[1], l = Math.hypot(x, y); return [Math.atan2(y, x), clamp((l - 10) / 12, 0, 1)]; };
  const gazeRef = a3.gaze === false || a3.xf ? null : handAng(pose3D(s2[0], ovs[0]))[0];
  const GZ = 6.5 * D2R;
  const gaze = J => {
    if (gazeRef == null) return;
    const [an, wt] = handAng(J); let d = an - gazeRef; d -= Math.round(d / (2 * Math.PI)) * 2 * Math.PI;
    d = clamp(d * .14, -GZ, GZ) * wt * wt * (3 - 2 * wt);
    if (Math.abs(d) < 1e-4) return;
    const c = Math.cos(d), q = Math.sin(d), x = J.head[0] - J.neck[0], y = J.head[1] - J.neck[1];
    J.head = [J.neck[0] + x * c - y * q, J.neck[1] + x * q + y * c, 0];
  };
  let lift = 0, air = 0; // breathing: shoulder-girdle rise (units) and chest expansion (-1..1), see frame()
  const poseAt = (a, b, e) => {
    const s = e <= 0 ? s2[a] : e >= 1 ? s2[b] : deps.solve(full(deps.mix(poses[a], poses[b], e)));
    let pin = e > 0 && e < 1 ? pinOf(a, b) : null;
    // a3.lin = ['hand', ...]: these contacts travel in a straight line between the two poses' 3D targets instead of following the 2D in-between
    if (a3.lin && e > 0 && e < 1) { pin = Object.assign({}, pin); for (const k of a3.lin) pin[k] = lerp3(absT[a][k], absT[b][k], e); }
    const J = pose3D(s, e <= 0 ? ovs[a] : e >= 1 ? ovs[b] : mixD(ovs[a], ovs[b], e), pin, lift);
    gaze(J);
    J.focus = s.focus; J.t = a + (b - a) * e;
    if (XF) {
      const r = J.raw = {}; for (const k of JK) r[k] = J[k];
      r.t = J.t; r.miss = J.miss; r.missB = J.missB; r.twist = J.twist;
      const B = J.bendS = XF.bend ? XF.bend.at(J, toW(r)) : null;
      for (const k of JK) J[k] = XF.pt(B ? XF.bend.joint(B, k, r[k]) : r[k]);
    }
    return J;
  };
  const ctx = { anim: src, J: poses.map((_, i) => poseAt(i, i, 0)) };
  const statics = a3.st ? a3.st(P, ctx).flat(3).filter(Boolean) : [];
  const dynItems = J => a3.dyn ? a3.dyn(P, J, ctx).flat(3).filter(Boolean) : [];
  const frameItems = statics.slice(); // reused every frame: statics first, the moving equipment appended after them
  // hand pose per side: grip around a bar / open hand on a surface / relaxed (S-space vectors, mirrored for the far side)
  const sv = (v, sg) => Array.isArray(v) ? [v[0], -v[1], (v[2] || 0) * sg] : v;
  const handOf = (J, x) => {
    let g = a3['grip' + x] ?? a3.grip;
    if (typeof g === 'function') g = g(J, x);
    if (!g) return {};
    const sg = x ? -1 : 1;
    return { ax: sv(g.ax, sg), pn: sv(g.pn, sg), dir: sv(g.dir, sg), r: g.r, flat: g.flat, d: g.d, curl: g.curl };
  };
  // a3.footY = S-space y of a raised surface the feet stand on (step, calf block); a3.spine = spinal flexion (number or J => number)
  const footY = a3.footY != null ? 170 - a3.footY : FLOOR_Y;
  const bodyOpts = J => ({ hands: { '': handOf(J, ''), B: handOf(J, 'B') }, breath: .024 * air, floorY: footY, plant: a3.plant, twist: J.twist || 0, heel: a3.footY != null, spine: typeof a3.spine === 'function' ? a3.spine(J) : a3.spine || 0 });

  // Scene bounds over the whole movement -> camera framing. Three boxes: the athlete (every pose and the in-betweens), the
  // moving equipment (bar, dumbbells, handles, sled) and the static equipment. The camera frames the athlete exactly and only
  // part of what sticks out beyond them (a3.fit = [moving, static] shares, default [.7, .45]): a wide bar, a long machine base or
  // a tall weight-stack tower may run off the edge of the picture, which keeps the person large instead of shrinking them to fit
  // metal. a3.zoom (<1 = closer) and a3.look = [dx, dy, dz] (world units) fine-tune single exercises.
  const mkBox = () => [[1e9, 1e9, 1e9], [-1e9, -1e9, -1e9]];
  const growB = (B, p, r) => { for (let k = 0; k < 3; k++) { B[0][k] = Math.min(B[0][k], p[k] - r); B[1][k] = Math.max(B[1][k], p[k] + r); } };
  const growI = (B, it) => {
    if (it.nb) return;
    const M = it.M, r = Math.max(it.r[0], it.r[1]);
    for (let k = 0; k < 3; k++) {
      const e = Math.abs(M[k]) * it.h[0] + Math.abs(M[4 + k]) * it.h[1] + Math.abs(M[8 + k]) * it.h[2] + r;
      B[0][k] = Math.min(B[0][k], M[12 + k] - e); B[1][k] = Math.max(B[1][k], M[12 + k] + e);
    }
  };
  const bF = mkBox(), bD = mkBox(), bS = mkBox(), bA = mkBox();
  for (let i = 0; i < np; i++) for (const e of i < np - 1 ? [0, .5] : [0]) {
    const J = e ? poseAt(i, i + 1, e) : ctx.J[i], Jw = toW(J);
    for (const k of JK) growB(bF, Jw[k], k === 'head' ? 10.5 : /^(hand|toe)/.test(k) ? 4.5 : 7);
    for (const it of dynItems(J)) growI(bD, it);
  }
  for (const it of statics) growI(bS, it);
  const fitK = a3.fit || [.7, .45], bmin = [0, 0, 0], bmax = [0, 0, 0];
  for (let k = 0; k < 3; k++) {
    bmin[k] = bF[0][k] - fitK[0] * Math.max(0, bF[0][k] - bD[0][k]); bmax[k] = bF[1][k] + fitK[0] * Math.max(0, bD[1][k] - bF[1][k]);
    bmin[k] = Math.min(bmin[k], bF[0][k] - fitK[1] * Math.max(0, bF[0][k] - bS[0][k])); bmax[k] = Math.max(bmax[k], bF[1][k] + fitK[1] * Math.max(0, bS[1][k] - bF[1][k]));
    bA[0][k] = Math.min(bF[0][k], bD[0][k], bS[0][k]); bA[1][k] = Math.max(bF[1][k], bD[1][k], bS[1][k]);
  }
  bmin[1] = FLOOR_Y;
  const ctr = add(mul(add(bmin, bmax), .5), a3.look || [0, 0, 0]), hx = (bmax[0] - bmin[0]) / 2, hy = (bmax[1] - bmin[1]) / 2, hz = (bmax[2] - bmin[2]) / 2, zoomK = a3.zoom || 1;
  const fc = mul(add(bmin, bmax), .5), flo = sub(bF[0], fc), fhi = sub(bF[1], fc); // figure box relative to the fit centre
  // floor disc and shadow map still cover everything that is drawn
  const actr = mul(add(bA[0], bA[1]), .5), ahx = (bA[1][0] - bA[0][0]) / 2, ahz = (bA[1][2] - bA[0][2]) / 2;
  const floorR = Math.max(170, Math.hypot(ahx, ahz) * 1.5 + 50), shS = Math.hypot(ahx, ahz) + 34;
  // room: far walls well outside everything that is drawn
  const roomX = Math.max(430, ahx + 300), roomZ = Math.max(380, ahz + 280);
  // rubber mat under machines / benches / racks (not where the exercise brings its own mat)
  const matR = statics.length && bS[1][0] - bS[0][0] > 30 && !statics.some(it => it.mn === 'mat') && a3.floorMat !== false
    ? [(bS[0][0] + bS[1][0]) / 2, (bS[0][2] + bS[1][2]) / 2, (bS[1][0] - bS[0][0]) / 2 + 12, Math.max((bS[1][2] - bS[0][2]) / 2 + 12, 30)] : [0, 0, 0, 0];
  // ghosts of the start and end position (range of motion): the body skinned once in each, drawn as translucent shells
  const ghosts = [];
  if (tline.mode === 'stroke' && a3.ghost !== false) {
    const d0 = ctx.J[0], d1 = ctx.J[np - 1];
    let mv = 0; for (const k2 of JK) mv = Math.max(mv, vlen(sub(d0[k2], d1[k2])));
    if (mv > 9) for (const [i, J] of [[0, d0], [np - 1, d1]]) {
      const R = J.raw || J, vb = new Float32Array(body.nv * 6);
      poseBody(toW(R), bodyOpts(R), vb); if (XF) XF.verts(vb, J.bendS);
      const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, vb, gl.STATIC_DRAW); res.push(() => gl.deleteBuffer(b));
      ghosts.push({ t: i, buf: b, vb });
    }
    if (ghosts.length) { // only the parts of the body that actually travel are drawn (a still torso would just blur the athlete)
      const wv = new Float32Array(body.nv), A = ghosts[0].vb, B = ghosts[1].vb;
      for (let v = 0, o = 0; v < body.nv; v++, o += 6) { const t = clamp((Math.hypot(A[o] - B[o], A[o + 1] - B[o + 1], A[o + 2] - B[o + 2]) - 2.5) / 9, 0, 1); wv[v] = t * t * (3 - 2 * t); }
      const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, wv, gl.STATIC_DRAW); res.push(() => gl.deleteBuffer(b));
      ghosts.w = b; ghosts.forEach(g => { g.vb = null; });
    }
  }
  // a3.scroll = ground travel per pose step (walking on the spot): the floor pattern and a marked lane slide past under the feet
  const laneW = a3.scroll ? a3.lane || 30 : 0, laneS = a3.scroll ? Math.abs(a3.scroll) * 4 : 1;
  let scrollX = 0, scrollT = null;

  /* ----- state ----- */
  const FOV = 26 * D2R;
  let w = 0, h = 0, dpr = 1;
  let playing = true, speed = lsGet('forge.figspeed', '1') === '.5' ? .5 : 1;
  let cur = { a: 0, b: 0, e: 0 };
  let ghostOn = lsGet('forge.figghost', '1') !== '0', tipsOn = false, tipsT = 0, dprK = 1, slow = 0, emaDt = 16;
  let view = 'side', yaw = 14 * D2R, pitch = 9 * D2R, zoom = 1, vyaw = 0, vpitch = 0, sweepT = 0, zoomT = 1;
  let camOff = [0, 0, 0], dragging = false, dirty = true, raf = 0, last = 0, visible = true, dead = false, clock = 0;
  const cue = i => { if (opts.cue && poses[i].cue) opts.cue(poses[i].cue); };
  cue(0);

  function advance(dt) {
    const st = tline.advance(dt);
    cur.a = st.a; cur.b = st.b; cur.e = st.e;
    if (st.cue >= 0) cue(st.cue);
    // breathing: with a tempo the lungs fill while lowering and empty on the lift, otherwise slow free breathing
    const tg = st.air == null ? Math.sin(clock * .0021) * .5 : st.air * 2 - 1, kf = 1 - Math.exp(-dt / 260);
    air += (tg - air) * kf; lift = air * .45;
    if (opts.hud) opts.hud(st, tline);
  }

  function camera() {
    const asp = w / h, tf = Math.tan(FOV / 2);
    const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
    // exact fit of the scene box into the safe area (the top/bottom strips hold the view chips and the cue text)
    const kx = tf * asp * .95, ky = tf * .84;
    let dist = 0;
    // two boxes: the figure itself is fitted exactly (with its depth toward the camera); the wider figure + equipment box only
    // counts 40% of its depth, so a bar end or machine base pointing at the camera does not push the whole view away
    for (let i = 0; i < 16; i++) {
      const fg = i & 8, x = fg ? (i & 1 ? fhi[0] : flo[0]) : (i & 1 ? hx : -hx), y = fg ? (i & 2 ? fhi[1] : flo[1]) : (i & 2 ? hy : -hy), z = fg ? (i & 4 ? fhi[2] : flo[2]) : (i & 4 ? hz : -hz);
      const px = x * cy - z * sy, py = -x * sp * sy + y * cp - z * sp * cy, pz = (x * sy * cp + y * sp + z * cy * cp) * (fg ? 1 : .4);
      dist = Math.max(dist, pz + Math.abs(px) / kx, pz + Math.abs(py) / ky);
    }
    dist *= zoom * zoomK;
    const c = add(ctr, camOff), eye = [c[0] + dist * Math.sin(yaw) * cp, c[1] + dist * sp, c[2] + dist * Math.cos(yaw) * cp];
    const fw = unit(sub(c, eye)), rt = unit(cross(fw, [0, 1, 0])), upv = cross(rt, fw);
    return { eye, fw, rt: mul(rt, tf * asp), up: mul(upv, tf), vp: mmul(persp(FOV, asp, Math.max(8, dist * .08), dist * 4 + 2400), lookAt(eye, c)) };
  }

  // shadow projection: world -> shadow-map clip space, looking straight down with a slight shear along the key light
  const LS = unit([.2, 1, .24]), kx = LS[0] / LS[1], kz = LS[2] / LS[1];
  const SHM = new Float32Array([1 / shS, 0, 0, 0, -kx / shS, -kz / shS, 0, 0, 0, 1 / shS, 0, 0, (kx * FLOOR_Y - actr[0]) / shS, (kz * FLOOR_Y - actr[2]) / shS, 0, 1]);
  const ID3 = [0, 0, 0, 0];

  function bindMesh(m) {
    gl.bindBuffer(gl.ARRAY_BUFFER, m.c); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, m.n); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, m.i);
  }
  function drawItems(items, pr, lit) {
    gl.useProgram(pr.p);
    gl.enableVertexAttribArray(0); gl.enableVertexAttribArray(1); gl.disableVertexAttribArray(2); gl.disableVertexAttribArray(3);
    let bound = -1;
    for (const it of items) {
      if (!lit && it.ns) continue;
      if (it.mesh !== bound) bindMesh(meshes[bound = it.mesh]);
      gl.uniformMatrix4fv(pr.u.uM, false, it.M); gl.uniform3fv(pr.u.uH, it.h); gl.uniform2fv(pr.u.uR, it.r);
      if (lit) {
        gl.uniform3fv(pr.u.uCol, it.c); gl.uniform4f(pr.u.uMt, it.ro, it.me, it.tx, it.sk); gl.uniform3fv(pr.u.uHf, it.h); gl.uniform2fv(pr.u.uRf, it.r);
        if (it.tx) gl.uniform4fv(pr.u.uTp, it.tp || ID3);
      }
      gl.drawElements(gl.TRIANGLES, meshes[it.mesh].count, gl.UNSIGNED_SHORT, 0);
    }
  }
  function bindBody(lit) {
    gl.bindBuffer(gl.ARRAY_BUFFER, bdyn);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 24, 0);
    if (lit) {
      gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 24, 12);
      gl.bindBuffer(gl.ARRAY_BUFFER, bstat);
      gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 4, gl.FLOAT, false, 28, 0);
      gl.enableVertexAttribArray(3); gl.vertexAttribPointer(3, 3, gl.FLOAT, false, 28, 16);
    } else { gl.disableVertexAttribArray(1); gl.disableVertexAttribArray(2); gl.disableVertexAttribArray(3); }
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, bidx);
  }
  const GRP = [['torso', SKIN, 0, 0], ['head', BODY_COL.hair, 3, 0], ['limbs', SKIN, 0, 0], ['shoes', BODY_COL.lace, 2, .62]];

  function draw() {
    if (dead || !w || gl.isContextLost()) return;
    const J = poseAt(cur.a, cur.b, cur.e), cam = camera(), items = frameItems;
    items.length = statics.length;
    if (a3.dyn) for (const it of dynItems(J)) items.push(it);
    poseBody(toW(J.raw || J), bodyOpts(J.raw || J), bverts);
    if (XF) XF.verts(bverts, J.bendS);
    gl.bindBuffer(gl.ARRAY_BUFFER, bdyn); gl.bufferSubData(gl.ARRAY_BUFFER, 0, bverts);
    gl.disable(gl.CULL_FACE); gl.disable(gl.DEPTH_TEST); gl.depthMask(false);
    // 1. contact-shadow map: coverage of everything seen from above, then a separable blur
    gl.bindFramebuffer(gl.FRAMEBUFFER, shF[0]); gl.viewport(0, 0, SHN, SHN);
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.useProgram(sprog.p); gl.uniformMatrix4fv(sprog.u.uVP, false, SHM); gl.uniform1f(sprog.u.uA, .6);
    drawItems(items, sprog, false);
    gl.useProgram(sbprog.p); gl.uniformMatrix4fv(sbprog.u.uVP, false, SHM); gl.uniform1f(sbprog.u.uA, .5);
    bindBody(false); gl.drawElements(gl.TRIANGLES, body.idx.length, gl.UNSIGNED_SHORT, 0);
    gl.disable(gl.BLEND);
    gl.useProgram(qprog.p); gl.bindBuffer(gl.ARRAY_BUFFER, fbuf); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.activeTexture(gl.TEXTURE0); gl.uniform1i(qprog.u.uT, 0);
    for (let i = 0; i < 2; i++) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, shF[1 - i]); gl.bindTexture(gl.TEXTURE_2D, shT[i]);
      gl.uniform2f(qprog.u.uD, i ? 0 : 1.15 / SHN, i ? 1.15 / SHN : 0);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
    // 2. scene
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, cv.width, cv.height);
    gl.depthMask(true); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); gl.depthMask(false);
    gl.useProgram(gprog.p); gl.bindBuffer(gl.ARRAY_BUFFER, fbuf); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.uniform3fv(gprog.u.uEye, cam.eye); gl.uniform3fv(gprog.u.uF, cam.fw); gl.uniform3fv(gprog.u.uRt, cam.rt); gl.uniform3fv(gprog.u.uUp, cam.up);
    gl.uniform4f(gprog.u.uRm, actr[0], actr[2], roomX, roomZ);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, shT[0]);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, texN);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, texA);
    gl.useProgram(fprog.p);
    gl.uniformMatrix4fv(fprog.u.uVP, false, cam.vp); gl.uniform4f(fprog.u.uC, actr[0], FLOOR_Y, actr[2], floorR);
    gl.uniform4f(fprog.u.uRm, actr[0], actr[2], roomX, roomZ); gl.uniform4fv(fprog.u.uMat, matR);
    if (laneW) { // ground travelled: follows the pose timeline (also backwards / when scrubbed), wrapped to a whole number of noise tiles
      const per = (src.cycle ? np - 1 : np) || 1; let d = scrollT == null ? 0 : J.t - scrollT; scrollT = J.t;
      if (src.cycle) d -= Math.round(d / per) * per;
      scrollX = (scrollX + d * a3.scroll) % (laneS * 128);
    }
    gl.uniform3f(fprog.u.uLn, laneW, scrollX, laneS);
    gl.uniform4f(fprog.u.uSc, actr[0], actr[2], .5 / shS, 1); gl.uniform1i(fprog.u.uSh, 2); gl.uniform1i(fprog.u.uNz, 1);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.enable(gl.DEPTH_TEST); gl.depthMask(true);
    gl.useProgram(prog.p);
    gl.uniformMatrix4fv(prog.u.uVP, false, cam.vp); gl.uniform3fv(prog.u.uEye, cam.eye);
    gl.uniform1i(prog.u.uTex, 0); gl.uniform1i(prog.u.uNz, 1); gl.uniform1f(prog.u.uTime, clock * .001); gl.uniform4fv(prog.u.uTp, ID3);
    drawItems(items, prog, true);
    gl.useProgram(bprog.p);
    gl.uniformMatrix4fv(bprog.u.uVP, false, cam.vp); gl.uniform3fv(bprog.u.uEye, cam.eye); gl.uniform1i(bprog.u.uNz, 1);
    bindBody(true);
    const pulse = .5 + .5 * Math.sin(clock * .0048);
    for (const [g, cB, mB, stripe] of GRP) {
      gl.uniform3fv(bprog.u.uColB, cB); gl.uniform4f(bprog.u.uB, mB, stripe, g === 'head' ? -1 : a3.mus ? 1 : 0, pulse);
      gl.drawElements(gl.TRIANGLES, body.groups[g][1], gl.UNSIGNED_SHORT, body.groups[g][0] * 2);
    }
    gl.disableVertexAttribArray(2); gl.disableVertexAttribArray(3);
    if (ghostOn && ghosts.length) { // range-of-motion ghosts: each fades out while the athlete is near that position
      const u = (np > 1 ? J.t / (np - 1) : 0);
      gl.useProgram(hprog.p); gl.uniformMatrix4fv(hprog.u.uVP, false, cam.vp); gl.uniform3fv(hprog.u.uEye, cam.eye); gl.uniform3f(hprog.u.uCol, .78, .9, 1);
      gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE); gl.depthFunc(gl.LEQUAL);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, bidx);
      // the athlete always stays in front: their depth is pushed to the near plane first, so a ghost only shows beside them
      gl.colorMask(false, false, false, false); gl.depthFunc(gl.ALWAYS); gl.depthRange(0, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, bdyn); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 24, 0); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 24, 12);
      gl.drawElements(gl.TRIANGLES, body.idx.length, gl.UNSIGNED_SHORT, 0);
      gl.colorMask(true, true, true, true); gl.depthFunc(gl.LEQUAL); gl.depthRange(0, 1);
      gl.enableVertexAttribArray(2); gl.bindBuffer(gl.ARRAY_BUFFER, ghosts.w); gl.vertexAttribPointer(2, 1, gl.FLOAT, false, 0, 0);
      for (const g of ghosts) {
        const d = Math.abs(u - (g.t ? 1 : 0)), a = clamp((d - .14) / .4, 0, 1);
        if (a <= 0) continue;
        gl.uniform1f(hprog.u.uA, a * a * (3 - 2 * a));
        gl.bindBuffer(gl.ARRAY_BUFFER, g.buf); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 24, 0); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 24, 12);
        // depth first, then colour: only the outer shell shows, not every layer of the body behind it
        gl.colorMask(false, false, false, false); gl.depthMask(true); gl.drawElements(gl.TRIANGLES, body.idx.length, gl.UNSIGNED_SHORT, 0);
        gl.colorMask(true, true, true, true); gl.depthMask(false); gl.drawElements(gl.TRIANGLES, body.idx.length, gl.UNSIGNED_SHORT, 0);
      }
      gl.depthFunc(gl.LESS); gl.disable(gl.BLEND); gl.depthMask(true); gl.disableVertexAttribArray(2);
    }
    placeMarks(items, cam);
    dirty = false;
  }
  // set-up markers: equipment items tagged `mk: 'label'` (weight pin, seat height...) get a small callout over the picture
  const marks = [];
  function placeMarks(items, cam) {
    let n = 0;
    if (tipsOn) for (const it of items) {
      if (!it.mk) continue;
      const M = it.M, V = cam.vp, x = M[12], y = M[13], z = M[14];
      const cw = V[3] * x + V[7] * y + V[11] * z + V[15]; if (cw <= 0) continue;
      const sx = ((V[0] * x + V[4] * y + V[8] * z + V[12]) / cw * .5 + .5) * w, sy = (.5 - (V[1] * x + V[5] * y + V[9] * z + V[13]) / cw * .5) * h;
      if (sx < 4 || sx > w - 4 || sy < 30 || sy > h - 26) continue;
      let m = marks[n];
      if (!m) { m = marks[n] = document.createElement('div'); m.className = 'f3d-mark'; m.innerHTML = '<i></i><span></span>'; root.appendChild(m); }
      if (m._t !== it.mk) { m._t = it.mk; m.lastChild.textContent = it.mk; }
      m.style.transform = `translate(${sx.toFixed(1)}px,${sy.toFixed(1)}px)`; m.classList.toggle('l', sx > w * .6); m.hidden = false; n++;
    }
    for (let i = n; i < marks.length; i++) marks[i].hidden = true;
  }

  function resize() {
    const r = root.getBoundingClientRect();
    if (!r.width || !r.height) return;
    // resolution: device pixels up to 2x and ~0.9 Mpx; dprK drops when the phone cannot keep up (see frame())
    dpr = Math.max(1, Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(9e5 / (r.width * r.height))) * dprK);
    w = r.width; h = r.height;
    const pw = Math.round(w * dpr), ph = Math.round(h * dpr);
    if (cv.width !== pw || cv.height !== ph) { cv.width = pw; cv.height = ph; }
    dirty = true; draw();
  }

  let lastNow = 0;
  const calm = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  function frame(now) {
    raf = 0;
    if (dead) return;
    if (!root.isConnected) { api.destroy(); return; }
    const dt = Math.min(64, last ? now - last : 16); last = now;
    if (!w) resize();
    if (playing) { advance(dt * speed); clock += dt; dirty = true; }
    // adaptive resolution: a second of frames slower than ~25 fps -> render fewer pixels (down to 1x), never back up
    if (last && now - lastNow < 200) { emaDt += (now - lastNow - emaDt) * .08; slow = emaDt > 40 ? slow + 1 : 0; if (slow > 24 && dprK > .5) { dprK -= .25; slow = 0; emaDt = 16; resize(); } }
    lastNow = now;
    if (tipsOn && tipsT && now > tipsT) { tipsOn = false; tipsT = 0; syncUI(); dirty = true; }
    // camera motion
    if (!dragging) {
      if (view === 'free' && !goal) {
        if (Math.abs(vyaw) + Math.abs(vpitch) > 1e-5) {
          yaw += vyaw * dt; pitch = clamp(pitch + vpitch * dt, 2 * D2R, 80 * D2R);
          const fr = Math.pow(.994, dt); vyaw *= fr; vpitch *= fr; dirty = true;
        }
      } else {
        const tg = goal || VIEWS[view];
        let ty = tg[0] * D2R, tp = tg[1] * D2R;
        if (view === 'side' && !calm) { sweepT += dt; ty = (14 + 22 * Math.sin(sweepT * .00042)) * D2R; } // slow camera sweep (not with reduced motion)
        let dy = ty - yaw; dy -= Math.round(dy / (2 * Math.PI)) * 2 * Math.PI;
        const kk = 1 - Math.pow(.992, dt);
        if (Math.abs(dy) > 1e-3 || Math.abs(tp - pitch) > 1e-3) { yaw += dy * kk; pitch += (tp - pitch) * kk; dirty = true; } else goal = null;
      }
      if (Math.abs(zoomT - zoom) > 1e-4) { zoom += (zoomT - zoom) * (1 - Math.pow(.99, dt)); dirty = true; }
    }
    if (dirty) draw();
    schedule();
  }
  function schedule() { if (!raf && !dead && visible && !document.hidden) raf = requestAnimationFrame(frame); }

  /* ----- UI ----- */
  const ui = document.createElement('div');
  ui.innerHTML = `<div class="f3d-views" role="group" aria-label="Camera view">${['side', 'front', 'back', 'free'].map(v => `<button type="button" data-v="${v}">${v[0].toUpperCase() + v.slice(1)}</button>`).join('')}</div>
<div class="f3d-ctl"><button type="button" data-a="play" aria-label="Pause">${ICON.pause}</button><button type="button" data-a="speed" aria-label="Playback speed">1×</button><button type="button" data-a="ghost" aria-label="Show range of motion">${ICON.ghost}</button><button type="button" data-a="tips" aria-label="Show set-up points">${ICON.pin}</button></div>
<div class="f3d-hint">Drag to rotate · pinch to zoom</div>`;
  while (ui.firstChild) root.appendChild(ui.firstChild);
  const vbtns = [...root.querySelectorAll('[data-v]')], bPlay = root.querySelector('[data-a=play]'), bSpeed = root.querySelector('[data-a=speed]'), bGhost = root.querySelector('[data-a=ghost]'), bTips = root.querySelector('[data-a=tips]'), hint = root.querySelector('.f3d-hint');
  const syncUI = () => {
    vbtns.forEach(b => b.classList.toggle('on', b.dataset.v === view));
    bPlay.innerHTML = playing ? ICON.pause : ICON.play; bPlay.setAttribute('aria-label', playing ? 'Pause' : 'Play');
    bSpeed.textContent = speed === 1 ? '1×' : '½×'; bSpeed.classList.toggle('on', speed !== 1); bSpeed.setAttribute('aria-label', speed === 1 ? 'Playback speed: normal. Switch to slow motion' : 'Playback speed: slow motion. Switch to normal');
    bGhost.hidden = !ghosts.length; bGhost.classList.toggle('on', ghostOn); bGhost.setAttribute('aria-pressed', ghostOn);
    bTips.hidden = !hasMarks; bTips.classList.toggle('on', tipsOn); bTips.setAttribute('aria-pressed', tipsOn);
  };
  let goal = null;
  // set-up callouts (weight pin, seat height...) show for the first seconds, then on demand (pin button)
  const hasMarks = statics.concat(dynItems(ctx.J[0])).some(it => it.mk);
  if (hasMarks && opts.tips !== false) { tipsOn = true; tipsT = performance.now() + 6500; }
  function setView(v) {
    goal = v === 'free' && view !== 'free' ? VIEWS.free : null;
    view = v; vyaw = vpitch = 0; sweepT = 0;
    if (v !== 'free') zoomT = 1;
    syncUI(); dirty = true; schedule();
  }
  const on = (el, ev, fn, o) => { el.addEventListener(ev, fn, o); offs.push(() => el.removeEventListener(ev, fn, o)); };
  const offs = [];
  on(root.querySelector('.f3d-views'), 'click', e => { const b = e.target.closest('[data-v]'); if (b) { setView(b.dataset.v); hideHint(); } });
  on(bPlay, 'click', () => { playing = !playing; last = 0; syncUI(); schedule(); });
  on(bSpeed, 'click', () => { speed = speed === 1 ? .5 : 1; lsSet('forge.figspeed', speed === 1 ? '1' : '.5'); syncUI(); });
  on(bGhost, 'click', () => { ghostOn = !ghostOn; lsSet('forge.figghost', ghostOn ? '1' : '0'); syncUI(); dirty = true; schedule(); });
  on(bTips, 'click', () => { tipsOn = !tipsOn; tipsT = 0; syncUI(); dirty = true; schedule(); });
  let hintT = setTimeout(() => hint.classList.add('off'), 4200);
  const hideHint = () => { clearTimeout(hintT); hint.classList.add('off'); };

  // pointer orbit / pinch / wheel / double-tap
  const pts = new Map();
  let pinch0 = 0, zoom0 = 1, moved = 0, downT = 0, lastTap = 0, lastMoveT = 0;
  on(cv, 'pointerdown', e => {
    try { cv.setPointerCapture(e.pointerId); } catch (_) { }
    pts.set(e.pointerId, [e.clientX, e.clientY]);
    if (pts.size === 1) { moved = 0; downT = e.timeStamp; }
    if (pts.size === 2) { const p = [...pts.values()]; pinch0 = Math.hypot(p[0][0] - p[1][0], p[0][1] - p[1][1]) || 1; zoom0 = zoom; }
    dragging = true; goal = null; vyaw = vpitch = 0; hideHint(); e.preventDefault();
  });
  on(cv, 'pointermove', e => {
    const p = pts.get(e.pointerId); if (!p) return;
    const dx = e.clientX - p[0], dy = e.clientY - p[1];
    pts.set(e.pointerId, [e.clientX, e.clientY]);
    if (pts.size === 1) {
      moved += Math.abs(dx) + Math.abs(dy);
      if (moved < 4) return;
      if (view !== 'free') { view = 'free'; syncUI(); }
      const dt = Math.max(8, e.timeStamp - lastMoveT); lastMoveT = e.timeStamp;
      const ay = -dx * .0105, ap = dy * .0085;
      yaw += ay; pitch = clamp(pitch + ap, 2 * D2R, 80 * D2R);
      vyaw = vyaw * .4 + ay / dt * .6; vpitch = vpitch * .4 + ap / dt * .6;
    } else if (pts.size === 2) {
      const q = [...pts.values()], d = Math.hypot(q[0][0] - q[1][0], q[0][1] - q[1][1]) || 1;
      zoom = zoomT = clamp(zoom0 * pinch0 / d, .45, 1.7); moved = 99;
      if (view !== 'free') { view = 'free'; syncUI(); }
    }
    dirty = true; schedule();
  });
  const up = e => {
    if (!pts.delete(e.pointerId)) return;
    if (pts.size === 0) {
      dragging = false;
      if (e.timeStamp - lastMoveT > 90) vyaw = vpitch = 0;
      vyaw = clamp(vyaw, -.012, .012); vpitch = clamp(vpitch, -.012, .012);
      if (moved < 6 && e.timeStamp - downT < 320 && e.type === 'pointerup') {
        if (e.timeStamp - lastTap < 340) { lastTap = 0; zoomT = 1; setView('side'); } else lastTap = e.timeStamp;
      }
    } else if (pts.size === 1) { moved = 99; }
    schedule();
  };
  on(cv, 'pointerup', up); on(cv, 'pointercancel', up);
  on(cv, 'wheel', e => { e.preventDefault(); zoom = zoomT = clamp(zoom * Math.exp(e.deltaY * .0015), .45, 1.7); if (view !== 'free') { view = 'free'; syncUI(); } hideHint(); dirty = true; schedule(); }, { passive: false });
  on(cv, 'webglcontextlost', e => { e.preventDefault(); if (!dead && opts.onLost) setTimeout(opts.onLost, 0); });
  on(document, 'visibilitychange', () => { last = 0; schedule(); });
  const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null;
  const io = typeof IntersectionObserver !== 'undefined' ? new IntersectionObserver(es => { visible = es[es.length - 1].isIntersecting; last = 0; schedule(); }) : null;

  container.appendChild(root);
  ro && ro.observe(root); io && io.observe(root);
  syncUI(); resize(); schedule();
  if (opts.hud) opts.hud(tline.state, tline);

  const api = {
    canvas: cv, el: root,
    destroy() {
      if (dead) return; dead = true;
      const li = LIVE.indexOf(api); if (li >= 0) LIVE.splice(li, 1);
      cancelAnimationFrame(raf); raf = 0; clearTimeout(hintT); ro && ro.disconnect(); io && io.disconnect(); offs.forEach(f => f());
      try { res.forEach(f => f()); gl.getExtension('WEBGL_lose_context')?.loseContext(); } catch (e) { }
      cv.width = cv.height = 1; root.remove();
    },
    evict() { const f = opts.onEvict || opts.onLost; api.destroy(); if (f) f(); },
    timeline: tline, mus: a3.mus || null, setGhost(v) { ghostOn = !!v; syncUI(); dirty = true; schedule(); }, setTips(v) { tipsOn = !!v; tipsT = 0; syncUI(); dirty = true; schedule(); },
    pause() { playing = false; syncUI(); }, play() { playing = true; last = 0; syncUI(); schedule(); },
    setSpeed(s) { speed = s; syncUI(); }, setView(v) { setView(v); },
    get state() { return { view, yaw: yaw / D2R, pitch: pitch / D2R, zoom, playing, speed, running: !!raf, visible, dpr, ghost: ghostOn && ghosts.length > 0, tips: tipsOn, live: LIVE.length }; },
    // test hooks: render one exact frame synchronously
    snap(idxF, yawDeg, pitchDeg, z, off) {
      camOff = off || [0, 0, 0]; playing = false; view = 'free'; vyaw = vpitch = 0; yaw = yawDeg * D2R; pitch = (pitchDeg ?? 9) * D2R; zoom = zoomT = z || 1;
      const a = Math.min(Math.floor(idxF), np - 1), b = Math.min(a + 1, np - 1); cur = { a, b, e: idxF - a };
      if (!w) resize(); draw(); return cv;
    },
    joints(idxF) { const a = Math.min(Math.floor(idxF), np - 1), b = Math.min(a + 1, np - 1); return poseAt(a, b, idxF - a); },
    // contact check: how far hands/feet end up from their requested targets (IK clamped = target out of reach), sampled along the timeline
    check() {
      const bad = [];
      for (let i = 0; i < np; i++) for (const f of i < np - 1 ? [0, .5] : [0]) {
        const J = api.joints(i + f), m = [J.miss[0], J.miss[1], J.missB[0], J.missB[1]].map(x => +x.toFixed(2));
        if (Math.max(...m) > 1.5) bad.push({ pose: i + f, handFoot: m });
      }
      return bad;
    },
    // rough cost of one full frame (pose + skinning + shadow map + scene), ms
    bench(n = 30) { const px = new Uint8Array(4), t = performance.now(); for (let i = 0; i < n; i++) { clock += 16; draw(); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); } return (performance.now() - t) / n; },
    // CPU-only part of a frame (pose solve + equipment items + skinning), ms
    benchCPU(n = 200) { const t = performance.now(); for (let i = 0; i < n; i++) { const J = poseAt(0, Math.min(1, np - 1), .37); statics.concat(dynItems(J)); poseBody(toW(J), bodyOpts(J), bverts); } return (performance.now() - t) / n; },
    np, items: () => statics.length + dynItems(ctx.J[0]).length,
    // geometry probe for dev/anim-sanity.js: solved joints (S-space), every equipment item, the skinned body (world space) at pose time idxF
    probe(idxF) {
      const J = api.joints(idxF), R = J.raw || J;
      poseBody(toW(R), bodyOpts(R), bverts); if (XF) XF.verts(bverts, J.bendS);
      return { J, raw: R, items: statics.concat(dynItems(J)), verts: bverts, inst: body.inst, floorY: FLOOR_Y, footY, grips: { '': handOf(R, ''), B: handOf(R, 'B') }, box: { fig: bF, dyn: bD, st: bS, fit: [bmin, bmax] } };
    },
  };
  LIVE.push(api);
  return api;
}
