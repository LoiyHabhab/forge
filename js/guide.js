// Gym 101: short beginner articles (#/guide, #/guide/<id>) and the in-context glossary (tappable terms anywhere in the UI).
// Everything is static, offline and free. Read state lives in state.guideRead { id: timestamp }.
import { $, $$, I, sheet, haptic } from './ui.js';
import { getState, mutate } from './store.js';
import { A, go, render } from './core.js';
import { mascotSVG } from './mascot.js';

// ---------- icons (24px line icons, same style as ui.js) ----------
const P = d => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
export const GI = {
  door: P('<path d="M5 21V4a1 1 0 011-1h9l3 2v16"/><path d="M3 21h18"/><circle cx="13.5" cy="12.5" r=".9" fill="currentColor"/>'),
  hand: P('<path d="M7 11V6.5a1.5 1.5 0 013 0V11M10 10V4.5a1.5 1.5 0 013 0V10M13 10V5.5a1.5 1.5 0 013 0V12M16 9.5a1.5 1.5 0 013 0V14a7 7 0 01-7 7h-.6a6 6 0 01-4.9-2.6L4 14.4a1.6 1.6 0 012.5-2L8 14"/>'),
  shield: P('<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/><path d="M8.5 12l2.5 2.5 4.5-5"/>'),
  sliders: P('<path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0"/><circle cx="16" cy="6" r="2"/><circle cx="10" cy="12" r="2"/><circle cx="18" cy="18" r="2"/>'),
  repeat: P('<path d="M17 2l3 3-3 3"/><path d="M4 11V9a4 4 0 014-4h12"/><path d="M7 22l-3-3 3-3"/><path d="M20 13v2a4 4 0 01-4 4H4"/>'),
  gauge: P('<path d="M4.5 17a8.5 8.5 0 1115 0"/><path d="M12 13l4-4"/><circle cx="12" cy="13" r="1.4" fill="currentColor"/>'),
  weight: P('<path d="M7 9h10l2.5 11h-15z"/><circle cx="12" cy="5.5" r="2.5"/>'),
  stairs: P('<path d="M3 20h5v-5h5v-5h5V5h3"/><path d="M14 4l3-1 1 3" />'),
  bandage: P('<rect x="2.5" y="8" width="19" height="8" rx="4" transform="rotate(-45 12 12)"/><path d="M10.5 10.5h.01M13.5 13.5h.01M13.5 10.5h.01M10.5 13.5h.01"/>'),
  plate: P('<circle cx="12" cy="12" r="6"/><path d="M2 4v6a2 2 0 002 2M4 4v16M22 4c-2 0-2.5 3-2.5 6s1 3 2.5 3v7"/>'),
  drop: P('<path d="M12 3s6 6.5 6 11a6 6 0 01-12 0c0-4.5 6-11 6-11z"/>'),
  calendar: P('<rect x="3" y="4" width="18" height="17" rx="3"/><path d="M8 2v4M16 2v4M3 10h18M10 14l4 4M14 14l-4 4"/>'),
  bulb: P('<path d="M9 18h6M10 21h4M12 3a6 6 0 00-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0012 3z"/>'),
  flame: P('<path d="M12 22a7 7 0 01-7-7c0-3 2-5.5 3.5-7 0 2 1 3.5 2.5 3.5C11 8 10.5 5 13 2c1 3 6 6 6 13a7 7 0 01-7 7z"/>'),
  heart: P('<path d="M12 20s-7.5-4.6-7.5-10.2A4.3 4.3 0 0112 7.3a4.3 4.3 0 017.5 2.5C19.5 15.4 12 20 12 20z"/><path d="M3.5 12h4l1.5-2.5 2.5 5 1.5-2.5h7.5"/>'),
  book: P('<path d="M4 4.5A1.5 1.5 0 015.5 3H20v15H5.5A1.5 1.5 0 004 19.5z"/><path d="M4 19.5A1.5 1.5 0 005.5 21H20v-3"/>'),
  home: P('<path d="M3 11l9-7 9 7"/><path d="M5 10v10h14V10"/><path d="M10 20v-6h4v6"/>'),
  stretch: P('<circle cx="13" cy="4" r="2"/><path d="M4 9l5-1 4 1 6-3"/><path d="M13 9l-1 5 4 3 1 4M12 14l-4 3-3 4"/>'),
};

