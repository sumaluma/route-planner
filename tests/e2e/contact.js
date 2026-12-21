// The hand-off page used for Call and Text inside Claude (contact.html on the hosted site).
const { chromium, devices } = require('playwright');
let pass = 0, fail = 0;
async function step(name, fn) { try { await fn(); pass++; console.log('ok  ', name); } catch (e) { fail++; console.log('FAIL', name, '\n     ', (e.message || e).split('\n')[0]); } }
const expect = (c, m) => { if (!c) throw new Error(m || 'expectation failed'); };
const BASE = 'http://localhost:8765/contact.html';
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ ...devices['iPhone 13'] });
  const page = await ctx.newPage();
  const errs = []; page.on('pageerror', e => errs.push(e.message));
  const look = () => page.evaluate(() => ({ num: document.getElementById('num').textContent, href: document.getElementById('go').getAttribute('href'),
    shown: !document.getElementById('go').hidden, label: document.getElementById('go').textContent, msg: document.getElementById('msg').hidden ? '' : document.getElementById('msg').textContent,
    url: location.href, help: document.getElementById('help').textContent }));
  await step('call link shows the number and a Call button', async () => {
    await page.goto(BASE + '#call/+17275550187'); await page.waitForTimeout(100);
    const r = await look();
    expect(r.num === '(727) 555-0187', r.num);
    expect(r.shown && r.href === 'tel:+17275550187' && r.label === 'Call', JSON.stringify(r));
    expect(!r.url.includes('5550187'), 'number left in the address: ' + r.url);
  });
  await step('extension is kept', async () => {
    await page.goto('about:blank'); await page.goto(BASE + '#call/+17275550187,12'); await page.waitForTimeout(100);
    const r = await look();
    expect(r.href === 'tel:+17275550187,12' && /ext\. 12/.test(r.num), JSON.stringify(r));
  });
  await step('text link shows the message and opens Messages', async () => {
    await page.goto('about:blank'); await page.goto(BASE + '#text/+17275550187/' + encodeURIComponent('Hi, on my way / about 9am')); await page.waitForTimeout(100);
    const r = await look();
    expect(r.msg === 'Hi, on my way / about 9am', r.msg);
    expect(r.href === 'sms:+17275550187&body=' + encodeURIComponent('Hi, on my way / about 9am'), r.href);
    expect(r.label === 'Open Messages');
  });
  await step('anything but a phone number is refused', async () => {
    for (const h of ['#call/javascript:alert(1)', '#call/https://evil.example', '#open/+17275550187', '#call/123', '']) {
      await page.goto('about:blank'); await page.goto(BASE + h); await page.waitForTimeout(100);
      const r = await look();
      expect(!r.shown && r.href === '#' && /doesn't have a phone number/.test(r.help), h + ' ' + JSON.stringify(r));
    }
  });
  await step('no script errors', async () => { expect(!errs.length, errs.join(' | ')); });
  console.log(`\n${pass} passed, ${fail} failed`);
  await b.close();
  process.exit(fail ? 1 : 0);
})();
