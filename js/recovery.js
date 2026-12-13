// Recovery page (#/recovery) + the compact card on Progress. Scoring lives in recoverylogic.js (pure, node-tested).
// Combines sleep, resting HR / HRV vs the user's own 4-week normal, pre-workout check-ins and training load into a
// conservative "ready / take it easy / rest" call, and says exactly which signals drove it.
import { $, I, toast, sheet, haptic } from './ui.js';
import { getState, mutate, daily } from './store.js';
import * as C from './calc.js';
import { A, render } from './core.js';
import { mascotSVG } from './mascot.js';
import * as R from './recoverylogic.js';

const isNative = () => !!window.Capacitor?.Plugins?.ForgeHealth;
export function recoveryOf(s = getState(), opts) { return R.assess({ daily: s.daily || {}, logs: s.logs || [], readiness: s.readiness || {}, today: C.dayKey() }, opts); }
/** Compact summary for the AI coach / text export, or undefined when there is nothing to say. */
export function recoveryCompact(s = getState()) { try { const a = recoveryOf(s); return a.n ? R.compact(a) : undefined; } catch (e) { return undefined; } }

const TONE = { ready: 'good', easy: 'warn', rest: 'bad', unknown: '' };
const DOT = { good: 'good', ok: 'good', watch: 'warn', poor: 'bad', gap: 'gap' };
const STATE_TXT = { good: 'Normal', ok: 'OK', watch: 'Watch', poor: 'Unusual', gap: 'No data' };

// ---------- small charts (single series, recessive grid, one reference line) ----------
function nightBars(daily, today) {
  const W = 340, H = 118, padB = 20, padT = 12, n = 14, bw = (W - 16) / n, top = 600; // 10 h scale
  const days = [...Array(n)].map((_, i) => C.addDays(today, i - n + 1));
  const Y = m => padT + (1 - Math.min(m, top) / top) * (H - padT - padB);
  const vals = days.map(d => { const v = +daily[d]?.sleepMin; return v >= R.LIM.sleepMin[0] && v <= R.LIM.sleepMin[1] ? v : null; });
  const bars = vals.map((v, i) => {
    const x = 8 + i * bw + bw * 0.2, w = bw * 0.6, lbl = `${C.fmtDate(days[i], { weekday: 'short', day: 'numeric' })}: ${v == null ? 'no data' : R.hm(v)}`;
    if (v == null) return `<g><title>${lbl}</title><rect x="${x}" y="${H - padB - 3}" width="${w}" height="3" rx="1.5" class="rc-nod"/></g>`;
    const y = Y(v), deep = +daily[days[i]]?.deepMin > 0 ? Math.min(+daily[days[i]].deepMin, v) : 0;
    return `<g><title>${lbl}${deep ? ` · deep ${R.hm(deep)}` : ''}</title><rect x="${x}" y="${y}" width="${w}" height="${H - padB - y}" rx="4" class="rc-bar ${v < 360 ? 'lo' : ''}"/>${deep ? `<rect x="${x}" y="${H - padB - (H - padB - Y(deep))}" width="${w}" height="${H - padB - Y(deep)}" rx="3" class="rc-deep"/>` : ''}<rect x="${8 + i * bw}" y="${padT}" width="${bw}" height="${H - padT - padB}" fill="transparent"/></g>`;
  }).join('');
  const labels = days.map((d, i) => (i % 2 === 1 || i === n - 1 ? `<text x="${8 + i * bw + bw / 2}" y="${H - 5}" text-anchor="middle" class="gt">${C.parseKey(d).getDate()}</text>` : '')).join('');
  const y7 = Y(420);
  const aria = 'Sleep per night, last 14 nights: ' + vals.map((v, i) => `${C.parseKey(days[i]).getDate()} ${v == null ? 'no data' : (v / 60).toFixed(1) + ' h'}`).join(', ');
  return `<svg viewBox="0 0 ${W} ${H}" class="chart rc-chart" role="img" aria-label="${aria}"><line x1="8" x2="${W - 8}" y1="${y7}" y2="${y7}" class="rc-ref"/><text x="${W - 8}" y="${y7 - 4}" text-anchor="end" class="gt">7 h</text>${bars}${labels}</svg>`;
}
function spark(pts, base, today, unit, fmt = v => Math.round(v)) {
  if (!pts.length) return '';
  const W = 340, H = 96, padT = 14, padB = 18, padL = 8, padR = 40, n = 14;
  const vs = pts.map(p => p.v).concat(base != null ? [base] : []);
  let lo = Math.min(...vs), hi = Math.max(...vs); const pad = Math.max((hi - lo) * 0.2, 2); lo -= pad; hi += pad;
  const X = d => padL + (n - 1 - C.diffDays(today, d)) / (n - 1) * (W - padL - padR), Y = v => padT + (1 - (v - lo) / (hi - lo)) * (H - padT - padB);
  const path = pts.map((p, i) => `${i && C.diffDays(p.d, pts[i - 1].d) === 1 ? 'L' : 'M'}${X(p.d).toFixed(1)} ${Y(p.v).toFixed(1)}`).join('');
  const dots = pts.map(p => `<g><title>${C.fmtDate(p.d, { weekday: 'short', day: 'numeric' })}: ${fmt(p.v)} ${unit}</title><circle cx="${X(p.d).toFixed(1)}" cy="${Y(p.v).toFixed(1)}" r="4" class="rc-dot"/><circle cx="${X(p.d).toFixed(1)}" cy="${Y(p.v).toFixed(1)}" r="12" fill="transparent"/></g>`).join('');
  const last = pts[pts.length - 1];
  const aria = `Last 14 days, ${pts.length} readings: latest ${fmt(last.v)} ${unit}${base != null ? `, your usual ${fmt(base)} ${unit}` : ''}`;
  return `<svg viewBox="0 0 ${W} ${H}" class="chart rc-chart" role="img" aria-label="${aria}">${base != null ? `<line x1="${padL}" x2="${W - padR}" y1="${Y(base)}" y2="${Y(base)}" class="rc-ref"/><text x="${W - padR + 4}" y="${Y(base) + 4}" class="gt">usual ${fmt(base)}</text>` : ''}<path d="${path}" class="rc-line"/>${dots}<text x="${padL}" y="${H - 3}" class="gt">${C.fmtDate(C.addDays(today, -13))}</text><text x="${W - padR}" y="${H - 3}" text-anchor="end" class="gt">today</text></svg>`;
}

