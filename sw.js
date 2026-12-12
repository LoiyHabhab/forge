const V = 'forge-v21';
const FILES = ['./','index.html','manifest.json','css/app.css','css/engine.css','js/engine.js','js/session.js','js/insights.js','css/figure.css','icons/icon.svg','icons/icon-192.png','icons/icon-512.png','js/main.js','js/core.js','js/ui.js','js/store.js','js/calc.js','js/exercises.js','js/exercises2.js','js/plan.js','js/charts.js','js/figure.js','js/onboarding.js','js/views1.js','js/views2.js','js/workout.js','js/health.js','js/native.js','js/ai.js','js/coach.js','js/mascot.js','js/aiui.js','js/report.js','js/anim-a.js','js/anim-b.js','js/anim-c.js','js/anim-d.js','js/anim3d.js','js/anim3d-d.js','js/fig3d.js','js/fig3d-body.js','js/body.js','js/photos.js','css/body.css','js/food.js','js/fooddb.js','css/food.css','css/ux.css','js/planedit.js','js/backup.js','js/polish.js','js/today.js','css/design.css','js/nativeui.js','css/native.css','js/guide.js','js/warmup.js','css/guide.css','js/snap.js','css/ai.css','js/watchui.js','css/watch.css'];
self.addEventListener('install', e => { e.waitUntil(caches.open(V).then(c => c.addAll(FILES)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== V).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  e.respondWith(fetch(e.request).then(r => { const cp = r.clone(); caches.open(V).then(c => c.put(e.request, cp)); return r; }).catch(() => caches.match(e.request).then(m => m || caches.match('index.html'))));
});
