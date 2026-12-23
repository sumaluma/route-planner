// A better order: found on its own, drawn as a green line with arrows, and offered in a card (Use this order / Keep mine).
const { chromium, devices } = require('playwright');
const OUT = require('path').join(__dirname, 'out') + '/'; require('fs').mkdirSync(OUT, { recursive: true });
const URL = 'http://localhost:8765/index.html';
let pass = 0, fail = 0;
async function step(name, fn) { try { await fn(); pass++; console.log('ok  ', name); } catch (e) { fail++; console.log('FAIL', name, '\n     ', (e.message || e).split('\n')[0]); } }
const expect = (c, m) => { if (!c) throw new Error(m || 'expectation failed'); };

(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ ...devices['iPhone SE'] });
  await ctx.route(/^https?:\/\/(?!localhost)/, r => r.abort());
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', e => errs.push(e.message));
  await page.goto(URL); await page.waitForTimeout(1500);
  const order = () => page.evaluate(() => RP.app.state.route.stops.map(s => s.last));
  // The green line's points, and the stops' spots, to check the line follows the better order.
  const green = () => page.evaluate(() => {
    const out = { line: null, arrows: document.querySelectorAll('.bt-arrow').length, blue: null };
    RP.M.map().eachLayer(l => {
      if (l.options && l.options.className === 'better-line') out.line = l.getLatLngs().map(p => [+p.lat.toFixed(5), +p.lng.toFixed(5)]);
      if (l.options && l.options.dashArray === '1 9') out.blue = l.options.opacity;
    });
    return out;
  });
  const spotOf = names => page.evaluate(n => n.map(x => { const s = RP.app.state.route.stops.find(s => s.last === x); return [+s.lat.toFixed(5), +s.lng.toFixed(5)]; }), names);

  await step('example in its best order: says so, no card, no green line', async () => {
    expect(await page.locator('.card.better').count() === 0, 'card shown');
    expect(/best order/.test(await page.textContent('.orderline.ok')), 'no best-order line');
    expect((await green()).line === null, 'green line drawn');
    expect(await page.locator('[data-act=optimize]').count() === 0, 'old Optimize button still there');
  });

  // Your own route (exact pins), in an order that isn't the best.
  await page.evaluate(() => {
    const app = RP.app, r = app.state.route;
    app.state.example = false;
    r.stops.forEach(s => { s.geo = 'street'; s.geoWarn = ''; });
    r.stops = [r.stops[2], r.stops[0], r.stops[3], r.stops[1]].concat(r.stops.slice(4));
    app.renderAll();
  });
  await page.waitForTimeout(500);
  const mine = await order();

  await step('a better order shows a card before the next stop, with what it saves', async () => {
    expect(await page.locator('.card.better').count() === 1, 'no card');
    const cls = await page.evaluate(() => [...document.querySelectorAll('.sheet-body > .card')].map(e => e.className));
    expect(cls.findIndex(c => /better/.test(c)) < cls.findIndex(c => /next/.test(c)), cls.join(' | '));
    const t = await page.textContent('.card.better');
    expect(/Better order: saves/.test(t) && /instead of/.test(t) && /green line/.test(t), t);
  });
  let best;
  await step('the card lists the stops in the better order, by their pin numbers', async () => {
    const seq = await page.$$eval('.bt-seq li', ls => ls.map(l => l.textContent));
    best = seq.map(x => x.replace(/^\d+/, ''));
    expect(best.length === mine.length, seq.join());
    seq.forEach(x => { const n = +x.match(/^\d+/)[0]; expect(mine[n - 1] === x.replace(/^\d+/, ''), `pin ${n} is ${mine[n - 1]}, not ${x}`); });
    expect(best.join() !== mine.join(), 'same order');
  });
  await step('the map: a green line through the stops in that order, an arrow on each leg, your line dimmed', async () => {
    const g = await green();
    expect(g.line && JSON.stringify(g.line) === JSON.stringify(await spotOf(best)), JSON.stringify(g.line));
    expect(g.arrows === best.length - 1, 'arrows ' + g.arrows);
    expect(g.blue < 0.6, 'blue line not dimmed: ' + g.blue);
    await page.screenshot({ path: OUT + 'order-card.png' });
  });
  await step('the card fits a small iPhone', async () => {
    const bad = await page.evaluate(() => [...document.querySelectorAll('.card.better .btn')].filter(b => b.scrollWidth > b.clientWidth + 1 || b.getBoundingClientRect().right > b.closest('.card').getBoundingClientRect().right + 1).map(b => b.textContent));
    expect(!bad.length, bad.join());
  });

  await step('Keep mine: the card and green line go, a line offers it again, and it stays kept after reopening', async () => {
    await page.click('[data-act=keep-order]');
    await page.waitForTimeout(300);
    expect(await page.locator('.card.better').count() === 0, 'card still shown');
    expect((await green()).line === null, 'green line still drawn');
    expect(/Keeping your order\. A better one saves/.test(await page.textContent('.orderline')), await page.textContent('.orderline'));
    expect((await order()).join() === mine.join(), 'order changed');
    await page.reload(); await page.waitForTimeout(1500);
    expect(await page.locator('.card.better').count() === 0 && await page.locator('[data-act=show-order]').count() === 1, 'not kept after reopening');
  });
  await step('Show it brings the card and line back', async () => {
    await page.click('[data-act=show-order]');
    await page.waitForTimeout(300);
    expect(await page.locator('.card.better').count() === 1 && (await green()).line, 'not back');
  });
  await step('Use this order: the list takes the better order, says the best order, Undo puts yours back', async () => {
    await page.click('[data-act=use-order]');
    await page.waitForTimeout(300);
    expect((await order()).join() === best.join(), (await order()).join());
    expect(/New order set: saves/.test(await page.textContent('#toastMsg')), await page.textContent('#toastMsg'));
    expect(await page.locator('.card.better').count() === 0 && (await green()).line === null, 'still suggests');
    expect(/best order/.test(await page.textContent('.orderline.ok')), 'no best-order line');
    await page.click('#toastAct');
    await page.waitForTimeout(300);
    expect((await order()).join() === mine.join(), 'undo: ' + (await order()).join());
    expect(await page.locator('.card.better').count() === 1, 'card not back after undo');
  });
  await step('moving a stop changes the suggestion; a stop already done stays first and the line starts there', async () => {
    await page.evaluate(() => { const s = RP.app.state.route.stops[0]; s.done = true; s.doneAt = 600; RP.app.renderAll(); });
    await page.waitForTimeout(300);
    const seq = await page.$$eval('.bt-seq li', ls => ls.map(l => l.textContent.replace(/^\d+/, '')));
    expect(!seq.includes(mine[0]), 'done stop still in the order: ' + seq.join());
    const g = await green();
    expect(JSON.stringify(g.line[0]) === JSON.stringify((await spotOf([mine[0]]))[0]), 'line does not start at the done stop');
    await page.evaluate(() => { const s = RP.app.state.route.stops[0]; s.done = false; s.doneAt = null; RP.app.renderAll(); });
  });
  await step('a stop not on the map yet: no advice until it is', async () => {
    // Checked right away: the app goes on to find the stop again by its address.
    const r = await page.evaluate(() => {
      const s = RP.app.state.route.stops[3]; s._ll = [s.lat, s.lng]; s.lat = null; s.lng = null; s.geo = ''; RP.app.renderAll();
      let line = false; RP.M.map().eachLayer(l => { if (l.options && l.options.className === 'better-line') line = true; });
      return { card: document.querySelectorAll('.card.better').length, status: document.querySelectorAll('.orderline').length, line };
    });
    expect(!r.card && !r.status && !r.line, 'advice without every pin ' + JSON.stringify(r));
    await page.evaluate(() => { const s = RP.app.state.route.stops[3]; [s.lat, s.lng] = s._ll; delete s._ll; s.geo = 'street'; RP.app.renderAll(); });
  });
  await step('dark mode: the card and line use the dark colors', async () => {
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.evaluate(() => RP.app.renderAll());
    await page.waitForTimeout(300);
    const c = await page.evaluate(() => getComputedStyle(document.querySelector('.card.better')).backgroundColor);
    expect(c !== 'rgb(226, 245, 234)', c);
    await page.screenshot({ path: OUT + 'order-dark.png' });
    await page.emulateMedia({ colorScheme: 'light' });
  });
  await step('no page errors', async () => { expect(!errs.length, errs.join(' | ')); });
  await b.close();
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
