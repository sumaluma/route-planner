// Installed-app mode: the service worker caches the app so it opens offline.
const { chromium, devices } = require('playwright');
const S = require('../samples.js');
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ ...devices['iPhone 13'] });
  await ctx.route(/^https?:\/\/(?!localhost)/, r => r.abort());
  const page = await ctx.newPage();
  const errs = []; page.on('pageerror', e => errs.push(e.message));
  await page.goto('http://localhost:8765/index.html');
  await page.waitForFunction(() => navigator.serviceWorker && navigator.serviceWorker.controller, null, { timeout: 15000 }).catch(() => {});
  if (!(await page.evaluate(() => !!navigator.serviceWorker.controller))) { await page.reload(); await page.waitForTimeout(1500); }
  console.log('controlled:', await page.evaluate(() => !!navigator.serviceWorker.controller));
  await page.click('.topbar [data-act=import]');
  await page.fill('#pasteBox', S.liveText);
  await page.click('#pasteForm button[type=submit]');
  await page.waitForTimeout(1500);
  const caches = await page.evaluate(async () => { const out = {}; for (const k of await caches.keys()) out[k] = (await (await caches.open(k)).keys()).length; return out; });
  console.log('caches:', JSON.stringify(caches));
  await ctx.setOffline(true);
  await page.reload();
  await page.waitForTimeout(2000);
  const st = await page.evaluate(() => ({ stops: RP.app.state.route.stops.map(s => s.last), base: RP.M.state, pins: document.querySelectorAll('.pin').length, online: navigator.onLine }));
  console.log('offline reload:', JSON.stringify(st));
  console.log('vector tiles drawn offline:', st.base.vectorTiles > 0);
  await page.click('.topbar [data-act=import]');
  await page.fill('#pasteBox', S.inline);
  await page.click('#pasteForm button[type=submit]');
  await page.waitForTimeout(800);
  console.log('offline paste ok:', await page.evaluate(() => RP.app.state.pending ? 'pending ' + RP.app.state.pending.stops.length : RP.app.state.route.stops.length));
  console.log('errors:', errs.join(' | ') || 'none');
  await b.close();
})();
