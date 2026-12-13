// Safety nets: automatic weekly backup (Android), backup reminder (browser), one-tap restore,
// and the recovery screen shown when stored data can't be read.
import { $, I, toast, sheet, confirmSheet } from './ui.js';
import { getState, mutate, replaceAll, reset, exportJSON, prevSnapshot, loadError, flush } from './store.js';
import * as C from './calc.js';
import { A, render } from './core.js';
import * as N from './native.js';
import { mascotSVG } from './mascot.js';
import { backupPayload, backupName, unlockBackup } from './datatools.js';
import { isEncrypted } from './cryptobackup.js';

const DAY = 864e5, AUTO_PREFIX = 'forge-auto-backup-', UNDO = 'forge.gym.undo';
const daysAgo = t => t ? Math.floor((Date.now() - t) / DAY) : null;
const ago = t => { const d = daysAgo(t); return d == null ? 'never' : d === 0 ? 'today' : d === 1 ? 'yesterday' : d + ' days ago'; };
const summary = j => { const l = Array.isArray(j?.logs) ? j.logs.length : 0, w = Array.isArray(j?.weights) ? j.weights.length : 0, last = Array.isArray(j?.logs) && l ? j.logs[l - 1]?.d : null; return `${l} workout${l === 1 ? '' : 's'} · ${w} weigh-in${w === 1 ? '' : 's'}${last ? ' · last workout ' + C.fmtDate(last) : ''}`; };
export const markBackedUp = () => mutate(s => { s.settings.lastBackup = Date.now(); });

// ---- automatic weekly backup to Downloads (Android app only), keeping the newest 3 ----
let running = false;
export async function autoBackup(force) {
  const s = getState(), p = window.Capacitor?.Plugins?.ForgeNative;
  if (running || !p || !s.profile || !s.plan) return false;
  if (!force && Date.now() - (s.settings.autoBackupAt || 0) < 7 * DAY) return false;
  running = true;
  try {
    const pay = await backupPayload({ auto: true }); if (!pay) return false; // protected but no key on this device yet: skip, never save unprotected
    const r = await p.saveFile({ name: backupName(AUTO_PREFIX + C.dayKey(), pay.locked), mime: 'application/json', text: pay.text });
    mutate(st => { st.settings.autoBackupAt = Date.now(); st.settings.lastBackup = Date.now(); st.settings.autoBackupPath = r?.path || ''; });
    try { await p.pruneFiles({ prefix: AUTO_PREFIX, keep: 3 }); } catch (e) { /* older APK without pruneFiles */ }
    return true;
  } catch (e) { console.warn('auto backup failed', e); return false; } finally { running = false; }
}

// ---- reminder card for the browser (no automatic file access there) ----
export function backupReminder(s) {
  if (N.hasNative() || !s.profile) return '';
  if ((s.logs.length + s.weights.length) < 3) return '';
  const last = s.settings.lastBackup || s.created || Date.now();
  if (Date.now() - last < 14 * DAY || (s.dismissed.bkUntil || 0) > Date.now()) return '';
  return `<div class="card bk-card"><div class="row" style="align-items:flex-start">${mascotSVG('ready', { size: 48 })}<div class="grow"><h3 style="margin-bottom:4px">Back up your progress</h3><p class="small muted">${s.settings.lastBackup ? 'Last backup ' + ago(s.settings.lastBackup) + '.' : 'You haven’t saved a backup yet.'} Your data only lives on this device — ${N.hasNative() ? 'uninstalling the app or clearing its data' : 'clearing site data'} would erase it.</p></div></div><div class="row" style="margin-top:12px"><button class="btn sm" data-act="bkNow">Download backup</button><button class="btn sm sec" data-act="bkLater">Remind me later</button></div></div>`;
}
A.bkNow = async () => { const pay = await backupPayload(); if (!pay) return; const r = await N.saveBackup(pay.text, backupName('forge-backup-' + C.dayKey(), pay.locked)); if (r.ok) { markBackedUp(); toast('Backup saved ✓'); } else toast('Could not save backup'); render(); };
A.bkLater = () => { mutate(s => { s.dismissed.bkUntil = Date.now() + 7 * DAY; }); render(); };

