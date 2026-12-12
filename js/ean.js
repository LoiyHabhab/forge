// Pure-JS EAN-13 / EAN-8 / UPC-A barcode reader (no DOM, no deps) — the fallback for phones/browsers without
// BarcodeDetector. Works on greyscale scanlines: adaptive threshold -> run lengths -> guard search -> per-digit
// best-fit against the L/G/R width tables -> parity (first digit) -> GS1 check digit. Both reading directions.
// UPC-A is EAN-13 with a leading 0, so it comes out as 13 digits (that's also how Open Food Facts stores it).

// Bar/space widths (in modules) of the L code for 0-9. R code has the same widths (colours inverted, which the
// run-based matcher doesn't care about); G code is L reversed.
const L = ['3211', '2221', '2122', '1411', '1132', '1231', '1114', '1312', '1213', '3112'].map(s => [...s].map(Number));
const G = L.map(p => [...p].reverse());
// First EAN-13 digit -> parity of the 6 left digits (0 = L, 1 = G)
const PAR = ['000000', '001011', '001101', '001110', '010011', '011001', '011100', '010101', '010110', '011010'];
const MAX_ERR = 1.55; // summed |width - ideal| over a digit's 4 elements, in modules

/** GS1 check digit test for any GTIN length (8, 12, 13, 14). */
export function checkOK(code) {
  if (!/^\d{8,14}$/.test(code)) return false;
  const d = [...code].map(Number), last = d.pop();
  let s = 0; d.reverse().forEach((v, i) => { s += v * (i % 2 ? 1 : 3); });
  return (10 - s % 10) % 10 === last;
}
/** Digits only; UPC-A (12) is padded to EAN-13. Returns '' for anything that isn't a plausible GTIN. */
export function normCode(raw) {
  let c = String(raw || '').replace(/\D/g, '');
  if (c.length === 12) c = '0' + c;
  if (c.length === 14 && c[0] === '0') c = c.slice(1);
  return c.length === 8 || c.length === 13 ? c : '';
}

function matchDigit(runs, k, set) {
  const S = runs[k] + runs[k + 1] + runs[k + 2] + runs[k + 3]; if (!S) return null;
  let best = -1, bestE = 1e9, bestP = 0, second = 1e9;
  for (let p = 0; p < set.length; p++) for (let d = 0; d < 10; d++) {
    const pat = set[p][d]; let e = 0;
    for (let j = 0; j < 4; j++) e += Math.abs(runs[k + j] * 7 / S - pat[j]);
    if (e < bestE) { second = bestE; bestE = e; best = d; bestP = p; } else if (e < second) second = e;
  }
  return bestE <= MAX_ERR ? { d: best, p: bestP, e: bestE, S } : null;
}
const near = (v, want, tol) => v >= want * (1 - tol) && v <= want * (1 + tol);

// Try to read a symbol whose start guard begins at bar run i. runs alternate colours; runs[i] is a bar.
function tryAt(runs, i, kind) {
  const nR = kind === 13 ? 59 : 43, nMod = kind === 13 ? 95 : 67, half = kind === 13 ? 6 : 4;
  if (i < 1 || i + nR > runs.length) return null;
  let W = 0; for (let j = i; j < i + nR; j++) W += runs[j];
  const m = W / nMod; if (m < 0.9) return null; // below ~1 px per module there's nothing reliable to read
  // quiet zones (spec: 7+ modules; be lenient for tight crops / packaging)
  if (runs[i - 1] < 3 * m) return null;
  if (i + nR < runs.length && runs[i + nR] < 3 * m) return null;
  // guards
  const g3 = (k) => near(runs[k] + runs[k + 1] + runs[k + 2], 3 * m, .45) && runs[k] < 2.2 * m && runs[k + 1] < 2.2 * m && runs[k + 2] < 2.2 * m;
  if (!g3(i)) return null;
  const mid = i + 3 + half * 4;
  let ms = 0; for (let j = mid; j < mid + 5; j++) { if (runs[j] > 2.3 * m) return null; ms += runs[j]; }
  if (!near(ms, 5 * m, .45)) return null;
  if (!g3(i + nR - 3)) return null;
  const digits = [], par = []; let err = 0;
  for (let n = 0; n < half; n++) {
    const k = i + 3 + n * 4, r = matchDigit(runs, k, kind === 13 ? [L, G] : [L]);
    if (!r || !near(r.S, 7 * m, .4)) return null; digits.push(r.d); par.push(r.p); err += r.e;
  }
  for (let n = 0; n < half; n++) {
    const k = mid + 5 + n * 4, r = matchDigit(runs, k, [L]);
    if (!r || !near(r.S, 7 * m, .4)) return null; digits.push(r.d); err += r.e;
  }
  let code;
  if (kind === 13) { const f = PAR.indexOf(par.join('')); if (f < 0) return null; code = f + digits.join(''); }
  else code = digits.join('');
  return checkOK(code) ? { code, err: err / (half * 2) } : null;
}

