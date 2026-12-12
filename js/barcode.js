// Barcode scanning for packaged food (food diary). Camera -> BarcodeDetector (Chromium/Android WebView) or the pure-JS
// EAN/UPC reader in ean.js -> lookup: your own foods -> local cache (works offline) -> Open Food Facts.
// Only the barcode number is sent to Open Food Facts (no account, no personal data). OFF data is crowd-sourced, so the
// values are labelled as an estimate, sanity-checked (kcal vs macros, kJ vs kcal, >100 g per 100 g) and editable.
// Data © Open Food Facts contributors, licensed under the Open Database License (ODbL).
import { $, $$, I, toast, sheet, haptic, beep } from './ui.js';
import { getState, mutate } from './store.js';
import * as C from './calc.js';
import { render } from './core.js';
import { MEALS, F, addEntries, defMeal, openFoodSheet } from './food.js';
import { mascotSVG } from './mascot.js';
import * as E from './ean.js';

export const OFF_CREDIT = 'Packaged-food data: © Open Food Facts contributors, ODbL';
const EST_LABEL = 'Estimate from Open Food Facts (crowd-sourced)';
const API = 'https://world.openfoodfacts.org/api/v2/product/';
const FIELDS = 'product_name,product_name_en,generic_name,brands,nutriments,serving_size,serving_quantity,quantity,image_front_small_url';
// Browsers can't set User-Agent, so the app identifies itself with OFF's app_name/app_version parameters (no user id).
const APP_Q = 'app_name=Forge-Gym-App&app_version=1.0';
const CKEY = 'forge.bc.v1', CMAX = 200;
const MEAL = Object.fromEntries(MEALS);
const r1 = v => Math.round(v * 10) / 10;
const fmtK = v => Math.round(v).toLocaleString();
const num = v => { const n = typeof v === 'string' ? parseFloat(v.replace(',', '.')) : +v; return Number.isFinite(n) ? n : null; };
export const BC_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M3 7V5a2 2 0 012-2h2M17 3h2a2 2 0 012 2v2M21 17v2a2 2 0 01-2 2h-2M7 21H5a2 2 0 01-2-2v-2"/><path d="M7 8v8M10 8v8M13.5 8v8M17 8v8" stroke-width="1.6"/></svg>';
const TORCH = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 2h8l-1 6H9zM9 8l1 14h4l1-14"/><path d="M12 13v3"/></svg>';

// ---------- local cache (bounded LRU, separate from app state so backups stay small) ----------
function cRead() { try { const o = JSON.parse(localStorage.getItem(CKEY) || '{}'); return o && typeof o === 'object' && !Array.isArray(o) ? o : {}; } catch (e) { return {}; } }
function cWrite(o) {
  const ks = Object.keys(o);
  if (ks.length > CMAX) ks.sort((a, b) => (o[a].t || 0) - (o[b].t || 0)).slice(0, ks.length - CMAX).forEach(k => delete o[k]);
  try { localStorage.setItem(CKEY, JSON.stringify(o)); } catch (e) { /* storage full: cache is optional */ }
}
export function cacheGet(code) { const o = cRead(), e = o[code]; if (!e?.p) return null; e.t = Date.now(); cWrite(o); return e.p; }
export function cachePut(p) { const o = cRead(); o[p.code] = { p, t: Date.now() }; cWrite(o); }
export const cacheSize = () => Object.keys(cRead()).length;