// ---------- articles (60–150 words each, reviewed for beginner safety) ----------
// cat: start | train | body  ·  next: ids for "read next"  ·  tags: extra search words
export const ARTICLES = [
  { id: 'first-visit', cat: 'start', icon: 'door', title: 'Your first gym visit', tags: 'beginner nervous anxiety start tour what to bring',
    body: `<p>Feeling a little lost on day one is completely normal — everyone in there was new once, and most people are busy with their own workout.</p>
<h4>Bring</h4><ul class="dots"><li>Water bottle and a small towel</li><li>Comfortable clothes and closed trainers</li><li>A padlock if the lockers need one</li></ul>
<h4>When you arrive</h4><ul class="dots"><li>Ask the staff for a quick tour — it’s free and they expect it</li><li>Open today’s workout in Forge so you know which machines to find</li><li>Do the 5-minute warm-up, then follow the app set by set</li></ul>
<p>Session one is for <b>learning the movements</b>, not testing your strength — start light. Expect 45–60 minutes. Afterwards drink water and eat a meal with protein.</p>`,
    next: ['etiquette', 'machines', 'start-weight'] },
  { id: 'etiquette', cat: 'start', icon: 'hand', title: 'Gym etiquette in a minute', tags: 'rules manners rerack wipe share work in',
    body: `<ul class="dots"><li><b>Re-rack:</b> put dumbbells back where they came from and take plates off bars and machines when you finish.</li><li><b>Wipe down:</b> use the spray and paper towel on seats, pads and handles after your sets.</li><li><b>Share:</b> if someone asks to “work in”, take turns on the machine between sets. Don’t scroll your phone sitting on a machine others are waiting for.</li><li><b>Give space:</b> don’t stand right in front of someone lifting at the dumbbell rack or mirror.</li><li><b>Ask at the right moment:</b> wait until someone has finished their set before asking a question — headphones usually mean “focused”.</li><li><b>Set weights down,</b> don’t drop them (unless it’s an emergency).</li></ul>
<p>That’s honestly it. Being tidy and polite makes you a good gym regular from day one.</p>`,
    next: ['safety', 'machines'] },
  { id: 'safety', cat: 'start', icon: 'shield', title: 'Lifting safely', tags: 'spotter clips collars pins injury safety bars',
    body: `<ul class="dots"><li><b>Never skip the warm-up.</b> Five easy minutes gets your muscles and joints ready.</li><li><b>Clips on every barbell.</b> Collars stop plates sliding off one side and tipping the bar.</li><li><b>Push pins all the way in.</b> On weight stacks and seat adjusters, check the pin is fully locked before you lift.</li><li><b>Use safety bars or a spotter</b> for barbell squats and presses. In a rack, set the safety bars just below your lowest point. To ask for a spot, say how many reps you’re aiming for.</li><li><b>Control the weight</b> both ways — no swinging or dropping it into the bottom.</li><li><b>Breathe.</b> Breathing out as you push is a simple rule that works.</li></ul>
<div class="tip warn" style="margin-top:10px">Stop and get help for chest pain, dizziness, fainting or unusual shortness of breath. Stop the exercise for sharp or joint pain.</div>`,
    next: ['warmup', 'doms'] },
  { id: 'machines', cat: 'start', icon: 'sliders', title: 'How to adjust any machine', tags: 'seat height setup pivot pad lever pin',
    body: `<ol class="steps"><li><b>Read the sticker.</b> Most machines show the setup and the muscles worked.</li><li><b>Line up the joint with the pivot.</b> The joint that moves (knee on a leg extension, elbow on a curl machine) sits level with the machine’s axis — often marked with a coloured dot.</li><li><b>Set the seat</b> so the handles start where the picture shows — for most presses, around mid-chest.</li><li><b>Snug the pads</b> — firm, not crushing.</li><li><b>Set the start position</b> (if there’s a lever) so you begin with a gentle stretch, never a painful one.</li><li><b>Test light:</b> 3–5 easy reps, adjust, then do your sets.</li></ol>
<p>Save seat numbers in the exercise <b>note</b> during your workout — Forge shows it next time.</p>`,
    next: ['start-weight', 'sets-reps'] },
  { id: 'sets-reps', cat: 'train', icon: 'repeat', title: 'Sets, reps & rest', tags: 'superset warm-up set rep range rest timer',
    body: `<ul class="dots"><li>A <b>rep</b> is one complete movement — down and back up.</li><li>A <b>set</b> is a group of reps done back to back. “3 × 10–12” means 3 sets of 10 to 12 reps.</li><li>The <b>rep range</b> is your target: reach at least the lower number with good form. When you hit the top number on every set, Forge adds weight.</li><li><b>Rest</b> is the pause between sets — about 60–90 s for smaller exercises, 2–3 min for big lifts. Forge starts a timer when you tick a set.</li><li><b>Warm-up sets</b> (marked W) are lighter practice sets; they don’t count towards progress.</li><li>A <b>superset</b> pairs two exercises: do one set of each back to back, then rest. It saves time.</li></ul>`,
    next: ['effort', 'overload'] },
  { id: 'effort', cat: 'train', icon: 'gauge', title: 'Tempo & effort (RPE)', tags: 'rpe rir reps in reserve failure tempo speed how hard',
    body: `<p><b>Tempo</b> is shown as three numbers, e.g. <b>3-1-1</b>: lower for 3 seconds, pause 1, lift in 1. Lowering slowly keeps the muscle working and the movement controlled.</p>
<p><b>RPE</b> (rate of perceived exertion) rates a set from 1–10 by how many more good reps you could have done:</p>
<ul class="dots"><li><b>RPE 10</b> — not one more rep</li><li><b>RPE 8</b> — about 2 reps left</li><li><b>RPE 7</b> — about 3 reps left</li></ul>
<p>As a beginner, finish most sets with <b>2–3 good reps left</b>. You don’t need to go to failure. When your form starts to change, the set is over.</p>
<p>Forge keeps it simple: after each exercise, tap <b>Too easy</b>, <b>Just right</b> or <b>Too hard</b>.</p>`,
    next: ['start-weight', 'overload'] },
  { id: 'start-weight', cat: 'train', icon: 'weight', title: 'Picking a starting weight', tags: 'how heavy first time calibrate too light too heavy',
    body: `<p>Forge suggests a cautious first weight from your body weight and experience. Treat it as a first guess.</p>
<ol class="steps"><li>Do the first set with the suggested weight.</li><li><b>5 or more reps left in the tank?</b> Go up one step next set.</li><li><b>Can’t reach the bottom of the rep range</b> with clean form? Go down a step.</li><li>Just right is when the last 2 reps are hard but look exactly like the first one.</li></ol>
<p>The first 2–3 sessions are calibration, so changing the weight is normal. When unsure, go <b>lighter</b> — adding weight next time is easy, recovering from a strain isn’t.</p>
<p>Machine numbers differ between gyms, so don’t compare stacks.</p>`,
    next: ['overload', 'effort'] },
  { id: 'overload', cat: 'train', icon: 'stairs', title: 'Progressive overload in Forge', tags: 'progression double progression add weight deload plateau stall',
    body: `<p>Your body adapts to what you ask of it. To keep improving, gradually ask a little more. That’s <b>progressive overload</b>.</p>
<ul class="dots"><li><b>Reps first, then weight.</b> Keep the same weight and add reps each session. Once you hit the top of the range on every set, Forge adds the smallest real step (one pin, or the next dumbbell).</li><li><b>Your feedback counts.</b> “Too hard” keeps or lowers the weight; “too easy” nudges it up sooner.</li><li><b>Stuck?</b> After repeated tough sessions Forge drops a little to rebuild momentum.</li><li><b>Deload every 6th week:</b> about 10% lighter and a set fewer, so you recover and come back stronger.</li><li><b>Time off?</b> After 2+ weeks away you restart a bit lighter.</li></ul>
<p>While losing fat, even holding your strength steady is a win.</p>`,
    next: ['missed', 'doms'] },
  { id: 'warmup', cat: 'train', icon: 'flame', title: 'Warm-up & cool-down', tags: 'mobility stretching stretch activation cool down routine',
    body: `<p><b>Warm-up (5 min):</b> 2 minutes of easy cardio raises your heart rate and body temperature. A few mobility and activation drills then prepare the muscles you’re training today. Your first big lift also gets lighter warm-up sets (marked W).</p>
<p>Long stretch holds (a minute or more) right before lifting can make you slightly weaker for a while, so keep warm-up moves dynamic and save longer holds for afterwards.</p>
<p><b>Cool-down (3–4 min):</b> easy stretches and slow breathing. It won’t stop soreness, but it helps you calm down after training and is a good time to work on flexibility. Stretch to mild tension, never pain, and don’t bounce.</p>`,
    next: ['safety', 'doms'], cta: 'warmup' },
  { id: 'zone2', cat: 'train', icon: 'heart', title: 'Easy cardio (Zone 2)', tags: 'cardio treadmill walking bike talk test heart rate fat burn',
    body: `<p><b>Zone 2</b> is a steady, easy-to-moderate pace. You breathe faster but can still <b>talk in full sentences</b> — the “talk test”. If you can only manage a few words, slow down.</p>
<ul class="dots"><li>Burns extra energy and builds heart health without leaving you wiped out for lifting</li><li>Good options: incline walking, bike, cross-trainer, rower. Bike and cross-trainer are the kindest on knees</li><li>Forge starts you at about 20 minutes (15 if you’re just getting going) and adds 5 minutes every two weeks, up to 45</li></ul>
<p>Daily steps count too. A walk after meals is one of the easiest fat-loss habits there is.</p>`,
    next: ['fat-loss', 'habits'] },
  { id: 'home', cat: 'train', icon: 'home', title: 'Training at home', tags: 'home no equipment bodyweight no gear push-up chair wall stairs living room',
    body: `<p>No gym? Your bodyweight is enough to lose fat and get stronger — choose <b>No gear</b> in Settings and Forge builds full-body home workouts.</p>
<ul class="dots"><li><b>Make it harder without weights:</b> more reps, a slow 3-second lowering, a pause at the bottom, then the next variation (wall → counter → knee → full push-up). Forge suggests the next step when you’re ready.</li><li><b>Effort:</b> stop each set with 1–3 good reps left.</li><li><b>Handy household items:</b> a sturdy chair without wheels (against a wall), a clear wall, the bottom stair, a towel or mat. A backpack with books adds load.</li><li><b>Safety:</b> non-slip floor, trainers, clear space. Only use furniture that can’t slide or tip — if in doubt, don’t.</li><li><b>Cardio:</b> a brisk walk outside, or march in place, step jacks or shadow boxing to music.</li></ul>`,
    next: ['effort', 'zone2'] },
  { id: 'doms', cat: 'body', icon: 'bandage', title: 'Soreness vs pain', tags: 'doms sore muscles ache injury hurt pain',
    body: `<p><b>DOMS</b> (delayed onset muscle soreness) is a dull ache in the muscles you trained. It starts about 12–24 hours later, peaks at 1–3 days, then fades. It’s normal after new exercises and gets much milder within a few weeks. It is <b>not</b> a sign of a good workout.</p>
<p><b>Helps:</b> walking, easy cycling, sleep, enough protein. Training while mildly sore is fine — it often eases once you’re warm.</p>
<p><b>Not normal — stop that exercise:</b></p><ul class="dots bad"><li>Sharp, stabbing or pinching pain</li><li>Pain in a joint rather than the muscle</li><li>A “pop”, swelling or bruising</li><li>Numbness or tingling, or pain getting worse after 3 days</li></ul>
<div class="tip warn" style="margin-top:10px">Severe muscle pain with very dark (cola-coloured) urine needs urgent medical care.</div>`,
    next: ['safety', 'habits'] },
  { id: 'fat-loss', cat: 'body', icon: 'plate', title: 'Fat loss basics', tags: 'calories deficit diet nutrition lose weight tdee food',
    body: `<p>You lose fat when you eat a little less energy than you burn — a <b>calorie deficit</b> — consistently, for weeks.</p>
<ul class="dots"><li><b>Moderate beats extreme.</b> Forge aims for about 0.5–0.8% of your body weight per week. Crash diets cost muscle and energy, and the weight usually comes back.</li><li><b>Trend, not the scale.</b> Daily weight swings by 0.5–1.5 kg from water, salt and food. Weigh most mornings — Forge follows the trend.</li><li><b>Nothing is forbidden.</b> Build meals around protein and vegetables, add some carbs and fats, and watch liquid calories (sugary drinks, alcohol).</li><li>Forge never sets targets below 1,200 kcal (women) or 1,500 kcal (men).</li></ul>
<p class="small muted">If you’re pregnant, have diabetes or a history of disordered eating, check your plan with a doctor or dietitian.</p>`,
    next: ['habits', 'myths'] },
  { id: 'habits', cat: 'body', icon: 'drop', title: 'Protein, water, sleep & steps', tags: 'protein water hydration sleep steps walking recovery',
    body: `<ul class="dots"><li><b>Protein</b> protects muscle while you diet and keeps you full. Spread your target over 3–4 meals of roughly 25–40 g: chicken, fish, eggs, Greek yoghurt, cottage cheese, tofu, lentils. Protein powder is handy, not required.</li><li><b>Water:</b> about 2–3 L a day for most people, more in heat or when you sweat. Pale-yellow urine is a good sign.</li><li><b>Sleep 7–9 hours.</b> Short sleep raises hunger and makes training feel harder.</li><li><b>Steps:</b> daily walking burns more than most people expect and is easy to recover from. Build up gradually to your target.</li></ul>
<p>These four habits often matter as much as the workout itself.</p>`,
    next: ['fat-loss', 'missed'] },
  { id: 'missed', cat: 'body', icon: 'calendar', title: 'Missed a workout?', tags: 'skip missed busy holiday sick time off consistency',
    body: `<p>One missed workout changes nothing. What counts is the next few weeks.</p>
<ul class="dots"><li><b>Missed one this week?</b> Today shows it. Do it today or skip it — don’t cram two sessions into one day.</li><li><b>Can’t make today?</b> Tap “Not today?” to rest or move the workout.</li><li><b>Short on time?</b> Do the first 2–3 exercises. 20 minutes still counts.</li><li><b>Back after 2+ weeks?</b> Forge eases your weights down automatically. Strength comes back quickly.</li><li><b>Unwell?</b> Rest if you have a fever or chest symptoms. With a mild head cold, an easy session is OK if you feel up to it.</li></ul>
<p>Never “make up” for missed workouts by eating less.</p>`,
    next: ['overload', 'myths'] },
  { id: 'myths', cat: 'body', icon: 'bulb', title: 'Myths to ignore', tags: 'bulky toning spot reduce sweat supplements muscle turns fat',
    body: `<ul class="dots"><li><b>“Lifting makes you bulky.”</b> Building noticeable muscle takes years of deliberate effort and eating. Expect to look firmer.</li><li><b>“Crunches burn belly fat.”</b> You can’t choose where fat comes off. The overall deficit does that; core work makes you stronger.</li><li><b>“No pain, no gain.”</b> Soreness and exhaustion aren’t the goal; steady progress is.</li><li><b>“Only cardio burns fat.”</b> Food drives fat loss. Lifting keeps your muscle, so the weight you lose is mostly fat.</li><li><b>“Muscle turns into fat.”</b> They’re different tissues — one can’t become the other.</li><li><b>“Sweat means fat burned.”</b> Sweat is water.</li><li><b>“You need supplements.”</b> Food, sleep and consistency do the heavy lifting.</li></ul>`,
    next: ['fat-loss', 'overload'] },
];
export const ART = Object.fromEntries(ARTICLES.map(a => [a.id, a]));
const CATS = [['start', 'Getting started'], ['train', 'Training'], ['body', 'Food & recovery']];
const plain = h => h.replace(/<[^>]+>/g, ' ').replace(/&[a-z]+;/g, ' ').replace(/\s+/g, ' ').trim();
const words = a => plain(a.body).split(' ').length;
const mins = a => Math.max(1, Math.round(words(a) / 180));
const readMap = () => getState().guideRead || {};
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// ---------- views ----------
export function guideView(host, id) {
  if (id && ART[id]) return articleView(host, ART[id]);
  const rd = readMap(), nRead = ARTICLES.filter(a => rd[a.id]).length;
  host.innerHTML = `<button class="back" data-go="/library">${I.back} Library</button>
  <div class="top"><div><h1>Gym 101</h1><div class="sub">Short reads for your first months — about a minute each</div></div></div>
  <div class="card gd-hero"><div class="row">${mascotSVG(nRead >= ARTICLES.length ? 'cheer' : 'wave', { size: 64 })}<div class="grow"><b>${nRead ? (nRead >= ARTICLES.length ? 'All read — nice work!' : `${nRead} of ${ARTICLES.length} read`) : 'New to the gym? Start here.'}</b><div class="pb" style="margin-top:8px"><i style="width:${Math.round(nRead / ARTICLES.length * 100)}%"></i></div></div></div>
  ${nRead < ARTICLES.length ? (() => { const nx = ARTICLES.find(a => !rd[a.id]); return `<button class="btn sm" style="margin-top:12px;width:100%" data-go="/guide/${nx.id}">${nRead ? 'Continue' : 'Start'}: ${nx.title}</button>`; })() : ''}</div>
  <div class="search">${I.search}<input class="inp" id="gq" type="search" placeholder="Search: soreness, protein, RPE…" aria-label="Search Gym 101"></div>
  <div id="glist"></div>
  <div class="card"><h3>Warm-up & cool-down</h3><p class="small muted" style="margin-bottom:12px">Guided routines with a timer, built for your next workout.</p><div class="row"><button class="btn sm" data-act="wuStandalone">Warm-up · 5 min</button><button class="btn sm sec" data-act="cdStandalone">Cool-down · 3 min</button></div></div>
  <div class="card"><h3>Glossary</h3><p class="small muted" style="margin-bottom:10px">Terms like these are tappable (dotted underline) wherever they appear in the app.</p><div class="pill-row">${Object.entries(GLOSS).map(([k, g]) => `<button class="pill gd-term" data-act="glossary" data-k="${k}">${g.term}</button>`).join('')}</div></div>`;
  const list = $('#glist', host), q = $('#gq', host);
  const draw = () => {
    const t = q.value.trim().toLowerCase(), r = readMap();
    const hit = a => !t || (a.title + ' ' + a.tags + ' ' + plain(a.body)).toLowerCase().includes(t);
    const row = a => `<button class="gd-row ${r[a.id] ? 'read' : ''}" data-go="/guide/${a.id}"><span class="gd-ic">${GI[a.icon]}</span><span class="grow"><b>${a.title}</b><small>${mins(a)} min read${r[a.id] ? ' · read' : ''}</small></span>${r[a.id] ? `<span class="gd-ck" aria-label="read">${I.check}</span>` : '<span class="gd-chev" aria-hidden="true">›</span>'}</button>`;
    if (t) { const hits = ARTICLES.filter(hit); const gl = Object.entries(GLOSS).filter(([k, g]) => (g.term + ' ' + g.def).toLowerCase().includes(t)); list.innerHTML = (hits.length ? `<div class="card gd-list">${hits.map(row).join('')}</div>` : '') + (gl.length ? `<div class="card"><h3>Glossary</h3><div class="pill-row">${gl.map(([k, g]) => `<button class="pill gd-term" data-act="glossary" data-k="${k}">${g.term}</button>`).join('')}</div></div>` : '') || `<div class="card gd-empty">${mascotSVG('think', { size: 70 })}<p class="muted small">Nothing matches “${esc(q.value.trim())}”. Try “sore”, “protein” or “machine”.</p></div>`; return; }
    list.innerHTML = CATS.map(([c, l]) => `<div class="card gd-list"><h3>${l}</h3>${ARTICLES.filter(a => a.cat === c).map(row).join('')}</div>`).join('');
  };
  q.oninput = draw; draw();
}
function articleView(host, a) {
  const i = ARTICLES.indexOf(a), first = !readMap()[a.id];
  if (first) mutate(s => { (s.guideRead = s.guideRead || {})[a.id] = Date.now(); });
  const nxt = (a.next || []).map(id => ART[id]).filter(Boolean), r = readMap();
  const cta = a.cta === 'warmup' ? `<div class="row" style="margin:4px 0 14px"><button class="btn sm" data-act="wuStandalone">Try the warm-up</button><button class="btn sm sec" data-act="cdStandalone">Try the cool-down</button></div>` : '';
  host.innerHTML = `<button class="back" data-go="/guide">${I.back} Gym 101</button>
  <div class="gd-head"><span class="gd-ic lg">${GI[a.icon]}</span><div><div class="gd-kick">${CATS.find(c => c[0] === a.cat)[1]} · ${mins(a)} min read</div><h1>${a.title}</h1></div></div>
  <article class="card gd-body">${a.body}</article>${cta}
  ${nxt.length ? `<div class="card gd-list"><h3>Read next</h3>${nxt.map(n => `<button class="gd-row ${r[n.id] ? 'read' : ''}" data-go="/guide/${n.id}"><span class="gd-ic">${GI[n.icon]}</span><span class="grow"><b>${n.title}</b><small>${mins(n)} min read${r[n.id] ? ' · read' : ''}</small></span><span class="gd-chev" aria-hidden="true">›</span></button>`).join('')}</div>` : ''}
  <div class="row gd-pn">${i > 0 ? `<button class="btn sm sec" data-go="/guide/${ARTICLES[i - 1].id}">‹ Previous</button>` : '<span></span>'}${i < ARTICLES.length - 1 ? `<button class="btn sm sec" data-go="/guide/${ARTICLES[i + 1].id}">Next ›</button>` : `<button class="btn sm sec" data-go="/guide">All articles</button>`}</div>
  <p class="tiny" style="text-align:center;padding:10px 12px 0">General fitness guidance, not medical advice.</p>`;
}

