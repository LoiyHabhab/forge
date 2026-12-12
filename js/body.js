// Body progress: progress photos (IndexedDB, on-device only), tape measurements and a shareable progress report.
// Route: #/body[/photos|/measure|/report]. Measurements live in state.measures as {d, waist?, chest?, hips?, arm?, thigh?, neck?, bf?} (cm / %).
// bfSrc: 'hc' marks a body-fat row imported from a smart scale via Health Connect (js/health.js syncRecovery).
import { $, $$, I, toast, sheet, confirmSheet, haptic, beep } from './ui.js';
import { getState, mutate, latestWeight } from './store.js';
import * as C from './calc.js';
import { EX } from './exercises.js';
import { trendSeries } from './plan.js';
import { lineChart } from './charts.js';
import { A, go, render } from './core.js';
import { mascotSVG } from './mascot.js';
import { streak } from './views1.js';
import * as PH from './photos.js';
import * as N from './native.js';

// ---------------- measurements ----------------
export const MF = [
  ['waist', 'Waist', 'At the belly button, standing relaxed, after a normal breath out. Don\'t suck in.', 40, 250],
  ['chest', 'Chest', 'Across the nipples, arms by your sides, tape level all the way round.', 50, 250],
  ['hips', 'Hips', 'Around the widest part of your bum, feet together.', 50, 250],
  ['arm', 'Arm', 'Relaxed upper arm, halfway between shoulder and elbow. Same arm every time.', 15, 80],
  ['thigh', 'Thigh', 'Halfway between hip crease and knee, standing, weight on both feet. Same leg every time.', 25, 120],
  ['neck', 'Neck', 'Just below the Adam\'s apple, looking straight ahead. Only used for the body-fat estimate.', 20, 70],
];
const FN = Object.fromEntries(MF.map(f => [f[0], f[1]]));
const IN = 2.54;
const lenU = u => (u === 'lb' ? 'in' : 'cm');
const dispL = (cm, u, dp = 1) => (cm == null ? '–' : (+((u === 'lb' ? cm / IN : cm).toFixed(dp))).toString());
const r1 = v => Math.round(v * 10) / 10;

/** Measurements merged per day (old data may hold several {d, waist} rows for one day; later rows win). */
export function entries(s = getState()) {
  const by = {};
  (s.measures || []).forEach(m => { if (!m || !m.d) return; const o = (by[m.d] = by[m.d] || { d: m.d }); Object.entries(m).forEach(([k, v]) => { if (k !== 'd' && v != null && v !== '' && isFinite(+v)) o[k] = +v; }); });
  return Object.values(by).sort((a, b) => a.d.localeCompare(b.d));
}
/** US Navy tape estimate (cm). Rough (±3–4 %); only shown as an estimate. */
export function navyBF(m, p) {
  if (!p?.heightCm || !m?.waist || !m?.neck) return null;
  let v;
  if (p.sex === 'female') { if (!m.hips || m.waist + m.hips - m.neck <= 0) return null; v = 495 / (1.29579 - 0.35004 * Math.log10(m.waist + m.hips - m.neck) + 0.221 * Math.log10(p.heightCm)) - 450; }
  else { if (m.waist - m.neck <= 0) return null; v = 495 / (1.0324 - 0.19077 * Math.log10(m.waist - m.neck) + 0.15456 * Math.log10(p.heightCm)) - 450; }
  return isFinite(v) && v > 3 && v < 65 ? r1(v) : null;
}
const bfOf = (m, p) => (m.bf != null ? { v: m.bf, est: false } : (() => { const v = navyBF(m, p); return v == null ? null : { v, est: true }; })());
/** Per-field series [{d, v}] (bf = manual value, else Navy estimate). */
export function series(s, k) {
  const es = entries(s);
  if (k === 'bf') return es.map(m => ({ d: m.d, v: bfOf(m, s.profile)?.v })).filter(x => x.v != null);
  return es.filter(m => m[k] != null).map(m => ({ d: m.d, v: m[k] }));
}
// which direction counts as "good" for this field in this phase (-1 smaller, +1 bigger, 0 neutral)
const goodDir = (k, phase) => ({ waist: -1, hips: -1, neck: -1, bf: -1, chest: phase === 'build' ? 1 : 0, arm: phase === 'build' ? 1 : 0, thigh: 0 }[k] ?? 0);
const NOISE = 0.5; // cm: within tape error
function weightTrendAt(s, d) { const ts = trendSeries(s.weights); if (!ts.length) return null; let best = ts[0]; for (const x of ts) { if (x.d <= d) best = x; else break; } return best.trend; }

/** Start-vs-latest changes per field, plus a plain-language summary. */
export function measureChanges(s = getState()) {
  const u = s.settings.units, phase = s.plan?.phase || 'cut', out = [];
  for (const k of [...MF.map(f => f[0]), 'bf']) {
    const se = series(s, k); if (se.length < 1) continue;
    const a = se[0], b = se[se.length - 1];
    out.push({ k, name: k === 'bf' ? 'Body fat' : FN[k], start: a.v, now: b.v, from: a.d, to: b.d, n: se.length, delta: r1(b.v - a.v), good: goodDir(k, phase) });
  }
  const es = entries(s);
  const from = es[0]?.d, to = es[es.length - 1]?.d;
  const words = [];
  const unitTxt = (k, v) => (k === 'bf' ? r1(Math.abs(v)) + ' %-points' : dispL(Math.abs(v), u) + ' ' + lenU(u));
  const moved = out.filter(c => c.n > 1);
  moved.forEach(c => { const tiny = Math.abs(c.delta) < (c.k === 'bf' ? 1 : NOISE); words.push(`${c.name.toLowerCase()} ${tiny ? 'about the same' : (c.delta < 0 ? 'down ' : 'up ') + unitTxt(c.k, c.delta)}`); });
  let sentence = '', insight = '';
  if (moved.length) {
    const wks = Math.max(1, Math.round(C.diffDays(to, from) / 7));
    const w0 = weightTrendAt(s, from), w1 = weightTrendAt(s, to), dw = w0 != null && w1 != null ? w1 - w0 : null;
    const wTxt = dw == null ? '' : Math.abs(dw) < 0.3 ? ' Your weight trend is about the same.' : ` Your weight trend is ${dw < 0 ? 'down' : 'up'} ${C.dispW(Math.abs(dw), u)} ${C.uW(u)}.`;
    sentence = `Since ${C.fmtDate(from, { month: 'short', day: 'numeric' })} (${wks} week${wks > 1 ? 's' : ''}): ${words.join(', ')}.${wTxt}`;
    sentence = sentence.charAt(0).toUpperCase() + sentence.slice(1);
    const W = moved.find(c => c.k === 'waist'), AR = moved.find(c => c.k === 'arm');
    if (W && W.delta <= -1 && dw != null && Math.abs(dw) < 1) insight = 'Your waist is shrinking while the scale barely moves — that usually means fat loss with some muscle gain. Keep going.';
    else if (W && W.delta <= -1) insight = 'Less around the waist is the most useful health marker there is. This is real progress.';
    else if (AR && AR.delta >= 0.5 && (!W || W.delta <= 0.5)) insight = 'Arms are growing while your waist isn\'t — that\'s muscle, not fat.';
    else if (W && W.delta >= 2 && phase === 'cut') insight = 'Waist is up a little. First re-check the tape spot (belly button, relaxed, morning). If it holds for two check-ins, tighten food logging for two weeks.';
    else insight = 'Changes under ~0.5 cm are within tape error. Measure every 2–4 weeks, same time of day, and watch the trend.';
  }
  return { list: out, sentence, insight, from, to };
}

