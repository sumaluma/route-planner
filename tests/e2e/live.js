// Smoke test of the hosted copy: node tests/e2e/live.js [address]
// Default address is the GitHub Pages site. Map tiles from other hosts may be blocked where this runs;
// the app then falls back to its built-in map, which is fine for this test.
const { chromium, devices } = require('playwright');
const path = require('path');
const S = require('../samples.js');
const SITE = (process.argv[2] || 'https://sumaluma.github.io/route-planner/').replace(/\/*$/, '/');
const SHOT = path.join(__dirname, 'out', 'fake-shot.png');   // made by flow.js
let pass = 0, fail = 0;
async function step(name, fn) { try { await fn(); pass++; console.log('ok  ', name); } catch (e) { fail++; console.log('FAIL', name, '\n     ', (e.message || e).split('\n')[0]); } }
const expect = (c, m) => { if (!c) throw new Error(m || 'expectation failed'); };
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ ...devices['iPhone 13'] });
  const page = await ctx.newPage();
  const errs = []; page.on('pageerror', e => errs.push(e.message));
  const st = () => page.evaluate(() => ({ stops: RP.app.state.route.stops.map(s => s.last), example: RP.app.state.example, pending: RP.app.state.pending && RP.app.state.pending.stops.map(s => s.last) }));

  await step('app opens from the site with the example route', async () => {
    await page.goto(SITE, { waitUntil: 'load' });
    await page.waitForFunction(() => window.RP && RP.app && document.querySelectorAll('.leaflet-marker-icon').length >= 6, null, { timeout: 20000 });
    const v = await page.evaluate(() => RP.U.VERSION);
    expect(v, 'no version'); console.log('      version', v);
  });
  await step('saves itself for offline use (service worker in control after reload)', async () => {
    await page.waitForFunction(() => navigator.serviceWorker && navigator.serviceWorker.ready.then(() => true), null, { timeout: 30000 });
    await page.reload({ waitUntil: 'load' });
    await page.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 30000 });
    const caches = await page.evaluate(async () => { const out = {}; for (const k of await window.caches.keys()) out[k] = (await (await window.caches.open(k)).keys()).length; return out; });
    console.log('      caches', JSON.stringify(caches));
    expect(Object.keys(caches).some(k => /^rp-v/.test(k)), 'no app cache');
  });
  await step('pasted job list builds a route on the phone', async () => {
    await page.evaluate(t => { RP.app.state.settings.parser = 'local'; return RP.app.handleText(t); }, S.liveText);
    await page.waitForFunction(() => !RP.app.state.example && RP.app.state.route.stops.length >= 2, null, { timeout: 20000 });
    const s = await st(); console.log('      stops', s.stops.join(', '));
  });
  await step('Call is a direct phone link here', async () => {
    const href = await page.getAttribute('[data-act=call]', 'href');
    expect(/^tel:\+1\d{10}/.test(href), href);
  });
  await step('screenshot is read on the phone (OCR files load from the site)', async () => {
    require('fs').accessSync(SHOT);
    await page.click('.topbar [data-act=import]');
    await page.click('[data-act=tab][data-tab=shots]');
    await page.setInputFiles('#fileInput', SHOT);
    await page.waitForFunction(() => !RP.app.state.reading, null, { timeout: 120000 });
    const s = await st();
    const got = (s.pending || []).concat(s.stops);
    console.log('      read', got.join(', '));
    expect(got.includes('Tanaka'), 'OCR did not find Tanaka');
  });
  await step('call page from Claude shows the number and a Call button', async () => {
    const p = await ctx.newPage();
    await p.goto(SITE + 'contact.html#call/+17275550187', { waitUntil: 'load' });
    const r = await p.evaluate(() => ({ num: document.getElementById('num').textContent, href: document.getElementById('go').getAttribute('href'), url: location.href }));
    expect(r.num === '(727) 555-0187' && r.href === 'tel:+17275550187' && !r.url.includes('555'), JSON.stringify(r));
    await p.close();
  });
  await step('no script errors', async () => { expect(!errs.length, errs.join(' | ')); });
  console.log(`\n${pass} passed, ${fail} failed`);
  await b.close();
  process.exit(fail ? 1 : 0);
})();
