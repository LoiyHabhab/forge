// Blaze — the Forge mascot: a flame buddy with a lime sweatband, sneakers and stubby strong arms.
// Pure inline SVG + CSS keyframes (css/app.css, ".mz-*"); no external assets. The Android widget frames are
// rendered from this same file by android-app/scripts/gen-widget-art.py.
// States: idle, celebrate, sleepy, lift, think, wave, cheer, sad, ready. tier: 0 | 1 (champion belt) | 2 (belt + crown + gold glow).
let uid = 0;
const INK = '#1b1320';
const PAL = {
  fire: { b1: '#ff5a26', b2: '#ffb23c', shade: '#c93a00', f1: '#ffd257', f2: '#ffefb0', in1: '#ffd84a', arm: '#f4691f', arm2: '#ff8a2e', edge: '#c8440c', fist: '#ffb347', band: '#b6ff3c', band2: '#86c81a', shoe: '#b6ff3c', sole: '#eef2fb', cheek: '#ff6b8a', white: '#fff' },
  dim: { b1: '#b0603c', b2: '#c9925c', shade: '#6d3a1c', f1: '#d9bd7c', f2: '#e6d9b4', in1: '#d3b56a', arm: '#a85c36', arm2: '#b96f45', edge: '#7c4020', fist: '#c9925c', band: '#9db872', band2: '#74904c', shoe: '#9db872', sole: '#c9d0dc', cheek: '#c47a86', white: '#eceef2' },
  grey: { b1: '#5b6478', b2: '#8a93a6', shade: '#2c3346', f1: '#c3c9d6', f2: '#e1e5ec', in1: '#aab2c2', arm: '#566074', arm2: '#677189', edge: '#3a4257', fist: '#8a93a6', band: '#aeb5c2', band2: '#7d879b', shoe: '#aeb5c2', sole: '#e1e5ec', cheek: '#9aa3b5', white: '#f4f6fa' }
};
const GOLD = '#ffd23c', GOLD2 = '#e59a12';
const U = 13, F = 12.5; // upper arm / forearm length

// a = shoulder angle (0 hangs down, + swings outward), e = elbow bend (+ outward/up, - across the body)
const POSES = {
  idle: { pal: 'fire', L: { a: 50, e: -106 }, R: { a: 14, e: 14, hold: 'db', animE: 'mz-curl' }, eyes: 'open', brow: [7, 7], browY: [-1.5, -1.5], mouth: 'smile', cheeks: 1 },
  celebrate: { pal: 'fire', jump: 'mz-jump', L: { a: 94, e: 104, flex: 1, animE: 'mz-pump' }, R: { a: 94, e: 104, flex: 1, animE: 'mz-pump' }, eyes: 'happy', mouth: 'open', cheeks: 1, fx: 'sparks' },
  sleepy: { pal: 'dim', jump: 'mz-sway', L: { a: 6, e: 6 }, R: { a: 6, e: 6 }, eyes: 'sleepy', brow: [14, 14], browY: [1, 1], mouth: 'yawn', towel: 1, fx: 'zzz', tuft: 14 },
  lift: { pal: 'fire', jump: 'mz-brace', L: { a: 68, e: 112, hold: 'db', animA: 'mz-pressa', animE: 'mz-presse' }, R: { a: 68, e: 112, hold: 'db', animA: 'mz-pressa', animE: 'mz-presse' }, eyes: 'effort', brow: [-18, -18], mouth: 'grit', cheeks: 1, fx: 'sweat' },
  think: { pal: 'fire', jump: 'mz-tilt', L: { a: 50, e: -106 }, R: { a: 28, e: -112, front: 1, animE: 'mz-tap' }, eyes: 'open', look: [-1.6, -2.2], brow: [-10, 8], browY: [.5, -2.5], mouth: 'hmm', fx: 'dots' },
  wave: { pal: 'fire', jump: 'mz-bob', L: { a: 50, e: -106 }, R: { a: 118, e: 40, animE: 'mz-wave' }, eyes: 'open', brow: [9, 9], browY: [-2, -2], mouth: 'open', cheeks: 1 },
  cheer: { pal: 'fire', jump: 'mz-jump2', L: { a: 100, e: 112, flex: 1, animE: 'mz-pump' }, R: { a: 132, e: 44, hold: 'cup' }, eyes: 'spark', brow: [9, 9], browY: [-1.5, -1.5], mouth: 'open', cheeks: 1, fx: 'sparks' },
  sad: { pal: 'dim', jump: 'mz-sigh', L: { a: 5, e: 4 }, R: { a: 5, e: 4 }, eyes: 'open', look: [0, 2.2], brow: [22, 22], mouth: 'frown', fx: 'tear', tuft: 20, floorDb: 1 },
  ready: { pal: 'grey', jump: 'mz-bob', L: { a: 50, e: -106 }, R: { a: 10, e: 8 }, eyes: 'open', look: [2.2, 1.6], lookAnim: 'mz-glance', brow: [-8, 8], browY: [0, -2.5], mouth: 'smirk', fx: 'q', floorDb: 1 }
};
export const MASCOT_STATES = Object.keys(POSES);