// Small cards other screens mount (Library, Settings, Today).
export function guideLink() {
  const rd = readMap(), n = ARTICLES.filter(a => rd[a.id]).length;
  return `<button class="card gd-link" data-go="/guide"><span class="gd-ic">${GI.book}</span><span class="grow"><b>Gym 101 — beginner guide</b><small>${n ? `${n} of ${ARTICLES.length} read` : `${ARTICLES.length} one-minute reads: etiquette, form, food, soreness…`}</small></span><span class="gd-chev" aria-hidden="true">›</span></button>`;
}
export function guideNudge(s) {
  const rd = s.guideRead || {}, n = ARTICLES.filter(a => rd[a.id]).length;
  if (n >= 3 || s.dismissed?.guide101 || (s.logs || []).length >= 12) return '';
  const nx = ARTICLES.find(a => !rd[a.id]);
  return `<div class="card gd-nudge"><div class="row" style="align-items:flex-start"><span class="gd-ic">${GI.book}</span><div class="grow"><b>New to the gym?</b><p class="small muted" style="margin:2px 0 10px">One-minute reads that answer the questions beginners don’t like to ask.</p><div class="row wrap" style="gap:8px"><button class="btn sm" data-go="/guide/${nx.id}">Read: ${nx.title}</button><button class="btn sm ghost" data-act="guideHide">Hide</button></div></div></div></div>`;
}
A.guideHide = () => { mutate(s => { s.dismissed.guide101 = Date.now(); }); render(); };

