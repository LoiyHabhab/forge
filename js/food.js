// Food & calorie/protein diary. Data: s.food = { log: { 'YYYY-MM-DD': [entry] }, custom: [food], fav: [foodId], recent: [{ id, u, q }] }
// entry = { i, m: 'b'|'l'|'d'|'s', fid?, n, q, u: serving label | 'g' | 'ml' | '', g: grams per unit, k, p, c, f, t }
// Day totals are mirrored into s.daily[d].kcal/.protein (+ .carbs/.fat, .food = 1) so Today rings, weekly review, AI coach and
// reports keep working unchanged. Days without diary entries keep their manual kcal/protein exactly as before.
import { $, $$, I, toast, sheet, confirmSheet, haptic } from './ui.js';
import { getState, mutate, latestWeight, daily } from './store.js';
import * as C from './calc.js';
import { A, go, render } from './core.js';
import { mascotSVG } from './mascot.js';
import { ring, bars } from './charts.js';
import { FOODS, FOOD, CATS } from './fooddb.js';

export const MEALS = [['b', 'Breakfast'], ['l', 'Lunch'], ['d', 'Dinner'], ['s', 'Snacks']];
const MEAL = Object.fromEntries(MEALS);
const LIM = { days: 400, perDay: 150, recent: 40, fav: 120, custom: 300 };
const r1 = v => Math.round(v * 10) / 10;
const fmtK = v => Math.round(v).toLocaleString();
const FR = { 0.25: '¼', 0.5: '½', 0.75: '¾', 1.5: '1½', 2.5: '2½', 0.33: '⅓' };
const fmtQ = q => FR[q] || String(r1(q));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

export function F(s) { const f = s.food && typeof s.food === 'object' ? s.food : (s.food = {}); if (!f.log || typeof f.log !== 'object') f.log = {}; if (!Array.isArray(f.custom)) f.custom = []; if (!Array.isArray(f.fav)) f.fav = []; if (!Array.isArray(f.recent)) f.recent = []; return f; }
export const getFood = (s, id) => FOOD[id] || F(s).custom.find(x => x.id === id) || null;
export const dayEntries = (s, d) => (s.food && s.food.log && s.food.log[d]) || [];
export function totals(list) { const t = { k: 0, p: 0, c: 0, f: 0 }; list.forEach(e => { t.k += +e.k || 0; t.p += +e.p || 0; t.c += +e.c || 0; t.f += +e.f || 0; }); return t; }
export const defMeal = (h = new Date().getHours() + new Date().getMinutes() / 60) => h >= 4.5 && h < 10.75 ? 'b' : h >= 10.75 && h < 15 ? 'l' : h >= 17 && h < 22 ? 'd' : 's';
export const tgOf = s => C.stateTargets(s, latestWeight(s)); // honours diet breaks / maintenance bridge
const floorOf = s => s.profile?.sex === 'male' ? 1500 : 1200;
const unitTxt = (food, u) => u === 'g' ? (food?.ml ? 'ml' : 'g') : u;
export function amountTxt(e) { if (!e.u) return ''; if (e.u === 'g' || e.u === 'ml') return Math.round(e.q) + ' ' + e.u; return (e.q === 1 ? '' : fmtQ(e.q) + ' × ') + e.u; }
function calc(food, q, g) { const grams = q * g; return { k: r1(food.k * grams / 100), p: r1(food.p * grams / 100), c: r1(food.c * grams / 100), f: r1(food.f * grams / 100) }; }

// Mirror diary totals into s.daily (called inside mutate()).
export function syncDay(st, d) {
  const L = F(st).log[d] || [];
  const x = daily(st, d);
  if (L.length) { const t = totals(L); x.kcal = Math.round(t.k); x.protein = Math.round(t.p); x.carbs = Math.round(t.c); x.fat = Math.round(t.f); x.food = 1; }
  else { delete F(st).log[d]; if (x.food) { x.kcal = 0; x.protein = 0; delete x.carbs; delete x.fat; delete x.food; } }
}
function prune(st) {
  const f = F(st), ks = Object.keys(f.log).sort();
  ks.slice(0, Math.max(0, ks.length - LIM.days)).forEach(k => delete f.log[k]); // older days keep their totals in s.daily
  f.recent = f.recent.slice(0, LIM.recent); f.fav = f.fav.slice(0, LIM.fav);
}
function pushEntries(st, d, entries) {
  const f = F(st), L = f.log[d] || (f.log[d] = []), x = daily(st, d);
  // First diary entry on a day that already has a manually typed total: keep that total as one quick entry so nothing is lost or counted twice.
  if (!L.length && !x.food && ((+x.kcal || 0) > 0 || (+x.protein || 0) > 0)) L.push({ i: uid(), m: entries[0]?.m || 's', n: 'Earlier total (typed in manually)', q: 1, u: '', g: 1, k: +x.kcal || 0, p: +x.protein || 0, c: 0, f: 0, t: Date.now() });
  entries.slice(0, Math.max(0, LIM.perDay - L.length)).forEach(e => L.push({ ...e, i: uid(), t: Date.now() }));
  entries.forEach(e => { if (e.fid) { f.recent = [{ id: e.fid, u: e.u, q: e.q }, ...f.recent.filter(r => r.id !== e.fid)]; } });
  syncDay(st, d); prune(st);
}
export function addEntries(d, entries) { mutate(st => pushEntries(st, d, entries)); }

