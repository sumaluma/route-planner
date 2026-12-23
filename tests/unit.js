// Unit tests: node tests/unit.js
const assert = require("assert");
const load = require("./load");
const S = require("./samples");
const RP = load(["util.js", "platform.js", "geo.js", "parse.js", "plan.js", "sources.js"]);
const { U, X, L, G } = RP;
let n = 0, failed = 0;
const t = (name, fn) => { n++; try { fn(); } catch (e) { failed++; console.log("FAIL", name, "\n  ", e.message); } };

t("parseTime", () => {
  assert.equal(U.parseTime("9am"), 540); assert.equal(U.parseTime("12pm"), 720); assert.equal(U.parseTime("12am"), 0);
  assert.equal(U.parseTime("1:30 PM"), 810); assert.equal(U.parseTime("14:00"), 840); assert.equal(U.parseTime("noon"), 720);
  assert.equal(U.parseTime("13pm"), null); assert.equal(U.parseTime(""), null);
});
t("fmt/dur", () => { assert.equal(U.fmt(540), "9am"); assert.equal(U.fmt(810), "1:30pm"); assert.equal(U.dur(75), "1 h 15 min"); });
t("parseWindow", () => {
  const w = s => X.parseWindow(s).map(U.fmt).join("-");
  assert.equal(w("8AM-12PM"), "8am-12pm"); assert.equal(w("8-12"), "8am-12pm"); assert.equal(w("1-5pm"), "1pm-5pm");
  assert.equal(w("11-2"), "11am-2pm"); assert.equal(w("12-4"), "12pm-4pm"); assert.equal(w("8:00 AM - 12:00 PM"), "8am-12pm");
});
t("nav links", () => {
  assert.ok(U.nav.to("apple", "1 Main St").startsWith("https://maps.apple.com/?daddr=1%20Main%20St"));
  assert.ok(U.nav.to("google", "1 Main St").includes("destination=1%20Main%20St"));
  assert.ok(U.nav.to("waze", "1 Main St").startsWith("https://waze.com/ul?q="));
  const g = U.nav.route("google", ["a", "b", "c"]);
  assert.ok(g.includes("destination=c") && g.includes("waypoints=a%7Cb"));
  assert.ok(U.nav.route("apple", ["a", "b"]).includes("daddr=a+to:b"));
});
t("tel/sms", () => {
  assert.equal(U.telHref("(727) 555-0141 x12"), "tel:+17275550141,12");
  assert.ok(U.smsHref("727-555-0141", "Hi").startsWith("sms:+17275550141&body=Hi"));
});

const live = X.readText(S.liveText);
t("live text: jobs", () => {
  assert.equal(live.project_count, 8);
  const names = live.jobs.map(j => j.last_name);
  assert.ok(names.includes("Rivera") && names.includes("Okafor"), names.join());
  const r = live.jobs.find(j => j.last_name === "Rivera");
  assert.equal(r.window_start, "8am"); assert.equal(r.window_end, "12pm");
  assert.equal(r.day, "Tuesday"); assert.equal(r.status, "Scheduled"); assert.equal(r.store, "740");
  assert.ok(/600 2nd Ave NE/.test(r.address), r.address);
});
for (const k of ["columns", "inline", "details", "overlap"]) t(`sample ${k} parses`, () => {
  const d = X.readText(S[k]);
  assert.ok(d.jobs.length >= 1, "no jobs");
  for (const j of d.jobs) assert.ok(j.client || j.address);
});
t("details: kind + haul", () => { const d = X.readText(S.details); assert.equal(d.kind, "details"); assert.equal(d.jobs[0].haulaway, true); });
t("overlap dedup", () => { const d = X.readText(S.overlap); const keys = d.jobs.map(j => j.last_name + j.job); assert.equal(new Set(keys).size, keys.length); });

