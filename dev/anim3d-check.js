// Automated check of the 3D exercise viewer (js/fig3d.js + js/anim3d.js).
//   node dev/anim3d-check.js [outDir] [ids|all]
// Serves the repo, opens dev/anim3d-test.html?sheet=... in headless Chromium (software WebGL), renders every exercise at each
// pose from side / front / back / three-quarter cameras, saves one contact-sheet PNG per exercise to outDir, and fails on
// console errors, missing 3D scenes or hands/feet that cannot reach their targets. Needs `playwright` (npm i playwright).
const http = require('http'), fs = require('fs'), path = require('path');
let chromium;
try { ({ chromium } = require('playwright')); } catch (e) { ({ chromium } = require('/opt/node-tools/node_modules/playwright')); }
const root = path.resolve(__dirname, '..'), out = path.resolve(process.argv[2] || path.join(require('os').tmpdir(), 'anim3d-sheets')), ids = process.argv[3] || 'all';
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json' };
const srv = http.createServer((q, r) => {
  const f = path.join(root, decodeURIComponent(q.url.split('?')[0]));
  if (!f.startsWith(root) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end(); }
  r.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(r);
});
srv.listen(0, async () => {
  let fail = 0;
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  try {
    const p = await b.newPage({ viewport: { width: 1300, height: 900 }, deviceScaleFactor: 1 });
    const errs = [];
    p.on('console', m => { if (m.type() === 'error' || (m.type() === 'warning' && !/ReadPixels/.test(m.text()))) errs.push(m.type() + ': ' + m.text()); });
    p.on('pageerror', e => errs.push('pageerror: ' + e.message));
    await p.goto(`http://localhost:${srv.address().port}/dev/anim3d-test.html?sheet=${ids}&cw=300`);
    await p.waitForFunction('window.__ready', null, { timeout: 180000 });
    fs.mkdirSync(out, { recursive: true });
    const sheets = await p.$$eval('canvas.sheet', cs => cs.map(c => c.id));
    for (const id of sheets) await (await p.$('#' + id)).screenshot({ path: path.join(out, id.replace('sheet-', '') + '.png') });
    const total = await p.evaluate(() => Object.keys(window.ANIMS).length), rep = await p.evaluate('window.__report');
    for (const k in rep) if (rep[k] && rep[k].length) { fail++; console.log('REACH', k, JSON.stringify(rep[k])); }
    if (ids === 'all' && sheets.length !== total) { fail++; console.log(`only ${sheets.length}/${total} exercises have a 3D scene`); }
    if (errs.length) { fail++; console.log('console errors:\n' + errs.join('\n')); }
    console.log(`${sheets.length} contact sheets -> ${out}; ${fail ? 'FAILED' : 'OK: no console errors, all contacts reached'}`);
  } finally { await b.close(); srv.close(); }
  process.exit(fail ? 1 : 0);
});