function readRuns(runs, firstDark) {
  // make runs[0] a space so even indexes are spaces and odd indexes are bars
  const R = firstDark ? [0, ...runs] : runs;
  for (let i = 1; i < R.length; i += 2) {
    const r = tryAt(R, i, 13) || tryAt(R, i, 8);
    if (r) return r;
  }
  return null;
}

/** Binarise one scanline of luminance values (0-255) and return { runs, firstDark } or null if there is no contrast. */
export function binarize(lum) {
  const n = lum.length, B = 16, nb = Math.ceil(n / B), mn = new Float32Array(nb), mx = new Float32Array(nb);
  for (let b = 0; b < nb; b++) { let lo = 255, hi = 0; for (let x = b * B, e = Math.min(n, x + B); x < e; x++) { const v = lum[x]; if (v < lo) lo = v; if (v > hi) hi = v; } mn[b] = lo; mx[b] = hi; }
  let gLo = 255, gHi = 0; for (let b = 0; b < nb; b++) { if (mn[b] < gLo) gLo = mn[b]; if (mx[b] > gHi) gHi = mx[b]; }
  if (gHi - gLo < 28) return null;
  const R = 4, th = new Float32Array(nb);
  for (let b = 0; b < nb; b++) {
    let lo = 255, hi = 0; for (let j = Math.max(0, b - R); j <= Math.min(nb - 1, b + R); j++) { if (mn[j] < lo) lo = mn[j]; if (mx[j] > hi) hi = mx[j]; }
    // low local contrast (quiet zone / blank label): use a value just under the global midpoint so it reads as light
    th[b] = hi - lo < 24 ? (gLo + gHi) / 2 - 6 : (lo + hi) / 2;
  }
  // threshold per pixel (interpolated between block centres so it has no steps), then cut runs at sub-pixel
  // crossings — fractional widths matter a lot when a module is only ~1.5-2 px wide
  const T = new Float32Array(n);
  for (let x = 0; x < n; x++) { const fb = Math.min(nb - 1, Math.max(0, (x - B / 2) / B)), b0 = Math.floor(fb), b1 = Math.min(nb - 1, b0 + 1); T[x] = th[b0] + (th[b1] - th[b0]) * (fb - b0); }
  const runs = []; let cur = lum[0] < T[0] ? 1 : 0, edge = 0; const firstDark = !!cur;
  for (let x = 1; x < n; x++) {
    const dark = lum[x] < T[x] ? 1 : 0;
    if (dark !== cur) { const a = lum[x - 1] - T[x - 1], b = lum[x] - T[x], e = x - 1 + (a === b ? .5 : a / (a - b)); runs.push(e - edge); edge = e; cur = dark; }
  }
  runs.push(n - edge);
  return { runs, firstDark };
}