const chip = (state, txt) => `<span class="rc-st ${DOT[state] || ''}"><i aria-hidden="true"></i>${txt || STATE_TXT[state]}</span>`;
function gapHint(k, s) {
  const st = s.settings, nat = isNative();
  if (k === 'sleep') return nat ? (st.hcSleep ? 'Wear your watch to bed — nights appear here the next morning.' : 'Turn on <b>Use sleep from your watch</b> in Settings → Health Connect extras.') : 'Log last night’s sleep with the button below.';
  if (k === 'hr') return nat ? (st.hcRhr ? 'Needs about a week of readings from your watch before it can compare.' : 'Turn on <b>Resting heart rate</b> in Settings → Health Connect extras.') : 'Take your pulse for a minute right after waking and log it below.';
  if (k === 'hrv') return nat ? (st.hcHrv ? 'Your watch may not share HRV with Health Connect — that’s fine, it’s optional.' : 'Optional: turn on <b>HRV</b> in Settings → Health Connect extras.') : 'Comes from a watch via the Android app. Optional.';
  if (k === 'checkin') return 'Answer the 30-second “How are you today?” check-in before a workout.';
  return 'Finish a couple of weeks of workouts to compare this week with your normal.';
}

// ---------- compact card on Progress ----------
export function recoveryCard(s = getState()) {
  let a; try { a = recoveryOf(s); } catch (e) { return ''; }
  const sub = a.verdict === 'unknown' ? 'Sleep, heart rate & training load in one call' : a.drivers[0] ? C.esc(a.drivers[0].charAt(0).toUpperCase() + a.drivers[0].slice(1)) : `Based on ${a.n} signal${a.n > 1 ? 's' : ''} — nothing says back off`;
  return `<button class="card rc-mini" data-go="/recovery" aria-label="Recovery: ${a.title}. Open the recovery page"><span class="rc-mz">${mascotSVG(a.mascot, { size: 50, label: '' })}</span><span class="grow"><span class="tiny rc-k">Recovery · this week</span><b class="rc-t ${TONE[a.verdict]}">${a.verdict === 'unknown' ? 'Check your recovery' : a.title}</b><small>${sub}</small></span><span class="gd-chev" aria-hidden="true">›</span></button>`;
}

