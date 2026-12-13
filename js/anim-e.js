// Side-view exercise animations (set E: home / bodyweight work with a chair, a wall, a table, the stairs and a mat).
// Format: see dev/ANIM_SPEC.md. Poses are built with the same small IK helpers as anim-d.js so hands and feet land exactly on
// the floor, the wall, the chair seat and the table edge. bw-lateral-lunge and step-jacks happen side-to-side, so their drawing
// is a view from the FRONT (limbs that point toward the viewer are foreshortened with armLen / legLen / torsoLen).
// The continuous movements (march, step jacks, mountain climber, bicycle crunch, shadow boxing, stairs) are `cycle` loops
// sampled from a phase function, so the in-betweens are smooth and a planted foot has exactly the same target while it is down.
(function () {
  const R = Math.PI / 180, PI = Math.PI;
  const f2 = v => Math.round(v * 10) / 10;
  const pt = (x, y) => [f2(x), f2(y)];
  const P = (o, a, l) => pt(o[0] + l * Math.cos(a * R), o[1] + l * Math.sin(a * R));
  const add = (a, b) => pt(a[0] + b[0], a[1] + b[1]);
  const sub = (a, b) => pt(a[0] - b[0], a[1] - b[1]);
  const mid = (a, b, t = 0.5) => pt(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t);
  const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  const sm = t => { t = Math.min(1, Math.max(0, t)); return t * t * (3 - 2 * t); };
  // two-bone IK: joint between root a and end b. side -1 / +1 picks which way the joint bends
  function ik(a, b, l1, l2, side) {
    const dx = b[0] - a[0], dy = b[1] - a[1];
    const d = Math.min(Math.max(Math.hypot(dx, dy), Math.abs(l1 - l2) + 0.01), l1 + l2 - 0.01);
    const al = Math.acos((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d));
    const ang = Math.atan2(dy, dx) + side * al;
    return pt(a[0] + l1 * Math.cos(ang), a[1] + l1 * Math.sin(ang));
  }
  // o: hip, ta (torso angle deg, -90 = upright) or neck, ht (head tilt), foot/footB, hand/handB, ks (knee side), es (elbow side)
  function pose(o) {
    const p = { hip: pt(o.hip[0], o.hip[1]) };
    p.neck = o.neck ? pt(o.neck[0], o.neck[1]) : P(p.hip, o.ta, 46);
    p.head = o.head || P(p.neck, (o.ta ?? Math.atan2(p.neck[1] - p.hip[1], p.neck[0] - p.hip[0]) / R) + (o.ht || 0), 16);
    p.foot = pt(o.foot[0], o.foot[1]); p.knee = o.knee || ik(p.hip, p.foot, 35, 33, o.ks ?? -1);
    if (o.footB) { p.footB = pt(o.footB[0], o.footB[1]); p.kneeB = o.kneeB || ik(p.hip, p.footB, 35, 33, o.ksB ?? o.ks ?? -1); }
    p.hand = pt(o.hand[0], o.hand[1]); p.elbow = o.elbow || ik(p.neck, p.hand, 27, 25, o.es ?? 1);
    if (o.handB) { p.handB = pt(o.handB[0], o.handB[1]); p.elbowB = o.elbowB || ik(p.neck, p.handB, 27, 25, o.esB ?? o.es ?? 1); }
    for (const k of ['toe', 'toeB', 'focus', 'cue', 'hold']) if (o[k] != null) p[k] = o[k];
    return p;
  }
  // front views: take every segment length from the authored joints (figure.js armLen / legLen / torsoLen)
  const fit = p => {
    p.torsoLen = [dist(p.hip, p.neck) / 46, 1];
    p.armLen = [dist(p.neck, p.elbow) / 27, dist(p.elbow, p.hand) / 25];
    p.armLenB = p.handB ? [dist(p.neck, p.elbowB) / 27, dist(p.elbowB, p.handB) / 25] : p.armLen;
    p.legLen = [dist(p.hip, p.knee) / 35, dist(p.knee, p.foot) / 33];
    p.legLenB = p.footB ? [dist(p.hip, p.kneeB) / 35, dist(p.kneeB, p.footB) / 33] : p.legLen;
    return p;
  };
  // foreshortened arms: take the arm segment lengths from the authored joints (figure.js armLen)
  const fore = p => { p.armLen = [dist(p.neck, p.elbow) / 27, dist(p.elbow, p.hand) / 25]; p.armLenB = p.handB ? [dist(p.neck, p.elbowB) / 27, dist(p.elbowB, p.handB) / 25] : p.armLen; return p; };
  // an elbow that points mostly sideways (toward / away from the viewer): its drawn position is the centre of the elbow circle
  // around the shoulder-hand line, moved k of the circle radius to the in-plane side sgn
  const elbOut = (neck, hand, k, sgn) => {
    const d = dist(neck, hand), a = (27 * 27 - 25 * 25 + d * d) / (2 * d), r = Math.sqrt(Math.max(0, 27 * 27 - a * a)), ux = (hand[0] - neck[0]) / d, uy = (hand[1] - neck[1]) / d;
    return pt(neck[0] + ux * a - uy * r * k * sgn, neck[1] + uy * a + ux * r * k * sgn);
  };
  const rr = (a, b, w, cls) => {
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]), ang = Math.atan2(b[1] - a[1], b[0] - a[0]) / R;
    return `<rect class="${cls}" x="${f2(-L / 2 - w / 2)}" y="${f2(-w / 2)}" width="${f2(L + w)}" height="${w}" rx="${f2(w / 2)}" transform="translate(${f2((a[0] + b[0]) / 2)} ${f2((a[1] + b[1]) / 2)}) rotate(${f2(ang)})"/>`;
  };
  const ln = (a, b, cls = 'p-frame') => `<line class="${cls}" x1="${a[0]}" y1="${a[1]}" x2="${b[0]}" y2="${b[1]}"/>`;
  const box = (x, y, w, h, cls, rx = 2) => `<rect class="${cls}" x="${f2(x)}" y="${f2(y)}" width="${f2(w)}" height="${f2(h)}" rx="${rx}"/>`;
  const offs = pts => pts.map(p => sub(p, pts[0]));

  /* ---------- home props ---------- */
  const MAT = (x0, x1) => box(x0, 169.4, x1 - x0, 3.6, 'p-mat', 1.8);
  // sturdy chair seen from the side: the back rest is at xb, the front edge of the seat at xf, seat top at y 134 (about 43 cm)
  const SEAT = 134;
  const CHAIR = (xb, xf) => { const d = xf > xb ? 1 : -1; return ln([xb, 168], [xb - d * 3, 86]) + ln([xf - d * 3, 168], [xf - d * 3, SEAT + 4]) + box(Math.min(xb, xf), SEAT, Math.abs(xf - xb), 4.5, 'p-pad', 2) + rr([xb - d * 2.6, 92], [xb - d * 1.6, 110], 4, 'p-pad'); };
  const WALL = (x, w) => box(x, 4, w, 169, 'p-wall', 1);

  const A = {};
  const HIPS = (hip, d) => add(hip, [d || 4, -7]); // hand resting on the hip
  const hang = (neck, dx) => add(neck, [dx ?? 1.5, 51.3]); // arm hanging at the side

  /* ---------------- BODYWEIGHT SQUAT (arms reach forward as a counterweight) ---------------- */
  {
    const foot = [128, 166];
    const D = [{ hip: [128, 98.2], ta: -89, arm: 84 }, { hip: [113, 108], ta: -72, arm: 40 }, { hip: [108.5, 134.5], ta: -57, arm: 6 }];
    const cues = ['Push the floor away and stand tall, exhale', 'Hips back and down, chest proud', 'Thighs about level, heels flat, knees over toes, inhale'];
    const poses = D.map((d, i) => {
      const neck = P(d.hip, d.ta, 46);
      const p = pose({ hip: d.hip, ta: d.ta, ht: -i * 4, foot, hand: P(neck, d.arm, 51), cue: cues[i], hold: i === 1 ? 0 : 220 });
      p.focus = add(mid(p.hip, p.knee), [0, -5]);
      return p;
    });
    A['bodyweight-squat'] = { dur: 1300, thumb: 2, ecc: 'out', poses, props: {} };
  }

  // arms folded across the chest: the upper arms hang down the ribs, the forearms cross toward the viewer (foreshortened)
  const crossed = (hip, ta) => {
    const u = [Math.cos(ta * R), Math.sin(ta * R)], f = [-u[1], u[0]], neck = P(hip, ta, 46), L = (a, b) => pt(neck[0] + u[0] * a + f[0] * b, neck[1] + u[1] * a + f[1] * b);
    return { elbow: L(-24, 10), hand: L(-7, 12.8), elbowB: L(-27, 11), handB: L(-12.5, 15.6) };
  };

  /* ---------------- CHAIR SIT-TO-STAND (start seated on the front half of the seat, stand tall, sit back down slowly) ---------------- */
  {
    const foot = [131, 166];
    const D = [{ hip: [100, 124.6], ta: -84 }, { hip: [108, 117.5], ta: -60 }, { hip: [130, 98.3], ta: -89 }];
    const cues = ['Sit back down slowly — about 3 seconds — and touch the seat lightly, inhale', 'Lean your chest forward a little, push through your whole foot', 'Stand fully tall and squeeze your glutes, exhale'];
    const poses = D.map((d, i) => {
      const p = fore(pose(Object.assign({ hip: d.hip, ta: d.ta, ht: i === 1 ? -14 : -2, foot, cue: cues[i], hold: i === 1 ? 0 : 250 }, crossed(d.hip, d.ta))));
      p.focus = add(mid(p.hip, p.knee), [0, -5]);
      return p;
    });
    A['chair-squat'] = { dur: 1300, thumb: 1, ecc: 'back', poses, props: { back: CHAIR(72, 112) } };
  }

  /* ---------------- WALL SIT (back flat on the wall, thighs level, hold) ---------------- */
  {
    const WX = 74, hx = WX + 11.5, foot = [hx + 35.5, 166];
    const mk = (hy, cue, hold) => {
      const hip = [hx, hy], neck = P(hip, -90, 46);
      const p = pose({ hip, ta: -90, foot, hand: hang(neck, 2.5), cue, hold });
      p.focus = add(mid(p.hip, p.knee), [0, -5]);
      return p;
    };
    A['wall-sit'] = {
      dur: 1700, thumb: 1, ecc: 'out', props: { back: WALL(WX - 12, 12) },
      poses: [mk(111, 'Back flat on the wall, feet a big step forward', 300), mk(132.6, 'Slide down until your thighs are level, knees above ankles', 1400), mk(133.2, 'Hold: press your back into the wall and breathe', 1400)],
    };
  }

  /* ---------------- REVERSE LUNGE (bodyweight, hands on hips) ---------------- */
  {
    const foot = [140, 166];
    const D = [
      { hip: [140, 98.2], ta: -89, footB: [140, 166] },
      { hip: [125.5, 102], ta: -88, footB: [86, 152], toeB: [7, 7] },
      { hip: [108.5, 127], ta: -86, footB: [78.7, 157.9], toeB: [6, 10] },
    ];
    const cues = ['Push through the front heel and step back in, exhale', 'Take a long step straight back, torso tall', 'Lower the back knee toward the floor, front shin upright, inhale'];
    const poses = D.map((d, i) => {
      const p = pose(Object.assign({ foot, hand: HIPS(d.hip), cue: cues[i], hold: i === 1 ? 0 : 250 }, d));
      p.focus = add(mid(p.hip, p.knee), [0, -5]);
      return p;
    });
    A['bw-reverse-lunge'] = { dur: 1150, thumb: 2, ecc: 'out', poses, props: {} };
  }

  /* ---------------- SPLIT SQUAT (bodyweight, fixed long stance) ---------------- */
  {
    const foot = [140, 166], footB = [70, 160], toeB = [5.5, 9.5];
    const hy = [106, 118, 130], tas = [-88, -86, -84];
    const cues = ['Push through the front foot to rise, exhale', 'Drop the back knee straight down, torso upright', 'Front heel flat, knee in line with your toes, inhale'];
    const poses = hy.map((y, i) => {
      const hip = [110, y];
      const p = pose({ hip, ta: tas[i], foot, footB, toeB, hand: HIPS(hip), cue: cues[i], hold: i === 1 ? 0 : 200 });
      p.focus = add(mid(p.hip, p.knee), [0, -5]);
      return p;
    });
    A['bw-split-squat'] = { dur: 1200, thumb: 2, ecc: 'out', poses, props: {} };
  }

  /* ---------------- LATERAL LUNGE (seen from the FRONT: the step goes sideways) ---------------- */
  {
    // picture x = 155 - (sideways position); the near leg is the figure's right leg = the viewer's left
    const footB = [163, 166];
    const D = [
      { hip: [155, 98.4], neck: [155, 52.6], knee: [149.5, 133], foot: [147, 166], kneeB: [160.5, 133], elbow: [137, 78], elbowB: [173, 78], hand: [150, 84], handB: [160, 84] },
      { hip: [136, 103], neck: [135.5, 59], knee: [121, 133], foot: [114, 162], kneeB: [150, 135], elbow: [118, 83], elbowB: [153, 83], hand: [131, 88], handB: [140, 88] },
      { hip: [111, 116.5], neck: [110, 79], knee: [89, 137], foot: [85, 166], kneeB: [137, 141.5], elbow: [93, 100], elbowB: [127, 100], hand: [105.5, 105], handB: [114.5, 105] },
    ];
    const cues = ['Push off the bent leg and step back in, exhale', 'Big step out to the side, toes forward', 'Sit back into the hip — the other leg stays straight, inhale'];
    const poses = D.map((d, i) => fit(Object.assign({ head: [d.neck[0] + (i ? -.5 : 0), d.neck[1] - 16], footB, toe: [-4, 3.5], toeB: [4, 3.5], cue: cues[i], hold: i === 1 ? 0 : 250, focus: add(mid(d.hip, d.knee), [3, -2]) }, d)));
    A['bw-lateral-lunge'] = { dur: 1250, thumb: 2, ecc: 'out', poses, props: {} };
  }

  /* ---------------- SINGLE-LEG GLUTE BRIDGE (working foot planted, the other leg held in line with the thigh) ---------------- */
  {
    const neck = [62, 164.5], foot = [152, 166];
    const mk = (hip, cue, hold) => {
      const knee = ik(hip, foot, 35, 33, -1), a = Math.atan2(knee[1] - hip[1], knee[0] - hip[0]) / R;
      return pose({ hip, neck, head: [46, 162.2], foot, knee, kneeB: P(hip, a, 35), footB: P(hip, a, 68), toeB: P([0, 0], a - 96, 11.2), elbow: [89, 166], hand: [113, 166.5], focus: add(hip, [-3, -3]), cue, hold });
    };
    A['single-leg-glute-bridge'] = {
      dur: 1300, thumb: 1, ecc: 'back', props: { back: MAT(30, 178) },
      poses: [mk([108, 163], 'Lower slowly, hips stay level, inhale', 250), mk([105.1, 148.6], 'Drive through the planted heel, squeeze the glute, exhale', 600)],
    };
  }

  /* ---------------- GOOD MORNING (bodyweight hip hinge, arms crossed on the chest) ---------------- */
  {
    const foot = [125, 166];
    const D = [{ hip: [126, 98.3], ta: -88 }, { hip: [117.5, 99.5], ta: -66 }, { hip: [110, 101.2], ta: -45 }];
    const cues = ['Squeeze your glutes to stand tall — don’t lean back, exhale', 'Push your hips back as if closing a door with your butt', 'Long flat back, torso about halfway to level — feel the hamstrings, inhale'];
    const poses = D.map((d, i) => fore(pose(Object.assign({ hip: d.hip, ta: d.ta, ht: 4 - i * 5, foot, cue: cues[i], hold: i === 1 ? 0 : 250, focus: add(mid(d.hip, foot, .28), [-7, 0]) }, crossed(d.hip, d.ta)))));
    A['bw-good-morning'] = { dur: 1400, thumb: 2, ecc: 'out', poses, props: {} };
  }

  /* ---------------- ALL FOURS: donkey kick, fire hydrant ---------------- */
  const QH = [100, 130.5], QN = [144, 117], QK = [100, 165], QF = [67, 166.5], QHAND = [143, 166.5], QT = [-10, 2.5];
  const quad = o => pose(Object.assign({ hip: QH, neck: QN, ht: 0, foot: QF, knee: QK, toe: QT, hand: QHAND, es: 1 }, o));
  {
    // knee stays bent at 90 degrees; the thigh swings from under the hip up to level with the back, sole toward the ceiling
    const angs = [90, 137, 184], toeA = [-14, -45, -80], cues = ['Lower the knee with control, inhale', 'Push the heel up and back, knee stays bent', 'Thigh level with your back, sole to the ceiling — no arching, exhale'];
    const poses = angs.map((a, i) => {
      const knee = i ? P(QH, a, 35) : QK, sa = a + 90;
      return quad({ knee, foot: i ? P(knee, sa, 33) : QF, toe: i ? P([0, 0], sa + toeA[i], 11.2) : QT, kneeB: QK, footB: QF, toeB: QT, cue: cues[i], hold: i === 1 ? 0 : i ? 450 : 200, focus: add(QH, [-9, 1]) });
    });
    A['donkey-kick'] = { dur: 1100, thumb: 2, ecc: 'back', poses, props: { back: MAT(40, 196) } };
  }
  {
    // the bent knee lifts out to the side (toward the viewer), so the thigh is foreshortened; the shin stays level behind it
    const lift = [0, 26, 47], cues = ['Lower the knee slowly, weight even on both hands, inhale', 'Lift the bent knee out to the side', 'Stop before your hips tilt — about 45° — and pause, exhale'];
    const poses = lift.map((a, i) => {
      const k = i ? pt(QH[0], QH[1] + 35 * Math.cos(a * R)) : QK;
      const p = quad({ knee: k, foot: i ? add(k, [-33, 1.5]) : QF, kneeB: QK, footB: QF, toeB: QT, cue: cues[i], hold: i === 1 ? 0 : i ? 450 : 200, focus: add(QH, [-6, -1]) });
      p.legLen = [dist(p.hip, p.knee) / 35, 1]; p.legLenB = [1, 1];
      return p;
    });
    A['fire-hydrant'] = { dur: 1100, thumb: 2, ecc: 'back', poses, props: { back: MAT(40, 196) } };
  }

  /* ---------------- KNEE PUSH-UP (straight line from knees to head) ---------------- */
  {
    const knee = [121.5, 165], foot = [88.6, 166.5], hand = [184, 166];
    const mk = (ny, cue, hold) => {
      const nx = knee[0] + Math.sqrt(81 * 81 - (knee[1] - ny) ** 2), neck = [nx, ny], hip = mid(neck, knee, 46 / 81);
      return pose({ hip, neck, ht: -8, knee, foot, toe: QT, hand, es: 1, cue, hold, focus: add(neck, [0, 6]) });
    };
    A['knee-pushup'] = { dur: 700, thumb: 1, ecc: 'out', props: { back: MAT(70, 226) },
      poses: [mk(115, 'Push the floor away until your arms are straight, exhale', 300), mk(134.5, 'One straight plank from knees to head, elbows about 45°'), mk(152.5, 'Chest a fist’s height from the floor, glutes tight, inhale', 200)] };
  }

  /* ---------------- WALL PUSH-UP (hands on the wall at chest height, body one straight line from the heels) ---------------- */
  {
    const WX = 204, foot = [110, 166], hand = [WX - 3.2, 67];
    const mk = (nx, cue, hold) => {
      const th = Math.asin((nx - foot[0]) / 114), hip = [foot[0] + 68 * Math.sin(th), foot[1] - 68 * Math.cos(th)], neck = [nx, foot[1] - 114 * Math.cos(th)];
      return pose({ hip, neck, ht: 4, foot, hand, es: 1, cue, hold, focus: add(neck, [5, 9]) });
    };
    A['wall-pushup'] = { dur: 1250, thumb: 1, ecc: 'out', props: { back: WALL(WX, 12) },
      poses: [mk(151.5, 'Push the wall away, body in one line, exhale', 300), mk(177, 'Bring your chest toward the wall, heels stay down, inhale', 200)] };
  }

  /* ---------------- PIKE PUSH-UP (hips high, head travels down and forward between the hands) ---------------- */
  {
    const foot = [88, 162.5], hand = [180, 166];
    const mk = (neck, cue, hold) => {
      const hip = ik(foot, neck, 68, 46, -1);
      return fore(pose({ hip, neck, ht: 4, foot, toe: [6.5, 7.5], hand, elbow: elbOut(neck, hand, .2, 1), cue, hold, focus: add(neck, [-5, -5]) }));
    };
    A['pike-pushup'] = { dur: 1300, thumb: 1, ecc: 'out', props: { back: MAT(66, 222) },
      poses: [mk([150.5, 125], 'Press back up to the high V, exhale', 300), mk([169, 146], 'Lower the top of your head toward the floor in front of your hands, inhale', 200)] };
  }

  /* ---------------- CHAIR DIP (hands on the front edge of the seat, hips just in front of it) ---------------- */
  {
    const XE = 104, hand = [XE - 4, SEAT - 2.2], foot = [153, 166];
    const mk = (ny, cue, hold) => {
      const neck = [XE + 1, ny], hip = [XE + 11.5, ny + 44.8];
      return pose({ hip, neck, ht: 8, foot, hand, es: 1, cue, hold, focus: add(neck, [-9, 16]) });
    };
    A['chair-dip'] = { dur: 1250, thumb: 1, ecc: 'out', props: { back: CHAIR(66, XE) },
      poses: [mk(79.5, 'Press through your palms until your arms are straight, exhale', 300), mk(99, 'Bend your elbows straight back, hips close to the chair, inhale', 200)] };
  }

  /* ---------------- TABLE ROW (inverted row under a sturdy table: knees bent, feet flat, chest to the edge) ---------------- */
  {
    const TY = 106, XE = 92, hand = [XE + 2.2, TY + 2.2], foot = [176, 166];
    const mk = (neck, cue, hold) => {
      const knee = ik(neck, foot, 81, 33, -1), hip = mid(neck, knee, 46 / 81); // one straight line from shoulders to knees
      return fore(pose({ hip, neck, ht: -6, foot, knee, hand, elbow: elbOut(neck, hand, .55, 1), cue, hold, focus: add(neck, [9, 6]) }));
    };
    const table = box(XE, TY, 126, 4.5, 'p-wood', 1.5) + ln([XE + 10, TY + 5], [XE + 10, 168]) + ln([XE + 116, TY + 5], [XE + 116, 168]);
    A['table-row'] = { dur: 1300, thumb: 1, ecc: 'back', props: { back: table },
      poses: [mk([89, 157], 'Lower slowly until your arms are straight, inhale', 250), mk([93.5, 124.5], 'Pull your chest up to the edge, elbows lead, hips don’t sag — squeeze, exhale', 350)] };
  }

  /* ---------------- PRONE SUPERMAN (face down, arms in a W beside the head: lift chest and arms a few centimetres) ---------------- */
  {
    const hip = [124, 162.6], foot = [56.4, 166.4];
    const mk = (ta, cue, hold) => {
      const neck = P(hip, ta, 46), lift = -ta - 1; // the W arms come up a little more than the chest
      const p = pose({ hip, ta, ht: 3 + ta * .2, foot, toe: [-10.8, 1.8], elbow: add(neck, [-9.5, 4.6 - lift]), hand: add(neck, [14.8, 5.6 - lift * 1.3]), cue, hold, focus: add(hip, [16, -7]) });
      return fore(p);
    };
    A['prone-superman'] = { dur: 1300, thumb: 2, ecc: 'back', props: { back: MAT(34, 222) },
      poses: [mk(-1, 'Lower slowly until your forehead rests again, inhale', 250), mk(-5.5, 'Squeeze your glutes, lift chest and arms together'), mk(-10, 'Shoulder blades back and down, eyes on the floor — hold, exhale', 700)] };
  }

  /* ---------------- LYING LEG RAISE ---------------- */
  const SUP = { hip: [122, 163.4], neck: [76, 164], head: [60.2, 161.7] }; // lying on the back, head to the left
  {
    const angs = [7, 46, 84], cues = ['Lower your legs slowly — low back stays pressed down, inhale', 'Raise both legs together, knees soft', 'Legs up over your hips, no swinging, exhale'];
    const poses = angs.map((a, i) => pose(Object.assign({}, SUP, { knee: P(SUP.hip, -a - 2, 35), foot: P(SUP.hip, -a, 67.6), toe: P([0, 0], -a - 80, 11), elbow: [103, 165.6], hand: [128, 166.2], cue: cues[i], hold: i === 1 ? 0 : 250, focus: [108, 158] })));
    A['lying-leg-raise'] = { dur: 1400, thumb: 1, ecc: 'back', poses, props: { back: MAT(34, 204) } };
  }

  /* ---------------- REVERSE CRUNCH (knees bent: curl the hips off the floor toward the chest) ---------------- */
  {
    const D = [{ hy: 163.4, th: -88, sh: -4 }, { hy: 160, th: -108, sh: -22 }, { hy: 152.5, th: -127, sh: -44 }];
    const cues = ['Uncurl slowly until your hips touch down, inhale', 'Pull your knees toward your chest', 'Curl your hips off the floor with your abs — no swinging, exhale'];
    const poses = D.map((d, i) => {
      const hip = [SUP.neck[0] + Math.sqrt(46 * 46 - (SUP.neck[1] - d.hy) ** 2), d.hy], knee = P(hip, d.th, 35);
      return pose({ hip, neck: SUP.neck, head: SUP.head, knee, foot: P(knee, d.sh, 33), toe: P([0, 0], d.sh - 75, 11), elbow: [103, 165.6], hand: [128, 166.2], cue: cues[i], hold: i === 1 ? 0 : 250, focus: [106, 157] });
    });
    A['reverse-crunch'] = { dur: 1300, thumb: 2, ecc: 'back', poses, props: { back: MAT(34, 204) } };
  }

  /* ================= continuous loops ================= */
  // n samples of fn(phase 0..1) + the first one again (cycle animations play 0 -> n-1 and jump back to 0, so first = last)
  const loop = (n, fn, cues) => { const ps = []; for (let i = 0; i <= n; i++) { const p = fn((i % n) / n); if (cues && cues[i]) p.cue = cues[i]; ps.push(p); } return ps; };
  const pulse = (ph, a, b) => ph <= a || ph >= b ? 0 : Math.sin(PI * (ph - a) / (b - a)) ** 2; // smooth 0 -> 1 -> 0 between a and b
  // arm swing a (deg, + = forward): the elbow bends more on the way forward
  const swing = (neck, a, bend = 60) => { const e = P(neck, 90 - a, 27); return [e, P(e, 90 - a - bend - Math.max(0, a) * .5, 25)]; };

  /* ---------------- BICYCLE CRUNCH (shoulders off the floor, legs pedal, elbow turns toward the opposite knee) ---------------- */
  {
    const hip = SUP.hip, ta = 180 + 19, neck = P(hip, ta, 46);
    const leg = s => { const th = -22 - 83 * s, sh = -20 + 22 * s, knee = P(hip, th, 35); return [knee, P(knee, sh, 33), P([0, 0], sh - 78, 11)]; }; // s 1 = knee in over the hip, 0 = leg long
    // one side per half cycle: move for 60% of it, then a brief pause with the elbow near the opposite knee
    const side = ph => { const q = (ph % .5) / .5, e = sm(Math.min(1, q / .6)); return ph < .5 ? e : 1 - e; }; // 0 = near knee in ... 1 = far knee in
    const fn = ph => {
      const w = side(ph), n = leg(1 - w), b = leg(w), tw = 1 - 2 * w; // tw + : far elbow comes forward toward the near knee
      return fore(pose({ hip, ta, ht: 14, knee: n[0], foot: n[1], toe: n[2], kneeB: b[0], footB: b[1], toeB: b[2],
        elbow: add(neck, [-7 - 4 * tw, -6 + 5 * tw]), hand: add(neck, [-15, -8]), elbowB: add(neck, [-7 + 6 * tw, -9 - 9 * tw]), handB: add(neck, [-16, -9]), focus: [104, 152] }));
    };
    A['bicycle-crunch'] = { cycle: true, dur: 200, thumb: 0, props: { back: MAT(34, 214) },
      poses: loop(20, fn, { 0: 'Fingertips light behind your ears, elbows wide', 1: 'One elbow toward the opposite knee as the other leg straightens', 6: 'Pause briefly — twist from your ribs, don’t pull your head', 11: 'Switch sides, slow and controlled', 16: 'Lower back stays pressed down' }) };
  }

  /* ---------------- MOUNTAIN CLIMBER (low-impact start: hands on a sturdy chair seat, step one knee in at a time) ---------------- */
  {
    const XE = 176, hand = [XE + 5, SEAT - 2.2], back = [96, 162], neck = [178.2, 83], hip = mid(back, neck, 68 / 114), fwd = [137, 148];
    const leg = s => { const e = sm(s), f = pt(back[0] + (fwd[0] - back[0]) * e, back[1] + (fwd[1] - back[1]) * e - 6 * Math.sin(PI * e)); return [f, [5.3 + 3.5 * e, 8 - 2.5 * e]]; }; // s 0 = planted back on the toes, 1 = knee under the chest
    const fn = ph => {
      const n = leg(pulse(ph, 0, .5)), b = leg(pulse(ph, .5, 1));
      return pose({ hip, neck, ht: -4, foot: n[0], toe: n[1], footB: b[0], toeB: b[1], hand, es: 1, focus: add(hip, [9, 8]) });
    };
    A['mountain-climber'] = { cycle: true, dur: 125, thumb: 4, props: { back: CHAIR(XE + 38, XE) + WALL(XE + 42, 10) },
      poses: loop(16, fn, { 0: 'Hands on the seat, shoulders over your hands, body in one line', 2: 'Drive one knee toward your chest', 6: 'Step it back — hips stay level, no piking', 10: 'Now the other knee: step, don’t jump', 14: 'Slow and controlled is fine; speed is optional' }) };
  }

  /* ---------------- MARCH IN PLACE (knees to hip height, opposite arm swings) ---------------- */
  {
    const X = 126;
    const leg = (h, L) => { const a = 90 - 82 * L, knee = P(h, a, 35), s = 90 + 8 * Math.sin(PI * L); return [L ? knee : null, L ? P(knee, s, 33) : pt(X, 166), [11 - 2 * L, 3 + 5.5 * L]]; };
    const fn = ph => {
      const Ln = pulse(ph, 0, .5), Lb = pulse(ph, .5, 1), h = [X, 98.2], neck = P(h, -89, 46);
      const n = leg(h, Ln), b = leg(h, Lb), an = swing(neck, 34 * (Lb - Ln) - 4), ab = swing(neck, 34 * (Ln - Lb) - 4);
      const o = { hip: h, ta: -89, ht: 2, foot: n[1], toe: n[2], footB: b[1], toeB: b[2], elbow: an[0], hand: an[1], elbowB: ab[0], handB: ab[1], focus: add(h, [7, 12]) };
      if (n[0]) o.knee = n[0]; if (b[0]) o.kneeB = b[0];
      return pose(o);
    };
    A['march-in-place'] = { cycle: true, dur: 105, thumb: 3, props: {},
      poses: loop(12, fn, { 0: 'Stand tall, eyes forward', 2: 'Lift the knee to hip height', 5: 'Land softly on the whole foot', 8: 'Swing the opposite arm', 11: 'Steady pace you could keep for minutes' }) };
  }

  /* ---------------- STEP JACKS (seen from the FRONT: step out to one side as the arms sweep overhead, no jumping) ---------------- */
  {
    const X = 130, home = [X - 6, 166], homeB = [X + 6, 166];
    const arm = (neck, sg, up) => { const a = (10 + 148 * up) * R, b = a + (18 * Math.sin(PI * up)) * R; const e = pt(neck[0] + sg * (3 + 26 * Math.sin(a)), neck[1] + 3 + 26 * Math.cos(a)); return [e, pt(e[0] + sg * 24 * Math.sin(b), e[1] + 24 * Math.cos(b))]; };
    const fn = ph => {
      const sn = pulse(ph, 0, .5), sb = pulse(ph, .5, 1), up = sn + sb;
      const hip = [X - 7 * sn + 7 * sb, 98.6 + 3.4 * up], neck = [hip[0], hip[1] - 45.5], an = arm(neck, -1, up), ab = arm(neck, 1, up);
      const foot = pt(home[0] - 21 * sn, 166 - 2.5 * Math.sin(PI * sn)), footB = pt(homeB[0] + 21 * sb, 166 - 2.5 * Math.sin(PI * sb));
      return fit({ hip: pt(hip[0], hip[1]), neck: pt(neck[0], neck[1]), head: pt(neck[0], neck[1] - 16), knee: mid(hip, foot, .52), foot, kneeB: mid(hip, footB, .52), footB, toe: [-4, 3.5], toeB: [4, 3.5],
        elbow: an[0], hand: an[1], elbowB: ab[0], handB: ab[1] });
    };
    A['step-jacks'] = { cycle: true, dur: 200, thumb: 3, props: {},
      poses: loop(12, fn, { 0: 'Feet together, arms by your sides', 1: 'Step one foot out as your arms sweep up', 3: 'Arms overhead, stay tall', 5: 'Step back in, arms down', 7: 'Other side — no jumping, soft knees', 10: 'Keep a brisk, even rhythm' }) };
  }

  /* ---------------- SHADOW BOXING (staggered stance, guard up: jab with the front hand, cross with the back hand) ---------------- */
  {
    const X = 118, foot = [X - 15, 164.6], footB = [X + 17, 166]; // orthodox stance: the far (left) foot is in front, back heel light
    const fn = ph => {
      const jab = pulse(ph, .04, .4), cross = pulse(ph, .5, .94), bob = Math.sin(4 * PI * ph);
      const hip = [X + 2.5 * cross - 1 * jab, 101.6 + .8 * bob], ta = -84 + 3 * cross, neck = P(hip, ta, 46);
      const guard = add(neck, [15, 3]), guardB = add(neck, [19, 1]);
      return pose({ hip, ta, ht: 4, foot, toe: [10.4, 4.6], footB, toeB: [11, 3], ksB: -1,
        hand: mid(guard, add(neck, [50.5, 3]), cross), handB: mid(guardB, add(neck, [50.5, 2]), jab), es: 1, esB: 1, focus: add(neck, [4, 4]) });
    };
    A['shadow-boxing'] = { cycle: true, dur: 100, thumb: 4, props: {},
      poses: loop(18, fn, { 0: 'Hands up by your chin, elbows in', 1: 'Jab: snap the front hand straight out', 5: 'Bring it straight back to your chin', 9: 'Cross: turn your hips and punch with the back hand', 14: 'Back to guard — stay light on your feet', 17: 'Breathe out on every punch' }) };
  }

  /* ---------------- STAIR CLIMB (the flight slides past so the climber stays in the picture) ---------------- */
  {
    const RUN = 25, RISE = 15, X = 118, HY = 79, L = [X + 19, HY + 52], TREAD = L[1] + 4, NX = -.514, NY = -.857; // N = up and back, square to the flight
    // stance: the foot rides its step down and back for half a cycle; swing: it travels up and forward to the next step
    // handrail on the far side, parallel to the flight (so it looks still while the stairs slide); the far hand rests on it
    const railY = x => TREAD + (L[0] + 18.5 - x) * RISE / RUN - 73, RAILH = [X + 21, f2(railY(X + 21) - 1.6)];
    const leg = ph => {
      if (ph < .5) { const k = ph * 2; return [pt(L[0] - RUN * k, L[1] + RISE * k), [11, 3]]; }
      // seen from the stairs the foot climbs two steps: straight up off its step first, then forward over the next nose
      const k = (ph - .5) * 2, e = k * k * k * (k * (k * 6 - 15) + 10), a = Math.sin(PI * k), q = 1 - 2 * e + k;
      return [pt(L[0] - RUN * q + 12 * NX * a, L[1] + RISE * q + 12 * NY * a), [11, 3 - 2 * a]];
    };
    const fn = ph => {
      const n = leg(ph), b = leg((ph + .5) % 1), bob = Math.cos(4 * PI * ph), h = [X, HY + 1.2 * bob], neck = P(h, -82, 46);
      const sw = 24 * Math.cos(2 * PI * (ph + .1)), an = swing(neck, -sw, 30);
      return pose({ hip: h, ta: -82, ht: 4, foot: n[0], toe: n[1], footB: b[0], toeB: b[1], elbow: an[0], hand: an[1], handB: RAILH, esB: 1, focus: add(h, [9, 14]) });
    };
    let st = '', bal = '';
    for (let j = -6; j <= 8; j++) { const x = L[0] - 6.5 + j * RUN, y = TREAD - j * RISE; st += `M${f2(x)} ${f2(y + RISE)}V${f2(y)}H${f2(x + RUN)}`; bal += `M${f2(x + 12)} ${f2(y)}V${f2(railY(x + 12))}`; }
    const N = 14, poses = loop(N, fn, { 0: 'Whole foot on each step', 3: 'Push through the heel to stand up on it', 7: 'Stay tall, one hand lightly on the rail', 10: 'Steady pace, breathe evenly' });
    A['stair-climb'] = { cycle: true, dur: 105, thumb: 0, poses,
      props: { clip: true, back: ln([2, f2(railY(2))], [236, f2(railY(236))], 'p-frame-thin'), move: [{ svg: `<path class="p-frame-thin" style="opacity:.45" d="${bal}"/><path class="p-frame" d="${st}"/>`, to: poses.map((_, i) => pt(-2 * RUN * i / N, 2 * RISE * i / N)), z: 'back' }] } };
  }

  window.ANIMS = Object.assign(window.ANIMS || {}, A);
})();