const star = (s, k = .3) => `M0,${-s} L${s * k},${-s * k} L${s},0 L${s * k},${s * k} L0,${s} L${-s * k},${s * k} L${-s},0 L${-s * k},${-s * k} Z`;
const BODY = 'M60,12 C66,26 90,40 90,70 C90,92 76,106 60,106 C44,106 30,92 30,70 C30,56 36,48 42,40 C43,48 46,52 50,53 C48,40 54,24 60,12 Z';
const INNER = 'M60,34 C67,48 81,58 81,77 C81,93 71,102 60,102 C49,102 39,93 39,77 C39,60 54,48 60,34 Z';

function dumbbell(c, y) {
  return `<rect x="-10" y="${y - 1.7}" width="20" height="3.4" rx="1.7" fill="#c9d1e0"/>` +
    [-1, 1].map(s => `<g transform="scale(${s} 1)"><rect x="8" y="${y - 6.5}" width="5.4" height="13" rx="2.2" fill="${c.band}"/><rect x="5.6" y="${y - 4.6}" width="3" height="9.2" rx="1.4" fill="${c.band2}"/></g>`).join('');
}
function cup(y) { // trophy held in the fist, opening away from the forearm
  return `<g transform="translate(0 ${y + 2}) scale(1.35)"><rect x="-1.6" y="0" width="3.2" height="5" fill="${GOLD2}"/><rect x="-5" y="-2.4" width="10" height="3" rx="1.2" fill="${GOLD2}"/>
<path d="M-8,5 H8 C8,13 4.5,17 0,17 C-4.5,17 -8,13 -8,5 Z" fill="${GOLD}"/><path d="M-8,7 C-13,7 -13,13 -6.6,13.4 M8,7 C13,7 13,13 6.6,13.4" fill="none" stroke="${GOLD}" stroke-width="2"/>
<path d="M-4.6,7 C-4.6,11 -3.4,13.4 -1.6,14.6" fill="none" stroke="#fff6c8" stroke-width="1.6" stroke-linecap="round"/><path transform="translate(1.6 10.4)" d="${star(3, .42)}" fill="#fff6c8"/></g>`;
}
function arm(c, side, p) {
  const sx = side < 0 ? 31.5 : 88.5, cap = 'stroke-linecap="round" fill="none"';
  const out = p.front ? `<line x1="0" y1="0" x2="0" y2="${U}" stroke="${c.edge}" stroke-width="10.6" ${cap}/>` : '';
  const out2 = p.front ? `<line x1="0" y1="0" x2="0" y2="${F}" stroke="${c.edge}" stroke-width="9.6" ${cap}/><circle cx="0" cy="${F}" r="6.4" fill="${c.edge}"/>` : '';
  const prop = p.hold === 'db' ? dumbbell(c, F) : p.hold === 'cup' ? cup(F) : '';
  return `<g transform="translate(${sx} 74)${side > 0 ? ' scale(-1 1)' : ''} rotate(${p.a})"><g class="${p.animA || ''}">${out}
<g transform="translate(0 ${U}) rotate(${p.e})"><g class="${p.animE || ''}">${out2}${prop}<line x1="0" y1="0" x2="0" y2="${F}" stroke="${c.arm2}" stroke-width="7.6" ${cap}/><circle cx="0" cy="${F}" r="5.3" fill="${c.fist}"/><path d="M-2.6,${F + 2.2} q2.6,1.6 5.2,0" stroke="${c.arm}" stroke-width="1.1" ${cap} opacity=".7"/></g></g>
<line x1="0" y1="0" x2="0" y2="${U}" stroke="${c.arm}" stroke-width="8.6" ${cap}/>${p.flex ? `<ellipse cx="-3.4" cy="6" rx="4.4" ry="5.6" fill="${c.arm}"/><path d="M-6.4,4 q1.4,-2.6 4,-2.8" stroke="${c.fist}" stroke-width="1.3" ${cap} opacity=".8"/>` : ''}</g></g>`;
}
function eye(c, kind, side, look, lookAnim) {
  const x = 60 + side * 10.5, [lx, ly] = look || [0, 0];
  let s;
  if (kind === 'happy') s = `<path d="M-5.6,2.4 Q0,-6.4 5.6,2.4" fill="none" stroke="${INK}" stroke-width="3" stroke-linecap="round"/>`;
  else if (kind === 'effort') s = `<path d="M${-4.6 * side},-4 L${3.6 * side},0 L${-4.6 * side},4" fill="none" stroke="${INK}" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/>`;
  else if (kind === 'sleepy') s = `<path d="M-6,0 A6,6.6 0 0 0 6,0 Z" fill="${c.white}"/><path d="M-3.3,0 A3.3,3.6 0 0 0 3.3,0 Z" fill="${INK}"/><path d="M-6.8,0 H6.8" stroke="${INK}" stroke-width="2.4" stroke-linecap="round"/>`;
  else {
    const r = kind === 'spark' ? 4.5 : 3.7;
    s = `<ellipse rx="6" ry="7" fill="${c.white}"/><g class="${lookAnim || ''}"><g transform="translate(${lx} ${ly})"><circle r="${r}" fill="${INK}"/><circle cx="1.3" cy="-1.5" r="${kind === 'spark' ? 1.7 : 1.3}" fill="#fff"/>${kind === 'spark' ? '<circle cx="-1.6" cy="1.6" r=".9" fill="#fff"/>' : ''}</g></g>`;
  }
  return `<g transform="translate(${x} 75)"><g class="${kind === 'open' || kind === 'spark' ? 'mz-blink' : ''}">${s}</g></g>`;
}
function mouth(c, kind) {
  const st = `fill="none" stroke="${INK}" stroke-width="2.4" stroke-linecap="round"`;
  const tongue = '<path d="M-3.4,5.4 Q0,2.8 3.4,5.4 Q2,7.8 0,7.8 Q-2,7.8 -3.4,5.4 Z" fill="#ff6b8a"/>';
  const m = {
    smile: `<path d="M-5.6,-1 Q0,5.6 5.6,-1" ${st}/>`,
    smirk: `<path d="M-4.6,.6 Q.6,4.2 5.2,-1.4" ${st}/>`,
    hmm: `<path d="M-3.4,1.4 Q.6,2.8 3.8,-.6" ${st}/>`,
    frown: `<path d="M-5,3.4 Q0,-2.6 5,3.4" ${st}/>`,
    open: `<path d="M-7,-2 Q0,-.6 7,-2 Q6.4,8.6 0,8.6 Q-6.4,8.6 -7,-2 Z" fill="${INK}"/>${tongue}`,
    yawn: `<g transform="translate(0 2)"><g class="mz-yawn"><ellipse rx="4.4" ry="5.6" fill="${INK}"/><ellipse cy="3" rx="2.5" ry="1.9" fill="#ff6b8a" opacity=".85"/></g></g>`,
    grit: `<rect x="-6.4" y="-2.4" width="12.8" height="7" rx="3" fill="#fff" stroke="${INK}" stroke-width="1.8"/><path d="M-5.6,1.1 H5.6 M-2,-2 V4 M2,-2 V4" stroke="${INK}" stroke-width="1.1"/>`
  };
  return `<g transform="translate(60 88)">${m[kind] || m.smile}</g>`;
}
function fx(kind, c) {
  if (kind === 'sparks') return [[17, 30, 6, c.band, 0], [111, 46, 5.5, '#fff', 1], [10, 62, 4.5, GOLD, 2], [108, 56, 5, c.band, 3], [28, 10, 4, '#fff', 4], [84, 5, 4.5, GOLD, 5]]
    .map(([x, y, s, col, i]) => `<g transform="translate(${x} ${y})"><path class="mz-spark mz-d${i}" d="${star(s)}" fill="${col}"/></g>`).join('');
  if (kind === 'zzz') return [[92, 46, 4.5, 0], [100, 32, 6, 1], [109, 16, 7.5, 2]]
    .map(([x, y, s, i]) => `<g transform="translate(${x} ${y})"><path class="mz-zzz mz-d${i * 2}" d="M0,0 h${s} l${-s},${s} h${s}" fill="none" stroke="#aeb5c2" stroke-width="${1.6 + i * .3}" stroke-linecap="round" stroke-linejoin="round"/></g>`).join('');
  if (kind === 'sweat') return [[22, 44, 0, -1], [98, 40, 3, 1], [14, 60, 5, -1]]
    .map(([x, y, i, s]) => `<g transform="translate(${x} ${y}) rotate(${s * 28})"><path class="mz-sweat mz-d${i}" d="M0,-4.4 C2.6,-.8 3,1 3,2 A3,3 0 0 1 -3,2 C-3,1 -2.6,-.8 0,-4.4 Z" fill="#7fd6ff"/></g>`).join('');
  if (kind === 'dots') return [[96, 44, 2.4, 0], [103, 33, 3.6, 2], [110, 19, 5.4, 4]]
    .map(([x, y, r, i]) => `<g transform="translate(${x} ${y})"><circle class="mz-dot mz-d${i}" r="${r}" fill="#eef2fb"/></g>`).join('');
  if (kind === 'tear') return `<g transform="translate(46.4 82)"><path class="mz-tear" d="M0,-3.6 C2,-.6 2.4,.8 2.4,1.6 A2.4,2.4 0 0 1 -2.4,1.6 C-2.4,.8 -2,-.6 0,-3.6 Z" fill="#7fd6ff"/></g>`;
  if (kind === 'q') return `<g transform="translate(101 26)"><g class="mz-q"><path d="M-4.6,-5 C-4.6,-10.4 4.8,-10.6 4.8,-4.8 C4.8,-1 0,-1.2 0,3.2" fill="none" stroke="${GOLD}" stroke-width="3" stroke-linecap="round"/><circle cy="8.2" r="1.9" fill="${GOLD}"/></g></g>`;
  return '';
}