t("buildStops groups same address", () => {
  const { stops, jobCount } = X.buildStops({ jobs: [
    { client: "Ana Rivera", job: "Dishwasher", address: "600 2nd Ave NE, St. Petersburg, FL", window_start: "8am", window_end: "12pm" },
    { client: "Ana Rivera", job: "Elec Cooking", address: "600 2nd Ave NE, St. Petersburg, FL", window_start: "9am", window_end: "1pm" },
    { client: "Ken Tanaka", job: "Dishwasher", address: "101 Central Park Dr, Largo, FL", window_start: "2pm", window_end: "6pm" }
  ] });
  assert.equal(jobCount, 3); assert.equal(stops.length, 2);
  assert.equal(stops[0].jobs.length, 2); assert.equal(stops[0].start, 480); assert.equal(stops[0].end, 780);
});
t("grid places Pinellas numbered streets", () => {
  const st = { address: "1825 4th St N, St. Petersburg, FL 33704" };
  G.applyGrid(st);
  assert.ok(U.validLatLng(st.lat, st.lng), JSON.stringify(st));
  assert.ok(Math.abs(st.lat - 27.79) < 0.02 && Math.abs(st.lng + 82.638) < 0.02, `${st.lat},${st.lng}`);
});

const settings = { perStop: 60, extraJob: 30, start: null };
const mk = (id, lat, lng, start, end, extra) => Object.assign({ id, last: id, lat, lng, start, end, jobs: [{ type: "x" }], done: false }, extra || {});
t("plan waits for windows and flags late", () => {
  const route = { day: "Tuesday", stops: [mk("a", 27.77, -82.63, 480, 720), mk("b", 27.78, -82.64, 900, 960), mk("c", 27.9, -82.78, 480, 540)] };
  const p = L.plan(route.stops, settings, route);
  assert.equal(p[0].arrive, 480); assert.equal(p[1].begin, 900); assert.ok(p[1].wait > 0);
  assert.ok(p[2].late > 0);
});
t("optimize fixes a late order", () => {
  const route = { day: "Tuesday", stops: [mk("late", 27.77, -82.63, 840, 900), mk("early", 27.78, -82.64, 480, 600), mk("mid", 27.8, -82.65, 600, 720)] };
  const best = L.optimizeOrder(route, settings);
  assert.deepEqual(best.map(s => s.id), ["early", "mid", "late"]);
});
t("optimize keeps done stops first", () => {
  const route = { day: "Tuesday", stops: [mk("d", 27.77, -82.63, 480, 720, { done: true, doneAt: 540 }), mk("x", 27.9, -82.78, 900, 1000), mk("y", 27.78, -82.64, 600, 700)] };
  const best = L.optimizeOrder(route, settings);
  assert.deepEqual(best.map(s => s.id), ["d", "y", "x"]);
});
t("optimize with 12 stops (local search) returns all", () => {
  const stops = Array.from({ length: 12 }, (_, i) => mk("s" + i, 27.7 + (i % 4) * 0.03, -82.7 + Math.floor(i / 4) * 0.03, 480 + (11 - i) * 30, 600 + (11 - i) * 30));
  const best = L.optimizeOrder({ day: "T", stops }, settings);
  assert.equal(best.length, 12); assert.equal(new Set(best.map(s => s.id)).size, 12);
});
t("optimize finds the best order (same as trying every order by hand)", () => {
  let seed = 11; const r = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const perms = a => (a.length <= 1 ? [a] : a.flatMap((x, i) => perms(a.slice(0, i).concat(a.slice(i + 1))).map(p => [x].concat(p))));
  const cost = (order, route) => { const p = L.plan(order, settings, route, Math.min(...route.stops.map(s => s.start))); return p.reduce((a, x) => a + (x.late || 0), 0) * 100 + p[p.length - 1].depart; };
  for (let k = 0; k < 60; k++) {
    const n = 2 + Math.floor(r() * 5);
    const stops = Array.from({ length: n }, (_, i) => { const a = [480, 600, 720, 840][Math.floor(r() * 4)]; return mk("s" + i, 27.6 + r() * 0.5, -82.85 + r() * 0.3, a, a + [120, 240][Math.floor(r() * 2)]); });
    const route = { day: "Tuesday", stops };
    const brute = Math.min(...perms(stops).map(o => cost(o, route)));
    assert.equal(cost(L.optimizeOrder(route, settings), route), brute, "day " + k);
  }
});
t("optimize keeps your order when nothing beats it", () => {
  // Two stops at one spot with the same window: either order is as good, so yours stays.
  const route = { day: "Tuesday", stops: [mk("b", 27.77, -82.63, 480, 720), mk("a", 27.77, -82.63, 480, 720)] };
  assert.deepEqual(L.optimizeOrder(route, settings).map(s => s.id), ["b", "a"]);
});
t("detourFor picks cheapest insertion", () => {
  const stops = [mk("a", 27.70, -82.70, 480, 600), mk("b", 27.80, -82.70, 600, 720)];
  const d = L.detourFor(mk("x", 27.75, -82.70), stops);
  assert.equal(d.at, 1); assert.ok(d.min < 5, String(d.min));
});
t("pickRouteDay", () => { assert.equal(L.pickRouteDay(["Monday"], ""), "Monday"); assert.equal(L.pickRouteDay([], "tues"), "Tuesday"); });
t("canPick/haulOf", () => {
  assert.equal(L.canPick({ jobs: [{ status: "Left Message" }] }), false);
  assert.equal(L.canPick({ jobs: [{ status: "" }] }), true);
  assert.equal(L.haulOf({ jobs: [{ haulaway: false }, { haulaway: true }] }), true);
  assert.equal(L.haulOf({ jobs: [{ haulaway: false }] }), false);
});
t("mapStatus flags far-away pin", () => {
  const stops = [mk("a", 27.77, -82.63), mk("b", 27.78, -82.64), mk("c", 27.80, -82.65), mk("far", 30.4, -84.3), mk("none", null, null)];
  const ms = G.mapStatus(stops);
  assert.deepEqual(ms.wrong.map(s => s.id), ["far"]); assert.deepEqual(ms.missing.map(s => s.id), ["none"]);
});
t("verifyAgainstText flags misread address", () => {
  const stops = [{ address: "601 2nd Ave NE, St. Petersburg, FL", phone: "727-555-0141" }];
  X.verifyAgainstText(stops, "600 2ND AVE NE SAINT PETERSBURG (727) 555-0141");
  assert.equal(stops[0].checkAddr, true); assert.equal(stops[0].checkPhone, false);
});
t("quickbase mapping", () => {
  const json = {
    fields: [{ id: 6, label: "Client Name" }, { id: 7, label: "Install Address" }, { id: 8, label: "Window Start" }, { id: 9, label: "Window End" }, { id: 10, label: "Mobile Phone" }, { id: 11, label: "Status" }, { id: 12, label: "Day Of Week" }, { id: 13, label: "Haul Away" }],
    data: [{ 6: { value: "ANA RIVERA" }, 7: { value: { street1: "600 2ND AVE NE", city: "SAINT PETERSBURG", state: "FL", zip: "33701" } }, 8: { value: "8:00 AM" }, 9: { value: "12:00 PM" }, 10: { value: "(727) 555-0141" }, 11: { value: "Scheduled" }, 12: { value: "Tuesday" }, 13: { value: true } }]
  };
  const d = RP.S.qb.toData(json);
  assert.equal(d.jobs.length, 1);
  const j = d.jobs[0];
  assert.equal(j.last_name, "Rivera"); assert.equal(j.window_start, "8am"); assert.equal(j.window_end, "12pm");
  assert.equal(j.haulaway, true); assert.equal(j.day, "Tuesday"); assert.ok(/600 2nd Ave NE, St. Petersburg, FL 33701/.test(j.address), j.address);
});
t("hand-off links", () => {
  const was = U.SITE;
  U.SITE = "";
  assert.equal(U.bridgeHref("call", "(727) 555-0187"), null);
  U.SITE = "https://example.github.io/route-planner";
  assert.equal(U.bridgeHref("call", "(727) 555-0187"), "https://example.github.io/route-planner/contact.html#call/+17275550187");
  assert.equal(U.bridgeHref("call", "727-555-0187 ext 12"), "https://example.github.io/route-planner/contact.html#call/+17275550187,12");
  assert.equal(U.bridgeHref("text", "727.555.0187", "On my way / 9am"), "https://example.github.io/route-planner/contact.html#text/+17275550187/On%20my%20way%20%2F%209am");
  assert.equal(U.bridgeHref("call", "12"), null);
  U.SITE = was;
});
t("splits screenshot text from other card designs into separate jobs", () => {
  for (const name of ["valuesOnly", "nameTitle", "grid", "rows", "icons"]) {
    const d = X.readText(S[name]);
    const got = d.jobs.map(j => `${j.last_name}|${j.status}|${j.window_start}-${j.window_end}|${j.phone}|${j.store}`);
    assert.deepEqual(got, ["Rivera|Scheduled|8am-12pm|(727) 555-0141|740", "Okafor|Left Message|10am-2pm|(727) 555-0187|1190", "Tanaka|Scheduled|2pm-6pm|(727) 555-0175|740"], name + ": " + JSON.stringify(got));
    assert.ok(d.jobs.every(j => /^\d+ /.test(j.address) && /FL 337/.test(j.address)), name + " addresses: " + d.jobs.map(j => j.address).join(" / "));
  }
});
t("a job split across two screenshots stays one job", () => {
  const a = S.valuesOnly.split("\n");
  const cut = a.indexOf("KEN TANAKA");
  const twoShots = a.join("\n") + "\n" + a.slice(cut).join("\n");   // second screenshot starts part-way down Tanaka's card
  const d = X.readText(twoShots);
  assert.deepEqual(d.jobs.map(j => j.last_name), ["Rivera", "Okafor", "Tanaka"]);
});
t("job checks: a clean job has no doubts", () => {
  const st = { last: "Rivera", start: 480, end: 720, address: "600 2nd Ave NE, St. Petersburg, FL 33701", phone: "(727) 555-0141", lat: 27.77, lng: -82.63, geo: "street", geoWarn: "",
    jobs: [{ type: "Dishwasher", status: "Scheduled", store: "1190" }] };
  assert.deepEqual(L.issues(st).map(i => i.code), []);
});
t("job checks: every field is looked at", () => {
  const codes = st => L.issues(st).map(i => i.code).sort().join(",");
  const base = () => ({ last: "Rivera", start: 480, end: 720, address: "600 2nd Ave NE, St. Petersburg, FL 33701", phone: "(727) 555-0141", lat: 27.77, lng: -82.63, geo: "street",
    jobs: [{ type: "Dishwasher", status: "Scheduled", store: "1190" }] });
  const w = f => { const s = base(); f(s); return codes(s); };
  assert.equal(w(s => { s.last = ""; }), "name");
  assert.equal(w(s => { s.last = "R1vera"; }), "name-odd");
  assert.equal(w(s => { s.start = s.end = null; }), "win-none");
  assert.equal(w(s => { s.end = null; }), "win-half");
  assert.equal(w(s => { s.start = 720; s.end = 480; }), "win-order");
  assert.equal(w(s => { s.start = 240; s.end = 480; }), "win-odd");
  assert.equal(w(s => { s.address = ""; }), "addr-none");
  assert.equal(w(s => { s.address = "Second Ave NE, St. Petersburg, FL 33701"; }), "addr-house");
  assert.equal(w(s => { s.address = "6O0 2nd Ave NE, St. Petersburg, FL 33701"; }), "addr-num");
  assert.equal(w(s => { s.address = "600 2nd Ave NE"; }), "addr-town");
  assert.equal(w(s => { s.address = "600 2nd Ave NE, St. Petersburg, FL 83701"; }), "addr-zip");
  assert.equal(w(s => { s.address = "600 2nd Ave N|E, St. Petersburg, FL 33701"; }), "addr-odd");
  assert.equal(w(s => { s.addressCut = true; }), "addr-cut");
  assert.equal(w(s => { s.lat = s.lng = null; }), "pin-none");
  assert.equal(codes(Object.assign(base(), { lat: null, lng: null })) && L.issues(Object.assign(base(), { lat: null, lng: null }), { locating: true }).length, 0, "no pin doubt while still looking");
  assert.equal(L.issues(base(), { far: true }).map(i => i.code).join(), "pin-far");
  for (const [g, code] of [["zip", "pin-zip"], ["town", "pin-town"], ["street", "pin-street"], ["house", "pin-house"]]) assert.equal(w(s => { s.geoWarn = g; }), code);
  assert.equal(w(s => { s.geo = "est"; }), "pin-est");
  assert.equal(w(s => { s.geo = "manual"; s.geoWarn = "zip"; }), "", "a pin you placed is trusted");
  assert.equal(w(s => { s.phone = ""; }), "phone-none");
  assert.equal(w(s => { s.phone = "(727) 555-014"; }), "phone-bad");
  assert.equal(w(s => { s.phone = "(727) 555-0141 x12"; }), "", "extension is fine");
  assert.equal(w(s => { s.phone = "1-727-555-0141"; }), "", "leading 1 is fine");
  assert.equal(w(s => { s.jobs[0].type = ""; }), "job-type");
  assert.equal(w(s => { s.jobs[0].status = ""; }), "job-status");
  assert.equal(w(s => { s.jobs[0].store = "11S0"; }), "job-store");
});
t("job checks: Looks right covers only the value it was about", () => {
  const st = { last: "Rivera", start: 480, end: 720, address: "600 2nd Ave NE, St. Petersburg, FL 33701", lat: 27.77, lng: -82.63, geo: "street", geoWarn: "house",
    jobs: [{ type: "Dishwasher", status: "Scheduled", store: "1190" }] };
  const before = L.issues(st);
  assert.deepEqual(before.map(i => i.code).sort(), ["phone-none", "pin-house"]);
  st.ok = before.map(i => i.key);
  assert.equal(L.issues(st).length, 0);
  assert.equal(L.issues(st, { all: true }).length, 2);
  st.lat = 27.78;   // pin moved by a new lookup: the pin doubt comes back, the phone one doesn't
  assert.deepEqual(L.issues(st).map(i => i.code), ["pin-house"]);
  st.ok = []; st.end = 480; st.start = 720;
  assert.ok(L.issues(Object.assign({}, st, { ok: L.issues(st, { all: true }).map(i => i.key) })).some(i => i.code === "win-order"), "a must-fix doubt can't be confirmed away");
});
t("job Type (Install, Work Order) is read in every card design", () => {
  for (const name of ["liveText", "valuesOnly", "nameTitle", "grid", "rows", "icons"]) {
    let n = 0;
    const text = S[name].replace(/\bInstall\b(?! Address)(?!ation)/g, m => (++n === 2 ? "Work Order" : m));
    const d = X.readText(text);
    assert.deepEqual(d.jobs.slice(0, 2).map(j => j.type), ["Install", "Work Order"], name + ": " + JSON.stringify(d.jobs.map(j => [j.last_name, j.type])));
    const { stops } = X.buildStops(d);
    const okafor = stops.find(s => s.last === "Okafor");
    assert.equal(okafor.jobs[0].kind, "Work Order", name);
  }
  assert.equal(X.jobKind("WORK ORDER"), "Work Order");
  assert.equal(X.jobKind("install"), "Install");
  assert.equal(X.jobKind("Status"), "", "a label isn't a Type");
});
t("an Install and a Work Order for the same customer are two jobs", () => {
  const card = kind => `APPL - DISHWASHERS\nType\n${kind}\nStatus\nScheduled\nClient Name\nANA RIVERA\nHome Phone\n(727) 555-0141\nWindows\n8AM-12PM\nInstallation Address\n600 2ND AVE NE, SAINT PETERSBURG, FL 33701`;
  const d = X.readText(card("Install") + "\n" + card("Work Order"));
  assert.deepEqual(d.jobs.map(j => j.type), ["Install", "Work Order"]);
  const again = X.readText(card("Install") + "\n" + card("Install"));
  assert.equal(again.jobs.length, 1, "the same card twice (overlapping screenshots) is still one job");
  const { stops } = X.buildStops(d);
  assert.equal(stops.length, 1); assert.deepEqual(stops[0].jobs.map(j => j.kind), ["Install", "Work Order"]);
});
t("job checks: a job with no Type is flagged, older saved jobs aren't", () => {
  const st = { last: "Rivera", start: 480, end: 720, address: "600 2nd Ave NE, St. Petersburg, FL 33701", phone: "(727) 555-0141", lat: 27.77, lng: -82.63, geo: "street",
    jobs: [{ type: "Dishwasher", kind: "", status: "Scheduled", store: "1190" }] };
  assert.deepEqual(L.issues(st).map(i => i.code), ["job-kind"]);
  st.jobs[0].kind = "Work Order";
  assert.deepEqual(L.issues(st).map(i => i.code), []);
  delete st.jobs[0].kind;
  assert.deepEqual(L.issues(st).map(i => i.code), [], "saved before Types were read");
});
t("expectedCount", () => { assert.equal(X.expectedCount({ project_count: null }, "8 PROJECTS\n..."), 8); });

console.log(`${n - failed}/${n} passed`);
process.exit(failed ? 1 : 0);
