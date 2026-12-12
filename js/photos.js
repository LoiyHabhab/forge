// Progress photos: stored ONLY on this device in IndexedDB (never localStorage, never in the JSON backup,
// never sent to the AI coach). Each record: { id, d: 'YYYY-MM-DD', pose: 'front'|'side'|'back', t, w, h, blob, thumb }.
const DB = 'forge.photos', STORE = 'photos', VER = 1;
export const POSES = [['front', 'Front'], ['side', 'Side'], ['back', 'Back']];
export const MAX = 900, Q = 0.8, TMAX = 260, TQ = 0.72;
let dbp = null;
function open() {
  if (dbp) return dbp;
  dbp = new Promise((res, rej) => {
    if (!('indexedDB' in window)) return rej(new Error('no_idb'));
    const r = indexedDB.open(DB, VER);
    r.onupgradeneeded = () => { const db = r.result; if (!db.objectStoreNames.contains(STORE)) { const st = db.createObjectStore(STORE, { keyPath: 'id' }); st.createIndex('d', 'd'); } };
    r.onsuccess = () => { const db = r.result; db.onversionchange = () => { db.close(); dbp = null; }; res(db); };
    r.onerror = () => { dbp = null; rej(r.error); };
    r.onblocked = () => { dbp = null; rej(new Error('blocked')); };
  });
  return dbp;
}
const tx = async (mode, fn) => { const db = await open(); return new Promise((res, rej) => { const t = db.transaction(STORE, mode), st = t.objectStore(STORE); let out; const rq = fn(st); if (rq) rq.onsuccess = () => { out = rq.result; }; t.oncomplete = () => res(out); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error || new Error('abort')); }); };

export const available = () => 'indexedDB' in window;
/** All photos without the full-size blob (cheap list for timelines). Sorted by date, then pose order. */
export async function list() {
  const all = (await tx('readonly', st => st.getAll())) || [];
  const po = { front: 0, side: 1, back: 2 };
  return all.map(({ blob, ...m }) => m).sort((a, b) => a.d.localeCompare(b.d) || po[a.pose] - po[b.pose] || a.t - b.t);
}
export const get = id => tx('readonly', st => st.get(id));
export const count = async () => { try { return await tx('readonly', st => st.count()); } catch (e) { return 0; } };
export const remove = id => tx('readwrite', st => st.delete(id));
export const clearAll = () => tx('readwrite', st => st.clear());
/** Save one processed photo. A date+pose slot holds a single photo: re-taking replaces it. */
export async function put({ d, pose, blob, thumb, w, h }) {
  const existing = (await list()).filter(p => p.d === d && p.pose === pose);
  const rec = { id: d + '-' + pose + '-' + Date.now().toString(36), d, pose, t: Date.now(), w, h, blob, thumb };
  await tx('readwrite', st => { existing.forEach(p => st.delete(p.id)); return st.put(rec); });
  return rec;
}
export async function setDate(id, d) {
  const rec = await get(id); if (!rec || rec.d === d) return;
  const clash = (await list()).filter(p => p.d === d && p.pose === rec.pose);
  await tx('readwrite', st => { clash.forEach(p => st.delete(p.id)); st.put({ ...rec, d }); });
}

// ---------- image processing (all client-side) ----------
async function decode(file) {
  if ('createImageBitmap' in window) { try { return await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch (e) { /* fall through */ } }
  const url = URL.createObjectURL(file);
  try { const img = new Image(); img.decoding = 'async'; img.src = url; await img.decode(); return img; } finally { setTimeout(() => URL.revokeObjectURL(url), 1000); }
}
const toBlob = (c, q) => new Promise((res, rej) => c.toBlob(b => (b ? res(b) : rej(new Error('encode'))), 'image/jpeg', q));
function draw(src, max, mirror = false) {
  const sw = src.videoWidth || src.width, sh = src.videoHeight || src.height, k = Math.min(1, max / Math.max(sw, sh));
  const w = Math.max(1, Math.round(sw * k)), h = Math.max(1, Math.round(sh * k));
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d'); g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
  if (mirror) { g.translate(w, 0); g.scale(-1, 1); }
  g.drawImage(src, 0, 0, w, h);
  return c;
}
/** Downscale + JPEG-compress any image File / video frame / canvas. Returns { blob, thumb, w, h }. */
export async function process(input, { mirror = false } = {}) {
  const src = input instanceof Blob ? await decode(input) : input;
  if (!(src.videoWidth || src.width)) throw new Error('empty');
  const big = draw(src, MAX, mirror), small = draw(big, TMAX);
  const out = { blob: await toBlob(big, Q), thumb: await toBlob(small, TQ), w: big.width, h: big.height };
  try { src.close?.(); } catch (e) {}
  return out;
}

// ---------- object URLs (revoked by the owning view on teardown) ----------
export function urlPool() {
  const urls = [];
  return { url: b => { const u = URL.createObjectURL(b); urls.push(u); return u; }, free: () => { urls.splice(0).forEach(u => URL.revokeObjectURL(u)); } };
}
export const blobToB64 = b => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1] || ''); r.onerror = () => rej(r.error); r.readAsDataURL(b); });
export const loadImg = url => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
export async function storageEstimate() { try { const e = await navigator.storage?.estimate?.(); return e || null; } catch (e) { return null; } }
