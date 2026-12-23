// Standalone (browser) mode: every main flow. External hosts are blocked, so street tiles fall back.
const { chromium, devices } = require('playwright');
const S = require('../samples.js');
const OUT = require('path').join(__dirname, 'out') + '/'; require('fs').mkdirSync(OUT, { recursive: true });
const URL = 'http://localhost:8765/index.html';
let pass = 0, fail = 0;
async function step(name, fn) {
  try { await fn(); pass++; console.log('ok  ', name); }
  catch (e) { fail++; console.log('FAIL', name, '\n     ', (e.message || e).split('\n')[0]); }
}
const expect = (c, m) => { if (!c) throw new Error(m || 'expectation failed'); };
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ ...devices['iPhone 13'], permissions: ['clipboard-read', 'clipboard-write'] });
  await ctx.route(/^https?:\/\/(?!localhost)/, r => r.abort());
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', e => errs.push(e.message));
  page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errs.push(m.text()); });
  await page.goto(URL);
  await page.waitForTimeout(1500);
  const toastText = () => page.textContent('#toastMsg');
  const stopsCount = () => page.evaluate(() => RP.app.state.route.stops.length);
  const st = () => page.evaluate(() => RP.app.state);
  const expand = async id => { if (!(await page.evaluate(i => RP.app.state.open.has(i), id))) await page.click(`.stop[data-stop="${id}"] .stop-main`); };

  await step('example loads with 6 pins', async () => {
    expect(await page.locator('.pin').count() === 6, 'pins ' + await page.locator('.pin').count());
    expect((await page.textContent('#dayTitle')) === 'Example route');
  });
  await step('paste list builds route (on-phone reader)', async () => {
    await page.click('.topbar [data-act=import]');
    await page.fill('#pasteBox', S.liveText);
    await page.click('#pasteForm button[type=submit]');
    await page.waitForFunction(() => !RP.app.state.example, null, { timeout: 5000 });
    expect(await stopsCount() === 2, 'stops ' + await stopsCount());
    expect(await page.isHidden('#overlay'), 'dialog still open');
    expect(/Built 2 stops/.test(await toastText()), await toastText());
    expect((await page.textContent('#dayTitle')) === 'Tuesday', await page.textContent('#dayTitle'));
  });
  await step('missing-jobs alert shows (8 PROJECTS vs 2 read)', async () => {
    expect(/6 jobs missing/.test(await page.textContent('#sheetBody')));
  });
  await step('draft cleared after build', async () => {
    expect((await page.evaluate(() => localStorage.getItem('install-route-planner:draft'))) === '');
  });
  await page.waitForTimeout(1200);
  await page.screenshot({ path: OUT + '02-built.png' });
  await step('pins placed by street data / grid', async () => {
    const geo = await page.evaluate(() => RP.app.state.route.stops.map(s => [s.last, s.geo, s.lat, s.lng]));
    console.log('      ', JSON.stringify(geo));
    expect(geo.every(g => g[2] != null), 'unplaced');
  });
  await step('expand stop and mark done, then undo', async () => {
    const id = (await st()).route.stops[0].id;
    await expand(id);
    await page.click(`.stop[data-stop="${id}"] [data-act=done]`);
    expect((await st()).route.stops[0].done === true);
    expect(await page.locator('.pin.done').count() === 1, 'done pin');
    await page.click('#toastAct');
    expect((await st()).route.stops[0].done === false, 'undo');
  });
  await step("can't complete with reason", async () => {
    const id = (await st()).route.stops[1].id;
    await page.click(`.card.next [data-act=fail]`);
    await page.click('#failForm label.choice:nth-of-type(2)');
    await page.fill('#failNote', 'rescheduled');
    await page.click('#failForm button[type=submit]');
    const s = (await st()).route.stops.find(x => x.failed);
    expect(s && /Customer cancelled: rescheduled/.test(s.failReason), JSON.stringify(s && s.failReason));
    expect(await page.locator('.pin.failed').count() === 1);
    await page.click('#toastAct');
    expect(!(await st()).route.stops.some(x => x.failed), 'undo failed');
  });
  await step('edit stop address and window', async () => {
    const id = (await st()).route.stops[0].id;
    await expand(id);
    await page.click(`.stop[data-stop="${id}"] [data-act=edit]`);
    await page.fill('#f-addr', '1 Tropicana Dr, St. Petersburg, FL 33705');
    await page.fill('#f-start', '07:30');
    await page.selectOption('#f-haul', 'yes');
    await page.click('#stopForm button[type=submit]');
    await page.waitForFunction(i => !RP.app.state.locating[i], id, { timeout: 15000 });
    const s = (await st()).route.stops.find(x => x.id === id);
    expect(s.address.startsWith('1 Tropicana') && s.start === 450 && s.jobs[0].haulaway === true, JSON.stringify(s));
    console.log('       after edit:', s.geo, s.lat, s.lng);
    // Offline here, so a non-grid street may stay unplaced: then it must be listed as a job to check.
    expect(s.lat != null || (/Rivera[\s\S]*Not on the map/.test(await page.textContent('.tocheck'))
      && /Not on the map/.test(await page.textContent(`[data-check="${id}"]`))), 'not relocated and not listed');
  });
  await step('add stop by typing', async () => {
    await page.click('.topbar [data-act=import]');
    await page.click('[data-act=tab][data-tab=type]');
    await page.fill('#f-last', 'Moreau');
    await page.fill('#f-start', '12:00'); await page.fill('#f-end', '16:00');
    await page.fill('#f-addr', '1000 Gulf Way, St Pete Beach, FL 33706');
    await page.fill('#f-phone', '727-555-0109');
    await page.click('#stopForm button[type=submit]');
    await page.waitForTimeout(1200);
    expect(await stopsCount() === 3);
    const s = (await st()).route.stops[2];
    expect(s.last === 'Moreau' && s.lat != null, JSON.stringify([s.geo, s.lat]));
  });
  await step('move down/up', async () => {
    const ids = (await st()).route.stops.map(s => s.id);
    await expand(ids[0]);
    await page.click(`.stop[data-stop="${ids[0]}"] [data-act=down]`);
    const now = (await st()).route.stops.map(s => s.id);
    expect(now[1] === ids[0], 'moved');
    await page.click(`.stop[data-stop="${ids[0]}"] [data-act=up]`);
    expect((await st()).route.stops[0].id === ids[0], 'moved back');
  });
  await step('the order: a better one is offered, or the list says it is the best', async () => {
    const card = await page.locator('.card.better').count(), ok = await page.locator('.orderline.ok').count();
    // Advice only once every stop left is on the map.
    const placed = await page.evaluate(() => { const r = RP.app.state.route.stops.filter(s => !s.done); return r.length >= 2 && r.every(s => RP.U.validLatLng(s.lat, s.lng)); });
    expect(card + ok === (placed ? 1 : 0), `card ${card}, best line ${ok}, all placed ${placed}`);
    if (card) {
      await page.click('[data-act=use-order]');
      expect(/New order set/.test(await toastText()), await toastText());
      await page.click('#toastAct');
    }
  });
  await step('delete stop with confirm then undo', async () => {
    const id = (await st()).route.stops[2].id;
    await expand(id);
    await page.click(`.stop[data-stop="${id}"] [data-act=edit]`);
    await page.click('[data-act=ask-delete]');
    await page.click('[data-act=delete]');
    expect(await stopsCount() === 2);
    await page.click('#toastAct');
    expect(await stopsCount() === 3);
  });
  await step('pin tap opens card; Done from card', async () => {
    await page.click('[data-act=fit]');
    await page.waitForTimeout(400);
    const pin = page.locator('.pin').first();
    await pin.click({ force: true });
    await page.waitForSelector('#pinCard:not([hidden])');
    const text = await page.textContent('#pinCard');
    expect(/Stop \d/.test(text), text);
    expect((await st()).snap === 'peek', 'sheet went to peek');
    await page.screenshot({ path: OUT + '03-pincard.png' });
    await page.click('#pinCard [data-act=pin-close]');
    expect(await page.isHidden('#pinCard'));
  });
  await step('move pin by dragging', async () => {
    const s0 = (await st()).route.stops[0];
    await page.evaluate(id => RP.app.actions['move-pin']({ dataset: { id } }), s0.id);
    await page.waitForTimeout(300);
    const el = page.locator('.pin.moving').first();
    const box = await el.boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + 60, box.y + 40, { steps: 8 });
    await page.mouse.up();
    await page.waitForTimeout(300);
    const s1 = (await st()).route.stops.find(x => x.id === s0.id);
    expect(s1.geo === 'manual' && (s1.lat !== s0.lat || s1.lng !== s0.lng), JSON.stringify([s0.lat, s1.lat, s1.geo]));
  });
  await step('settings: timing changes finish time; nav app changes links', async () => {
    const before = await page.textContent('.stats');
    await page.click('.topbar [data-act=settings]');
    await page.selectOption('#s-per', '90');
    await page.selectOption('#s-nav', 'google');
    await page.click('[data-act=close-dialog]');
    const after = await page.textContent('.stats');
    expect(before !== after, 'stats unchanged');
    const href = await page.getAttribute('.next a.nav', 'href');
    expect(href && href.includes('google.com/maps'), href);
    expect((await st()).settings.perStop === 90);
  });
  await page.click('#sheetGrab');   // back to half height after the pin card
  await step('copy route to clipboard', async () => {
    await page.click('[data-act=copy-route]');
    const clip = await page.evaluate(() => navigator.clipboard.readText());
    expect(/Tuesday route \(3 stops\)/.test(clip), clip.slice(0, 80));
  });
  await step('backup copy, clear, restore', async () => {
    await page.click('.topbar [data-act=settings]');
    await page.click('[data-act=copy-backup]');
    const backup = await page.evaluate(() => navigator.clipboard.readText());
    expect(backup.startsWith('{"v":1'), backup.slice(0, 20));
    await page.click('[data-act=close-dialog]');
    await page.click('[data-act=ask-clear]');
    await page.click('[data-act=clear]');
    expect((await st()).example === true, 'cleared');
    await page.click('.topbar [data-act=settings]');
    await page.fill('#restoreBox', backup);
    await page.click('[data-act=restore]');
    expect((await st()).example === false && await stopsCount() === 3, 'restored');
  });
  await step('persists across reload', async () => {
    const ids = (await st()).route.stops.map(s => s.id).join();
    await page.reload(); await page.waitForTimeout(1200);
    expect((await st()).route.stops.map(s => s.id).join() === ids);
  });
  await step('other-day list asks, then pickups, then pick one', async () => {
    await page.click('.topbar [data-act=import]');
    await page.fill('#pasteBox', S.columns);
    await page.click('#pasteForm button[type=submit]');
    await page.waitForSelector('.daypick');
    await page.click('[data-act=pending-pickups]');
    await page.waitForTimeout(800);
    const r = (await st()).route;
    expect((r.extras || []).length === 1, 'extras ' + (r.extras || []).length);
    await page.screenshot({ path: OUT + '04-pickups.png' });
    const x = r.extras[0];
    await page.evaluate(id => RP.app.actions.pick({ dataset: { id } }), x.id);
    expect((await st()).route.stops.some(s => s.id === x.id), 'picked');
  });
  await step('details page merges haul-away into stop', async () => {
    await page.click('.topbar [data-act=import]');
    await page.fill('#pasteBox', S.details);
    await page.click('#pasteForm button[type=submit]');
    await page.waitForTimeout(500);
    const t = await toastText();
    expect(/Added details to Rivera \(haul away\)/.test(t), t);
  });
  await step('debug checklist: mark, note, copy report', async () => {
    await page.click('[data-act=debug]');
    await page.click('[data-act=dbg-mark][data-id=paste-list][data-r=pass]');
    await page.click('[data-act=dbg-mark][data-id=sheet][data-r=fail]');
    await page.fill('[data-dbg-note=sheet]', 'sheet sticks halfway');
    await page.fill('#dbgNotes', 'Bigger buttons please');
    await page.waitForSelector('#diag dd');
    await page.click('[data-act=dbg-copy]');
    await page.waitForTimeout(300);
    const rep = await page.evaluate(() => navigator.clipboard.readText());
    expect(/\[PASS\] Copy the day's job list/.test(rep) && /Note: sheet sticks halfway/.test(rep) && /Bigger buttons please/.test(rep) && /Version: \d+\.\d+/.test(rep), rep.slice(0, 300));
    await page.screenshot({ path: OUT + '05-debug.png' });
    await page.click('[data-act=close-dialog]');
  });
  await step('sheet drag snaps', async () => {
    await page.evaluate(() => RP.app.state.snap);
    const g = await page.locator('#sheetGrab').boundingBox();
    await page.mouse.move(g.x + g.width / 2, g.y + 10);
    await page.mouse.down();
    await page.mouse.move(g.x + g.width / 2, 120, { steps: 10 });
    await page.mouse.up();
    await page.waitForTimeout(400);
    const snap1 = (await st()).snap;
    const g2 = await page.locator('#sheetGrab').boundingBox();
    await page.mouse.move(g2.x + g2.width / 2, g2.y + 10);
    await page.mouse.down();
    await page.mouse.move(g2.x + g2.width / 2, 800, { steps: 10 });
    await page.mouse.up();
    await page.waitForTimeout(400);
    const snap2 = (await st()).snap;
    expect(snap1 === 'full' && snap2 === 'peek', snap1 + ' ' + snap2);
    await page.screenshot({ path: OUT + '06-peek.png' });
    await page.click('#sheetGrab');
    expect((await st()).snap === 'half');
  });
  await step('quickbase: test + load (mocked API)', async () => {
    await ctx.unroute(/^https?:\/\/(?!localhost)/);
    await ctx.route('https://api.quickbase.com/**', r => r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({
      fields: [{ id: 6, label: 'Client Name' }, { id: 7, label: 'Install Address' }, { id: 8, label: 'Arrival Window' }, { id: 9, label: 'Home Phone' }, { id: 10, label: 'Day Of Week' }, { id: 11, label: 'Status' }],
      data: [
        { 6: { value: 'PAUL BAPTISTE' }, 7: { value: '5500 SHORE BLVD S, GULFPORT, FL 33707' }, 8: { value: '11AM-3PM' }, 9: { value: '(727) 555-0163' }, 10: { value: 'Monday' }, 11: { value: 'Scheduled' } },
        { 6: { value: 'KEN TANAKA' }, 7: { value: '101 CENTRAL PARK DR, LARGO, FL 33771' }, 8: { value: '2PM-6PM' }, 9: { value: '(727) 555-0175' }, 10: { value: 'Monday' }, 11: { value: 'Scheduled' } }
      ] }) }));
    await ctx.route(/^https?:\/\/(?!localhost|api\.quickbase)/, r => r.abort());
    await page.click('.topbar [data-act=import]');
    await page.click('[data-act=tab][data-tab=db]');
    await page.fill('#qbRealm', 'example.quickbase.com'); await page.fill('#qbToken', 'tok'); await page.fill('#qbTable', 'bqtest'); await page.fill('#qbReport', '7');
    await page.click('[data-act=qb-test]');
    await page.waitForSelector('.info:has-text("Connected")');
    await page.click('[data-act=qb-load]');
    await page.waitForSelector('.daypick');   // Monday list vs Tuesday route
    await page.click('[data-act=pending-route]');
    await page.waitForTimeout(600);
    expect((await st()).route.day === 'Monday' && await stopsCount() === 2, (await st()).route.day);
    const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('install-route-planner:v1')));
    expect(!JSON.stringify(stored).includes('"tok"'), 'token leaked into saved route');
  });
  await step('screenshot OCR builds a route on the phone', async () => {
    // Render a fake job-list screenshot, then read it.
    const shot = await ctx.newPage();
    await shot.setViewportSize({ width: 390, height: 700 });
    await shot.setContent(`<body style="font:17px -apple-system,Arial;margin:16px;background:#fff;color:#111">
      <div style="font-weight:700;margin-bottom:10px">2 PROJECTS</div>
      ${[['APPL - DISHWASHERS','ANA RIVERA','Friday','8AM-12PM','600 2ND AVE NE, SAINT PETERSBURG, FL 33701','(727) 555-0141'],['APPL - ELEC COOKING','KEN TANAKA','Friday','2PM-6PM','101 CENTRAL PARK DR, LARGO, FL 33771','(727) 555-0175']].map(j => `
      <div style="border:1px solid #ccc;border-radius:8px;padding:10px;margin-bottom:12px">
        <div style="font-weight:700">${j[0]}</div>
        <div>Client Name</div><div>${j[1]}</div><div>Day Of Week</div><div>${j[2]}</div><div>Arrival Window</div><div>${j[3]}</div>
        <div>Installation Address</div><div>${j[4]}</div><div>Home Phone</div><div>${j[5]}</div><div>Status</div><div>Scheduled</div></div>`).join('')}</body>`);
    await shot.screenshot({ path: OUT + 'fake-shot.png' });
    await shot.close();
    await page.click('.topbar [data-act=import]');
    await page.click('[data-act=tab][data-tab=shots]');
    await page.setInputFiles('#fileInput', OUT + 'fake-shot.png');
    await page.waitForSelector('#readingBar');
    await page.screenshot({ path: OUT + '07-ocr.png' });
    await page.waitForFunction(() => !RP.app.state.reading, null, { timeout: 90000 });
    const s = await st();
    const msg = await page.evaluate(() => RP.app.state.importMsg && RP.app.state.importMsg.text);
    if (s.pending) console.log('      OCR pending ->', s.pending.days.join(), s.pending.stops.map(x => `${x.last} ${x.start}-${x.end} ${x.address} ${x.phone}`).join(' | '));
    console.log('      OCR ->', s.route.day, s.route.stops.map(x => `${x.last} ${x.start}-${x.end} ${x.address}`).join(' | '), msg || '');
    expect(s.pending || s.route.stops.some(x => x.last === 'Tanaka'), 'no Tanaka from OCR');
  });
  await step('Call is a direct phone link in the installed app', async () => {
    const r = await page.evaluate(() => {
      if (RP.app.state.dialog) document.querySelector('#dialog .dlg-close').click();
      document.getElementById('toastMsg').textContent = '';
      const a = document.querySelector('[data-act=call]');
      if (!a) return { none: true };
      let prevented = null;
      const spy = e => { prevented = e.defaultPrevented; e.preventDefault(); };
      document.addEventListener('click', spy); a.click(); document.removeEventListener('click', spy);
      const sms = document.querySelector('[data-act=sms]');
      return { href: a.getAttribute('href'), target: a.getAttribute('target'), smsTarget: sms && sms.getAttribute('target'), prevented, dialog: !!RP.app.state.dialog, toast: document.getElementById('toastMsg').textContent };
    });
    expect(!r.none, 'no Call button');
    expect(/^tel:\+1\d{10}/.test(r.href), r.href);
    expect(!r.target && !r.smsTarget, 'phone/text links open a new window: ' + r.target + ' ' + r.smsTarget);
    expect(!/copied/i.test(r.toast), 'extra message over the call prompt: ' + r.toast);
    expect(r.prevented === false, 'call link was blocked');
    expect(!r.dialog, 'panel opened in the installed app');
  });
  await step('no script errors', async () => { expect(!errs.length, errs.join(' | ')); });
  console.log(`\n${pass} passed, ${fail} failed`);
  await b.close();
})();