function measureSheet(d0) {
  const s = getState(), u = s.settings.units, p = s.profile, es = entries(s);
  const d = d0 || C.dayKey(), cur = es.find(m => m.d === d) || {}, last = [...es].reverse().find(m => m.d !== d) || {};
  const sh = sheet(`<h2 style="margin-bottom:4px">${cur.d ? 'Edit measurements' : 'Log measurements'}</h2><p class="muted small" style="margin-bottom:12px">All optional — log what you can. Tape snug, not squeezing.</p>
  <div class="field"><label>Date</label><input class="inp" id="bm-d" type="date" value="${d}" max="${C.dayKey()}"></div>
  <div class="bm-grid">${MF.map(([k, l, tip]) => `<div class="field"><label>${l} <span class="muted">(${lenU(u)})</span></label><input class="inp" data-bm="${k}" type="number" inputmode="decimal" step="0.1" value="${cur[k] != null ? dispL(cur[k], u) : ''}" placeholder="${last[k] != null ? dispL(last[k], u) : ''}"><small class="bm-tip">${tip}</small></div>`).join('')}</div>
  <div class="field"><label>Body fat % <span class="muted">(optional — from a scale or caliper)</span></label><input class="inp" data-bm="bf" type="number" inputmode="decimal" step="0.1" value="${cur.bf ?? ''}" placeholder="${last.bf ?? ''}"></div>
  <div class="tip" id="bm-est" style="margin-bottom:14px"></div>
  <button class="btn" id="bm-ok">Save</button>${cur.d ? '<button class="btn danger" id="bm-del" style="margin-top:10px">Delete this entry</button>' : ''}`);
  const read = () => { const m = {}; $$('[data-bm]', sh.el).forEach(i => { const v = parseFloat(String(i.value).replace(',', '.')); if (isFinite(v)) m[i.dataset.bm] = i.dataset.bm === 'bf' ? v : (u === 'lb' ? v * IN : v); }); return m; };
  const est = () => { const m = read(), v = navyBF(m, p); $('#bm-est', sh.el).innerHTML = v != null ? `Tape estimate: <b>≈ ${v}% body fat</b> (US Navy method, usually within ±3–4%). Use it for the trend, not as an exact number.` : `Add waist + neck${p?.sex === 'female' ? ' + hips' : ''} for a free body-fat estimate.`; };
  sh.el.addEventListener('input', est); est();
  $('#bm-ok', sh.el).onclick = () => {
    const m = read(), day = $('#bm-d', sh.el).value || d;
    for (const [k, v] of Object.entries(m)) { const f = MF.find(x => x[0] === k); const lo = f ? f[3] : 3, hi = f ? f[4] : 70; if (v < lo || v > hi) return toast(`${f ? f[1] : 'Body fat'} looks off — check the number`); }
    if (!Object.keys(m).length) return toast('Enter at least one measurement');
    if (day > C.dayKey()) return toast('That date is in the future');
    mutate(st => { const keep = (st.measures || []).filter(x => x.d !== day && x.d !== cur.d); const o = { d: day }; Object.entries(m).forEach(([k, v]) => { o[k] = r1(v); }); st.measures = [...keep, o].sort((a, b) => a.d.localeCompare(b.d)); });
    sh.close(); haptic(15); toast('Measurements saved ✓'); render();
  };
  const del = $('#bm-del', sh.el);
  if (del) del.onclick = async () => { sh.close(); if (await confirmSheet({ title: 'Delete measurements?', body: `Remove everything logged on ${C.fmtDate(cur.d)}.`, ok: 'Delete', danger: true })) { mutate(st => { st.measures = (st.measures || []).filter(x => x.d !== cur.d); }); render(); } };
}
A.bmLog = t => measureSheet(t?.dataset?.d);
export const openMeasureSheet = measureSheet;

function chg(c, u) {
  const tiny = Math.abs(c.delta) < (c.k === 'bf' ? 1 : NOISE);
  const col = tiny || !c.good ? 'var(--tx2)' : Math.sign(c.delta) === c.good ? 'var(--good)' : 'var(--warn)';
  const v = c.k === 'bf' ? r1(c.delta) : +dispL(c.delta, u);
  return `<b style="color:${col}">${c.n < 2 ? '—' : (v > 0 ? '+' : v < 0 ? '−' : '±') + Math.abs(v)}</b>`;
}
function measureTab(host, s) {
  const u = s.settings.units, es = entries(s), ch = measureChanges(s);
  const have = ch.list.map(c => c.k);
  let k = sessionStorage.getItem('bmK'); if (!have.includes(k)) k = have.includes('waist') ? 'waist' : have[0];
  if (!es.length) {
    host.innerHTML = `<div class="card bm-empty"><div class="mz-hero">${mascotSVG('think', { size: 96 })}</div><h2>Measure what the scale misses</h2><p class="muted small">Muscle weighs something, water comes and goes — but a shrinking waist doesn't lie. Log your tape measurements every 2–4 weeks, first thing in the morning.</p><button class="btn" data-act="bmLog" style="margin-top:14px">${I.plus} Log first measurements</button></div>${howTo()}`;
    return;
  }
  const se = k ? series(s, k) : [];
  const pts = se.map(x => ({ d: x.d, y: k === 'bf' ? x.v : +dispL(x.v, u) }));
  host.innerHTML = `${ch.sentence ? `<div class="card bm-words"><div class="row" style="align-items:flex-start">${mascotSVG(ch.insight.startsWith('Waist is up') ? 'think' : 'cheer', { size: 64 })}<div class="grow"><p>${C.esc(ch.sentence)}</p><p class="tiny" style="margin-top:6px;color:var(--tx2)">${C.esc(ch.insight)}</p></div></div></div>` : `<div class="tip" style="margin-bottom:14px">First entry saved. Measure again in 2–4 weeks to see what changed.</div>`}
  <div class="card"><h3>Start vs now <a data-act="bmLog">+ Log</a></h3><table class="bm-tab"><thead><tr><th></th><th>Start</th><th>Now</th><th>Change</th></tr></thead><tbody>${ch.list.map(c => `<tr class="${c.k === k ? 'on' : ''}" data-bmk="${c.k}"><td>${c.name}${c.k === 'bf' && !entries(s).some(m => m.bf != null) ? ' <span class="tiny">est.</span>' : ''}</td><td>${c.k === 'bf' ? c.start + '%' : dispL(c.start, u)}</td><td>${c.k === 'bf' ? c.now + '%' : dispL(c.now, u)}</td><td>${chg(c, u)}</td></tr>`).join('')}</tbody></table><p class="tiny" style="margin-top:8px">${lenU(u)} · tap a row to chart it · green = moving the right way for your ${s.plan.phase === 'build' ? 'muscle-building' : 'fat-loss'} phase</p></div>
  ${k ? `<div class="card"><h3>${k === 'bf' ? 'Body fat %' : FN[k]} <span class="muted small">${se.length} entr${se.length === 1 ? 'y' : 'ies'}</span></h3>${have.length > 1 ? `<div class="pill-row bm-pills">${have.map(x => `<button class="pill ${x === k ? 'on' : ''}" data-bmk="${x}">${x === 'bf' ? 'Body fat' : FN[x]}</button>`).join('')}</div>` : ''}${pts.length > 1 ? lineChart({ pts, fmt: v => v.toFixed(k === 'arm' || k === 'neck' || k === 'bf' ? 1 : 0), unit: k === 'bf' ? '%' : ' ' + lenU(u), h: 160 }) : `<p class="muted small" style="padding:18px 0">One entry so far (${k === 'bf' ? se[0].v + '%' : dispL(se[0].v, u) + ' ' + lenU(u)}). The chart appears after your next check-in.</p>`}</div>` : ''}
  <div class="card"><h3>History</h3>${[...es].reverse().map(m => `<button class="ex-row" data-act="bmLog" data-d="${m.d}"><div class="grow"><b>${C.fmtDate(m.d, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })}</b><span>${MF.filter(f => m[f[0]] != null).map(f => `${f[1]} ${dispL(m[f[0]], u)}`).join(' · ')}${bfOf(m, s.profile) ? ` · BF ${bfOf(m, s.profile).v}%${bfOf(m, s.profile).est ? ' est.' : (s.measures || []).some(x => x.d === m.d && x.bfSrc === 'hc' && x.bf === m.bf) ? ' (from scale)' : ''}` : ''}</span></div><span class="muted small">Edit</span></button>`).join('')}</div>
  ${howTo()}`;
  host.onclick = e => { const b = e.target.closest('[data-bmk]'); if (b) { sessionStorage.setItem('bmK', b.dataset.bmk); measureTab(host, getState()); } };
}
const howTo = () => `<details class="card bm-how"><summary><h3 style="margin:0">How to measure <span class="muted small">tap</span></h3></summary><ul class="dots" style="margin-top:10px">${MF.map(f => `<li><b>${f[1]}:</b> ${f[2]}</li>`).join('')}<li>Same time of day (morning, before eating), same tape, skin not clothes.</li><li>Measure twice and use the average if they differ.</li></ul></details>`;