/** Decode one scanline (array of luminance values), trying both directions. Returns { code, err } or null. */
export function decodeLine(lum) {
  // raw first; then a sharpened copy (undoes some focus/motion blur so thin bars reach the threshold),
  // then a lightly smoothed copy (sensor noise on big, sharp barcodes)
  for (const v of [lum, sharpen(lum, 1.2), smooth(lum), sharpen(smooth(lum), 2.5)]) { const r = decodeRuns(v); if (r) return r; }
  return null;
}
function decodeRuns(lum) {
  const b = binarize(lum); if (!b) return null;
  const f = readRuns(b.runs, b.firstDark); if (f) return f;
  const rev = [...b.runs].reverse(), lastDark = b.firstDark ? b.runs.length % 2 === 1 : b.runs.length % 2 === 0;
  return readRuns(rev, lastDark);
}
function smooth(l) { const n = l.length, o = new Float32Array(n); for (let x = 0; x < n; x++) o[x] = (l[Math.max(0, x - 1)] + 2 * l[x] + l[Math.min(n - 1, x + 1)]) / 4; return o; }
function sharpen(l, k) { const s = smooth(smooth(l)), n = l.length, o = new Float32Array(n); for (let x = 0; x < n; x++) o[x] = Math.max(0, Math.min(255, l[x] + k * (l[x] - s[x]))); return o; }

/**
 * Scan an ImageData-like {width, height, data(RGBA)} with `rows` horizontal scanlines (plus vertical ones if `vertical`).
 * Returns the code read on the most lines, only if at least `min` lines agree (guards against one-off misreads).
 */
export function decodeImage(img, { rows = 15, vertical = false, min = 2, avg = 3 } = {}) {
  const { width: w, height: h, data } = img, votes = {};
  const lumAt = i => (data[i] * 77 + data[i + 1] * 150 + data[i + 2] * 29) >> 8;
  const vote = r => { if (r) votes[r.code] = (votes[r.code] || 0) + 1; };
  // each scanline averages `avg` neighbouring rows: bars are (near-)vertical, so this cuts sensor noise without blurring
  for (let k = 0; k < rows; k++) {
    const y0 = Math.round(h * (0.5 + (k % 2 ? 1 : -1) * Math.ceil(k / 2) / (rows + 1))), line = new Float32Array(w);
    if (y0 < 0 || y0 + avg > h) continue;
    for (let y = y0; y < y0 + avg; y++) for (let x = 0, i = y * w * 4; x < w; x++, i += 4) line[x] += lumAt(i) / avg;
    vote(decodeLine(line));
  }
  if (vertical) for (let k = 0; k < rows; k++) {
    const x0 = Math.round(w * (k + 1) / (rows + 1)), line = new Float32Array(h);
    if (x0 + avg > w) continue;
    for (let y = 0; y < h; y++) for (let x = x0; x < x0 + avg; x++) line[y] += lumAt((y * w + x) * 4) / avg;
    vote(decodeLine(line));
  }
  const best = Object.entries(votes).sort((a, b) => b[1] - a[1])[0];
  return best && best[1] >= min ? { code: best[0], votes: best[1] } : null;
}

/** Module pattern (string of '1' bar / '0' space, no quiet zone) for an EAN-13 or EAN-8 code — used by tests and the demo. */
export function encode(code) {
  const c = String(code); if (!checkOK(c) || (c.length !== 13 && c.length !== 8)) return '';
  const w2b = (w, bar) => w.map((n, j) => ((j % 2 === 0) === bar ? '1' : '0').repeat(n)).join('');
  let s = '101';
  if (c.length === 13) { const par = PAR[+c[0]]; for (let i = 1; i <= 6; i++) s += w2b(par[i - 1] === '1' ? G[+c[i]] : L[+c[i]], false); s += '01010'; for (let i = 7; i <= 12; i++) s += w2b(L[+c[i]], true); }
  else { for (let i = 0; i < 4; i++) s += w2b(L[+c[i]], false); s += '01010'; for (let i = 4; i < 8; i++) s += w2b(L[+c[i]], true); }
  return s + '101';
}