// ---------- glossary ----------
// `re` is matched against visible text; each term is wrapped once per screen. `art` links to the article that explains more.
export const GLOSS = {
  rep: { term: 'Rep', re: /\b(?:reps?|REPS)\b/, def: 'One complete movement of an exercise — lowering the weight and lifting it back up counts as one rep.', art: 'sets-reps' },
  set: { term: 'Set', re: /\b(?:sets|SETS)\b/, def: 'A group of reps done back to back without resting. “3 × 10” means 3 sets of 10 reps, with a rest between sets.', art: 'sets-reps' },
  superset: { term: 'Superset', re: /\b[Ss]upersets?\b/, def: 'Two exercises paired together: one set of the first, straight into one set of the second, then rest. Same work in less time.', art: 'sets-reps' },
  rpe: { term: 'RPE', re: /\bRPE\b|\breps left in the tank\b/, def: 'Rate of Perceived Exertion: how hard a set was on a 1–10 scale. RPE 10 = not one more rep possible; RPE 8 = about 2 reps left. Beginners aim for 7–8 on most sets.', art: 'effort' },
  tempo: { term: 'Tempo', re: /\bTempo\b/, def: 'The speed of each rep, shown as three numbers in seconds: lower · pause · lift. 3-1-1 = lower for 3 s, pause 1 s, lift in 1 s.', art: 'effort' },
  deload: { term: 'Deload', re: /\b[Dd]eload\b/, def: 'A planned easier week (every 6th week in Forge): about 10% lighter and one set fewer, so joints and energy recover and you come back stronger.', art: 'overload' },
  e1rm: { term: 'e1RM', re: /\be1RM\b/, def: 'Estimated one-rep max: the most you could probably lift once, calculated from a normal set (weight × reps). It lets Forge compare sets of different weights and reps. You never need to test it.', art: 'overload' },
  plateau: { term: 'Plateau', re: /\b[Pp]lateau(?:s|ed)?\b/, def: 'When an exercise stops improving for several sessions. Common and fixable: sleep, food, a small weight reset or a deload usually get things moving again.', art: 'overload' },
  bmi: { term: 'BMI', re: /\bBMI\b/, def: 'Body Mass Index: weight (kg) ÷ height (m)². A quick screening number only — it can’t tell muscle from fat. Your trend weight and waist measurement say more.', art: 'fat-loss' },
  tdee: { term: 'TDEE', re: /\bTDEE\b/, def: 'Total Daily Energy Expenditure: an estimate of the calories you burn in a day, including movement and exercise. Eat below it to lose fat; around it to maintain.', art: 'fat-loss' },
  maintenance: { term: 'Maintenance', re: /\bmaintenance\b/i, def: 'Maintenance calories: the amount that keeps your weight stable (roughly your TDEE).', art: 'fat-loss' },
  deficit: { term: 'Calorie deficit', re: /\b(?:calorie )?deficit\b/i, def: 'Eating a little less energy than you burn, so your body uses stored fat for the difference. Moderate deficits are easier to stick to and protect muscle.', art: 'fat-loss' },
  trend: { term: 'Trend weight', re: /\b[Tt]rend(?: weight)?\b/, def: 'A smoothed average of your weigh-ins. Daily weight jumps around with water and food; the trend shows what is really happening, so Forge adjusts your plan from it.', art: 'fat-loss' },
  dietbreak: { term: 'Diet break', re: /\b[Dd]iet break\b/, def: 'A planned 1–2 weeks eating at maintenance during a long diet. It restores energy and training quality; a small water-weight bump is normal.', art: 'fat-loss' },
  zone2: { term: 'Zone 2', re: /\bZone 2\b/, def: 'Easy, steady cardio where you breathe faster but can still talk in full sentences (the “talk test”).', art: 'zone2' },
  doms: { term: 'DOMS', re: /\bDOMS\b/, def: 'Delayed onset muscle soreness: the dull ache 1–3 days after training something new. Normal and harmless; sharp or joint pain is not.', art: 'doms' },
  pr: { term: 'Personal record', re: /\bpersonal records?\b/i, def: 'Your best ever performance on an exercise — more weight or more reps than before. Forge spots them automatically.', art: 'overload' },
};
export function showTerm(k) {
  const g = GLOSS[k]; if (!g) return;
  const a = ART[g.art];
  const sh = sheet(`<div class="gl-sheet"><div class="gd-kick">Glossary</div><h2 style="margin:2px 0 8px">${g.term}</h2><p style="color:#d5dcf0;margin-bottom:14px">${g.def}</p>${a && location.hash !== '#/guide/' + a.id ? `<button class="btn sec" data-gart="${a.id}"><span class="gd-ic sm">${GI[a.icon]}</span>Read: ${a.title}</button>` : ''}<button class="btn ghost" data-gx style="margin-top:4px">Got it</button></div>`);
  sh.el.onclick = e => {
    if (e.target.closest('[data-gx]')) return sh.close();
    const b = e.target.closest('[data-gart]'); if (!b) return;
    sh.close();
    // inside a workout the overlay covers the app: open the article in a sheet instead of navigating away
    if (document.querySelector('.wk')) return setTimeout(() => articleSheet(b.dataset.gart), 260);
    go('/guide/' + b.dataset.gart);
  };
}
function articleSheet(id) {
  const a = ART[id]; if (!a) return;
  mutate(s => { (s.guideRead = s.guideRead || {})[a.id] = s.guideRead?.[a.id] || Date.now(); });
  const sh = sheet(`<div class="gl-sheet"><div class="gd-head"><span class="gd-ic lg">${GI[a.icon]}</span><div><div class="gd-kick">Gym 101 · ${mins(a)} min read</div><h2>${a.title}</h2></div></div><div class="gd-body">${a.body}</div><button class="btn" data-gx style="margin-top:14px">Back to workout</button></div>`);
  sh.el.onclick = e => { if (e.target.closest('[data-gx]')) sh.close(); };
}
A.glossary = t => showTerm(t.dataset.k);

