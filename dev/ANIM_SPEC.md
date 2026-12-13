# Exercise animation authoring spec

Renderer: `js/figure.js` (read it first, ~170 lines). Test page: `dev/anim-test.html?ids=a,b,c` (serve repo root with
`python3 -m http.server <port>`; ES modules don't work over file://). Styles: `css/figure.css` (prop classes).

Your file is a classic script: `window.ANIMS = Object.assign(window.ANIMS || {}, { 'exercise-id': {...}, ... });`

## One animation
```js
'goblet-squat': {
  dur: 1400,            // ms per pose-to-pose transition (match real tempo: slow lowering, controlled)
  thumb: 1,             // index of the pose used for the static list thumbnail (the most recognisable one)
  poses: [              // played 0→1→…→n-1→…→1→0 forever (ping-pong). Pose 0 = START position.
    { hip:[120,98], neck:[120,52], head:[121,36], knee:[121,132], foot:[119,166], elbow:[124,78], hand:[128,60],
      kneeB, footB, elbowB, handB,   // optional far-side limbs (default = same as near side). Use for walking, lunges, cycling.
      toe:[11,3],                    // optional ankle→toe vector (default [11,3] = flat foot facing right). e.g. [9,-6] heel-up
      focus:[x,y],                   // optional glowing dot over the main working muscle (move it with the muscle)
      cue:'Lower slowly', hold:300 } // cue = text shown while moving TOWARD this pose; hold = ms to pause at this pose first
  ],
  props:{
    back:'<svg fragments drawn behind figure>', front:'<fragments in front>',
    move:[{ svg:'<fragments that translate>', to:[[0,0],[0,40],…one [dx,dy] per pose…], z:'back'|'front' }],  // weights, bars, handles, sled, dumbbells, seat pads that move
    cables:[{ from:[x,y], to:'hand' }]  // thin line from fixed point (or add fromMove:<index of move item> to follow it) to hand/handB/[x,y]
  }
}
```
Optional extras: pose `armLen: [upper, fore]` / `armLenB` = arm length factors for arms that point toward / away from the viewer
(foreshortening; `fore(p)` in `anim-d.js` derives them from the authored joints so the hand is drawn exactly where its handle is);
`viewBox: 'x y w h'` on the animation = a little more room (keep the 260:190 shape); `props.scroll: { step, gap }` = hatch marks on
the ground that slide past `step` units per pose (walking in place; `gap` = mark spacing, the loop must travel a multiple of it);
move items take `sc: [per-pose scale]` + `pivot`; cables take `z: 'back'`. A view from the front / from behind is fine when the side
view hides the movement (face pull, Pallof press, pec deck): author it with `armLen` and give the 3D entry its own `anim` timeline.

## Geometry
- ViewBox is 260×190, y grows downward, **floor is y=170**, figure faces RIGHT (toes point +x). Centre the action around x≈90-170.
- Joints are positions; renderer enforces segment lengths from the hip outward: torso hip→neck 46, thigh 35, shin 33,
  upper arm 27, forearm 25, neck→head-centre 16. So give correct DIRECTIONS; lengths get fixed for you. Total leg 68, so a
  standing hip is at y≈98 with ankle y≈166 (toe tip then touches y≈169-170). When the feet are planted keep ankle y≈166 (feet on floor)
  or on the platform you draw. Hip is the root: you must compute hip position yourself so the feet don't float or sink
  (hip = ankle + legs). Verify visually every pose and verify the planted foot does not slide between poses unless it should.
- Anatomy must be plausible: knees bend the right way (forward for squat), spine neutral (no hunched/rounded torso unless a cat-cow),
  head in line with spine, elbows bend naturally, wrists neutral. Machine geometry must be correct: the machine seat/pad/handles/pivots
  placed so the body actually fits and the moving part follows the hands/feet along a believable path (use `move` offsets that match
  hand/foot displacement exactly: if hands go dx,dy then the handle moves dx,dy).
- Prop classes (css/figure.css): `p-frame` (stroke structure), `p-frame-thin`, `p-pad` (cushions), `p-weight` (plates/stack), `p-metal`, `p-bar`.
  Use simple clean shapes (rect rx, lines, circles, paths). Keep props visually quiet; the figure is the star. No fixed colours except via these classes.
- Props must not overlap the figure ugly: draw seat/bench/pads in `back`, grips/dumbbells in `move` with z:'front' where held.
- Use 2–4 poses typically (start, mid, end; more for gait/cycling cycles — cycling/walking loops should use enough poses to look smooth,
  and since playback is ping-pong, design the cycle so ping-pong still reads naturally or use poses that make a smooth back-and-forth).
- dur 1100–1800 for lifts (slow, controlled); cardio ~500–700.
- Write `cue` on every pose after pose 0 (e.g. 'Press up, exhale') and on pose 0 (e.g. 'Lower under control, inhale').

## Verify
Serve + screenshot with Playwright (preinstalled: `require('playwright')`, `chromium.launch()`), e.g. open
`http://localhost:PORT/dev/anim-test.html?ids=your,ids`, wait for `window.__ready`, `page.screenshot({fullPage:true})` (deviceScaleFactor 1),
then LOOK at the PNG with the Read tool. Each row shows every pose as a static frame and a live loop. Iterate until every pose of every
exercise looks anatomically right, the equipment looks right, and nothing floats/clips. Check console errors. Kill your http server when done.
Do not edit files other than your own anim file (you may use scratch files in the scratchpad dir). Do not commit. Quality over speed — a user
who has never been to a gym will learn the machine from this drawing; incorrect form would be harmful.

## 3D viewer
`mountFigure` shows an orbitable 3D scene by default (`js/fig3d.js`, a small custom WebGL1 renderer; falls back to this 2D
renderer without WebGL). The athlete is a procedural skinned mesh (`js/fig3d-body.js`: swept anatomical tubes with smooth
joints, real hands, shoes, hair; clothing and the working-muscle glow are per-vertex data) derived from the 2D poses above:
x,y are the sagittal plane, the near limb is the figure's right (+z), the far (`…B`) limb its left. Everything a side view
cannot encode lives in `js/anim3d.js` (`window.ANIMS3D[id]`, same ids):
```js
'bench-press': {
  all:   { hand: 31, foot: 18, knee: 15, toeOut: 16 },      // applied to every pose
  poses: [{ elbow: 27 }, { elbow: 41, handD: [0, -3.2] }],  // per pose, interpolated like the poses
  st:  P => [...],            // static equipment: P.cap / P.slab / P.box / P.disc / P.hex / P.sph primitives, 2D coords + z
  dyn: (P, J, ctx) => [...],  // moving equipment, attached to the solved 3D joints J (ctx.J[i] = joints at pose i)
  grip: { ax: [0,0,1], pn: [1,0,0], r: 1.3 },  // hands wrap a bar: axis, direction the palm faces, bar radius (gripB = far hand)
                                               // { flat:1, pn, dir, d } = open hand on a surface (d = palm distance to it); omitted = relaxed
  mus: { chest: 1, triceps: .5 }, musSide: 0,  // glowing muscles (names: MUS in fig3d-body.js); musSide 1 = near side only
}
```
Joint values: number = lateral distance from the midline (mirrored for the far side), `[x,y,z]` = full position,
`<joint>D:[dx,dy]` = nudge of the 2D target, `<joint>B` = far side only, `toeOut` in degrees. Hands and feet are solved with
2-bone IK so segment lengths never change and contacts stay planted; keep targets within reach. Vectors are S-space
(x forward, y down, z right) and are mirrored for the far side. 1 unit ≈ 1.2 cm; the sole is 6.2 below the ankle joint, the
back ~10 behind the spine line, a gripped bar passes through the hand joint.
Materials are `P.col.*` (frame, frame2, chrome, steel, pad, padR, rubber, grip, plate, weight, plastic, tread, belt, mat,
screen, cable, rack, acc); the equipment kit at the top of `anim3d.js` has frame tubes, feet, stitched pads, numbered weight
stacks, pulleys, barbell, hex dumbbells, benches and consoles.
Extra entry fields (used by `js/anim3d-d.js`, the set-D machines): `anim: { poses }` = a side-view pose timeline for 3D only
(needed when the 2D drawing is a front/back view, e.g. pec deck, hip abduction); `spine: n | J => n` = rounded (flexed) spine,
n = how far the mid-back bows out in units (ab crunch ~6.5; `J.t` = pose time); `footY: y` = height of a raised surface the
feet stand on (step, calf block) so the forefoot plants on it; `plant: false` = no forefoot planting; muscle `adductors`.
Heel drop (calf raises on a step / calf block): with `footY` set, a foot whose ankle sits 0.2–5.9 above the surface with the
toes pointing up (heel hanging below the edge) keeps the ball of the foot planted and the toe box flat on the surface, exactly
like the on-the-toes case (ankle 7.2–12.6 above it). Author the 2D ankle so it swings around the fixed ball of the foot
(11.4 from the ankle) and nudge it with per-pose `footD: [dx, 0]` if the shoe creeps; the block edge goes just behind the ball.
On the leg press (`leg-press-calf-raise`) there is no floor, so `plant: false` and the sled is driven from the ball contact
(11 along the sole, 6.2 below the ankle; sole direction = ankle→toe direction − 15.26°).
`xf: { from, to, up, fwd }` = rigid placement of the whole figure for side-lying exercises (side plank): author the pose upright
in the sagittal plane as usual (use `anim` for a 3D-only timeline); joints and skin are then moved so that S-space point `from`
lands on `to`, the body's up axis points along `up` and its facing direction along `fwd`. `dyn`/`ctx.J` see the placed joints.
Muscles also include `obliques` and `forearms`.
Weight stacks: `stack(P, x, yb, w, n, lift, pulleyY, drv)` returns `{ st, dyn(rise) }` (cached; `rise` = how far the selected
plates are lifted this frame, usually handle travel × 0.5–0.6). `drv = [side, yEnd]` adds the drive cable: from the top pulley
over a second pulley on the `side` (+1 = +x, −1 = −x) edge of the stack and down beside it to height `yEnd`, where the
machine's linkage or low pulley meets the tower (if `yEnd` is above `pulleyY` it is a short run up from the pulley instead).
Pass the same `x, yb, w, n, lift, pulleyY` (without `drv`) when calling `.dyn` so plates and cable line up.
Cable column (`js/anim3d-d.js`): `column(P, tx, [px, py])` = stack tower at `tx` plus an upright with a pulley carriage at
height `py` (face pull 42, straight-arm pulldown 18, Pallof press 67), `colStack(P, tx).dyn(rise)` its moving plates,
`exit(pul, target)` the point where the cable leaves the pulley, and `place(items, px, yaw, dz)` turns/shifts finished items
(the Pallof press column stands beside the athlete: yaw 90 about x = px, then dz).
`xf.bend: { ang: J => degrees, contact: [x,y,z] }` = side bend at the waist for side-lying work (side plank hip raise): trunk
and free arm turn about the supporting shoulder, the legs about the hip so `contact` (edge of the lower shoe) stays on the floor.
Camera: the view is fitted to the figure (all poses) plus a share of what the equipment adds around it, `fit: [moving, static]`
(default `[.7, .45]`); `zoom` (<1 = closer) and `look: [dx,dy,dz]` fine-tune one exercise. `scroll: n` = the floor (a marked turf
lane, `lane` = mark spacing) slides past n units per pose for walking in place. `lin: ['hand', 'elbow', ...]` = these targets travel
in a straight line between poses (use when the 2D in-between swings a hand through the shoulder). Hands / feet whose 3D target is
the same in two neighbouring poses are pinned there automatically for the whole transition.
An exercise that draws equipment in 2D needs an `ANIMS3D` entry, otherwise it stays 2D.
Verify with `node dev/anim3d-check.js <outDir> [ids]` (contact sheets of every pose from side/front/back, console errors,
reach check, frame cost; env `CW` = tile width, `Q='&v=yaw:pitch:zoom:ox:oy:oz,...&p=0,1'` = custom cameras / poses for
close-ups) and look at the PNGs; `dev/anim3d-test.html?ids=a,b` shows live viewers.
Geometric sanity: `NODE_PATH=$(npm root -g) node dev/anim-sanity.js [ids|all] [--verbose] [--json out.json]` samples every
transition (2D and 3D) and fails loudly on: changing limb lengths, hands / feet that miss their targets, joint teleports, body
parts under the floor, skin sunk into pads / seats / frames beyond the tolerances at the top of the script, gripping hands with
nothing in them, floating feet, 2D hands / feet drawn away from where their props are, joints outside the 2D picture. It must
print `all OK` before you commit animation changes. `dev/anim-test.html?ids=a,b&mid=1&mode=2d&live=0` = 2D frames with in-betweens.

## Round 4: tempo, range-of-motion ghost, room, set-up callouts, performance
**Timing (`js/fig-time.js`, shared by 2D and 3D).** A normal lift is one continuous *stroke* 0→n-1 and back (no stop at the
in-between poses; an animation with `hold` on an interior pose, `cycle`, more than 6 poses or `stroke: false` keeps the old
pose-to-pose stepping). `mountFigure(el, id, { tempo: '3-1-1', reps })` (the exercise's `tempo` = lower · pause · lift) makes
the stroke take exactly that long: lowering = slow, even speed (`easeEcc`), lift = quicker with a longer settle (`easeCon`),
the pause sits at the last pose, 0.38 s reset at the start, a 2.4 s "Rest" after `reps` reps. Without a tempo: `dur` × (n-1) per
stroke and the first / last pose's `hold`. Which half lowers the weight: `ecc: 'out' | 'back'` on the animation, otherwise read
from the cue of pose 0 ("Press / Push / Stand / Drive / Rise…" = the way back is the lift, so the way out is the lowering).
Check a new animation's cue 0 against that rule or set `ecc`. Breathing follows the phase (chest fills while lowering, empties
on the lift; free breathing for cardio / holds), the shoulder girdle rises with it, and the head tips up to ~6° after the
moving hands (`gaze: false` on the 3D entry turns that off; pose 0 is always exactly as authored).
**Strip under the viewer** (`makeBar` in `figure.js`, `.fig-bar` in `css/figure.css`): tempo phases in the order they happen
with the running one filling up, rep counter (`Rep 3/10` when `reps` is given), muscle legend from the 3D entry's `mus`
(weight ≥ .9 = main / lime, lower = helping / softer; labels: `MUS_LABEL` in `fig3d.js`). `bar: false` (or `toggle: false`) = none.
**Ghost.** 3D: the body skinned once in the first and last pose, drawn as a rim-lit shell behind the athlete; only vertices
that travel > ~3 units between the two are visible, and each ghost fades out while the athlete is near that pose (`ghost: false`
on the 3D entry = none; the viewer's ghost button is remembered in `localStorage['forge.figghost']`). 2D: `.fig-ghost` outlines.
**Set-up callouts.** An equipment item with `mk: 'label'` gets a projected chip over the picture for the first 6.5 s and on the
pin button. The kit's `knob(P, c, r, 'Seat height')` takes the label; the weight-stack pin is tagged `Weight pin`.
**Room + mat.** The viewer draws a dark gym room (mirror wall, baseboard, rack silhouettes, windows) behind the scene and a
rubber mat under static equipment (`floorMat: false` = none; skipped when the scene has its own `P.col.mat` item). Nothing to
author; keep equipment inside ±300 units of the figure so it stays in front of the walls.
**Performance rules.** At most 2 live WebGL contexts (`MAX_LIVE`): mounting a third evicts the oldest, whose `mountFigure`
falls back to 2D (`onEvict`). `destroy()` releases the context (`WEBGL_lose_context`). List thumbnails are static inline SVG
(`thumbSVG`), never WebGL. Rendering stops when the viewer is off screen (IntersectionObserver, 2D and 3D) or the tab is
hidden; resolution is capped at 2× / 0.9 Mpx and drops in steps of 25% (down to half) after a second below ~25 fps;
`prefers-reduced-motion` stops the camera sweep. Verify with `NODE_PATH=$(npm root -g) node dev/anim-ui.mjs [--shots dir]`
(strip, rep time vs tempo, controls, 2D fallback with and without WebGL, off-screen pause, context count while browsing every
exercise) in addition to `dev/anim-sanity.js` and `dev/anim3d-check.js`.

## Round 5: home / bodyweight set (`js/anim-e.js`, `js/anim3d-e.js`)
**Home props.** 2D: `CHAIR(xBack, xFront)` (seat top y 134), `WALL(x, w)`, `MAT(x0, x1)`, a `p-wood` table, prop classes `p-mat`,
`p-wall`, `p-wood`. 3D kit in `anim3d-e.js`: `chair(P, xb, xf, mk)` (wooden frame + cushion whose top is y 134, either way round),
`wall(P, x, d, mk)` (free-standing piece of wall with a skirting board, face at x, body on the `d` side; it is excluded from
the camera fit with `nb: 1`, leave it out where it would stand between the athlete and the front camera), `mat`, materials
`P.col.wood` and `P.col.wall`. An item with `nb: 1` does not count for the camera framing.
**Front views in 2D.** Besides `armLen`, a pose may carry `legLen` / `legLenB` = `[thigh, shin]` and `torsoLen` = `[factor]`
(side lunge and step jacks are drawn from the front, the fire hydrant's lifted thigh points at the viewer); `fit(p)` in
`anim-e.js` takes all of them from the authored joints. The 3D figure always solves with the full lengths, so give such an
exercise absolute `[x,y,z]` hand / foot targets or its own `anim` timeline.
**Sideways travel and trunk rotation (3D).** `rz` (per pose, in `all` / `poses[i]`) moves pelvis, trunk, head and the default
arm targets sideways while the feet keep their absolute z (side lunge: the stepping foot goes to z 70, `rz` 44). `twist`
(degrees, + = the near / right shoulder comes forward) turns the shoulder girdle about the spine: the trunk skin twists
progressively from the pelvis up, the head keeps facing forward (bicycle crunch, the cross in shadow boxing).
**Loops.** Continuous movements are `cycle` animations sampled from a phase function (`loop(n, fn, cues)` in `anim-e.js`:
n samples + the first one again; `pulse(ph, a, b)` = a smooth 0 -> 1 -> 0). Keep a planted foot's target exactly the same in
every sample where it is down (it is then pinned in 3D) and let only one limb travel at a time for "step, don't jump" moves.
A tempo is ignored by cycles, so build pauses into the phase function (bicycle crunch: move 60 % of each half, then hold).
**Stairs without leaving the picture.** `stair-climb` slides the flight down and back two steps per stride cycle: the stance
foot rides its step, the swing foot climbs two steps as seen from the stairs (straight up first, then over the next nose).
2D: `props.clip: true` clips moving `back` props to the picture and the floor line; the flight is one path translated by
`move.to`, the handrail is parallel to it and therefore static. 3D: the steps are `dyn` boxes placed from `J.t`; they sink
into the floor at the bottom and come out from under a static landing at the top, so nothing pops.
**Lying / kneeling contacts.** Supine and prone figures use `xf: LIFT(d)` so the trunk rests on the mat; a hand, knee or shin
that must stay on the floor while the trunk turns about it needs an in-between pose (the 2D in-between is forward-kinematic
from the hip: knee push-up has 3 poses for that reason). `pose({ head })` pins the head (bridges, crunches).