// ---------- page ----------
export function recoveryView(host) {
  const s = getState(), today = C.dayKey(), a = recoveryOf(s), sg = a.signals, dl = s.daily || {};
  const nat = isNative(), st = s.settings;
  const anyHc = st.hcSleep || st.hcRhr || st.hcHrv;
  const empty = a.verdict === 'unknown' && !sg.sleep.nights && !sg.hr.pts.length && !sg.hrv.pts.length && !(s.logs || []).length;
  const hero = empty
    ? `<div class="card rc-hero"><div class="empty">${mascotSVG('sleepy', { size: 86 })}<div class="grow"><b style="font-size:17px">No recovery data yet</b><p class="muted small" style="margin-top:4px">Blaze needs a few nights of sleep, your morning heart rate or a couple of check-ins to judge how recovered you are.${nat ? (anyHc ? '' : ' The easiest way: connect your watch through Health Connect.') : ''}</p>${nat ? '' : '<p class="tiny" style="margin-top:6px">With a Galaxy Watch? In the Forge Android app, Settings → Health Connect extras reads your sleep and heart rate automatically.</p>'}${nat ? `<button class="btn sm" data-go="/settings/health/hcx" style="margin-top:10px">${anyHc ? 'Health Connect settings' : 'Enable Health Connect extras'}</button>` : ''}<button class="btn sm sec" data-act="rcLog" style="margin-top:8px">Log last night by hand</button></div></div></div>`
    : `<div class="card rc-hero ${TONE[a.verdict]}" role="status"><div class="row" style="align-items:flex-start"><span class="rc-mz">${mascotSVG(a.mascot, { size: 78, label: '' })}</span><div class="grow"><span class="rc-tag ${TONE[a.verdict]}">Today’s call</span><h2>${a.title}</h2><p class="small">${C.esc(a.msg)}</p></div></div>
      ${a.verdict !== 'unknown' ? `<div class="rc-why"><b class="tiny">What I looked at · ${a.n} of 5 signals${a.confidence === 'low' ? ' · low confidence' : ''}</b><ul>${Object.values(sg).map(x => `<li>${chip(x.state)}<span><b>${x.label}</b></span></li>`).join('')}</ul></div>` : ''}
      <p class="tiny" style="margin-top:10px">A rough guide from your own trends, not medical advice. Feeling ill, feverish, dizzy or chest pain? Don’t train — and see a doctor if it’s more than a cold.</p></div>`;

  // sleep
  const S = sg.sleep, bedTxt = S.bedSd == null ? null : S.bedSd <= 45 ? ['good', `Consistent bedtime (±${Math.round(S.bedSd)} min)`] : S.bedSd <= 90 ? ['watch', `Bedtime varies (±${Math.round(S.bedSd)} min)`] : ['watch', `Irregular bedtime (±${Math.round(S.bedSd)} min) — a steadier routine helps`];
  const sleepCard = `<div class="card"><h3><span>Sleep <span class="muted small">· 14 nights</span></span>${chip(S.state)}</h3>
    ${S.nights || series14(dl, 'sleepMin', today) ? `<div class="rc-stats"><div class="stat"><b>${S.last != null ? R.hShort(S.last) : '–'}</b><span>Last night</span></div><div class="stat"><b>${S.avg != null ? R.hShort(S.avg) : '–'}</b><span>7-night avg${S.nights < 3 ? ' (needs 3)' : ''}</span></div><div class="stat"><b>${S.baseAvg != null ? R.hShort(S.baseAvg) : '–'}</b><span>4 weeks before</span></div></div>${nightBars(dl, today)}
      <p class="small muted" style="margin-top:6px">${C.esc(S.text)}</p>${bedTxt ? `<p class="small" style="margin-top:4px">${chip(bedTxt[0], bedTxt[1])}</p>` : ''}${S.deepAvg != null ? `<p class="tiny" style="margin-top:6px">Deep sleep averages ${R.hm(S.deepAvg)} (darker part of each bar). Watch sleep stages are rough estimates — total sleep matters most.</p>` : ''}`
      : `<p class="small muted">${gapHint('sleep', s)}</p>`}</div>`;

  // heart
  const H = sg.hr, V = sg.hrv;
  const heartCard = `<div class="card"><h3><span>${H.label}</span>${chip(H.state)}</h3>${H.pts.length ? spark(H.pts, H.base, today, 'bpm') : ''}<p class="small muted" style="margin-top:4px">${C.esc(H.text)}${H.state === 'gap' ? ' ' + gapHint('hr', s) : ''}</p>${H.key === 'hrLow' && H.pts.length ? '<p class="tiny" style="margin-top:4px">Your watch doesn’t share a resting heart rate, so this uses each day’s lowest reading. Only the trend against your own normal matters.</p>' : ''}${H.dropped ? `<p class="tiny">${H.dropped} implausible reading${H.dropped > 1 ? 's' : ''} ignored.</p>` : ''}<p class="tiny" style="margin-top:6px">A resting heart rate a few beats above your normal for 2–3 days often follows short sleep, stress, alcohol, a hard week or a cold coming on.</p></div>`;
  const hrvCard = V.pts.length || st.hcHrv ? `<div class="card"><h3><span>Heart-rate variability</span>${chip(V.state)}</h3>${V.pts.length ? spark(V.pts, V.base, today, 'ms') : ''}<p class="small muted" style="margin-top:4px">${C.esc(V.text)}${V.state === 'gap' ? ' ' + gapHint('hrv', s) : ''}</p><p class="tiny" style="margin-top:6px">Higher than your own normal is generally good; it varies a lot between people, so never compare yours with someone else’s.</p></div>` : '';

  // check-ins
  const K = sg.checkin, wk = [...Array(7)].map((_, i) => C.addDays(today, i - 6)), byD = Object.fromEntries((K.week || []).map(x => [x.d, x.mode]));
  const MODE = { normal: ['good', 'Good'], easy: ['warn', 'Lighter'], recover: ['bad', 'Rough'] };
  const ckCard = `<div class="card"><h3><span>How you felt <span class="muted small">· pre-workout check-ins</span></span>${chip(K.state)}</h3><div class="rc-week">${wk.map(d => { const m = byD[d]; return `<div class="${m ? MODE[m][0] : 'none'}"><i aria-hidden="true"></i><span>${C.fmtDate(d, { weekday: 'narrow' })}</span><small>${m ? MODE[m][1] : '–'}</small></div>`; }).join('')}</div><p class="small muted" style="margin-top:8px">${C.esc(K.text || '')}${K.state === 'gap' ? ' ' + gapHint('checkin', s) : ''}</p></div>`;

  // load
  const Lg = sg.load, u = st.units;
  const loadCard = `<div class="card"><h3><span>Training load <span class="muted small">· last 7 days</span></span>${chip(Lg.state)}</h3><div class="rc-stats"><div class="stat"><b>${Lg.sets}</b><span>Sets${Lg.avgSets != null ? ` (avg ${Math.round(Lg.avgSets)})` : ''}</span></div><div class="stat"><b>${Lg.workouts}</b><span>Workouts${Lg.cardioMin ? ` · ${Lg.cardioMin} min cardio` : ''}</span></div><div class="stat"><b>${Math.round(+C.dispW(Lg.vol, u, 0)).toLocaleString()}</b><span>${C.uW(u)} lifted${Lg.avgVol != null ? ` (avg ${Math.round(+C.dispW(Lg.avgVol, u, 0)).toLocaleString()})` : ''}</span></div></div>${Lg.avgSets ? `<div class="rc-meter" role="img" aria-label="This week ${Lg.sets} sets, ${Math.round(Lg.ratio * 100)} percent of your 4-week average"><i style="width:${Math.min(100, Lg.sets / Math.max(Lg.sets, Lg.avgSets * 1.6) * 100)}%"></i><b style="left:${Math.min(100, Lg.avgSets / Math.max(Lg.sets, Lg.avgSets * 1.6) * 100)}%"></b></div>` : ''}<p class="small muted" style="margin-top:8px">${C.esc(Lg.text)}${Lg.state === 'gap' && !Lg.workouts ? ' ' + gapHint('load', s) : ''}</p><p class="tiny" style="margin-top:4px">Muscles grow while you recover. A lighter week is never a problem — sudden big jumps are what to avoid.</p></div>`;

  const gaps = a.gaps.filter(k => !(k === 'hrv' && !st.hcHrv && !V.pts.length && nat));
  const gapCard = !empty && gaps.length ? `<div class="card"><h3>Missing data</h3><ul class="rc-gaps">${gaps.map(k => `<li><b>${sg[k].label}</b><span class="small muted">${gapHint(k, s)}</span></li>`).join('')}</ul></div>` : '';

  host.innerHTML = `<button class="back" data-go="/progress">${I.back} Progress</button><div class="top"><div><h1>Recovery</h1><div class="sub">This week vs your own normal${st.hcRecAt ? ` · synced ${new Date(st.hcRecAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : ''}</div></div><button class="iconbtn" data-act="rcLog" aria-label="Log sleep and resting heart rate">${I.plus || '+'}</button></div>
  ${hero}${empty ? '' : sleepCard + heartCard + hrvCard + ckCard + loadCard + gapCard}
  ${empty ? '' : '<button class="btn sec" data-act="rcLog" style="margin-bottom:14px">Log sleep / morning pulse by hand</button>'}`;
}
const series14 = (dl, k, today) => R.series(dl, k, C.addDays(today, -13), today).length;

// manual entry: last night's sleep + morning pulse. Typed values are the user's and are never overwritten by imports.
A.rcLog = () => {
  const s = getState(), d = C.dayKey(), row = s.daily[d] || {};
  const h = row.sleepMin ? Math.floor(row.sleepMin / 60) : '', m = row.sleepMin ? Math.round(row.sleepMin % 60) : '';
  const sh = sheet(`<h2 style="margin-bottom:4px">Last night</h2><p class="muted small" style="margin-bottom:14px">Both optional. What you type here always wins over watch data.</p>
  <div class="field"><label>Sleep</label><div class="grid2"><input class="inp" id="rc-h" type="number" inputmode="numeric" min="0" max="16" placeholder="hours" value="${h}" aria-label="Hours slept"><input class="inp" id="rc-m" type="number" inputmode="numeric" min="0" max="59" placeholder="minutes" value="${m}" aria-label="Minutes"></div></div>
  <div class="field"><label>Morning pulse (bpm)</label><input class="inp" id="rc-p" type="number" inputmode="numeric" placeholder="e.g. 62" value="${row.rhr || ''}"><small class="bm-tip">Right after waking, still lying down: count your pulse for 60 seconds.</small></div>
  <button class="btn" id="rc-ok">Save</button>`, { label: 'Log last night' });
  $('#rc-ok', sh.el).onclick = () => {
    const hh = $('#rc-h', sh.el).value, mm = $('#rc-m', sh.el).value, pp = $('#rc-p', sh.el).value;
    const mins = hh === '' && mm === '' ? null : (+hh || 0) * 60 + (+mm || 0), bpm = pp === '' ? null : +pp;
    if (mins != null && !(mins >= 60 && mins <= 960)) return toast('Sleep should be between 1 and 16 hours');
    if (bpm != null && !(bpm >= 30 && bpm <= 120)) return toast('A resting pulse is usually 40–100 bpm — check the number');
    if (mins == null && bpm == null) return toast('Enter your sleep or pulse');
    mutate(st => { const x = daily(st, d), own = k => { x.hcx = (x.hcx || []).filter(y => y !== k); }; if (mins != null) { x.sleepMin = mins; own('sleepMin'); } if (bpm != null) { x.rhr = Math.round(bpm); own('rhr'); } if (x.hcx && !x.hcx.length) delete x.hcx; });
    sh.close(); haptic(15); toast('Saved ✓'); render();
  };
};