// Wrap known terms in plain text with a tappable span. Runs on DOM mutations (debounced to one frame), so it covers
// every view, the workout overlay and sheets without editing their strings. Never touches interactive elements,
// headings, inputs, svg, timers or anything already wrapped. Each term appears at most once per screen.
const SKIP = 'button,a,input,textarea,select,option,label,svg,canvas,h1,h2,h3,h4,script,style,[data-act],[data-go],[data-w],[contenteditable],.gls,.gl-sheet,.seg,.pill,.nav,.restbar,.fig,.cue,.toast,.tour,.no-gl,.timer-big,.wu,[aria-hidden="true"]';
const SCOPE = '.view,.wk-in,.sheet';
const ORDER = Object.keys(GLOSS).sort((a, b) => GLOSS[b].term.length - GLOSS[a].term.length);
let pend = new Set(), raf = 0, obs = null;
const on = () => getState().settings?.glossary !== false;
function wrapNode(tn, root) {
  const txt = tn.nodeValue; if (!txt || txt.length < 3) return;
  const found = [];
  for (const k of ORDER) {
    const m = GLOSS[k].re.exec(txt); if (!m) continue;
    if (found.some(f => m.index < f.e && m.index + m[0].length > f.s)) continue;
    if (root.querySelector(`.gls[data-gl="${k}"]`)) continue;
    found.push({ k, s: m.index, e: m.index + m[0].length });
  }
  if (!found.length) return;
  found.sort((a, b) => a.s - b.s);
  const frag = document.createDocumentFragment(); let at = 0;
  for (const f of found) {
    if (f.s > at) frag.append(txt.slice(at, f.s));
    const sp = document.createElement('span'); sp.className = 'gls'; sp.dataset.gl = f.k; sp.tabIndex = 0; sp.setAttribute('role', 'button'); sp.setAttribute('aria-label', txt.slice(f.s, f.e) + ' — what does this mean?'); sp.textContent = txt.slice(f.s, f.e);
    frag.append(sp); at = f.e;
  }
  if (at < txt.length) frag.append(txt.slice(at));
  tn.replaceWith(frag);
}
function scan(el) {
  if (!el.isConnected) return;
  const base = el.nodeType === 3 ? el.parentElement : el; if (!base) return;
  const root = base.closest(SCOPE) || (base.matches?.(SCOPE) ? base : null) || base.querySelector?.(SCOPE); if (!root) return;
  if (base.closest(SKIP)) return;
  const nodes = [];
  if (el.nodeType === 3) nodes.push(el);
  else { const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, { acceptNode: n => n.parentElement?.closest(SKIP) || !n.parentElement?.closest(SCOPE) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT }); let n; while ((n = w.nextNode())) nodes.push(n); }
  for (const n of nodes) if (n.isConnected) wrapNode(n, n.parentElement.closest(SCOPE));
}
function flushScan() { raf = 0; if (!on()) { pend.clear(); return; } const list = [...pend]; pend.clear(); for (const n of list) try { scan(n); } catch (e) { /* never break the app over a tooltip */ } }
export function initGlossary() {
  if (obs || typeof MutationObserver === 'undefined') return;
  obs = new MutationObserver(ms => { for (const m of ms) for (const n of m.addedNodes) if (n.nodeType === 1 || n.nodeType === 3) pend.add(n); if (pend.size && !raf) raf = requestAnimationFrame(flushScan); });
  obs.observe(document.body, { childList: true, subtree: true });
  pend.add(document.body); raf = requestAnimationFrame(flushScan);
  const open = (el, e) => { e.preventDefault(); e.stopPropagation(); haptic(8); showTerm(el.dataset.gl); };
  document.addEventListener('click', e => { const g = e.target.closest?.('.gls'); if (g) open(g, e); }, true);
  document.addEventListener('keydown', e => { if ((e.key === 'Enter' || e.key === ' ') && e.target.classList?.contains('gls')) open(e.target, e); }, true);
}
// Remove all wrappers (used when the setting is switched off).
export function unwrapGlossary() { $$('.gls').forEach(s => s.replaceWith(document.createTextNode(s.textContent))); }
A.glossTog = () => { mutate(s => { s.settings.glossary = s.settings.glossary === false; }); if (!on()) unwrapGlossary(); render(); };
export function learnCard(s) {
  const gl = s.settings.glossary !== false, aw = !!s.settings.autoWarmup;
  return `<div class="card"><h3>Learn</h3>${guideLink().replace('class="card gd-link"', 'class="gd-link gd-row" style="padding-top:0;border-top:0"')}
  <div class="row sp" style="margin:8px 0 10px"><div><b>Explain terms</b><div class="tiny">Dotted words like RPE or deload open a plain-language explanation.</div></div><button class="pill ${gl ? 'on' : ''}" data-act="glossTog" aria-pressed="${gl}">${gl ? 'On' : 'Off'}</button></div>
  <div class="row sp"><div><b>Guided warm-up</b><div class="tiny">Run the 5-minute warm-up automatically before every workout.</div></div><button class="pill ${aw ? 'on' : ''}" data-act="wuAutoSet" aria-pressed="${aw}">${aw ? 'On' : 'Off'}</button></div></div>`;
}
A.wuAutoSet = () => { mutate(s => { s.settings.autoWarmup = !s.settings.autoWarmup; }); render(); };