// ---------- Open Food Facts -> internal product ----------
function parseQty(s) { // "400 g", "1,5 l", "33 cl" -> { g, ml }; multipacks ("6 x 330 ml") are ignored
  const m = String(s || '').toLowerCase().match(/^\s*(\d+(?:[.,]\d+)?)\s*(kg|g|gr|ml|cl|l)\b/); if (!m || /\d\s*x\s*\d/.test(s)) return null;
  const v = parseFloat(m[1].replace(',', '.')), u = m[2], mul = { kg: 1000, g: 1, gr: 1, ml: 1, cl: 10, l: 1000 }[u];
  return v > 0 ? { g: v * mul, ml: /l$/.test(u) } : null;
}
/** Normalise an OFF v2 product into { code, n, brand, img, k,p,c,f,fib,alc (per 100 g/ml), ml, serv: [label, g]?, pack, notes, issues }. */
export function fromOFF(code, prod) {
  const nm = prod.nutriments || {}, sq = num(prod.serving_quantity);
  const per100 = key => { const a = num(nm[key + '_100g']); if (a != null) return a; const s = num(nm[key + '_serving']); return s != null && sq > 0 ? s * 100 / sq : null; };
  const notes = [];
  let k = per100('energy-kcal');
  const kj = per100('energy-kj') ?? per100('energy'); // OFF's plain "energy" is always normalised to kJ
  const p = per100('proteins'), c = per100('carbohydrates'), f = per100('fat'), fib = per100('fiber'), alc = per100('alcohol');
  const fromMac = p != null || c != null || f != null ? 4 * (p || 0) + 4 * (c || 0) + 9 * (f || 0) + 2 * (fib || 0) + 7 * (alc || 0) : null;
  const issues = [];
  if (k == null && kj != null) { k = kj / 4.184; notes.push('Calories converted from kJ.'); }
  else if (k != null && kj != null && k > 20 && Math.abs(kj / 4.184 - k) > Math.max(15, k * .15)) issues.push(`The label's kJ (${fmtK(kj)}) and kcal (${fmtK(k)}) don't agree.`);
  if (k == null && fromMac != null) { k = fromMac; notes.push('Calories estimated from protein, carbs and fat.'); }
  const qty = parseQty(prod.quantity), sz = parseQty(prod.serving_size);
  const ml = !!(qty?.ml || sz?.ml);
  const unit = ml ? 'ml' : 'g';
  let serv = null;
  if (sq > 0 && sq <= 2000) serv = [`1 serving (${r1(sq)} ${unit})`, r1(sq)];
  const pack = qty && qty.g > 0 && qty.g <= 3000 && (!serv || Math.abs(qty.g - serv[1]) > 1) ? r1(qty.g) : null;
  const name = String(prod.product_name || prod.product_name_en || prod.generic_name || '').trim();
  const brand = String(prod.brands || '').split(',')[0].trim();
  const out = { code, n: name || 'Unnamed product', brand, img: /^https:\/\//.test(prod.image_front_small_url || '') ? prod.image_front_small_url : '', k, p, c, f, fib, alc, kj, ml, serv, pack, qtyTxt: String(prod.quantity || '').slice(0, 30), notes, issues, src: 'off' };
  out.issues = issues.concat(sanity(out, fromMac));
  return out;
}
/** Plausibility checks on per-100 g values. Returns human-readable problems (empty = looks fine). */
export function sanity(x, fromMac = 4 * (x.p || 0) + 4 * (x.c || 0) + 9 * (x.f || 0) + 2 * (x.fib || 0) + 7 * (x.alc || 0)) {
  const out = [], k = x.k;
  if ([x.k, x.p, x.c, x.f].some(v => v != null && v < 0)) out.push('Some values are negative.');
  if (k == null) out.push('No calorie information.');
  else if (k > 900) out.push(`${fmtK(k)} kcal per 100 ${x.ml ? 'ml' : 'g'} is more than pure fat — probably a typo or per-pack value.`);
  const mass = (x.p || 0) + (x.c || 0) + (x.f || 0);
  if (mass > 105) out.push(`Protein + carbs + fat add up to ${fmtK(mass)} g per 100 ${x.ml ? 'ml' : 'g'}, which isn't possible.`);
  if (k != null && fromMac != null && (x.p != null || x.c != null || x.f != null)) {
    const d = Math.abs(k - fromMac);
    if (d > Math.max(40, k * .2)) out.push(`Calories (${fmtK(k)}) don't match protein/carbs/fat (≈${fmtK(fromMac)} kcal per 100 ${x.ml ? 'ml' : 'g'}).`);
  }
  if (k != null && x.p == null && x.c == null && x.f == null) out.push('Protein, carbs and fat are missing.');
  return out;
}

// ---------- lookup: own foods -> cache -> network ----------
export const myFoodFor = (s, code) => F(s).custom.find(x => x.bc === code) || null;
export async function lookup(code, { timeout = 9000 } = {}) {
  const S = getState(), mine = myFoodFor(S, code); if (mine) return { status: 'mine', food: mine };
  const hit = cacheGet(code); if (hit) return { status: 'ok', p: hit, cached: true };
  if (navigator.onLine === false) return { status: 'offline' };
  const ac = typeof AbortController === 'function' ? new AbortController() : null, tm = setTimeout(() => ac?.abort(), timeout);
  try {
    const r = await fetch(`${API}${code}.json?fields=${FIELDS}&${APP_Q}`, { signal: ac?.signal, headers: { Accept: 'application/json' }, credentials: 'omit', referrerPolicy: 'no-referrer' });
    if (r.status === 404) return { status: 'notfound' };
    if (!/json/i.test(r.headers.get('content-type') || '')) return { status: navigator.onLine === false ? 'offline' : 'error' }; // e.g. a captive portal or the SW's offline page
    if (r.status === 429) return { status: 'error', why: 'Open Food Facts is busy — try again in a minute.' };
    if (!r.ok) return { status: 'error' };
    const j = await r.json();
    if (!j || j.status === 0 || !j.product) return { status: 'notfound' };
    const p = fromOFF(code, j.product); cachePut(p);
    return { status: 'ok', p };
  } catch (e) {
    return { status: navigator.onLine === false || e?.name === 'TypeError' ? 'offline' : e?.name === 'AbortError' ? 'timeout' : 'error' };
  } finally { clearTimeout(tm); }
}

// ---------- scanner overlay ----------
const hasDetector = () => typeof window.BarcodeDetector === 'function' && !window.__forgeJsBarcode;
async function makeDetector() {
  if (!hasDetector()) return null;
  try {
    const want = ['ean_13', 'ean_8', 'upc_a', 'upc_e'], sup = await window.BarcodeDetector.getSupportedFormats?.() || want, f = want.filter(x => sup.includes(x));
    return f.length ? new window.BarcodeDetector({ formats: f }) : null;
  } catch (e) { return null; }
}
const upcE2A = c => { // UPC-E (8 digits, number system 0/1) -> UPC-A, so BarcodeDetector's upc_e results can be looked up
  if (!/^[01]\d{7}$/.test(c)) return c; const d = c.slice(1, 7), l = d[5]; let m;
  if (l < '3') m = d.slice(0, 2) + l + '0000' + d.slice(2, 5); else if (l === '3') m = d.slice(0, 3) + '00000' + d.slice(3, 5); else if (l === '4') m = d.slice(0, 4) + '00000' + d[4]; else m = d.slice(0, 5) + '0000' + l;
  return c[0] + m + c[7];
};

/** Open the full-screen scanner. Calls back into the product sheet once a code is read or typed. */
export function openScanner({ d = C.dayKey(), m, onAdded } = {}) {
  m = m || defMeal();
  const prevBack = window.__forgeBack;
  let stream = null, timer = null, dead = false, last = null, track = null, torchOn = false, t0 = Date.now(), busy = false;
  const ov = document.createElement('div'); ov.className = 'bcx'; ov.setAttribute('role', 'dialog'); ov.setAttribute('aria-label', 'Scan a barcode');
  ov.innerHTML = `<div class="bcx-top"><button class="iconbtn" data-c="close" aria-label="Close">${I.close}</button><div class="grow bcx-ttl"><b>Scan a barcode</b><div class="tiny">Adds to ${MEAL[m]}</div></div><button class="iconbtn bcx-torch" data-c="torch" aria-label="Torch" aria-pressed="false" style="visibility:hidden">${TORCH}</button></div>
  <div class="bcx-stage"><video playsinline muted autoplay></video><div class="bcx-win" aria-hidden="true"><i></i><i></i><i></i><i></i><b class="bcx-laser"></b></div>
  <div class="bcx-msg" hidden></div><div class="bcx-ok" hidden>${I.check}</div></div>
  <p class="bcx-hint small" aria-live="polite">Hold the barcode inside the frame — it scans by itself.</p>
  <form class="bcx-man" autocomplete="off"><label for="bcx-in" class="tiny">Or type the number under the barcode</label><div class="row"><input class="inp" id="bcx-in" inputmode="numeric" pattern="[0-9 ]*" maxlength="18" placeholder="e.g. 5000159484695"><button class="btn sm" type="submit">Look up</button></div></form>
  <p class="tiny bcx-priv">Only the barcode number is sent to Open Food Facts. Looked-up products are kept on this phone so repeat scans work offline.</p>`;
  document.body.appendChild(ov);
  const v = $('video', ov), msg = $('.bcx-msg', ov), hint = $('.bcx-hint', ov), inp = $('#bcx-in', ov);
  const stop = () => { clearTimeout(timer); timer = null; stream?.getTracks().forEach(t => t.stop()); stream = null; track = null; };
  const close = () => { if (dead) return; dead = true; stop(); ov.remove(); window.__forgeBack = prevBack; };
  window.__forgeBack = () => { close(); return 'handled'; };
  const fail = html => { msg.hidden = false; msg.innerHTML = html; $('.bcx-win', ov).hidden = true; hint.textContent = 'Type the number printed under the barcode instead.'; setTimeout(() => inp.focus(), 50); };
  const found = code => {
    if (dead || busy) return; busy = true;
    haptic(30); if (getState().settings?.sound !== false) beep(1480, .07);
    $('.bcx-ok', ov).hidden = false; ov.classList.add('hit');
    setTimeout(() => { close(); openProduct(code, { d, m, onAdded }); }, 280);
  };
  const accept = raw => { // two matching reads in a row before we trust it
    const code = E.normCode(raw);
    if (!code || !E.checkOK(code)) return;
    if (last?.code === code) return found(code);
    last = { code };
  };
  const cv = document.createElement('canvas'), g = cv.getContext('2d', { willReadFrequently: true });
  async function tick(det) {
    if (dead || busy || !stream) return;
    try {
      if (v.readyState >= 2 && v.videoWidth) {
        if (det) {
          const r = await det.detect(v);
          for (const b of r || []) accept(b.format === 'upc_e' ? upcE2A(b.rawValue) : b.rawValue);
        } else {
          // centre band of the frame (where the on-screen window is), at most ~1000 px wide
          const vw = v.videoWidth, vh = v.videoHeight, cw = vw * .92, ch = Math.min(vh * .42, cw * .5), sc = Math.min(1, 1000 / cw);
          cv.width = Math.round(cw * sc); cv.height = Math.round(ch * sc);
          g.drawImage(v, (vw - cw) / 2, (vh - ch) / 2, cw, ch, 0, 0, cv.width, cv.height);
          const r = E.decodeImage(g.getImageData(0, 0, cv.width, cv.height), { rows: 13, min: 2 });
          if (r) { if (r.votes >= 4) { last = { code: r.code }; } accept(r.code); }
        }
      }
    } catch (e) { /* a bad frame is fine; keep going */ }
    if (!dead && !busy && Date.now() - t0 > 12000 && !ov.classList.contains('slow')) { ov.classList.add('slow'); hint.textContent = 'Having trouble? Turn on the torch, hold steady about 15 cm away, or type the number below.'; }
    if (!dead && !busy) timer = setTimeout(() => tick(det), det ? 140 : 90);
  }
  async function start() {
    if (!navigator.mediaDevices?.getUserMedia) return fail('<b>No live camera here</b><br><span class="small">Type the number printed under the barcode below.</span>');
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
      if (dead) return stop();
      v.srcObject = stream; await v.play().catch(() => {});
      track = stream.getVideoTracks()[0];
      const cap = track?.getCapabilities?.() || {};
      if (cap.focusMode?.includes?.('continuous')) track.applyConstraints({ advanced: [{ focusMode: 'continuous' }] }).catch(() => {});
      if (cap.torch) $('.bcx-torch', ov).style.visibility = ''; // keeps its slot when hidden so the title stays centred
      t0 = Date.now(); tick(await makeDetector());
    } catch (e) {
      const n = e?.name;
      fail(n === 'NotAllowedError' || n === 'SecurityError' ? '<b>Camera permission is off</b><br><span class="small">To scan, allow the camera for Forge in your phone settings (Apps › Forge › Permissions). You can still type the number below.</span>'
        : n === 'NotReadableError' ? '<b>The camera is busy</b><br><span class="small">Another app may be using it. Close it and try again, or type the number below.</span>'
        : '<b>No camera found</b><br><span class="small">Type the number printed under the barcode below.</span>');
    }
  }
  ov.addEventListener('click', e => {
    const b = e.target.closest('[data-c]'); if (!b) return;
    if (b.dataset.c === 'close') close();
    else if (b.dataset.c === 'torch' && track) { torchOn = !torchOn; track.applyConstraints({ advanced: [{ torch: torchOn }] }).then(() => { b.classList.toggle('on', torchOn); b.setAttribute('aria-pressed', torchOn); }).catch(() => { torchOn = false; toast('Torch not available'); }); }
  });
  $('.bcx-man', ov).addEventListener('submit', e => {
    e.preventDefault();
    const raw = inp.value.replace(/\D/g, ''), code = E.normCode(raw.length === 8 && /^[01]/.test(raw) && !E.checkOK(raw) ? upcE2A(raw) : raw);
    if (!raw) return toast('Type the digits under the barcode');
    if (!code) return toast('Barcodes have 8, 12 or 13 digits — check the number');
    if (!E.checkOK(code)) return toast('That number doesn’t add up (check digit) — check for a typo');
    busy = true; close(); openProduct(code, { d, m, onAdded });
  });
  start();
  return { close };
}