// ---------- search ----------
const norm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/['’]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
const mkIdx = f => ({ f, nm: norm(f.n), nw: norm(f.n).split(' '), w: [...new Set(norm(f.n + ' ' + (f.al || '')).split(' '))] });
let DBIDX = null;
function lev(a, b, max) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) { const cur = [i]; let mn = i; for (let j = 1; j <= b.length; j++) { cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); if (cur[j] < mn) mn = cur[j]; } if (mn > max) return max + 1; prev = cur; }
  return prev[b.length];
}
function tokScore(t, words) {
  let best = 0;
  for (const w of words) {
    if (w === t) return 3;
    if (w.startsWith(t)) best = Math.max(best, 2.4);
    else if (t.length >= 3 && w.includes(t)) best = Math.max(best, 1.4);
    else if (t.length >= 4 && best < 1) { const mx = t.length >= 7 ? 2 : 1, d = Math.min(lev(t, w, mx), lev(t, w.slice(0, t.length), mx)); if (d <= mx) best = Math.max(best, 1 - d * 0.2); }
  }
  return best;
}
// "2 eggs", "150g chicken", "1.5 cup rice" -> quantity hint + query
export function parseQuery(q) { const m = String(q).trim().match(/^(\d+(?:[.,]\d+)?|½|¼)\s*(g|gr|grams?|ml)?\s+(.+)$/i); if (!m) return { q: String(q).trim() }; const n = m[1] === '½' ? .5 : m[1] === '¼' ? .25 : parseFloat(m[1].replace(',', '.')); return { q: m[3], qty: n > 0 && n < 5000 ? n : null, grams: !!m[2] }; }
export function searchFoods(s, query) {
  const nq = norm(query), toks = nq.split(' ').filter(Boolean); if (!toks.length) return [];
  DBIDX = DBIDX || FOODS.map(mkIdx);
  const f = F(s), fav = new Set(f.fav), rec = new Map(f.recent.map((r, i) => [r.id, i]));
  const out = [];
  for (const x of [...f.custom.map(mkIdx), ...DBIDX]) {
    let sc = 0, ok = true;
    for (const t of toks) { let v = tokScore(t, x.w); if (!v && t.length > 3 && t.endsWith('s')) v = tokScore(t.slice(0, -1), x.w) * .95; if (!v) { ok = false; break; } sc += v; const ts = t.length > 3 && t.endsWith('s') ? t.slice(0, -1) : t; if (x.nw.some(w => w.startsWith(t) || w === ts)) sc += .5; }
    if (!ok) continue;
    const nq1 = nq.length > 3 && nq.endsWith('s') ? nq.slice(0, -1) : nq;
    if (x.nm.startsWith(nq) || x.nm.startsWith(nq1 + ' ')) sc += 2; else if (x.nm.includes(nq)) sc += 1;
    if (/, (raw|dry)$/i.test(x.f.n) && !/\b(raw|dry|uncooked)\b/.test(nq)) sc -= .8; // people log cooked food far more often
    if (fav.has(x.f.id)) sc += 1.2; if (rec.has(x.f.id)) sc += .8 - rec.get(x.f.id) * .01; if (x.f.mine) sc += .4;
    sc -= x.nm.length * .004;
    out.push([sc, x.f]);
  }
  return out.sort((a, b) => b[0] - a[0]).slice(0, 40).map(x => x[1]);
}

// ---------- tips (gentle, never pushes below the calorie floor) ----------
const PSUG = [['gyn', 0, 'a pot of Greek yogurt'], ['tunaw', 0, 'a can of tuna'], ['chkb', 1, 'a chicken breast'], ['whey', 0, 'a protein shake'], ['cott', 0, 'some cottage cheese'], ['skyr', 0, 'a skyr pot'], ['egg', 0, '2 eggs', 2], ['tawook', 0, 'a chicken skewer'], ['lent', 0, 'a cup of lentils'], ['shrimp', 0, 'a portion of prawns']];
export function tipFor(s, d, t, tg) {
  const today = C.dayKey(), isToday = d === today, now = new Date(), h = now.getHours() + now.getMinutes() / 60;
  const n = dayEntries(s, d).length, build = s.plan.phase === 'build', floor = floorOf(s);
  const left = tg.kcal - t.k, pLeft = tg.protein - t.p;
  if (!n && !t.k) return isToday ? { kind: 'info', mz: 'wave', txt: h < 11 ? 'Good morning! Log breakfast when you eat — rough portions are fine. Consistency beats precision.' : 'Nothing logged yet today. Add what you\'ve eaten so far — even a rough guess helps your coach.' } : { kind: 'info', mz: 'think', txt: 'Nothing logged for this day. You can still add it, or copy the day before if you ate similarly.' };
  const dayDone = !isToday || h >= 20.5;
  if (dayDone && t.k < Math.min(floor, tg.kcal * .7)) return { kind: 'warn', mz: 'think', txt: `That's well under your target (${fmtK(tg.kcal)} kcal). Eating too little makes training harder and can cost muscle — if you're hungry, a proper meal with protein is a good call.${isToday ? '' : ' If you forgot to log something, add it so your coach sees the full picture.'}` };
  if (t.k > tg.kcal * 1.1) return { kind: 'info', mz: 'idle', txt: `About ${fmtK(t.k - tg.kcal)} kcal over today — that's okay. One day doesn't change your trend. No need to make up for it; just carry on with your normal plan${isToday ? ' tomorrow' : ''}.` };
  const frac = isToday ? Math.max(.2, Math.min(1, (h - 7) / 12)) : 1;
  if (pLeft > 20 && t.p < tg.protein * frac * .75) {
    const room = Math.max(left, 0) + 60;
    const ideas = PSUG.map(([id, si, label, mult = 1]) => { const fd = FOOD[id], g = fd.s[si][1] * mult, v = calc(fd, 1, g); return { label, p: Math.round(v.p), k: v.k }; }).filter(x => x.k <= room).slice(0, 3);
    return { kind: 'info', mz: 'lift', txt: `Protein is a bit behind (${Math.round(t.p)} / ${tg.protein} g). ${build ? 'It fuels muscle growth' : 'It keeps you full and protects muscle while you lose fat'}.${ideas.length ? ' Easy wins: ' + ideas.map(x => `${x.label} (+${x.p} g)`).join(', ') + '.' : ''}` };
  }
  const kOk = Math.abs(left) <= tg.kcal * .1, pOk = t.p >= tg.protein * .9;
  if (dayDone && kOk && pOk) return { kind: 'good', mz: 'cheer', txt: 'Nailed it — calories and protein both on target. This is exactly how progress happens. 🎯' };
  if (pOk && left > 0) return { kind: 'good', mz: 'celebrate', txt: `Protein target hit 💪 ${fmtK(left)} kcal left for the day — ${build ? 'use them, your muscles need the fuel' : 'fill them with veg, fruit or whatever you enjoy'}.` };
  if (left > 0) return { kind: 'info', mz: 'idle', txt: `${fmtK(left)} kcal and ${Math.max(0, Math.round(pLeft))} g protein to go. Build your next meal around a protein (chicken, fish, eggs, yogurt, legumes) plus veg.` };
  return { kind: 'good', mz: 'idle', txt: 'Right around your target — nice work staying consistent.' };
}