export function mascotSVG(state = 'idle', { size = 120, tier = 0, label = 'Blaze the Forge mascot' } = {}) {
  const p = POSES[state] || POSES.idle, st = POSES[state] ? state : 'idle';
  const c = { ...PAL[p.pal] }, id = 'mz' + (++uid);
  if (tier >= 2 && p.pal !== 'grey') { c.band = p.pal === 'dim' ? '#d6b24a' : GOLD; c.band2 = p.pal === 'dim' ? '#a8832a' : GOLD2; }
  const brow = p.brow ? [-1, 1].map((s, i) => `<g transform="translate(${60 + s * 10.5} ${64.6 + ((p.browY || [])[i] || 0)}) rotate(${s * p.brow[i]})"><path d="M-4.4,0 H4.4" stroke="${INK}" stroke-width="2.5" stroke-linecap="round"/></g>`).join('') : '';
  const back = [-1, 1].filter(s => !(s < 0 ? p.L : p.R).front).map(s => arm(c, s, s < 0 ? p.L : p.R)).join('');
  const front = [-1, 1].filter(s => (s < 0 ? p.L : p.R).front).map(s => arm(c, s, s < 0 ? p.L : p.R)).join('');
  const belt = tier >= 1 ? `<g clip-path="url(#${id}c)"><path d="M28,93 Q60,101 92,93 V101 Q60,109 28,101 Z" fill="#1a2440"/><path d="M28,94.6 Q60,102.6 92,94.6" fill="none" stroke="${GOLD}" stroke-width="1" opacity=".7"/></g>
<ellipse cx="60" cy="100.4" rx="9.4" ry="6.6" fill="${GOLD2}"/><ellipse cx="60" cy="100" rx="8.2" ry="5.6" fill="${GOLD}"/><path transform="translate(60 100)" d="${star(4, .4)}" fill="#fff6c8"/>` : '';
  const crown = tier >= 2 ? `<g transform="translate(61.6 20) rotate(10)"><path d="M-8.6,0 L-10.4,-9.6 L-4.8,-4.6 L0,-12 L4.8,-4.6 L10.4,-9.6 L8.6,0 Z" fill="${GOLD}" stroke="${GOLD2}" stroke-width="1" stroke-linejoin="round"/><rect x="-8.8" y="-1.4" width="17.6" height="3.4" rx="1.4" fill="${GOLD2}"/><circle cy="-5" r="1.5" fill="#ff6b8a"/></g>` : '';
  const towel = p.towel ? `<path d="M31.6,63 C35,59.4 41,60 43.6,63.4 L42.4,90 Q37,92.6 31.4,90.4 Z" fill="#e8ecf5"/><path d="M31.5,84 Q37,86.4 42.7,84 M31.5,80.6 Q37,83 42.9,80.6" fill="none" stroke="${c.band2}" stroke-width="1.5"/>` : '';
  const floorDb = p.floorDb ? `<g transform="translate(101 107.6) rotate(-4)">${dumbbell(c, 0)}</g>` : '';
  return `<svg class="mascot mz-s-${st}" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120" width="${size}" height="${size}" role="img" aria-label="${label}">
<defs><linearGradient id="${id}b" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${c.b1}"/><stop offset="1" stop-color="${c.b2}"/></linearGradient>
<linearGradient id="${id}f" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${c.f1}"/><stop offset="1" stop-color="${c.f2}"/></linearGradient>
<radialGradient id="${id}g"><stop offset="0" stop-color="${GOLD}" stop-opacity=".5"/><stop offset=".6" stop-color="${GOLD}" stop-opacity=".16"/><stop offset="1" stop-color="${GOLD}" stop-opacity="0"/></radialGradient>
<clipPath id="${id}c"><path d="${BODY}"/></clipPath><clipPath id="${id}lo"><rect x="0" y="53" width="120" height="70"/></clipPath><clipPath id="${id}hi"><rect x="0" y="0" width="120" height="55"/></clipPath></defs>
${tier >= 2 && p.pal !== 'grey' ? `<g transform="translate(60 66)"><circle class="mz-glow" r="58" fill="url(#${id}g)"/></g>` : ''}
<g transform="translate(60 113)"><ellipse class="${p.jump ? p.jump + '-sh' : ''}" rx="27" ry="3.6" fill="#000" opacity=".28"/></g>
<g transform="translate(60 112) scale(.9)"><g class="${p.jump || ''}"><g transform="translate(-60 -112)">${floorDb}
<g transform="translate(60 110)"><g class="mz-breathe"><g transform="translate(-60 -110)">
<g transform="translate(88 56)"><g class="mz-tails"><path d="M-2,-2 L11,-7 L9.4,0 Z M-2,0 L10,7.6 L3,8.6 Z" fill="${c.band2}"/></g></g>
${back}
<g clip-path="url(#${id}lo)"><path d="${BODY}" fill="url(#${id}b)"/><g clip-path="url(#${id}c)"><ellipse cx="92" cy="90" rx="22" ry="34" fill="${c.shade}" opacity=".2"/></g><path d="${INNER}" fill="url(#${id}f)"/></g>
<g transform="translate(60 56)${p.tuft ? ` rotate(${p.tuft})` : ''}"><g class="mz-tuft"><g transform="translate(-60 -56)"><g clip-path="url(#${id}hi)"><path d="${BODY}" fill="url(#${id}b)"/><path d="${INNER}" fill="${c.in1}"/><path d="M57,22 C54,30 51.6,36 52,44" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" opacity=".28"/></g>${crown}</g></g></g>
<g clip-path="url(#${id}c)"><path d="M28,53.6 Q60,45.6 92,53.6 V62 Q60,54 28,62 Z" fill="${c.band}"/><path d="M28,60 Q60,52 92,60 V62 Q60,54 28,62 Z" fill="${c.band2}"/><path d="M38,53.4 Q60,48.6 82,53.4" fill="none" stroke="#fff" stroke-width="1.3" stroke-linecap="round" opacity=".55"/></g>
${belt}
${p.cheeks ? `<circle cx="43.4" cy="83.6" r="3.6" fill="${c.cheek}" opacity=".5"/><circle cx="76.6" cy="83.6" r="3.6" fill="${c.cheek}" opacity=".5"/>` : ''}
${eye(c, p.eyes, -1, p.look, p.lookAnim)}${eye(c, p.eyes, 1, p.look, p.lookAnim)}${brow}${mouth(c, p.mouth)}
${towel}${front}
</g></g></g>
${[-1, 1].map(s => `<g transform="translate(${60 + s * 11.5} 108.4)"><ellipse rx="8.4" ry="4.6" fill="${c.shoe}"/><path d="M-8.2,1 A8.4,4.6 0 0 0 8.2,1 Z" fill="${c.sole}"/></g>`).join('')}
</g></g></g>
${fx(p.fx, c)}</svg>`;
}

export function mountMascot(el, state = 'idle', opts) {
  if (!el) return null;
  el.innerHTML = mascotSVG(state, opts);
  return el.firstElementChild;
}
