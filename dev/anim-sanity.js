#!/usr/bin/env node
// Geometric sanity check of every exercise animation (2D poses + the 3D viewer).
//   NODE_PATH=$(npm root -g) node dev/anim-sanity.js [ids|all] [--verbose] [--json out.json]
// Opens dev/anim3d-test.html?probe=1 in headless Chromium (software WebGL), mounts each exercise, samples the whole timeline
// (6 steps per transition) and measures the solved skeleton, the skinned body mesh and the equipment primitives:
//   LEN        a limb segment changes length (upper arm 27, forearm 25, thigh 35, shin 33, trunk 46, neck 16; tolerance 0.06)
//   REACH      a hand / foot cannot reach its target (2-bone IK clamped by more than 1 unit)
//   JUMP       a joint teleports between neighbouring samples (elbow / knee flipping to the other side)
//   FLOOR      part of the body is below the floor
//   JOINT-IN   a joint centre (not a hand) is inside a piece of equipment
//   PEN        the body mesh sinks into a pad / seat / roller / mat / footplate further than its cushion tolerance
//   CLIP       the body mesh (hands excluded: they hold things) passes through hard equipment (frames, bars, plates, stacks)
//   GRIP-AIR   a hand that wraps a bar has no bar at the hand joint;  HAND-AIR  an open "supporting" hand touches nothing
//   FOOT-AIR   a foot that should stand on something floats (see FEET for the exercises where feet are meant to be off the ground)
//   IN-HEAD / IN-TORSO   a hand, elbow or knee joint is inside the head / trunk
//   2D-DRIFT   a 2D pose's authored hand / foot is not where the fixed segment lengths put it (props are drawn at the authored spot)
//   2D-VIEW    a 2D joint leaves the viewBox (260x190 unless the anim sets its own)
// Exits 1 and prints every violation if anything fails. Tolerances are at the top of check() below.
const http = require('http'), fs = require('fs'), path = require('path');
let chromium;
try { ({ chromium } = require('playwright')); } catch (e) { ({ chromium } = require('/opt/node-tools/node_modules/playwright')); }
const root = path.resolve(__dirname, '..'), args = process.argv.slice(2);
const ids = args.find(a => !a.startsWith('--')) || 'all', verbose = args.includes('--verbose'), jsonOut = args.includes('--json') ? args[args.indexOf('--json') + 1] : null;
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };

// runs inside the page
function check(only) {
  const TOL = {
    len: .06, reach: 1, jump: 9, floor: .7, shoe: 2.2,   // shoe: soles may dip this far below the floor plane (heel strike, toe-off)
    pad: 3, padR: 3, mat: 2.4, tread: 1.7, belt: 1.7,   // how far the skin may sink into soft / contact surfaces
    hard: 2.6,                                           // body vs frames, bars, plates
    grip: 1.3, flat: 2.5, foot: 2, d2: 1.5,
  };
  // feet that are meant to be off the ground: 'air' = both may float, 'one' = one foot at a time may be up
  const FEET = {
    'leg-extension': 'air', 'leg-curl': 'air', 'lying-leg-curl': 'air', 'dead-bug': 'air', 'assisted-pullup': 'air', 'stationary-bike': 'air',
    'bird-dog': 'air', 'db-row': 'one', 'side-plank': 'one', 'treadmill-incline-walk': 'one', 'farmers-carry': 'one', 'brisk-walk': 'one', 'step-up': 'one', 'reverse-lunge': 'one', 'elliptical': 'air',
    // set E (home): tops of the feet rest on the floor on all fours / lying, one leg works at a time, loops lift one foot
    'donkey-kick': 'air', 'fire-hydrant': 'air', 'knee-pushup': 'air', 'prone-superman': 'air', 'lying-leg-raise': 'air', 'reverse-crunch': 'air', 'bicycle-crunch': 'air',
    'single-leg-glute-bridge': 'one', 'bw-reverse-lunge': 'one', 'bw-lateral-lunge': 'one', 'mountain-climber': 'one', 'march-in-place': 'one', 'step-jacks': 'one', 'stair-climb': 'one',
  };
  // open hands that rest on the athlete's own body or hang free on purpose
  const FREE_HANDS = new Set(['back-extension', 'hip-thrust', 'side-plank', 'seated-calf-raise', 'treadmill-incline-walk', 'brisk-walk', 'bird-dog', 'goblet-squat', 'standing-calf-raise', 'db-row',
    'chair-squat', 'bw-good-morning', 'bw-reverse-lunge', 'bw-split-squat', 'prone-superman', 'bicycle-crunch']);
  const SEG = [['sh', 'elbow', 27], ['elbow', 'hand', 25], ['hj', 'knee', 35], ['knee', 'foot', 33]];
  const JK = ['hip', 'neck', 'head', 'sh', 'shB', 'elbow', 'elbowB', 'hand', 'handB', 'hj', 'hjB', 'knee', 'kneeB', 'foot', 'footB', 'toe', 'toeB'];
  const SOFT = { pad: 1, padR: 1, mat: 1, tread: 1, belt: 1 }, SKIP = { cable: 1, acc: 1, screen: 1 };
  const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], (a[2] || 0) - (b[2] || 0));
  const W = p => [p[0] - 130, 170 - p[1], p[2] || 0];
  // signed distance from world point (x,y,z) to an item (rounded box / capsule / bevelled cylinder / hex prism)
  function sdf(it, x, y, z) {
    const M = it.M, dx = x - M[12], dy = y - M[13], dz = z - M[14];
    const px = dx * M[0] + dy * M[1] + dz * M[2], py = dx * M[4] + dy * M[5] + dz * M[6], pz = dx * M[8] + dy * M[9] + dz * M[10], h = it.h;
    if (it.mesh === 0) {
      const r = it.r[0] === it.r[1] || !h[1] ? it.r[0] : it.r[0] + (it.r[1] - it.r[0]) * Math.min(1, Math.max(0, py / (2 * h[1]) + .5));
      const qx = Math.abs(px) - h[0], qy = Math.abs(py) - h[1], qz = Math.abs(pz) - h[2];
      return Math.hypot(Math.max(qx, 0), Math.max(qy, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qy, qz), 0) - r;
    }
    const R = it.mesh === 2 ? h[0] * .9 : h[0], qr = Math.hypot(px, pz) - R, qy = Math.abs(py) - h[1], r = it.mesh === 2 ? 0 : it.r[0];
    return Math.hypot(Math.max(qr, 0), Math.max(qy, 0)) + Math.min(Math.max(qr, qy), 0) - r;
  }
  const bound = it => Math.hypot(it.h[0], it.h[1], it.h[2]) + Math.max(it.r[0], it.r[1]);
  const out = {}, F = window.__fig, all = Object.keys(window.ANIMS), list = only === 'all' ? all : only.split(',');
  const host = document.createElement('div'); host.className = 'fig'; host.style.cssText = 'width:260px;position:absolute;left:-9999px'; document.body.appendChild(host);
  for (const id of list) {
    const A = window.ANIMS[id], fails = [], stats = {}, seen = new Set();
    const fail = (code, msg, key) => { const k = code + (key || ''); if (seen.has(k)) return; seen.add(k); fails.push(code + ' ' + msg); };
    const worst = (k, v, info) => { if (!stats[k] || v > stats[k][0]) stats[k] = [+v.toFixed(2), info]; };
    out[id] = { fails, stats };
    if (!A) { fail('MISSING', 'no 2D animation'); continue; }
    /* ---- 2D ---- */
    A.poses.forEach((p, i) => {
      const s = F.solve(p);
      for (const k of ['hand', 'handB', 'foot', 'footB']) if (p[k]) { const d = dist(s[k], p[k]); worst('2d drift', d, k + ' p' + i); if (d > TOL.d2) fail('2D-DRIFT', `pose ${i} ${k} is drawn ${d.toFixed(1)} from where it was authored`, k + i); }
      for (const k of ['hip', 'neck', 'head', 'knee', 'kneeB', 'foot', 'footB', 'elbow', 'elbowB', 'hand', 'handB']) {
        const q = s[k], vb = (A.viewBox || '0 0 260 190').split(' ').map(Number); if (!(q[0] > vb[0] + 3 && q[0] < vb[0] + vb[2] - 3 && q[1] > vb[1] + (k === 'head' ? 9 : 2) && q[1] < 174)) fail('2D-VIEW', `pose ${i} ${k} at ${q.map(v => v.toFixed(0))} is outside the picture`, k + i);
        if (q.some(v => !isFinite(v))) fail('2D-NAN', `pose ${i} ${k}`);
      }
    });
    /* ---- 3D ---- */
    const f = window.__mount(host, id, { mode: '3d', toggle: false }), v = f.viewer;
    if (!v) { fail('NO-3D', 'no 3D scene'); f.destroy(); continue; }
    const a3 = (window.ANIMS3D || {})[id] || {}, src = a3.anim ? Object.assign({}, A, a3.anim) : A, np = v.np;
    const N = 6, times = [];
    for (let i = 0; i < np - 1; i++) for (let e = 0; e < N; e++) times.push(i + e / N);
    times.push(np - 1);
    let ranges = null;
    // continuity: 48 fine steps per transition; a joint that covers more than TOL.jump in one step has flipped / teleported
    for (let i = 0, prev = null; i <= (np - 1) * 48; i++) {
      const t = i / 48, J = v.joints(t);
      if (prev) for (const k of JK) { const d = dist(J[k], prev[k]); worst('step/48', d, k + ' t=' + t.toFixed(2)); if (d > TOL.jump) fail('JUMP', `${k} moves ${d.toFixed(1)} within 1/48 of a transition at t=${t.toFixed(2)}`, k); }
      prev = J;
    }
    for (const t of times) {
      const P = v.probe(t), J = P.J, R = P.raw, tag = 't=' + t.toFixed(2);
      if (!ranges) ranges = Object.entries(P.inst).map(([n, I]) => [n, I.v, I.v + I.T.nv]).sort((a, b) => a[1] - b[1]);
      // skeleton
      for (const x of ['', 'B']) {
        for (const [a, b, L] of SEG) { const d = Math.abs(dist(J[a + x], J[b + x]) - L); worst('len err', d, a + x + '-' + b + x + ' ' + tag); if (d > TOL.len) fail('LEN', `${a + x}-${b + x} is ${dist(J[a + x], J[b + x]).toFixed(2)} long (should be ${L}) at ${tag}`, a + x); }
        const m = R['miss' + x] || J['miss' + x];
        worst('reach miss', Math.max(m[0], m[1]), tag);
        if (m[0] > TOL.reach) fail('REACH', `hand${x} misses its target by ${m[0].toFixed(1)} at ${tag}`, 'h' + x);
        if (m[1] > TOL.reach) fail('REACH', `foot${x} misses its target by ${m[1].toFixed(1)} at ${tag}`, 'f' + x);
      }
      for (const [a, b, L] of [['hip', 'neck', 46], ['neck', 'head', 16]]) { const d = Math.abs(dist(J[a], J[b]) - L); if (d > TOL.len) fail('LEN', `${a}-${b} is ${dist(J[a], J[b]).toFixed(2)} long (should be ${L}) at ${tag}`, a); }
      // self-intersection of joints with head / trunk (figure's own frame, before any xf placement)
      const hc = [0, 1, 2].map(i => R.neck[i] + (R.head[i] - R.neck[i]) * 13 / 16);
      const u = [0, 1, 2].map(i => (R.neck[i] - R.hip[i]) / 46), fw = [-u[1], u[0], 0];
      for (const k of ['hand', 'handB', 'elbow', 'elbowB', 'knee', 'kneeB']) {
        const p = R[k];
        if (!/knee/.test(k)) { const d = dist(p, hc); if (d < (/hand/.test(k) ? 8.4 : 9.5)) fail('IN-HEAD', `${k} is ${d.toFixed(1)} from the centre of the head at ${tag}`, k); }
        const r = [p[0] - R.hip[0], p[1] - R.hip[1], p[2] - R.hip[2]], tt = r[0] * u[0] + r[1] * u[1], fx = r[0] * fw[0] + r[1] * fw[1], e = Math.hypot(fx / 7.2, r[2] / 11);
        if (tt > 3 && tt < 43 && e < 1) fail('IN-TORSO', `${k} is inside the trunk (${(e * 100).toFixed(0)}% of the way out) at ${tag}`, k);
      }
      // body mesh vs floor and equipment
      const V = P.verts, nv = V.length / 6, items = P.items.filter(it => !SKIP[it.mn]);
      const bb = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9];
      for (const [name, v0, v1] of ranges) {
        let lo = 1e9;
        for (let i = v0; i < v1; i++) { const o = i * 6; if (V[o + 1] < lo) lo = V[o + 1]; for (let k = 0; k < 3; k++) { if (V[o + k] < bb[k]) bb[k] = V[o + k]; if (V[o + k] > bb[3 + k]) bb[3 + k] = V[o + k]; } }
        const shoe = /^(up|sole|palm|fin|thumb)/.test(name); // shoes and flat hands press into the floor a little
        worst(shoe ? 'shoe/hand below floor' : 'below floor', P.floorY - lo, name + ' ' + tag);
        if (lo < P.floorY - (shoe ? TOL.shoe : TOL.floor)) fail('FLOOR', `${name} is ${(P.floorY - lo).toFixed(1)} below the floor at ${tag}`, name);
      }
      for (const it of items) {
        const c = [it.M[12], it.M[13], it.M[14]], br = bound(it), soft = SOFT[it.mn], tol = soft ? TOL[it.mn] : TOL.hard;
        if (c[0] + br < bb[0] || c[0] - br > bb[3] || c[1] + br < bb[1] || c[1] - br > bb[4] || c[2] + br < bb[2] || c[2] - br > bb[5]) continue;
        const b2 = br * br;
        for (const [name, v0, v1] of ranges) {
          if (!soft && /^(palm|fin|thumb)/.test(name)) continue;
          let deep = 0;
          for (let i = v0; i < v1; i++) {
            const o = i * 6, dx = V[o] - c[0], dy = V[o + 1] - c[1], dz = V[o + 2] - c[2];
            if (dx * dx + dy * dy + dz * dz > b2) continue;
            const d = -sdf(it, V[o], V[o + 1], V[o + 2]); if (d > deep) deep = d;
          }
          if (!deep) continue;
          worst(soft ? 'pad pen' : 'hard clip', deep, `${name} in ${it.mn} ${tag}`);
          if (deep > tol) fail(soft ? 'PEN' : 'CLIP', `${name} is ${deep.toFixed(1)} deep in a ${it.mn} item at ${tag}`, name + it.mn + (soft ? '' : Math.round(c[0] / 8) + ',' + Math.round(c[1] / 8)));
        }
        for (const k of JK) if (!/hand/.test(k)) { const w = W(J[k]), d = -sdf(it, w[0], w[1], w[2]); if (d > (soft ? .5 : 1)) fail('JOINT-IN', `${k} is ${d.toFixed(1)} inside a ${it.mn} item at ${tag}`, k + it.mn); }
      }
      // hands: a wrapped grip needs a bar through the hand joint, a flat hand needs something under it
      for (const x of ['', 'B']) {
        const g = P.grips[x], w = W(J['hand' + x]);
        if (!g || (!g.ax && !g.flat)) continue;
        let near = w[1] - P.floorY;
        for (const it of P.items) if (it.mn !== 'cable') near = Math.min(near, sdf(it, w[0], w[1], w[2]));
        if (g.ax) { worst('grip gap', near - (g.r || 1.4) + 1.4, 'hand' + x + ' ' + tag); if (near > TOL.grip + Math.max(0, (g.r || 1.4) - 2)) fail('GRIP-AIR', `hand${x} grips, but the nearest equipment is ${near.toFixed(1)} away at ${tag}`, x); }
        else if (!FREE_HANDS.has(id)) { const gap = near - (g.d || 0); worst('flat hand gap', gap, 'hand' + x + ' ' + tag); if (gap > TOL.flat) fail('HAND-AIR', `open hand${x} is ${gap.toFixed(1)} further from any surface than its palm offset at ${tag}`, x); }
      }
      // feet: lowest point of each sole must be on the floor / a raised surface / a plate
      let up = 0; const gaps = [];
      for (const sfx of ['R', 'L']) {
        const [, v0, v1] = ranges.find(r => r[0] === 'sole' + sfx);
        let gap = 1e9;
        for (let i = v0; i < v1; i += 3) {
          const o = i * 6; let d = V[o + 1] - P.floorY;
          for (const it of items) { const s = sdf(it, V[o], V[o + 1], V[o + 2]); if (s < d) d = s; }
          if (d < gap) gap = d;
        }
        gaps.push(gap); if (gap > TOL.foot) up++;
      }
      const mode = FEET[id] || 'both';
      if (mode === 'both') worst('foot gap', Math.max(...gaps), tag);
      if (mode === 'one') worst('standing foot gap', Math.min(...gaps), tag);
      if (up && mode === 'both') fail('FOOT-AIR', `a foot floats ${Math.max(...gaps).toFixed(1)} above any surface at ${tag}`);
      if (up === 2 && mode === 'one') fail('FOOT-AIR', `both feet are off the ground (${Math.min(...gaps).toFixed(1)}) at ${tag}`);
    }
    f.destroy();
  }
  host.remove();
  return out;
}