// ---------- views ----------
const bar = (label, v, tgt, cls) => { const pct = tgt ? Math.min(100, v / tgt * 100) : 0; return `<div class="fd-bar ${cls}"><div class="row sp"><span>${label}</span><b>${Math.round(v)}<small> / ${tgt} g</small></b></div><div class="pb"><i style="width:${pct}%"></i></div></div>`; };
const entryRow = e => `<button class="fd-row" data-act="foodEdit" data-i="${e.i}"><div class="grow"><b>${C.esc(e.n)}</b><span>${C.esc(amountTxt(e)) || 'Quick add'}${e.p ? ' · ' + r1(e.p) + ' g protein' : ''}</span></div><div class="fd-k">${fmtK(e.k)}<small>kcal</small></div></button>`;

export function foodView(host, arg) {
  const s = getState(), today = C.dayKey();
  let d = /^\d{4}-\d{2}-\d{2}$/.test(arg || '') ? arg : today; if (d > today) d = today;
  const tg = tgOf(s), L = dayEntries(s, d), t = totals(L), dly = s.daily[d] || {};
  // A day with only a manually typed total (no diary entries) still shows that total.
  const manual = !L.length && (dly.kcal || dly.protein) ? { k: +dly.kcal || 0, p: +dly.protein || 0, c: 0, f: 0 } : null;
  const T = manual || t, left = tg.kcal - T.k, over = left < 0;
  const tip = tipFor(s, d, T, tg);
  const prev = C.addDays(d, -1), prevL = dayEntries(s, prev);
  const label = d === today ? 'Today' : d === C.addDays(today, -1) ? 'Yesterday' : C.fmtDate(d, { weekday: 'short', month: 'short', day: 'numeric' });
  const wk = [...Array(7)].map((_, i) => C.addDays(d, i - 6)), wkV = wk.map(k => Math.round((s.daily[k] || {}).kcal || 0)), wkLogged = wk.filter(k => (s.daily[k] || {}).kcal > 0);
  const avgK = wkLogged.length ? Math.round(wkLogged.reduce((a, k) => a + (+s.daily[k].kcal || 0), 0) / wkLogged.length) : 0, avgP = wkLogged.length ? Math.round(wkLogged.reduce((a, k) => a + (+s.daily[k].protein || 0), 0) / wkLogged.length) : 0;
  host.innerHTML = `<div class="stagger fd">
  <div class="top"><div><h1>Food</h1><div class="sub">${C.fmtDate(d, { weekday: 'long', month: 'long', day: 'numeric' })}</div></div><button class="iconbtn" data-go="/today" aria-label="Back to Today">${I.back}</button></div>
  <div class="fd-date"><button class="iconbtn" data-act="foodDay" data-d="${prev}" aria-label="Previous day">${I.back}</button><button class="fd-dl" data-act="foodDay" data-d="${today}">${label}${d !== today ? '<small>Jump to today</small>' : ''}</button><button class="iconbtn fd-next" data-act="foodDay" data-d="${C.addDays(d, 1)}" ${d >= today ? 'disabled' : ''} aria-label="Next day">${I.back}</button></div>
  <div class="card fd-sum">
    <div class="row" style="gap:16px;align-items:center">${ring({ pct: T.k / tg.kcal, size: 128, stroke: 11, color: T.k > tg.kcal * 1.1 ? 'var(--warn)' : 'var(--acc)', center: `<span class="fd-left">${fmtK(Math.abs(left))}</span>`, sub: over ? 'kcal over' : 'kcal left' })}
    <div class="grow">${bar('Protein', T.p, tg.protein, 'p')}${bar('Carbs', T.c, tg.carbs, 'c')}${bar('Fat', T.f, tg.fat, 'f')}</div></div>
    <div class="fd-eat"><div><b>${fmtK(T.k)}</b><span>eaten</span></div><div><b>${fmtK(tg.kcal)}</b><span>target</span></div><div><b>${fmtK(Math.max(0, left))}</b><span>remaining</span></div></div>
    <div class="tip fd-tip ${tip.kind}">${mascotSVG(tip.mz, { size: 40 })}<span>${tip.txt}</span></div>
    ${manual ? `<p class="tiny" style="margin-top:10px">This day has a total typed in manually (${fmtK(manual.k)} kcal, ${Math.round(manual.p)} g protein). Adding food keeps it as one "earlier total" item — nothing is counted twice.</p>` : ''}
  </div>
  <button class="card dm-cta dm-vcta" data-act="foodDescribe" data-d="${d}"><span aria-hidden="true">✍️</span><div class="grow"><b>Tell me what you ate</b><small>Type it like a text — “chicken burrito from Chipotle and a coke”</small></div><span class="chev" aria-hidden="true">›</span></button>
  ${MEALS.map(([m, name]) => { const E = L.filter(e => e.m === m), mt = totals(E), pm = prevL.filter(e => e.m === m);
    return `<div class="card fd-meal" data-meal="${m}"><h3><span>${name}</span><span class="fd-mt">${E.length ? fmtK(mt.k) + ' kcal · ' + Math.round(mt.p) + ' g P' : ''}</span></h3>
    ${E.map(entryRow).join('')}
    <div class="row fd-madd"><button class="btn sm sec" data-act="foodAdd" data-m="${m}" data-d="${d}">${I.plus}Add food</button><button class="btn sm sec dm-mbtn" data-act="foodDescribe" data-m="${m}" data-d="${d}" aria-label="Describe ${name} in words">✍️ Describe</button>${!E.length && pm.length ? `<button class="link" data-act="foodCopyMeal" data-m="${m}" data-d="${d}">Same as ${d === today ? 'yesterday' : 'day before'} (${fmtK(totals(pm).k)} kcal)</button>` : ''}</div></div>`; }).join('')}
  <div class="card"><h3>Shortcuts</h3><div class="grid2">
    <button class="btn sec sm" data-act="foodQuick" data-d="${d}">⚡ Quick add kcal</button>
    <button class="btn sec sm" data-act="foodCopyDay" data-d="${d}" ${prevL.length ? '' : 'disabled'}>⧉ Copy ${d === today ? 'yesterday' : 'previous day'}</button>
    <button class="btn sec sm" data-act="foodNew" data-d="${d}">＋ Create a food</button>
    <button class="btn sec sm" data-act="foodAdd" data-tab="fav" data-d="${d}">★ Favourites</button></div>
    <p class="tiny" style="margin-top:10px">Values are typical (USDA-style) averages. Restaurant and home-cooked dishes marked "typical recipe" vary a lot — a rough log is still far better than none.</p></div>
  <div class="card"><h3>Last 7 days <span class="muted small">${wkLogged.length ? `avg ${fmtK(avgK)} kcal · ${avgP} g protein` : ''}</span></h3>${wkV.some(v => v) ? bars({ vals: wkV, labels: wk.map(k => 'MTWTFSS'[C.dow(k)]), h: 110, fmt: v => v >= 1000 ? (v / 1000).toFixed(1) + 'k' : v }) : '<div class="empty-chart">Log a few days to see your week</div>'}
    <p class="tiny">Target ${fmtK(tg.kcal)} kcal · ${tg.protein} g protein. Your plan adjusts targets from your weight trend, so a few off days are fine.</p></div>
  </div>`;
}

