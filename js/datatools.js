// Settings › Data & backup extras: spreadsheet (CSV) export, password-protected backups, "keep a copy in the cloud" tips.
// Pure logic lives in export.js (CSV) and cryptobackup.js (WebCrypto); this file is the UI and the glue that
// backup.js / views2.js call to get the backup text (encrypted when protection is on).
import { $, toast, sheet, haptic } from './ui.js';
import { getState, mutate, exportJSON } from './store.js';
import * as C from './calc.js';
import { A, render } from './core.js';
import * as N from './native.js';
import { TABLES, tableCSV } from './export.js';
import * as CB from './cryptobackup.js';

const lockOf = s => { const l = s.settings?.bkLock; return l && l.id && l.salt && l.check ? l : null; };
let keyState = { id: null, ok: false };
async function keyReady(lock) { if (!lock) return false; if (keyState.id === lock.id) return keyState.ok; const k = await CB.loadKey(lock.id); keyState = { id: lock.id, ok: !!k }; return !!k; }

// ---- backup text for every export path ----
// Returns { text, locked } or null (cancelled / no key for an unattended auto-backup — never falls back to plain text).
export async function backupPayload({ auto = false } = {}) {
  const s = getState(), lock = lockOf(s), plain = exportJSON();
  if (!lock) return { text: plain, locked: false };
  if (!CB.supported()) return null;
  let key = await CB.loadKey(lock.id);
  if (!key) { if (auto) return null; key = await askPassword(lock); if (!key) return null; }
  return { text: await CB.encryptWithKey(plain, key, CB.unb64(lock.salt), lock.iter), locked: true };
}
export const backupName = (base, locked) => base + (locked ? '-protected' : '') + '.json';

// Re-enter the password on this device (verified against a small check blob made when protection was turned on).
function askPassword(lock, { title = 'Enter your backup password', sub = 'Backups are password-protected. Enter the password once on this device and they will be protected automatically from then on.' } = {}) {
  return new Promise(res => {
    let done = false;
    const sh = sheet(`<h2 style="margin-bottom:6px">${title}</h2><p class="muted small" style="margin-bottom:14px">${sub}</p>
    <div class="field"><label for="ap-pw">Password</label><input class="inp" id="ap-pw" type="password" autocomplete="current-password"></div>
    <p class="tiny dt-err" id="ap-err" role="alert"></p><button class="btn" id="ap-ok">Continue</button>`, { onClose: () => { if (!done) res(null); } });
    const inp = $('#ap-pw', sh.el), err = $('#ap-err', sh.el), ok = $('#ap-ok', sh.el);
    setTimeout(() => inp.focus(), 300);
    const go = async () => {
      if (!inp.value) { err.textContent = 'Type your password.'; return; }
      ok.disabled = true; ok.textContent = 'Checking…';
      try {
        const key = await CB.deriveKey(inp.value, CB.unb64(lock.salt), lock.iter);
        if (await CB.decryptWithKey(CB.parseEnvelope(lock.check), key) !== 'forge-ok') throw new Error();
        await CB.storeKey(lock.id, key); keyState = { id: lock.id, ok: true };
        done = true; res(key); sh.close();
      } catch (e) { err.textContent = 'That password doesn\'t match. Check caps lock and try again.'; ok.disabled = false; ok.textContent = 'Continue'; inp.select(); }
    };
    ok.onclick = go; inp.onkeydown = e => { if (e.key === 'Enter') go(); };
  });
}

// ---- restore: called by backup.js for files that are password-protected. Resolves to the plain JSON text or null. ----
export function unlockBackup(text, fileLabel = '') {
  const env = CB.parseEnvelope(text); if (!env) return Promise.resolve(null);
  if (!CB.supported()) { toast('This browser can\'t open protected backups'); return Promise.resolve(null); }
  return new Promise(res => {
    let done = false;
    const sh = sheet(`<div class="dt-lock-ic" aria-hidden="true">🔒</div><h2 style="margin-bottom:6px;text-align:center">Password-protected backup</h2>
    <p class="muted small" style="margin-bottom:14px;text-align:center">${fileLabel ? C.esc(fileLabel) + '<br>' : ''}Made ${env.created ? C.esc(C.fmtDate(String(env.created).slice(0, 10))) : 'with Forge'}. Enter the password that was set when it was saved.</p>
    <div class="field"><label for="ub-pw">Backup password</label><input class="inp" id="ub-pw" type="password" autocomplete="current-password"></div>
    <p class="tiny dt-err" id="ub-err" role="alert"></p><button class="btn" id="ub-ok">Unlock</button>
    <p class="tiny" style="margin-top:10px;text-align:center">Forgot it? A protected backup can't be opened without its password — there is no reset, by design.</p>`, { onClose: () => { if (!done) res(null); }, label: 'Unlock password-protected backup' });
    const inp = $('#ub-pw', sh.el), err = $('#ub-err', sh.el), ok = $('#ub-ok', sh.el);
    setTimeout(() => inp.focus(), 300);
    const go = async () => {
      if (!inp.value) { err.textContent = 'Type the backup password.'; return; }
      ok.disabled = true; ok.textContent = 'Unlocking…';
      try {
        if (env.v !== 1 || env.kdf?.name !== 'PBKDF2' || env.cipher?.name !== 'AES-GCM') throw Object.assign(new Error(), { code: 'version' });
        const key = await CB.deriveKey(inp.value, CB.unb64(env.kdf.salt), +env.kdf.iterations);
        const plain = await CB.decryptWithKey(env, key);
        // the restored data asks for protection with the same password: remember the key so the next backups stay protected
        try { const l = JSON.parse(plain)?.settings?.bkLock; if (l?.id && l.salt === env.kdf.salt && +l.iter === +env.kdf.iterations) await CB.storeKey(l.id, key); } catch (e) {}
        done = true; res(plain); sh.close();
      } catch (e) {
        err.textContent = e.code === 'version' ? 'This backup was made by a newer version of Forge. Update the app and try again.' : e.code === 'format' ? 'This file looks damaged.' : 'Wrong password — check caps lock and try again.';
        ok.disabled = false; ok.textContent = 'Unlock'; inp.select(); haptic([20, 40, 20]);
      }
    };
    ok.onclick = go; inp.onkeydown = e => { if (e.key === 'Enter') go(); };
  });
}

