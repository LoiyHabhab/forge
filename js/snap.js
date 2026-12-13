// "Snap your meal" (optional AI): photo → shrunk on the phone (≤784 px JPEG) → Claude estimates items, grams and macros
// → editable list → the user confirms → normal diary entries. The photo only lives in memory for this request.
import { $, sheet, toast, haptic } from './ui.js';
import { getState, mutate } from './store.js';
import * as C from './calc.js';
import * as AI from './ai.js';
import { mascotSVG } from './mascot.js';
import { FOOD } from './fooddb.js';
import { matchName } from './describe.js';
import { MEALS, F, addEntries } from './food.js';

const MEAL = Object.fromEntries(MEALS), r1 = v => Math.round(v * 10) / 10;
const CONF = { high: ['High', 'good'], medium: ['Medium', 'warn'], low: ['Low', 'bad'] };

// Shrink to ≤ max px on the long side and re-encode as JPEG (also drops EXIF/location metadata). Image input costs
// ceil(w/28)·ceil(h/28) tokens: 784×588 = 588 tokens vs 1036 at 1024×768 — still plenty to tell foods, plate and cutlery apart.
export async function shrink(file, max = 784, q = 0.82) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image(); img.src = url; await img.decode();
    const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight)), w = Math.max(1, Math.round(img.naturalWidth * k)), h = Math.max(1, Math.round(img.naturalHeight * k));
    const c = document.createElement('canvas'); c.width = w; c.height = h; c.getContext('2d').drawImage(img, 0, 0, w, h);
    const data = c.toDataURL('image/jpeg', q); c.width = c.height = 0;
    return { b64: data.slice(data.indexOf(',') + 1), url: data, w, h };
  } finally { URL.revokeObjectURL(url); }
}
const findFood = (s, id) => FOOD[id] || F(s).custom.find(f => f.id === id) || null;
// The photo request carries no food list (it would triple its size); each item is matched to the database here by name and
// accepted only if plausible: energy density within ±30% of the model's own estimate.
function match(s, it) {
  const f = (it.dbId && findFood(s, it.dbId)) || matchName(s, it.name); if (!f || f.noG || !(it.grams > 0)) return null;
  if (it.kcal > 0) { const ratio = (f.k / 100) / (it.kcal / it.grams); if (ratio < 0.77 || ratio > 1.3) return null; }
  return f;
}
function macros(it) {
  const g = Math.max(0, +it.g || 0);
  if (it.food) return { k: r1(it.food.k * g / 100), p: r1(it.food.p * g / 100), c: r1(it.food.c * g / 100), f: r1(it.food.f * g / 100) };
  const per = it.g0 > 0 ? g / it.g0 : 0; return { k: r1(it.kcal * per), p: r1(it.protein * per), c: r1(it.carbs * per), f: r1(it.fat * per) };
}