// ---------- product sheet ----------
const calcV = (x, grams) => ({ k: r1((x.k || 0) * grams / 100), p: r1((x.p || 0) * grams / 100), c: r1((x.c || 0) * grams / 100), f: r1((x.f || 0) * grams / 100) });
const fullName = p => { const n = p.n || 'Unnamed product', b = p.brand; return (b && !n.toLowerCase().includes(b.toLowerCase()) ? `${n} · ${b}` : n).slice(0, 60); };

/** Look a code up and show the result (or the not-found / offline / add-it flow) in a bottom sheet. */
export function openProduct(code, { d = C.dayKey(), m, onAdded } = {}) {
  m = m || defMeal();
  const S0 = getState(), mine = myFoodFor(S0, code);
  if (mine) { toast('Found in your foods ✓'); onAdded?.(); return openFoodSheet({ d, m, fid: mine.id }); } // your own (or corrected) version wins
  const st = { d, m, p: null, u: null, g: 1, qty: 1, view: 'load' };
  const sh = sheet('<div class="fd-sh bcd-sh"></div>', { label: 'Barcode result' });
  sh.el.classList.add('fd-sheet');
  const box = $('.bcd-sh', sh.el);
  const head = (t, back) => `<div class="row sp fd-head">${back ? `<button class="iconbtn" data-x="back" aria-label="Back">${I.back}</button>` : ''}<h2 class="grow">${t}</h2><button class="iconbtn" data-x="close" aria-label="Close">${I.close}</button></div>`;
  const mealSeg = () => `<div class="seg fd-mseg">${MEALS.map(([k, n]) => `<button class="${st.m === k ? 'on' : ''}" data-x="meal" data-m="${k}">${n}</button>`).join('')}</div>`;
  const credit = `<p class="tiny bcd-credit">Barcode ${code} · Data © <a href="https://world.openfoodfacts.org/product/${code}" target="_blank" rel="noopener noreferrer">Open Food Facts</a> contributors, ODbL</p>`;
  const U = () => st.p?.ml ? 'ml' : 'g';

  function loadHTML() { return head('Looking it up…') + `<div class="bcd-load"><div class="bcd-spin" aria-hidden="true"></div><p class="small muted">Barcode ${code}</p></div>`; }
  function missHTML(kind, why) {
    const T = { notfound: ['Not in Open Food Facts yet', `Nobody has added barcode <b>${code}</b> to Open Food Facts. Add it as your own food — copy the numbers from the label once, and every future scan finds it instantly, even offline.`],
      offline: ['You\'re offline', `Barcode <b>${code}</b> isn't saved on this phone yet, so it needs the internet the first time. Try again when you're connected, or add it from the label now.`],
      timeout: ['That took too long', 'Open Food Facts didn\'t answer in time. Check your connection and try again, or add it from the label.'],
      error: ['Couldn\'t look it up', why || 'Something went wrong talking to Open Food Facts. Try again, or add it from the label.'] }[kind] || ['Couldn\'t look it up', ''];
    return head(T[0]) + `<div class="fd-empty bcd-miss">${mascotSVG(kind === 'notfound' ? 'think' : 'idle', { size: 76 })}<p>${T[1]}</p>
      <div class="bcd-acts"><button class="btn" data-x="custom">＋ Add it as my food</button>${kind === 'notfound' ? '' : '<button class="btn sec" data-x="retry">Try again</button>'}<button class="btn sec" data-x="rescan">${BC_ICON} Scan another</button></div></div>` + (kind === 'notfound' ? credit : '');
  }
  function prodHTML() {
    const p = st.p, v = calcV(p, (+st.qty || 0) * st.g), u = U();
    const units = [...(p.serv ? [p.serv] : []), ...(p.pack ? [[`whole pack (${p.pack} ${u})`, p.pack]] : []), [`100 ${u}`, 100], [u, 1]];
    const quick = st.u === u ? [25, 50, 100, 150, 200] : [.5, 1, 1.5, 2];
    const bad = p.issues.length, noData = p.k == null;
    return head(C.esc(p.n)) + `<div class="bcd-top">${p.img ? `<img class="bcd-img" src="${C.esc(p.img)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">` : `<div class="bcd-img bcd-noimg">${BC_ICON}</div>`}
      <div class="grow"><div class="bcd-brand">${C.esc(p.brand || 'Unknown brand')}${p.qtyTxt ? ' · ' + C.esc(p.qtyTxt) : ''}</div><span class="chip ${bad ? 'warn' : 'acc'} bcd-est">${EST_LABEL}</span>${st.cached ? '<span class="chip bcd-off">Saved on phone</span>' : ''}</div></div>
      ${bad ? `<div class="tip bcd-warn" role="note"><b>Check these numbers against the packet</b><ul>${p.issues.map(x => `<li>${C.esc(x)}</li>`).join('')}</ul><button class="btn sm sec" data-x="edit">Fix the values</button></div>` : ''}
      ${noData ? `<div class="fd-empty"><p>Open Food Facts has this product but no calorie information for it yet.</p><button class="btn" data-x="edit">Enter values from the label</button></div>` : `
      <div class="fd-prev"><div><b id="bk">${fmtK(v.k)}</b><span>kcal</span></div><div><b id="bp">${r1(v.p)}</b><span>protein g</span></div><div><b id="bcb">${r1(v.c)}</b><span>carbs g</span></div><div><b id="bf">${r1(v.f)}</b><span>fat g</span></div></div>
      <div class="field"><label>Portion</label><div class="pill-row fd-units">${units.map(([l, g]) => `<button class="pill ${st.u === l ? 'on' : ''}" data-x="unit" data-u="${C.esc(l)}" data-g="${g}">${C.esc(l)}</button>`).join('')}</div></div>
      <div class="field"><label>${st.u === u ? `Amount (${u})` : 'How many'}</label><div class="num"><button data-x="dec" aria-label="Less">−</button><input id="bqty" type="number" inputmode="decimal" step="any" min="0" value="${st.qty}"><button data-x="inc" aria-label="More">+</button></div>
      <div class="pill-row fd-qq">${quick.map(q => `<button class="pill ${+st.qty === q ? 'on' : ''}" data-x="qq" data-q="${q}">${q}</button>`).join('')}</div></div>
      <div class="field"><label>Meal</label>${mealSeg()}</div>
      <button class="btn" data-x="add">Add to ${MEAL[st.m]}</button>
      <div class="row fd-amfoot"><button class="link" data-x="save">☆ Save to My foods</button><button class="link" data-x="edit">Edit values</button><button class="link" data-x="rescan">Scan another</button></div>
      <p class="tiny bcd-per">Per 100 ${u}: ${fmtK(p.k)} kcal · ${p.p != null ? r1(p.p) : '?'} g protein · ${p.c != null ? r1(p.c) : '?'} g carbs · ${p.f != null ? r1(p.f) : '?'} g fat${p.serv ? `<br>Per serving (${p.serv[1]} ${u}): ${fmtK(p.k * p.serv[1] / 100)} kcal · ${r1((p.p || 0) * p.serv[1] / 100)} g protein` : ''}</p>
      ${p.notes.length ? `<p class="tiny">${p.notes.map(C.esc).join(' ')}</p>` : ''}`}
      <p class="tiny bcd-disc">Values come from a crowd-sourced database and can be wrong or out of date. If the packet says something different, the packet wins.</p>${credit}`;
  }
  function customHTML() {
    const p = st.p, per = st.per || (p?.serv && !p.ml ? 'serv' : '100'), sg = p?.serv?.[1] || '';
    const val = k => p && p[k] != null ? r1(per === 'serv' && sg ? p[k] * sg / 100 : p[k]) : '';
    return head(p ? 'Fix the values' : 'Add it as my food', true) + `<p class="small muted" style="margin-bottom:12px">${p ? 'Correct anything that differs from the packet. It\'s saved as your own food — your version is used next time you scan it.' : 'Copy the nutrition label once. Next time you scan this barcode it\'s found instantly, even offline.'}</p>
      <div class="field"><label>Name</label><input class="inp" id="bn" maxlength="60" placeholder="e.g. Protein yogurt, strawberry" value="${C.esc(p ? fullName(p) : '')}"></div>
      <div class="field"><label>Label values are per</label><div class="seg" data-per>${[['100', `100 ${p?.ml ? 'ml' : 'g'}`], ['serv', 'serving']].map(([k, l]) => `<button class="${per === k ? 'on' : ''}" data-x="per" data-v="${k}">${l}</button>`).join('')}</div></div>
      <div class="grid2"><div class="field"><label>Serving size (g)</label><input class="inp" id="bsg" type="number" inputmode="decimal" min="0" placeholder="${per === 'serv' ? 'needed' : 'optional'}" value="${sg}"></div><div class="field"><label>Calories (kcal)</label><input class="inp" id="bkc" type="number" inputmode="decimal" min="0" value="${val('k') !== '' ? Math.round(val('k')) : ''}"></div>
      <div class="field"><label>Protein (g)</label><input class="inp" id="bpr" type="number" inputmode="decimal" min="0" value="${val('p')}"></div><div class="field"><label>Carbs (g)</label><input class="inp" id="bca" type="number" inputmode="decimal" min="0" value="${val('c')}" placeholder="optional"></div>
      <div class="field"><label>Fat (g)</label><input class="inp" id="bfa" type="number" inputmode="decimal" min="0" value="${val('f')}" placeholder="optional"></div><div class="field"><label>Barcode</label><input class="inp" value="${code}" disabled></div></div>
      <p class="tiny bcd-chk" id="bchk" aria-live="polite"></p>
      <button class="btn" data-x="csave">Save & choose amount</button>`;
  }
  const draw = () => { box.innerHTML = st.view === 'load' ? loadHTML() : st.view === 'prod' ? prodHTML() : st.view === 'custom' ? customHTML() : missHTML(st.view, st.why); };
  const setPortion = () => { const p = st.p; if (p.serv) { st.u = p.serv[0]; st.g = p.serv[1]; st.qty = 1; } else { st.u = U(); st.g = 1; st.qty = 100; } };
  const preview = () => { const v = calcV(st.p, (+st.qty || 0) * st.g); $('#bk', box).textContent = fmtK(v.k); $('#bp', box).textContent = r1(v.p); $('#bcb', box).textContent = r1(v.c); $('#bf', box).textContent = r1(v.f); $$('.fd-qq .pill', box).forEach(b => b.classList.toggle('on', +b.dataset.q === +st.qty)); };
  async function run() {
    st.view = 'load'; draw();
    const r = await lookup(code);
    if (!box.isConnected) return;
    if (r.status === 'mine') { sh.close(); onAdded?.(); return openFoodSheet({ d: st.d, m: st.m, fid: r.food.id }); }
    if (r.status === 'ok') { st.p = r.p; st.cached = !!r.cached; setPortion(); st.view = 'prod'; haptic(10); }
    else { st.view = r.status; st.why = r.why; }
    draw();
  }
  // live sanity check while typing label values
  box.addEventListener('input', e => {
    if (e.target.id === 'bqty') { st.qty = Math.max(0, num(e.target.value) || 0); return preview(); }
    if (st.view === 'custom') { const x = readCustom(); const el = $('#bchk', box); if (el) { const iss = x.ok ? sanity(x.food) : []; el.textContent = iss.length ? '⚠ ' + iss.join(' ') : ''; el.classList.toggle('warn', !!iss.length); } }
  });
  box.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.id === 'bqty') { e.preventDefault(); $('[data-x=add]', box)?.click(); } });
  function readCustom() {
    const n = $('#bn', box).value.trim(), sg = num($('#bsg', box).value) || 0, per = st.per || (st.p?.serv && !st.p.ml ? 'serv' : '100');
    const k = num($('#bkc', box).value), p = num($('#bpr', box).value) || 0, c = num($('#bca', box).value) || 0, f = num($('#bfa', box).value) || 0;
    const mul = per === 'serv' ? (sg ? 100 / sg : 0) : 1;
    return { n, sg, per, ok: mul > 0 && k != null, food: { k: k != null ? k * mul : null, p: p * mul, c: c * mul, f: f * mul, ml: st.p?.ml } };
  }
  box.addEventListener('click', e => {
    const b = e.target.closest('[data-x]'); if (!b) return;
    const x = b.dataset.x;
    if (x === 'close') return sh.close();
    if (x === 'back') { st.view = st.p ? 'prod' : st.prev || 'notfound'; return draw(); }
    if (x === 'retry') return run();
    if (x === 'rescan') { sh.close(); return openScanner({ d: st.d, m: st.m, onAdded }); }
    if (x === 'meal') { st.m = b.dataset.m; $$('.fd-mseg button', box).forEach(y => y.classList.toggle('on', y.dataset.m === st.m)); const a = $('[data-x=add]', box); if (a) a.textContent = 'Add to ' + MEAL[st.m]; return; }
    if (x === 'unit') { st.u = b.dataset.u; st.g = +b.dataset.g; st.qty = st.g === 1 ? (st.p.serv ? st.p.serv[1] : 100) : 1; return draw(); }
    if (x === 'inc' || x === 'dec') { const step = st.g === 1 ? (st.qty >= 100 ? 25 : 10) : .5; st.qty = Math.max(0, r1((+st.qty || 0) + (x === 'inc' ? step : -step))); $('#bqty', box).value = st.qty; return preview(); }
    if (x === 'qq') { st.qty = +b.dataset.q; $('#bqty', box).value = st.qty; return preview(); }
    if (x === 'add') {
      const q = +st.qty; if (!(q > 0)) return toast('Enter an amount');
      if (st.g === 1 ? q > 5000 : q > 50) return toast('That looks too large — check the amount');
      const p = st.p, v = calcV(p, q * st.g);
      addEntries(st.d, [{ m: st.m, fid: 'bc_' + code, n: fullName(p), q: r1(q), u: st.g === 1 ? U() : st.u, g: st.g, ...v }]);
      haptic(12); toast(`Added ${fullName(p).slice(0, 26)} · ${fmtK(v.k)} kcal`); render(); sh.close(); onAdded?.(); return;
    }
    if (x === 'save') { // save as the user's own food (keeps the OFF values; shows up in search, My foods and Recent)
      const S = getState(); if (myFoodFor(S, code)) return toast('Already in My foods');
      if (F(S).custom.length >= 300) return toast('You have a lot of custom foods — delete some first');
      const p = st.p, food = toFood(p, { k: p.k, p: p.p || 0, c: p.c || 0, f: p.f || 0 });
      mutate(T => { F(T).custom.unshift(food); });
      b.textContent = '✓ In My foods'; b.disabled = true; haptic(8); toast('Saved to My foods ✓'); return;
    }
    if (x === 'edit' || x === 'custom') { st.prev = st.view; st.view = 'custom'; st.per = null; draw(); setTimeout(() => $(st.p ? '#bkc' : '#bn', box)?.focus(), 250); return; }
    if (x === 'per') { const keep = readVals(); st.per = b.dataset.v; draw(); restoreVals(keep); return; }
    if (x === 'csave') {
      const r = readCustom();
      if (!r.n) return toast('Give it a name');
      if (r.food.k == null || (!(r.food.k > 0) && !r.food.p)) return toast('Enter the calories');
      if (r.per === 'serv' && !r.sg) return toast('Enter the serving size in grams');
      if (r.food.k > 950 || r.sg > 3000) return toast('That looks too large — check the numbers');
      if ((r.food.p + r.food.c + r.food.f) > 105) return toast('Protein + carbs + fat can\'t be more than 100 g per 100 g — check the numbers');
      const S = getState(), ex = myFoodFor(S, code);
      if (!ex && F(S).custom.length >= 300) return toast('You have a lot of custom foods — delete some first');
      const food = toFood({ ...(st.p || { code, ml: false }), edited: 1, n: r.n, brand: '', serv: r.sg ? [`1 serving (${r1(r.sg)} ${st.p?.ml ? 'ml' : 'g'})`, r1(r.sg)] : null }, r.food);
      if (ex) food.id = ex.id;
      mutate(T => { const f = F(T), i = f.custom.findIndex(y => y.id === food.id); if (i >= 0) f.custom[i] = food; else f.custom.unshift(food); });
      toast('Saved to My foods ✓'); sh.close(); onAdded?.(); // hand over to the diary's own amount picker
      return openFoodSheet({ d: st.d, m: st.m, fid: food.id });
    }
  });
  const readVals = () => ['bn', 'bsg', 'bkc', 'bpr', 'bca', 'bfa'].map(id => $('#' + id, box)?.value);
  const restoreVals = vals => ['bn', 'bsg', 'bkc', 'bpr', 'bca', 'bfa'].forEach((id, i) => { const el = $('#' + id, box); if (el && vals[i] != null) el.value = vals[i]; });
  function toFood(p, v) {
    // same shape as food.js custom foods (values per 100 g/ml, first serving = default portion) + the barcode
    const serv = p.serv || (p.pack ? [`1 pack (${p.pack} ${p.ml ? 'ml' : 'g'})`, p.pack] : null);
    return { id: 'bc_' + code, bc: code, n: fullName(p), k: r1(v.k || 0), p: r1(v.p || 0), c: r1(v.c || 0), f: r1(v.f || 0), s: [serv || ['100 ' + (p.ml ? 'ml' : 'g'), 100]], ...(p.ml ? { ml: 1 } : {}), mine: 1, cat: 'mine', ...(p.src === 'off' && !p.edited ? { off: 1 } : {}) };
  }
  run();
  return sh;
}