// ---- Settings › Data & backup mount ----
export function dataToolsHTML(s) {
  const lock = lockOf(s), nat = N.hasNative();
  return `<button class="btn sec" data-act="csvSheet" style="margin-bottom:10px">Export spreadsheet (CSV)…</button>
  <button class="ex-row dt-lock" data-act="bkLock"><div class="grow"><b>Protect backups with a password</b><span>${lock ? 'On · backups need your password to open' : 'Off · anyone with a backup file can read it'}</span></div><span class="pill ${lock ? 'on' : ''}" aria-hidden="true">${lock ? 'On' : 'Off'}</span></button>
  <button class="ex-row" data-act="cloudTip" style="margin-bottom:10px"><div class="grow"><b>Keep a copy in the cloud</b><span>${nat ? 'Share backup… → Drive, OneDrive or email' : 'Upload the file to Drive, OneDrive or email'}</span></div><span class="chev" aria-hidden="true">›</span></button>`;
}
A.cloudTip = () => {
  const nat = N.hasNative();
  const sh = sheet(`<h2 style="margin-bottom:10px">Keep a backup in the cloud</h2>
  <ol class="dt-steps small">${nat ? `<li>Tap <b>Share backup…</b> in Settings › Data &amp; backup.</li><li>In the share sheet pick <b>Drive</b> (or OneDrive, Dropbox, Gmail…).</li><li>Choose a folder (e.g. "Forge backups") and tap <b>Save</b>.</li><li>New phone? Install Forge, then Settings › <b>Restore from backup…</b> and pick the file from Drive.</li>` : `<li>Tap <b>Export backup (JSON)</b> — the file lands in your Downloads.</li><li>Upload it to Google Drive / OneDrive, or email it to yourself.</li><li>To restore: Settings › <b>Restore from backup…</b> and pick the file.</li>`}</ol>
  <p class="tiny" style="margin:10px 0 14px">Forge never uploads anything by itself — the copy goes only where you send it. Turn on <b>Protect backups with a password</b> first if you'd rather the cloud copy can't be read by anyone else.</p>
  <button class="btn" data-ok>Got it</button>`);
  sh.el.querySelector('[data-ok]').onclick = () => sh.close();
};

// ---- CSV export sheet ----
A.csvSheet = () => {
  const s = getState(), nat = N.hasNative(), u = C.uW(s.settings.units);
  const counts = TABLES.map(([k, l, sub, fn]) => [k, l, sub, fn(s).rows.length]);
  const sh = sheet(`<h2 style="margin-bottom:6px">Export spreadsheet</h2><p class="muted small" style="margin-bottom:12px">Each table is its own CSV file that opens in Excel, Google Sheets or Numbers. Dates are YYYY-MM-DD, weights in ${u}.</p>
  ${counts.map(([k, l, sub, n]) => `<div class="dt-row"><div class="grow"><b>${l}</b><span>${n ? `${sub} · ${n.toLocaleString()} row${n === 1 ? '' : 's'}` : 'Nothing logged yet'}</span></div><button class="btn sm sec" data-csv="${k}" ${n ? '' : 'disabled'} aria-label="${nat ? 'Share' : 'Download'} ${l} CSV">${nat ? 'Share' : 'Download'}</button></div>`).join('')}
  <p class="tiny" style="margin-top:10px">${nat ? 'Share opens Android\'s share sheet: save to Drive, send by email, or open in Sheets.' : 'Files download to your device.'} Your AI key and settings are never included.</p>`, { label: 'Export spreadsheet' });
  sh.el.addEventListener('click', async e => {
    const b = e.target.closest('[data-csv]'); if (!b || b.disabled) return;
    const r = tableCSV(getState(), b.dataset.csv); if (!r) return;
    const name = `forge-${b.dataset.csv}-${C.dayKey()}.csv`;
    const res = nat ? await N.shareBackup(r.csv, name, 'text/csv') : await N.saveBackup(r.csv, name, 'text/csv');
    if (res?.ok) { b.textContent = '✓ ' + (nat ? 'Shared' : 'Saved'); haptic(15); } else toast('Could not export ' + name);
  });
};

