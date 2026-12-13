import { $, $$, toast, haptic, confetti } from './ui.js';
import { getState, mutate, replaceAll, blank } from './store.js';
import * as C from './calc.js';
import { generatePlan } from './plan.js';
import { A, go, render } from './core.js';
import { mascotSVG } from './mascot.js';

const D = { step: 0, units: 'kg', sex: 'male', age: '', height: '', feet: '', inch: '', weight: '', goal: '', useAI: false, aiKey: '', experience: 'beginner', days: 3, workDays: [0, 2, 4], workTime: '17:30', activity: 'light', equip: 'gym', injuries: [], name: '' };
const STEPS = 6;
const heightCm = () => D.units === 'lb' ? (+D.feet * 12 + +D.inch) * 2.54 : +D.height;
const wKg = v => D.units === 'lb' ? C.lbToKg(+v) : +v;

export function onboarding(host) {
  const draw = () => {
    const s = D.step; let body = '', next = 'Continue';
    if (s === 0) body = `<div style="margin:auto 0;text-align:center"><div class="mz-hero">${mascotSVG('wave', { size: 150 })}</div><h1>Welcome to Forge</h1><p class="lead">Your personal coach in your pocket. I'll build a plan around <b>your</b> body, show you exactly how to use every machine, and adapt as you progress.</p>
      <div class="card" style="text-align:left"><ul class="dots"><li>Lose weight safely first, then build muscle</li><li>Animated how-to for every exercise</li><li>Tracks sets, weights, and body trend — works offline</li></ul></div></div>`, next = "Let's go";
    if (s === 1) body = `<h1>About you</h1><p class="lead">Used only to estimate your calorie needs. Stays on this phone.</p>
      <div class="field"><label>Name (optional)</label><input class="inp" id="o-name" value="${C.esc(D.name)}" placeholder="What should I call you?"></div>
      <div class="field"><label>Units</label><div class="seg" data-seg="units"><button class="${D.units === 'kg' ? 'on' : ''}" data-v="kg">kg · cm</button><button class="${D.units === 'lb' ? 'on' : ''}" data-v="lb">lb · ft/in</button></div></div>
      <div class="field"><label>Sex (for calorie formula)</label><div class="seg" data-seg="sex"><button class="${D.sex === 'male' ? 'on' : ''}" data-v="male">Male</button><button class="${D.sex === 'female' ? 'on' : ''}" data-v="female">Female</button></div></div>
      <div class="grid2"><div class="field"><label>Age</label><input class="inp" id="o-age" type="number" inputmode="numeric" value="${D.age}" placeholder="30"></div>
      ${D.units === 'kg' ? `<div class="field"><label>Height (cm)</label><input class="inp" id="o-h" type="number" inputmode="numeric" value="${D.height}" placeholder="175"></div>` : `<div class="field"><label>Height (ft / in)</label><div class="row"><input class="inp" id="o-ft" type="number" inputmode="numeric" value="${D.feet}" placeholder="5"><input class="inp" id="o-in" type="number" inputmode="numeric" value="${D.inch}" placeholder="9"></div></div>`}</div>
      <div class="field"><label>Current weight (${C.uW(D.units)})</label><input class="inp" id="o-w" type="number" inputmode="decimal" step="0.1" value="${D.weight}" placeholder="${D.units === 'kg' ? '90' : '200'}"></div>`;
    if (s === 2) {
      const kg = wKg(D.weight), h = heightCm(), b = C.bmi(kg, h);
      if (!D.goal) { const g = Math.max(kg * 0.8, 24 * Math.pow(h / 100, 2)); D.goal = C.dispW(b > 25 ? Math.min(g, kg * .95) : kg, D.units, 1); }
      const g = wKg(D.goal), lose = kg - g, t = C.targets({ sex: D.sex, age: +D.age, heightCm: h, weightKg: kg, activity: D.activity, goalKg: g }, kg, 'cut');
      const weeks = lose > 0 ? Math.ceil(lose / (t.ratePerWeekKg * .85)) : 0;
      body = `<h1>Your goal</h1><p class="lead">Phase 1 is fat loss while keeping (and learning) muscle. Phase 2 is building muscle.</p>
      <div class="card"><div class="row sp"><div><div class="muted small">Your BMI</div><div class="big">${b.toFixed(1)}</div></div><span class="chip ${b < 25 ? 'good' : b < 30 ? 'warn' : 'bad'}">${C.bmiLabel(b)}</span></div></div>
      <div class="field"><label>Goal weight (${C.uW(D.units)})</label><input class="inp" id="o-g" type="number" inputmode="decimal" step="0.1" value="${D.goal}"></div>
      ${lose > 0 ? `<div class="tip">Losing <b>${C.dispW(lose, D.units)} ${C.uW(D.units)}</b> at a safe ~${C.dispW(t.ratePerWeekKg * .85, D.units, 1)} ${C.uW(D.units)}/week takes roughly <b>${weeks} weeks</b>. I'll adjust the pace to your real results.</div>` : `<div class="tip warn">Goal is at/above your current weight — I'll start you in the muscle-building phase.</div>`}`;
    }
    if (s === 3) body = `<h1>Your routine</h1><p class="lead">Be realistic — consistency beats intensity. You can change this later.</p>
      <div class="field"><label>Gym experience</label>
      <button class="opt ${D.experience === 'beginner' ? 'on' : ''}" data-set="experience" data-v="beginner"><b>New / returning after a long break</b><span>Start light, learn the machines, build habits</span></button>
      <button class="opt ${D.experience === 'intermediate' ? 'on' : ''}" data-set="experience" data-v="intermediate"><b>Some experience</b><span>Comfortable with basic lifts</span></button></div>
      <div class="field"><label>Which days do you want to train? <span class="muted small">pick 2–5</span></label><div class="seg wd">${['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((n, i) => `<button type="button" class="${D.workDays.includes(i) ? 'on' : ''}" data-wd="${i}">${n}</button>`).join('')}</div><p class="tiny" style="margin-top:6px">${D.workDays.length} workouts a week. Cardio days are added on other days automatically. Changeable any time.</p></div>
      <div class="field"><label>Usual workout time</label><input class="inp" id="o-wt" type="time" value="${D.workTime}"></div>
      <div class="field"><label>Daily activity outside the gym</label>${Object.entries(C.ACTIVITY_LABEL).map(([k, l]) => `<button class="opt ${D.activity === k ? 'on' : ''}" data-set="activity" data-v="${k}"><b>${l}</b></button>`).join('')}</div>`;
    if (s === 4) body = `<h1>Equipment & limits</h1><p class="lead">So I only prescribe what's safe and available.</p>
      <div class="field"><label>Where will you train?</label>
      <button class="opt ${D.equip === 'gym' ? 'on' : ''}" data-set="equip" data-v="gym"><b>Full gym</b><span>Machines, cables, dumbbells, cardio equipment</span></button>
      <button class="opt ${D.equip === 'dumbbells' ? 'on' : ''}" data-set="equip" data-v="dumbbells"><b>Home with dumbbells</b><span>Dumbbells + a bench or sturdy surface</span></button>
      <button class="opt ${D.equip === 'bodyweight' ? 'on' : ''}" data-set="equip" data-v="bodyweight"><b>Home, no equipment</b><span>Bodyweight workouts at home. Handy if you have them: a sturdy chair, a clear wall, a step or stairs, a towel or mat</span></button></div>
      <div class="field"><label>Any joint issues? (I'll avoid aggravating exercises)</label><div class="pill-row">${[['knee', 'Knees'], ['back', 'Lower back'], ['shoulder', 'Shoulders'], ['wrist', 'Wrists']].map(([k, l]) => `<button class="pill ${D.injuries.includes(k) ? 'on' : ''}" data-inj="${k}">${l}</button>`).join('')}</div></div>
      <p class="tiny">This app is not medical advice. If you have a heart condition, are pregnant, or have persistent pain, check with a doctor first.</p>`;
    if (s === 5) {
      const kg = wKg(D.weight), g = wKg(D.goal), p = prof();
      const phase = g >= kg ? 'build' : 'cut'; const t = C.targets(p, kg, phase);
      body = `<h1>${D.name ? C.esc(D.name) + ', your' : 'Your'} plan is ready</h1><p class="lead">Built from your numbers. It adapts every week from your logged results.</p>
      <div class="card hero"><span class="tag">${phase === 'cut' ? 'Phase 1 · Fat loss' : 'Phase 2 · Build muscle'}</span><h2>${D.workDays.length} workouts + cardio / week</h2><p>${phase === 'cut' ? 'Full-body strength to protect muscle, plus easy low-impact cardio.' : 'Progressive strength training in a small calorie surplus.'}</p></div>
      <div class="card"><h3>Daily targets</h3><div class="macro"><div><b>${t.kcal.toLocaleString()}</b><span>kcal</span></div><div><b>${t.protein} g</b><span>protein</span></div><div><b>${t.steps.toLocaleString()}</b><span>steps</span></div></div></div>
      <div class="tip">First 2 weeks are an "adaptation" block: light weights, 2 sets, learning form. Then it ramps up.</div>`;
      body += `<div class="card" style="margin-top:12px"><div class="row sp"><div><b>✨ Let AI build my plan <span class="chip">Optional</span></b><div class="tiny">Claude designs your week from scratch. Needs an Anthropic API key and internet. You can skip this and use the built-in plan.</div></div><button class="pill ${D.useAI ? 'on' : ''}" data-act="obAI">${D.useAI ? 'On' : 'Off'}</button></div>${D.useAI ? `<div class="field" style="margin:12px 0 0"><label>Anthropic API key</label><input class="inp" id="o-key" type="password" placeholder="sk-ant-…" value="${C.esc(D.aiKey)}" autocomplete="off"></div>` : ''}</div>`;
      next = 'Start my journey';
    }
    host.innerHTML = `<div class="ob"><div class="ob-bar"><i style="width:${(s + 1) / STEPS * 100}%"></i></div>${body}<div class="foot">${s ? '<button class="btn sec" style="width:90px" data-act="obBack">Back</button>' : ''}<button class="btn" data-act="obNext">${next}</button></div></div>`;
  };
  const prof = () => ({ name: D.name, units: D.units, sex: D.sex, age: +D.age, heightCm: Math.round(heightCm()), weightKg: wKg(D.weight), goalKg: wKg(D.goal), experience: D.experience, days: D.workDays.length, workDays: [...D.workDays], workTime: D.workTime, activity: D.activity, equip: D.equip, injuries: D.injuries, barbell: false, phase: wKg(D.goal) >= wKg(D.weight) ? 'build' : 'cut' });
  const grab = () => {
    const v = id => $(id)?.value;
    if ($('#o-name')) D.name = v('#o-name').trim();
    if ($('#o-age')) D.age = v('#o-age');
    if ($('#o-h')) D.height = v('#o-h');
    if ($('#o-ft')) { D.feet = v('#o-ft'); D.inch = v('#o-in'); }
    if ($('#o-w')) D.weight = v('#o-w');
    if ($('#o-g')) D.goal = v('#o-g');
    if ($('#o-wt')) D.workTime = v('#o-wt') || D.workTime;
    if ($('#o-key')) D.aiKey = v('#o-key').trim();
  };
  const valid = () => {
    if (D.step === 1) {
      const kg = wKg(D.weight), h = heightCm();
      if (!(+D.age >= 14 && +D.age <= 90)) return 'Enter your age (14–90)';
      if (!(h >= 120 && h <= 230)) return 'Enter a realistic height';
      if (!(kg >= 35 && kg <= 300)) return 'Enter a realistic weight';
    }
    if (D.step === 2) { const g = wKg(D.goal); if (!(g >= 35 && g <= 300)) return 'Enter a realistic goal weight'; if (C.bmi(g, heightCm()) < 18.5) return 'That goal is below a healthy BMI — please pick a higher goal'; }
    return '';
  };
  A.obNext = () => {
    grab(); const err = valid(); if (err) return toast(err);
    if (D.step < STEPS - 1) { if (D.step === 1) D.goal = ''; D.step++; draw(); window.scrollTo(0, 0); haptic(8); return; }
    if (D.useAI && !/^sk-ant-/.test(D.aiKey)) return toast('Paste a valid Anthropic API key (sk-ant-…) or turn AI off');
    const p = prof(); const today = C.dayKey();
    const plan = generatePlan(p, p.phase, today);
    replaceAll({ ...blank(), profile: p, plan, weights: [{ d: today, kg: p.weightKg }], settings: { units: D.units, sound: true, vibrate: true, reminders: { workout: { on: false, time: D.workTime }, weigh: { on: false, time: '07:30' }, water: { on: false, time: '14:00' } } } });
    const wantAI = D.useAI && D.aiKey; if (wantAI) mutate(s => { s.settings.aiKey = D.aiKey; s.settings.aiAuto = 'ask'; });
    D.step = 0; D.useAI = false; D.aiKey = '';
    if (wantAI) setTimeout(async () => { const { aiBuildFlow } = await import('./aiui.js'); aiBuildFlow({ auto: true }); }, 900);
    confetti(); haptic([30, 40, 30]); location.hash = '#/today'; render();
  };
  A.obAI = () => { grab(); D.useAI = !D.useAI; draw(); };
  A.obBack = () => { grab(); D.step = Math.max(0, D.step - 1); draw(); };
  host.onclick = e => {
    const wd = e.target.closest('[data-wd]'); if (wd) { grab(); const i = +wd.dataset.wd, a = D.workDays; if (a.includes(i)) { if (a.length > 2) D.workDays = a.filter(x => x !== i); else toast('Pick at least 2 days'); } else if (a.length < 5) D.workDays = [...a, i].sort((x, y) => x - y); else toast('Max 5 lifting days'); draw(); return; }
    const seg = e.target.closest('[data-seg] button'); if (seg) { grab(); const k = seg.parentElement.dataset.seg; let v = seg.dataset.v; if (k === 'days') v = +v;
      if (k === 'units' && v !== D.units) { if (D.weight) D.weight = C.dispW(wKg(D.weight), v); if (D.units === 'kg' && D.height) { const inch = +D.height / 2.54; D.feet = Math.floor(inch / 12); D.inch = Math.round(inch % 12); } else if (D.feet) { D.height = Math.round(heightCm()); } }
      D[k] = v; draw(); return; }
    const o = e.target.closest('[data-set]'); if (o) { grab(); D[o.dataset.set] = o.dataset.v; draw(); return; }
    const inj = e.target.closest('[data-inj]'); if (inj) { const k = inj.dataset.inj; D.injuries = D.injuries.includes(k) ? D.injuries.filter(x => x !== k) : [...D.injuries, k]; inj.classList.toggle('on'); }
  };
  draw();
}