// ---------------- photos ----------------
// pose-guide silhouettes (viewBox 300×400): closed outlines smoothed through key points
const smooth = pts => { const n = pts.length, m = i => { const a = pts[i % n], b = pts[(i + 1) % n]; return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; }; let d = `M${m(0)}`; for (let i = 1; i <= n; i++) d += `Q${pts[i % n]} ${m(i)}`; return d + 'Z'; };
const HALF = [[12, 84], [13, 98], [40, 106], [58, 116], [64, 140], [68, 180], [72, 222], [76, 262], [78, 282], [70, 293], [62, 282], [58, 258], [52, 220], [47, 182], [43, 152], [40, 174], [36, 200], [42, 232], [44, 258], [42, 300], [38, 340], [34, 376], [38, 392], [14, 392], [12, 376], [12, 340], [9, 300], [0, 272]];
const FRONT = [...HALF.map(([x, y]) => [150 + x, y]), ...HALF.slice(0, -1).reverse().map(([x, y]) => [150 - x, y])];
const SIDE = [[142, 84], [138, 104], [128, 118], [122, 140], [122, 165], [126, 190], [128, 212], [126, 236], [128, 262], [132, 300], [134, 334], [134, 366], [128, 384], [110, 392], [160, 392], [160, 378], [162, 346], [165, 316], [160, 296], [167, 268], [173, 244], [170, 222], [162, 200], [166, 170], [170, 140], [168, 116], [160, 100], [160, 84]];
const OUTLINE = { front: smooth(FRONT), side: smooth(SIDE), back: smooth(FRONT) };
const HEAD = { front: '<ellipse cx="150" cy="52" rx="25" ry="32"/>', back: '<ellipse cx="150" cy="52" rx="25" ry="32"/>', side: '<ellipse cx="150" cy="52" rx="27" ry="32"/>' };
export const ghostSVG = pose => `<svg class="ph-ghost-svg" viewBox="0 0 300 400" preserveAspectRatio="xMidYMid meet" aria-hidden="true"><g fill="rgba(182,255,60,.07)" stroke="#b6ff3c" stroke-width="2.4" stroke-dasharray="8 6" stroke-linejoin="round">${HEAD[pose] || HEAD.front}<path d="${OUTLINE[pose] || OUTLINE.front}"/></g>${pose === 'side' ? '<path d="M150 112c8 34 10 66 6 110" fill="none" stroke="#b6ff3c" stroke-width="2.4" stroke-dasharray="8 6" stroke-linecap="round"/>' : ''}<line x1="150" y1="8" x2="150" y2="398" stroke="rgba(255,255,255,.18)" stroke-dasharray="3 6"/></svg>`;
const POSE_TIP = { front: 'Face the camera, feet hip-width, arms slightly away from your sides, relaxed (no flexing).', side: 'Turn 90° (same side every time), arms relaxed by your sides, stand tall.', back: 'Back to the camera, feet hip-width, arms slightly away from your sides.' };
const PN = Object.fromEntries(PH.POSES);
let pool = PH.urlPool();
let cmpState = { pose: null, a: null, b: null, mode: 'slider', x: 50 };