// ---- password protection sheet ----
A.bkLock = async () => {
  const s = getState(), lock = lockOf(s);
  if (!CB.supported()) return toast('This browser can\'t encrypt files');
  if (!lock) return setPassword();
  const ready = await keyReady(lock);
  const sh = sheet(`<div class="dt-lock-ic" aria-hidden="true">🔒</div><h2 style="text-align:center;margin-bottom:6px">Backups are password-protected</h2>
  <p class="muted small" style="text-align:center;margin-bottom:14px">Since ${C.fmtDate(C.dayKey(new Date(lock.at || Date.now())))}. Manual and weekly automatic backups are encrypted (AES-256). Restoring one asks for the password.</p>
  ${ready ? '' : '<div class="card ins-card warn" style="margin-bottom:12px"><p class="small">This device needs your password once before it can protect new backups. Until then, automatic backups are paused (they are never saved unprotected).</p></div>'}
  ${ready ? '' : '<button class="btn" data-l="enter" style="margin-bottom:10px">Enter password</button>'}
  <button class="btn sec" data-l="change" style="margin-bottom:10px">Change password</button>
  <button class="btn danger" data-l="off">Turn off protection</button>
  <p class="tiny" style="margin-top:10px">Files you already saved keep the password they were made with.</p>`, { label: 'Backup password protection' });
  sh.el.addEventListener('click', async e => {
    const b = e.target.closest('[data-l]'); if (!b) return;
    sh.close();
    if (b.dataset.l === 'enter') { if (await askPassword(lock, { title: 'Enter your backup password', sub: 'The password you chose when you turned on protection.' })) { toast('Password accepted ✓'); render(); } }
    if (b.dataset.l === 'change') setTimeout(setPassword, 260);
    if (b.dataset.l === 'off') { mutate(st => { delete st.settings.bkLock; }); await CB.clearKeys(); keyState = { id: null, ok: false }; toast('Protection off — new backups are plain files'); render(); }
  });
};
function setPassword() {
  const had = !!lockOf(getState());
  const sh = sheet(`<div class="dt-lock-ic" aria-hidden="true">🔒</div><h2 style="text-align:center;margin-bottom:6px">${had ? 'New backup password' : 'Protect backups with a password'}</h2>
  <p class="muted small" style="text-align:center;margin-bottom:14px">Backup files will be encrypted, so a copy in Drive, email or Downloads can't be read without the password. Your data in the app itself is not affected.</p>
  <div class="field"><label for="sp-1">Password (at least 8 characters)</label><input class="inp" id="sp-1" type="password" autocomplete="new-password"></div>
  <div class="field"><label for="sp-2">Type it again</label><input class="inp" id="sp-2" type="password" autocomplete="new-password"></div>
  <div class="dt-warn"><b>⚠️ There is no password reset.</b> Forge never stores your password. If you forget it, protected backups <b>cannot be opened by anyone</b> — including you. Write it down somewhere safe.</div>
  <label class="row small dt-ack"><input type="checkbox" id="sp-ack"> I understand a forgotten password means those backups are lost</label>
  <p class="tiny dt-err" id="sp-err" role="alert"></p><button class="btn" id="sp-ok">${had ? 'Change password' : 'Turn on protection'}</button>`, { label: 'Set backup password' });
  const v = id => $(id, sh.el), err = v('#sp-err'), ok = v('#sp-ok');
  setTimeout(() => v('#sp-1').focus(), 300);
  ok.onclick = async () => {
    const a = v('#sp-1').value, b = v('#sp-2').value;
    if (a.length < 8) return void (err.textContent = 'Use at least 8 characters — a short sentence is easy to remember and hard to guess.');
    if (a !== b) return void (err.textContent = 'The two passwords don\'t match.');
    if (!v('#sp-ack').checked) return void (err.textContent = 'Tick the box to confirm you understand there is no reset.');
    ok.disabled = true; ok.textContent = 'Securing…'; err.textContent = '';
    try {
      const salt = CB.newSalt(), iter = CB.ITERATIONS, key = await CB.deriveKey(a, salt, iter), id = 'k' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
      const check = await CB.encryptWithKey('forge-ok', key, salt, iter);
      await CB.clearKeys(); await CB.storeKey(id, key); keyState = { id, ok: true };
      mutate(st => { st.settings.bkLock = { id, salt: CB.b64(salt), iter, check, at: Date.now() }; });
      sh.close(); haptic([20, 30, 20]); toast(had ? 'Backup password changed ✓' : 'Backups are now password-protected 🔒'); render();
    } catch (e) { console.warn(e); err.textContent = 'Could not set up encryption on this device.'; ok.disabled = false; ok.textContent = 'Try again'; }
  };
}