// Compact card for the Today screen.
export function foodTodayCard(s, tg) {
  const today = C.dayKey(), L = dayEntries(s, today), d = s.daily[today] || {};
  const k = +d.kcal || 0, p = +d.protein || 0, left = tg.kcal - k;
  const mt = m => totals(L.filter(e => e.m === m)).k;
  return `<div class="card fd-tcard"><h3>Food diary <a data-go="/food">Open</a></h3>
  ${L.length || k ? `<div class="row sp fd-tl"><div><b>${fmtK(Math.abs(left))}</b> <span class="muted small">kcal ${left < 0 ? 'over' : 'left'}</span></div><div class="small muted">${Math.round(p)} / ${tg.protein} g protein</div></div><div class="pb" style="margin:6px 0 12px"><i style="width:${Math.min(100, k / tg.kcal * 100)}%"></i></div>` : '<p class="small muted" style="margin-bottom:12px">Log meals in seconds — 350+ foods work offline, incl. Middle Eastern dishes.</p>'}
  <div class="fd-mbtn">${MEALS.map(([m, n]) => `<button data-act="foodAdd" data-m="${m}" data-d="${today}"><span>${I.plus}</span><b>${n}</b><small>${mt(m) ? fmtK(mt(m)) + ' kcal' : 'Add'}</small></button>`).join('')}</div></div>`;
}

// ---------- add / edit sheet ----------
const foodSub = (s, f) => { const [l, g] = f.s[0], v = calc(f, 1, g); return `${l} · ${fmtK(v.k)} kcal · ${r1(v.p)} g protein`; };
const DESC_CTA = '<button class="dm-cta" data-x="describe"><span aria-hidden="true">✍️</span><div class="grow"><b>Tell me what you ate</b><small>e.g. “2 eggs and toast with butter”</small></div><span class="chev" aria-hidden="true">›</span></button>';
const fromWords = e => e?.note ? `<p class="tiny dm-from">From your words: “${C.esc(e.note)}” <button class="link" data-x="redesc">Re-open</button></p>` : '';
const hiP = f => f.k > 0 && f.p * 4 / f.k >= .3 && f.p >= 8;
function resRow(s, f) {
  const fav = F(s).fav.includes(f.id);
  return `<div class="fd-res"><button class="grow fd-pick" data-x="pick" data-id="${f.id}"><b>${C.esc(f.n)}${f.mine ? ' <em class="chip">Mine</em>' : ''}${hiP(f) ? ' <em class="chip good">High protein</em>' : ''}</b><span>${C.esc(foodSub(s, f))}</span></button><button class="fd-star ${fav ? 'on' : ''}" data-x="star" data-id="${f.id}" aria-label="${fav ? 'Remove from' : 'Add to'} favourites">${fav ? '★' : '☆'}</button></div>`;
}

