// Inside-Claude mode with a stand-in for window.claude (sample, db, user).
const { chromium, devices } = require('playwright');
const S = require('../samples.js');
const OUT = require('path').join(__dirname, 'out') + '/'; require('fs').mkdirSync(OUT, { recursive: true });
let pass = 0, fail = 0;
async function step(name, fn) { try { await fn(); pass++; console.log('ok  ', name); } catch (e) { fail++; console.log('FAIL', name, '\n     ', (e.message || e).split('\n')[0]); } }
const expect = (c, m) => { if (!c) throw new Error(m || 'expectation failed'); };
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ ...devices['iPhone 13'], permissions: ['clipboard-read', 'clipboard-write'] });
  const external = [];
  await ctx.route(/^https?:\/\/(?!localhost)/, r => { external.push(r.request().url()); r.abort(); });
  await ctx.addInitScript(() => {
    const store = {}; window.__calls = []; window.__failNext = null;
    window.__store = store;
    window.claude = {
      use(name) {
        if (name === 'sample') return {
          json: async (prompt, opts = {}) => {
            window.__calls.push({ kind: opts.images ? 'images' : /precise estimate/.test(prompt) ? 'geo' : 'text', n: opts.images ? opts.images.length : 0 });
            await new Promise(r => setTimeout(r, 150));
            if (window.__failNext) { const c = window.__failNext; window.__failNext = null; throw { code: c }; }
            if (/precise estimate/.test(prompt)) return { points: [{ n: 1, lat: 27.7683, lng: -82.6534 }] };
            if (opts.images) return { day: 'Tuesday', project_count: 1, kind: 'list', jobs: [{ client: 'Claire Moreau', last_name: 'Moreau', job: 'Elec Cooking', status: 'Scheduled', day: 'Tuesday', store: '1190', window_start: '12pm', window_end: '4pm', phone: '(727) 555-0109', mobile: '', address: '1000 Gulf Way, St Pete Beach, FL 33706', address_cut: false, notes: '', notes_cut: false, haulaway: null, lat: 27.694, lng: -82.7385 }] };
            const text = prompt.split('<<<')[1].split('>>>')[0];
            const d = window.RP.X.readText(text); delete d.parser; delete d.warnings; return d;
          },
          limits: async () => ({ images: { maxCount: 10, mediaTypes: ['image/png', 'image/jpeg'] } })
        };
        if (name === 'db') return { doc: path => ({ get: async () => ({ exists: !!store[path], data: () => JSON.parse(JSON.stringify(store[path])) }), set: async v => { store[path] = JSON.parse(JSON.stringify(v)); } }) };
        if (name === 'user') return { id: async () => 'user-1' };
        return null;
      }
    };
  });
  const page = await ctx.newPage();
  // The sample lists are for Tuesday and Thursday: start the clock on a Monday so the app plans Tuesday, whatever day the test runs.
  await page.clock.install({ time: new Date('2026-12-21T09:00:00') });
  await page.clock.resume();
  const errs = [];
  page.on('pageerror', e => errs.push(e.message));
  await page.goto('http://localhost:8765/index.html'); await page.waitForTimeout(1500);
  const st = () => page.evaluate(() => RP.app.state);

  await step('runs in Claude mode: built-in map, no service worker, no locate button', async () => {
    const m = await page.evaluate(() => ({ mode: RP.P.mode, base: RP.M.state.base, sw: !!(navigator.serviceWorker && navigator.serviceWorker.controller), loc: document.getElementById('locateBtn').hidden }));
    expect(m.mode === 'claude' && m.base === 'builtin' && !m.sw && m.loc, JSON.stringify(m));
    expect(!external.some(u => /tile|carto/.test(u)), 'tile requests: ' + external.join());
  });
  await step('paste is read by Claude', async () => {
    await page.click('.topbar [data-act=import]');
    expect(/Claude reads it/.test(await page.textContent('#dialog')));
    await page.fill('#pasteBox', S.liveText);
    await page.click('#pasteForm button[type=submit]');
    await page.waitForFunction(() => !RP.app.state.example, null, { timeout: 5000 });
    const calls = await page.evaluate(() => window.__calls);
    expect(calls.some(c => c.kind === 'text'), JSON.stringify(calls));
    expect((await st()).route.stops.length === 2);
  });
  await step('saved to the Claude account', async () => {
    await page.waitForTimeout(1500);
    const s = await page.textContent('#saveStatus');
    const doc = await page.evaluate(() => window.__store['data/users/user-1/planner']);
    expect(/Saved to your account/.test(s), s);
    expect(doc && doc.v === 1 && doc.route.stops.length === 2, JSON.stringify(doc).slice(0, 100));
  });
  await step('Claude failure falls back to on-phone reader', async () => {
    await page.evaluate(() => { window.__failNext = 'rate_limited'; });
    await page.click('.topbar [data-act=import]');
    await page.fill('#pasteBox', S.inline);
    await page.click('#pasteForm button[type=submit]');
    await page.waitForFunction(() => !RP.app.state.reading && !document.querySelector('.reading'), null, { timeout: 5000 });
    await page.waitForTimeout(300);
    const s = await st();
    expect(s.pending || s.route.stops.some(x => x.last === 'Lindqvist'), 'not built');
    const errs2 = await page.evaluate(() => RP.P.errors().map(e => e.msg).join(' | '));
    expect(/used phone parser/.test(errs2), errs2);
    if (s.pending) await page.click('[data-act=pending-cancel]');
  });
  await step('screenshots go to Claude', async () => {
    await page.click('.topbar [data-act=import]');
    await page.click('[data-act=tab][data-tab=shots]');
    await page.setInputFiles('#fileInput', OUT + 'fake-shot.png');
    await page.waitForFunction(() => !RP.app.state.reading, null, { timeout: 5000 });
    const calls = await page.evaluate(() => window.__calls);
    expect(calls.some(c => c.kind === 'images' && c.n === 1), JSON.stringify(calls));
    const s = await st();
    expect(s.route.stops.some(x => x.last === 'Moreau'), s.route.stops.map(x => x.last).join());
  });
  await step('settings: no download button, map note shown', async () => {
    await page.click('.topbar [data-act=settings]');
    expect(await page.locator('[data-act=download-backup]').count() === 0);
    expect(/built-in Florida map is used/.test(await page.textContent('#dialog')));
    await page.click('[data-act=close-dialog]');
  });
  await step('newer copy from another device is adopted', async () => {
    await page.evaluate(() => {
      const d = window.__store['data/users/user-1/planner'];
      d.route.stops[0].done = true; d.route.stops[0].doneAt = 600; d.savedAt = Date.now() + 5000;
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await page.waitForTimeout(800);
    const s = await st();
    expect(s.route.stops[0].done === true, 'not adopted');
    expect(/another device/.test(await page.textContent('#toastMsg')), await page.textContent('#toastMsg'));
  });
  await page.screenshot({ path: OUT + '08-claude.png' });
  await step('Call opens a call panel with the number copied', async () => {
    await page.evaluate(() => { RP.U.SITE = ''; RP.app.renderAll(); });
    const phone = await page.evaluate(() => { const a = document.querySelector('.card.next [data-act=call]'); a.click(); return a.dataset.v; });
    await page.waitForSelector('#dialog .bignum');
    expect((await page.textContent('#dialog .bignum')).trim() === phone, 'number not shown');
    expect(/^Call /.test(await page.textContent('#dlgTitle')), await page.textContent('#dlgTitle'));
    const link = await page.$eval('#dialog a.bignum', a => ({ href: a.getAttribute('href'), target: a.getAttribute('target') }));
    expect(/^tel:\+1\d{10}/.test(link.href) && !link.target, JSON.stringify(link));
    expect(/Keypad/.test(await page.textContent('#dialog .steps')), 'no steps');
    expect(!(await page.$('#dialog .row a[href^="tel:"]')), 'dead Call button still shown');
    await page.waitForSelector('#dialog .info');
    expect((await page.evaluate(() => navigator.clipboard.readText())) === phone, 'number not on clipboard');
    await page.screenshot({ path: OUT + '09-call-panel.png' });
    await page.click('#dialog .dlg-close');
  });
  await step('Text opens a text panel with the message copied', async () => {
    const msg = await page.evaluate(() => { const a = document.querySelector('.card.next [data-act=sms]'); a.click(); return a.dataset.v; });
    await page.waitForSelector('#dialog .smsprev');
    expect(/^sms:/.test(await page.getAttribute('#dialog a.bignum', 'href')));
    await page.waitForSelector('#dialog .info');
    expect((await page.evaluate(() => navigator.clipboard.readText())) === msg, 'message not on clipboard');
    await page.click('#dialog .dlg-close');
    expect(!(await page.evaluate(() => RP.app.state.dialog)), 'panel did not close');
  });
  await step('with a hosted site, Call and Text go through its hand-off page', async () => {
    await page.evaluate(() => { RP.U.SITE = 'https://example.github.io/route-planner/'; RP.app.renderAll(); });
    const call = await page.$eval('.card.next [data-act=call]', a => ({ href: a.getAttribute('href'), target: a.getAttribute('target'), v: a.dataset.v }));
    expect(/^https:\/\/example\.github\.io\/route-planner\/contact\.html#call\/\+1\d{10}$/.test(call.href) && call.target === '_blank', JSON.stringify(call));
    const text = await page.getAttribute('.card.next [data-act=sms]', 'href');
    expect(/contact\.html#text\/\+1\d{10}\/.+/.test(text), text);
    // Tapping Call lets the link open (no panel), copies the number, and offers the steps.
    const r = await page.evaluate(() => {
      const a = document.querySelector('.card.next [data-act=call]');
      let prevented = null; const spy = e => { prevented = e.defaultPrevented; e.preventDefault(); };
      document.addEventListener('click', spy); a.click(); document.removeEventListener('click', spy);
      return { prevented, dialog: !!RP.app.state.dialog };
    });
    expect(r.prevented === false && !r.dialog, JSON.stringify(r));
    await page.waitForTimeout(200);
    expect((await page.evaluate(() => navigator.clipboard.readText())) === call.v, 'number not copied');
    expect(/Show steps/.test(await page.textContent('#toastAct')), 'no Show steps');
    await page.click('#toastAct');
    await page.waitForSelector('#dialog .steps');
    await page.click('#dialog .dlg-close');
    await page.evaluate(() => { RP.U.SITE = ''; RP.app.renderAll(); });
  });
  await step('no script errors', async () => { expect(!errs.length, errs.join(' | ')); });
  console.log(`\n${pass} passed, ${fail} failed`);
  await b.close();
})();
