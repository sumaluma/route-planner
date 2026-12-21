// Live location arrow (standalone app): GPS is faked with Playwright, the compass with synthetic events.
const { chromium, devices } = require('playwright');
const URL = 'http://localhost:8765/index.html';
let pass = 0, fail = 0;
async function step(name, fn) { try { await fn(); pass++; console.log('ok  ', name); } catch (e) { fail++; console.log('FAIL', name, '\n     ', (e.message || e).split('\n')[0]); } }
const expect = (c, m) => { if (!c) throw new Error(m || 'expectation failed'); };
const HOME = { latitude: 27.7700, longitude: -82.6400, accuracy: 8 };
const near = (a, b, tol) => Math.abs(a - b) <= tol;
const same = (a, b) => { const d = (((a - b) % 360) + 360) % 360; return d < 2 || d > 358; };   // same direction
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ ...devices['iPhone 13'], permissions: ['geolocation'], geolocation: HOME });
  await ctx.route(/^https?:\/\/(?!localhost)/, r => r.abort());
  // Act like an iPhone: the compass needs a yes from a tap. Count the asks.
  await ctx.addInitScript(() => {
    window.__asked = 0;
    if (window.DeviceOrientationEvent) window.DeviceOrientationEvent.requestPermission = () => { window.__asked++; return Promise.resolve('granted'); };
  });
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', e => errs.push(e.message));
  page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errs.push(m.text()); });
  await page.goto(URL);
  await page.waitForTimeout(1200);
  const ts = () => page.evaluate(() => RP.M.track.state());
  const btnState = () => page.getAttribute('#locateBtn', 'data-state');
  const tap = async () => { await page.click('#locateBtn'); await page.waitForTimeout(300); };
  const moveTo = async (dLat, dLng) => { await ctx.setGeolocation({ latitude: HOME.latitude + dLat, longitude: HOME.longitude + dLng, accuracy: 8 }); await page.waitForTimeout(1300); };
  // Where the arrow sits on screen, against the part of the map the sheet and top bar don't cover.
  const where = () => page.evaluate(() => {
    const m = document.querySelector('.leaflet-marker-icon.me'); if (!m) return null;
    const r = m.getBoundingClientRect(), top = document.getElementById('topbar').getBoundingClientRect().bottom, sheet = document.getElementById('sheet').getBoundingClientRect().top;
    return { x: r.left + r.width / 2, y: r.top + r.height / 2, midX: innerWidth / 2, midY: (top + sheet) / 2, cls: m.className, rot: m.firstChild.style.transform };
  });
  const compass = deg => page.evaluate(d => { const e = new Event('deviceorientation'); Object.defineProperty(e, 'webkitCompassHeading', { value: d }); Object.defineProperty(e, 'webkitCompassAccuracy', { value: 10 }); window.dispatchEvent(e); }, deg);

  await step('location button shows, off, no arrow yet', async () => {
    expect(await page.isVisible('#locateBtn'), 'button hidden');
    expect(await btnState() === 'off', await btnState());
    expect(await page.locator('.leaflet-marker-icon.me').count() === 0, 'arrow already on map');
  });
  await step('tap: tracking + following, compass asked once from the tap', async () => {
    await tap(); await page.waitForTimeout(1200);
    const s = await ts();
    expect(s.on && s.follow && s.fix, JSON.stringify(s));
    expect(await btnState() === 'follow', await btnState());
    expect(await page.evaluate(() => window.__asked) === 1, 'asked ' + await page.evaluate(() => window.__asked));
    expect(s.compass, 'compass not listening');
    expect(await page.evaluate(() => localStorage.getItem('install-route-planner:loc')) === '1', 'not remembered');
    expect(await page.locator('.leaflet-marker-icon.me').count() === 1, 'no arrow');
  });
  await step('map centers on you above the sheet', async () => {
    await page.waitForTimeout(800);
    const w = await where();
    expect(w && near(w.x, w.midX, 25) && near(w.y, w.midY, 25), JSON.stringify(w));
  });
  await step('no direction known: a dot, not an arrow', async () => {
    const w = await where();
    expect(/nohead/.test(w.cls), w.cls);
  });
  await step('compass turns the arrow while standing still', async () => {
    await compass(200); await page.waitForTimeout(400);
    const s = await ts(), w = await where();
    expect(s.heading === 200 && s.source === 'compass', JSON.stringify(s));
    const deg = +((w.rot.match(/rotate\((-?[\d.]+)deg\)/) || [])[1]);
    expect(!/nohead/.test(w.cls) && same(deg, 200) && Math.abs(deg) <= 180, w.cls + ' ' + w.rot);   // 0 -> 200 is a 160° turn left
  });
  await step('driving east: arrow moves, points east (from the way you moved), map follows', async () => {
    await moveTo(0, 0.0025);
    const s = await ts(), w = await where();
    expect(near(s.fix.lng, HOME.longitude + 0.0025, 1e-6), JSON.stringify(s.fix));
    expect(near(s.heading, 90, 2) && s.source === 'movement', JSON.stringify(s));
    expect(near(s.shown.lng, s.fix.lng, 1e-6), 'arrow did not reach the fix ' + JSON.stringify(s.shown));
    expect(w && near(w.x, w.midX, 25) && near(w.y, w.midY, 25), 'not followed ' + JSON.stringify(w));
  });
  { const w = await where(); await page.screenshot({ path: __dirname + '/out/location-arrow.png', clip: { x: w.x - 90, y: w.y - 70, width: 180, height: 140 } }); }
  await step('turning north then west: arrow turns the short way', async () => {
    await moveTo(0.0025, 0.0025);
    let s = await ts();
    expect(near(s.heading, 0, 2), 'north ' + JSON.stringify(s));
    expect(same(s.angle, 0), 'angle ' + s.angle);
    const north = s.angle;
    await moveTo(0.0025, 0);
    s = await ts();
    // North to west is a quarter turn left, not three quarters to the right.
    expect(near(s.heading, 270, 2) && near(s.angle, north - 90, 2), 'west ' + JSON.stringify(s));
  });
  await step('dragging the map stops following but keeps the arrow', async () => {
    const box = await page.locator('#map').boundingBox();
    await page.mouse.move(box.x + 200, box.y + 250); await page.mouse.down();
    await page.mouse.move(box.x + 120, box.y + 180, { steps: 8 }); await page.mouse.up();
    await page.waitForTimeout(300);
    const s = await ts();
    expect(s.on && !s.follow, JSON.stringify(s));
    expect(await btnState() === 'on', await btnState());
    const before = await page.evaluate(() => document.querySelector('.leaflet-map-pane').style.transform);
    await moveTo(0.004, 0);
    const after = await page.evaluate(() => document.querySelector('.leaflet-map-pane').style.transform);
    expect(before === after, 'map moved by itself ' + before + ' -> ' + after);
  });
  await step('tap again: follows you again', async () => {
    await tap(); await page.waitForTimeout(900);
    const s = await ts(), w = await where();
    expect(s.follow && await btnState() === 'follow', JSON.stringify(s));
    expect(near(w.x, w.midX, 25) && near(w.y, w.midY, 25), JSON.stringify(w));
  });
  await step('zooming keeps following', async () => {
    await page.evaluate(() => RP.M.zoom(1)); await page.waitForTimeout(1300);
    const s = await ts(), w = await where();
    expect(s.follow, 'stopped following');
    expect(near(w.x, w.midX, 25) && near(w.y, w.midY, 25), JSON.stringify(w));
  });
  await step('Fit (show all stops) ends following', async () => {
    await page.click('[data-act=fit]'); await page.waitForTimeout(500);
    const s = await ts();
    expect(s.on && !s.follow && await btnState() === 'on', JSON.stringify(s));
  });
  await step('paused while the app is in the background', async () => {
    await page.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); document.dispatchEvent(new Event('visibilitychange')); });
    const before = (await ts()).fix;
    await moveTo(0.006, 0);
    expect((await ts()).fix.lat === before.lat, 'still tracking while hidden');
    await page.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => false }); document.dispatchEvent(new Event('visibilitychange')); });
    await page.waitForTimeout(1300);
    expect(near((await ts()).fix.lat, HOME.latitude + 0.006, 1e-6), 'did not resume');
  });
  await step('tap while following turns it off', async () => {
    await tap(); await tap();
    const s = await ts();
    expect(!s.on && await btnState() === 'off', JSON.stringify(s));
    expect(await page.locator('.leaflet-marker-icon.me').count() === 0, 'arrow left on map');
    expect(await page.evaluate(() => localStorage.getItem('install-route-planner:loc')) === '', 'still remembered');
    expect(/Live location is off/.test(await page.textContent('#toastMsg')), await page.textContent('#toastMsg'));
  });
  await step('left on: comes back after reopening, without following or asking', async () => {
    await tap(); await page.waitForTimeout(500);
    await page.reload(); await page.waitForTimeout(2000);
    const s = await ts();
    expect(s.on && !s.follow && s.fix, JSON.stringify(s));
    expect(await btnState() === 'on', await btnState());
    expect(await page.evaluate(() => window.__asked) === 0, 'asked without a tap');
    expect(!s.compass, 'compass on without a yes');
    await tap();
    const s2 = await ts();
    expect(s2.follow && s2.compass && await page.evaluate(() => window.__asked) === 1, JSON.stringify(s2));
  });
  await page.screenshot({ path: __dirname + '/out/location.png' });
  await step('no page errors', async () => { expect(!errs.length, errs.join(' | ')); });

  // Location refused
  const ctx2 = await b.newContext({ ...devices['iPhone 13'] });
  await ctx2.route(/^https?:\/\/(?!localhost)/, r => r.abort());
  const p2 = await ctx2.newPage();
  await p2.goto(URL); await p2.waitForTimeout(1200);
  await step('location refused: off again with a note on where to allow it', async () => {
    await p2.click('#locateBtn'); await p2.waitForTimeout(1500);
    const s = await p2.evaluate(() => RP.M.track.state());
    expect(!s.on && (await p2.getAttribute('#locateBtn', 'data-state')) === 'off', JSON.stringify(s));
    expect(/didn't allow location/.test(await p2.textContent('#toastMsg')), await p2.textContent('#toastMsg'));
    expect(await p2.evaluate(() => localStorage.getItem('install-route-planner:loc')) === '', 'remembered as on');
  });
  // The iPhone's own GPS course and speed (Playwright can't fake those, so the GPS is stubbed here).
  const ctx3 = await b.newContext({ ...devices['iPhone 13'] });
  await ctx3.route(/^https?:\/\/(?!localhost)/, r => r.abort());
  await ctx3.addInitScript(() => {
    const cbs = new Map(); let n = 0;
    Object.defineProperty(navigator, 'geolocation', { configurable: true, value: {
      watchPosition: ok => { cbs.set(++n, ok); return n; }, clearWatch: id => cbs.delete(id), getCurrentPosition: () => {} } });
    if (window.DeviceOrientationEvent) window.DeviceOrientationEvent.requestPermission = () => Promise.resolve('granted');
    window.__fix = (lat, lng, heading, speed) => cbs.forEach(f => f({ timestamp: Date.now(), coords: { latitude: lat, longitude: lng, accuracy: 5, heading, speed } }));
  });
  const p3 = await ctx3.newPage();
  await p3.goto(URL); await p3.waitForTimeout(1200);
  const ts3 = () => p3.evaluate(() => RP.M.track.state());
  const compass3 = deg => p3.evaluate(d => { const e = new Event('deviceorientation'); Object.defineProperty(e, 'webkitCompassHeading', { value: d }); window.dispatchEvent(e); }, deg);
  await step('driving: the GPS course wins over the compass', async () => {
    await p3.click('#locateBtn'); await p3.waitForTimeout(200);
    await p3.evaluate(() => window.__fix(27.77, -82.64, 45, 12)); await compass3(200); await p3.waitForTimeout(400);
    const s = await ts3();
    expect(s.heading === 45 && s.source === 'GPS', JSON.stringify(s));
  });
  await step('stopped at a light: keeps the driving direction', async () => {
    await p3.evaluate(() => window.__fix(27.7701, -82.64, NaN, 0)); await compass3(200); await p3.waitForTimeout(300);
    const s = await ts3();
    expect(s.heading === 45 && s.source === 'last move', JSON.stringify(s));
  });
  const later = ms => p3.evaluate(ms => { const was = Date.now; Date.now = () => was() + ms; }, ms);
  await step('parked (over 30 s): the compass takes over', async () => {
    await later(31000);
    await p3.evaluate(() => window.__fix(27.7701, -82.64, NaN, 0)); await compass3(200); await p3.waitForTimeout(300);
    const s = await ts3();
    expect(s.heading === 200 && s.source === 'compass', JSON.stringify(s));
  });
  await step('parked with no compass reading: keeps the last direction for a while', async () => {
    await later(5000);
    await p3.evaluate(() => window.__fix(27.7701, -82.64, NaN, 0)); await p3.waitForTimeout(200);
    const s = await ts3();
    expect(s.heading === 45 && s.source === 'last move', JSON.stringify(s));
  });
  await step('long after driving with no compass: a dot', async () => {
    await later(120000);
    await p3.evaluate(() => window.__fix(27.7701, -82.64, NaN, 0)); await p3.waitForTimeout(200);
    const s = await ts3(), cls = await p3.getAttribute('.leaflet-marker-icon.me', 'class');
    expect(s.heading === null && /nohead/.test(cls), JSON.stringify(s) + ' ' + cls);
  });
  await b.close();
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
