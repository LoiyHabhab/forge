// Password-protected backups (optional). WebCrypto only, no dependencies; works in browsers, the Android
// WebView and Node 22 (unit-tested in dev/test-retention.mjs).
//   key  = PBKDF2(password, random 16-byte salt, 250 000 iterations, SHA-256) -> AES-256-GCM
//   file = versioned JSON envelope { forge: 'encrypted-backup', v: 1, kdf, cipher, data } (data = base64 ciphertext+tag)
// The password is never stored. To let the weekly auto-backup run unattended, the *derived* AES key is kept on this
// device as a non-extractable CryptoKey in IndexedDB (it can encrypt/decrypt here but can't be read out). If the
// password is forgotten, protected backup files cannot be opened by anyone — there is no recovery.
export const ENVELOPE = 'forge-encrypted-backup';
export const ITERATIONS = 250000;
const cr = () => globalThis.crypto;
const enc = new TextEncoder(), dec = new TextDecoder();

export const b64 = u8 => { let s = ''; const a = new Uint8Array(u8); for (let i = 0; i < a.length; i += 0x8000) s += String.fromCharCode.apply(null, a.subarray(i, i + 0x8000)); return btoa(s); };
export const unb64 = t => { const s = atob(t), a = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) a[i] = s.charCodeAt(i); return a; };
export const supported = () => !!(cr()?.subtle && cr().getRandomValues);

export async function deriveKey(password, salt, iterations = ITERATIONS, extractable = false) {
  const base = await cr().subtle.importKey('raw', enc.encode(String(password).normalize('NFC')), 'PBKDF2', false, ['deriveKey']);
  return cr().subtle.deriveKey({ name: 'PBKDF2', salt, iterations, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, extractable, ['encrypt', 'decrypt']);
}
export const newSalt = () => cr().getRandomValues(new Uint8Array(16));

// Encrypt with an already-derived key (+ the salt/iterations it came from, so the file can be opened with the password).
export async function encryptWithKey(text, key, salt, iterations = ITERATIONS) {
  const iv = cr().getRandomValues(new Uint8Array(12));
  const ct = await cr().subtle.encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode(ENVELOPE + ':1') }, key, enc.encode(text));
  return JSON.stringify({ forge: ENVELOPE, v: 1, created: new Date().toISOString(), note: 'Forge backup protected with a password. Open it with Settings > Restore in the Forge app.', kdf: { name: 'PBKDF2', hash: 'SHA-256', iterations, salt: b64(salt) }, cipher: { name: 'AES-GCM', iv: b64(iv) }, data: b64(ct) });
}
export async function encrypt(text, password, iterations = ITERATIONS) {
  const salt = newSalt(); return encryptWithKey(text, await deriveKey(password, salt, iterations), salt, iterations);
}
// Parsed envelope if `text` is one of ours, else null. Cheap: no crypto.
export function parseEnvelope(text) {
  if (typeof text !== 'string' || text.length > 50e6 || !text.includes(ENVELOPE)) return null;
  try { const j = JSON.parse(text); return j && j.forge === ENVELOPE && j.kdf && j.cipher && typeof j.data === 'string' ? j : null; } catch (e) { return null; }
}
export const isEncrypted = text => !!parseEnvelope(text);
// Returns the plaintext. Throws Error with .code = 'version' | 'format' | 'password'.
export async function decrypt(text, password) {
  const j = typeof text === 'string' ? parseEnvelope(text) : text;
  const fail = code => Object.assign(new Error(code === 'password' ? 'Wrong password' : code === 'version' ? 'This backup was made by a newer version of Forge' : 'Damaged backup file'), { code });
  if (!j) throw fail('format');
  if (j.v !== 1 || j.kdf.name !== 'PBKDF2' || j.kdf.hash !== 'SHA-256' || j.cipher.name !== 'AES-GCM') throw fail('version');
  const it = +j.kdf.iterations; if (!(it >= 1000 && it <= 1e7)) throw fail('format');
  let salt; try { salt = unb64(j.kdf.salt); } catch (e) { throw fail('format'); }
  return decryptWithKey(j, await deriveKey(password, salt, it));
}
// Same, with a key you already derived (from envelopeSalt()) — lets the restore flow keep the key for later backups.
export async function decryptWithKey(j, key) {
  const fail = code => Object.assign(new Error(code === 'password' ? 'Wrong password' : 'Damaged backup file'), { code });
  let iv, data; try { iv = unb64(j.cipher.iv); data = unb64(j.data); } catch (e) { throw fail('format'); }
  try { return dec.decode(await cr().subtle.decrypt({ name: 'AES-GCM', iv, additionalData: enc.encode(ENVELOPE + ':1') }, key, data)); }
  catch (e) { throw fail('password'); } // GCM can't tell a wrong password from a tampered file; wrong password is by far the likelier
}

// ---- on-device key store (IndexedDB, non-extractable CryptoKey) ----
const DB = 'forge-keys', STORE = 'k';
function db() {
  return new Promise((res, rej) => { try { const r = indexedDB.open(DB, 1); r.onupgradeneeded = () => r.result.createObjectStore(STORE); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); } catch (e) { rej(e); } });
}
async function tx(mode, fn) { const d = await db(); return new Promise((res, rej) => { const t = d.transaction(STORE, mode), r = fn(t.objectStore(STORE)); t.oncomplete = () => { res(r?.result); d.close(); }; t.onerror = t.onabort = () => { rej(t.error); d.close(); }; }); }
let mem = null; // fallback when IndexedDB is unavailable: key lives for this session only
export async function storeKey(id, key) { mem = { id, key }; try { await tx('readwrite', s => s.put(key, id)); return true; } catch (e) { return false; } }
export async function loadKey(id) {
  if (!id) return null;
  if (mem?.id === id) return mem.key;
  try { const k = await tx('readonly', s => s.get(id)); if (k) mem = { id, key: k }; return k || null; } catch (e) { return null; }
}
export async function clearKeys() { mem = null; try { await tx('readwrite', s => s.clear()); } catch (e) {} }
