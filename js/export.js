// Spreadsheet (CSV) export — pure functions, no DOM (unit-tested in dev/test-retention.mjs).
// One file per table so each opens cleanly in Excel / Google Sheets / Numbers:
//   UTF-8 with BOM (Excel then reads accents and emoji correctly), RFC 4180 quoting, CRLF line ends,
//   ISO dates (YYYY-MM-DD) and '.' decimals whatever the phone's locale, units in the column headers.
import { EX } from './exercises.js';

export const BOM = '﻿';
const LB = 0.45359237;

// One CSV field. Numbers are written plainly (never locale-formatted); text is quoted when it has to be.
// Text that a spreadsheet would run as a formula (=, +, -, @, tab, CR at the start) gets a leading apostrophe.
export function cell(v) {
  if (v == null || v === '') return '';
  if (typeof v === 'number') return Number.isFinite(v) ? String(v) : '';
  if (typeof v === 'boolean') return v ? 'yes' : 'no';
  let t = String(v);
  if (/^[=+\-@\t\r]/.test(t)) t = "'" + t;
  return /[",\r\n]|^\s|\s$/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t;
}
export const row = a => a.map(cell).join(',');
export const toCSV = (header, rows) => BOM + [header, ...rows].map(row).join('\r\n') + '\r\n';

// Round for display without float noise (0.1 + 0.2) and without exponent notation.
export const num = (v, dp = 1) => { const n = +v; if (v == null || v === '' || !Number.isFinite(n)) return null; const f = Math.pow(10, dp); return Math.round(n * f) / f; };
const wOut = (kg, units, dp = 2) => (kg == null || kg === '' ? null : num(units === 'lb' ? +kg / LB : +kg, dp));
const isKey = k => typeof k === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(k);
const FEEL = { easy: 'easy', ok: 'ok', good: 'good', hard: 'hard' };
const MEAL = { b: 'Breakfast', l: 'Lunch', d: 'Dinner', s: 'Snacks' };

// ---- tables ----
export function workoutsTable(s) {
  const u = s.settings?.units === 'lb' ? 'lb' : 'kg';
  const header = ['Date', 'Workout', 'Exercise', 'Set', 'Set type', `Weight (${u})`, 'Reps', 'Seconds', 'Minutes', 'Feel'];
  const rows = [];
  (s.logs || []).filter(l => l && isKey(l.d)).forEach(l => {
    if (l.type === 'cardio' || !(l.exercises || []).length) {
      rows.push([l.d, l.name || (l.type === 'cardio' ? 'Cardio' : 'Workout'), l.type === 'cardio' ? (EX[l.cardioId]?.name || l.name || 'Cardio') : '', null, l.type === 'cardio' ? 'cardio' : '', null, null, null, num(l.mins ?? (l.durationSec ? l.durationSec / 60 : null), 0), FEEL[l.feel] || '']);
      return;
    }
    (l.exercises || []).forEach(e => {
      const ex = EX[e.id], timed = ex?.kind === 'time', bw = ex && (ex.equip === 'bodyweight' || ex.bw) && !(e.sets || []).some(x => +x.w > 0);
      let n = 0;
      (e.sets || []).forEach(x => {
        const warm = !!x.warm; if (!warm) n++;
        rows.push([l.d, l.name || 'Workout', ex?.name || e.id, warm ? null : n, warm ? 'warm-up' : 'working', bw ? null : wOut(x.w, u), timed ? null : num(x.r, 0), timed ? num(x.r, 0) : null, null, warm ? '' : FEEL[e.feel] || '']);
      });
    });
  });
  return { header, rows };
}
export function weightsTable(s) {
  const u = s.settings?.units === 'lb' ? 'lb' : 'kg';
  return { header: ['Date', `Weight (${u})`], rows: (s.weights || []).filter(w => w && isKey(w.d)).map(w => [w.d, wOut(w.kg, u)]) };
}
const MCOLS = [['waist', 'Waist (cm)'], ['chest', 'Chest (cm)'], ['hips', 'Hips (cm)'], ['arm', 'Arm (cm)'], ['thigh', 'Thigh (cm)'], ['neck', 'Neck (cm)'], ['bf', 'Body fat (%)']];
export function measuresTable(s) {
  const by = {};
  (s.measures || []).forEach(m => { if (!m || !isKey(m.d)) return; const o = by[m.d] = by[m.d] || {}; MCOLS.forEach(([k]) => { if (m[k] != null && m[k] !== '' && Number.isFinite(+m[k])) o[k] = +m[k]; }); });
  const rows = Object.keys(by).sort().filter(d => MCOLS.some(([k]) => by[d][k] != null)).map(d => [d, ...MCOLS.map(([k]) => num(by[d][k], 1))]);
  return { header: ['Date', ...MCOLS.map(c => c[1])], rows };
}
export function dailyTable(s) {
  const D = s.daily || {};
  const rows = Object.keys(D).filter(isKey).sort().map(d => { const x = D[d] || {}; return [d, num(x.kcal, 0) || null, num(x.protein, 0) || null, num(x.carbs, 0) || null, num(x.fat, 0) || null, num(x.water, 2) || null, num(x.steps, 0) || null]; })
    .filter(r => r.slice(1).some(v => v != null));
  return { header: ['Date', 'Calories (kcal)', 'Protein (g)', 'Carbs (g)', 'Fat (g)', 'Water (L)', 'Steps'], rows };
}
export function foodTable(s) {
  const L = s.food?.log || {}, rows = [];
  Object.keys(L).filter(isKey).sort().forEach(d => (Array.isArray(L[d]) ? L[d] : []).forEach(e => {
    if (!e) return;
    rows.push([d, MEAL[e.m] || '', e.n || '', num(e.q, 2), e.u || '', num(e.k, 0), num(e.p, 1), num(e.c, 1), num(e.f, 1)]);
  }));
  return { header: ['Date', 'Meal', 'Food', 'Quantity', 'Unit', 'Calories (kcal)', 'Protein (g)', 'Carbs (g)', 'Fat (g)'], rows };
}

// The datasets offered in Settings › Data & backup.
export const TABLES = [
  ['workouts', 'Workouts', 'One row per set', workoutsTable],
  ['weights', 'Body weight', 'Every weigh-in', weightsTable],
  ['measurements', 'Measurements', 'Tape measurements per day', measuresTable],
  ['daily', 'Daily log', 'Calories, protein, water, steps', dailyTable],
  ['food', 'Food diary', 'Every food entry', foodTable],
];
export function tableCSV(s, key) { const t = TABLES.find(x => x[0] === key); if (!t) return null; const { header, rows } = t[3](s); return { csv: toCSV(header, rows), count: rows.length }; }
