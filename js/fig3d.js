// 3D orbit viewer for the exercise animations.
// Renderer choice: a small purpose-built WebGL1 renderer instead of a vendored three.js. The whole scene is made of
// two analytic primitives (rounded box / capsule / sphere = one mesh, bevelled cylinder = another) that are shaped in the
// vertex shader, so we need ~20KB of code instead of ~700KB, no parse/startup cost on a phone WebView, nothing to fetch,
// and ~150 tiny draw calls per frame. Lighting is a stylised hemisphere + key + rim model with planar stencil shadows.
// The mannequin is derived from the existing 2D side-view poses (x,y = sagittal plane) plus lateral (z) rules and the
// per-exercise overrides / 3D props in js/anim3d.js (window.ANIMS3D).
// Authoring space ("S-space"): x,y exactly as in the 2D viewBox (y down, floor y=170), z = lateral, +z = near side
// (the figure's right). World space: X = x-130, Y = 170-y, Z = z.

const D2R = Math.PI / 180;
export const SW = 19, HW = 9;            // shoulder / hip-joint half widths
const L1 = 35, L2 = 33, A1 = 27, A2 = 25; // thigh, shin, upper arm, forearm (same as 2D LEN)
const FLOOR_Y = -2.2;                     // world Y of the floor (2D soles end ~2px below y=170)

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
const ease = t => t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

