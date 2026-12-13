// Guided warm-up (≈5 min) and cool-down (≈3–4 min), tailored to the muscles in today's session.
// Full-screen timer overlay (.wu) above the workout overlay: step, reps/hold, silent countdown ring, haptics.
// Drills only use an exercise animation when that animation IS the drill (glute bridge, bird dog, dead bug,
// incline push-up, plank); everything else gets text cues and an icon rather than a misleading figure.
import { $, I, haptic, beep, wakeLock, reducedMotion } from './ui.js';
import { getState, mutate } from './store.js';
import { EX } from './exercises.js';
import { A } from './core.js';
import { mountFigure } from './figure.js';
import { mascotSVG } from './mascot.js';

const P = d => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const IC = {
  pulse: P('<path d="M3 12h4l2-5 4 10 2-5h6"/>'),
  circle: P('<path d="M20 12a8 8 0 11-3-6.2"/><path d="M20 4v4h-4"/>'),
  legs: P('<circle cx="12" cy="4" r="2"/><path d="M12 7v6M12 13l-4 8M12 13l5 3-1 5"/>'),
  squat: P('<circle cx="10" cy="4" r="2"/><path d="M10 7l1 5h5M11 12l-4 3 2 6M16 12v0"/><path d="M5 9h7"/>'),
  hinge: P('<circle cx="5" cy="7" r="2"/><path d="M7 8l9 3M16 11v10M16 11l-1 10"/>'),
  twist: P('<path d="M12 3v18M6 8c3-2 9-2 12 0M6 16c3 2 9 2 12 0"/>'),
  arms: P('<circle cx="12" cy="5" r="2"/><path d="M12 8v7M12 15l-3 6M12 15l3 6M4 6l8 4 8-4"/>'),
  wall: P('<path d="M20 3v18"/><circle cx="9" cy="6" r="2"/><path d="M9 9v6l-2 6M9 15l2 6M9 10l6-3M9 12l6-2"/>'),
  spine: P('<path d="M4 14c2-4 5-6 8-6s6 2 8 6"/><path d="M6 14v5M18 14v5"/>'),
  ankle: P('<path d="M9 3v10l-4 6h12"/><path d="M14 9l4 4"/>'),
  stretch: P('<circle cx="13" cy="4" r="2"/><path d="M4 9l5-1 4 1 6-3"/><path d="M13 9l-1 5 4 3 1 4M12 14l-4 3-3 4"/>'),
  breathe: P('<path d="M3 8h11a3 3 0 10-3-3M3 12h15a3 3 0 11-3 3M3 16h7"/>'),
  child: P('<path d="M3 19h18"/><circle cx="5.5" cy="13" r="2"/><path d="M8 14l5-3 6 2v6M13 11l-2 8"/>'),
};

