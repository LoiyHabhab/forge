// Builds the watch's exercise animations: android-app/android/wear/src/main/assets/anims.json
// For every animated exercise: the solved stick-figure joints of each pose (same solver as the phone's 2D figure),
// the pose hold times, ms per step, and the cue shown under the figure. Run after changing any js/anim-*.js:
//   node dev/gen-watch-anims.mjs
import fs from 'fs'; import vm from 'vm'; import path from 'path'; import { fileURLToPath, pathToFileURL } from 'url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
globalThis.window = globalThis; globalThis.document = { addEventListener() {}, createElementNS: () => ({}), hidden: false };
for (const f of ['a', 'b', 'c', 'd', 'e']) vm.runInThisContext(fs.readFileSync(path.join(root, `js/anim-${f}.js`), 'utf8'));
const { solve } = await import(pathToFileURL(path.join(root, 'js/figure.js')));
const { EX } = await import(pathToFileURL(path.join(root, 'js/exercises.js')));
const KEYS = ['hip', 'neck', 'head', 'knee', 'foot', 'toe', 'kneeB', 'footB', 'toeB', 'elbow', 'hand', 'elbowB', 'handB'];
const r = v => Math.round(v * 10) / 10;
const out = {};
for (const [id, a] of Object.entries(window.ANIMS)) {
  if (!EX[id]) continue;
  out[id] = {
    d: a.dur || 1000, t: EX[id].tempo || '2-0-1', cy: a.cycle ? 1 : 0,
    p: a.poses.map(p => { const s = solve(p); return KEYS.flatMap(k => [r(s[k][0]), r(s[k][1])]); }),
    h: a.poses.map(p => p.hold || 0),
    c: a.poses.map(p => p.cue || '')
  };
}
const dest = path.join(root, 'android-app/android/wear/src/main/assets/anims.json');
fs.writeFileSync(dest, JSON.stringify(out));
console.log(Object.keys(out).length, 'exercises,', (fs.statSync(dest).size / 1024).toFixed(0), 'KB');