const srv = http.createServer((q, r) => {
  const f = path.join(root, decodeURIComponent(q.url.split('?')[0]));
  if (!f.startsWith(root) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end(); }
  r.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(r);
});
srv.listen(0, async () => {
  let bad = 0;
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  try {
    const p = await b.newPage({ viewport: { width: 400, height: 300 } });
    const errs = [];
    p.on('console', m => { if (m.type() === 'error' || (m.type() === 'warning' && !/ReadPixels|GPU stall|WebGL/.test(m.text()))) errs.push(m.type() + ': ' + m.text()); });
    p.on('pageerror', e => errs.push('pageerror: ' + e.message));
    await p.goto(`http://localhost:${srv.address().port}/dev/anim3d-test.html?probe=1`, { waitUntil: 'commit' });
    await p.waitForFunction('window.__ready', null, { timeout: 60000 });
    const t0 = Date.now(), rep = await p.evaluate(check, ids), names = Object.keys(rep);
    for (const id of names) {
      const r = rep[id];
      if (r.fails.length) { bad++; console.log(`✗ ${id}`); for (const f of r.fails) console.log('    ' + f); }
      else if (verbose) console.log(`✓ ${id}`);
      if (verbose) console.log('    ' + Object.entries(r.stats).map(([k, s]) => `${k} ${s[0]}${s[0] > .5 ? ' (' + s[1] + ')' : ''}`).join(' · '));
    }
    if (errs.length) { bad++; console.log('console errors:\n' + errs.join('\n')); }
    if (jsonOut) fs.writeFileSync(jsonOut, JSON.stringify(rep, null, 1));
    console.log(`\n${names.length} exercises checked in ${((Date.now() - t0) / 1000).toFixed(1)} s: ${bad ? bad + ' FAILED' : 'all OK'}`);
  } finally { await b.close(); srv.close(); }
  process.exit(bad ? 1 : 0);
});
