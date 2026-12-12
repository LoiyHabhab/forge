#!/usr/bin/env node
// Unit tests for the CSV export (js/export.js) and password-protected backups (js/cryptobackup.js).
//   node dev/test-retention.mjs
import assert from 'node:assert/strict';
import { cell, row, toCSV, num, BOM, workoutsTable, weightsTable, measuresTable, dailyTable, foodTable, tableCSV, TABLES } from '../js/export.js';
import * as CB from '../js/cryptobackup.js';

let n = 0;
const t = async (name, fn) => { try { await fn(); n++; console.log('✓', name); } catch (e) { console.error('✗', name); throw e; } };

// Minimal RFC 4180 parser to prove what we write reads back identically.
function parseCSV(text) {
  if (text.startsWith(BOM)) text = text.slice(1);
  const rows = []; let r = [], f = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; continue; }
    if (c === '"' && f === '') q = true; else if (c === ',') { r.push(f); f = ''; } else if (c === '\r' && text[i + 1] === '\n') { r.push(f); rows.push(r); r = []; f = ''; i++; } else f += c;
  }
  if (f !== '' || r.length) { r.push(f); rows.push(r); }
  return rows;
}

await t('cell: plain, numbers, empties', () => {
  assert.equal(cell('Leg press'), 'Leg press');
  assert.equal(cell(82.5), '82.5'); assert.equal(cell(0), '0'); assert.equal(cell(-1.25), '-1.25');
  assert.equal(cell(null), ''); assert.equal(cell(undefined), ''); assert.equal(cell(''), ''); assert.equal(cell(NaN), ''); assert.equal(cell(Infinity), '');
  assert.equal(cell(true), 'yes');
});
await t('cell: RFC 4180 quoting', () => {
  assert.equal(cell('a,b'), '"a,b"');
  assert.equal(cell('say "hi"'), '"say ""hi"""');
  assert.equal(cell('line1\nline2'), '"line1\nline2"');
  assert.equal(cell('cr\r'), '"cr\r"');
  assert.equal(cell(' padded '), '" padded "');
});
await t('cell: spreadsheet formula injection is neutralised', () => {
  assert.equal(cell('=HYPERLINK("x")'), `"'=HYPERLINK(""x"")"`);
  assert.equal(cell('+1'), "'+1"); assert.equal(cell('-5'), "'-5"); assert.equal(cell('@cmd'), "'@cmd");
  assert.equal(cell(-5), '-5'); // real numbers stay numbers
});
await t('num: locale-independent, no float noise, no exponent', () => {
  assert.equal(String(num(0.1 + 0.2, 2)), '0.3'); assert.equal(num('82.46', 1), 82.5); assert.equal(num('abc'), null); assert.equal(num(null), null);
  assert.equal(String(num(1e-9, 2)), '0'); assert.equal(String(num(1234567.891, 1)), '1234567.9');
  // even with a comma-decimal default locale the output uses '.'
  assert.ok(!cell(num(2.5, 1)).includes(','));
});
await t('toCSV: BOM, CRLF, round-trips through a strict parser', () => {
  const header = ['Date', 'Food', 'kcal'], rows = [['2026-01-02', 'Eggs, "free range"\nboiled', 155.5], ['2026-01-03', 'Café crème ☕', null]];
  const csv = toCSV(header, rows);
  assert.ok(csv.startsWith('﻿')); assert.ok(csv.endsWith('\r\n')); assert.equal(csv.split('\r\n').length, 4);
  const back = parseCSV(csv);
  assert.deepEqual(back, [header, ['2026-01-02', 'Eggs, "free range"\nboiled', '155.5'], ['2026-01-03', 'Café crème ☕', '']]);
  assert.equal(row(['a', 1]), 'a,1');
});

const S = {
  settings: { units: 'kg' },
  logs: [
    { d: '2026-03-02', name: 'Workout A', type: 'lift', exercises: [{ id: 'leg-press', feel: 'good', sets: [{ w: 40, r: 8, warm: true }, { w: 80, r: 10 }, { w: 80, r: 9 }] }, { id: 'plank', sets: [{ w: 0, r: 30 }] }] },
    { d: '2026-03-03', name: 'Walk', type: 'cardio', mins: 25, feel: 'easy', exercises: [] },
  ],
  weights: [{ d: '2026-03-01', kg: 100.04 }, { d: '2026-03-08', kg: 99.2 }],
  measures: [{ d: '2026-03-01', waist: 104 }, { d: '2026-03-01', neck: 41.25 }, { d: '2026-03-08', chest: 110 }, { d: 'bad' }],
  daily: { '2026-03-01': { kcal: 2100, protein: 150, water: 2.5, steps: 8000 }, '2026-03-02': { kcal: 0, protein: 0, water: 0, steps: 0 }, junk: {} },
  food: { log: { '2026-03-01': [{ m: 'b', n: '=cmd|"/c calc"', q: 2, u: 'egg', k: 155, p: 13, c: 1.1, f: 11 }] } },
};
await t('workouts table: one row per set, warm-ups labelled, timed sets in Seconds, cardio in Minutes', () => {
  const { header, rows } = workoutsTable(S);
  assert.deepEqual(header, ['Date', 'Workout', 'Exercise', 'Set', 'Set type', 'Weight (kg)', 'Reps', 'Seconds', 'Minutes', 'Feel']);
  assert.equal(rows.length, 5);
  assert.deepEqual(rows[0].slice(3, 7), [null, 'warm-up', 40, 8]);
  assert.deepEqual(rows[1].slice(3, 10), [1, 'working', 80, 10, null, null, 'good']);
  assert.deepEqual(rows[2].slice(3, 5), [2, 'working']);
  assert.equal(rows[3][7], 30); assert.equal(rows[3][6], null); assert.equal(rows[3][5], null); // plank: seconds, no weight
  assert.equal(rows[4][8], 25); assert.equal(rows[4][4], 'cardio'); assert.equal(rows[4][9], 'easy');
});
await t('weights in lb when the user uses lb', () => {
  const r = weightsTable({ ...S, settings: { units: 'lb' } });
  assert.equal(r.header[1], 'Weight (lb)'); assert.equal(r.rows[0][1], 220.55);
  assert.equal(weightsTable(S).rows[0][1], 100.04);
});
await t('measurements merged per day; daily skips empty rows; food diary keeps text safe', () => {
  const m = measuresTable(S); assert.equal(m.rows.length, 2); assert.deepEqual(m.rows[0], ['2026-03-01', 104, null, null, null, null, 41.3, null]);
  const d = dailyTable(S); assert.equal(d.rows.length, 1); assert.deepEqual(d.rows[0], ['2026-03-01', 2100, 150, null, null, 2.5, 8000]);
  const f = tableCSV(S, 'food'); assert.equal(f.count, 1); const back = parseCSV(f.csv); assert.equal(back[1][1], 'Breakfast'); assert.equal(back[1][2], `'=cmd|"/c calc"`);
  assert.equal(foodTable({}).rows.length, 0);
});
await t('every table tolerates an empty / blank state', () => {
  for (const [k] of TABLES) { const r = tableCSV({ settings: {} }, k); assert.equal(r.count, 0); assert.equal(parseCSV(r.csv).length, 1); }
  assert.equal(tableCSV({}, 'nope'), null);
});

