// Renders the widget mascot frames from js/mascot.js + css/app.css with headless Chromium (Playwright).
// Local tool only (CI never runs it): node gen-mascot-frames.cjs <outDir> [px]. Called by gen-widget-art.py.
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const ROOT = path.resolve(__dirname, '..', '..');
const FRAMES = 8, STEP = 250, OFFSET = 150; // ms; the ViewFlipper flips every 250 ms -> 2 s loop
const SETS = [['ready', 0]];
for (const tier of [0, 1, 2]) for (const s of ['idle', 'celebrate', 'sleepy']) SETS.push([s, tier]);
(async () => {
  const out = process.argv[2], px = +(process.argv[3] || 240);
  fs.mkdirSync(out, { recursive: true });
  const css = fs.readFileSync(path.join(ROOT, 'css/app.css'), 'utf8');
  const js = fs.readFileSync(path.join(ROOT, 'js/mascot.js'), 'utf8').replace(/^export /gm, '');
  // Every loop must divide 2 s: shorten the slow in-app loops.
  const fit = '.mz-breathe,.mz-blink,.mz-sway,.mz-yawn,.mz-glance{animation-duration:2s!important}html,body{background:transparent!important;margin:0}';
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: px, height: px }, deviceScaleFactor: 1 });
  await p.setContent(`<style>${css}</style><style>${fit}</style><div id="m"></div><script>${js}</script>`);
  for (const [state, tier] of SETS) {
    await p.evaluate(([s, t, px]) => { document.getElementById('m').innerHTML = mascotSVG(s, { size: px, tier: t }); }, [state, tier, px]);
    for (let i = 0; i < FRAMES; i++) {
      await p.evaluate(t => document.getAnimations().forEach(a => { a.pause(); a.currentTime = t; }), OFFSET + i * STEP);
      await p.screenshot({ path: path.join(out, `mascot_${state}_${tier}_${i}.png`), omitBackground: true });
    }
  }
  await b.close();
  console.log(SETS.length * FRAMES + ' frames');
})();
