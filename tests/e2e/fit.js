// Fit and zoom on small iPhones: button text stays inside its button, and the page keeps a fixed size
// (no zoom when a text box is tapped, no pinch or double-tap zoom outside the map).
const { chromium, devices } = require('playwright');
const S = require('../samples.js');
const OUT = require('path').join(__dirname, 'out') + '/'; require('fs').mkdirSync(OUT, { recursive: true });
const URL = 'http://localhost:8765/index.html';
let pass = 0, fail = 0;
async function step(name, fn) { try { await fn(); pass++; console.log('ok  ', name); } catch (e) { fail++; console.log('FAIL', name, '\n     ', (e.message || e).split('\n')[0]); } }
const expect = (c, m) => { if (!c) throw new Error(m || 'expectation failed'); };

// Every visible button's text fits inside it, and the button fits inside its card or dialog.
// (The tool row scrolls sideways on purpose, so its buttons can sit past the edge.)
const spills = page => page.evaluate(() => [...document.querySelectorAll('.btn')].filter(b => b.offsetParent && !b.closest('.toolrow')).flatMap(b => {
  const r = b.getBoundingClientRect(), box = b.closest('.card, .dlg-body, .sheet-body, .pincard');
  const out = [];
  if (b.scrollWidth > b.clientWidth + 1 || b.scrollHeight > b.clientHeight + 1) out.push('text spills out of "' + b.textContent.trim() + '"');
  if (box) { const q = box.getBoundingClientRect(); if (r.left < q.left - 1 || r.right > q.right + 1) out.push('"' + b.textContent.trim() + '" sticks out of its ' + box.className); }
  return out;
}));
// Text boxes under 16px make an iPhone zoom in when tapped.
const smallFields = page => page.evaluate(() => [...document.querySelectorAll('input:not([type=radio]):not([type=checkbox]):not([type=file]), select, textarea')]
  .filter(e => !e.classList.contains('sr-only') && parseFloat(getComputedStyle(e).fontSize) < 16).map(e => e.id || e.className));
const sideways = page => page.evaluate(() => [...document.querySelectorAll('.sheet-body, .dlg-body')].filter(e => e.offsetParent && e.scrollWidth > e.clientWidth + 1).map(e => e.className));