// Line shown in Settings › Data & backup.
export function backupStatus(s) {
  const auto = N.hasNative() ? ` · automatic weekly copy ${s.settings.autoBackupAt ? 'saved ' + ago(s.settings.autoBackupAt) : 'pending'} (newest 3 kept in Downloads)` : '';
  return `<p class="tiny" style="margin:0 0 10px">Last backup: <b>${ago(s.settings.lastBackup)}</b>${auto}</p>`;
}

// ---- restore ----
function validBackup(j) { return j && typeof j === 'object' && j.profile && typeof j.profile === 'object' && j.plan && typeof j.plan === 'object'; }
async function applyRestore(j, label) {
  if (!validBackup(j)) { toast('That file is not a valid Forge backup'); return false; }
  const ok = await confirmSheet({ title: 'Restore this backup?', body: `${C.esc(label)}<br><b>${C.esc(summary(j))}</b><br><br>It replaces what is on this device now. You can undo this from Settings › Data &amp; backup › Restore.`, ok: 'Restore' });
  if (!ok) return false;
  const cur = getState();
  try { flush(); localStorage.setItem(UNDO, JSON.stringify({ at: Date.now(), data: cur })); } catch (e) {}
  const aiKey = cur.settings?.aiKey, bkLock = cur.settings?.bkLock;
  replaceAll(j);
  if (aiKey && !getState().settings.aiKey) mutate(s => { s.settings.aiKey = aiKey; });
  if (bkLock) mutate(s => { s.settings.bkLock = bkLock; }); // this device's backup password stays in force (an older backup must not switch it off)
  toast('Backup restored ✓'); location.hash = '#/today'; render();
  return true;
}
export async function restoreFromText(text, label = 'From the file you picked.') {
  if (isEncrypted(text)) { text = await unlockBackup(text, label); if (text == null) return false; label += ' 🔒 Unlocked with your password.'; }
  let j; try { j = JSON.parse(text); } catch (e) { toast('That file is not a valid Forge backup'); return false; }
  return applyRestore(j, label);
}
function undoData() { try { const u = JSON.parse(localStorage.getItem(UNDO) || 'null'); return u?.data?.profile ? u : null; } catch (e) { return null; } }

A.restore = () => {
  const snap = prevSnapshot(), un = undoData();
  const opt = (act, title, sub) => `<button class="ex-row" data-r="${act}"><div class="grow"><b>${title}</b><span>${sub}</span></div><span class="chev" aria-hidden="true">›</span></button>`;
  const sh = sheet(`<h2 style="margin-bottom:6px">Restore data</h2><p class="muted small" style="margin-bottom:14px">Pick a backup. You'll see what it contains before anything is replaced.</p>
  <label class="ex-row" style="cursor:pointer"><div class="grow"><b>From a backup file…</b><span>A forge-backup or forge-auto-backup .json file${N.hasNative() ? ' (in Downloads)' : ''}</span></div><span class="chev" aria-hidden="true">›</span><input type="file" accept="application/json,.json" id="rs-f" hidden></label>
  ${snap ? opt('snap', 'On-device snapshot', `Saved automatically ${ago(snap.at)} · ${C.esc(summary(snap.data))}`) : ''}
  ${un ? opt('undo', 'Undo last restore', `Back to your data from ${ago(un.at)} · ${C.esc(summary(un.data))}`) : ''}`);
  $('#rs-f', sh.el).onchange = async e => { const f = e.target.files[0]; if (!f) return; sh.close(); restoreFromText(await f.text(), 'File: ' + f.name); };
  sh.el.onclick = e => { const r = e.target.closest('[data-r]')?.dataset.r; if (!r) return; sh.close(); if (r === 'snap') applyRestore(snap.data, 'On-device snapshot from ' + C.fmtDate(snap.day) + '.'); if (r === 'undo') applyRestore(un.data, 'Your data from before the last restore.'); };
};