// kind: 'reps' (n reps, time-boxed) | 'hold' (seconds). side: done per side (time split in half with a switch cue).
// g: muscle groups served · avoid: profile.injuries that rule it out · anim: an existing figure that shows exactly this drill.
const WARM = [
  { id: 'cardio', name: 'Easy cardio', amt: '2 min', secs: 120, icon: 'pulse', g: ['all'], cues: ['Bike, cross-trainer or brisk walk', 'Breathing a little faster — you can still chat', 'Ease into it; this is not a workout'] },
  { id: 'arm-circles', name: 'Arm circles', amt: '10 forwards, 10 back', secs: 30, icon: 'circle', g: ['push', 'pull'], avoid: [], cues: ['Arms out to the sides', 'Start small, make the circles bigger', 'Shoulders relaxed, away from your ears'] },
  { id: 'wall-slides', name: 'Wall slides', amt: '8 slow reps', secs: 35, icon: 'wall', g: ['push', 'pull'], avoid: ['shoulder'], cues: ['Back, head and forearms against a wall', 'Slide your arms up as far as is comfortable', 'Slowly back down, squeezing shoulder blades'] },
  { id: 'incline-pushup', name: 'Incline push-ups', amt: '8 easy reps', secs: 35, icon: 'wall', anim: 'incline-pushup', g: ['push'], avoid: ['wrist', 'shoulder'], cues: ['Hands on a bench or sturdy box', 'Body in one straight line', 'Easy effort — just waking up chest and arms'], home: ['Hands on a kitchen counter or a wall', 'Body in one straight line', 'Easy effort — just waking up chest and arms'] },
  { id: 'band-row', name: 'Shoulder-blade squeezes', amt: '10 reps', secs: 30, icon: 'arms', g: ['pull'], avoid: [], cues: ['Arms out in front, thumbs up', 'Pull elbows back and squeeze shoulder blades together', 'Hold 1 second, release slowly'] },
  { id: 't-spine', name: 'Standing trunk rotations', amt: '8 each way', secs: 30, icon: 'twist', g: ['pull', 'push', 'core'], avoid: ['back'], cues: ['Feet planted, knees soft', 'Arms folded across chest', 'Turn your upper body side to side — smooth, not forced'] },
  { id: 'leg-swings', name: 'Leg swings', amt: '10 each leg', secs: 40, side: true, icon: 'legs', g: ['lower'], avoid: [], cues: ['Hold a wall or rack for balance', 'Swing one leg forward and back, relaxed', 'Let the swing grow gradually'], home: ['Hold a wall or the back of a sturdy chair', 'Swing one leg forward and back, relaxed', 'Let the swing grow gradually'] },
  { id: 'bw-squat', name: 'Bodyweight squats', amt: '10 slow reps', secs: 40, icon: 'squat', g: ['lower'], avoid: ['knee'], cues: ['Feet shoulder-width, toes slightly out', 'Sit down and back to a comfortable depth', 'Knees follow your toes, chest up'] },
  { id: 'box-squat', name: 'Sit-to-stand', amt: '10 slow reps', secs: 40, icon: 'squat', g: ['lower'], only: ['knee'], cues: ['Stand in front of a bench', 'Sit down slowly, stand back up', 'Only as deep as feels comfortable'], home: ['Stand in front of a sturdy chair (no wheels)', 'Sit down slowly, stand back up', 'Only as deep as feels comfortable'] },
  { id: 'hip-hinge', name: 'Hip hinges', amt: '10 reps', secs: 35, icon: 'hinge', g: ['lower'], avoid: [], cues: ['Hands on hips, knees soft', 'Push your hips back, flat back', 'Stand tall by squeezing your glutes'] },
  { id: 'glute-bridge', name: 'Glute bridges', amt: '10 reps', secs: 35, icon: 'legs', anim: 'glute-bridge', g: ['lower', 'core'], avoid: [], cues: ['Lie on your back, feet flat', 'Squeeze glutes, lift hips to a straight line', 'Pause 1 second at the top'] },
  { id: 'ankle-rocks', name: 'Ankle rocks', amt: '8 each side', secs: 30, side: true, icon: 'ankle', g: ['lower'], avoid: [], cues: ['Stand facing a wall, one foot forward', 'Drive the knee towards the wall, heel down', 'Rock back and forth, smooth'] },
  { id: 'bird-dog', name: 'Bird dogs', amt: '6 each side', secs: 40, icon: 'spine', anim: 'bird-dog', g: ['core', 'lower', 'pull'], avoid: ['wrist'], cues: ['On hands and knees, back flat', 'Reach opposite arm and leg out long', 'Slow and steady — no rocking'] },
  { id: 'dead-bug', name: 'Dead bugs', amt: '6 each side', secs: 40, icon: 'spine', anim: 'dead-bug', g: ['core'], avoid: [], cues: ['On your back, arms up, knees over hips', 'Lower opposite arm and leg slowly', 'Keep your lower back gently on the floor'] },
];
const COOL = [
  { id: 'walk', name: 'Easy walk & breathe', amt: '30 s', secs: 30, icon: 'pulse', g: ['all'], cues: ['Walk slowly around the gym', 'Let your breathing settle'], home: ['Walk slowly around the room', 'Let your breathing settle'] },
  { id: 'quad', name: 'Standing quad stretch', amt: '20 s each side', secs: 40, side: true, icon: 'legs', g: ['lower'], avoid: ['knee'], cues: ['Hold a wall for balance', 'Bring heel towards your bottom', 'Knees together, hips pushed slightly forward'] },
  { id: 'ham', name: 'Hamstring stretch', amt: '20 s each side', secs: 40, side: true, icon: 'hinge', g: ['lower'], avoid: [], cues: ['Heel on a low step, leg straight-ish', 'Hinge forward from the hips, back long', 'Stretch in the back of the thigh — mild only'] },
  { id: 'hipflex', name: 'Hip flexor stretch', amt: '20 s each side', secs: 40, side: true, icon: 'stretch', g: ['lower'], avoid: ['knee'], cues: ['Split stance, back heel up (or kneel on a mat)', 'Tuck your tailbone, squeeze the back glute', 'Feel it at the front of the back hip'] },
  { id: 'glute', name: 'Figure-4 glute stretch', amt: '20 s each side', secs: 40, side: true, icon: 'legs', g: ['lower'], avoid: [], cues: ['Lie on your back (or sit on a bench)', 'Cross one ankle over the other knee', 'Pull the bottom leg towards you gently'] },
  { id: 'calf', name: 'Calf stretch', amt: '20 s each side', secs: 40, side: true, icon: 'ankle', g: ['lower'], avoid: [], cues: ['Hands on a wall, one foot back', 'Back heel down, back leg straight', 'Lean in until you feel the calf'] },
  { id: 'chest', name: 'Doorway chest stretch', amt: '20 s each side', secs: 40, side: true, icon: 'wall', g: ['push'], avoid: ['shoulder'], cues: ['Forearm on a door frame or rack upright, elbow at shoulder height', 'Step through gently', 'Stretch across the chest — never in the shoulder joint'], home: ['Forearm on a door frame, elbow at shoulder height', 'Step through gently', 'Stretch across the chest — never in the shoulder joint'] },
  { id: 'xbody', name: 'Cross-body shoulder stretch', amt: '20 s each side', secs: 40, side: true, icon: 'arms', g: ['push', 'pull'], avoid: [], cues: ['Bring one arm across your chest', 'Hold it above the elbow with the other hand', 'Shoulders down and relaxed'] },
  { id: 'lat', name: 'Lat stretch', amt: '30 s', secs: 30, icon: 'stretch', g: ['pull'], avoid: [], cues: ['Hands on a bench or rack, arms straight', 'Push your hips back and let your chest sink', 'Feel it along the sides of your back'], home: ['Hands on a kitchen counter or the back of a sturdy chair, arms straight', 'Push your hips back and let your chest sink', 'Feel it along the sides of your back'] },
  { id: 'child', name: 'Child’s pose', amt: '30 s', secs: 30, icon: 'child', g: ['core', 'pull'], avoid: ['knee'], cues: ['Kneel, sit back towards your heels', 'Arms long in front, forehead down', 'Breathe into your back'] },
  { id: 'breath', name: 'Slow breathing', amt: '30 s', secs: 30, icon: 'breathe', g: ['all'], cues: ['In through your nose for 4', 'Out slowly for 6', 'Notice your heart rate coming down'] },
];

