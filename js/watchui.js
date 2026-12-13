// Settings → Galaxy Watch (Android app only): connection status of the Forge Wear OS app and how to
// install it without the Play Store. Native side: ForgeWear.kt / android-app/README.md.
import { $, toast } from './ui.js';
import { A } from './core.js';
import * as N from './native.js';

export const WEAR_APK = 'https://loiyhabhab.github.io/gym-app/forge-wear.apk';

function statusHTML(st) {
  if (!st) return { chip: '<span class="chip">Update app</span>', text: 'Update the Forge phone app to the latest APK to connect a watch.' };
  if (!st.available) return { chip: '<span class="chip warn">Unavailable</span>', text: 'Watch connection needs Google Play services and the Galaxy Wearable app on this phone.' };
  if (!st.connected) return { chip: '<span class="chip">Not connected</span>', text: 'No watch is connected right now. Check Bluetooth and the Galaxy Wearable app.' };
  const name = st.watchName ? `<b>${String(st.watchName).replace(/[<>&"]/g, '')}</b>` : 'Your watch';
  if (!st.appInstalled) return { chip: '<span class="chip warn">App not installed</span>', text: `${name} is connected, but the Forge watch app isn't on it yet — see the steps below.` };
  return { chip: '<span class="chip good">Connected ✓</span>', text: `${name} has Forge. Run a whole workout from the watch: <b>Start</b> today's session, Done set / Skip rest with a rest ring, answer “how did it feel?”, then <b>Save &amp; finish</b> — the phone can stay in your pocket with Forge open in the background. Also +250 ml water.`, ok: true };
}

const STEPS = `<ol class="wt-steps small">
  <li><b>On a computer</b>, install Google's free <b>SDK Platform-Tools</b> (it contains <code>adb</code>) and download <a href="${WEAR_APK}" target="_blank" rel="noopener">forge-wear.apk</a>.</li>
  <li><b>Watch:</b> Settings → About watch → Software information → tap <b>Software version</b> 5 times until “Developer mode turned on”.</li>
  <li><b>Watch:</b> Settings → Developer options → turn on <b>ADB debugging</b> and <b>Wireless debugging</b>. Watch and computer must be on the same Wi-Fi.</li>
  <li><b>Watch:</b> Wireless debugging → <b>Pair new device</b>. On the computer run <code>adb pair IP:port</code> with the address and enter the 6-digit code shown.</li>
  <li>Then run <code>adb connect IP:port</code> (the address on the main Wireless debugging screen — a different port) and <code>adb install -r forge-wear.apk</code>.</li>
  <li>Turn Wireless debugging off again (saves battery). Open <b>Forge</b> from the watch's app list; add the <b>Forge workout</b> tile if you like.</li>
</ol>
<p class="tiny">No Play Store means <b>no automatic updates</b>: to update, download the new forge-wear.apk and repeat step 5. Your phone and watch apps must both come from this site (same signing key) to talk to each other.</p>`;

function paint(card, st) {
  const h = statusHTML(st);
  $('.wt-chip', card).innerHTML = h.chip;
  $('.wt-text', card).innerHTML = h.text;
  $('.wt-sync', card).hidden = !h.ok;
  card.setAttribute('aria-busy', 'false');
  const d = $('details', card); if (d && !h.ok && st && st.available && st.connected) d.open = true;
}

async function refresh(card) { if (card?.isConnected) paint(card, await N.watchStatus()); }

A.watchSync = async () => { toast((await N.syncWatch()) ? 'Sent to your watch ✓' : 'Could not reach the watch'); };
A.watchCopy = async () => { try { await navigator.clipboard.writeText(WEAR_APK); toast('Link copied'); } catch (e) { toast(WEAR_APK); } };

/** Mounted by settingsView (views2.js) after the native cards; no-op in a browser. */
export function watchSettings(host) {
  if (!N.hasNative() || host.querySelector('#watchcard')) return;
  const anchor = host.querySelector('#hcx') || host.querySelector('#stepcard');
  const html = `<div class="card wt-card" id="watchcard" aria-busy="true"><h3><span>⌚ Galaxy Watch</span><span class="wt-chip"><span class="chip">Checking…</span></span></h3>
    <p class="small muted wt-text">Looking for your watch…</p>
    <button class="btn sm sec wt-sync" data-act="watchSync" hidden>Sync now</button>
    <details class="wt-how"><summary>Install the watch app (no Play Store)</summary>${STEPS}
      <div class="row" style="margin-top:10px"><a class="btn sm" href="${WEAR_APK}" target="_blank" rel="noopener">Download forge-wear.apk</a><button class="btn sm sec" data-act="watchCopy">Copy link</button></div></details></div>`;
  if (anchor) anchor.insertAdjacentHTML('afterend', html); else (host.querySelector('.stagger') || host).insertAdjacentHTML('beforeend', html);
  const card = host.querySelector('#watchcard');
  refresh(card);
  const onVis = () => { if (!card.isConnected) return document.removeEventListener('visibilitychange', onVis); if (!document.hidden) refresh(card); };
  document.addEventListener('visibilitychange', onVis);
}