async function photosTab(host, s) {
  pool.free();
  let ps = [];
  try { ps = await PH.list(); } catch (e) { host.innerHTML = `<div class="tip warn">Photo storage isn't available in this browser (private mode?). Photos need IndexedDB.</div>`; return; }
  if (!host.isConnected) return;
  const u = s.settings.units;
  const dates = [...new Set(ps.map(p => p.d))].sort().reverse();
  const byPose = Object.fromEntries(PH.POSES.map(([k]) => [k, ps.filter(p => p.pose === k)]));
  const comparable = PH.POSES.filter(([k]) => new Set(byPose[k].map(p => p.d)).size >= 2).map(([k]) => k);
  const privacy = `<div class="ph-priv">${lockI}<div><b>Private to this phone.</b> Photos are never uploaded, never sent to the AI coach and not part of the backup file. <a data-act="phHelp">More</a></div></div>`;
  if (!ps.length) {
    host.innerHTML = `${privacy}<div class="card bm-empty"><div class="mz-hero">${mascotSVG('wave', { size: 96 })}</div><h2>Your starting line</h2><p class="muted small">Photos show changes the scale and mirror hide. Take front, side and back today — in 8 weeks you'll be glad you did.</p><button class="btn" data-act="phCapture" style="margin-top:14px">${camI} Take progress photos</button>
    <ul class="dots" style="margin-top:14px;text-align:left"><li>Same spot, same light, same time (morning is best).</li><li>Fitted clothes or underwear so the shape shows.</li><li>Phone at chest height, ~2 m away — the pose guide helps you line up.</li><li>Every 2–4 weeks is plenty.</li></ul></div>`;
    return;
  }
  if (!comparable.includes(cmpState.pose)) cmpState.pose = comparable[0] || null;
  let cmp = '';
  if (cmpState.pose) {
    const list = byPose[cmpState.pose], ds = [...new Set(list.map(p => p.d))].sort();
    if (!ds.includes(cmpState.a)) cmpState.a = ds[0];
    if (!ds.includes(cmpState.b) || cmpState.b === cmpState.a) cmpState.b = ds[ds.length - 1] === cmpState.a ? ds[ds.length - 2] : ds[ds.length - 1];
    if (cmpState.a > cmpState.b) [cmpState.a, cmpState.b] = [cmpState.b, cmpState.a];
    const pa = list.find(p => p.d === cmpState.a), pb = list.find(p => p.d === cmpState.b);
    const [fa, fb] = await Promise.all([PH.get(pa.id), PH.get(pb.id)]);
    if (!host.isConnected) return;
    const ua = pool.url(fa.blob), ub = pool.url(fb.blob);
    const days = C.diffDays(cmpState.b, cmpState.a);
    const w0 = weightTrendAt(s, cmpState.a), w1 = weightTrendAt(s, cmpState.b);
    const waistAt = d => { const se = series(s, 'waist'); let v = null; se.forEach(x => { if (x.d <= d) v = x.v; }); return v; };
    const wa = waistAt(cmpState.a), wb = waistAt(cmpState.b);
    const facts = [`${days} days apart`]; if (w0 != null && w1 != null && Math.abs(w1 - w0) >= 0.1) facts.push(`weight ${w1 < w0 ? '−' : '+'}${C.dispW(Math.abs(w1 - w0), u)} ${C.uW(u)}`); if (wa != null && wb != null && wa !== wb) facts.push(`waist ${wb < wa ? '−' : '+'}${dispL(Math.abs(wb - wa), u)} ${lenU(u)}`);
    const opt = (sel) => ds.map(d => `<option value="${d}" ${d === sel ? 'selected' : ''}>${C.fmtDate(d, { month: 'short', day: 'numeric', year: 'numeric' })}</option>`).join('');
    cmp = `<div class="card"><h3>Before / after <span class="seg ph-mode">${[['slider', 'Slider'], ['side', 'Side by side']].map(([k, l]) => `<button class="${cmpState.mode === k ? 'on' : ''}" data-cmode="${k}">${l}</button>`).join('')}</span></h3>
    <div class="pill-row" style="margin-bottom:10px">${comparable.map(k => `<button class="pill ${k === cmpState.pose ? 'on' : ''}" data-cpose="${k}">${PN[k]}</button>`).join('')}</div>
    <div class="grid2" style="margin-bottom:10px"><select class="inp ph-sel" data-cdate="a" aria-label="Before date">${opt(cmpState.a)}</select><select class="inp ph-sel" data-cdate="b" aria-label="After date">${opt(cmpState.b)}</select></div>
    ${cmpState.mode === 'slider' ? `<div class="cmp" id="cmp" role="slider" tabindex="0" aria-label="Before and after comparison" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${cmpState.x}" style="--x:${cmpState.x}%"><img class="cmp-img" src="${ub}" alt="After, ${cmpState.b}" draggable="false"><div class="cmp-b"><img class="cmp-img" src="${ua}" alt="Before, ${cmpState.a}" draggable="false"></div><div class="cmp-h"><span>${dragI}</span></div><span class="cmp-l l">Before</span><span class="cmp-l r">After</span></div>`
      : `<div class="cmp-side"><figure><img src="${ua}" alt="Before"><figcaption>Before · ${C.fmtDate(cmpState.a)}</figcaption></figure><figure><img src="${ub}" alt="After"><figcaption>After · ${C.fmtDate(cmpState.b)}</figcaption></figure></div>`}
    <p class="small muted" style="margin-top:10px;text-align:center">${facts.join(' · ')}</p></div>`;
  } else cmp = `<div class="tip" style="margin-bottom:14px">Take the same pose again on another day to unlock the before/after slider.</div>`;
  const week = d => { const st = s.plan?.start; return st && d >= st ? 'Week ' + (Math.floor(C.diffDays(d, st) / 7) + 1) : ''; };
  const tl = dates.map(d => `<div class="ph-day"><div class="row sp"><b>${C.fmtDate(d, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })}</b><span class="tiny">${week(d)}</span></div><div class="ph-row">${PH.POSES.map(([k, l]) => { const p = ps.find(x => x.d === d && x.pose === k); return p ? `<button class="ph-th" data-act="phView" data-id="${p.id}" aria-label="${l} photo, ${d}"><img src="${pool.url(p.thumb)}" alt="" loading="lazy"><span>${l}</span></button>` : `<button class="ph-th empty" data-act="phCapture" data-d="${d}" data-pose="${k}" aria-label="Add ${l} photo for ${d}">${I.plus}<span>${l}</span></button>`; }).join('')}</div></div>`).join('');
  host.innerHTML = `${privacy}<button class="btn" data-act="phCapture" style="margin-bottom:14px">${camI} Take progress photos</button>${cmp}
  <div class="card"><h3>Timeline <span class="muted small">${ps.length} photo${ps.length > 1 ? 's' : ''}</span></h3>${tl}</div>
  <div class="card"><h3>Your photos</h3><p class="small muted" style="margin-bottom:10px">Backups don't include photos (they'd make the file huge and spread private pictures). To keep copies, save them to your phone:</p><button class="btn sec" data-act="phExport" style="margin-bottom:10px">Save copies of all photos</button><button class="btn danger" data-act="phWipe">Delete all photos</button><p class="tiny" id="ph-store" style="margin-top:8px"></p></div>`;
  PH.storageEstimate().then(e => { const el = $('#ph-store', host); if (el && e?.usage != null) el.textContent = `App storage used: ${(e.usage / 1048576).toFixed(1)} MB${e.quota ? ' of ' + Math.round(e.quota / 1048576).toLocaleString() + ' MB available' : ''}.`; });
  wireCompare(host, s);
}
function wireCompare(host, s) {
  host.onchange = e => { const sd = e.target.closest('[data-cdate]'); if (sd) { cmpState[sd.dataset.cdate] = sd.value; if (cmpState.a === cmpState.b) toast('Pick two different dates'); photosTab(host, getState()); } };
  host.onclick = e => {
    const m = e.target.closest('[data-cmode]'); if (m) { cmpState.mode = m.dataset.cmode; photosTab(host, getState()); return; }
    const p = e.target.closest('[data-cpose]'); if (p) { cmpState.pose = p.dataset.cpose; cmpState.a = cmpState.b = null; photosTab(host, getState()); }
  };
  const el = $('#cmp', host); if (!el) return;
  const set = x => { cmpState.x = Math.max(0, Math.min(100, x)); el.style.setProperty('--x', cmpState.x + '%'); el.setAttribute('aria-valuenow', Math.round(cmpState.x)); };
  const at = ev => { const r = el.getBoundingClientRect(); set((ev.clientX - r.left) / r.width * 100); };
  let drag = false;
  el.addEventListener('pointerdown', ev => { drag = true; el.setPointerCapture?.(ev.pointerId); el.classList.add('drag'); at(ev); });
  el.addEventListener('pointermove', ev => { if (drag) at(ev); });
  const up = () => { drag = false; el.classList.remove('drag'); };
  el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
  el.addEventListener('keydown', ev => { if (ev.key === 'ArrowLeft') { set(cmpState.x - 5); ev.preventDefault(); } if (ev.key === 'ArrowRight') { set(cmpState.x + 5); ev.preventDefault(); } });
}
const lockI = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="10" width="16" height="11" rx="3"/><path d="M8 10V7a4 4 0 018 0v3"/></svg>';
const camI = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8h3l2-3h6l2 3h3a1 1 0 011 1v10a1 1 0 01-1 1H4a1 1 0 01-1-1V9a1 1 0 011-1z"/><circle cx="12" cy="13.5" r="3.6"/></svg>';
const galI = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="9" cy="10" r="2"/><path d="M21 16l-5-5-9 9"/></svg>';
const dragI = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6l-6 6 6 6M15 6l6 6-6 6"/></svg>';

A.phHelp = () => sheet(`<h2 style="margin-bottom:10px">Photo privacy</h2><ul class="dots"><li>Photos are shrunk to about 900 px and stored inside this app on this phone only (IndexedDB).</li><li>They are <b>not</b> in the JSON backup, the AI-assistant export or anything sent to the AI coach.</li><li>Nothing leaves the phone unless <i>you</i> tap Save or Share.</li><li>Uninstalling the app or clearing its data deletes them — use “Save copies of all photos” first if you want to keep them.</li><li>“Erase everything” in Settings also deletes all photos.</li></ul>`);

/** Capture sheet: date + three pose slots, each filled from the guided camera, the phone camera or the gallery. */
async function captureSheet(d0, pose0) {
  const s = getState();
  let day = d0 || C.dayKey(), sel = pose0 || 'front', sp = PH.urlPool();
  const sh = sheet(`<h2 style="margin-bottom:4px">Progress photos</h2><p class="muted small" style="margin-bottom:12px">Pick a pose, then shoot. Same spot &amp; light each time.</p>
  <div class="field"><label>Date</label><input class="inp" id="pc-d" type="date" value="${day}" max="${C.dayKey()}"></div>
  <div class="ph-slots" id="pc-slots"></div>
  <p class="small muted" id="pc-tip" style="margin:10px 0 12px;min-height:38px"></p>
  <button class="btn" id="pc-guide">${camI} Shoot with pose guide</button>
  <div class="row" style="margin-top:10px"><label class="btn sec sm grow" style="width:auto">${camI} Phone camera<input type="file" accept="image/*" capture="environment" id="pc-cam" hidden></label><label class="btn sec sm grow" style="width:auto">${galI} From gallery<input type="file" accept="image/*" id="pc-gal" hidden></label></div>
  <p class="tiny" style="margin-top:10px">${lockI.replace('<svg', '<svg width="12" height="12" style="vertical-align:-2px"')} Stays on this phone. Re-taking a pose replaces that day's photo.</p>
  <button class="btn ghost" id="pc-done" style="margin-top:6px">Done</button>`, { onClose: () => { sp.free(); render(); } });
  const el = sh.el;
  const draw = async () => {
    sp.free();
    const ps = (await PH.list()).filter(p => p.d === day);
    $('#pc-slots', el).innerHTML = PH.POSES.map(([k, l]) => { const p = ps.find(x => x.pose === k); return `<button class="ph-slot ${k === sel ? 'on' : ''} ${p ? 'has' : ''}" data-slot="${k}">${p ? `<img src="${sp.url(p.thumb)}" alt="">` : ghostSVG(k)}<span>${p ? '✓ ' : ''}${l}</span></button>`; }).join('');
    $('#pc-tip', el).textContent = POSE_TIP[sel];
  };
  const nextEmpty = async () => { const ps = (await PH.list()).filter(p => p.d === day); const e = PH.POSES.map(x => x[0]).find(k => !ps.some(p => p.pose === k)); if (e) sel = e; };
  const saveFile = async f => {
    if (!f) return;
    if (f.type && !/^image\//.test(f.type)) return toast('That file is not an image');
    try { const r = await PH.process(f); await PH.put({ d: day, pose: sel, ...r }); haptic(15); toast(PN[sel] + ' photo saved ✓'); await nextEmpty(); draw(); }
    catch (e) { console.warn(e); toast(e?.name === 'QuotaExceededError' ? 'Phone storage is full' : 'Could not read that photo'); }
  };
  $('#pc-d', el).onchange = e => { if (e.target.value && e.target.value <= C.dayKey()) { day = e.target.value; draw(); } };
  $('#pc-slots', el).onclick = e => { const b = e.target.closest('[data-slot]'); if (b) { sel = b.dataset.slot; draw(); } };
  $('#pc-cam', el).onchange = e => { saveFile(e.target.files[0]); e.target.value = ''; };
  $('#pc-gal', el).onchange = e => { saveFile(e.target.files[0]); e.target.value = ''; };
  $('#pc-guide', el).onclick = () => guideCam({ day, pose: sel, onSaved: async () => { await nextEmpty(); draw(); } });
  $('#pc-done', el).onclick = () => sh.close();
  draw();
}
A.phCapture = t => captureSheet(t?.dataset?.d, t?.dataset?.pose);

/** Full-screen in-app camera with a ghost overlay (last photo of this pose, or a body outline) and a self-timer. */
async function guideCam({ day, pose, onSaved }) {
  if (!navigator.mediaDevices?.getUserMedia) { toast('Live camera not available here — use Phone camera instead'); return; }
  const prevBack = window.__forgeBack;
  const prev = (await PH.list()).filter(p => p.pose === pose && p.d < day).pop() || (await PH.list()).filter(p => p.pose === pose && p.d !== day).pop();
  const cp = PH.urlPool();
  let ghostUrl = null; if (prev) { const full = await PH.get(prev.id); if (full) ghostUrl = cp.url(full.blob); }
  let facing = sessionStorage.getItem('phFacing') || 'user', timer = +(sessionStorage.getItem('phTimer') ?? 10), ghost = ghostUrl ? 'photo' : 'outline', stream = null, tick = null, shot = null;
  const ov = document.createElement('div'); ov.className = 'camx'; ov.setAttribute('role', 'dialog'); ov.setAttribute('aria-label', 'Camera');
  ov.innerHTML = `<div class="camx-top"><button class="iconbtn" data-c="close" aria-label="Close">${I.close}</button><div class="grow" style="text-align:center"><b>${PN[pose]}</b><div class="tiny">${C.fmtDate(day)}</div></div><button class="iconbtn" data-c="flip" aria-label="Switch camera">${I.swap}</button></div>
  <div class="camx-stage"><video playsinline muted autoplay></video><img class="camx-ghost" alt="" hidden><div class="camx-outline">${ghostSVG(pose)}</div><img class="camx-shot" alt="Captured photo" hidden><div class="camx-count" hidden></div><div class="camx-msg" hidden></div></div>
  <p class="camx-tip small">${POSE_TIP[pose]}</p>
  <div class="camx-bar" data-mode="live"><div class="camx-opts"><div class="seg camx-seg" data-g>${[['photo', 'Last photo'], ['outline', 'Outline'], ['off', 'Off']].map(([k, l]) => `<button data-gv="${k}" ${k === 'photo' && !ghostUrl ? 'disabled' : ''}>${l}</button>`).join('')}</div><div class="seg camx-seg" data-t>${[[0, 'No timer'], [3, '3 s'], [10, '10 s']].map(([v, l]) => `<button data-tv="${v}">${l}</button>`).join('')}</div></div>
  <button class="camx-shutter" data-c="shoot" aria-label="Take photo"><i></i></button></div>
  <div class="camx-bar" data-mode="review" hidden><button class="btn sec" data-c="retake">Retake</button><button class="btn" data-c="use">Use photo</button></div>`;
  document.body.appendChild(ov);
  const v = $('video', ov), gi = $('.camx-ghost', ov), ol = $('.camx-outline', ov), cnt = $('.camx-count', ov), msg = $('.camx-msg', ov), shotImg = $('.camx-shot', ov);
  if (ghostUrl) gi.src = ghostUrl;
  const paint = () => {
    gi.hidden = ghost !== 'photo'; ol.hidden = ghost !== 'outline';
    $$('[data-gv]', ov).forEach(b => b.classList.toggle('on', b.dataset.gv === ghost));
    $$('[data-tv]', ov).forEach(b => b.classList.toggle('on', +b.dataset.tv === timer));
    v.classList.toggle('mirror', facing === 'user');
  };
  const stop = () => { stream?.getTracks().forEach(t => t.stop()); stream = null; };
  const start = async () => {
    stop(); msg.hidden = true;
    try { stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: facing, width: { ideal: 1920 }, height: { ideal: 1920 } }, audio: false }); v.srcObject = stream; await v.play().catch(() => {}); }
    catch (e) { msg.hidden = false; msg.innerHTML = `<b>Camera not available</b><br><span class="small">${e?.name === 'NotAllowedError' ? 'Camera permission was denied. Allow it in your phone settings, or close this and use “Phone camera”.' : 'No camera found. Close this and use “Phone camera” or “From gallery”.'}</span>`; }
    paint();
  };
  const close = () => { clearInterval(tick); stop(); cp.free(); if (shot?.url) URL.revokeObjectURL(shot.url); ov.remove(); window.__forgeBack = prevBack; };
  window.__forgeBack = () => { close(); return 'handled'; };
  const capture = async () => {
    if (!stream || !v.videoWidth) return toast('Camera is not ready yet');
    // crop the live frame to exactly what the 3:4 stage shows (object-fit: cover)
    const vw = v.videoWidth, vh = v.videoHeight, ar = 3 / 4; let cw = vw, ch = vh; if (vw / vh > ar) cw = vh * ar; else ch = vw / ar;
    const c = document.createElement('canvas'); c.width = Math.round(cw); c.height = Math.round(ch); const g = c.getContext('2d');
    if (facing === 'user') { g.translate(c.width, 0); g.scale(-1, 1); }
    g.drawImage(v, (vw - cw) / 2, (vh - ch) / 2, cw, ch, 0, 0, c.width, c.height);
    beep(1320, .08); haptic(30);
    const r = await PH.process(c);
    shot = { ...r, url: URL.createObjectURL(r.blob) }; shotImg.src = shot.url; shotImg.hidden = false;
    $('[data-mode=live]', ov).hidden = true; $('[data-mode=review]', ov).hidden = false;
  };
  ov.onclick = async e => {
    const gv = e.target.closest('[data-gv]'); if (gv && !gv.disabled) { ghost = gv.dataset.gv; paint(); return; }
    const tv = e.target.closest('[data-tv]'); if (tv) { timer = +tv.dataset.tv; sessionStorage.setItem('phTimer', timer); paint(); return; }
    const b = e.target.closest('[data-c]'); if (!b) return;
    const c = b.dataset.c;
    if (c === 'close') close();
    else if (c === 'flip') { facing = facing === 'user' ? 'environment' : 'user'; sessionStorage.setItem('phFacing', facing); start(); }
    else if (c === 'shoot') {
      if (tick) { clearInterval(tick); tick = null; cnt.hidden = true; return; } // tap again cancels the countdown
      if (!timer) return capture();
      let n = timer; cnt.hidden = false; cnt.textContent = n; beep(880, .06);
      tick = setInterval(() => { n--; if (n <= 0) { clearInterval(tick); tick = null; cnt.hidden = true; capture(); } else { cnt.textContent = n; beep(n <= 3 ? 990 : 880, .06); } }, 1000);
    } else if (c === 'retake') { URL.revokeObjectURL(shot.url); shot = null; shotImg.hidden = true; $('[data-mode=live]', ov).hidden = false; $('[data-mode=review]', ov).hidden = true; }
    else if (c === 'use') { try { await PH.put({ d: day, pose, blob: shot.blob, thumb: shot.thumb, w: shot.w, h: shot.h }); toast(PN[pose] + ' photo saved ✓'); close(); onSaved?.(); } catch (err) { toast('Could not save the photo'); } }
  };
  start();
}

A.phView = async t => {
  const rec = await PH.get(t.dataset.id); if (!rec) return;
  const vp = PH.urlPool(), url = vp.url(rec.blob);
  const sh = sheet(`<div class="row sp" style="margin-bottom:10px"><div><h2>${PN[rec.pose]}</h2><div class="muted small">${C.fmtDate(rec.d, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })}</div></div><span class="chip">${rec.w}×${rec.h}</span></div>
  <img class="ph-full" src="${url}" alt="${PN[rec.pose]} progress photo">
  <div class="field" style="margin-top:12px"><label>Move to another date</label><input class="inp" id="pv-d" type="date" value="${rec.d}" max="${C.dayKey()}"></div>
  <div class="row"><button class="btn sec" id="pv-save">Save copy</button><button class="btn danger" id="pv-del">Delete</button></div>`, { onClose: () => vp.free() });
  $('#pv-d', sh.el).onchange = async e => { const d = e.target.value; if (!d || d > C.dayKey()) return; await PH.setDate(rec.id, d); toast('Moved to ' + C.fmtDate(d)); sh.close(); render(); };
  $('#pv-save', sh.el).onclick = async () => { const r = await saveBlob(rec.blob, `forge-photo-${rec.d}-${rec.pose}.jpg`); toast(r.ok ? (r.path ? 'Saved to ' + r.path : 'Saved') : 'Could not save'); };
  $('#pv-del', sh.el).onclick = async () => { sh.close(); if (await confirmSheet({ title: 'Delete this photo?', body: 'It is removed from this phone for good.', ok: 'Delete', danger: true })) { await PH.remove(rec.id); toast('Photo deleted'); render(); } };
};
A.phExport = async () => {
  const ps = await PH.list(); if (!ps.length) return;
  if (!(await confirmSheet({ title: `Save ${ps.length} photo${ps.length > 1 ? 's' : ''}?`, body: N.hasNative() ? 'Each photo is saved as a JPEG in your Downloads folder. They are then visible to other apps that can read Downloads.' : 'Your browser downloads each photo as a separate JPEG file (it may ask to allow multiple downloads).', ok: 'Save' }))) return;
  let ok = 0;
  for (const p of ps) { const rec = await PH.get(p.id); const r = await saveBlob(rec.blob, `forge-photo-${p.d}-${p.pose}.jpg`); if (r.ok) ok++; await new Promise(res => setTimeout(res, 250)); }
  toast(ok === ps.length ? `Saved ${ok} photos ✓` : `Saved ${ok} of ${ps.length}`);
};
A.phWipe = async () => { if (await confirmSheet({ title: 'Delete all photos?', body: 'Every progress photo is removed from this phone. This cannot be undone.', ok: 'Delete all', danger: true })) { await PH.clearAll(); toast('All photos deleted'); render(); } };

// ---------- save / share binary files ----------
async function saveBlob(blob, name) {
  if (N.hasNative()) return N.saveBinary(await PH.blobToB64(blob), name, blob.type || 'image/jpeg');
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); return { ok: true };
}
async function shareBlob(blob, name, title) {
  if (N.hasNative()) { const r = await N.shareBinary(await PH.blobToB64(blob), name, blob.type); if (r.ok) return r; }
  try { const f = new File([blob], name, { type: blob.type }); if (navigator.canShare?.({ files: [f] })) { await navigator.share({ files: [f], title }); return { ok: true, shared: true }; } } catch (e) { if (e?.name === 'AbortError') return { ok: false, cancelled: true }; }
  return { ...(await saveBlob(blob, name)), downloaded: true };
}

// ---------------- progress report ----------------
const BIG = ['squat', 'hinge', 'hpush', 'vpush', 'hpull', 'vpull', 'lunge'];
export function reportData(s = getState(), period = 'all') {
  const today = C.dayKey(), u = s.settings.units;
  const firstAny = [s.weights[0]?.d, s.logs[0]?.d, s.plan?.start, entries(s)[0]?.d].filter(Boolean).sort()[0] || today;
  const from = period === 'all' ? firstAny : [C.addDays(today, -(+period) + 1), firstAny].sort().pop();
  const days = C.diffDays(today, from) + 1;
  const ts = trendSeries(s.weights), inW = ts.filter(x => x.d >= from);
  const wStart = (ts.filter(x => x.d <= from).pop() || inW[0])?.trend, wNow = ts[ts.length - 1]?.trend;
  const weight = wStart != null && wNow != null && ts.length > 1 ? { start: wStart, now: wNow, delta: wNow - wStart } : null;
  const wa = series(s, 'waist'), waStart = (wa.filter(x => x.d <= from).pop() || wa[0]), waNow = wa[wa.length - 1];
  const waist = wa.length > 1 && waStart && waNow && waNow.d > waStart.d ? { start: waStart.v, now: waNow.v, delta: waNow.v - waStart.v } : null;
  const logs = s.logs.filter(l => l.d >= from && l.d <= today);
  // strength: first session in the period vs best of the last 3 sessions, per big lift
  const per = {};
  logs.forEach(l => (l.exercises || []).forEach(e => { const ex = EX[e.id]; if (!ex || ex.kind !== 'reps' || ex.assist || !BIG.includes(ex.pattern)) return; const best = Math.max(0, ...e.sets.filter(x => !x.warm && x.w > 0 && x.r > 0).map(x => C.e1rm(x.w, x.r))); if (best > 0) (per[e.id] = per[e.id] || []).push({ d: l.d, v: best }); }));
  const lifts = Object.entries(per).filter(([, a]) => a.length >= 2).map(([id, a]) => { const start = a[0].v, now = Math.max(...a.slice(-3).map(x => x.v)); return { id, name: EX[id].name, start, now, pct: (now - start) / start * 100, n: a.length }; })
    .sort((a, b) => b.n - a.n || b.pct - a.pct).slice(0, 4).sort((a, b) => b.pct - a.pct);
  // consistency: logged days / planned training days in the period (current weekly schedule)
  let planned = 0, hit = 0; const logDays = new Set(logs.map(l => l.d));
  if (s.plan) for (let k = [from, s.plan.start].sort().pop(); k <= today; k = C.addDays(k, 1)) { if (s.plan.sched[C.dow(k)].type !== 'rest' && k !== today) { planned++; if (logDays.has(k)) hit++; } }
  const extra = [...logDays].filter(k => k < today).length - hit;
  const consistency = planned ? Math.min(100, Math.round((hit + Math.max(0, extra)) / planned * 100)) : null;
  return { from, to: today, days, weeks: Math.max(1, Math.round(days / 7)), units: u, weight, waist, lifts, workouts: logs.length, liftCount: logs.filter(l => l.type === 'lift').length, streak: s.plan ? streak(s) : 0, consistency, phase: s.plan?.phase, name: s.profile?.name || '', prs: logs.reduce((a, l) => a + (l.prs?.length || 0), 0), wpts: inW.map(x => x.trend), measures: measureChanges(s) };
}

const sgn = v => (v > 0 ? '+' : v < 0 ? '−' : '±');
/** Renders the report as a 1080-wide image (Blob). Optional before/after front photos (off by default). */
export async function renderReport(R, { photos = null } = {}) {
  const W = 1080, P = 64, u = R.units;
  const H = 1350 + (photos ? 600 : 0);
  const c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d');
  const font = (w, sz) => `${w} ${sz}px -apple-system, "Segoe UI", Roboto, system-ui, sans-serif`;
  const bg = g.createLinearGradient(0, 0, 0, H); bg.addColorStop(0, '#111b38'); bg.addColorStop(1, '#0a0f1e'); g.fillStyle = bg; g.fillRect(0, 0, W, H);
  const glow = g.createRadialGradient(W - 120, 80, 10, W - 120, 80, 520); glow.addColorStop(0, 'rgba(182,255,60,.22)'); glow.addColorStop(1, 'rgba(182,255,60,0)'); g.fillStyle = glow; g.fillRect(0, 0, W, H);
  const rr = (x, y, w, h, r) => { g.beginPath(); g.roundRect ? g.roundRect(x, y, w, h, r) : g.rect(x, y, w, h); };
  // header
  g.fillStyle = '#b6ff3c'; g.font = font(800, 30); g.fillText('FORGE', P, P + 30);
  g.fillStyle = '#9aa6c2'; g.font = font(700, 26); g.fillText('PROGRESS REPORT', P + 128, P + 30);
  g.fillStyle = '#eef2fb'; g.font = font(800, 76); g.fillText(R.name ? `${R.name}'s progress` : 'My progress', P, P + 132, W - P * 2 - 200);
  g.fillStyle = '#9aa6c2'; g.font = font(500, 32);
  g.fillText(`${C.fmtDate(R.from, { month: 'short', day: 'numeric', year: 'numeric' })} – ${C.fmtDate(R.to, { month: 'short', day: 'numeric', year: 'numeric' })} · ${R.weeks} week${R.weeks > 1 ? 's' : ''}`, P, P + 186);
  try { const m = await PH.loadImg('data:image/svg+xml;charset=utf-8,' + encodeURIComponent(mascotSVG(R.workouts ? 'cheer' : 'wave', { size: 200 }))); g.drawImage(m, W - P - 190, P - 6, 190, 190); } catch (e) {}
  // tiles
  const tiles = [
    ['Weight', R.weight ? `${sgn(R.weight.delta)}${C.dispW(Math.abs(R.weight.delta), u)}` : '—', R.weight ? C.uW(u) + ' (trend)' : 'log weigh-ins', R.weight ? (R.phase === 'build' ? (R.weight.delta >= 0 ? '#4be38f' : '#9aa6c2') : (R.weight.delta <= 0 ? '#4be38f' : '#ffb347')) : '#6b7794'],
    ['Waist', R.waist ? `${sgn(R.waist.delta)}${dispL(Math.abs(R.waist.delta), u)}` : '—', R.waist ? lenU(u) : 'measure it', R.waist ? (R.waist.delta <= 0 ? '#4be38f' : '#ffb347') : '#6b7794'],
    ['Workouts', String(R.workouts), `${R.liftCount} strength`, '#eef2fb'],
    ['Streak', String(R.streak), R.streak === 1 ? 'day' : 'days', '#ffb347'],
    ['Consistency', R.consistency == null ? '—' : R.consistency + '%', 'of planned days', R.consistency >= 80 ? '#4be38f' : '#eef2fb'],
    ['Records', String(R.prs), 'new PRs', '#b6ff3c'],
  ];
  const tw = (W - P * 2 - 2 * 20) / 3, th = 200, ty = P + 236;
  tiles.forEach(([l, v, sub, col], i) => {
    const x = P + (i % 3) * (tw + 20), y = ty + Math.floor(i / 3) * (th + 20);
    rr(x, y, tw, th, 28); g.fillStyle = 'rgba(26,36,64,.92)'; g.fill(); g.strokeStyle = 'rgba(255,255,255,.08)'; g.lineWidth = 2; g.stroke();
    g.fillStyle = '#9aa6c2'; g.font = font(700, 26); g.fillText(l.toUpperCase(), x + 26, y + 46);
    g.fillStyle = col; g.font = font(800, 68); g.fillText(v, x + 26, y + 128, tw - 40);
    g.fillStyle = '#6b7794'; g.font = font(500, 26); g.fillText(sub, x + 26, y + 172, tw - 40);
  });
  let y = ty + 2 * th + 20 + 60;
  // photos (opt-in)
  if (photos) {
    const ph = 520, pw = (W - P * 2 - 20) / 2;
    for (const [i, [img, lab]] of [[photos.a, 'Before · ' + C.fmtDate(photos.ad)], [photos.b, 'After · ' + C.fmtDate(photos.bd)]].entries()) {
      const x = P + i * (pw + 20); g.save(); rr(x, y, pw, ph, 28); g.clip();
      const k = Math.max(pw / img.width, ph / img.height), dw = img.width * k, dh = img.height * k; g.drawImage(img, x + (pw - dw) / 2, y + (ph - dh) / 2, dw, dh);
      const sh = g.createLinearGradient(0, y + ph - 120, 0, y + ph); sh.addColorStop(0, 'rgba(0,0,0,0)'); sh.addColorStop(1, 'rgba(0,0,0,.7)'); g.fillStyle = sh; g.fillRect(x, y + ph - 120, pw, 120);
      g.restore(); g.fillStyle = '#fff'; g.font = font(700, 28); g.fillText(lab, x + 22, y + ph - 24);
    }
    y += ph + 60;
  }
  // strength
  g.fillStyle = '#eef2fb'; g.font = font(800, 38); g.fillText('Strength gains', P, y); g.fillStyle = '#6b7794'; g.font = font(500, 24); g.fillText('estimated 1-rep max', P + 290, y);
  y += 30;
  if (!R.lifts.length) { g.fillStyle = '#9aa6c2'; g.font = font(500, 30); g.fillText('Log a few more workouts to see strength trends.', P, y + 50); y += 90; }
  const maxPct = Math.max(10, ...R.lifts.map(l => l.pct));
  R.lifts.forEach(l => {
    y += 24; g.fillStyle = '#eef2fb'; g.font = font(700, 32); g.fillText(l.name, P, y + 30, 520);
    g.fillStyle = '#9aa6c2'; g.font = font(500, 28); g.textAlign = 'right'; g.fillText(`${C.dispW(l.start, u, 0)} → ${C.dispW(l.now, u, 0)} ${C.uW(u)}`, W - P - 150, y + 30);
    g.fillStyle = l.pct >= 0 ? '#b6ff3c' : '#ffb347'; g.font = font(800, 32); g.fillText(`${sgn(l.pct)}${Math.abs(Math.round(l.pct))}%`, W - P, y + 30); g.textAlign = 'left';
    rr(P, y + 48, W - P * 2, 12, 6); g.fillStyle = 'rgba(255,255,255,.07)'; g.fill();
    rr(P, y + 48, Math.max(12, (W - P * 2) * Math.max(0, l.pct) / maxPct), 12, 6); g.fillStyle = l.pct >= 0 ? '#38e1c4' : '#ffb347'; g.fill();
    y += 78;
  });
  // weight sparkline
  if (R.wpts.length > 2 && y < H - 260) {
    y += 40; g.fillStyle = '#eef2fb'; g.font = font(800, 38); g.fillText('Weight trend', P, y); y += 24;
    const ch = Math.min(170, H - y - 120), mn = Math.min(...R.wpts), mx = Math.max(...R.wpts), span = Math.max(.5, mx - mn);
    const X = i => P + i / (R.wpts.length - 1) * (W - P * 2), Y = v => y + 16 + (1 - (v - mn) / span) * (ch - 24);
    g.beginPath(); R.wpts.forEach((v, i) => (i ? g.lineTo(X(i), Y(v)) : g.moveTo(X(i), Y(v)))); g.strokeStyle = '#b6ff3c'; g.lineWidth = 6; g.lineJoin = g.lineCap = 'round'; g.stroke();
    g.lineTo(X(R.wpts.length - 1), y + ch); g.lineTo(X(0), y + ch); g.closePath(); const fg = g.createLinearGradient(0, y, 0, y + ch); fg.addColorStop(0, 'rgba(182,255,60,.22)'); fg.addColorStop(1, 'rgba(182,255,60,0)'); g.fillStyle = fg; g.fill();
  }
  // footer
  g.fillStyle = 'rgba(255,255,255,.08)'; g.fillRect(P, H - 96, W - P * 2, 2);
  g.fillStyle = '#6b7794'; g.font = font(600, 26); g.fillText('Made with Forge · personal gym coach', P, H - 50);
  g.textAlign = 'right'; g.fillText(C.fmtDate(R.to, { month: 'long', day: 'numeric', year: 'numeric' }), W - P, H - 50); g.textAlign = 'left';
  return new Promise((res, rej) => c.toBlob(b => (b ? res(b) : rej(new Error('encode'))), 'image/png'));
}

