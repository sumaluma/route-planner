// Screenshot reading across card designs: renders each design as a phone screenshot,
// reads it with the on-phone reader (OCR + parser), and checks every job comes out separately.
// node tests/e2e/ocr-layouts.js [--show]   (--show prints the text OCR read)
const { chromium, devices } = require('playwright');
const path = require('path');
const fs = require('fs');
const OUT = path.join(__dirname, 'out') + '/'; fs.mkdirSync(OUT, { recursive: true });
const SHOW = process.argv.includes('--show');
const JOBS = [
  { h: 'APPL - DISHWASHERS', type: 'Install', status: 'Scheduled', store: '740', client: 'ANA RIVERA', phone: '(727) 555-0141', day: 'Friday', win: '8AM-12PM', addr: '600 2ND AVE NE, SAINT PETERSBURG, FL 33701', last: 'Rivera' },
  { h: 'APPL - ELEC COOKING', type: 'Install', status: 'Left Message', store: '1190', client: 'DANIEL OKAFOR', phone: '(727) 555-0187', day: 'Friday', win: '10AM-2PM', addr: '2400 9TH ST N, SAINT PETERSBURG, FL 33704', last: 'Okafor' },
  { h: 'APPL - WASHERS', type: 'Install', status: 'Scheduled', store: '740', client: 'KEN TANAKA', phone: '(727) 555-0175', day: 'Friday', win: '2PM-6PM', addr: '101 CENTRAL PARK DR, LARGO, FL 33771', last: 'Tanaka' }
];
const FIELDS = j => [['Type', j.type], ['Status', j.status], ['Store #', j.store], ['Client Name', j.client], ['Home Phone', j.phone], ['Day Of Week', j.day], ['Windows', j.win], ['Installation Address', j.addr]];
const page = (body, bg = '#f2f3f5') => `<body style="margin:0;background:${bg};font:16px -apple-system,Helvetica,Arial;color:#111">
  <div style="padding:14px 16px;font-weight:700;font-size:18px">3 PROJECTS</div>${body}</body>`;
const card = inner => `<div style="background:#fff;margin:0 12px 12px;border-radius:12px;padding:12px 14px;box-shadow:0 1px 2px rgba(0,0,0,.12)">${inner}</div>`;

const DESIGNS = {
  // Label above value, dark text (what the tests used so far).
  stacked: page(JOBS.map(j => card(`<div style="font-weight:700;margin-bottom:6px">${j.h}</div>` +
    FIELDS(j).map(([l, v]) => `<div style="font-size:14px">${l}</div><div style="font-weight:600;margin-bottom:4px">${v}</div>`).join(''))).join('')),
  // Small light-gray labels that OCR tends to miss.
  faintLabels: page(JOBS.map(j => card(`<div style="font-weight:700;margin-bottom:6px">${j.h}</div>` +
    FIELDS(j).map(([l, v]) => `<div style="font-size:11px;color:#b8bcc4">${l}</div><div style="font-weight:600;margin-bottom:4px">${v}</div>`).join(''))).join('')),
  // White heading on a colored bar, labels left and values right on one row.
  barRows: page(JOBS.map(j => `<div style="background:#fff;margin:0 12px 12px;border-radius:12px;overflow:hidden;box-shadow:0 1px 2px rgba(0,0,0,.12)">
    <div style="background:#2a62c9;color:#fff;font-weight:700;padding:8px 14px">${j.h}</div><div style="padding:8px 14px">` +
    FIELDS(j).map(([l, v]) => `<div style="display:flex;gap:12px;padding:3px 0"><span style="width:120px;color:#666;font-size:14px;flex:none">${l}</span><span style="font-weight:600">${v}</span></div>`).join('') + `</div></div>`).join('')),
  // Two fields side by side per row (label over value in each half), heading bar in color.
  grid: page(JOBS.map(j => `<div style="background:#fff;margin:0 12px 12px;border-radius:12px;overflow:hidden;box-shadow:0 1px 2px rgba(0,0,0,.12)">
    <div style="background:#e8f0fe;color:#1a3d8f;font-weight:700;padding:8px 14px">${j.h}</div>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px 14px;padding:8px 14px">` +
    FIELDS(j).map(([l, v]) => `<div style="${l === 'Installation Address' ? 'grid-column:1/3' : ''}"><div style="font-size:12px;color:#888">${l}</div><div style="font-weight:600">${v}</div></div>`).join('') + `</div></div>`).join('')),
  // No heading on the cards; the customer name is the card title.
  nameTitle: page(JOBS.map(j => card(`<div style="font-weight:700;font-size:18px;margin-bottom:6px">${j.client}</div>` +
    FIELDS(j).filter(([l]) => l !== 'Client Name').map(([l, v]) => `<div style="font-size:13px;color:#777">${l}</div><div style="margin-bottom:4px">${v}</div>`).join(''))).join('')),
  // Icons around the heading, which OCR turns into stray characters.
  iconHeading: page(JOBS.map(j => card(`<div style="font-weight:700;margin-bottom:6px;display:flex;justify-content:space-between"><span>&#9881;&#xFE0E; ${j.h}</span><span style="color:#999">&#8250;</span></div>` +
    FIELDS(j).map(([l, v]) => `<div style="font-size:14px;color:#555">${l}</div><div style="font-weight:600;margin-bottom:4px">${v}</div>`).join(''))).join('')),
  // Labels too faint for OCR and no heading: only the values come through.
  valuesOnly: page(JOBS.map(j => card(FIELDS(j).map(([l, v]) => `<div style="font-size:10px;color:#f4f5f7">${l}</div><div style="font-weight:600;margin-bottom:4px">${v}</div>`).join(''))).join(''))
};

let pass = 0, fail = 0;
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ ...devices['iPhone 13'] });
  await ctx.route(/^https?:\/\/(?!localhost)/, r => r.abort());
  const app = await ctx.newPage();
  await app.goto('http://localhost:8765/index.html'); await app.waitForTimeout(1200);
  for (const [name, html] of Object.entries(DESIGNS)) {
    const shot = await ctx.newPage();
    await shot.setViewportSize({ width: 390, height: 844 });
    await shot.setContent(html);
    const file = OUT + `layout-${name}.png`;
    await shot.screenshot({ path: file, fullPage: true });
    await shot.close();
    const r = await app.evaluate(async (fname) => {
      const blob = await (await fetch(fname)).blob();
      const f = new File([blob], 'shot.png', { type: 'image/png' });
      try { const res = await RP.S.readImagesOCR([f]); return { text: res.text, jobs: res.data.jobs.map(j => ({ last: j.last_name, addr: j.address, win: `${j.window_start}-${j.window_end}`, phone: j.phone, status: j.status })) }; }
      catch (e) { return { error: e.code || e.message, text: e.text }; }
    }, 'http://localhost:8765/tests/e2e/out/' + path.basename(file));
    const got = (r.jobs || []).map(j => j.last);
    const ok = JOBS.every(j => got.includes(j.last)) && got.length === JOBS.length;
    ok ? pass++ : fail++;
    console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}: ${r.error ? 'error ' + r.error : got.length + ' jobs'} ${JSON.stringify(r.jobs || [])}`);
    if (SHOW || !ok) console.log('      text:', JSON.stringify(r.text).slice(0, 900));
  }
  console.log(`\n${pass} passed, ${fail} failed`);
  await b.close();
  process.exit(fail ? 1 : 0);
})();