// session items → muscle groups
const GROUP = { squat: 'lower', lunge: 'lower', hinge: 'lower', 'iso-quad': 'lower', 'iso-ham': 'lower', 'iso-calf': 'lower', 'iso-abd': 'lower', 'iso-add': 'lower', hpush: 'push', vpush: 'push', 'iso-chest': 'push', 'iso-tri': 'push', 'iso-delt': 'push', hpull: 'pull', vpull: 'pull', 'iso-lat': 'pull', 'iso-bi': 'pull', 'iso-reardelt': 'pull', core: 'core', carry: 'core', 'iso-glute': 'lower', back: 'pull' };
export function groupsOf(items) {
  const c = { lower: 0, push: 0, pull: 0, core: 0 };
  (items || []).forEach(it => { const g = GROUP[EX[it.id]?.pattern]; if (g) c[g]++; });
  if (!c.lower && !c.push && !c.pull && !c.core) return { lower: 1, push: 1, pull: 1, core: 1 };
  return c;
}
const ok = (d, inj) => !(d.avoid || []).some(x => inj.includes(x)) && (!d.only || d.only.some(x => inj.includes(x)));
// Pick drills: most weight to the groups trained most, never repeat, keep a sensible standing → floor order.
function pick(lib, items, budget, prof) {
  const inj = prof?.injuries || [], c = groupsOf(items);
  const pool = lib.filter(d => !d.g.includes('all') && ok(d, inj));
  const order = Object.keys(c).filter(k => c[k]).sort((a, b) => c[b] - c[a]);
  const out = [], used = new Set(); let t = 0;
  // round-robin over groups (by how much they're trained) until the time budget is used
  // (a group trained by 3 exercises gets up to 3 picks before a group trained once gets a second)
  for (let round = 0; round < 6 && t < budget; round++) for (const g of order) {
    if (t >= budget) break;
    if (round > 0 && round < 3 && c[g] <= round) continue;
    const d = pool.find(x => !used.has(x.id) && x.g.includes(g)); if (!d || (out.length >= 3 && t + d.secs > budget + 10)) continue;
    used.add(d.id); out.push(d); t += d.secs;
  }
  // few drills fit the trained groups (e.g. injuries rule some out): top up with general ones
  for (const d of pool) { if (t >= budget - 20) break; if (used.has(d.id) || t + d.secs > budget + 10) continue; used.add(d.id); out.push(d); t += d.secs; }
  return out.sort((a, b) => lib.indexOf(a) - lib.indexOf(b));
}
export function buildWarmup(items, prof = getState().profile) {
  const home = prof && prof.equip !== 'gym';
  const card = { ...WARM[0], ...(home ? { cues: ['March or jog on the spot, or walk briskly', 'Breathing a little faster — you can still chat', 'Ease into it; this is not a workout'] } : {}) };
  return [card, ...pick(WARM, items, 180, prof)].map(d => atHome(d, prof));
}
// home users (dumbbells / no gear): drills that mention gym kit get household wording
const atHome = (d, prof) => (prof && prof.equip !== 'gym' && d.home ? { ...d, cues: d.home } : d);
export function buildCooldown(items, prof = getState().profile) {
  const body = pick(COOL, items, 150, prof);
  return [COOL[0], ...body, COOL[COOL.length - 1]].map(d => atHome(d, prof));
}
const total = steps => steps.reduce((a, d) => a + d.secs, 0);
const mm = s => Math.round(s / 60);