export function openFoodSheet({ d = C.dayKey(), m, tab = 'recent', entry = null, view = 'search', fid = null } = {}) {
  const st = { d, m: m || entry?.m || defMeal(), tab, q: '', hint: null, added: [], view, food: null, u: null, g: 1, qty: 1, entry, cat: null };
  const sh = sheet('<div class="fd-sh"></div>');
  sh.el.classList.add('fd-sheet');
  const box = $('.fd-sh', sh.el), s = () => getState();
  const mealSeg = () => `<div class="seg fd-mseg">${MEALS.map(([k, n]) => `<button class="${st.m === k ? 'on' : ''}" data-x="meal" data-m="${k}">${n}</button>`).join('')}</div>`;
  const head = (title, back) => `<div class="row sp fd-head">${back ? `<button class="iconbtn" data-x="back" aria-label="Back">${I.back}</button>` : ''}<h2 class="grow">${title}</h2><button class="iconbtn" data-x="close" aria-label="Close">${I.close}</button></div>`;

  function listHTML() {
    const S = s(), f = F(S);
    if (st.q.trim()) {
      const r = searchFoods(S, st.hint ? st.hint.q : st.q), multi = /\S\s*(,|\+|&|\band\b|\bwith\b)\s*\S/i.test(st.q) ? `<button class="dm-sugg" data-x="describe" data-t="${C.esc(st.q)}">✍️ Log “${C.esc(st.q.slice(0, 60))}” as a meal<small>Splits it into foods and amounts for you</small></button>` : '';
      return multi + (r.length ? r.map(x => resRow(S, x)).join('') : multi ? '' : `<div class="fd-empty">${mascotSVG('think', { size: 70 })}<p>No match for "${C.esc(st.q)}".</p><div class="row" style="justify-content:center"><button class="btn sm" data-x="new">Create "${C.esc(st.q.slice(0, 30))}"</button><button class="btn sm sec" data-x="quick">Quick add kcal</button></div></div>`);
    }
    const tabs = `<div class="fd-tabs">${[['recent', 'Recent'], ['fav', 'Favourites'], ['mine', 'My foods'], ['browse', 'Browse']].map(([k, l]) => `<button class="${st.tab === k ? 'on' : ''}" data-x="tab" data-t="${k}">${l}</button>`).join('')}</div>`;
    let body = '';
    if (st.tab === 'recent') { const R = f.recent.map(r => getFood(S, r.id)).filter(Boolean); body = R.length ? R.map(x => resRow(S, x)).join('') : `<div class="fd-empty">${mascotSVG('wave', { size: 64 })}<p>Foods you log show up here for one-tap re-adding.</p><p class="tiny">Try searching "eggs", "hummus", "chicken breast" or "2 pita".</p></div>`; }
    else if (st.tab === 'fav') { const R = f.fav.map(id => getFood(S, id)).filter(Boolean); body = R.length ? R.map(x => resRow(S, x)).join('') : '<div class="fd-empty"><p>Tap ☆ on any food to keep it here.</p></div>'; }
    else if (st.tab === 'mine') body = (f.custom.length ? f.custom.map(x => resRow(S, x)).join('') : '<div class="fd-empty"><p>Add foods you eat often — a protein bar, your mum\'s maqluba, a café sandwich. Copy the numbers from the label.</p></div>') + '<button class="btn sec sm" style="margin:8px auto 0" data-x="new">＋ Create a food</button>';
    else if (!st.cat) body = `<div class="fd-cats">${Object.entries(CATS).map(([k, l]) => `<button data-x="cat" data-c="${k}">${l}<small>${FOODS.filter(x => x.cat === k).length}</small></button>`).join('')}</div>`;
    else body = `<button class="link" data-x="cat" data-c="" style="margin-bottom:8px">‹ All categories</button><h4 class="fd-cath">${CATS[st.cat]}</h4>` + FOODS.filter(x => x.cat === st.cat).map(x => resRow(S, x)).join('');
    return tabs + body;
  }
  function searchHTML() {
    const tot = totals(st.added);
    return head(`Add to ${MEAL[st.m]}`) + mealSeg() + `${DESC_CTA}<div class="search fd-search has-scan">${I.search}<input class="inp" id="fq" type="search" autocomplete="off" placeholder="Search foods — e.g. 2 eggs, hummus" value="${C.esc(st.q)}"><button class="fd-scanb" data-x="scan" aria-label="Scan a barcode"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M3 7V5a2 2 0 012-2h2M17 3h2a2 2 0 012 2v2M21 17v2a2 2 0 01-2 2h-2M7 21H5a2 2 0 01-2-2v-2M7 8v8M10 8v8M13.5 8v8M17 8v8"/></svg>Scan</button></div>
    <div id="fres" class="fd-list">${listHTML()}</div>
    <div class="fd-foot">${st.added.length ? `<div class="fd-added"><span><b>${st.added.length}</b> added · ${fmtK(tot.k)} kcal · ${Math.round(tot.p)} g protein</span><button class="btn sm" data-x="close">Done</button></div>` : `<div class="row"><button class="btn sm sec grow" data-x="quick">⚡ Quick add</button><button class="btn sm sec grow" data-x="new">＋ Create food</button></div>`}${s().settings.aiKey ? '<button class="btn sm sec sn-open" data-x="snap">📷 Snap your meal <span class="chip">AI</span></button>' : ''}</div>`;
  }
  function amountHTML() {
    const f = st.food, S = s(), fav = F(S).fav.includes(f.id), v = calc(f, st.qty || 0, st.g);
    const units = [...f.s.map(([l, g]) => [l, g]), ...(f.noG ? [] : [['g', 1]])];
    const quick = st.u === 'g' ? [50, 100, 150, 200, 250] : [.5, 1, 1.5, 2, 3];
    return head(C.esc(f.n), !st.entry) + `${f.est ? '<p class="tiny fd-est">Typical recipe — restaurant and home versions vary.</p>' : ''}${f.mine ? '<p class="tiny fd-est">Your own food.</p>' : ''}
    <div class="fd-prev"><div><b id="fk">${fmtK(v.k)}</b><span>kcal</span></div><div><b id="fp">${r1(v.p)}</b><span>protein g</span></div><div><b id="fc">${r1(v.c)}</b><span>carbs g</span></div><div><b id="ff">${r1(v.f)}</b><span>fat g</span></div></div>
    <div class="field"><label>Portion</label><div class="pill-row fd-units">${units.map(([l, g]) => `<button class="pill ${st.u === l ? 'on' : ''}" data-x="unit" data-u="${C.esc(l)}" data-g="${g}">${l === 'g' ? unitTxt(f, 'g') : C.esc(l)}</button>`).join('')}</div></div>
    <div class="field"><label>${st.u === 'g' ? 'Amount (' + unitTxt(f, 'g') + ')' : 'How many'}</label><div class="row"><div class="num grow"><button data-x="dec" aria-label="Less">−</button><input id="fqty" type="number" inputmode="decimal" step="any" min="0" value="${st.qty}"><button data-x="inc" aria-label="More">+</button></div></div>
    <div class="pill-row fd-qq">${quick.map(q => `<button class="pill ${+st.qty === q ? 'on' : ''}" data-x="qq" data-q="${q}">${st.u === 'g' ? q : fmtQ(q)}</button>`).join('')}</div></div>
    <div class="field"><label>Meal</label>${mealSeg()}</div>
    <button class="btn" data-x="save">${st.entry ? 'Save changes' : 'Add to ' + MEAL[st.m]}</button>
    <div class="row fd-amfoot"><button class="link" data-x="star" data-id="${f.id}">${fav ? '★ In favourites' : '☆ Add to favourites'}</button>${f.mine ? `<button class="link" data-x="editfood" data-id="${f.id}">Edit food</button>` : ''}${st.entry ? '<button class="link fd-del" data-x="del">Delete entry</button>' : ''}</div>
    ${fromWords(st.entry)}<p class="tiny" style="margin-top:8px">Per 100 ${f.ml ? 'ml' : 'g'}${f.noG ? ' (per serving)' : ''}: ${fmtK(f.k)} kcal · ${f.p} g protein · ${f.c} g carbs · ${f.f} g fat</p>`;
  }
  function quickHTML() {
    const e = st.entry;
    return head(e ? 'Edit quick add' : 'Quick add', !e) + `<p class="small muted" style="margin-bottom:12px">For when you only know the calories (a menu, a label, a guess).</p>
    <div class="field"><label>Name (optional)</label><input class="inp" id="qn" maxlength="60" placeholder="e.g. Office lunch" value="${C.esc(e && e.n !== 'Quick add' ? e.n : '')}"></div>
    <div class="grid2"><div class="field"><label>Calories (kcal)</label><input class="inp" id="qk" type="number" inputmode="numeric" min="0" value="${e ? Math.round(e.k) : ''}"></div><div class="field"><label>Protein (g)</label><input class="inp" id="qp" type="number" inputmode="decimal" min="0" value="${e && e.p ? r1(e.p) : ''}" placeholder="optional"></div>
    <div class="field"><label>Carbs (g)</label><input class="inp" id="qc" type="number" inputmode="decimal" min="0" value="${e && e.c ? r1(e.c) : ''}" placeholder="optional"></div><div class="field"><label>Fat (g)</label><input class="inp" id="qf" type="number" inputmode="decimal" min="0" value="${e && e.f ? r1(e.f) : ''}" placeholder="optional"></div></div>
    <div class="field"><label>Meal</label>${mealSeg()}</div>
    <button class="btn" data-x="qsave">${e ? 'Save changes' : 'Add'}</button>${e ? '<div class="row fd-amfoot"><button class="link fd-del" data-x="del">Delete entry</button></div>' : ''}${fromWords(e)}`;
  }
  function customHTML() {
    const c = st.editFood, per = c ? (c.noG ? 100 : c.s[0][1]) : 0, pv = k => c ? r1(c[k] * per / 100) : '';
    return head(c ? 'Edit food' : 'Create a food', true) + `<p class="small muted" style="margin-bottom:12px">Copy the numbers from the packet label (per serving), or your best estimate.</p>
    <div class="field"><label>Name</label><input class="inp" id="cn" maxlength="60" placeholder="e.g. Chocolate protein bar" value="${C.esc(c ? c.n : st.q)}"></div>
    <div class="grid2"><div class="field"><label>Serving name</label><input class="inp" id="cs" maxlength="30" value="${C.esc(c ? c.s[0][0] : '1 serving')}"></div><div class="field"><label>Serving size (g)</label><input class="inp" id="cg" type="number" inputmode="decimal" min="0" placeholder="optional" value="${c && !c.noG ? c.s[0][1] : ''}"></div>
    <div class="field"><label>Calories (kcal)</label><input class="inp" id="ck" type="number" inputmode="decimal" min="0" value="${pv('k')}"></div><div class="field"><label>Protein (g)</label><input class="inp" id="cp" type="number" inputmode="decimal" min="0" value="${pv('p')}"></div>
    <div class="field"><label>Carbs (g)</label><input class="inp" id="cc" type="number" inputmode="decimal" min="0" value="${pv('c')}" placeholder="optional"></div><div class="field"><label>Fat (g)</label><input class="inp" id="cf" type="number" inputmode="decimal" min="0" value="${pv('f')}" placeholder="optional"></div></div>
    <p class="tiny" style="margin:-4px 0 12px">All values are for one serving.</p>
    <button class="btn" data-x="csave">${c ? 'Save food' : 'Save & choose amount'}</button>${c ? '<div class="row fd-amfoot"><button class="link fd-del" data-x="cdel">Delete this food</button></div>' : ''}`;
  }
  const draw = () => {
    box.innerHTML = st.view === 'search' ? searchHTML() : st.view === 'amount' ? amountHTML() : st.view === 'quick' ? quickHTML() : customHTML();
    if (st.view === 'search') { const q = $('#fq', box); if (q && !st.noFocus) setTimeout(() => q.focus({ preventScroll: true }), st.first ? 350 : 30); st.first = false; st.noFocus = false; }
    if (st.view === 'quick' && !st.entry) setTimeout(() => $('#qk', box)?.focus(), 300);
  };
  const refreshList = () => { const el = $('#fres', box); if (el) el.innerHTML = listHTML(); };
  const preview = () => { const v = calc(st.food, +st.qty || 0, st.g); $('#fk', box).textContent = fmtK(v.k); $('#fp', box).textContent = r1(v.p); $('#fc', box).textContent = r1(v.c); $('#ff', box).textContent = r1(v.f); $$('.fd-qq .pill', box).forEach(b => b.classList.toggle('on', +b.dataset.q === +st.qty)); };
  function pick(id) {
    const S = s(), f = getFood(S, id); if (!f) return;
    st.food = f; st.view = 'amount';
    const rec = F(S).recent.find(r => r.id === id), hint = st.hint;
    const sv = rec && (rec.u === 'g' ? !f.noG : f.s.find(x => x[0] === rec.u));
    if (hint?.qty && hint.grams && !f.noG) { st.u = 'g'; st.g = 1; st.qty = hint.qty; }
    else if (sv) { st.u = rec.u; st.g = rec.u === 'g' ? 1 : sv[1]; st.qty = hint?.qty && !hint.grams ? hint.qty : rec.q || 1; }
    else { st.u = f.s[0][0]; st.g = f.s[0][1]; st.qty = hint?.qty && !hint.grams ? hint.qty : 1; }
    draw();
  }
  if (entry) {
    const f = entry.fid && getFood(s(), entry.fid);
    if (f && entry.u) { st.food = f; st.view = 'amount'; st.u = entry.u === 'ml' ? 'g' : entry.u; st.g = entry.u === 'g' || entry.u === 'ml' ? 1 : (f.s.find(x => x[0] === entry.u)?.[1] || entry.g || 1); st.qty = entry.q; }
    else if (entry.fid && entry.u) { // food no longer exists (deleted custom food): scale stored totals
      const per = { id: entry.fid, n: entry.n, k: entry.k / entry.q * 100 / (entry.g || 1), p: entry.p / entry.q * 100 / (entry.g || 1), c: entry.c / entry.q * 100 / (entry.g || 1), f: entry.f / entry.q * 100 / (entry.g || 1), s: [[entry.u, entry.g || 1]], noG: true, gone: 1 };
      st.food = per; st.view = 'amount'; st.u = entry.u; st.g = entry.g || 1; st.qty = entry.q;
    } else st.view = 'quick';
  } else if (fid) { st.first = true; pick(fid); }
  st.first = true;
  if (!fid || entry) draw();

  const commitEntry = e => {
    if (st.entry) {
      mutate(S => { const L = F(S).log[st.d] || []; const i = L.findIndex(x => x.i === st.entry.i); if (i >= 0) L[i] = { ...L[i], ...e }; if (e.fid) { const f = F(S); f.recent = [{ id: e.fid, u: e.u, q: e.q }, ...f.recent.filter(r => r.id !== e.fid)]; } syncDay(S, st.d); });
      toast('Updated ✓'); haptic(10); render(); sh.close(); return;
    }
    addEntries(st.d, [e]); st.added.push(e); haptic(12);
    toast(`Added ${e.n.length > 28 ? e.n.slice(0, 26) + '…' : e.n} · ${fmtK(e.k)} kcal`);
    render(); st.view = 'search'; st.q = ''; st.hint = null; st.food = null; draw();
  };
  box.addEventListener('input', e => {
    if (e.target.id === 'fq') { st.q = e.target.value; const h = parseQuery(st.q); st.hint = h.qty ? h : null; refreshList(); }
    if (e.target.id === 'fqty') { st.qty = Math.max(0, parseFloat(e.target.value.replace(',', '.')) || 0); preview(); }
  });
  box.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.id === 'fq') { const b = $('.fd-pick', box); if (b) { e.preventDefault(); b.click(); } } if (e.key === 'Enter' && e.target.id === 'fqty') { e.preventDefault(); $('[data-x=save]', box)?.click(); } });
  box.addEventListener('click', async ev => {
    const b = ev.target.closest('[data-x]'); if (!b) return;
    const x = b.dataset.x, S = s();
    if (x === 'close') return sh.close();
    if (x === 'back') { st.view = 'search'; st.food = null; st.editFood = null; return draw(); }
    if (x === 'meal') { st.m = b.dataset.m; $$('.fd-mseg button', box).forEach(y => y.classList.toggle('on', y.dataset.m === st.m)); const h2 = $('.fd-head h2', box); if (st.view === 'search' && h2) h2.textContent = 'Add to ' + MEAL[st.m]; const sv = $('[data-x=save]', box); if (sv && !st.entry) sv.textContent = 'Add to ' + MEAL[st.m]; return; }
    // new list content starts at its top (tabs, "‹ All categories" and the heading must not stay scrolled away)
    if (x === 'tab') { st.tab = b.dataset.t; st.cat = null; refreshList(); const l = $('.fd-list', box); if (l) l.scrollTop = 0; return; }
    if (x === 'cat') { st.cat = b.dataset.c || null; refreshList(); const l = $('.fd-list', box); if (l) l.scrollTop = 0; l?.scrollIntoView?.({ block: 'nearest' }); return; }
    if (x === 'pick') return pick(b.dataset.id);
    if (x === 'star') { const id = b.dataset.id; let on; mutate(T => { const f = F(T); on = !f.fav.includes(id); f.fav = on ? [id, ...f.fav].slice(0, LIM.fav) : f.fav.filter(y => y !== id); }); haptic(8); toast(on ? 'Added to favourites ★' : 'Removed from favourites'); if (st.view === 'amount') { b.textContent = on ? '★ In favourites' : '☆ Add to favourites'; } else refreshList(); return; }
    if (x === 'unit') { st.u = b.dataset.u; st.g = +b.dataset.g; st.qty = st.u === 'g' ? Math.round(st.food.s[0][1]) : 1; return draw(); }
    if (x === 'inc' || x === 'dec') { const step = st.u === 'g' ? (st.qty >= 100 ? 25 : 10) : (st.qty >= 3 ? 1 : .5); st.qty = Math.max(0, r1((+st.qty || 0) + (x === 'inc' ? step : -step))); $('#fqty', box).value = st.qty; return preview(); }
    if (x === 'qq') { st.qty = +b.dataset.q; $('#fqty', box).value = st.qty; return preview(); }
    if (x === 'save') {
      const q = +st.qty; if (!(q > 0)) return toast('Enter an amount');
      if (st.u === 'g' ? q > 5000 : q > 50) return toast('That looks too large — check the amount');
      const f = st.food, v = calc(f, q, st.g);
      return commitEntry({ m: st.m, fid: f.gone ? st.entry.fid : f.id, n: f.n, q: r1(q), u: st.u === 'g' ? (f.ml ? 'ml' : 'g') : st.u, g: st.g, ...v });
    }
    if (x === 'scan') { import('./barcode.js').then(M => M.openScanner({ d: st.d, m: st.m, onAdded: () => sh.close() })); return; } // packaged food barcode
    if (x === 'snap') { import('./snap.js').then(M => M.openSnap({ d: st.d, m: st.m, onAdded: () => { render(); sh.close(); } })); return; } // optional AI photo estimate
    if (x === 'describe' || x === 'redesc') { const e0 = st.entry; import('./describe.js').then(M => M.openDescribe({ d: st.d, m: x === 'redesc' ? e0.m : st.m, text: x === 'redesc' ? e0.note : b.dataset.t || '', replace: x === 'redesc' ? e0.dg : null, onAdded: () => sh.close() })); if (x === 'redesc') sh.close(); return; } // plain-words meal (js/describe.js)
    if (x === 'quick') { st.view = 'quick'; st.entry = null; return draw(); }
    if (x === 'qsave') {
      const k = +$('#qk', box).value, p = Math.max(0, +$('#qp', box).value || 0), c = Math.max(0, +$('#qc', box).value || 0), fa = Math.max(0, +$('#qf', box).value || 0);
      if (!(k >= 0) || (!k && !p)) return toast('Enter calories');
      if (k > 5000 || p > 400) return toast('That looks too large — check the numbers');
      return commitEntry({ m: st.m, fid: null, n: $('#qn', box).value.trim() || 'Quick add', q: 1, u: '', g: 1, k: Math.round(k), p: r1(p), c: r1(c), f: r1(fa) });
    }
    if (x === 'new') { st.view = 'custom'; st.editFood = null; return draw(); }
    if (x === 'editfood') { st.editFood = getFood(S, b.dataset.id); st.view = 'custom'; return draw(); }
    if (x === 'csave') {
      const n = $('#cn', box).value.trim(), sl = $('#cs', box).value.trim() || '1 serving', g = Math.max(0, +$('#cg', box).value || 0);
      const k = +$('#ck', box).value, p = Math.max(0, +$('#cp', box).value || 0), c = Math.max(0, +$('#cc', box).value || 0), fa = Math.max(0, +$('#cf', box).value || 0); // never negative macros
      if (!n) return toast('Give it a name'); if (!(k > 0) && !p) return toast('Enter the calories');
      if (k > 3000 || (g && g > 3000)) return toast('That looks too large — check the numbers');
      const mul = g ? 100 / g : 1;
      const food = { id: st.editFood?.id || 'u_' + uid(), n: n.slice(0, 60), k: r1(k * mul), p: r1(p * mul), c: r1(c * mul), f: r1(fa * mul), s: [[sl.slice(0, 30), g || 100]], noG: !g, mine: 1, cat: 'mine' };
      if (F(S).custom.length >= LIM.custom && !st.editFood) return toast('You have a lot of custom foods — delete some first');
      mutate(T => { const f = F(T), i = f.custom.findIndex(y => y.id === food.id); if (i >= 0) f.custom[i] = food; else f.custom.unshift(food); });
      toast(st.editFood ? 'Food updated ✓' : 'Food saved ✓'); st.editFood = null; return pick(food.id);
    }
    if (x === 'cdel') {
      const id = st.editFood.id; if (!(await confirmSheet({ title: 'Delete this food?', body: 'Entries you already logged keep their numbers.', ok: 'Delete', danger: true }))) return;
      mutate(T => { const f = F(T); f.custom = f.custom.filter(y => y.id !== id); f.fav = f.fav.filter(y => y !== id); f.recent = f.recent.filter(y => y.id !== id); });
      st.editFood = null; st.view = 'search'; st.tab = 'mine'; st.food = null; render(); return draw();
    }
    if (x === 'del') {
      const id = st.entry.i;
      mutate(T => { const L = F(T).log[st.d] || []; F(T).log[st.d] = L.filter(y => y.i !== id); syncDay(T, st.d); });
      toast('Entry deleted'); haptic(10); render(); return sh.close();
    }
  });
  return sh;
}