// ---------- crypto ----------
const DATA = JSON.stringify({ v: 2, profile: { name: 'Zoë' }, logs: [{ d: '2026-01-01' }], note: 'ünïcödé ✓ 🔥' });
await t('encrypt → decrypt roundtrip (default 250k iterations)', async () => {
  const t0 = Date.now(); const env = await CB.encrypt(DATA, 'correct horse battery'); const ms = Date.now() - t0;
  const j = JSON.parse(env);
  assert.equal(j.forge, CB.ENVELOPE); assert.equal(j.v, 1); assert.equal(j.kdf.name, 'PBKDF2'); assert.equal(j.kdf.hash, 'SHA-256');
  assert.ok(j.kdf.iterations >= 200000); assert.equal(j.cipher.name, 'AES-GCM');
  assert.equal(CB.unb64(j.kdf.salt).length, 16); assert.equal(CB.unb64(j.cipher.iv).length, 12);
  assert.ok(!env.includes('Zo') && !env.includes('logs'), 'plaintext leaked into the envelope');
  assert.ok(CB.isEncrypted(env)); assert.ok(!CB.isEncrypted(DATA)); assert.ok(!CB.isEncrypted('not json ' + CB.ENVELOPE));
  assert.equal(await CB.decrypt(env, 'correct horse battery'), DATA);
  console.log(`   (encrypt incl. key derivation: ${ms} ms)`);
});
await t('wrong password and tampering are rejected with code "password"', async () => {
  const env = await CB.encrypt(DATA, 'pw-one-1234', 2000);
  await assert.rejects(CB.decrypt(env, 'pw-one-12345'), e => e.code === 'password');
  await assert.rejects(CB.decrypt(env, ''), e => e.code === 'password');
  const j = JSON.parse(env), ct = CB.unb64(j.data); ct[3] ^= 1; j.data = CB.b64(ct);
  await assert.rejects(CB.decrypt(JSON.stringify(j), 'pw-one-1234'), e => e.code === 'password');
});
await t('fresh salt and IV every time; same key re-used by auto-backups still uses a fresh IV', async () => {
  const a = JSON.parse(await CB.encrypt(DATA, 'samepass12', 2000)), b = JSON.parse(await CB.encrypt(DATA, 'samepass12', 2000));
  assert.notEqual(a.kdf.salt, b.kdf.salt); assert.notEqual(a.cipher.iv, b.cipher.iv); assert.notEqual(a.data, b.data);
  const salt = CB.newSalt(), key = await CB.deriveKey('samepass12', salt, 2000);
  const x = await CB.encryptWithKey(DATA, key, salt, 2000), y = await CB.encryptWithKey(DATA, key, salt, 2000);
  assert.equal(JSON.parse(x).kdf.salt, JSON.parse(y).kdf.salt); assert.notEqual(JSON.parse(x).cipher.iv, JSON.parse(y).cipher.iv);
  assert.equal(await CB.decrypt(x, 'samepass12'), DATA); assert.equal(await CB.decryptWithKey(CB.parseEnvelope(y), key), DATA);
});
await t('unknown version / damaged envelope', async () => {
  const j = JSON.parse(await CB.encrypt(DATA, 'pw12345678', 2000));
  await assert.rejects(CB.decrypt(JSON.stringify({ ...j, v: 2 }), 'pw12345678'), e => e.code === 'version');
  await assert.rejects(CB.decrypt(JSON.stringify({ ...j, kdf: { ...j.kdf, iterations: 5 } }), 'pw12345678'), e => e.code === 'format');
  await assert.rejects(CB.decrypt('{"forge":"nope"}', 'x'), e => e.code === 'format');
});
await t('large backups (2 MB) and unicode passwords (NFC-normalised)', async () => {
  const big = 'x'.repeat(2e6) + '✓';
  const env = await CB.encrypt(big, 'Amélie-pass', 2000);
  assert.equal(await CB.decrypt(env, 'Amélie-pass'), big);
});
console.log(`\n${n} tests passed`);
