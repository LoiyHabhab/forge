// Side-view exercise animations (set D: common gym machines & accessories). Format: see dev/ANIM_SPEC.md
// Poses are built with the same small IK helpers as anim-a.js so joints land exactly on seats, pads, handles and plates.
// pec-deck, hip-abduction and hip-adduction are drawn from the FRONT and rear-delt-machine from BEHIND,
// because those movements happen side-to-side and are invisible from the side.
(function () {
  const R = Math.PI / 180;
  const f2 = v => Math.round(v * 10) / 10;
  const pt = (x, y) => [f2(x), f2(y)];
  const P = (o, a, l) => pt(o[0] + l * Math.cos(a * R), o[1] + l * Math.sin(a * R));
  const add = (a, b) => pt(a[0] + b[0], a[1] + b[1]);
  const sub = (a, b) => pt(a[0] - b[0], a[1] - b[1]);
  const mid = (a, b, t = 0.5) => pt(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t);
  // two-bone IK: joint between root a and end b. side -1 / +1 picks which way the joint bends
  function ik(a, b, l1, l2, side) {
    const dx = b[0] - a[0], dy = b[1] - a[1];
    const d = Math.min(Math.max(Math.hypot(dx, dy), Math.abs(l1 - l2) + 0.01), l1 + l2 - 0.01);
    const al = Math.acos((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d));
    const ang = Math.atan2(dy, dx) + side * al;
    return pt(a[0] + l1 * Math.cos(ang), a[1] + l1 * Math.sin(ang));
  }
  // o: hip, ta (torso angle deg, -90 = upright), ht (head tilt), foot/footB, hand/handB, ks (knee side), es (elbow side)
  function pose(o) {
    const p = { hip: pt(o.hip[0], o.hip[1]) };
    p.neck = o.neck || P(p.hip, o.ta, 46);
    p.head = P(p.neck, (o.ta ?? Math.atan2(p.neck[1] - p.hip[1], p.neck[0] - p.hip[0]) / R) + (o.ht || 0), 16);
    p.foot = o.foot; p.knee = o.knee || ik(p.hip, o.foot, 35, 33, o.ks ?? -1);
    if (o.footB) { p.footB = o.footB; p.kneeB = o.kneeB || ik(p.hip, o.footB, 35, 33, o.ksB ?? -(o.ks ?? -1)); }
    p.hand = o.hand; p.elbow = o.elbow || ik(p.neck, o.hand, 27, 25, o.es ?? 1);
    if (o.handB) { p.handB = o.handB; p.elbowB = o.elbowB || ik(p.neck, o.handB, 27, 25, o.esB ?? -(o.es ?? 1)); }
    for (const k of ['toe', 'toeB', 'focus', 'cue', 'hold']) if (o[k] != null) p[k] = o[k];
    return p;
  }
  const rr = (a, b, w, cls) => {
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]), ang = Math.atan2(b[1] - a[1], b[0] - a[0]) / R;
    return `<rect class="${cls}" x="${f2(-L / 2 - w / 2)}" y="${f2(-w / 2)}" width="${f2(L + w)}" height="${w}" rx="${f2(w / 2)}" transform="translate(${f2((a[0] + b[0]) / 2)} ${f2((a[1] + b[1]) / 2)}) rotate(${f2(ang)})"/>`;
  };
  const ln = (a, b, cls = 'p-frame') => `<line class="${cls}" x1="${a[0]}" y1="${a[1]}" x2="${b[0]}" y2="${b[1]}"/>`;
  const pl = (pts, cls = 'p-frame') => `<polyline class="${cls}" points="${pts.map(p => p.join(',')).join(' ')}"/>`;
  const circ = (c, r, cls) => `<circle class="${cls}" cx="${c[0]}" cy="${c[1]}" r="${r}"/>`;
  const box = (x, y, w, h, cls, rx = 2) => `<rect class="${cls}" x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}"/>`;
  function stack(x, yb, w, n, lift) {
    let fixed = '', mov = '';
    for (let i = 0; i < n; i++) {
      const s = box(x, yb - (i + 1) * 6, w, 5, 'p-weight', 1);
      if (i >= n - lift) mov += s; else fixed += s;
    }
    mov += ln([x + w / 2, yb - n * 6 - 1], [x + w / 2, yb - n * 6 - 6], 'p-frame-thin');
    return { fixed, mov, top: [x + w / 2, yb - n * 6 - 6] };
  }
  // weight stack in a frame with a top pulley; rise = per-pose upward lift (>=0)
  function addStack(props, x, yb, w, n, lift, rise, pulleyY) {
    const st = stack(x, yb, w, n, lift);
    props.back += st.fixed + circ([st.top[0], pulleyY], 3, 'p-frame-thin');
    props.move = props.move || []; props.cables = props.cables || [];
    props.cables.push({ from: st.top, fromMove: props.move.length, to: [st.top[0], pulleyY + 3] });
    props.move.push({ svg: st.mov, to: rise.map(r => [0, -f2(Math.abs(r))]), z: 'back' });
    return props;
  }
  const tower = (x0, x1, top) => ln([x0, 168], [x0, top]) + ln([x1, 168], [x1, top]) + ln([x0, top], [x1, top]);
  const offs = pts => pts.map(p => sub(p, pts[0]));
  const dumbbell = c => circ(c, 6.5, 'p-weight') + circ(c, 2, 'p-metal');

  // torso unit vector u (hip->neck) and front normal f (the way the chest faces) for torso angle t
  const frame = t => { const u = [Math.cos(t * R), Math.sin(t * R)]; return { u, f: [-u[1], u[0]] }; };
  const at = (o, u, a, f, b) => pt(o[0] + u[0] * a + f[0] * b, o[1] + u[1] * a + f[1] * b);
  const A = {};

  /* ======== FRONT-VIEW SEATED FIGURE (pec deck, hip abduction/adduction) ======== */
  const FX = 130, FH = [FX, 96];
  const fneck = [FX, 50];
  // knees apart (thighs come toward the viewer), shins hanging down: reads as seated from the front
  const frontLegs = (kx, ky, fy, tx = 3) => ({ knee: [FX - kx, ky], kneeB: [FX + kx, ky], foot: [FX - kx + 1, fy], footB: [FX + kx - 1, fy], toe: [-tx, 3], toeB: [tx, 3] });
  const frontSeat = (back = true) => (back ? box(FX - 17, 44, 34, 52, 'p-pad', 4) : '')
    + rr([FX - 24, 99], [FX + 24, 99], 8, 'p-pad') + ln([FX, 104], [FX, 160]) + ln([FX - 30, 168], [FX + 30, 168]) + ln([FX, 160], [FX - 24, 168]) + ln([FX, 160], [FX + 24, 168]);

  /* ---------------- PEC DECK (front view) ---------------- */
  {
    const legs = frontLegs(17, 127, 166);
    const mk = (h, hB, cue, hold) => pose(Object.assign({ hip: FH, neck: fneck, ta: -90, hand: h, handB: hB, es: -1, esB: 1, cue, hold, focus: [FX - 8, 63] }, legs));
    const open = [[80, 64], [180, 64]], half = [[94, 78], [166, 78]], shut = [[125, 78], [135, 78]];
    const poses = [
      mk(open[0], open[1], 'Open slowly — arms in line with your body, inhale', 200),
      mk(half[0], half[1], 'Hug a big tree, elbows slightly bent'),
      mk(shut[0], shut[1], 'Hands meet in front of chest — squeeze, exhale', 250),
    ];
    // machine arms hang from pivots above the shoulders and swing with the hands
    const pivN = [FX - 22, 14], pivB = [FX + 22, 14];
    const grip = h => rr(add(h, [0, -7]), add(h, [0, 7]), 4.5, 'p-metal');
    const props = {
      back: tower(60, 200, 12) + rr(pivN, pivB, 4, 'p-frame-thin') + frontSeat(),
      cables: [{ from: pivN, to: 'hand' }, { from: pivB, to: 'handB' }],
      move: [{ svg: grip(open[1]), to: offs(poses.map(p => p.handB)), z: 'back' }, { svg: grip(open[0]), to: offs(poses.map(p => p.hand)), z: 'front' }],
    };
    A['pec-deck'] = { dur: 1500, thumb: 2, poses, props };
  }

  /* ---------------- REAR DELT MACHINE (view from behind, chest on pad) ---------------- */
  {
    const legs = frontLegs(17, 127, 166, 0);
    const mk = (h, hB, cue, hold) => pose(Object.assign({ hip: FH, neck: fneck, ta: -90, hand: h, handB: hB, es: -1, esB: 1, cue, hold, focus: [FX - 15, 53] }, legs));
    const shut = [[125, 60], [135, 60]], half = [[94, 66], [166, 66]], open = [[79, 56], [181, 56]];
    const poses = [
      mk(shut[0], shut[1], 'Return slowly, handles meet in front', 200),
      mk(half[0], half[1], 'Sweep arms out wide, elbows soft'),
      mk(open[0], open[1], 'Arms in line with body — squeeze, exhale', 250),
    ];
    const pivN = [FX - 22, 14], pivB = [FX + 22, 14];
    const grip = h => rr(add(h, [0, -6]), add(h, [0, 6]), 4.5, 'p-metal');
    const props = {
      // chest pad sits on the far side of the body (you face it), so only its edges show around the torso
      back: tower(60, 200, 12) + rr(pivN, pivB, 4, 'p-frame-thin') + box(FX - 19, 52, 38, 36, 'p-pad', 6) + frontSeat(false),
      cables: [{ from: pivN, to: 'hand' }, { from: pivB, to: 'handB' }],
      move: [{ svg: grip(shut[1]), to: offs(poses.map(p => p.handB)), z: 'back' }, { svg: grip(shut[0]), to: offs(poses.map(p => p.hand)), z: 'front' }],
    };
    A['rear-delt-machine'] = { dur: 1400, thumb: 2, poses, props };
  }

  /* ---------------- HIP ABDUCTION / ADDUCTION (front view) ---------------- */
  // Thighs rotate outward around the hip; shins hang from the knees onto footrests that swing with them.
  const hipMachine = (id, kneeIn, kneeOut, outward) => {
    const hands = { hand: [108, 94], handB: [152, 94] };
    const legAt = (kx, ky) => {
      const k = [FX - kx, ky], kB = [FX + kx, ky];
      return { knee: k, kneeB: kB, foot: add(k, [0, 33]), footB: add(kB, [0, 33]), toe: [-3, 3], toeB: [3, 3] };
    };
    const order = outward ? [kneeIn, kneeOut] : [kneeOut, kneeIn];
    const mids = [order[0], [(order[0][0] + order[1][0]) / 2, (order[0][1] + order[1][1]) / 2], order[1]];
    const cues = outward
      ? ['Bring knees back in slowly, inhale', 'Push knees out against the pads', 'Widest comfortable point — pause, exhale']
      : ['Open slowly to a light stretch, inhale', 'Squeeze knees together', 'Pads meet — pause, exhale'];
    const focus = outward ? [FX - 13, 97] : [FX - 9, 112];
    const poses = mids.map((m, i) => pose(Object.assign({ hip: FH, neck: fneck, ta: -90, es: 1, esB: -1, cue: cues[i], hold: i === 0 ? 200 : i === 2 ? 250 : 0, focus }, hands, legAt(m[0], m[1]))));
    const sgn = outward ? -1 : 1; // pad on outside (abduction) or inside (adduction) of the near knee
    const padN = p => rr(add(p.knee, [sgn * 6.5, -9]), add(p.knee, [sgn * 6.5, 7]), 6, 'p-pad');
    const padB = p => rr(add(p.kneeB, [-sgn * 6.5, -9]), add(p.kneeB, [-sgn * 6.5, 7]), 6, 'p-pad');
    const rest = c => rr(add(c, [-6, 5]), add(c, [6, 5]), 4, 'p-metal');
    const p0 = poses[0];
    const props = {
      back: box(FX - 17, 44, 34, 52, 'p-pad', 4)
        + rr([FX - 24, 99], [FX + 24, 99], 8, 'p-pad') + ln([FX, 104], [FX, 168]) + ln([FX - 40, 168], [FX + 40, 168])
        + rr([102, 92], [112, 92], 4, 'p-metal') + rr([148, 92], [158, 92], 4, 'p-metal') + ln([FX - 22, 99], [104, 92], 'p-frame-thin') + ln([FX + 22, 99], [156, 92], 'p-frame-thin')
        + box(196, 110, 26, 58, 'p-weight', 3) + ln([196, 120], [FX + 30, 120], 'p-frame-thin'),
      cables: [
        { from: add(p0.foot, [0, 5]), fromMove: 0, to: [FX, 150] }, { from: add(p0.footB, [0, 5]), fromMove: 1, to: [FX, 150] },
      ],
      move: [
        { svg: rest(p0.foot), to: offs(poses.map(p => p.foot)), z: 'front' },
        { svg: rest(p0.footB), to: offs(poses.map(p => p.footB)), z: 'back' },
        { svg: padB(p0), to: offs(poses.map(p => p.kneeB)), z: 'back' },
        { svg: padN(p0), to: offs(poses.map(p => p.knee)), z: 'front' },
      ],
    };
    A[id] = { dur: 1400, thumb: 2, poses, props };
  };
  hipMachine('hip-abduction', [10, 129], [28, 117], true);
  hipMachine('hip-adduction', [10, 129], [26, 119], false);

  /* ---------------- SEATED CABLE ROW (V-handle, low pulley) ---------------- */
  {
    const H = [92, 145], ank = [157, 136], toe = [4, -10];
    const t0 = -84, t1 = -94;
    const n0 = P(H, t0, 46), n1 = P(H, t1, 46);
    const h0 = P(n0, 16, 51.5);
    const h1 = add(n1, [15, 26]);
    const hm = mid(h0, h1, 0.5);
    const poses = [
      pose({ hip: H, ta: t0, foot: ank, toe, hand: h0, cue: 'Arms long, let shoulders reach — back stays straight', hold: 200, focus: add(n0, [-5, 16]) }),
      pose({ hip: H, ta: (t0 + t1) / 2, foot: ank, toe, hand: hm, es: 1, cue: 'Pull elbows back past your ribs', focus: add(n0, [-6, 16]) }),
      pose({ hip: H, ta: t1, foot: ank, toe, hand: h1, es: 1, cue: 'Handle to lower ribs, squeeze, exhale', hold: 250, focus: add(n1, [-6, 15]) }),
    ];
    const off = offs(poses.map(p => p.hand));
    const pul = [184, 140];
    const vh = rr(add(h0, [2, -4]), add(h0, [2, 4]), 4, 'p-metal') + ln(add(h0, [2, 0]), add(h0, [8, 0]), 'p-frame-thin');
    const props = {
      back: ln([30, 168], [236, 168]) + rr([54, 152], [150, 152], 7, 'p-pad') + ln([62, 156], [62, 168]) + ln([140, 156], [140, 168])
        + rr([164, 123], [170, 151], 6, 'p-pad') + ln([167, 151], [171, 168]) + ln([150, 160], [196, 160])
        + tower(196, 232, 20) + circ(pul, 4, 'p-frame-thin') + ln([pul[0] + 4, pul[1]], [196, pul[1]], 'p-frame-thin'),
      cables: [{ from: add(pul, [-3, -2]), to: 'hand' }],
      move: [],
    };
    addStack(props, 203, 166, 22, 8, 3, off.map(d => d[0] * 0.6), 30);
    props.move.push({ svg: vh, to: off, z: 'front' });
    A['cable-row'] = { dur: 1500, thumb: 2, poses, props };
  }

  /* ---------------- SEATED CALF RAISE ---------------- */
  {
    const H = [92, 122], ball = [148, 149];
    // ankle rotates around the ball of the foot (fixed on the plate)
    const ankAt = a => P(ball, a, 11.4);
    const angs = [168, 196, 226];
    const cues = ['Lower heels slowly for a calf stretch', 'Push through the balls of your feet', 'Highest point — pause, exhale'];
    const poses = angs.map((a, i) => {
      const ank = ankAt(a);
      const knee = add(ank, [-2, -33]);
      return pose({ hip: H, ta: -86, foot: ank, knee, toe: sub(ball, ank), hand: add(knee, [-8, -9]), es: 1, cue: cues[i], hold: i === 0 ? 250 : i === 2 ? 250 : 0, focus: add(ank, [-4, -18]) });
    });
    const knees = poses.map(p => p.knee);
    const k0 = knees[0];
    const pad = rr(add(k0, [-14, -6]), add(k0, [2, -6]), 8, 'p-pad') + ln(add(k0, [2, -6]), add(k0, [26, -6])) + ln(add(k0, [24, -6]), add(k0, [24, -20]), 'p-frame-thin') + circ(add(k0, [24, -14]), 9, 'p-weight') + circ(add(k0, [24, -14]), 2, 'p-metal');
    const piv = [186, 160];
    const props = {
      back: ln([36, 168], [222, 168]) + rr([70, 128], [104, 128], 8, 'p-pad') + ln([86, 132], [86, 168]) + ln([70, 168], [102, 168])
        + box(142, 150, 22, 6, 'p-metal', 2) + ln([153, 156], [153, 168]) + ln([153, 160], piv) + ln(piv, [piv[0], 168]) + circ(piv, 3, 'p-metal'),
      cables: [{ from: add(k0, [26, -6]), fromMove: 0, to: piv }],
      move: [{ svg: pad, to: offs(knees), z: 'front' }],
    };
    A['seated-calf-raise'] = { dur: 1200, thumb: 2, poses, props };
  }

  /* ---------------- STANDING CALF RAISE (on a step) ---------------- */
  {
    const ball = [116, 149];
    const angs = [176, 198, 232];
    const cues = ['Lower heels below the step, slow stretch', 'Rise onto the balls of your feet', 'Up tall — pause, exhale'];
    const rail = [140, 80];
    const poses = angs.map((a, i) => {
      const ank = P(ball, a, 11.4);
      const hip = add(ank, [-1, -67.8]);
      return pose({ hip, ta: -90, foot: ank, knee: add(ank, [0, -33]), toe: sub(ball, ank), hand: rail, es: 1, cue: cues[i], hold: i === 0 ? 250 : i === 2 ? 300 : 0, focus: add(ank, [-4, -18]) });
    });
    const props = {
      back: ln([40, 168], [210, 168]) + box(108, 150, 62, 18, 'p-pad', 3) + ln([144, 150], [144, 62]) + ln([138, 62], [150, 62]),
    };
    A['standing-calf-raise'] = { dur: 1100, thumb: 2, poses, props };
  }

  /* ---------------- ASSISTED PULL-UP (kneeling pad) ---------------- */
  {
    const hnd = [138, 18];
    const mk = (neckY, cue, hold) => {
      const neck = [124, neckY];
      const hip = [123, neckY + 46];
      const knee = [123, hip[1] + 35];
      const foot = [90, knee[1] + 1];
      return pose({ hip, neck, ta: -91, ht: -6, knee, foot, toe: [-9, 4], hand: hnd, es: 1, cue, hold, focus: add(neck, [-6, 18]) });
    };
    const poses = [
      mk(67, 'Lower slowly until arms are straight, inhale', 200),
      mk(46, 'Shoulders down, drive elbows down to your sides'),
      mk(29, 'Chin over the handles — squeeze, exhale', 250),
    ];
    const knees = poses.map(p => p.knee);
    const k0 = knees[0];
    // kneeling pad rides up and down the machine column on a carriage
    const pad = rr(add(k0, [-30, 7]), add(k0, [6, 7]), 8, 'p-pad') + ln(add(k0, [6, 8]), [172, k0[1] + 8]) + rr([171, k0[1] + 2], [171, k0[1] + 14], 5, 'p-metal');
    const props = {
      back: ln([30, 168], [236, 168]) + ln([170, 168], [170, 8]) + ln([200, 168], [200, 8]) + ln([128, 8], [200, 8]) + ln([hnd[0] - 4, 8], [hnd[0] - 4, 18])
        + rr([58, 128], [84, 128], 5, 'p-metal') + ln([71, 130], [71, 168]) + ln([60, 168], [84, 168]),
      move: [{ svg: pad, to: offs(knees), z: 'back' }],
      front: rr([hnd[0] - 4, 18], [hnd[0] + 1, 18], 4, 'p-metal') + rr([hnd[0], 13], [hnd[0], 23], 4, 'p-metal'),
    };
    // the counterweight is lifted when you kneel low (most help at the bottom)
    addStack(props, 174, 166, 22, 8, 3, poses.map(p => 0.8 * (p.neck[1] - 29)), 14);
    A['assisted-pullup'] = { dur: 1500, thumb: 1, poses, props };
  }

  /* ---------------- HACK SQUAT (45° sled) ---------------- */
  {
    const ta = -128, u = [Math.cos(ta * R), Math.sin(ta * R)], bk = [u[1], -u[0]]; // bk: toward the back pad (down-left)
    const ank = [158, 150], toe = [10, -2];
    const hip0 = pt(ank[0] - 3 + u[0] * 65, ank[1] + u[1] * 65);
    const along = s => pt(hip0[0] - u[0] * s, hip0[1] - u[1] * s);
    const ss = [0, 16, 32];
    const cues = ['Stand up — knees soft, back on pad, exhale', 'Lower under control, knees over toes', 'Thighs about parallel to the platform, inhale'];
    const poses = ss.map((s, i) => {
      const hip = along(s), neck = P(hip, ta, 46);
      return pose({ hip, ta, ht: 14, foot: ank, toe, hand: add(neck, [4, 2]), es: 1, cue: cues[i], hold: i === 0 ? 200 : i === 2 ? 200 : 0, focus: add(mid(hip, ik(hip, ank, 35, 33, -1)), [0, -4]) });
    });
    const hips = poses.map(p => p.hip);
    const h0 = hips[0], n0 = poses[0].neck;
    const L = (o, a, b) => pt(o[0] + u[0] * a + bk[0] * b, o[1] + u[1] * a + bk[1] * b);
    const sled = rr(L(h0, -4, 9), L(h0, 50, 9), 9, 'p-pad') + rr(L(n0, -2, 1), L(n0, 6, -5), 7, 'p-pad') + rr(add(n0, [4, -3]), add(n0, [6, 6]), 3.5, 'p-metal');
    const r0 = L(ank, 6, 22), r1 = L(ank, 130, 22);
    const props = {
      back: ln([30, 168], [236, 168]) + rr(r0, r1, 4, 'p-frame-thin') + ln(r1, [r1[0], 168]) + ln(L(ank, 70, 22), [L(ank, 70, 22)[0], 168])
        + rr(add(ank, [-8, 5]), add(ank, [18, 2]), 6, 'p-pad') + ln(add(ank, [4, 7]), [ank[0] + 4, 168]) + ln([ank[0] + 4, 168], r0),
      move: [{ svg: sled, to: offs(hips), z: 'back' }],
    };
    A['hack-squat'] = { dur: 1500, thumb: 2, poses, props };
  }

  /* ---------------- SMITH MACHINE SQUAT ---------------- */
  {
    const BX = 118, ank = [BX + 8, 166];
    const cues = ['Stand tall, re-brace, exhale near the top', 'Sit down and slightly back, chest up', 'Thighs about parallel, heels down, inhale'];
    const neckYs = [52, 74, 93], tas = [-88, -76, -66];
    const poses = neckYs.map((ny, i) => {
      const neck = [BX + 4, ny];
      const hip = P(neck, tas[i] + 180, 46);
      const bar = add(neck, [-4, 3]);
      const { u, f } = frame(tas[i]);
      return pose({ hip, neck, ta: tas[i], ht: i ? -8 : 0, foot: ank, hand: add(bar, [1, -1]), elbow: at(neck, u, -24, f, -12), es: 1, cue: cues[i], hold: i === 0 ? 200 : i === 2 ? 200 : 0, focus: add(mid(hip, ik(hip, ank, 35, 33, -1)), [0, -4]) });
    });
    const bars = poses.map(p => add(p.neck, [-4, 3]));
    const b0 = bars[0];
    const bar = circ(b0, 21, 'p-weight') + circ(b0, 14, 'p-weight') + circ(b0, 3, 'p-metal') + rr(add(b0, [-6, 0]), add(b0, [6, 0]), 3, 'p-metal');
    const stopY = f2(bars[2][1] + 24);
    const props = {
      back: ln([30, 168], [220, 168]) + ln([b0[0] - 26, 168], [b0[0] - 26, 14]) + ln([b0[0] + 34, 168], [b0[0] + 34, 14]) + ln([b0[0] - 26, 14], [b0[0] + 34, 14])
        + rr([b0[0] - 2, 16], [b0[0] - 2, 166], 3, 'p-metal')
        + rr([b0[0] - 30, stopY], [b0[0] - 18, stopY], 4, 'p-metal'),
      move: [{ svg: bar, to: offs(bars), z: 'back' }],
    };
    A['smith-squat'] = { dur: 1600, thumb: 2, poses, props };
  }

  /* ---------------- MACHINE PREACHER CURL ---------------- */
  {
    const H = [92, 132], ta = -76, neck = P(H, ta, 46);
    const el = P(neck, 52, 27);
    const angs = [40, -10, -68];
    const cues = ['Lower slowly — stop just short of straight', 'Curl up, upper arms stay on the pad', 'Squeeze biceps at the top, exhale'];
    const poses = angs.map((a, i) => pose({ hip: H, ta, foot: [130, 166], hand: P(el, a, 25), elbow: el, cue: cues[i], hold: i === 0 ? 200 : i === 2 ? 250 : 0, focus: add(mid(neck, el, 0.55), [1, -5]) }));
    const hands = poses.map(p => p.hand);
    const u = [Math.cos(52 * R), Math.sin(52 * R)], nrm = [u[1], -u[0]]; // nrm points up-right of the arm; pad sits under (−nrm)
    const padA = add(neck, [u[0] * 4 - nrm[0] * 7, u[1] * 4 - nrm[1] * 7]), padB = add(el, [u[0] * 2 - nrm[0] * 7, u[1] * 2 - nrm[1] * 7]);
    const props = {
      back: ln([16, 168], [190, 168]) + tower(18, 48, 40) + ln([80, 140], [80, 168]) + ln([48, 150], [118, 150]) + ln([116, 150], [116, 168])
        + rr([74, 139], [108, 139], 8, 'p-pad') + rr(padA, padB, 9, 'p-pad') + ln(add(padB, [-2, 6]), [118, 150]),
      front: circ(el, 3, 'p-metal'),
      cables: [{ from: el, to: 'hand' }],
      move: [],
    };
    addStack(props, 22, 166, 22, 8, 3, hands.map(h => (hands[0][1] - h[1]) * 0.5), 46);
    props.move.push({ svg: rr(add(hands[0], [-3, -4]), add(hands[0], [3, 4]), 4.5, 'p-metal'), to: offs(hands), z: 'front' });
    A['preacher-curl'] = { dur: 1300, thumb: 1, poses, props };
  }

  /* ---------------- BACK EXTENSION (45° roman chair) ---------------- */
  {
    const ank = [70, 148], legDir = -45;
    const hip = P(ank, legDir, 67);
        const toe = [7, 8];
    const tas = [-45, 0, 42];
    const cues = ['Rise until body is one straight line — no further, exhale', 'Squeeze glutes, back stays flat', 'Hinge at the hips, feel the hamstring stretch, inhale'];
    const poses = tas.map((t, i) => {
      const neck = P(hip, t, 46);
      const { u, f } = frame(t);
      return pose({ hip, ta: t, ht: 8, foot: ank, knee: P(ank, legDir, 33), toe, elbow: at(neck, u, -23, f, 12), hand: at(neck, u, -3, f, 7), cue: cues[i], hold: i === 0 ? 250 : i === 2 ? 200 : 0, focus: add(hip, [-4, -4]) });
    });
    const padC = add(hip, [2, 11]);
    const props = {
      back: ln([30, 168], [220, 168]) + rr(add(ank, [3, 5]), add(ank, [13, -5]), 6, 'p-metal') + circ(add(ank, [-6, -3]), 4, 'p-pad')
        + ln(add(ank, [6, 4]), add(padC, [-6, 8])) + ln(add(ank, [6, 4]), [ank[0] + 2, 168]) + ln(add(padC, [-2, 8]), [padC[0] + 8, 168]) + ln([ank[0] - 14, 168], [padC[0] + 22, 168])
        + rr(add(padC, [-8, 2]), add(padC, [8, -2]), 9, 'p-pad'),
    };
    A['back-extension'] = { dur: 1400, thumb: 2, poses, props };
  }

  /* ---------------- AB CRUNCH MACHINE ---------------- */
  {
    const H = [98, 132], foot = [136, 163];
    const tas = [-96, -80, -64];
    const cues = ['Return slowly, stack never touches, inhale', 'Curl ribs toward hips', 'Crunch and squeeze abs, exhale'];
    const poses = tas.map((t, i) => {
      const neck = P(H, t, 46), { u, f } = frame(t);
      return pose({ hip: H, ta: t, ht: 10 + i * 10, foot, toe: [11, 2], hand: at(neck, u, 7, f, 7), elbow: at(neck, u, -17, f, 21), cue: cues[i], hold: i === 0 ? 200 : i === 2 ? 250 : 0, focus: add(mid(H, neck, 0.45), [8, 0]) });
    });
    const hands = poses.map(p => p.hand);
    const piv = [94, 124];
    const grip = rr(add(hands[0], [-3, -3]), add(hands[0], [3, 3]), 4.5, 'p-metal');
    const props = {
      back: ln([16, 168], [190, 168]) + tower(18, 48, 40) + ln([82, 140], [82, 168]) + ln([48, 150], [120, 150]) + ln([118, 150], [118, 168])
        + rr([80, 139], [114, 139], 8, 'p-pad') + rr([85, 130], [80, 86], 9, 'p-pad') + rr([140, 154], [140, 154], 8, 'p-pad') + ln([140, 158], [140, 168]) + ln([120, 160], [140, 160])
        + circ(piv, 3, 'p-metal'),
      cables: [{ from: piv, to: 'hand' }],
      move: [],
    };
    addStack(props, 22, 166, 22, 8, 3, hands.map(h => (h[0] - hands[0][0]) * 0.6), 46);
    props.move.push({ svg: grip, to: offs(hands), z: 'front' });
    A['ab-crunch-machine'] = { dur: 1300, thumb: 2, poses, props };
  }

  /* ---------------- HIP THRUST (upper back on bench) ---------------- */
  {
    const neck = [82, 132], ank = [160, 166];
    const hipYs = [158, 146, 132];
    const cues = ['Lower hips slowly, chin tucked', 'Drive through heels', 'Hips up: flat from shoulders to knees — squeeze glutes, exhale'];
    const poses = hipYs.map((hy, i) => {
      const dy = hy - neck[1], dx = Math.sqrt(46 * 46 - dy * dy);
      const hip = [f2(neck[0] + dx), hy];
      const t = Math.atan2(neck[1] - hip[1], neck[0] - hip[0]) / R;
      const hand = add(hip, [-3, -9]);
      return pose({ hip, neck, ta: t, ht: 28, foot: ank, hand, es: -1, cue: cues[i], hold: i === 0 ? 200 : i === 2 ? 350 : 0, focus: add(hip, [-3, 5]) });
    });
    const dbs = poses.map(p => add(p.hip, [-1, -11]));
    const props = {
      back: ln([30, 168], [220, 168]) + rr([58, 140], [84, 140], 9, 'p-pad') + ln([62, 144], [62, 168]) + ln([80, 144], [80, 168]),
      move: [{ svg: dumbbell(dbs[0]), to: offs(dbs), z: 'front' }],
    };
    A['hip-thrust'] = { dur: 1300, thumb: 2, poses, props };
  }

  /* ---------------- INCLINE DUMBBELL PRESS (~40° bench) ---------------- */
  {
    const H = [140, 131], ta = -140, neck = P(H, ta, 46);
    const foot = [176, 166];
    // elbows flare ~45° to the side, so from the side the upper arm points down the torso and the forearm stays vertical
    const eb = P(neck, 58, 27), em = P(neck, -22, 27);
    const bot = add(eb, [0, -25]), midH = add(em, [0, -25]), top = P(neck, -86, 51.5);
    const poses = [
      pose({ hip: H, ta, ht: 12, foot, hand: bot, elbow: eb, cue: 'Lower slowly to upper chest, inhale', hold: 200, focus: add(neck, [8, 8]) }),
      pose({ hip: H, ta, ht: 12, foot, hand: midH, elbow: em, cue: 'Press up and slightly in', focus: add(neck, [8, 8]) }),
      pose({ hip: H, ta, ht: 12, foot, hand: top, es: -1, cue: 'Over upper chest, exhale — elbows soft', hold: 200, focus: add(neck, [8, 8]) }),
    ];
    const u = [Math.cos(ta * R), Math.sin(ta * R)], bk = [u[1], -u[0]];
    const L = (a, b) => pt(H[0] + u[0] * a + bk[0] * b, H[1] + u[1] * a + bk[1] * b);
    const hands = poses.map(p => p.hand);
    const props = {
      back: ln([30, 168], [220, 168]) + rr(L(-2, 9), L(62, 9), 9, 'p-pad') + rr([H[0] - 6, H[1] + 9], [H[0] + 20, H[1] + 9], 8, 'p-pad')
        + ln([H[0] + 6, H[1] + 13], [H[0] + 6, 168]) + ln(L(40, 14), [L(40, 14)[0], 168]) + ln([L(40, 14)[0] - 10, 168], [H[0] + 20, 168]),
      move: [{ svg: dumbbell(hands[0]), to: offs(hands), z: 'front' }],
    };
    A['incline-db-press'] = { dur: 1300, thumb: 2, poses, props };
  }

  window.ANIMS = Object.assign(window.ANIMS || {}, A);
})();