let rpUrl = null;
async function reportTab(host, s) {
  const period = sessionStorage.getItem('rpP') || 'all', withPh = sessionStorage.getItem('rpPh') === '1';
  const R = reportData(s, period), u = s.settings.units;
  let pair = null;
  try { const ps = (await PH.list()).filter(p => p.pose === 'front' && p.d >= R.from); if (ps.length >= 2 && ps[0].d !== ps[ps.length - 1].d) pair = [ps[0], ps[ps.length - 1]]; } catch (e) {}
  if (!host.isConnected) return;
  const lines = [];
  if (R.weight) lines.push(`Weight trend ${Math.abs(R.weight.delta) < 0.3 ? 'about the same' : (R.weight.delta < 0 ? 'down ' : 'up ') + C.dispW(Math.abs(R.weight.delta), u) + ' ' + C.uW(u)}.`);
  if (R.waist) lines.push(`Waist ${Math.abs(R.waist.delta) < NOISE ? 'about the same' : (R.waist.delta < 0 ? 'down ' : 'up ') + dispL(Math.abs(R.waist.delta), u) + ' ' + lenU(u)}.`);
  lines.push(`${R.workouts} workout${R.workouts === 1 ? '' : 's'} done${R.consistency != null ? `, ${R.consistency}% of planned training days` : ''}.`);
  R.lifts.slice(0, 2).forEach(l => lines.push(`${l.name}: ${l.pct >= 0 ? 'up' : 'down'} ${Math.abs(Math.round(l.pct))}% (est. 1RM ${C.dispW(l.start, u, 0)} → ${C.dispW(l.now, u, 0)} ${C.uW(u)}).`));
  host.innerHTML = `<div class="card"><h3>Progress report</h3><div class="seg" style="margin-bottom:12px">${[['all', 'Since start'], ['84', '12 weeks'], ['28', '4 weeks']].map(([k, l]) => `<button class="${period === k ? 'on' : ''}" data-rp="${k}">${l}</button>`).join('')}</div>
  <div class="rp-frame" id="rp-frame"><div class="rp-load">Drawing…</div></div>
  ${pair ? `<div class="row sp" style="margin:12px 0 4px"><div><b class="small">Include before/after photos</b><div class="tiny">Off by default — only you decide who sees them.</div></div><button class="pill ${withPh ? 'on' : ''}" data-rpph>${withPh ? 'On' : 'Off'}</button></div>` : ''}
  <div class="row" style="margin-top:12px"><button class="btn" data-act="rpShare">Share image</button><button class="btn sec" data-act="rpSave">Save</button></div></div>
  <div class="card"><h3>In plain words</h3><ul class="dots">${lines.map(l => `<li>${C.esc(l)}</li>`).join('')}</ul>${R.measures.sentence ? `<p class="small muted" style="margin-top:8px">${C.esc(R.measures.sentence)}</p>` : ''}<p class="tiny" style="margin-top:8px">Weight uses the smoothed trend, so one salty dinner doesn't skew it. Strength = estimated 1-rep max from your logged sets (first session in the period vs your best of the last three).</p></div>`;
  host.onclick = e => {
    const b = e.target.closest('[data-rp]'); if (b) { sessionStorage.setItem('rpP', b.dataset.rp); reportTab(host, getState()); return; }
    if (e.target.closest('[data-rpph]')) { sessionStorage.setItem('rpPh', withPh ? '0' : '1'); reportTab(host, getState()); }
  };
  let photos = null;
  if (pair && withPh) { try { const [fa, fb] = await Promise.all(pair.map(p => PH.get(p.id))); const pp = PH.urlPool(); const [ia, ib] = await Promise.all([PH.loadImg(pp.url(fa.blob)), PH.loadImg(pp.url(fb.blob))]); photos = { a: ia, b: ib, ad: pair[0].d, bd: pair[1].d }; setTimeout(pp.free, 0); } catch (e) { photos = null; } }
  const blob = await renderReport(R, { photos });
  if (!host.isConnected) return;
  if (rpUrl) URL.revokeObjectURL(rpUrl); rpUrl = URL.createObjectURL(blob);
  reportBlob = blob;
  $('#rp-frame', host).innerHTML = `<img class="rp-img" src="${rpUrl}" alt="${C.esc(lines.join(' '))}">`;
}
let reportBlob = null;
A.rpShare = async () => { if (!reportBlob) return toast('Still drawing…'); const r = await shareBlob(reportBlob, `forge-progress-${C.dayKey()}.png`, 'My progress'); if (r.downloaded) toast(r.path ? 'Saved to ' + r.path : 'Image downloaded'); else if (!r.ok && !r.cancelled) toast('Could not share'); };
A.rpSave = async () => { if (!reportBlob) return toast('Still drawing…'); const r = await saveBlob(reportBlob, `forge-progress-${C.dayKey()}.png`); toast(r.ok ? (r.path ? 'Saved to ' + r.path : 'Image saved') : 'Could not save'); };

