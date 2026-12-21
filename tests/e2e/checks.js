// Jobs the app isn't sure about: flagged in the list, on the map and in a summary, with Edit and Looks right.
const { chromium, devices } = require('playwright');
const S = require('../samples.js');
const URL = 'http://localhost:8765/index.html';
let pass = 0, fail = 0;
async function step(name, fn) { try { await fn(); pass++; console.log('ok  ', name); } catch (e) { fail++; console.log('FAIL', name, '\n     ', (e.message || e).split('\n')[0]); } }
const expect = (c, m) => { if (!c) throw new Error(m || 'expectation failed'); };
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ ...devices['iPhone 13'] });
  await ctx.route(/^https?:\/\/(?!localhost)/, r => r.abort());
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', e => errs.push(e.message));
  page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errs.push(m.text()); });
  await page.goto(URL);
  await page.waitForTimeout(1200);
  const stops = () => page.evaluate(() => RP.app.state.route.stops);
  // Change a stop as if it had been misread, then redraw.
  const misread = (i, patch) => page.evaluate(([i, p]) => { const s = RP.app.state.route.stops[i]; Object.assign(s, p); if (p.jobs) s.jobs = p.jobs; RP.app.renderAll(); }, [i, patch]);
  const flags = () => page.evaluate(() => [...document.querySelectorAll('.stop')].map(li => (li.querySelector('.flag') ? li.querySelector('.who b').textContent.replace(/\s*Check$/, '') : '')).filter(Boolean));

  await step('example route: nothing flagged', async () => {
    expect(await page.locator('.tocheck, .flag, .checkjob').count() === 0, 'example shows checks');
  });
  await page.click('.topbar [data-act=import]');
  // Okafor's job is a Work Order.
  let nth = 0;
  await page.fill('#pasteBox', S.liveText.replace(/^Install$/gm, m => (++nth === 2 ? 'Work Order' : m)));
  await page.click('#pasteForm button[type=submit]');
  await page.waitForFunction(() => !RP.app.state.example, null, { timeout: 5000 });
  await page.waitForTimeout(1500);

  await step('a cleanly read list: nothing flagged', async () => {
    const s = await stops();
    expect(s.every(x => x.geo === 'street' || x.geo === 'grid'), JSON.stringify(s.map(x => x.geo)));
    expect(await page.locator('.tocheck').count() === 0, await page.locator('.tocheck').count() && await page.textContent('.tocheck'));
  });
  await step('every stop shows its Type: Install, Work Order', async () => {
    const tags = await page.evaluate(() => [...document.querySelectorAll('.stop .who small .kind')].map(k => k.className + ':' + k.textContent));
    expect(JSON.stringify(tags) === '["kind inst:Install","kind wo:Work Order"]', JSON.stringify(tags));
    expect(await page.locator('.card.next .chip.kind.inst').textContent() === 'Install', 'no Type chip on the next stop');
    expect(/Next: Rivera\s*Install ·/.test(await page.textContent('.sheet-head')), await page.textContent('.sheet-head'));
    const text = await page.evaluate(() => RP.app.routeText());
    expect(/Okafor[^\n]*\n[^\n]*Work Order · Elec Cooking/.test(text), text);
  });
  await step('the edit form has the Type, and changing it sticks', async () => {
    const id = (await stops())[1].id;
    await page.click(`.stop[data-stop="${id}"] .stop-main`);
    await page.click(`.stop[data-stop="${id}"] [data-act=edit]`);
    await page.waitForSelector('#stopForm');
    expect(await page.inputValue('#f-kind') === 'Work Order', await page.inputValue('#f-kind'));
    await page.fill('#f-kind', 'Install');
    await page.click('#stopForm button[type=submit]');
    await page.waitForTimeout(300);
    expect((await stops())[1].jobs[0].kind === 'Install', 'not saved');
    await page.click(`.stop[data-stop="${id}"] [data-act=edit]`);
    await page.fill('#f-kind', 'Work Order');
    await page.click('#stopForm button[type=submit]');
    await page.waitForTimeout(300);
    await page.click(`.stop[data-stop="${id}"] .stop-main`);   // close it again
  });
  await step('a job whose Type wasn\'t read is flagged', async () => {
    await misread(0, { jobs: [{ type: 'Dishwasher', kind: '', status: 'Scheduled', store: '740' }] });
    expect(/Type: No Type \(Install, Work Order…\)/.test(await page.textContent('.card.next .checkjob')), await page.textContent('.card.next .checkjob'));
    await misread(0, { jobs: [{ type: 'Dishwasher', kind: 'Install', status: 'Scheduled', store: '740' }] });
    expect(await page.locator('.tocheck').count() === 0, 'still flagged');
  });
  await step('misread fields: flagged in a summary, on the row and on the pin', async () => {
    await misread(1, { phone: '', mobile: '', address: '200 Central Ave, St. Petersburg, FL 83701', jobs: [{ type: 'Dishwasher', kind: 'Work Order', status: '', store: '1190' }] });
    const txt = await page.textContent('.tocheck');
    expect(/1 job to check/.test(txt) && /Okafor/.test(txt), txt);
    expect(JSON.stringify(await flags()) === '["Okafor"]', JSON.stringify(await flags()));
    expect(await page.locator('.pin.check').count() === 1, 'pins flagged: ' + await page.locator('.pin.check').count());
  });
  await step('the stop says what to check, with Edit job', async () => {
    const id = (await stops())[1].id;
    await page.click(`.stop[data-stop="${id}"] .stop-main`);
    const box = await page.textContent(`.stop[data-stop="${id}"] .checkjob`);
    expect(/ZIP 83701 isn't a Florida ZIP/.test(box) && /No phone number/.test(box) && /status wasn't read/.test(box), box);
    expect(await page.isVisible(`.stop[data-stop="${id}"] .checkjob [data-act=edit]`), 'no Edit job');
    expect(await page.isVisible(`.stop[data-stop="${id}"] .checkjob [data-act=looks-right]`), 'no Looks right');
  });
  await step('Edit marks the doubtful fields with the reason', async () => {
    const id = (await stops())[1].id;
    await page.click(`.stop[data-stop="${id}"] .checkjob [data-act=edit]`);
    await page.waitForSelector('#stopForm');
    const marked = await page.evaluate(() => [...document.querySelectorAll('#stopForm .needs-check input')].map(i => i.id).sort().join());
    expect(marked === 'f-addr,f-phone,f-status', marked);
    expect(/isn't sure/.test(await page.textContent('.checknote')), 'no note');
    expect(/Florida ZIP/.test(await page.textContent('#stopForm .why')), 'no reason under the address');
  });
  await step('fixing them clears the flag', async () => {
    await page.fill('#f-addr', '200 Central Ave, St. Petersburg, FL 33701');
    await page.fill('#f-phone', '(727) 555-0187');
    await page.fill('#f-status', 'Scheduled');
    await page.click('#stopForm button[type=submit]');
    await page.waitForFunction(() => !Object.keys(RP.app.state.locating).length, null, { timeout: 15000 });
    await page.waitForTimeout(800);
    const s = (await stops())[1];
    expect(s.phone === '(727) 555-0187' && s.jobs[0].status === 'Scheduled' && /33701/.test(s.address), JSON.stringify(s));
    expect(await page.locator('.tocheck').count() === 0, 'still flagged: ' + (await page.locator('.tocheck').count() && await page.textContent('.tocheck')));
    expect((await flags()).length === 0 && await page.locator('.pin.check').count() === 0, 'flags left');
  });
  await step('Looks right confirms a doubt, until the value changes', async () => {
    await misread(0, { start: 330, end: 600 });   // 5:30am start: outside normal hours
    expect(JSON.stringify(await flags()) === '["Rivera"]', JSON.stringify(await flags()));
    await page.click('.card.next .checkjob [data-act=looks-right]');
    await page.waitForTimeout(200);
    expect((await flags()).length === 0 && await page.locator('.tocheck').count() === 0, 'not confirmed');
    expect(/marked as checked/.test(await page.textContent('#toastMsg')), await page.textContent('#toastMsg'));
    await misread(0, { start: 300 });
    expect(JSON.stringify(await flags()) === '["Rivera"]', 'did not come back after the window changed');
    await misread(0, { start: 480, end: 720 });
  });
  await step('a must-fix doubt has no Looks right', async () => {
    await misread(0, { start: 720, end: 480 });
    expect(/ends \(8am\) before it starts \(12pm\)/.test(await page.textContent('.card.next .checkjob')), await page.textContent('.card.next .checkjob'));
    expect(await page.locator('.card.next .checkjob [data-act=looks-right]').count() === 0, 'Looks right offered');
    expect(await page.locator('.flag.bad').count() === 1 && await page.locator('.pin.check.bad').count() === 1, 'not shown as must-fix');
    await misread(0, { start: 480, end: 720 });
  });
  await step('Save confirms what the form showed, but not the map pin', async () => {
    await misread(0, { phone: '', geoWarn: 'house' });
    const id = (await stops())[0].id;
    await page.click('.card.next .checkjob [data-act=edit]');
    await page.waitForSelector('#stopForm');
    await page.click('#stopForm button[type=submit]');
    await page.waitForTimeout(300);
    const box = await page.textContent(`[data-check="${id}"]`);
    expect(!/No phone/.test(box) && /block or two off/.test(box), box);
    await page.click('.card.next .checkjob [data-act=looks-right]');
    expect(await page.locator('.tocheck').count() === 0, 'pin doubt left');
  });
  await step('a stop with two jobs keeps both, in order, through Save', async () => {
    await misread(1, { jobs: [{ type: 'Dishwasher', status: '', store: '740' }, { type: 'Dishwasher', status: 'Scheduled', store: '740' }] });
    const id = (await stops())[1].id;
    await page.click(`[data-check="${id}"] [data-act=edit]`);
    await page.waitForSelector('#stopForm');
    const v = await page.evaluate(() => ['f-job', 'f-status', 'f-store'].map(i => document.getElementById(i).value));
    expect(JSON.stringify(v) === '["Dishwasher + Dishwasher","? + Scheduled","740"]', JSON.stringify(v));
    await page.fill('#f-status', 'Left Message + Scheduled');
    await page.click('#stopForm button[type=submit]');
    await page.waitForTimeout(300);
    const j = (await stops())[1].jobs;
    expect(j.length === 2 && j[0].status === 'Left Message' && j[1].status === 'Scheduled' && j.every(x => x.store === '740'), JSON.stringify(j));
  });
  await step('not on the map: Place on map and Find again', async () => {
    await misread(1, { lat: null, lng: null, geo: null });
    await page.evaluate(() => RP.app.renderAll());
    await page.waitForFunction(() => !Object.keys(RP.app.state.locating).length, null, { timeout: 15000 });
    await page.waitForTimeout(500);
    // Street data finds it again by itself; force the unplaced case to see the buttons.
    await page.evaluate(() => { const s = RP.app.state.route.stops[1]; s.address = '1 Nowhere Lane, St. Petersburg, FL 33701'; s.lat = s.lng = null; s.geo = null; RP.app.renderAll(); });
    await page.waitForFunction(() => !Object.keys(RP.app.state.locating).length && document.querySelector('.tocheck'), null, { timeout: 15000 });
    const id = (await stops())[1].id;
    const box = await page.textContent(`[data-check="${id}"]`);
    expect(/Not on the map/.test(box), box);
    expect(await page.locator(`[data-check="${id}"] [data-act=move-pin]`).textContent() === 'Place on map', 'no Place on map');
    expect(await page.locator(`[data-check="${id}"] [data-act=find]`).count() === 1, 'no Find again');
  });
  await step('done stops are not flagged', async () => {
    await page.evaluate(() => { const s = RP.app.state.route.stops[1]; s.done = true; s.doneAt = 600; RP.app.renderAll(); });
    expect(await page.locator('.tocheck').count() === 0 && (await flags()).length === 0, 'done stop flagged');
  });
  await page.screenshot({ path: __dirname + '/out/checks.png' });
  await step('no page errors', async () => { expect(!errs.length, errs.join(' | ')); });
  await b.close();
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