// ---------- intro card (workout intro screen) ----------
export function warmupCard(a) {
  const s = getState(), steps = buildWarmup(a.items), auto = !!s.settings.autoWarmup;
  return `<div class="card wu-card"><h3>1 · Warm up (${mm(total(steps))} min) ${a.warmed === true ? '<span class="chip good">Done ✓</span>' : ''}</h3>
  <p class="small muted" style="margin-bottom:10px">Picked for today’s ${focusText(a.items)}:</p>
  <div class="wu-chips">${steps.map(d => `<span class="chip">${d.name}</span>`).join('')}</div>
  <button class="btn ${a.warmed === true ? 'sec' : ''}" style="margin-top:12px" data-act="wuStart">${I.play} ${a.warmed === true ? 'Do it again' : 'Start guided warm-up'}</button>
  <div class="row sp" style="margin-top:12px"><span class="small">Always warm up first when I tap “Let’s begin”</span><button class="pill ${auto ? 'on' : ''}" data-act="wuAuto" aria-pressed="${auto}">${auto ? 'On' : 'Off'}</button></div>
  <p class="tiny" style="margin-top:8px">Heavier lifts also get lighter warm-up sets automatically (marked <b>W</b>).</p></div>`;
}
function focusText(items) {
  const c = groupsOf(items), n = { lower: 'legs', push: 'chest & shoulders', pull: 'back', core: 'core' };
  const ks = Object.keys(c).filter(k => c[k]);
  if (ks.length >= 3) return 'full-body session';
  return ks.map(k => n[k]).join(' + ') + ' session';
}
const refreshCard = () => { const a = getState().active, el = $('.wu-card'); if (a && el) el.outerHTML = warmupCard(a); };
A.wuStart = () => { const a = getState().active; if (!a) return; openRoutine('warm', a.items, { onDone: () => { mutate(() => { a.warmed = true; }); refreshCard(); document.querySelector('.wk [data-w=begin]')?.click(); } }); };
A.wuAuto = () => { mutate(s => { s.settings.autoWarmup = !s.settings.autoWarmup; }); haptic(8); refreshCard(); };
// "Let's begin": with auto warm-up on, run the warm-up first. Returns true when it took over.
export function beginGate(a, proceed) {
  if (!getState().settings.autoWarmup || a.warmed) return false;
  openRoutine('warm', a.items, { onDone: () => { mutate(() => { a.warmed = true; }); proceed(); }, onExit: () => { mutate(() => { a.warmed = 'skipped'; }); proceed(); }, exitLabel: 'Skip to workout' });
  return true;
}
// Cool-down button for the workout summary screen.
export const cooldownButton = () => `<button class="btn sec" style="margin-bottom:10px" data-act="cdStart">${I.play} Cool down · ${mm(total(buildCooldown(getState().active?.items)))} min stretch</button>`;
A.cdStart = t => { const a = getState().active; openRoutine('cool', a?.items, { onDone: () => { if (t.isConnected) { t.outerHTML = '<p class="small" style="text-align:center;color:var(--good);margin-bottom:12px">Cool-down done ✓ Nice and loose.</p>'; } } }); };
// From Gym 101: routines for today's (or the next) lifting session, else full body.
function upcomingItems() {
  const s = getState(), pl = s.plan; if (!pl) return { items: [], name: '' };
  if (s.active?.items) return { items: s.active.items, name: s.active.name };
  const d = new Date();
  for (let i = 0; i < 7; i++) {
    const x = new Date(d.getFullYear(), d.getMonth(), d.getDate() + i), k = `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
    const e = pl.over?.[k] || pl.sched[(x.getDay() + 6) % 7];
    if (e?.type === 'lift' && pl.sessions[e.session]) return { items: pl.sessions[e.session].items, name: pl.sessions[e.session].name };
  }
  return { items: [], name: '' };
}
A.wuStandalone = () => { const u = upcomingItems(); openRoutine('warm', u.items, { label: u.name }); };
A.cdStandalone = () => { const u = upcomingItems(); openRoutine('cool', u.items, { label: u.name }); };

// ---------- timer overlay ----------
let cur = null;
export const routineOpen = () => !!cur;
export function closeRoutine() { cur?.exit(); }
export function openRoutine(kind, items, { onDone, onExit, exitLabel, label } = {}) {
  if (cur) cur.destroy();
  const steps = kind === 'warm' ? buildWarmup(items) : buildCooldown(items);
  const title = kind === 'warm' ? 'Warm-up' : 'Cool-down';
  const el = document.createElement('div'); el.className = 'wu'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-label', title);
  document.body.appendChild(el);
  const hadWk = !!document.querySelector('.wk'); if (!hadWk) wakeLock(true);
  const prevOverflow = document.body.style.overflow; document.body.style.overflow = 'hidden';
  let i = 0, left = steps[0].secs * 1000, running = false, last = 0, tick = null, fig = null, phase = 'ready', switched = false, finished = false;
  const sound = () => getState().settings.sound;
  const R = 54, CIRC = 2 * Math.PI * R;
  const amtText = d => d.amt;
  function drawStep() {
    fig?.destroy(); fig = null;
    const d = steps[i], nx = steps[i + 1], secs = Math.ceil(left / 1000);
    el.innerHTML = `<div class="wu-in">
    <div class="wk-top"><button class="iconbtn" data-u="x" aria-label="Close ${title.toLowerCase()}">${I.close}</button><div class="wk-prog"><i style="width:${Math.round(i / steps.length * 100)}%"></i></div><span class="muted small" style="min-width:42px;text-align:right">${i + 1} / ${steps.length}</span></div>
    <div class="wu-kick">${title}${label ? ' · ' + label.replace(/[<>&]/g, '') : ''}</div>
    <h1 class="wu-name">${d.name}</h1><div class="wu-amt">${amtText(d)}${d.side ? ' · <span id="wu-side">' + (switched ? 'second side' : 'first side') + '</span>' : ''}</div>
    <div class="wu-stage">${d.anim && (window.ANIMS || {})[d.anim] ? '<div class="fig wu-fig" id="wu-fig"></div>' : `<div class="wu-icon">${IC[d.icon] || IC.pulse}</div>`}
      <div class="wu-ring"><svg viewBox="0 0 128 128" aria-hidden="true"><circle cx="64" cy="64" r="${R}" class="wu-trk"/><circle cx="64" cy="64" r="${R}" class="wu-arc" id="wu-arc" stroke-dasharray="${CIRC.toFixed(1)}" stroke-dashoffset="0"/></svg><div class="wu-t"><b id="wu-t" aria-live="off">${secs}</b><small id="wu-ph">${phase === 'ready' && !running ? 'ready' : 'sec'}</small></div></div></div>
    <ul class="dots wu-cues">${d.cues.map(c => `<li>${c}</li>`).join('')}</ul>
    <div class="wu-next">${nx ? `Up next: <b>${nx.name}</b>` : 'Last one!'}</div>
    <div class="wu-ctl"><button class="iconbtn" data-u="prev" aria-label="Previous step" ${i === 0 ? 'disabled' : ''}>${I.back}</button><button class="btn wu-play" data-u="play" aria-label="${running ? 'Pause' : 'Start'}">${running ? '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/></svg> Pause' : `${I.play} ${i === 0 && phase === 'ready' && left === steps[0].secs * 1000 ? 'Start' : 'Resume'}`}</button><button class="iconbtn" data-u="next" aria-label="Next step">${I.skip}</button></div>
    ${onExit ? `<button class="btn ghost" data-u="exit" style="margin-top:6px">${exitLabel || 'Skip'}</button>` : ''}
    <div class="sr-only" aria-live="polite" id="wu-live">${d.name}. ${amtText(d)}.</div></div>`;
    if (d.anim && $('#wu-fig', el)) { fig = mountFigure($('#wu-fig', el), d.anim, { toggle: false, mode: '2d' }); if (!running) fig.pause?.(); }
    paint();
  }
  function paint() {
    const d = steps[i], frac = Math.max(0, left) / (d.secs * 1000), t = $('#wu-t', el), arc = $('#wu-arc', el);
    if (t) t.textContent = Math.max(0, Math.ceil(left / 1000));
    if (arc) arc.setAttribute('stroke-dashoffset', (CIRC * (1 - frac)).toFixed(1));
    const ph = $('#wu-ph', el); if (ph) ph.textContent = running ? 'sec' : 'paused';
  }
  function loop() {
    const now = Date.now(), dt = now - last; last = now; if (!running) return;
    const before = Math.ceil(left / 1000); left -= dt; const after = Math.ceil(left / 1000);
    const d = steps[i];
    if (d.side && !switched && left <= d.secs * 500) { switched = true; haptic([60, 60, 60]); if (sound()) beep(740, .1, 2); const sd = $('#wu-side', el); if (sd) sd.textContent = 'switch sides'; const lv = $('#wu-live', el); if (lv) lv.textContent = 'Switch sides'; }
    if (after !== before && after <= 3 && after > 0 && sound()) beep(660, .05);
    if (left <= 0) return advance(true);
    paint();
  }
  function setRunning(r) {
    running = r; last = Date.now();
    clearInterval(tick); if (r) tick = setInterval(loop, 200);
    if (r) fig?.play?.(); else fig?.pause?.();
    const b = $('[data-u=play]', el); if (b) { b.innerHTML = r ? '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/></svg> Pause' : `${I.play} Resume`; b.setAttribute('aria-label', r ? 'Pause' : 'Resume'); }
    paint();
  }
  function go(j, auto) {
    if (j >= steps.length) return finish();
    i = Math.max(0, j); left = steps[i].secs * 1000; switched = false; phase = 'run';
    haptic(auto ? [40, 50, 40] : 12); if (auto && sound()) beep(988, .12);
    drawStep();
  }
  function advance(auto) { go(i + 1, auto); }
  function finish() {
    finished = true; clearInterval(tick); running = false; fig?.destroy(); fig = null;
    haptic([60, 60, 120]); if (sound()) beep(988, .18, 2);
    el.innerHTML = `<div class="wu-in wu-done"><div class="mz-hero">${mascotSVG(kind === 'warm' ? 'fire' : 'celebrate', { size: 130 })}</div><h1>${kind === 'warm' ? 'Warmed up!' : 'Cool-down done'}</h1><p class="muted" style="margin:6px 0 18px">${kind === 'warm' ? 'Your body is ready. Start your first lift with the lighter warm-up sets.' : 'Great work today. Drink some water and get a protein-rich meal in.'}</p><button class="btn" data-u="done">${kind === 'warm' && (onExit || hadWk) ? 'Start lifting' : 'Done'}</button></div>`;
    $('[data-u=done]', el)?.focus();
  }
  function destroy() { clearInterval(tick); fig?.destroy(); el.remove(); document.removeEventListener('keydown', onKey); document.removeEventListener('visibilitychange', onVis); if (!document.querySelector('.wk')) { document.body.style.overflow = prevOverflow; wakeLock(false); } cur = null; }
  function exit() { const f = finished; destroy(); if (f) onDone?.(); else onExit?.(); }
  const onKey = e => { if (e.key === 'Escape' && !document.querySelector('.sheet')) { e.preventDefault(); exit(); } };
  const onVis = () => { if (!document.hidden && running) loop(); };
  el.addEventListener('click', e => {
    const b = e.target.closest('[data-u]'); if (!b) return; const u = b.dataset.u;
    if (u === 'x' || u === 'exit') return exit();
    if (u === 'done') return exit();
    if (u === 'play') { phase = 'run'; return setRunning(!running); }
    if (u === 'next') return go(i + 1, false);
    if (u === 'prev') return go(i - 1, false);
  });
  document.addEventListener('keydown', onKey); document.addEventListener('visibilitychange', onVis);
  cur = { destroy, exit };
  drawStep();
  requestAnimationFrame(() => $('[data-u=play]', el)?.focus({ preventScroll: true }));
  if (reducedMotion()) el.classList.add('rm');
  return cur;
}