// ---------------- view + Progress-tab card ----------------
const TABS = [['photos', 'Photos'], ['measure', 'Measurements'], ['report', 'Report']];
export function bodyView(host, arg) {
  const s = getState();
  const tab = TABS.some(t => t[0] === arg) ? arg : sessionStorage.getItem('bodyTab') || 'photos';
  sessionStorage.setItem('bodyTab', tab);
  host.innerHTML = `<button class="back" data-go="/progress">${I.back} Progress</button><div class="top"><div><h1>Body</h1><div class="sub">Photos, measurements &amp; your progress report</div></div><button class="iconbtn" data-act="bmLog" aria-label="Log measurements">${I.plus}</button></div>
  <div class="seg" style="margin-bottom:14px" role="tablist">${TABS.map(([k, l]) => `<button role="tab" aria-selected="${k === tab}" class="${k === tab ? 'on' : ''}" data-go="/body/${k}">${l}</button>`).join('')}</div><div id="bt" class="stagger"></div>`;
  const el = $('#bt', host);
  if (tab === 'photos') photosTab(el, s); else if (tab === 'measure') measureTab(el, s); else reportTab(el, s);
  return () => { pool.free(); };
}

/** Compact card for the Progress tab (replaces the old waist-only card). */
export function bodyCard(s = getState()) {
  const u = s.settings.units, ch = measureChanges(s), w = ch.list.find(c => c.k === 'waist');
  const wpts = series(s, 'waist').map(x => ({ d: x.d, y: +dispL(x.v, u) }));
  const chips = ch.list.filter(c => c.n > 1 && c.k !== 'neck').slice(0, 4).map(c => { const tiny = Math.abs(c.delta) < (c.k === 'bf' ? 1 : NOISE); return `<span class="chip ${tiny ? '' : Math.sign(c.delta) === c.good ? 'good' : c.good ? 'warn' : ''}">${c.name} ${tiny ? '≈' : (c.delta > 0 ? '+' : '−') + (c.k === 'bf' ? r1(Math.abs(c.delta)) + '%' : dispL(Math.abs(c.delta), u) + ' ' + lenU(u))}</span>`; }).join('');
  setTimeout(async () => { const el = document.getElementById('bc-ph'); if (!el) return; const n = await PH.count(); if (el.isConnected) el.textContent = n ? `${n} photo${n > 1 ? 's' : ''}` : 'Start'; }, 0);
  return `<div class="card bc"><h3>Body &amp; photos <a data-go="/body">Open</a></h3>
  ${ch.sentence ? `<p class="small" style="margin-bottom:8px">${C.esc(ch.sentence)}</p>${chips ? `<div class="row wrap" style="gap:6px;margin-bottom:10px">${chips}</div>` : ''}` : `<p class="muted small" style="margin-bottom:10px">Waist often drops even when the scale stalls. Log measurements every 2–4 weeks and take progress photos — they show what the scale can't.</p>`}
  ${wpts.length > 1 ? lineChart({ pts: wpts, fmt: v => v.toFixed(0), unit: ' ' + lenU(u), h: 120 }) : w ? `<p class="small muted">Waist: <b style="color:var(--tx)">${dispL(w.now, u)} ${lenU(u)}</b> on ${C.fmtDate(w.to)}</p>` : ''}
  <div class="bc-acts"><button data-go="/body/photos">${camI}<span>Photos</span><small id="bc-ph"></small></button><button data-act="bmLog"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="2" y="8" width="20" height="8" rx="2"/><path d="M6 8v3M10 8v4M14 8v3M18 8v4"/></svg><span>Measure</span><small>${entries(s).length ? C.fmtDate(entries(s).slice(-1)[0].d) : 'Start'}</small></button><button data-go="/body/report"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 4h16v16H4z"/><path d="M8 15l3-3 2 2 3-4"/></svg><span>Report</span><small>Share</small></button></div></div>`;
}

/** Compact rows for text exports / AI context: [[date, waist, chest, hips, arm, thigh, neck, bf, bfIsEstimate]]. */
export function compactMeasures(s = getState()) {
  return entries(s).map(m => { const b = bfOf(m, s.profile); return [m.d, ...MF.map(f => m[f[0]] ?? null), b ? b.v : null, b ? (b.est ? 1 : 0) : null]; });
}
export const MEASURE_COLS = ['date', ...MF.map(f => f[0] + 'Cm'), 'bodyFatPct', 'bfIsTapeEstimate'];