// ---------- compact text for AI coach & history export ----------
export function foodCompact(s, d) {
  const L = dayEntries(s, d); if (!L.length) return '';
  return MEALS.map(([m, n]) => { const E = L.filter(e => e.m === m); return E.length ? n[0] + ': ' + E.map(e => `${e.n}${amountTxt(e) ? ' ' + amountTxt(e) : ''} (${Math.round(e.k)} kcal, ${r1(e.p)}g P)`).join('; ') : ''; }).filter(Boolean).join(' | ');
}
export function frequentFoods(s, n = 15) {
  const c = {}; Object.values(F(s).log).forEach(L => L.forEach(e => { if (e.fid || e.n) { const k = e.n; c[k] = (c[k] || 0) + 1; } }));
  return Object.entries(c).sort((a, b) => b[1] - a[1]).slice(0, n);
}

// ---------- actions ----------
const routeDay = () => { const m = location.hash.match(/^#\/food\/(\d{4}-\d{2}-\d{2})/); return m ? m[1] : C.dayKey(); };
A.foodDay = t => { const d = t.dataset.d, today = C.dayKey(); if (d > today) return; haptic(6); go(d === today ? '/food' : '/food/' + d); };
A.foodAdd = t => { const d = t.dataset.d || routeDay(); if (!location.hash.startsWith('#/food')) go(d === C.dayKey() ? '/food' : '/food/' + d); openFoodSheet({ d, m: t.dataset.m, tab: t.dataset.tab || 'recent' }); };
A.foodDescribe = t => { const d = t.dataset.d || routeDay(); if (!location.hash.startsWith('#/food')) go(d === C.dayKey() ? '/food' : '/food/' + d); import('./describe.js').then(M => M.openDescribe({ d, m: t.dataset.m })); };
A.foodQuick = t => openFoodSheet({ d: t.dataset.d || routeDay(), view: 'quick' });
A.foodNew = t => openFoodSheet({ d: t.dataset.d || routeDay(), view: 'custom' });
A.foodEdit = t => { const d = routeDay(), e = dayEntries(getState(), d).find(x => x.i === t.dataset.i); if (e) openFoodSheet({ d, entry: e }); };
function copyFrom(d, m) {
  const src = dayEntries(getState(), C.addDays(d, -1)).filter(e => !m || e.m === m);
  if (!src.length) return toast('Nothing to copy');
  addEntries(d, src.map(({ i, t, ...e }) => e)); const tt = totals(src);
  toast(`Copied ${src.length} item${src.length === 1 ? '' : 's'} · ${fmtK(tt.k)} kcal`); haptic(12); render();
}
A.foodCopyMeal = t => copyFrom(t.dataset.d, t.dataset.m);
A.foodCopyDay = async t => {
  const d = t.dataset.d, n = dayEntries(getState(), d).length;
  if (n && !(await confirmSheet({ title: 'Copy the previous day?', body: `This adds the previous day's items to this day. You already have ${n} item${n === 1 ? '' : 's'} here — they stay.`, ok: 'Copy' }))) return;
  copyFrom(d);
};