export function openSnap({ d = C.dayKey(), m = 's', onAdded } = {}) {
  if (!AI.hasKey()) return toast(AI.errText({ code: 'no_key' }));
  const st = { view: getState().settings.aiSnapOk ? 'pick' : 'consent', m, items: [], note: '', img: null, ctrl: null, err: null };
  const sh = sheet('<div class="sn-sh"></div>', { label: 'Snap your meal', onClose: () => { st.ctrl?.abort(); st.img = null; } });
  sh.el.classList.add('fd-sheet');
  const box = $('.sn-sh', sh.el);
  const head = t => `<div class="row sp fd-head"><h2 class="grow">${t}</h2><button class="iconbtn" data-x="close" aria-label="Close">✕</button></div>`;
  const mealSeg = () => `<div class="seg fd-mseg">${MEALS.map(([k, n]) => `<button class="${st.m === k ? 'on' : ''}" data-x="meal" data-m="${k}">${n}</button>`).join('')}</div>`;
  const pickers = `<div class="sn-pick"><label class="sn-btn"><span aria-hidden="true">📷</span><b>Take a photo</b><input type="file" accept="image/*" capture="environment" hidden data-f></label><label class="sn-btn"><span aria-hidden="true">🖼️</span><b>Choose from gallery</b><input type="file" accept="image/*" hidden data-f></label></div>`;
  const total = () => st.items.reduce((a, it) => { const v = macros(it); a.k += v.k; a.p += v.p; return a; }, { k: 0, p: 0 });
  const itemRow = (it, i) => { const v = macros(it), [cl, cc] = CONF[it.confidence] || CONF.low; return `<div class="sn-item" data-i="${i}"><div class="row sp" style="gap:8px"><input class="inp sn-name" data-e="name" value="${C.esc(it.n)}" maxlength="60" aria-label="Food name"><button class="iconbtn" data-x="rm" data-i="${i}" aria-label="Remove ${C.esc(it.n)}">✕</button></div>
    <div class="row sp sn-meta"><span class="chip ${cc}" title="How sure the estimate is">${cl} confidence</span><span class="tiny">${it.food ? (it.n === it.food.n ? 'From food database' : 'Numbers from: ' + C.esc(it.food.n)) : 'AI estimate'}</span></div>
    <div class="row sp" style="gap:10px"><div class="num sn-g"><button data-x="dec" data-i="${i}" aria-label="Less">−</button><input type="number" inputmode="decimal" min="0" step="any" data-e="g" value="${Math.round(it.g)}" aria-label="Grams"><button data-x="inc" data-i="${i}" aria-label="More">+</button></div><span class="small muted">${it.food?.ml ? 'ml' : 'g'}</span><div class="sn-k grow"><b data-k>${Math.round(v.k)}</b> kcal<span class="tiny" data-p> · ${r1(v.p)} g protein</span></div></div></div>`; };
  const draw = () => {
    if (st.view === 'consent') box.innerHTML = head('Snap your meal') + `<div class="mz-row" style="margin-bottom:12px">${mascotSVG('think', { size: 64 })}<p class="small grow">Take a photo of your plate and the AI coach estimates what's on it. You check and edit everything before it's added.</p></div>
      <div class="card sn-consent"><b>Before you start</b><ul class="dots small"><li>The photo is shrunk on this phone and sent <b>only to Anthropic</b> (Claude), once, to make the estimate.</li><li>Forge <b>never stores</b> the photo — it is discarded as soon as the estimate is back.</li><li>Photo estimates are rough (often ±20–30%, more for sauces and oil). Adjust the grams if you know better.</li><li>Uses your API key; about ${AI.cents(AI.snapEstimate())} per photo.</li></ul></div>
      <button class="btn" data-x="agree">Got it — continue</button>`;
    else if (st.view === 'pick') box.innerHTML = head('Snap your meal') + `<p class="small muted" style="margin-bottom:12px">Shoot from above with the whole plate in view. A fork or hand in the picture helps judge portion size.</p>${pickers}${st.err ? `<div class="tip warn" role="alert" style="margin-top:12px">${C.esc(st.err)}</div>` : ''}<p class="tiny" style="margin-top:12px">🔒 Sent only to Anthropic for this estimate, never stored by Forge.</p>`;
    else if (st.view === 'busy') box.innerHTML = head('Looking at your meal…') + `<div class="sn-busy">${st.img ? `<img src="${st.img}" alt="Your meal photo" class="sn-img">` : ''}<div class="sn-scan" aria-hidden="true"></div></div><p class="small muted" style="text-align:center;margin:10px 0" id="sn-st" aria-live="polite">${C.esc(st.status || 'Estimating foods and portions… (5–15 s)')}</p><button class="btn sec" data-x="cancel">Cancel</button>`;
    else if (st.view === 'none') box.innerHTML = head('No food found') + `<div class="fd-empty">${mascotSVG('think', { size: 70 })}<p>${C.esc(st.note || "I couldn't spot any food in that photo.")}</p></div>${pickers}`;
    else {
      const t = total();
      box.innerHTML = head('Check the estimate') + `<div class="row sn-top">${st.img ? `<img src="${st.img}" alt="Your meal photo" class="sn-thumb">` : ''}<div class="grow"><span class="chip warn">Estimate</span><div class="sn-tot"><b id="sn-tk">${Math.round(t.k)}</b> kcal · <b id="sn-tp">${Math.round(t.p)}</b> g protein</div><p class="tiny">${C.esc(st.note || 'Check the portions — you know your plate better than the camera does.')}</p></div></div>
      <div class="sn-list">${st.items.length ? st.items.map(itemRow).join('') : '<p class="small muted" style="padding:12px 0">All items removed.</p>'}</div>
      <div class="field"><label>Meal</label>${mealSeg()}</div>
      <button class="btn" data-x="add" ${st.items.length ? '' : 'disabled'}>Add ${st.items.length} item${st.items.length === 1 ? '' : 's'} to ${MEAL[st.m]}</button>
      <div class="row fd-amfoot"><button class="link" data-x="retake">Retake photo</button><span class="tiny">Photo is not saved.</span></div>`;
    }
  };
  const refreshTotals = () => { const t = total(); const k = $('#sn-tk', box), p = $('#sn-tp', box); if (k) k.textContent = Math.round(t.k); if (p) p.textContent = Math.round(t.p); };
  const refreshRow = i => { const row = $(`.sn-item[data-i="${i}"]`, box), v = macros(st.items[i]); if (!row) return; $('[data-k]', row).textContent = Math.round(v.k); $('[data-p]', row).textContent = ` · ${r1(v.p)} g protein`; refreshTotals(); };

  async function run(file) {
    if (!file) return;
    if (!/^image\//.test(file.type || 'image/')) { st.err = 'That file is not a photo.'; return draw(); }
    let img; try { img = await shrink(file); } catch (e) { st.err = "Couldn't read that photo — try another one (JPEG or PNG)."; st.view = 'pick'; return draw(); }
    st.img = img.url; st.view = 'busy'; st.err = null; st.status = ''; draw();
    st.ctrl = new AbortController();
    try {
      const r = await AI.snapMeal(img.b64, { signal: st.ctrl.signal, onRetry: (c, ms) => { const el = $('#sn-st', box); if (el) el.textContent = `Anthropic is busy — retrying in ${Math.round(ms / 1000)} s…`; } });
      img = null; // drop our reference to the encoded photo
      if (!sh.el.isConnected) return;
      st.note = r.note;
      if (!r.isFood) { st.view = 'none'; return draw(); }
      const S = getState();
      st.items = r.items.map(x => { const food = match(S, x); return { n: food ? food.n : x.name, aiName: x.name, food, g: x.grams || 100, g0: x.grams || 100, kcal: x.kcal, protein: x.protein, carbs: x.carbs, fat: x.fat, confidence: x.confidence }; });
      st.view = 'edit'; haptic(12); draw();
    } catch (e) {
      if (!sh.el.isConnected || e.code === 'aborted') { if (sh.el.isConnected) { st.view = 'pick'; st.img = null; draw(); } return; }
      st.view = 'pick'; st.img = null; st.err = AI.errText(e); draw();
    } finally { st.ctrl = null; }
  }
  box.addEventListener('change', e => { if (e.target.matches('[data-f]')) { const f = e.target.files?.[0]; e.target.value = ''; run(f); } });
  box.addEventListener('input', e => {
    const row = e.target.closest('.sn-item'); if (!row) return; const i = +row.dataset.i, it = st.items[i];
    if (e.target.dataset.e === 'g') { it.g = Math.max(0, Math.min(3000, parseFloat(String(e.target.value).replace(',', '.')) || 0)); refreshRow(i); }
    if (e.target.dataset.e === 'name') { const v = e.target.value.trim(); it.n = v || it.aiName; if (it.food && v !== it.food.n) { /* renamed: keep the matched numbers, custom label */ } }
  });
  box.addEventListener('click', e => {
    const b = e.target.closest('[data-x]'); if (!b) return;
    const x = b.dataset.x, i = +b.dataset.i;
    if (x === 'close') return sh.close();
    if (x === 'agree') { mutate(s => { s.settings.aiSnapOk = Date.now(); }); st.view = 'pick'; return draw(); }
    if (x === 'cancel') { st.ctrl?.abort(); return; }
    if (x === 'retake') { st.view = 'pick'; st.items = []; st.img = null; return draw(); }
    if (x === 'meal') { st.m = b.dataset.m; return draw(); }
    if (x === 'rm') { st.items.splice(i, 1); haptic(6); return draw(); }
    if (x === 'inc' || x === 'dec') { const it = st.items[i], step = it.g >= 100 ? 25 : 10; it.g = Math.max(0, Math.round(it.g + (x === 'inc' ? step : -step))); const inp = $(`.sn-item[data-i="${i}"] [data-e=g]`, box); if (inp) inp.value = it.g; return refreshRow(i); }
    if (x === 'add') {
      const list = st.items.filter(it => it.g > 0);
      if (!list.length) return toast('Enter the grams for at least one item');
      const entries = list.map(it => { const v = macros(it); return it.food ? { m: st.m, fid: it.food.id, n: it.n, q: Math.round(it.g), u: it.food.ml ? 'ml' : 'g', g: 1, ...v, est: 1 } : { m: st.m, fid: null, n: it.n, q: Math.round(it.g), u: 'g', g: 1, ...v, est: 1 }; });
      addEntries(d, entries); haptic(20);
      const t = entries.reduce((a, e) => a + e.k, 0);
      toast(`Added ${entries.length} item${entries.length === 1 ? '' : 's'} · ${Math.round(t)} kcal`);
      st.img = null; sh.close(); onAdded?.(entries); return;
    }
  });
  draw();
  return sh;
}