(async () => {
  const b = await chromium.launch();
  for (const dev of ['iPhone SE', 'iPhone 13']) {
    const tag = dev.replace(/ /g, '');
    const ctx = await b.newContext({ ...devices[dev] });
    await ctx.route(/^https?:\/\/(?!localhost)/, r => r.abort());
    const page = await ctx.newPage();
    const errs = [];
    page.on('pageerror', e => errs.push(e.message));
    await page.goto(URL); await page.waitForTimeout(1200);

    await step(`${dev}: the page has a fixed zoom`, async () => {
      const vp = await page.getAttribute('meta[name=viewport]', 'content');
      expect(/maximum-scale=1\b/.test(vp) && /user-scalable=no/.test(vp), vp);
      const r = await page.evaluate(() => {
        const pinch = where => { const e = new Event('gesturestart', { bubbles: true, cancelable: true }); where.dispatchEvent(e); return e.defaultPrevented; };
        const ta = s => getComputedStyle(document.querySelector(s)).touchAction;
        return { sheet: pinch(document.querySelector('.sheet-body')), top: pinch(document.querySelector('.topbar')), body: ta('body'), list: ta('.sheet-body'),
                 map: ta('#map'), mapZoom: RP.M.map().touchZoom.enabled() };
      });
      expect(r.sheet && r.top, 'pinch not blocked ' + JSON.stringify(r));
      expect(r.body === 'pan-x pan-y' && r.list === 'pan-x pan-y', 'double tap zoom on ' + JSON.stringify(r));
      expect(r.map === 'none' && r.mapZoom === true, 'map ' + JSON.stringify(r));
    });

    await page.click('.topbar [data-act=import]');
    await step(`${dev}: Add jobs: no text box makes the iPhone zoom in`, async () => {
      for (const t of ['paste', 'type', 'db']) {
        await page.click(`[data-act=tab][data-tab=${t}]`);
        const s = await smallFields(page);
        expect(!s.length, t + ': ' + s.join());
      }
      await page.click('[data-act=tab][data-tab=paste]');
    });
    await page.fill('#pasteBox', S.liveText);
    await page.click('#pasteForm button[type=submit]');
    await page.waitForFunction(() => !RP.app.state.example, null, { timeout: 5000 });
    await page.waitForTimeout(800);

    await step(`${dev}: another day's list: both choices fit in their buttons`, async () => {
      await page.click('.topbar [data-act=import]');
      await page.fill('#pasteBox', S.columns);
      await page.click('#pasteForm button[type=submit]');
      await page.waitForSelector('.daypick');
      await page.evaluate(() => { document.querySelector('.sheet-body').scrollTop = 0; });
      await page.waitForTimeout(300);
      const s = await spills(page);
      expect(!s.length, s.join('; '));
      const card = await page.evaluate(() => {
        const c = document.querySelector('.daypick').getBoundingClientRect();
        return [...document.querySelectorAll('.daypick .btn')].map(b => { const r = b.getBoundingClientRect(); return { t: b.textContent.trim(), w: Math.round(r.width), cw: Math.round(c.width), inside: r.left >= c.left && r.right <= c.right }; });
      });
      expect(card.length === 3 && card.every(x => x.inside && x.w > x.cw * 0.7), JSON.stringify(card));
      expect(await page.locator('.daypick p').evaluate(p => p.getBoundingClientRect().width > p.parentElement.getBoundingClientRect().width * 0.8), 'question squeezed beside the buttons');
      await page.locator('.daypick').screenshot({ path: OUT + `fit-${tag}-daypick.png` });
      await page.click('[data-act=pending-pickups]');
      await page.waitForTimeout(500);
    });

    await step(`${dev}: Edit job: fixed size, scrolls up and down only`, async () => {
      const id = await page.evaluate(() => RP.app.state.route.stops[0].id);
      await page.click(`.stop[data-stop="${id}"] .stop-main`);
      await page.click(`.stop[data-stop="${id}"] [data-act=edit]`);
      await page.waitForSelector('#dialog:visible');
      const s = await smallFields(page), w = await sideways(page), sp = await spills(page);
      expect(!s.length, 'small: ' + s.join());
      expect(!w.length, 'moves sideways: ' + w.join());
      expect(!sp.length, sp.join('; '));
      const ta = await page.evaluate(() => getComputedStyle(document.querySelector('.dlg-body')).touchAction);
      expect(ta === 'pan-x pan-y', ta);
      await page.click('#dialog .x');
    });

    await step(`${dev}: Settings and the debug list: no zooming text boxes, nothing sticks out`, async () => {
      await page.click('.topbar [data-act=settings]');
      await page.waitForSelector('#dialog:visible');
      let s = await smallFields(page), sp = await spills(page);
      expect(!s.length && !sp.length, 'settings ' + s.join() + ' ' + sp.join('; '));
      await page.click('#dialog .x');
      await page.click('[data-act=debug]');
      await page.waitForSelector('#dialog:visible');
      s = await smallFields(page); sp = await spills(page);
      expect(!s.length && !sp.length, 'debug ' + s.join() + ' ' + sp.join('; '));
      await page.click('#dialog .x');
    });

    await step(`${dev}: the list and cards: nothing sticks out`, async () => {
      for (const top of [0, 99999]) {
        await page.evaluate(t => { document.querySelector('.sheet-body').scrollTop = t; }, top);
        const sp = await spills(page), w = await sideways(page);
        expect(!sp.length && !w.length, sp.join('; ') + ' ' + w.join());
      }
    });
    await step(`${dev}: no page errors`, async () => { expect(!errs.length, errs.join(' | ')); });
    await ctx.close();
  }
  await b.close();
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