/* ---------- primitives (inputs in S-space) ---------- */
const hex = h => [parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255];
const COL = {
  fig: hex('#e9edf5'), joint: hex('#c9d1e2'), visor: hex('#26314f'), frame: hex('#7c8aa8'), pad: hex('#36446c'), weight: hex('#465273'),
  metal: hex('#b9c4da'), dark: hex('#1d2439'), acc: hex('#b6ff3c'), belt: hex('#1b2236'), mat: hex('#1f3152'),
};
function basis(Yv, hint) {
  const Y = unit(Yv);
  let Z = hint || [0, 0, 1];
  Z = sub(Z, mul(Y, dot(Z, Y)));
  if (vlen(Z) < 1e-3) { Z = [1, 0, 0]; Z = sub(Z, mul(Y, dot(Z, Y))); }
  Z = unit(Z);
  return [cross(Y, Z), Y, Z];
}
function item(mesh, B, T, h, r, c, o) {
  const [X, Y, Z] = B;
  const it = { mesh, M: new Float32Array([X[0], X[1], X[2], 0, Y[0], Y[1], Y[2], 0, Z[0], Z[1], Z[2], 0, T[0], T[1], T[2], 1]), h, r, c: c || COL.frame, g: 0, sp: .12 };
  return o ? Object.assign(it, o) : it;
}
const P = {
  col: COL, add, sub, mul, unit, lerp: lerp3, vlen, D2R,
  // capsule from a to b, radius r0 at a and r1 at b
  cap(a, b, r0, c, r1, o) {
    const A = W(a), Bw = W(b), d = sub(Bw, A), L = vlen(d);
    return item(0, basis(L > 1e-6 ? d : [0, 1, 0]), mul(add(A, Bw), .5), [0, L / 2, 0], [r0, r1 ?? r0], c, o);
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
    return item(1, basis([axis[0], -axis[1], axis[2] || 0]), W(c0), [R - bv, th / 2 - bv, R - bv], [bv, bv], c, o);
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
  const sw = o.sh ?? SW, hw = o.hipw ?? HW, D = { sw, hw, toeOut: o.toeOut || 0, toeOutB: o.toeOutB ?? o.toeOut ?? 0 };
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
export function pose3D(s, D) {
  const J = { hip: [s.hip[0], s.hip[1], 0], neck: [s.neck[0], s.neck[1], 0], head: [s.head[0], s.head[1], 0] };
  const tg = k => [s[k][0] + D[k][0], s[k][1] + D[k][1], D[k][2]];
  for (const [sg, x] of [[1, ''], [-1, 'B']]) {
    const sh = [J.neck[0], J.neck[1], sg * D.sw];
    const [el, hd] = ik(sh, tg('hand' + x), A1, A2, tg('elbow' + x), [-1, 1, 0]);
    J['sh' + x] = sh; J['elbow' + x] = el; J['hand' + x] = hd;
    const hj = [J.hip[0], J.hip[1], sg * D.hw];
    const [kn, ft] = ik(hj, tg('foot' + x), L1, L2, tg('knee' + x), [1, 0, 0]);
    J['hj' + x] = hj; J['knee' + x] = kn; J['foot' + x] = ft;
    const t2 = s['toe' + x], f2 = s['foot' + x], tv = [t2[0] - f2[0], t2[1] - f2[1]], out = D['toeOut' + x] * D2R;
    J['toe' + x] = [ft[0] + tv[0] * Math.cos(out), ft[1] + tv[1], ft[2] + sg * Math.abs(tv[0]) * Math.sin(out)];
    J['miss' + x] = [vlen(sub(hd, tg('hand' + x))), vlen(sub(ft, tg('foot' + x)))];
  }
  return J;
}

/* ---------- mannequin ---------- */
function body(J, out) {
  const F = COL.fig, G = { g: 1 }, N = { g: 0 };
  const u = unit(sub(J.neck, J.hip)), f = [-u[1], u[0], 0];
  const at = (k, fw) => add(add(J.hip, mul(u, k)), mul(f, fw || 0));
  out.push(
    P.slab(at(-7.5, -1), at(9, -1), 16.5, 29, 7.5, F, G),      // pelvis
    P.slab(at(4), at(27), 13.5, 24.5, 6.5, F, G),              // waist
    P.slab(at(19, .8), at(47.5, .8), 17.5, 34, 8.2, F, G),     // ribcage
  );
  const uh = unit(sub(J.head, J.neck)), fh = [-uh[1], uh[0], 0];
  out.push(P.cap(add(J.neck, mul(u, 1)), sub(J.head, mul(uh, 4)), 4.3, COL.joint, 4.1, N));
  out.push(P.slab(sub(J.head, mul(uh, 10.2)), add(J.head, mul(uh, 10.4)), 18.4, 16.6, 8.2, F, N));
  const vc = add(add(J.head, mul(fh, 6.6)), mul(uh, 1.2));
  out.push(P.slab(sub(vc, mul(uh, 3.4)), add(vc, mul(uh, 3.4)), 6, 13.4, 3, COL.visor, { g: 0, sp: .5 }));
  for (const x of ['', 'B']) {
    const sh = J['sh' + x], el = J['elbow' + x], hd = J['hand' + x];
    const fd = unit(sub(hd, el));
    out.push(P.sph(sh, 6.4, F, G), P.cap(sh, el, 5.5, F, 4.4, G), P.cap(el, sub(hd, mul(fd, 3)), 4.3, F, 3.2, G),
      P.cap(sub(hd, mul(fd, 1)), add(hd, mul(fd, 3.6)), 3.5, COL.joint, 3.1, N));
    const hj = J['hj' + x], kn = J['knee' + x], ft = J['foot' + x], toe = J['toe' + x];
    const td = unit(sub(toe, ft));
    out.push(P.cap(hj, kn, 7.9, F, 5.7, G), P.cap(kn, ft, 5.5, F, 3.8, G),
      P.slab(sub(ft, mul(td, 3.4)), add(toe, mul(td, 1.2)), 5.2, 7.4, 2.6, COL.joint, N));
  }
  return out;
}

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
const VS = `attribute vec3 aC,aN;uniform mat4 uVP,uM,uS;uniform vec3 uH;uniform vec2 uR;varying vec3 vN,vW;
void main(){float r=mix(uR.x,uR.y,aC.y*.5+.5);vec4 w=uS*(uM*vec4(aC*uH+aN*r,1.));vW=w.xyz;vN=(uM*vec4(aN,0.)).xyz;gl_Position=uVP*w;}`;
const FS = `precision mediump float;varying vec3 vN,vW;uniform vec3 uCol,uEye;uniform vec4 uF0,uF1;uniform vec4 uP;// uP: glow, pulse, focus z-scale, spec
uniform float uSh;
void main(){if(uSh>0.){gl_FragColor=vec4(0.,0.,0.,uSh);return;}
vec3 N=normalize(vN),V=normalize(uEye-vW),L=normalize(vec3(.42,.8,.48));
float d=max(dot(N,L)*.62+.38,0.);d*=d;
vec3 hemi=mix(vec3(.2,.23,.37),vec3(.6,.65,.78),N.y*.5+.5);
float nv=max(dot(N,V),0.),rim=pow(1.-nv,3.);
float sp=pow(max(dot(N,normalize(L+V)),0.),36.)*uP.w;
vec3 c=uCol*(hemi*.84+d*.66)+rim*vec3(.24,.32,.55)*.6+sp;
if(uP.x>0.){vec3 a=vW-uF0.xyz,b=vW-uF1.xyz;a.z*=uP.z;b.z*=uP.z;
float g=min(1.,exp(-dot(a,a)/(uF0.w*uF0.w))+exp(-dot(b,b)/(uF1.w*uF1.w)))*uP.x;
vec3 lime=vec3(.714,1.,.235);c=mix(c,lime*(.55+.45*d+.2*rim),g*(.5+.3*uP.y))+lime*g*rim*.3;}
gl_FragColor=vec4(c,1.);}`;
const FVS = `attribute vec2 aP;uniform mat4 uVP;uniform vec4 uC;varying vec2 vP;void main(){vP=aP*uC.w;gl_Position=uVP*vec4(uC.x+vP.x,uC.y,uC.z+vP.y,1.);}`;
const FFS = `#extension GL_OES_standard_derivatives : enable
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
varying vec2 vP;uniform vec4 uC;uniform vec2 uO;uniform float uD;
void main(){float d=length(vP)/uC.w;float fade=smoothstep(1.,.2,d);vec2 q=(vP+uO)/20.;
#ifdef GL_OES_standard_derivatives
vec2 g=abs(fract(q-.5)-.5)/max(fwidth(q),vec2(1e-4));float ln=(1.-min(min(g.x,g.y),1.))*uD;
#else
vec2 g=abs(fract(q-.5)-.5);float ln=step(min(g.x,g.y),.03)*uD;
#endif
float a=fade*(.42+ln*.34);vec3 c=mix(vec3(.075,.105,.2),vec3(.36,.47,.74),ln*.75);gl_FragColor=vec4(c*a,a);}`;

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
};
const VIEWS = { side: [0, 9], front: [78, 11], back: [-102, 11], free: [40, 24] }; // front/back sit slightly off-axis so equipment in line with the body doesn't hide it

// deps: { solve, mix } from figure.js (2D pose solver / interpolation). opts: { cue(text), onLost() }
export function mount3D(container, anim, a3, deps, opts = {}) {
  a3 = a3 || {};
  const root = document.createElement('div'); root.className = 'f3d';
  const cv = document.createElement('canvas'); cv.className = 'f3d-cv'; cv.setAttribute('role', 'img'); cv.setAttribute('aria-label', 'Exercise animation, 3D. Drag to rotate, pinch to zoom, double-tap to reset.'); root.appendChild(cv);
  const gl = cv.getContext('webgl', { antialias: true, alpha: true, stencil: true, depth: true, powerPreference: 'low-power' });
  if (!gl) throw new Error('no webgl');
  let prog, fprog, meshes, fbuf;
  try {
    gl.getExtension('OES_standard_derivatives');
    prog = program(gl, VS, FS, ['aC', 'aN']); fprog = program(gl, FVS, FFS, ['aP']);
    meshes = [meshRBox(6), meshCyl(32, 3)].map(m => {
      const c = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, c); gl.bufferData(gl.ARRAY_BUFFER, m.C, gl.STATIC_DRAW);
      const n = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, n); gl.bufferData(gl.ARRAY_BUFFER, m.N, gl.STATIC_DRAW);
      const i = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, i); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, m.I, gl.STATIC_DRAW);
      return { c, n, i, count: m.I.length };
    });
    fbuf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, fbuf); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  } catch (e) { gl.getExtension('WEBGL_lose_context')?.loseContext(); throw e; }

  /* ----- poses / props ----- */
  const src = a3.anim ? Object.assign({}, anim, a3.anim) : anim;
  const poses = src.poses, np = poses.length;
  const s2 = poses.map(p => deps.solve(p));
  const ovs = poses.map((_, i) => resolve(s2[i], Object.assign({}, a3.all, a3.poses && a3.poses[i])));
  const order = src.cycle ? Array.from({ length: np - 1 }, (_, i) => i) : (() => { const a = []; for (let i = 0; i < np; i++) a.push(i); for (let i = np - 2; i >= 1; i--) a.push(i); return a; })();
  const dur = src.dur || 1300;
  const poseAt = (a, b, e) => {
    const s = e <= 0 ? s2[a] : e >= 1 ? s2[b] : deps.solve(deps.mix(poses[a], poses[b], e));
    const J = pose3D(s, e <= 0 ? ovs[a] : e >= 1 ? ovs[b] : mixD(ovs[a], ovs[b], e));
    J.focus = s.focus; J.t = a + (b - a) * e;
    return J;
  };
  const ctx = { anim: src, J: poses.map((_, i) => poseAt(i, i, 0)) };
  const statics = a3.st ? a3.st(P, ctx).filter(Boolean) : [];
  const dynItems = J => a3.dyn ? a3.dyn(P, J, ctx).filter(Boolean) : [];
  const frameItems = J => { const o = statics.slice(); body(J, o); const d = dynItems(J); for (const it of d) o.push(it); return o; };

  // scene bounds over the whole movement -> camera framing
  const bmin = [1e9, 1e9, 1e9], bmax = [-1e9, -1e9, -1e9];
  for (const J of ctx.J) for (const it of frameItems(J)) {
    if (it.nb) continue;
    const M = it.M, r = Math.max(it.r[0], it.r[1]);
    for (let k = 0; k < 3; k++) {
      const e = Math.abs(M[k]) * it.h[0] + Math.abs(M[4 + k]) * it.h[1] + Math.abs(M[8 + k]) * it.h[2] + r;
      bmin[k] = Math.min(bmin[k], M[12 + k] - e); bmax[k] = Math.max(bmax[k], M[12 + k] + e);
    }
  }
  bmin[1] = FLOOR_Y;
  const ctr = mul(add(bmin, bmax), .5), hx = (bmax[0] - bmin[0]) / 2, hy = (bmax[1] - bmin[1]) / 2, hz = (bmax[2] - bmin[2]) / 2;
  const floorR = Math.max(150, Math.hypot(hx, hz) * 1.45 + 40);

  /* ----- state ----- */
  const FOV = 26 * D2R;
  let w = 0, h = 0, dpr = 1;
  let k = 0, tl = 0, playing = true, speed = 1, cued = -1;
  let cur = { a: order[0], b: order[0], e: 0 };
  let view = 'side', yaw = 14 * D2R, pitch = 9 * D2R, zoom = 1, vyaw = 0, vpitch = 0, sweepT = 0, zoomT = 1;
  let dragging = false, dirty = true, raf = 0, last = 0, visible = true, dead = false, clock = 0;
  const cue = i => { if (opts.cue && poses[i].cue) opts.cue(poses[i].cue); };
  cue(order[0]);

  function advance(dt) {
    tl += dt;
    for (let guard = 0; guard < 8; guard++) {
      const a = order[k % order.length], b = order[(k + 1) % order.length], hold = poses[a].hold || 0;
      if (tl < hold) { cur = { a, b, e: 0 }; return; }
      if (cued !== k) { cued = k; cue(b); }
      const tt = Math.min(1, (tl - hold) / dur);
      cur = { a, b, e: src.cycle ? tt : ease(tt) };
      if (tt < 1) return;
      tl -= hold + dur; k++;
    }
  }

  function camera() {
    const asp = w / h, tf = Math.tan(FOV / 2);
    const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
    // exact fit of the scene box into the safe area (the top/bottom strips hold the view chips and the cue text)
    const kx = tf * asp * .95, ky = tf * .84;
    let dist = 0;
    for (let i = 0; i < 8; i++) {
      const x = (i & 1 ? hx : -hx), y = (i & 2 ? hy : -hy), z = (i & 4 ? hz : -hz);
      const px = x * cy - z * sy, py = -x * sp * sy + y * cp - z * sp * cy, pz = x * sy * cp + y * sp + z * cy * cp;
      dist = Math.max(dist, pz + Math.abs(px) / kx, pz + Math.abs(py) / ky);
    }
    dist *= zoom;
    const eye = [ctr[0] + dist * Math.sin(yaw) * cp, ctr[1] + dist * sp, ctr[2] + dist * Math.cos(yaw) * cp];
    return { eye, vp: mmul(persp(FOV, asp, Math.max(8, dist * .08), dist * 4 + 800), lookAt(eye, ctr)) };
  }

  const LS = unit([.22, 1, .28]);
  const SH = new Float32Array([1, 0, 0, 0, -LS[0] / LS[1], 0, -LS[2] / LS[1], 0, 0, 0, 1, 0, LS[0] / LS[1] * FLOOR_Y, FLOOR_Y + .08, LS[2] / LS[1] * FLOOR_Y, 1]);
  const ID = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);

  function draw() {
    if (dead || !w || gl.isContextLost()) return;
    const J = poseAt(cur.a, cur.b, cur.e), items = frameItems(J), cam = camera();
    gl.viewport(0, 0, cv.width, cv.height);
    gl.clearColor(0, 0, 0, 0); gl.clearStencil(0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT | gl.STENCIL_BUFFER_BIT);
    gl.disable(gl.CULL_FACE); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    // floor
    gl.disable(gl.DEPTH_TEST); gl.depthMask(false);
    gl.useProgram(fprog.p); gl.bindBuffer(gl.ARRAY_BUFFER, fbuf);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0); gl.disableVertexAttribArray(1);
    gl.uniformMatrix4fv(fprog.u.uVP, false, cam.vp); gl.uniform4f(fprog.u.uC, ctr[0], FLOOR_Y, ctr[2], floorR);
    gl.uniform2f(fprog.u.uO, ctr[0], ctr[2]); gl.uniform1f(fprog.u.uD, 1);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    // objects: shadow pass (stencil keeps overlapping shadows from stacking), then lit pass
    gl.useProgram(prog.p);
    gl.uniformMatrix4fv(prog.u.uVP, false, cam.vp); gl.uniform3fv(prog.u.uEye, cam.eye);
    const fr = a3.fr || 12, fz = a3.fz;
    let f0 = [0, -9999, 0], f1 = f0;
    if (J.focus) { f0 = W([J.focus[0], J.focus[1], fz ?? 8]); f1 = W([J.focus[0], J.focus[1], -(fz ?? 8)]); }
    gl.uniform4f(prog.u.uF0, f0[0], f0[1], f0[2], fr); gl.uniform4f(prog.u.uF1, f1[0], f1[1], f1[2], fr);
    const pulse = .5 + .5 * Math.sin(clock * .0048);
    for (let pass = 0; pass < 2; pass++) {
      if (pass === 0) {
        gl.enable(gl.STENCIL_TEST); gl.stencilFunc(gl.EQUAL, 0, 0xff); gl.stencilOp(gl.KEEP, gl.KEEP, gl.INCR);
        gl.uniformMatrix4fv(prog.u.uS, false, SH); gl.uniform1f(prog.u.uSh, .34);
      } else {
        gl.disable(gl.STENCIL_TEST); gl.enable(gl.DEPTH_TEST); gl.depthMask(true); gl.disable(gl.BLEND);
        gl.uniformMatrix4fv(prog.u.uS, false, ID); gl.uniform1f(prog.u.uSh, 0);
      }
      let bound = -1;
      for (const it of items) {
        if (pass === 0 && it.ns) continue;
        if (it.mesh !== bound) {
          const m = meshes[bound = it.mesh];
          gl.bindBuffer(gl.ARRAY_BUFFER, m.c); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
          gl.bindBuffer(gl.ARRAY_BUFFER, m.n); gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 0, 0);
          gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, m.i);
        }
        gl.uniformMatrix4fv(prog.u.uM, false, it.M); gl.uniform3fv(prog.u.uH, it.h); gl.uniform2fv(prog.u.uR, it.r);
        if (pass) { gl.uniform3fv(prog.u.uCol, it.c); gl.uniform4f(prog.u.uP, J.focus ? it.g : 0, pulse, fz != null ? 1 : .55, it.sp); }
        gl.drawElements(gl.TRIANGLES, meshes[it.mesh].count, gl.UNSIGNED_SHORT, 0);
      }
    }
    dirty = false;
  }

  function resize() {
    const r = root.getBoundingClientRect();
    if (!r.width || !r.height) return;
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    w = r.width; h = r.height;
    const pw = Math.round(w * dpr), ph = Math.round(h * dpr);
    if (cv.width !== pw || cv.height !== ph) { cv.width = pw; cv.height = ph; }
    dirty = true; draw();
  }

  function frame(now) {
    raf = 0;
    if (dead) return;
    if (!root.isConnected) { api.destroy(); return; }
    const dt = Math.min(64, last ? now - last : 16); last = now;
    if (!w) resize();
    if (playing) { advance(dt * speed); clock += dt; dirty = true; }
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
        if (view === 'side') { sweepT += dt; ty = (14 + 22 * Math.sin(sweepT * .00042)) * D2R; }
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
<div class="f3d-ctl"><button type="button" data-a="play" aria-label="Pause">${ICON.pause}</button><button type="button" data-a="speed" aria-label="Playback speed">1×</button></div>
<div class="f3d-hint">Drag to rotate · pinch to zoom</div>`;
  while (ui.firstChild) root.appendChild(ui.firstChild);
  const vbtns = [...root.querySelectorAll('[data-v]')], bPlay = root.querySelector('[data-a=play]'), bSpeed = root.querySelector('[data-a=speed]'), hint = root.querySelector('.f3d-hint');
  const syncUI = () => {
    vbtns.forEach(b => b.classList.toggle('on', b.dataset.v === view));
    bPlay.innerHTML = playing ? ICON.pause : ICON.play; bPlay.setAttribute('aria-label', playing ? 'Pause' : 'Play');
    bSpeed.textContent = speed === 1 ? '1×' : '½×'; bSpeed.classList.toggle('on', speed !== 1);
  };
  let goal = null;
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
  on(bSpeed, 'click', () => { speed = speed === 1 ? .5 : 1; syncUI(); });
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

  const api = {
    canvas: cv, el: root,
    destroy() {
      if (dead) return; dead = true;
      cancelAnimationFrame(raf); clearTimeout(hintT); ro && ro.disconnect(); io && io.disconnect(); offs.forEach(f => f());
      try {
        meshes.forEach(m => { gl.deleteBuffer(m.c); gl.deleteBuffer(m.n); gl.deleteBuffer(m.i); }); gl.deleteBuffer(fbuf);
        gl.deleteProgram(prog.p); gl.deleteProgram(fprog.p); gl.getExtension('WEBGL_lose_context')?.loseContext();
      } catch (e) { }
      cv.width = cv.height = 1; root.remove();
    },
    pause() { playing = false; syncUI(); }, play() { playing = true; last = 0; syncUI(); schedule(); },
    setSpeed(s) { speed = s; syncUI(); }, setView(v) { setView(v); },
    get state() { return { view, yaw: yaw / D2R, pitch: pitch / D2R, zoom, playing, speed, running: !!raf, visible }; },
    // test hooks: render one exact frame synchronously
    snap(idxF, yawDeg, pitchDeg, z) {
      playing = false; view = 'free'; vyaw = vpitch = 0; yaw = yawDeg * D2R; pitch = (pitchDeg ?? 9) * D2R; zoom = zoomT = z || 1;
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
    np,
  };
  return api;
}