// ---- recovery screen: stored data exists but can't be read ----
export function recoveryView(host) {
  const err = loadError, snap = prevSnapshot(), size = err?.raw ? (err.raw.length < 1024 ? err.raw.length + ' bytes' : Math.round(err.raw.length / 1024) + ' KB') : '0 bytes';
  host.innerHTML = `<div class="mz-hero">${mascotSVG('sleepy', { size: 110 })}</div>
  <h1 style="font-size:24px;text-align:center;margin-bottom:8px">Your saved data couldn't be read</h1>
  <p class="muted small" style="text-align:center;margin-bottom:16px">${err?.kind === 'storage' ? 'This browser is blocking storage for Forge (private mode or storage disabled).' : `Something damaged the saved data (${size}). Nothing has been deleted — choose what to do.`}</p>
  ${err?.raw ? `<div class="card"><h3>1 · Keep a copy</h3><p class="small muted" style="margin-bottom:12px">Save the raw data first so nothing is lost, even if you start over.</p><button class="btn sec" data-act="rcSave" style="margin-bottom:10px">Save raw data to a file</button><button class="btn sec" data-act="rcCopy">Copy raw data</button></div>` : ''}
  <div class="card"><h3>${err?.raw ? '2 · ' : ''}Get back on track</h3>
  ${snap ? `<button class="btn" data-act="rcSnap" style="margin-bottom:10px">Restore snapshot from ${C.fmtDate(snap.day)}</button><p class="tiny" style="margin:-4px 0 12px">${C.esc(summary(snap.data))}</p>` : ''}
  <label class="btn ${snap ? 'sec' : ''}" style="margin-bottom:10px">Import a backup file<input type="file" accept="application/json,.json" id="rc-f" hidden></label>
  <button class="btn danger" data-act="rcReset">Start fresh</button></div>
  <p class="tiny" style="text-align:center">Error: ${C.esc(err?.error || 'unknown')}</p>`;
  $('#rc-f', host).onchange = async e => { const f = e.target.files[0]; if (!f) return; restoreFromText(await f.text(), 'File: ' + f.name); };
}
A.rcSave = async () => { const r = await N.saveBackup(loadError?.raw || '', 'forge-unreadable-data-' + C.dayKey() + '.txt', 'text/plain'); toast(r.ok ? 'Saved' + (r.path ? ' to ' + r.path : '') : 'Could not save'); };
A.rcCopy = async () => { try { await navigator.clipboard.writeText(loadError?.raw || ''); toast('Copied'); } catch (e) { toast('Copy failed — use Save instead'); } };
A.rcSnap = () => { const snap = prevSnapshot(); if (!snap) return; replaceAll(snap.data); toast('Snapshot restored ✓'); location.hash = '#/today'; render(); };
A.rcReset = async () => { if (await confirmSheet({ title: 'Start fresh?', body: 'The unreadable data will be erased from this device. Save a copy first if you might need it.', ok: 'Erase & start', danger: true })) { reset(); location.hash = '#/today'; render(); } };

// Error boundary for a single view: keeps the app usable and offers the data tools.
export function viewError(host, e) {
  console.error(e);
  host.innerHTML = `<div class="mz-hero">${mascotSVG('sleepy', { size: 96 })}</div><h1 style="font-size:22px;text-align:center;margin-bottom:6px">This screen hit a snag</h1><p class="muted small" style="text-align:center;margin-bottom:16px">Your data is safe. Try another screen, or save a backup.</p>
  <button class="btn" data-go="/today" style="margin-bottom:10px">Go to Today</button><button class="btn sec" data-act="bkNow" style="margin-bottom:10px">Save a backup</button><button class="btn sec" data-act="restore">Restore data…</button>
  <p class="tiny" style="text-align:center;margin-top:14px">${C.esc(String(e?.message || e))}</p>`;
}
