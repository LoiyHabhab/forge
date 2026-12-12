// Side-view exercise animations (set A: machines + cardio). Format: see dev/ANIM_SPEC.md
// Poses are built with small IK helpers so joints land exactly on seats, pedals, handles and footplates.
(function () {
  const R = Math.PI / 180;
  const f2 = v => Math.round(v * 10) / 10;
  const pt = (x, y) => [f2(x), f2(y)];
  const P = (o, a, l) => pt(o[0] + l * Math.cos(a * R), o[1] + l * Math.sin(a * R));
  const add = (a, b) => pt(a[0] + b[0], a[1] + b[1]);
  const sub = (a, b) => pt(a[0] - b[0], a[1] - b[1]);
  const unit = (a, b) => { const dx = b[0] - a[0], dy = b[1] - a[1], d = Math.hypot(dx, dy) || 1; return [dx / d, dy / d]; };
  // two-bone IK: joint between root a and end b. side -1 = bend toward smaller angle (knee forward/up), +1 = larger (elbow down/back)
  function ik(a, b, l1, l2, side) {
    const dx = b[0] - a[0], dy = b[1] - a[1];
    const d = Math.min(Math.max(Math.hypot(dx, dy), Math.abs(l1 - l2) + 0.01), l1 + l2 - 0.01);
    const al = Math.acos((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d));
    const ang = Math.atan2(dy, dx) + side * al;
    return pt(a[0] + l1 * Math.cos(ang), a[1] + l1 * Math.sin(ang));
  }
  // o: hip, ta (torso angle deg, -90 = upright), ht (head tilt), foot, footB, hand, handB, ks/ksB (knee side), es/esB (elbow side)
  function pose(o) {
    const p = { hip: pt(o.hip[0], o.hip[1]) };
    p.neck = P(p.hip, o.ta, 46);
    p.head = P(p.neck, o.ta + (o.ht || 0), 16);
    p.foot = o.foot; p.knee = o.knee || ik(p.hip, o.foot, 35, 33, o.ks ?? -1);
    if (o.footB) { p.footB = o.footB; p.kneeB = o.kneeB || ik(p.hip, o.footB, 35, 33, o.ksB ?? o.ks ?? -1); }
    p.hand = o.hand; p.elbow = o.elbow || ik(p.neck, o.hand, 27, 25, o.es ?? 1);
    if (o.handB) { p.handB = o.handB; p.elbowB = o.elbowB || ik(p.neck, o.handB, 27, 25, o.esB ?? o.es ?? 1); }
    for (const k of ['toe', 'toeB', 'focus', 'cue', 'hold']) if (o[k] != null) p[k] = o[k];
    return p;
  }
  // rounded bar between two points
  const rr = (a, b, w, cls) => {
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]), ang = Math.atan2(b[1] - a[1], b[0] - a[0]) / R;
    return `<rect class="${cls}" x="${f2(-L / 2 - w / 2)}" y="${f2(-w / 2)}" width="${f2(L + w)}" height="${w}" rx="${f2(w / 2)}" transform="translate(${f2((a[0] + b[0]) / 2)} ${f2((a[1] + b[1]) / 2)}) rotate(${f2(ang)})"/>`;
  };
  const ln = (a, b, cls = 'p-frame') => `<line class="${cls}" x1="${a[0]}" y1="${a[1]}" x2="${b[0]}" y2="${b[1]}"/>`;
  const pl = (pts, cls = 'p-frame') => `<polyline class="${cls}" points="${pts.map(p => p.join(',')).join(' ')}"/>`;
  const circ = (c, r, cls) => `<circle class="${cls}" cx="${c[0]}" cy="${c[1]}" r="${r}"/>`;
  const box = (x, y, w, h, cls, rx = 2) => `<rect class="${cls}" x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}"/>`;
  // selectorized weight stack: n plates resting with bottom at yb; top `lift` plates move
  function stack(x, yb, w, n, lift) {
    let fixed = '', mov = '';
    for (let i = 0; i < n; i++) {
      const s = box(x, yb - (i + 1) * 6, w, 5, 'p-weight', 1);
      if (i >= n - lift) mov += s; else fixed += s;
    }
    mov += ln([x + w / 2, yb - n * 6 - 1], [x + w / 2, yb - n * 6 - 6], 'p-frame-thin');
    return { fixed, mov, top: [x + w / 2, yb - n * 6 - 6] };
  }
  // adds a weight stack (moving plates + cable to a top pulley) to props; rise = per-pose upward lift (>=0)
  function addStack(props, x, yb, w, n, lift, rise, pulleyY) {
    const st = stack(x, yb, w, n, lift);
    props.back += st.fixed + circ([st.top[0], pulleyY], 3, 'p-frame-thin');
    props.move = props.move || []; props.cables = props.cables || [];
    props.cables.push({ from: st.top, fromMove: props.move.length, to: [st.top[0], pulleyY + 3] });
    props.move.push({ svg: st.mov, to: rise.map(r => [0, -f2(Math.abs(r))]), z: 'back' });
    return props;
  }
  const mid = (a, b, t = 0.5) => pt(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t);
  const offs = (pts) => pts.map(p => sub(p, pts[0]));
  const scale = (o, k) => o.map(d => pt(d[0] * k, d[1] * k));

  const A = {};

  /* ---------------- LEG PRESS (45° sled) ---------------- */
  {
    const H = [92, 138], ta = -140;
    const s = [Math.SQRT1_2, -Math.SQRT1_2]; // sled travel direction (up-right, 45°)
    const n = [Math.SQRT1_2, Math.SQRT1_2]; // along footplate, pointing down-right
    const ext = P(H, -38, 64);
    const bot = pt(ext[0] - 21 * s[0], ext[1] - 21 * s[1]);
    const toe = [-4, -10];
    const hands = [99, 139];
    const mk = (foot, cue, extra) => {
      const p = pose(Object.assign({ hip: H, ta, ht: 10, foot, hand: hands, es: -1, toe, cue }, extra));
      p.focus = add(mid(p.hip, p.knee, 0.55), [-1, -5]);
      return p;
    };
    const poses = [
      mk(ext, 'Press through whole foot, knees soft', { hold: 250 }),
      mk(bot, 'Lower sled slowly, lower back stays on pad'),
    ];
    const L = (o, a, b) => pt(o[0] + s[0] * a + n[0] * b, o[1] + s[1] * a + n[1] * b); // local sled coords
    const S = L(ext, 4, 0); // sole contact
    const sled = rr(L(S, 2.5, -20), L(S, 2.5, 14), 5, 'p-pad')
      + rr(L(S, 6, -15), L(S, 24, -15), 4, 'p-frame-thin') + rr(L(S, 6, 11), L(S, 24, 11), 4, 'p-frame-thin') + rr(L(S, 24, -15), L(S, 24, 11), 4, 'p-frame-thin')
      + rr(L(S, 14, -2), L(S, 14, -12), 3, 'p-metal') + circ(L(S, 14, -2), 12, 'p-weight') + circ(L(S, 14, -2), 2.5, 'p-metal')
      + circ(L(S, 8, 15), 2.5, 'p-metal') + circ(L(S, 22, 15), 2.5, 'p-metal');
    const off = offs(poses.map(p => p.foot));
    const bn = [-0.643, 0.766], u = [Math.cos(ta * R), Math.sin(ta * R)];
    const bp0 = add(H, [bn[0] * 9 + u[0] * 4, bn[1] * 9 + u[1] * 4]), bp1 = add(bp0, [u[0] * 50, u[1] * 50]);
    const r0 = L(S, -40, 18), r1 = L(S, 52, 18); // rail under the sled wheels
    A['leg-press'] = {
      dur: 1600, thumb: 1, poses,
      props: {
        back: ln([30, 168], [236, 168]) + ln(r0, r1) + ln(r0, [r0[0], 168]) + ln(r1, [r1[0], 168])
          + ln([90, 151], [90, 168]) + ln([54, 132], [54, 168]) + ln([54, 132], [74, 151])
          + rr(bp0, bp1, 9, 'p-pad') + rr([76, 148], [104, 147], 8, 'p-pad') + rr([99, 137], [102, 149], 3, 'p-metal'),
        move: [{ svg: sled, to: off, z: 'back' }],
      },
    };

    /* ---- LEG PRESS CALF RAISE: legs stay long, only the ankles move; balls of the feet on the bottom edge of the platform ---- */
    // sg = direction the sole faces along the foot (heel -> toe), in degrees. -135 = flat on the 45° platform.
    // The ball of the foot stays on the same spot of the platform, so the ankle swings around it and the sled follows.
    const ball = sg => { const c = Math.cos(sg * R), q = Math.sin(sg * R); return [11 * c - 6.2 * q, 11 * q + 6.2 * c]; }; // ankle -> contact point under the ball
    const dotv = (a, b) => a[0] * b[0] + a[1] * b[1];
    const SG = [-148, -128, -106], b0 = ball(SG[0]);
    const A0 = ext, nb = dotv(b0, n) + 3; // legs as in the leg press; the platform is mounted higher on the sled so its bottom edge is 3 below the ball of the foot
    const cc = ['Let your heels come back slowly to a comfortable stretch', 'Push the platform away with the balls of your feet — knees stay still', 'Pause at the top, calves tight, exhale'];
    const cp = SG.map((sg, i) => {
      const b = ball(sg), sh = dotv(b0, n) - dotv(b, n), foot = pt(A0[0] + n[0] * sh, A0[1] + n[1] * sh);
      const p = pose({ hip: H, ta, ht: 10, foot, hand: hands, es: -1, toe: [f2(11.4 * Math.cos((sg + 15.3) * R)), f2(11.4 * Math.sin((sg + 15.3) * R))], cue: cc[i], hold: i === 0 ? 250 : i === 2 ? 300 : 0 });
      p.focus = add(mid(p.knee, p.foot, 0.4), [-3, 4]);
      return p;
    });
    const trav = SG.map(sg => dotv(ball(sg), s) - dotv(b0, s));
    const S2 = L(ext, dotv(b0, s) - 2.2, 0); // sled origin; platform face 2.2 inside the 3D contact (the 2D foot is a thin line)
    const sledAt = p0 => rr(L(p0, 2.5, nb - 34), L(p0, 2.5, nb), 5, 'p-pad')
      + rr(L(p0, 6, -15), L(p0, 24, -15), 4, 'p-frame-thin') + rr(L(p0, 6, 11), L(p0, 24, 11), 4, 'p-frame-thin') + rr(L(p0, 24, -15), L(p0, 24, 11), 4, 'p-frame-thin')
      + rr(L(p0, 14, -2), L(p0, 14, -12), 3, 'p-metal') + circ(L(p0, 14, -2), 12, 'p-weight') + circ(L(p0, 14, -2), 2.5, 'p-metal')
      + circ(L(p0, 8, 15), 2.5, 'p-metal') + circ(L(p0, 22, 15), 2.5, 'p-metal');
    A['leg-press-calf-raise'] = {
      dur: 1100, thumb: 2, poses: cp,
      props: {
        back: A['leg-press'].props.back,
        move: [{ svg: sledAt(S2), to: trav.map(t => pt(s[0] * t, s[1] * t)), z: 'back' }],
      },
    };
  }

  /* ---------------- CHEST PRESS MACHINE ---------------- */
  {
    const H = [100, 133], ta = -95, neck = P(H, ta, 46);
    const foot = [137, 166];
    const elbow0 = P(neck, 125, 27), h0 = P(elbow0, -15, 25);
    const h1 = pt(neck[0] + 49, h0[1]);
    const fc = add(neck, [7, 10]);
    const poses = [
      pose({ hip: H, ta, foot, hand: h0, elbow: elbow0, cue: 'Return slowly, stretch chest, inhale', hold: 200, focus: fc }),
      pose({ hip: H, ta, foot, hand: h1, cue: 'Push handles forward, exhale', focus: fc }),
    ];
    const off = offs(poses.map(p => p.hand));
    const y = h0[1] + 10;
    const grip = rr(add(h0, [0, -6]), add(h0, [0, 6]), 4, 'p-metal');
    const arm = ln(add(h0, [0, 6]), [h0[0] - 4, y]) + ln([h0[0] - 4, y], [h0[0] - 68, y], 'p-bar');
    const props = {
      back: ln([16, 168], [190, 168]) + ln([18, 168], [18, 40]) + ln([48, 168], [48, 40]) + ln([18, 40], [48, 40])
        + rr([48, y], [82, y], 6, 'p-frame-thin') + ln([84, 140], [84, 168]) + ln([84, 150], [120, 150]) + ln([120, 150], [120, 168]) + ln([48, 150], [84, 150])
        + rr([84, 139], [118, 139], 8, 'p-pad') + rr([88, 132], [84, 80], 9, 'p-pad'),
      move: [],
    };
    addStack(props, 22, 166, 22, 8, 3, off.map(d => d[0] * 0.6), 46);
    props.move.push({ svg: arm, to: off, z: 'back' }, { svg: grip, to: off, z: 'front' });
    A['chest-press-machine'] = { dur: 1500, thumb: 1, poses, props };
  }

  /* ---------------- LAT PULLDOWN ---------------- */
  {
    const H = [100, 132], ta = -100, neck = P(H, ta, 46);
    const foot = [134, 166];
    const h0 = add(neck, [15, -47]);
    const h1 = add(neck, [17, -2]);
    const poses = [
      pose({ hip: H, ta, ht: -6, foot, hand: h0, es: -1, cue: 'Arms up slowly, feel lats stretch', hold: 200, focus: add(neck, [-4, 18]) }),
      pose({ hip: H, ta, ht: -6, foot, hand: h1, es: 1, cue: 'Pull bar to upper chest, elbows down', focus: add(neck, [-5, 20]) }),
    ];
    const off = offs(poses.map(p => p.hand));
    const pul = [h0[0] - 2, 14];
    const bar = rr(add(h0, [-12, 3]), add(h0, [12, 3]), 3, 'p-metal') + circ(h0, 3, 'p-metal');
    const props = {
      back: ln([18, 168], [170, 168]) + ln([22, 168], [22, 8]) + ln([52, 168], [52, 8]) + ln([22, 8], [pul[0] + 4, 8])
        + circ([pul[0], pul[1] - 2], 4, 'p-frame-thin')
        + ln([86, 140], [86, 168]) + ln([52, 150], [140, 150]) + ln([140, 112], [140, 168])
        + rr([84, 138], [116, 138], 8, 'p-pad') + rr([132, 118], [132, 120], 11, 'p-pad'),
      cables: [{ from: [pul[0], pul[1] + 2], to: 'hand' }],
      move: [],
    };
    addStack(props, 26, 166, 22, 8, 3, off.map(d => d[1] * 0.5), 12);
    props.move.push({ svg: bar, to: off, z: 'front' });
    A['lat-pulldown'] = { dur: 1500, thumb: 1, poses, props };
  }

  /* ---------------- SEATED ROW (chest supported) ---------------- */
  {
    const H = [90, 133], ta = -86, neck = P(H, ta, 46);
    const foot = [128, 160];
    const h0 = add(neck, [50, 10]), h1 = add(neck, [14, 17]);
    const poses = [
      pose({ hip: H, ta, foot, hand: h0, toe: [9, -6], cue: 'Arms long, reach forward, chest stays on pad', hold: 200, focus: add(neck, [-6, 14]) }),
      pose({ hip: H, ta, foot, hand: h1, toe: [9, -6], cue: 'Pull elbows back, squeeze shoulder blades', focus: add(neck, [-7, 14]) }),
    ];
    const off = offs(poses.map(p => p.hand));
    const y = h0[1] - 12;
    const grip = rr(add(h0, [0, -6]), add(h0, [0, 6]), 4, 'p-metal');
    const arm = ln(add(h0, [0, -6]), [h0[0] + 5, y]) + ln([h0[0] + 5, y], [h0[0] + 62, y], 'p-bar');
    const props = {
      back: ln([60, 168], [240, 168]) + ln([208, 168], [208, 30]) + ln([238, 168], [238, 30]) + ln([208, 30], [238, 30])
        + rr([152, y], [208, y], 6, 'p-frame-thin') + ln([108, 101], [150, 101]) + ln([150, 101], [150, 168])
        + ln([76, 140], [76, 168]) + ln([76, 150], [150, 150]) + ln([128, 165], [140, 150])
        + rr([74, 139], [104, 139], 8, 'p-pad') + rr([107, 84], [107, 116], 8, 'p-pad'),
      move: [],
    };
    addStack(props, 212, 166, 22, 8, 3, off.map(d => d[0] * 0.6), 36);
    props.move.push({ svg: arm, to: off, z: 'back' }, { svg: grip, to: off, z: 'front' });
    A['seated-row-machine'] = { dur: 1500, thumb: 1, poses, props };
  }

  /* ---------------- SHOULDER PRESS MACHINE ---------------- */
  {
    const H = [100, 133], ta = -93, neck = P(H, ta, 46);
    const foot = [134, 166];
    const e0 = P(neck, 52, 27), h0 = P(e0, -100, 25);
    const h1 = add(neck, [9, -49]);
    const poses = [
      pose({ hip: H, ta, foot, hand: h0, elbow: e0, cue: 'Lower handles to shoulder height, inhale', hold: 200, focus: add(neck, [3, 3]) }),
      pose({ hip: H, ta, foot, hand: h1, es: 1, cue: 'Press overhead, exhale, back on pad', focus: add(neck, [3, 3]) }),
    ];
    const off = offs(poses.map(p => p.hand));
    const cx = f2(h0[0] + 14); // vertical guide column beside the seat
    const grip = rr(add(h0, [-3, 0]), add(h0, [5, 0]), 4, 'p-metal');
    const car = ln(add(h0, [5, 0]), [cx, h0[1]]) + rr([cx, h0[1] - 5], [cx, h0[1] + 7], 6, 'p-weight');
    const props = {
      back: ln([18, 168], [170, 168]) + ln([22, 168], [22, 22]) + ln([52, 168], [52, 22]) + ln([22, 22], [cx, 22]) + ln([cx, 22], [cx, 122])
        + ln([84, 140], [84, 168]) + ln([52, 150], [118, 150]) + ln([118, 150], [118, 168])
        + rr([84, 139], [118, 139], 8, 'p-pad') + rr([89, 132], [86, 72], 9, 'p-pad'),
      move: [],
    };
    addStack(props, 26, 166, 22, 8, 3, off.map(d => d[1] * 0.6), 28);
    props.move.push({ svg: car, to: off, z: 'back' }, { svg: grip, to: off, z: 'front' });
    A['shoulder-press-machine'] = { dur: 1500, thumb: 1, poses, props };
  }

  /* ---------------- LEG EXTENSION ---------------- */
  {
    const H = [98, 124], ta = -100, K = [133, 124];
    const hand = add(H, [10, 2]);
    const angs = [96, 50, 6];
    const cues = ['Lower slowly, control the weight', 'Extend knees, lift the pad', 'Squeeze quads at the top'];
    const toes = [[11, 1], [10, -3], [7, -9]];
    const pads = [];
    const poses = angs.map((a, i) => {
      const foot = P(K, a, 33), d = unit(K, foot), ant = [d[1], -d[0]];
      pads.push(add(foot, [ant[0] * 7 - d[0] * 1, ant[1] * 7 - d[1] * 1]));
      return pose({ hip: H, ta, knee: K, foot, hand, es: -1, toe: toes[i], cue: cues[i], hold: i === 0 ? 200 : i === 2 ? 250 : 0, focus: [117, 120] });
    });
    const off = offs(pads);
    const props = {
      back: ln([16, 168], [170, 168]) + ln([18, 168], [18, 50]) + ln([48, 168], [48, 50]) + ln([18, 50], [48, 50])
        + ln([80, 132], [80, 168]) + ln([48, 140], [128, 140]) + ln([124, 140], [124, 168])
        + rr([78, 130], [126, 130], 8, 'p-pad') + rr([86, 122], [79, 75], 9, 'p-pad') + ln([140, 124], [140, 168]) + rr([106, 130], [109, 136], 3, 'p-metal'),
      front: circ(K, 2.5, 'p-metal'),
      cables: [], move: [],
    };
    addStack(props, 22, 166, 22, 8, 3, off.map(d => Math.hypot(d[0], d[1]) * 0.6), 56);
    props.cables.push({ from: pads[0], fromMove: props.move.length, to: K });
    props.move.push({ svg: circ(pads[0], 5.5, 'p-pad'), to: off, z: 'front' });
    A['leg-extension'] = { dur: 1300, thumb: 2, poses, props };
  }

  /* ---------------- SEATED LEG CURL ---------------- */
  {
    const H = [98, 124], ta = -100, K = [133, 124];
    const hand = add(H, [10, 2]);
    const angs = [8, 55, 100];
    const cues = ['Let legs extend slowly', 'Curl heels down and back', 'Squeeze hamstrings, pause'];
    const toes = [[6, -9], [9, -6], [11, 0]];
    const pads = [];
    const poses = angs.map((a, i) => {
      const foot = P(K, a, 33), d = unit(K, foot), post = [-d[1], d[0]];
      pads.push(add(foot, [post[0] * 7 - d[0] * 1, post[1] * 7 - d[1] * 1]));
      return pose({ hip: H, ta, knee: K, foot, hand, es: -1, toe: toes[i], cue: cues[i], hold: i === 0 ? 200 : i === 2 ? 250 : 0, focus: [116, 127] });
    });
    const off = offs(pads);
    const props = {
      back: ln([16, 168], [190, 168]) + ln([18, 168], [18, 50]) + ln([48, 168], [48, 50]) + ln([18, 50], [48, 50])
        + ln([80, 132], [80, 168]) + ln([48, 140], [120, 140]) + ln([116, 140], [116, 168])
        + rr([78, 130], [118, 130], 8, 'p-pad') + rr([86, 122], [79, 75], 9, 'p-pad') + ln([140, 124], [140, 168]) + ln([128, 108], [140, 108]) + ln([140, 108], [140, 124])
        + rr([106, 130], [109, 136], 3, 'p-metal'),
      front: rr([121, 113], [131, 113], 8, 'p-pad') + circ(K, 2.5, 'p-metal'),
      cables: [], move: [],
    };
    addStack(props, 22, 166, 22, 8, 3, off.map(d => Math.hypot(d[0], d[1]) * 0.6), 56);
    props.cables.push({ from: pads[0], fromMove: props.move.length, to: K });
    props.move.push({ svg: circ(pads[0], 5.5, 'p-pad'), to: off, z: 'front' });
    A['leg-curl'] = { dur: 1300, thumb: 1, poses, props };
  }

  /* ---------------- TRICEP PUSHDOWN ---------------- */
  {
    const H = [104, 99], ta = -82, neck = P(H, ta, 46);
    const foot = [106, 166];
    const el = P(neck, 93, 27);
    const h0 = P(el, -28, 25), h1 = P(el, 80, 25);
    const fc = add(mid(neck, el, 0.6), [-4, 0]);
    const poses = [
      pose({ hip: H, ta, ht: 6, foot, knee: P(H, 88, 35), hand: h0, elbow: el, cue: 'Let rope rise slowly, elbows stay pinned', hold: 150, focus: fc }),
      pose({ hip: H, ta, ht: 6, foot, knee: P(H, 88, 35), hand: h1, elbow: el, cue: 'Push down until arms straight, squeeze', focus: fc }),
    ];
    const off = offs(poses.map(p => p.hand));
    const pul = [140, 16];
    const rope = ln(h0, add(h0, [3, -9]), 'p-bar') + circ(add(h0, [3, -10]), 2.5, 'p-metal');
    const props = {
      back: ln([60, 168], [200, 168]) + ln([166, 168], [166, 8]) + ln([196, 168], [196, 8]) + ln([pul[0] - 4, 8], [196, 8])
        + circ([pul[0], pul[1] - 4], 4, 'p-frame-thin'),
      cables: [{ from: [pul[0], pul[1]], to: 'hand' }],
      move: [],
    };
    addStack(props, 170, 166, 22, 9, 3, off.map(d => d[1] * 0.6), 14);
    props.move.push({ svg: rope, to: off, z: 'front' });
    A['tricep-pushdown'] = { dur: 1300, thumb: 1, poses, props };
  }

  /* ---------------- TREADMILL INCLINE WALK ---------------- */
  {
    const tn = Math.tan(7 * R);
    const belt = x => 158 - tn * (x - 110);
    const ank = (x, lift = 0) => pt(x, belt(x) - 4 - lift);
    const hand = [138, 90];
    const hF = [128, 85], hB = [101, 92], hM = [115, 93], hM2 = [118, 92]; // free arm swing, opposite to the legs
    const ta = -84;
    const front = ank(132), back = pt(92, belt(100) - 5);
    const A0 = pose({ hip: [110, 89], ta, foot: front, toe: [10, -5], footB: back, toeB: [8, 5], hand: hB, handB: hF, cue: 'Heel down, stride naturally', focus: [100, 104] });
    const B0 = pose({ hip: [110, 87], ta, foot: ank(110), toe: [11, 1.6], footB: ank(113, 9), toeB: [11, 2], hand: hM, handB: hM2, cue: 'Stand tall, let your arms swing' });
    const C0 = pose({ hip: [110, 89], ta, foot: back, toe: [8, 5], footB: front, toeB: [10, -5], hand: hF, handB: hB, cue: 'Push off through the toes', focus: [100, 104] });
    B0.hold = 0;
    // swing phase mirrored for the other leg, so the loop is a true gait cycle (ping-pong made the near foot slide forward on the belt)
    const B1 = pose({ hip: [110, 87], ta, foot: ank(113, 9), toe: [11, 2], footB: ank(110), toeB: [11, 1.6], hand: hM2, handB: hM, cue: 'Hold the rails only if you need balance' });
    const deckA = [40, belt(40) + 2], deckB = [192, belt(192) + 2];
    A['treadmill-incline-walk'] = {
      cycle: true, dur: 560, thumb: 0, poses: [A0, B0, C0, B1, A0],
      props: {
        back: ln([34, 168], [212, 168]) + rr(deckA, deckB, 6, 'p-pad') + circ(deckA, 4, 'p-metal') + circ(deckB, 4, 'p-metal')
          + ln([46, 168], [46, belt(46) + 6]) + ln([186, 168], [186, belt(186) + 6]) + box(186, belt(200) - 4, 22, 168 - belt(200) + 4, 'p-weight', 3)
          + ln([198, belt(198)], [186, 70]) + rr([176, 58], [194, 72], 8, 'p-pad') + pl([[188, 84], [hand[0] - 30, 93]])
          + ln([hand[0] - 30, 93], [hand[0] - 30, 99], 'p-frame-thin'),
      },
    };
  }

  /* ---------------- STATIONARY BIKE (upright) ---------------- */
  {
    const H = [96, 86], C = [118, 136], r = 16, ta = -66;
    const bar = [146, 71];
    const N = 8, poses = [], pedN = [], pedF = [];
    const cues = ['Push down through the ball of the foot', 'Sweep through the bottom', 'Pull up and over the top', 'Smooth, steady rhythm'];
    for (let i = 0; i <= N; i++) {
      const th = -90 + (360 / N) * i, thB = th + 180;
      const pn = P(C, th, r), pf = P(C, thB, r);
      pedN.push(pn); pedF.push(pf);
      const tA = a => P([0, 0], 12 + 10 * Math.sin(a * R), 11);
      poses.push(pose({ hip: H, ta, ht: -8, foot: add(pn, [-6, -3]), toe: tA(th), footB: add(pf, [-6, -3]), toeB: tA(thB), hand: bar, es: 1,
        cue: cues[Math.floor(i / 2) % 4], focus: P(H, -12, 18) }));
    }
    const pedal = c => rr(add(c, [-5, 0]), add(c, [5, 0]), 3, 'p-metal');
    A['stationary-bike'] = {
      cycle: true, dur: 420, thumb: 1, poses,
      props: {
        back: ln([60, 168], [190, 168]) + ln([70, 166], [112, 166]) + ln([140, 166], [184, 166]) + ln([92, 166], [118, 136]) + ln([118, 136], [100, 96])
          + ln([118, 136], [158, 140]) + ln([166, 166], [150, 78]) + rr([84, 91], [104, 91], 5, 'p-pad') + circ([158, 140], 17, 'p-weight')
          + rr([150, 78], [bar[0] + 2, bar[1]], 4, 'p-metal') + circ(C, 6, 'p-frame-thin'),
        cables: [{ from: pedF[0], fromMove: 0, to: C }, { from: pedN[0], fromMove: 1, to: C }],
        move: [{ svg: pedal(pedF[0]), to: offs(pedF), z: 'back' }, { svg: pedal(pedN[0]), to: offs(pedN), z: 'front' }],
      },
    };
  }

  /* ---------------- ELLIPTICAL ---------------- */
  {
    const H = [104, 79], E = [108, 139], a = 21, b = 6, ta = -88;
    const piv = [164, 104];
    const N = 6, poses = [], plN = [], plF = [], hN = [], hF = [];
    const cues = ['Stride forward, push through the heel', 'Push and pull the handles', 'Stay upright, core braced'];
    for (let i = 0; i <= N; i++) {
      const th = -90 + (360 / N) * i, thB = th + 180;
      const an = pt(E[0] + a * Math.cos(th * R), E[1] + b * Math.sin(th * R));
      const af = pt(E[0] + a * Math.cos(thB * R), E[1] + b * Math.sin(thB * R));
      const hn = pt(128 - 11 * Math.cos(th * R), 66 + 3 * Math.sin(th * R));
      const hf = pt(128 - 11 * Math.cos(thB * R), 66 + 3 * Math.sin(thB * R));
      plN.push(add(an, [4, 5])); plF.push(add(af, [4, 5])); hN.push(hn); hF.push(hf);
      poses.push(pose({ hip: [H[0], H[1] + 1.5 * Math.sin(2 * th * R)], ta, foot: an, footB: af, hand: hn, handB: hf, toe: [11, 2], cue: cues[Math.floor(i / 2) % 3], focus: [112, 108] }));
    }
    const plate = c => rr(add(c, [-12, 0]), add(c, [10, 0]), 4, 'p-pad');
    const grip = c => rr(add(c, [0, -5]), add(c, [0, 5]), 4, 'p-metal');
    A['elliptical'] = {
      cycle: true, dur: 520, thumb: 1, poses,
      props: {
        back: ln([30, 168], [214, 168]) + ln([46, 166], [196, 166]) + circ([50, 146], 18, 'p-weight') + circ([50, 146], 4, 'p-metal')
          + ln([180, 166], piv) + ln(piv, [176, 56]) + rr([168, 50], [186, 60], 8, 'p-pad') + circ(piv, 3, 'p-metal'),
        cables: [{ from: add(plF[0], [-12, 0]), fromMove: 0, to: [50, 146] }, { from: hF[0], fromMove: 2, to: piv }, { from: add(plN[0], [-12, 0]), fromMove: 1, to: [50, 146] }, { from: hN[0], fromMove: 3, to: piv }],
        move: [{ svg: plate(plF[0]), to: offs(plF), z: 'back' }, { svg: plate(plN[0]), to: offs(plN), z: 'front' },
          { svg: grip(hF[0]), to: offs(hF), z: 'back' }, { svg: grip(hN[0]), to: offs(hN), z: 'front' }],
      },
    };
  }

  /* ---------------- ROWING MACHINE ---------------- */
  {
    const ank = [152, 150], toe = [7, -8];
    const xFin = f2(ank[0] - Math.sqrt(65.5 * 65.5 - 16));
    const n0 = P([120, 146], -62, 46), n1 = P([88, 146], -62, 46), n2 = P([xFin, 146], -105, 46), n3 = P([xFin, 146], -110, 46);
    const hd = [P(n0, 18, 51), P(n1, 18, 51), P(n2, 14, 51), null];
    const u3 = [Math.cos(-110 * R), Math.sin(-110 * R)];
    hd[3] = pt(n3[0] - u3[0] * 17 + 9 * -u3[1], n3[1] - u3[1] * 17 + 9 * u3[0]);
    hd[3] = add(hd[3], [3, 0]);
    const poses = [
      pose({ hip: [120, 146], ta: -62, foot: ank, toe, hand: hd[0], cue: 'Recover: arms, then body, then slide forward', hold: 150, focus: [133, 132] }),
      pose({ hip: [88, 146], ta: -62, foot: ank, toe, hand: hd[1], cue: 'Drive with the legs first', focus: [104, 140] }),
      pose({ hip: [xFin, 146], ta: -105, foot: ank, toe, hand: hd[2], cue: 'Then swing the body back', focus: [86, 125] }),
      pose({ hip: [xFin, 146], ta: -110, foot: ank, toe, hand: hd[3], es: 1, cue: 'Finish: handle to lower ribs', hold: 200, focus: [74, 118] }),
    ];
    const hips = poses.map(p => p.hip);
    const seat = rr([108, 151], [128, 151], 6, 'p-pad');
    const handle = rr(add(hd[0], [0, -5]), add(hd[0], [0, 5]), 4, 'p-metal');
    A['rowing-machine'] = {
      dur: 750, thumb: 0, poses,
      props: {
        back: ln([18, 168], [246, 168]) + rr([24, 157], [206, 157], 4, 'p-metal') + ln([30, 159], [30, 168]) + ln([200, 159], [200, 168])
          + rr([150, 160], [162, 142], 5, 'p-pad') + ln([156, 158], [156, 168]) + circ([222, 136], 22, 'p-weight') + circ([222, 136], 5, 'p-metal'),
        cables: [{ from: [204, 128], to: 'hand' }],
        move: [{ svg: seat, to: offs(hips), z: 'back' }, { svg: handle, to: offs(hd), z: 'front' }],
      },
    };
  }

  window.ANIMS = Object.assign(window.ANIMS || {}, A);
})();
