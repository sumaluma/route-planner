/* The app: state, saving, the route sheet, dialogs, and every button. */
(() => {
  const { U, P, G, X, S, M, D } = RP;
  const Plan = RP.L;
  const $ = U.$, esc = U.esc, str = U.str;

  const KEY = "install-route-planner:v1";
  const DRAFT_KEY = "install-route-planner:draft";
  const LOC_KEY = "install-route-planner:loc";   // live location left on, on this phone only
  const DEFAULTS = { perStop: 60, extraJob: 30, start: null, nav: "apple", tiles: "osm", parser: "auto" };
  const CHOICES = { nav: ["apple", "google", "waze"], tiles: ["osm", "carto", "builtin"], parser: ["auto", "local", "claude"] };

  // ---------- Example route (public places, invented customers) ----------
  const EXAMPLE = {
    day: "Example",
    stops: [
      { last: "Rivera", client: "Ana Rivera", start: 480, end: 720, address: "600 2nd Ave NE, St. Petersburg, FL 33701", phone: "(727) 555-0141", lat: 27.7735, lng: -82.6225, jobs: [{ kind: "Install", type: "Dishwasher", status: "Scheduled", store: "740", notes: "" }] },
      { last: "Okafor", client: "Daniel Okafor", start: 540, end: 720, address: "1825 4th St N, St. Petersburg, FL 33704", phone: "(727) 555-0187", lat: 27.7905, lng: -82.6388, jobs: [{ kind: "Install", type: "Elec Cooking", status: "Scheduled", store: "740", notes: "Customer asked for a call 30 minutes out." }] },
      { last: "Lindqvist", client: "Maria Lindqvist", start: 600, end: 780, address: "1 Tropicana Dr, St. Petersburg, FL 33705", phone: "(727) 555-0122", lat: 27.7683, lng: -82.6534, jobs: [{ kind: "Work Order", type: "Dishwasher", status: "Scheduled", store: "740", notes: "" }, { type: "Elec Cooking", status: "Scheduled", store: "740", notes: "" }] },
      { last: "Baptiste", client: "Paul Baptiste", start: 660, end: 900, address: "5500 Shore Blvd S, Gulfport, FL 33707", phone: "(727) 555-0163", lat: 27.7365, lng: -82.7072, addressCut: true, jobs: [{ kind: "Install", type: "Dishwasher", status: "Scheduled", store: "1190", notes: "", haulaway: true }] },
      { last: "Moreau", client: "Claire Moreau", start: 720, end: 960, address: "1000 Gulf Way, St Pete Beach, FL 33706", phone: "(727) 555-0109", lat: 27.694, lng: -82.7385, jobs: [{ kind: "Install", type: "Elec Cooking", status: "Left Message", store: "1190", notes: "" }] },
      { last: "Tanaka", client: "Ken Tanaka", start: 840, end: 1080, address: "101 Central Park Dr, Largo, FL 33771", phone: "(727) 555-0175", lat: 27.9155, lng: -82.782, jobs: [{ kind: "Install", type: "Dishwasher", status: "Scheduled", store: "1190", notes: "" }] }
    ]
  };
  const cloneExample = () => ({
    day: EXAMPLE.day,
    stops: EXAMPLE.stops.map(s => Object.assign({ id: U.mkId(), done: false, doneAt: null, addressCut: false, mobile: "", geo: "est" }, U.clone(s)))
  });

  // ---------- State ----------
  const state = {
    route: null, example: true, savedAt: 0,
    settings: Object.assign({}, DEFAULTS),
    reading: null,        // {kind, startedAt, ctl, count, progress}
    pending: null,        // a list for another day, waiting for a choice
    sel: null,            // pin whose card is open
    open: new Set(),      // stops opened in the list
    dialog: null,         // {type, id?}
    tab: "paste",
    importMsg: null,      // {kind: "error"|"info", text}
    locating: {},
    pasteText: U.storage.getRaw(DRAFT_KEY) || "",
    snap: "half",
    fitNext: true,
    confirm: null,        // "clear" | "delete:<id>" | "restore"
    moving: null          // stop whose pin is being dragged into place
  };
  const geoTried = new Set();
  const saveDraft = () => U.storage.setRaw(DRAFT_KEY, state.pasteText);

  function takeSettings(s) {
    if (!s || typeof s !== "object") return;
    if (Number.isFinite(s.perStop)) state.settings.perStop = s.perStop;
    if (Number.isFinite(s.extraJob)) state.settings.extraJob = s.extraJob;
    state.settings.start = Number.isFinite(s.start) ? s.start : null;
    for (const k of Object.keys(CHOICES)) if (CHOICES[k].includes(s[k])) state.settings[k] = s[k];
  }
  function load() {
    const d = U.storage.get(KEY, null);
    if (d) {
      state.savedAt = Number.isFinite(d.savedAt) ? d.savedAt : 0;
      takeSettings(d.settings);
      if (d.route && Array.isArray(d.route.stops)) {
        state.route = d.route; state.example = false;
        state.route.stops.forEach(G.applyGrid);
      }
    }
    if (!state.route) { state.route = cloneExample(); state.example = true; }
  }
  const body = () => ({ v: 1, savedAt: state.savedAt || 0, route: state.example ? null : state.route, settings: state.settings });
  function saveLocal() {
    const b = body();
    if (!U.storage.set(KEY, { route: b.route, settings: b.settings, savedAt: b.savedAt })) P.log("storage", "Couldn't save on this phone (storage full or blocked)");
  }
  // auto = a location fix the app made by itself; it doesn't count as a newer change.
  function save(auto) {
    if (!auto) state.savedAt = Date.now();
    saveLocal();
    P.queueCloudSave();
  }
  function markEdited() {
    if (state.example) { state.example = false; state.route.day = ""; }
    save();
  }

  // ---------- Small pieces ----------
  const route = () => state.route;
  const otherDay = st => Plan.otherDay(st, state.route);
  const plan = (stops, start) => Plan.plan(stops, state.settings, state.route, start);
  const findIdx = id => state.route.stops.findIndex(s => s.id === id);
  const findAny = id => state.route.stops.find(s => s.id === id) || (state.route.extras || []).find(s => s.id === id) || null;
  function winLabel(st) {
    const base = st.start == null && st.end == null ? "No window" : `${U.fmt(st.start)}–${U.fmt(st.end)}`;
    return otherDay(st) ? `${st.day.slice(0, 3)} ${base}` : base;
  }
  const navApp = () => state.settings.nav;
  const navTo = a => U.nav.to(navApp(), a);
  const jobTypes = st => [...new Set((st.jobs || []).map(j => j.type).filter(Boolean))];
  // The Type of each job from the job list: Install, Work Order...
  const jobKinds = st => [...new Set((st.jobs || []).map(j => U.str(j.kind)).filter(Boolean))];
  const kindCls = k => (/work\s*order/i.test(k) ? "wo" : /install/i.test(k) ? "inst" : "other");
  const kindTag = k => (k ? `<span class="kind ${kindCls(k)}">${esc(k)}</span>` : "");
  // "Work Order · Dishwasher"; per job when a stop's jobs are of different Types.
  function jobLine(st) {
    const jobs = st.jobs || [], kinds = jobKinds(st), types = jobTypes(st).filter(t => t !== "Job");
    if (kinds.length > 1) return jobs.map(j => `${U.str(j.kind) || "Type ?"}${j.type && j.type !== "Job" ? " " + j.type : ""}`).join(" + ");
    return [kinds[0], types.join(" + ")].filter(Boolean).join(" · ");
  }
  // A stop row: the Type tag, the window, then the job.
  function rowLineHTML(st) {
    const k = jobKinds(st), t = jobTypes(st).filter(x => x !== "Job");
    if (k.length > 1) return `${esc(winLabel(st))} · ${jobLineHTML(st)}`;
    return `${kindTag(k[0])}${esc(winLabel(st))}${t.length ? " · " + esc(t.join(" + ")) : ""}`;
  }
  function jobLineHTML(st) {
    const jobs = st.jobs || [], kinds = jobKinds(st), types = jobTypes(st).filter(t => t !== "Job");
    if (kinds.length > 1) return jobs.map(j => `${kindTag(U.str(j.kind))}${j.type && j.type !== "Job" ? esc(j.type) : ""}`).join(" + ");
    return `${kindTag(kinds[0])}${esc(types.join(" + "))}`;
  }

  const I = {
    plus: '<path d="M12 5v14M5 12h14"/>',
    gear: '<circle cx="12" cy="12" r="3.2"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
    fit: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
    locate: '<circle cx="12" cy="12" r="4"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/>',
    nav: '<path d="M3 11l18-8-8 18-2-8-8-2z"/>',
    phone: '<path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1.9.4 1.8.7 2.7a2 2 0 0 1-.5 2.1L8 9.8a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.7.7a2 2 0 0 1 1.7 2z"/>',
    msg: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
    check: '<path d="M20 6L9 17l-5-5"/>',
    x: '<path d="M18 6L6 18M6 6l12 12"/>',
    more: '<circle cx="5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="19" cy="12" r="1.6"/>',
    up: '<path d="M18 15l-6-6-6 6"/>',
    down: '<path d="M6 9l6 6 6-6"/>',
    edit: '<path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>',
    copy: '<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
    bolt: '<path d="M13 2L3 14h9l-1 8 10-12h-9z"/>',
    route: '<circle cx="6" cy="19" r="3"/><circle cx="18" cy="5" r="3"/><path d="M9 19h8.5a3.5 3.5 0 0 0 0-7h-11a3.5 3.5 0 0 1 0-7H15"/>',
    bug: '<rect x="8" y="6" width="8" height="14" rx="4"/><path d="M19 7l-3 2M5 7l3 2M19 19l-3-2M5 19l3-2M20 13h-4M4 13h4M10 4l1 2M14 4l-1 2"/>',
    image: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="M21 15l-5-5L5 21"/>',
    pin: '<path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/>',
    minus: '<path d="M5 12h14"/>',
    alert: '<path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><path d="M12 9v4M12 17h.01"/>'
  };
  const icon = (n, cls) => `<svg class="ic ${cls || ""}" viewBox="0 0 24 24" aria-hidden="true">${I[n]}</svg>`;

  // ---------- Is the app sure about a job? (the checks are in Plan.issues) ----------
  let farNow = new Set();   // stops whose pin is far from the rest of the route, from the last render
  const locatingNow = st => !!state.locating[st.id] || (!U.validLatLng(st.lat, st.lng) && !!st.address && !geoTried.has(st.id));
  const checked = st => !!st && !state.example && !st.done && state.route.stops.includes(st);
  const issuesFor = (st, all) => (checked(st) ? Plan.issues(st, { locating: locatingNow(st), far: farNow.has(st), all }) : []);
  const FIELD_NAMES = { last: "Name", window: "Window", address: "Address", pin: "Map pin", phone: "Phone", kind: "Type", job: "Job", status: "Status", store: "Store" };

  // ---------- A better order (checked on its own; shown as a green line and a card) ----------
  const orderIds = () => state.route.stops.map(s => s.id).join();
  let orderMemo = { key: null, best: null };
  // The best order for the stops left, or null while it can't be worked out (fewer than 2 left, or a stop not on the map yet).
  function bestOrder() {
    const r = state.route, rest = r.stops.filter(s => !s.done);
    if (rest.length < 2 || rest.some(s => !U.validLatLng(s.lat, s.lng) || farNow.has(s) || locatingNow(s))) return null;
    const key = JSON.stringify([r.day, state.settings.start, state.settings.perStop, state.settings.extraJob,
      r.stops.map(s => [s.id, s.done ? 1 : 0, s.doneAt, s.start, s.end, s.lat, s.lng, (s.jobs || []).length, s.day || ""])]);
    if (orderMemo.key !== key) orderMemo = { key, best: Plan.optimizeOrder(r, state.settings) };
    return orderMemo.best;
  }
  // What the better order changes, from the same numbers the list shows; null when it isn't worth a change.
  function betterOrder(stops, plans) {
    const best = bestOrder();
    if (!best || best.map(s => s.id).join() === stops.map(s => s.id).join()) return null;
    const sum = (ss, ps) => {
      let late = 0, lateN = 0, drive = 0;
      ps.forEach((p, i) => { if (ss[i].done) return; late += p.late || 0; if (p.late > 0) lateN++; if (i > 0) drive += p.leg; });
      return { late, lateN, drive, fin: ps.length ? ps[ps.length - 1].depart : 0 };
    };
    const a = sum(stops, plans), newPlans = plan(best), b = sum(best, newPlans);
    const lessLate = b.late < a.late - 0.5, sooner = a.fin - b.fin, lessDrive = a.drive - b.drive;
    if (!lessLate && (b.late > a.late + 0.5 || (sooner < 5 && lessDrive < 5))) return null;
    const parts = [];
    if (b.lateN < a.lateN) parts.push(b.lateN ? `${a.lateN - b.lateN} fewer late stop${a.lateN - b.lateN > 1 ? "s" : ""}` : `on time at every stop (${a.lateN} late now)`);
    else if (lessLate) parts.push(`${U.dur(a.late - b.late)} less late`);
    if (sooner >= 1) parts.push(`done ~${U.fmt(b.fin)} instead of ~${U.fmt(a.fin)}`);
    if (lessDrive >= 1) parts.push(`${U.dur(lessDrive)} less driving`);
    const nb = t => t.replace(/(\d) (h|min)\b/g, "$1\u00a0$2");   // keep "2 h" on one line
    const fewer = b.lateN < a.lateN ? "fewer late stops" : "less time late";
    const head = nb(sooner >= 5 ? `saves ${U.dur(sooner)}` : lessDrive >= 5 ? `${U.dur(lessDrive)} less driving` : fewer);
    const short = nb(sooner >= 5 ? `saves ${U.dur(sooner)}` : `has ${lessDrive >= 5 ? `${U.dur(lessDrive)} less driving` : fewer}`);
    return { best, parts: parts.map(nb), head, short, kept: state.route.keptOrder === orderIds() };
  }
  // The card near the top of the list: the order to drive, by the numbers on the pins, and a way to use it.
  function betterCard(bo, stops) {
    const seq = bo.best.filter(s => !s.done).map(s => `<li><b>${stops.indexOf(s) + 1}</b>${esc(s.last)}</li>`).join("");
    return `<section class="card better" aria-label="A better order">
      <div class="bt-head"><i class="bt-swatch" aria-hidden="true"></i><b>Better order: ${esc(bo.head)}</b></div>
      <p class="help">${esc(bo.parts.join(" · ").replace(/^./, c => c.toUpperCase()))}. It's the green line on the map.</p>
      <ol class="bt-seq" aria-label="Stops in the better order">${seq}</ol>
      <div class="row"><button class="btn good" type="button" data-act="use-order">${icon("bolt")}Use this order</button><button class="btn quiet" type="button" data-act="keep-order">Keep mine</button></div>
    </section>`;
  }
  function applyOrder(bo) {
    const before = snapshotOrder();
    state.route.stops = bo.best; delete state.route.keptOrder;
    markEdited(); renderAll();
    toast(`New order set: ${bo.head}${bo.parts[0].startsWith("on time") ? ", on time at every stop" : ""}.`, () => { restoreOrder(before); markEdited(); renderAll(); });
  }

  function checkBox(st) {
    const list = issuesFor(st);
    if (!list.length) return "";
    const bad = list.some(i => i.level === "bad"), pin = list.some(i => i.field === "pin");
    const unplaced = list.some(i => i.code === "pin-none");
    return `<div class="checkjob${bad ? " bad" : ""}" role="note" data-check="${esc(st.id)}">
      <div class="cj-head">${icon("alert")}<b>Check this job</b></div>
      <ul>${list.map(i => `<li class="${i.level}"><b>${esc(FIELD_NAMES[i.field] || i.field)}:</b> ${esc(i.text)}</li>`).join("")}</ul>
      <div class="row">
        <button class="btn sm primary" type="button" data-act="edit" data-id="${esc(st.id)}">${icon("edit")}Edit job</button>
        ${pin ? `<button class="btn sm" type="button" data-act="move-pin" data-id="${esc(st.id)}">${unplaced ? "Place on map" : "Move pin"}</button>` : ""}
        ${unplaced ? `<button class="btn sm quiet" type="button" data-act="find" data-id="${esc(st.id)}">Find again</button>` : ""}
        ${bad ? "" : `<button class="btn sm quiet" type="button" data-act="looks-right" data-id="${esc(st.id)}">${icon("check")}Looks right</button>`}
      </div>
    </div>`;
  }
  // Confirm the doubts you've looked at. Kept keys are trimmed to doubts that still apply.
  function confirmIssues(st, keys) {
    const now = new Set(issuesFor(st, true).map(i => i.key));
    st.ok = [...new Set((st.ok || []).concat(keys))].filter(k => now.has(k));
    if (!st.ok.length) delete st.ok;
  }

  function chipsFor(st, opts = {}) {
    const out = [];
    const jobs = st.jobs || [], multi = jobs.length > 1;
    if (opts.kinds !== false) for (const k of jobKinds(st)) out.push(`<span class="chip kind ${kindCls(k)}">${esc(k)}</span>`);
    if (opts.types !== false) for (const t of jobTypes(st)) out.push(`<span class="chip">${esc(t)}</span>`);
    if (opts.store) for (const s of [...new Set(jobs.map(j => j.store).filter(Boolean))]) out.push(`<span class="chip">Store ${esc(s)}</span>`);
    for (const j of jobs) {
      const k = Plan.jobSched(j);
      if (k === "no") out.push(`<span class="chip bad">${multi ? esc(j.type) + " not" : "Not"} scheduled: ${esc(j.status)}</span>`);
      else if (k === "unknown" && opts.sched) out.push(`<span class="chip warn">${multi ? esc(j.type) + ": s" : "S"}tatus not shown</span>`);
    }
    const h = Plan.haulOf(st);
    if (h === true) out.push(`<span class="chip haul">Haul away</span>`);
    else if (h === false && opts.full) out.push(`<span class="chip">No haul away</span>`);
    if (otherDay(st) && opts.full) out.push(`<span class="chip warn">${esc(st.day)} job · call first</span>`);
    // For stops on today's route these are listed in the Check this job box instead.
    const boxed = checked(st);
    if (!boxed && st.checkAddr) out.push(`<span class="chip bad">Address doesn't match the pasted text</span>`);
    if (!boxed && st.checkPhone && opts.full) out.push(`<span class="chip warn">Phone doesn't match the pasted text</span>`);
    if (!boxed && st.addressCut) out.push(`<span class="chip warn">Unit # cut off · check app</span>`);
    if (!U.validLatLng(st.lat, st.lng) && (!boxed || locatingNow(st))) out.push(`<span class="chip">${locatingNow(st) ? "Finding address…" : "Not on map"}</span>`);
    if (st.failed) out.push(`<span class="chip bad">Couldn't complete${st.failReason ? ": " + esc(st.failReason) : ""}</span>`);
    return out.join("");
  }
  function statusChip(st, p) {
    if (st.failed) return `<span class="chip bad">Not completed</span>`;
    if (st.done) return `<span class="chip ok">Done${st.doneAt != null ? " " + U.fmt(st.doneAt) : ""}</span>`;
    if (!p) return "";
    if (p.late > 0) return `<span class="chip bad">Late ${U.dur(p.late)}</span>`;
    if (p.wait >= 10) return `<span class="chip warn">Early ${U.dur(p.wait)}</span>`;
    return `<span class="chip ok">On time</span>`;
  }
  // Inside Claude, phone and text links go through the hosted hand-off page when there is one.
  const callHref = p => (P.inClaude && U.bridgeHref("call", p)) || U.telHref(p);
  const textHref = (p, body) => (P.inClaude && U.bridgeHref("text", p, body)) || U.smsHref(p, body);
  const viaBridge = b => /^https:/i.test(b.getAttribute("href") || "");
  // Phone and text links open in place, so the iPhone shows its own "Call this number?" prompt over the list.
  // (In a new window Safari first opens a blank tab.) Only the web page used inside Claude opens separately.
  const newWin = href => (/^https?:/i.test(href || "") ? ' target="_blank" rel="noopener"' : "");
  const onPhone = () => !!(window.matchMedia && matchMedia("(pointer: coarse)").matches);
  function phones(st) { return [st.mobile, st.phone].filter((v, i, a) => v && a.indexOf(v) === i); }
  function phoneBlock(st) {
    const nums = phones(st);
    if (!nums.length) return `<p class="help">No phone number</p>`;
    return `<div class="phone">${nums.map((p, k) => {
      const tel = callHref(p);
      return `<span class="num">${esc(p)}${k ? ' <small>(other)</small>' : ""}</span>
        ${tel ? `<a class="btn sm" href="${esc(tel)}"${newWin(tel)} data-act="call" data-v="${esc(p)}" data-name="${esc(st.client || st.last)}">${icon("phone")}Call</a>` : ""}
        <button class="btn sm quiet" type="button" data-act="copy" data-v="${esc(p)}" data-msg="Number copied.">${icon("copy")}Copy</button>`;
    }).join("<br>")}</div>`;
  }
  function notesBlock(st) {
    const jobs = st.jobs || [];
    const parts = jobs.filter(j => j.notes).map(j => `${jobs.length > 1 ? `<b>${esc(j.type)}:</b> ` : ""}${esc(j.notes)}${j.notesCut ? "…" : ""}`);
    if (!parts.length) return "";
    const cut = jobs.some(j => j.notes && j.notesCut);
    return `<div class="notes">${parts.join("<br>")}${cut ? `<br><i>Notes were cut off. Read the rest in your job app.</i>` : ""}</div>`;
  }
  const smsBodyFor = (st, i, p) => {
    const stops = state.route.stops;
    const prev = i > 0 ? stops[i - 1] : null;
    const legEst = prev ? G.driveMin(prev, st) : null;
    const eta = prev && legEst != null ? U.fmt(Math.ceil((U.nowMin() + legEst) / 5) * 5) : U.fmt(p.arrive);
    const first = U.firstName(st);
    return `Hi${first ? " " + first : ""}, this is your installer. I'm on my way and should arrive around ${eta}.`;
  };

  // ---------- Top bar and save status ----------
  function renderTop() {
    const r = route();
    $("dayTitle").textContent = state.example ? "Example route" : (r.day ? r.day : "Today");
    renderSave();
  }
  function renderSave() {
    const c = P.cloud, el = $("saveStatus");
    const t = c.lastSaved ? U.fmt(new Date(c.lastSaved).getHours() * 60 + new Date(c.lastSaved).getMinutes()) : "";
    el.textContent = state.example ? "Example · add your jobs" : ({
      ready: "Saves to your Claude account",
      saving: "Saving…",
      saved: `Saved to your account${t ? " · " + t : ""}`,
      local: "Saved on this phone only",
      offline: "On this phone · account not reachable",
      device: "Saved on this phone"
    })[c.status] || "";
    el.dataset.s = state.example ? "example" : c.status;
  }

  // ---------- The route sheet ----------
  function renderSheet() {
    const r = route(), stops = r.stops, plans = plan(stops);
    const nextIdx = stops.findIndex(s => !s.done);
    const remaining = stops.filter(s => !s.done);
    const doneCount = stops.length - remaining.length;
    const driveTotal = plans.reduce((a, p, i) => a + (i > 0 && !stops[i].done ? p.leg : 0), 0);
    const milesTotal = plans.reduce((a, p, i) => a + (i > 0 && !stops[i].done && p.miles ? p.miles : 0), 0);
    const lastPlan = plans[plans.length - 1];
    const lateCount = plans.filter((p, i) => !stops[i].done && p.late > 0).length;
    const hauls = remaining.filter(s => Plan.haulOf(s) === true).length;
    farNow = new Set(G.mapStatus(stops).wrong);
    let h = "";

    // Header: always visible, even with the sheet pulled down.
    h += `<div class="sheet-head">
      <div class="sh-title">${nextIdx >= 0 ? `Next: ${esc(stops[nextIdx].last)} <span>${jobKinds(stops[nextIdx]).length ? esc(jobKinds(stops[nextIdx]).join(" + ")) + " · " : ""}${esc(winLabel(stops[nextIdx]))} · arrive ~${U.fmt(plans[nextIdx].arrive)}</span>` : stops.length ? "All stops finished" : "No stops yet"}</div>
      <div class="sh-sub">${stops.length ? `${stops.length} stop${stops.length > 1 ? "s" : ""} · ${doneCount} done${lastPlan ? ` · finish ~${U.fmt(lastPlan.depart)}` : ""}${lateCount ? ` · <b class="late">${lateCount} late</b>` : ""}` : "Tap Add jobs to start"}</div>
    </div>`;

    if (state.pending) {
      const pd = state.pending, dn = pd.days.join(" and ");
      h += `<section class="card daypick" role="alert">
        <p><b>This list is for ${esc(dn)}.</b> Your route is for ${esc(r.day)}. What should happen to these ${pd.stops.length} stop${pd.stops.length > 1 ? "s" : ""}?</p>
        <div class="actions">
          <button class="btn primary" type="button" data-act="pending-pickups">Keep my route, list them as pickups</button>
          <button class="btn" type="button" data-act="pending-route">Start a ${esc(pd.days[0])} route instead</button>
          <button class="btn quiet" type="button" data-act="pending-cancel">Cancel</button>
        </div>
      </section>`;
    }
    if (state.example) {
      h += `<section class="card hello">
        <h2>Plan your day from your job list</h2>
        <p>This is an example with public places and made-up customers. Add your own jobs to replace it: paste the list from Quickbase, or use screenshots.</p>
        <button class="btn primary wide" type="button" data-act="import">${icon("plus")}Add today's jobs</button>
      </section>`;
    }
    const fromList = s => !s.batch || !r.batch || s.batch === r.batch;
    const totalJobs = stops.concat(r.extras || []).filter(fromList).reduce((a, s) => a + (s.jobs || []).length, 0);
    if (!state.example && r.expected && totalJobs !== r.expected) {
      const gap = r.expected - totalJobs;
      h += gap > 0
        ? `<div class="card alert" role="alert"><b>${gap} job${gap > 1 ? "s" : ""} missing.</b> Your job list says ${r.expected} jobs, but ${totalJobs} ${totalJobs === 1 ? "was" : "were"} read. Compare the stops with your job app and add the missing one${r.source === "screenshots" ? ", or paste the list as text" : ""}.</div>`
        : `<div class="card alert" role="alert"><b>Possible duplicate.</b> Your job list says ${r.expected} jobs, but ${totalJobs} were read. Look for a job listed twice.</div>`;
    }
    if (!state.example && r.readNote && r.readNote.warnings && r.readNote.warnings.length) {
      h += `<div class="card note"><div class="note-head"><b>Check these</b><button class="x" type="button" data-act="dismiss-note" aria-label="Dismiss">${icon("x")}</button></div>
        <p class="help">Read on this phone${r.readNote.fellBack ? " because Claude couldn't be reached" : ""}. These fields weren't found; tap a stop, then Edit, to fill them in.</p>
        <ul>${r.readNote.warnings.slice(0, 12).map(w => `<li>${esc(w)}</li>`).join("")}</ul></div>`;
    }

    // Every job the app isn't sure about, with a way to fix each one.
    const toCheck = stops.filter(s => issuesFor(s).length);
    if (toCheck.length) {
      h += `<section class="card tocheck" aria-label="Jobs to check">
        <div class="cj-head">${icon("alert")}<b>${toCheck.length} job${toCheck.length > 1 ? "s" : ""} to check</b></div>
        <p class="help">The app isn't sure about ${toCheck.length > 1 ? "these details" : "this detail"}. Edit to fix ${toCheck.length > 1 ? "them" : "it"}, or open the stop and tap Looks right if it's correct.</p>
        <ul>${toCheck.map(s => { const d = issuesFor(s); return `<li>
          <button class="linkbtn" type="button" data-act="show-in-list" data-id="${esc(s.id)}"><b>${stops.indexOf(s) + 1}. ${esc(s.last)}</b></button>
          <small class="${d.some(x => x.level === "bad") ? "bad" : ""}">${esc(FIELD_NAMES[d[0].field] || "")}: ${esc(d[0].text)}${d.length > 1 ? ` (+${d.length - 1} more)` : ""}</small>
          <button class="btn sm" type="button" data-act="edit" data-id="${esc(s.id)}">${icon("edit")}Edit</button></li>`; }).join("")}</ul>
      </section>`;
    }

    // A better order than the one in the list
    const bo = betterOrder(stops, plans);
    if (bo && !bo.kept) h += betterCard(bo, stops);

    // Next stop
    if (nextIdx >= 0) {
      const st = stops[nextIdx], p = plans[nextIdx];
      const phone = st.mobile || st.phone;
      const smsBody = smsBodyFor(st, nextIdx, p);
      const sms = phone ? textHref(phone, smsBody) : null;
      const tel = phone ? callHref(phone) : null;
      h += `<section class="card next" aria-label="Next stop">
        <div class="next-top">
          <span class="badge big">${nextIdx + 1}</span>
          <div class="grow">
            <div class="label">Next stop</div>
            <h2>${esc(st.client || st.last)}</h2>
            <div class="meta">${esc(winLabel(st))} · arrive ~${U.fmt(p.arrive)} ${statusChip(st, p)}</div>
          </div>
        </div>
        <div class="chips">${chipsFor(st, { store: true })}</div>
        ${checkBox(st)}
        ${st.address ? `<a class="addr" href="${esc(navTo(st.address))}" target="_blank" rel="noopener">${icon("pin")}${esc(st.address)}</a>` : `<p class="help">No address</p>`}
        <div class="next-actions">
          ${st.address ? `<a class="btn primary nav" href="${esc(navTo(st.address))}" target="_blank" rel="noopener">${icon("nav")}Navigate</a>` : ""}
          ${tel ? `<a class="btn" href="${esc(tel)}"${newWin(tel)} data-act="call" data-v="${esc(phone)}" data-name="${esc(st.client || st.last)}">${icon("phone")}Call</a>` : ""}
          ${sms ? `<a class="btn" href="${esc(sms)}"${newWin(sms)} data-act="sms" data-v="${esc(smsBody)}" data-phone="${esc(phone)}" data-name="${esc(st.client || st.last)}">${icon("msg")}Text</a>` : ""}
          <button class="btn good" type="button" data-act="done" data-id="${esc(st.id)}">${icon("check")}Done</button>
        </div>
        <button class="linkbtn cant-link" type="button" data-act="fail" data-id="${esc(st.id)}">Can't complete this stop</button>
        ${notesBlock(st)}
        ${phone ? `<details class="smsbox"><summary>On-my-way text</summary>
          <p>${esc(smsBody)}</p>
          <div class="row">
            <button class="btn sm" type="button" data-act="copy" data-v="${esc(smsBody)}" data-msg="Message copied. Paste it into a new text to the customer.">${icon("copy")}Copy message</button>
            <button class="btn sm" type="button" data-act="copy" data-v="${esc(phone)}" data-msg="Number copied.">${icon("copy")}Copy ${esc(phone)}</button>
          </div>
          <p class="help">If Messages doesn't open, copy the message, start a text to the customer and paste it.</p>
        </details>` : ""}
      </section>`;
    } else if (stops.length) {
      h += `<section class="card next done-all"><div class="label">All done</div><h2>Every stop is finished.</h2><p class="help">${doneCount} stop${doneCount === 1 ? "" : "s"}${lastPlan ? `, last at ${U.fmt(lastPlan.depart)}` : ""}.</p></section>`;
    }

    // Stats
    if (stops.length) {
      h += `<div class="stats">
        <div><b>${doneCount}/${stops.length}</b><span>stops done</span></div>
        <div><b>${U.dur(driveTotal)}</b><span>driving${milesTotal ? ` · ${Math.round(milesTotal)} mi` : ""}</span></div>
        <div><b>${lastPlan ? U.fmt(lastPlan.depart) : "?"}</b><span>finish</span></div>
        <div class="${lateCount ? "bad" : ""}"><b>${lateCount ? lateCount : hauls}</b><span>${lateCount ? `late stop${lateCount > 1 ? "s" : ""}` : `haul-away${hauls === 1 ? "" : "s"} left`}</span></div>
      </div>
      <div class="progress" role="progressbar" aria-valuemin="0" aria-valuemax="${stops.length}" aria-valuenow="${doneCount}" aria-label="Stops done"><span style="width:${doneCount / stops.length * 100}%"></span></div>`;
      if (bo && bo.kept) h += `<p class="orderline">${icon("bolt")}<span>Keeping your order. A better one ${esc(bo.short)}.</span><button class="linkbtn" type="button" data-act="show-order">Show it</button></p>`;
      else if (!bo && remaining.length >= 2 && bestOrder()) h += `<p class="orderline ok">${icon("check")}<span>This is the best order for the stops left.</span></p>`;
      const near = (r.extras || []).filter(x => Plan.canPick(x) && (d => d && d.min <= 20)(Plan.detourFor(x, stops))).length;
      h += `<div class="toolrow">
        ${remaining.length ? `<a class="btn sm" href="${esc(U.nav.route(navApp(), remaining.map(s => s.address).filter(Boolean)))}" target="_blank" rel="noopener">${icon("route")}${navApp() === "waze" ? "Next stop in Waze" : `Whole route in ${U.nav.name(navApp())}`}</a>` : ""}
        <button class="btn sm" type="button" data-act="copy-route">${icon("copy")}Copy route</button>
        ${near ? `<button class="btn sm good-ghost" type="button" data-act="goto-picks">${near} pickup${near > 1 ? "s" : ""} nearby</button>` : ""}
      </div>`;
    }

    // Stop list
    h += `<ol class="stops" aria-label="Stops in route order">`;
    if (!stops.length) h += `<li class="card empty">No stops yet. Tap + Add jobs to paste your list or add a stop.</li>`;
    stops.forEach((st, i) => {
      const p = plans[i];
      if (i > 0) {
        const prev = stops[i - 1];
        h += `<li class="leg" aria-hidden="${st.done ? "true" : "false"}"><span>${p.legUnknown ? "? min" : U.dur(p.leg)}${p.miles ? ` · ${p.miles < 10 ? p.miles.toFixed(1) : Math.round(p.miles)} mi` : ""}</span>${prev.address && st.address ? `<a href="${esc(U.nav.leg(navApp(), prev.address, st.address))}" target="_blank" rel="noopener">live traffic</a>` : ""}</li>`;
      }
      const open = state.open.has(st.id);
      const doubts = issuesFor(st), doubt = doubts.length ? (doubts.some(d => d.level === "bad") ? "bad" : "warn") : "";
      const cls = ["stop", doubt ? "needs-check" : "", st.done ? "is-done" : "", st.failed ? "is-failed" : "", i === nextIdx ? "is-next" : "", open ? "is-open" : "", st.id === state.sel ? "is-sel" : ""].join(" ");
      h += `<li class="${cls}" data-stop="${esc(st.id)}">
        <button class="stop-main" type="button" data-act="toggle" data-id="${esc(st.id)}" aria-expanded="${open}">
          <span class="badge ${st.failed ? "failed" : st.done ? "done" : ""}">${st.failed ? icon("x") : st.done ? icon("check") : i + 1}</span>
          <span class="who"><b>${esc(st.last)}${doubt ? ` <em class="flag ${doubt}">${icon("alert")}Check</em>` : ""}</b><small>${rowLineHTML(st)}</small></span>
          <span class="when">${st.done ? `<small>${st.failed ? "Not done" : "Done"}</small><b>${st.doneAt != null ? U.fmt(st.doneAt) : ""}</b>` : `<small>arrive</small><b>${U.fmt(p.arrive)}</b>`}${!st.done && p.late > 0 ? `<i class="late">late ${U.dur(p.late)}</i>` : ""}</span>
          ${Plan.haulOf(st) === true && !st.done ? `<span class="dot haul" title="Haul away"></span>` : ""}
        </button>
        ${open ? `<div class="stop-more">
          ${i === nextIdx ? "" : checkBox(st)}
          <div class="chips">${statusChip(st, p)}${chipsFor(st, { full: true, store: true, types: false, kinds: false })}</div>
          ${st.address ? `<a class="addr" href="${esc(navTo(st.address))}" target="_blank" rel="noopener">${icon("pin")}${esc(st.address)}</a>` : `<p class="help">No address</p>`}
          ${phoneBlock(st)}
          ${notesBlock(st)}
          <div class="row">
            ${st.done ? `<button class="btn sm" type="button" data-act="undone" data-id="${esc(st.id)}">Undo ${st.failed ? "not completed" : "done"}</button>`
              : `<button class="btn sm good" type="button" data-act="done" data-id="${esc(st.id)}">${icon("check")}Done</button>
                 ${st.address ? `<a class="btn sm" href="${esc(navTo(st.address))}" target="_blank" rel="noopener">${icon("nav")}Navigate</a>` : ""}
                 <button class="btn sm quiet" type="button" data-act="fail" data-id="${esc(st.id)}">Can't complete</button>`}
            <button class="btn sm quiet" type="button" data-act="edit" data-id="${esc(st.id)}">${icon("edit")}Edit</button>
            ${otherDay(st) && !st.done ? `<button class="btn sm quiet" type="button" data-act="unpick" data-id="${esc(st.id)}">Back to ${esc(st.day)}</button>` : ""}
            <span class="moves">
              <button class="btn sm quiet icon-only" type="button" data-act="up" data-id="${esc(st.id)}" aria-label="Move ${esc(st.last)} earlier" ${i === 0 ? "disabled" : ""}>${icon("up")}</button>
              <button class="btn sm quiet icon-only" type="button" data-act="down" data-id="${esc(st.id)}" aria-label="Move ${esc(st.last)} later" ${i === stops.length - 1 ? "disabled" : ""}>${icon("down")}</button>
            </span>
          </div>
        </div>` : ""}
      </li>`;
    });
    h += `</ol>`;

    if (!state.example) h += picksHTML(r);

    h += `<div class="sheet-foot">
      <button class="btn" type="button" data-act="import">${icon("plus")}Add jobs</button>
      ${state.example ? "" : `<button class="btn quiet danger" type="button" data-act="ask-clear">Clear route</button>`}
    </div>
    ${state.confirm === "clear" ? `<div class="card confirm" role="alert"><p>Clear this route? You can undo right after.</p><div class="row"><button class="btn danger" type="button" data-act="clear">Clear route</button><button class="btn quiet" type="button" data-act="cancel-confirm">Keep it</button></div></div>` : ""}
    <footer class="foot">
      <span>Version ${esc(U.VERSION)} · ${esc(U.VERSION_DATE)} · ${esc(P.modeLabel())}</span>
      <span><button class="linkbtn" type="button" data-act="settings">Settings</button> · <button class="linkbtn" type="button" data-act="debug">Debug checklist</button></span>
    </footer>`;

    const sc = $("sheetBody"), top = sc.scrollTop;
    sc.innerHTML = h;
    sc.scrollTop = top;
  }

  function picksHTML(r) {
    const extras = r.extras || [];
    const days = [...new Set(r.stops.concat(extras).map(s => s.day).filter(Boolean))].sort((a, b) => U.WEEK.indexOf(a) - U.WEEK.indexOf(b));
    if (!extras.length && days.length < 2) return "";
    const items = extras.map(x => ({ x, d: Plan.detourFor(x, r.stops), ok: Plan.canPick(x) }))
      .sort((a, b) => (a.d ? a.d.min : 9999) - (b.d ? b.d.min : 9999));
    const okItems = items.filter(it => it.ok), notSched = items.filter(it => !it.ok);
    const near = okItems.filter(it => it.d && it.d.min <= 20), far = okItems.filter(it => !(it.d && it.d.min <= 20));
    const item = ({ x, d, ok }) => `<li class="pick" data-stop="${esc(x.id)}">
        <div class="pick-top"><b>${esc(x.last)}</b><span>${esc(winLabel(x))}</span></div>
        <div class="detour">${d ? `${d.min < 4 ? "Right on your route" : `+${U.dur(d.min)} driving`} · near ${esc(d.near.last)} (stop ${r.stops.indexOf(d.near) + 1})` : state.locating[x.id] ? "Finding this address…" : "Location not found"}</div>
        <div class="chips">${chipsFor(x, { sched: true })}</div>
        ${x.address ? `<a class="addr" href="${esc(navTo(x.address))}" target="_blank" rel="noopener">${icon("pin")}${esc(x.address)}</a>` : ""}
        ${phoneBlock(x)}
        ${notesBlock(x)}
        ${ok ? `<div class="row"><button class="btn sm primary" type="button" data-act="pick" data-id="${esc(x.id)}">Add to ${esc(r.day || "today")}'s route</button></div>`
          : `<p class="cant">Can't be picked up until it's listed as Scheduled.</p>`}
      </li>`;
    const switcher = days.length > 1 ? `<div class="dayswitch"><span>Route is for <b>${esc(r.day)}</b>. Plan a different day:</span>
      ${days.filter(d => d !== r.day).map(d => `<button class="btn sm" type="button" data-act="route-day" data-day="${esc(d)}">${esc(d)}</button>`).join("")}</div>` : "";
    return `<section class="card picks" id="pickups" aria-label="Jobs from other days">
      <h3>Jobs from other days</h3>
      <p class="help">Not on your ${esc(r.day || "")} route. Only jobs listed as Scheduled can be picked up. Call the customer first, since it isn't their day.</p>
      ${extras.length ? `<ul class="picklist">${near.length ? near.map(item).join("") : `<li class="pick help">No scheduled jobs within 20 minutes of your route.</li>`}</ul>
      ${far.length ? `<details class="farther"><summary>${far.length} scheduled, farther away</summary><ul class="picklist">${far.map(item).join("")}</ul></details>` : ""}
      ${notSched.length ? `<details class="farther"><summary>${notSched.length} not scheduled · can't pick up</summary><ul class="picklist">${notSched.map(item).join("")}</ul></details>` : ""}` : `<p class="help">No other-day jobs loaded.</p>`}
      ${switcher}
    </section>`;
  }

  // ---------- Pin card ----------
  function renderPinCard() {
    const el = $("pinCard");
    const st = state.sel ? findAny(state.sel) : null;
    if (!st) { el.hidden = true; el.innerHTML = ""; return; }
    const r = route(), i = r.stops.indexOf(st), extra = i < 0;
    const p = extra ? null : plan(r.stops)[i];
    const d = extra ? Plan.detourFor(st, r.stops) : null;
    const sub = extra
      ? `${esc(st.day || "Other-day")} job · ${esc(winLabel(st))}${d ? ` · ${d.min < 4 ? "right on your route" : `+${U.dur(d.min)} driving`}` : ""}`
      : `Stop ${i + 1} · ${esc(winLabel(st))}${st.done ? (st.failed ? " · not completed" : " · done") : p ? ` · arrive ~${U.fmt(p.arrive)}` : ""}`;
    const phone = st.mobile || st.phone, tel = phone ? callHref(phone) : null;
    el.innerHTML = `<div class="pc-head">
        <span class="badge ${st.failed ? "failed" : st.done ? "done" : extra ? "ring" : ""}">${extra ? "" : st.failed ? icon("x") : st.done ? icon("check") : i + 1}</span>
        <div class="grow"><div class="pc-title">${esc(st.client || st.last)}</div><div class="pc-sub">${sub}</div></div>
        <button class="x" type="button" data-act="pin-close" aria-label="Close">${icon("x")}</button>
      </div>
      <div class="chips">${extra ? "" : statusChip(st, p)}${chipsFor(st, { store: true, sched: extra })}</div>
      ${extra ? "" : checkBox(st)}
      ${st.address ? `<a class="addr" href="${esc(navTo(st.address))}" target="_blank" rel="noopener">${icon("pin")}${esc(st.address)}</a>` : ""}
      <div class="row">
        ${st.address ? `<a class="btn sm primary" href="${esc(navTo(st.address))}" target="_blank" rel="noopener">${icon("nav")}Navigate</a>` : ""}
        ${tel ? `<a class="btn sm" href="${esc(tel)}"${newWin(tel)} data-act="call" data-v="${esc(phone)}" data-name="${esc(st.client || st.last)}">${icon("phone")}Call</a>` : ""}
        ${extra ? (Plan.canPick(st) ? `<button class="btn sm good" type="button" data-act="pick" data-id="${esc(st.id)}">Add to route</button>` : "")
          : st.done ? "" : `<button class="btn sm good" type="button" data-act="done" data-id="${esc(st.id)}">${icon("check")}Done</button>`}
        ${extra ? "" : `<button class="btn sm quiet" type="button" data-act="show-in-list" data-id="${esc(st.id)}">Details</button>`}
        <button class="btn sm quiet" type="button" data-act="move-pin" data-id="${esc(st.id)}">${state.moving === st.id ? "Drag the pin…" : "Move pin"}</button>
      </div>`;
    el.hidden = false;
  }

  // ---------- Map ----------
  function drawMap() {
    const r = route();
    const ms = G.mapStatus(r.stops);
    const check = new Map();
    for (const s of r.stops) { const d = issuesFor(s); if (d.length) check.set(s.id, d.some(x => x.level === "bad") ? "bad" : "warn"); }
    const bo = betterOrder(r.stops, plan(r.stops));
    M.draw({ stops: r.stops, extras: state.example ? [] : (r.extras || []), nextIdx: r.stops.findIndex(s => !s.done), selId: state.sel, ok: new Set(ms.ok), pickable: Plan.canPick, moving: state.moving, check,
      better: bo && !bo.kept ? bo.best : null });
    if (state.fitNext) { state.fitNext = false; state.autoFit = true; M.fit(true, false); }
    else if (state.autoFit) M.fit(false, true);   // stops found later join the view, until the map is moved by hand
    if (!state.example) fillMissing(ms);
  }

  function renderAll() { renderTop(); renderSheet(); renderPinCard(); drawMap(); }

  // ---------- Toast ----------
  let toastTimer = null, toastFn = null;
  function renderLocate(s) {
    const b = $("locateBtn");
    if (!b) return;
    const mode = !s.on ? "off" : s.follow ? "follow" : "on";
    b.dataset.state = mode;
    b.setAttribute("aria-pressed", s.on ? "true" : "false");
    b.setAttribute("aria-label", mode === "off" ? "Show where I am" : mode === "on" ? "Follow me on the map" : "Turn off my location");
  }
  function toast(msg, fn, label) {
    $("toastMsg").textContent = msg;
    toastFn = fn || null;
    const b = $("toastAct");
    b.hidden = !toastFn; b.textContent = label || "Undo";
    $("toast").hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { $("toast").hidden = true; toastFn = null; }, fn ? 8000 : 4500);
  }
  $("toastAct").addEventListener("click", () => { const fn = toastFn; $("toast").hidden = true; toastFn = null; if (fn) fn(); });
  $("toastClose").addEventListener("click", () => { $("toast").hidden = true; toastFn = null; });

  async function copyText(text, okMsg) {
    try { await navigator.clipboard.writeText(text); toast(okMsg); return true; }
    catch (e) {
      try {
        const ta = document.createElement("textarea");
        ta.value = text; ta.setAttribute("readonly", ""); ta.style.position = "fixed"; ta.style.opacity = "0";
        document.body.appendChild(ta); ta.select();
        const ok = document.execCommand && document.execCommand("copy");
        ta.remove();
        if (ok) { toast(okMsg); return true; }
      } catch (e2) {}
      toast("Couldn't copy here. Press and hold the text to copy it instead.");
      return false;
    }
  }

  // ---------- Finding addresses on the map ----------
  async function locateStops(stops) {
    const list = (stops || []).filter(s => s && s.address && s.geo !== "street" && s.geo !== "manual");
    if (!list.length || !state.route) return [];
    const placed = state.route.stops.filter(s => U.validLatLng(s.lat, s.lng) && (s.geo === "street" || s.geo === "grid"));
    const med = a => { const v = a.slice().sort((x, y) => x - y); return v[Math.floor(v.length / 2)]; };
    const centroid = placed.length ? [med(placed.map(s => s.lat)), med(placed.map(s => s.lng))] : null;
    const left = [];
    for (const st of list) {
      let ok = false;
      try { ok = await G.streetLocate(st, centroid); } catch (e) { P.log("geo", "Street lookup failed: " + (e && e.message)); }
      if (!ok) left.push(st);
    }
    if (left.length < list.length) { save(true); renderAll(); }
    return left;
  }
  // Second pass for stops the street data couldn't place: Claude's estimate inside Claude, a web lookup outside.
  async function refineLocations(stops) {
    const list = stops || [];
    list.forEach(s => geoTried.add(s.id));
    const todo = list.filter(s => s.address && s.geo !== "grid" && s.geo !== "street" && s.geo !== "manual");
    if (!todo.length) return;
    const bad = new Set((() => { const m = G.mapStatus(state.route.stops); return m.missing.concat(m.wrong); })());
    todo.forEach(s => { if (bad.has(s) || !U.validLatLng(s.lat, s.lng)) state.locating[s.id] = true; });
    if (Object.keys(state.locating).length) renderSheet();
    const sample = await P.samplePromise;
    let changed = false;
    if (sample) {
      try {
        const r = await sample.json(G.GEO_PROMPT(todo.map((s, i) => `${i + 1}. ${s.address}`).join("\n")), { modelTier: "complex" });
        for (const p of (r && Array.isArray(r.points) ? r.points : [])) {
          const st = todo[(+p.n || 0) - 1];
          const lat = U.num(p.lat), lng = U.num(p.lng);
          if (!st || st.geo === "street" || !U.validLatLng(lat, lng)) continue;
          if (!bad.has(st) && U.validLatLng(st.lat, st.lng) && Math.abs(lat - st.lat) + Math.abs(lng - st.lng) > 0.08) continue;
          st.lat = lat; st.lng = lng; st.geo = "est"; st.geoWarn = "";
          G.applyGrid(st);
          if (st.geo === "est") st.geoWarn = await G.placeWarn(st);
          changed = true;
        }
      } catch (e) { if (!e || e.code !== "cancelled") P.log("geo", "Claude estimate failed: " + ((e && (e.code || e.message)) || e)); }
    } else if (P.online()) {
      for (const st of todo) {
        if (st.geo === "grid") continue;
        const hit = await G.webLocate(st.address);
        if (hit && (bad.has(st) || !U.validLatLng(st.lat, st.lng) || Math.abs(hit.lat - st.lat) + Math.abs(hit.lng - st.lng) < 0.15)) {
          st.lat = hit.lat; st.lng = hit.lng; st.geo = "web"; st.geoWarn = await G.placeWarn(st); changed = true;
        }
      }
    }
    let cleared = false;
    for (const s of todo) if (state.locating[s.id]) { delete state.locating[s.id]; cleared = true; }
    if (changed || cleared) { if (changed) save(true); renderAll(); }
  }
  function fillMissing(ms) {
    const todo = ms.missing.concat(ms.wrong).filter(s => s.address && !geoTried.has(s.id));
    if (!todo.length) return;
    todo.forEach(s => geoTried.add(s.id));
    setTimeout(() => locateStops(todo).then(refineLocations), 0);
  }
  async function locateOne(st) {
    if (st.geo === "street") st.geo = null;
    state.locating[st.id] = true; renderSheet();
    const left = await locateStops([st]);
    if (left.length) {
      if (G.applyGrid(st) && st.geo === "grid") { delete state.locating[st.id]; save(true); renderAll(); return; }
      await refineLocations([st]);
    }
    delete state.locating[st.id];
    if (!U.validLatLng(st.lat, st.lng)) toast(`Couldn't place ${st.last}'s address. Check it with Edit, or use Move pin.`);
    renderAll();
  }

  // ---------- Reading job lists ----------
  function matchStop(j) {
    const stops = state.route.stops.concat(state.route.extras || []);
    const key = U.streetKey(j.address);
    const byAddr = key ? stops.filter(s => U.streetKey(s.address) === key) : [];
    const last = (str(j.last_name) || U.lastFrom(str(j.client))).toLowerCase();
    if (byAddr.length === 1) return byAddr[0];
    const pool = byAddr.length ? byAddr : stops;
    const byName = last ? pool.filter(s => str(s.last).toLowerCase() === last) : [];
    return byName.length === 1 ? byName[0] : null;
  }
  // A pasted job detail page (with its project items) adds to the stop it belongs to.
  function mergeDetails(data, text) {
    const jobs = (data && Array.isArray(data.jobs) ? data.jobs : []).filter(j => j && (str(j.address) || str(j.client)));
    if (!jobs.length) throw { code: "no_jobs_text" };
    const before = U.clone(state.route);
    const notes = [], unmatched = [], moved = [];
    for (const j of jobs) {
      const st = matchStop(j);
      if (!st) { unmatched.push(j); continue; }
      const jt = str(j.job).toLowerCase();
      const job = st.jobs.find(x => str(x.type).toLowerCase() === jt) || (st.jobs.length === 1 ? st.jobs[0] : null);
      const hv = U.haulVal(j.haulaway);
      if (job) {
        if (hv !== null) job.haulaway = hv;
        if (str(j.status)) job.status = str(j.status);
        if (str(j.notes).length > str(job.notes).length) { job.notes = str(j.notes); job.notesCut = !!j.notes_cut; }
      } else if (hv !== null) {
        st.jobs.forEach(x => { if (x.haulaway == null) x.haulaway = hv; });
      }
      const addr = str(j.address);
      if (addr && addr.length > str(st.address).length && U.streetKey(addr) === U.streetKey(st.address)) {
        st.address = addr; st.addressCut = !!j.address_cut; st.checkAddr = false;
        if (st.geo !== "manual") { st.geo = null; G.applyGrid(st); moved.push(st); }
      }
      if (!st.mobile && str(j.mobile)) st.mobile = str(j.mobile);
      if (!st.phone && str(j.phone)) st.phone = str(j.phone);
      const h = Plan.haulOf(st);
      notes.push(`${st.last}${h === true ? " (haul away)" : h === false ? " (no haul away)" : ""}`);
    }
    let added = [];
    if (unmatched.length) {
      added = X.buildStops({ jobs: unmatched }).stops;
      if (text) X.verifyAgainstText(added, text);
      state.route.stops.push(...added.filter(s => !otherDay(s)));
      state.route.extras = (state.route.extras || []).concat(added.filter(otherDay));
    }
    save();
    if (moved.length || added.length) locateStops(moved.concat(added)).then(refineLocations);
    renderAll();
    const parts = [];
    if (notes.length) parts.push(`Added details to ${notes.join(", ")}.`);
    if (added.length) parts.push(`Added ${added.map(s => s.last).join(", ")} as a new stop at the end.`);
    toast(parts.join(" "), () => { state.route = before; save(); renderAll(); });
  }

  function finishRead(data, text, info) {
    if (str(data && data.kind).toLowerCase() === "details" && !state.example && state.route && state.route.stops.length) {
      mergeDetails(data, text);
      return "merged";
    }
    const { stops, jobCount } = X.buildStops(data);
    if (!stops.length) throw { code: text ? "no_jobs_text" : "no_jobs" };
    if (text) X.verifyAgainstText(stops, text);
    const expected = X.expectedCount(data, text), source = info.source;
    const days = [...new Set(stops.map(s => s.day).filter(Boolean))];
    const note = { via: info.via, warnings: data.warnings || [], fellBack: !!info.fellBack };
    if (!state.example && state.route && state.route.stops.length && state.route.day && days.length && !days.includes(state.route.day)) {
      state.pending = { stops, jobCount, expected, source, days, note };
      setSnap("half");
      renderAll();
      return "pending";
    }
    startRoute(stops, jobCount, expected, source, data && data.day, note);
    return "built";
  }
  function startRoute(stops, jobCount, expected, source, dayHint, note) {
    const routeDay = Plan.pickRouteDay(stops.map(s => s.day), dayHint);
    const batch = U.mkId();
    stops.forEach(s => { s.batch = batch; });
    const prev = state.example ? null : U.clone({ route: state.route, settings: state.settings });
    state.route = {
      day: routeDay, batch, createdAt: Date.now(), expected, source, readNote: note && note.warnings.length ? note : null,
      stops: stops.filter(s => !s.day || s.day === routeDay),
      extras: stops.filter(s => s.day && s.day !== routeDay)
    };
    state.pending = null; state.example = false; state.settings.start = null;
    state.sel = null; state.open.clear(); state.fitNext = true; state.confirm = null;
    save();
    stops.forEach(s => { if (s.geo !== "grid") geoTried.add(s.id); });
    locateStops(stops).then(refineLocations);
    setSnap("half");
    renderAll();
    const merged = jobCount - stops.length, nOther = state.route.extras.length;
    const how = note && note.via === "local" ? " (read on this phone)" : note && note.via === "ocr" ? " (read on this phone from screenshots)" : "";
    const msg = nOther
      ? `Built a ${routeDay} route with ${state.route.stops.length} stops${how}. ${nOther} job${nOther > 1 ? "s" : ""} from other days ${nOther > 1 ? "are" : "is"} listed below the route.`
      : `Built ${stops.length} stops from ${jobCount} jobs${merged > 0 ? ` (${merged} combined at the same address)` : ""}${how}.`;
    toast(msg, prev ? () => { state.route = prev.route; state.settings = prev.settings; state.fitNext = true; save(); renderAll(); } : null);
  }
  function addPickups(p) {
    const r = state.route, before = U.clone(r), batch = U.mkId();
    const k = s => `${U.streetKey(s.address)}|${str(s.last).toLowerCase()}|${s.day || ""}`;
    const seen = new Set(r.stops.concat(r.extras || []).map(k));
    const fresh = p.stops.filter(s => !seen.has(k(s)));
    fresh.forEach(s => { s.batch = batch; });
    r.extras = (r.extras || []).concat(fresh);
    state.pending = null;
    save();
    fresh.forEach(s => geoTried.add(s.id));
    locateStops(fresh).then(refineLocations);
    renderAll();
    const missing = p.expected && p.jobCount < p.expected ? ` That list says ${p.expected} jobs but ${p.jobCount} were read, so compare it with your job app.` : "";
    toast(`Added ${fresh.length} ${p.days.join(" and ")} job${fresh.length === 1 ? "" : "s"} to the pickups list.${missing}`, () => { state.route = before; save(); renderAll(); });
  }
  function setRouteDay(day) {
    const r = state.route, before = U.clone(r);
    const all = r.stops.concat(r.extras || []);
    r.day = day;
    r.stops = all.filter(s => !s.day || s.day === day).sort((a, b) => (a.start ?? 9999) - (b.start ?? 9999));
    r.extras = all.filter(s => s.day && s.day !== day);
    state.sel = null; state.fitNext = true;
    save(); renderAll();
    toast(`Your route is now for ${day}.`, () => { state.route = before; state.fitNext = true; save(); renderAll(); });
  }

  let readTimer = null;
  function startReading(kind, extra) {
    const ctl = new AbortController();
    state.reading = Object.assign({ kind, startedAt: Date.now(), ctl, progress: null }, extra || {});
    state.importMsg = null;
    clearInterval(readTimer);
    readTimer = setInterval(updateReading, 1000);
    renderDialog();
    return ctl;
  }
  function stopReading() { clearInterval(readTimer); state.reading = null; }
  function updateReading() {
    const el = $("readingInfo");
    if (!el || !state.reading) return;
    const s = Math.round((Date.now() - state.reading.startedAt) / 1000);
    const pr = state.reading.progress;
    const bar = $("readingBar");
    if (pr && bar) bar.style.width = Math.round(((pr.i + pr.pct / 100) / pr.n) * 100) + "%";
    el.textContent = pr ? `${pr.stage} ${pr.n > 1 ? `screenshot ${Math.min(pr.i + 1, pr.n)} of ${pr.n}` : ""} · ${s}s` :
      `${s}s · ${state.reading.kind === "text" ? "usually under a minute" : "can take a minute or two"}`;
  }

  async function handleText(raw) {
    if (state.reading) return;
    const text = str(raw);
    if (!text) { state.importMsg = { kind: "error", text: S.MSG.empty }; renderDialog(); return; }
    const via = await S.textReader(state.settings.parser);
    const ctl = startReading("text", { via });
    try {
      const res = await S.readText(text, { parser: state.settings.parser, signal: ctl.signal });
      stopReading();
      finishRead(res.data, text, { via: res.via, fellBack: res.fellBack, source: "text" });
      state.pasteText = ""; saveDraft();
      closeDialog();
    } catch (e) {
      stopReading();
      if (!e || (e.code !== "cancelled" && e.name !== "AbortError")) {
        state.importMsg = { kind: "error", text: S.errMsg(e) };
        P.log("read", "Text read failed: " + ((e && (e.code || e.message)) || e));
      }
      renderDialog();
    }
  }

  async function handleFiles(list) {
    const files = Array.from(list || []).filter(f => /^image\//.test(f.type) || /\.(png|jpe?g|webp|heic|gif)$/i.test(f.name || ""));
    if (!files.length || state.reading) return;
    if (!state.dialog || state.dialog.type !== "import") openDialog("import");
    state.tab = "shots";
    const via = await S.imageReader();
    const ctl = startReading("images", { count: files.length, via });
    try {
      const res = await S.readImages(files, {
        signal: ctl.signal,
        onProgress: pr => { if (state.reading) { state.reading.progress = pr; updateReading(); } }
      });
      stopReading();
      if (res.text) { state.pasteText = res.text; saveDraft(); }
      finishRead(res.data, res.text || null, { via: res.via, source: "screenshots" });
      closeDialog();
      if (res.via === "ocr") toast("Screenshots read on this phone. The read text is kept under Add jobs, Paste, if you need to fix something and rebuild.");
    } catch (e) {
      stopReading();
      if (e && e.text) {
        state.pasteText = e.text; saveDraft(); state.tab = "paste";
        state.importMsg = { kind: "error", text: "The screenshots were read, but no jobs were found in the text. Fix the text below, or copy it with Live Text instead, then tap Build route." };
      } else if (!e || (e.code !== "cancelled" && e.name !== "AbortError")) {
        state.importMsg = { kind: "error", text: S.errMsg(e) };
        P.log("read", "Screenshot read failed: " + ((e && (e.code || e.message)) || e));
      }
      renderDialog();
    }
  }

  async function handleDatabase() {
    if (state.reading) return;
    const cfg = S.qb.get();
    const ctl = startReading("db");
    try {
      const data = await S.qb.fetchJobs(cfg, { signal: ctl.signal });
      stopReading();
      if (!data.jobs.length) throw { message: "The report returned no jobs." };
      finishRead(data, null, { via: "quickbase", source: "database" });
      closeDialog();
    } catch (e) {
      stopReading();
      if (!e || e.code !== "cancelled") state.importMsg = { kind: "error", text: S.errMsg(e) };
      renderDialog();
    }
  }

  // ---------- Dialogs ----------
  function openDialog(type, extra) {
    state.dialog = Object.assign({ type }, extra || {});
    state.importMsg = null; state.confirm = null;
    renderDialog();
    $("overlay").hidden = false;
    document.body.classList.add("has-dialog");
    setTimeout(() => {
      const f = $("dialog").querySelector("[autofocus]") || $("dialog").querySelector(".dlg-close");
      if (f) f.focus({ preventScroll: true });
    }, 30);
  }
  function closeDialog() {
    if (state.reading) state.reading.ctl.abort();
    state.dialog = null; state.confirm = null;
    $("overlay").hidden = true; $("dialog").innerHTML = "";
    document.body.classList.remove("has-dialog");
  }
  function renderDialog() {
    const d = state.dialog;
    if (!d) return;
    const html = { import: importHTML, stop: () => stopFormHTML(d.id ? findAny(d.id) : null), fail: () => failHTML(findAny(d.id)), settings: settingsHTML, debug: debugHTML, contact: () => contactHTML(d) }[d.type];
    const sc = $("dialog").querySelector(".dlg-body");
    const top = sc ? sc.scrollTop : 0;
    $("dialog").innerHTML = html ? html() : "";
    const nb = $("dialog").querySelector(".dlg-body");
    if (nb) nb.scrollTop = top;
    if (d.type === "import" && $("pasteBox")) $("pasteBox").value = state.pasteText;
    if (d.type === "debug") fillDiagnostics();
  }
  const dlgHead = (title, sub) => `<header class="dlg-head"><div><h2 id="dlgTitle">${esc(title)}</h2>${sub ? `<p>${sub}</p>` : ""}</div><button class="x dlg-close" type="button" data-act="close-dialog" aria-label="Close">${icon("x")}</button></header>`;
  const msgHTML = () => state.importMsg ? `<div class="${state.importMsg.kind === "error" ? "error" : "info"}" role="alert">${esc(state.importMsg.text)}</div>` : "";

  function importHTML() {
    const rd = state.reading;
    if (rd) {
      const what = rd.kind === "text" ? (rd.via === "claude" ? "Claude is reading your job list…" : "Reading your job list…")
        : rd.kind === "db" ? "Loading jobs from Quickbase…"
        : rd.via === "claude" ? `Claude is reading ${rd.count} screenshot${rd.count > 1 ? "s" : ""}…` : `Reading ${rd.count} screenshot${rd.count > 1 ? "s" : ""} on this phone…`;
      return dlgHead("Add jobs") + `<div class="dlg-body"><div class="reading">
        <div class="spinner" aria-hidden="true"></div>
        <b>${esc(what)}</b>
        ${rd.kind === "images" && rd.via === "ocr" ? `<div class="bar"><span id="readingBar" style="width:2%"></span></div>` : ""}
        <span id="readingInfo" class="help"></span>
        <button class="btn" type="button" data-act="stop-reading">Stop</button>
      </div></div>`;
    }
    const tabs = [["paste", "Paste"], ["shots", "Screenshots"], ["type", "Add stop"], ["db", "Database"]];
    const reader = P.inClaude && state.settings.parser !== "local" ? "Claude reads it, with the on-phone reader as backup" : "Read on this phone, no internet needed";
    let body = "";
    if (state.tab === "paste") {
      body = `<form id="pasteForm" class="stack-form">
        <label for="pasteBox">Paste the day's job list, or one job's details page</label>
        <textarea id="pasteBox" rows="9" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" placeholder="Paste the text of your job list here. You can paste several screens' worth, one after another."></textarea>
        <p class="help">${esc(reader)}. <button class="linkbtn" type="button" data-act="settings">Change</button></p>
        ${msgHTML()}
        <div class="row">
          <button class="btn primary" type="submit">${icon("route")}Build route</button>
          ${state.pasteText ? `<button class="btn quiet" type="button" data-act="clear-paste">Clear text</button>` : ""}
        </div>
        <details class="howto" ${state.example ? "open" : ""}>
          <summary>How to copy the job list on iPhone</summary>
          <ol>
            <li><b>From Quickbase:</b> press and hold on the first job, drag to select the whole list, and tap Copy. This often includes the full addresses that are cut off on screen.</li>
            <li><b>From a screenshot:</b> open it in Photos, tap the Live Text button in the corner, then Copy All. Paste it here, then do the same for each screenshot.</li>
            <li><b>Haul-away:</b> once your route is built, open a job in Quickbase, copy its details with the project items, and paste them here. They're added to that stop; your route stays as it is.</li>
          </ol>
        </details>
      </form>`;
    } else if (state.tab === "shots") {
      const via = P.inClaude ? "claude" : "ocr";
      body = `<div class="stack-form">
        <button class="drop" type="button" data-act="pick-files">${icon("image", "big")}<b>Choose screenshots</b><span>of your job list${P.inClaude ? "" : ", or drop them here"}</span></button>
        <p class="help">${via === "claude"
          ? "Claude reads the screenshots. Overlapping screenshots are fine: each job is listed once."
          : "Screenshots are read on this phone, which takes a few seconds each and is less exact than pasted text. The text it reads is kept in Paste text, so you can fix it and rebuild."}</p>
        ${msgHTML()}
        <p class="help">Pasted text is more reliable: every letter and number comes across exactly.</p>
      </div>`;
    } else if (state.tab === "type") {
      body = `<form id="stopForm" data-form="add" class="stack-form">${stopFields(null)}<div class="row"><button class="btn primary" type="submit">${icon("plus")}Add stop</button></div></form>`;
    } else {
      const cfg = S.qb.get();
      body = `<form id="qbForm" class="stack-form">
        <p class="help"><b>Preview.</b> Loads jobs straight from a Quickbase report, for when you're ready to connect your database. ${S.qb.blockedHere() ? "<b>Inside Claude, pages can't reach other websites, so this only works in the installed app.</b>" : "Your token stays on this phone: it isn't synced or included in backups."}</p>
        <div class="field"><label for="qbRealm">Realm hostname</label><input id="qbRealm" name="realm" value="${esc(cfg.realm)}" placeholder="yourcompany.quickbase.com" autocomplete="off" autocapitalize="off" spellcheck="false"></div>
        <div class="field"><label for="qbToken">User token</label><input id="qbToken" name="token" type="password" value="${esc(cfg.token)}" placeholder="b1234_abc_..." autocomplete="off" autocapitalize="off" spellcheck="false"></div>
        <div class="grid2">
          <div class="field"><label for="qbTable">Table ID</label><input id="qbTable" name="tableId" value="${esc(cfg.tableId)}" placeholder="bq7xxxxx" autocomplete="off" autocapitalize="off" spellcheck="false"></div>
          <div class="field"><label for="qbReport">Report ID</label><input id="qbReport" name="reportId" value="${esc(cfg.reportId)}" placeholder="7" inputmode="numeric" autocomplete="off"></div>
        </div>
        ${msgHTML()}
        <div class="row">
          <button class="btn" type="button" data-act="qb-save">Save</button>
          <button class="btn" type="button" data-act="qb-test">Test connection</button>
          <button class="btn primary" type="button" data-act="qb-load">Load jobs</button>
          ${cfg.token ? `<button class="btn quiet danger" type="button" data-act="qb-forget">Forget</button>` : ""}
        </div>
        <p class="help">Use a report that lists one installer's jobs for the day, with columns such as Client Name, Install Address, Arrival Window (or window start and end), Home Phone, Mobile Phone, Status, Store and Notes. Columns are matched by their names.</p>
      </form>`;
    }
    return dlgHead("Add jobs", state.example ? "Your jobs replace the example route." : "A new list replaces the route; a job's details page adds to its stop.") + `
      <div class="tabs" role="tablist">${tabs.map(([k, n]) => `<button role="tab" type="button" class="tab ${state.tab === k ? "on" : ""}" aria-selected="${state.tab === k}" data-act="tab" data-tab="${k}">${n}</button>`).join("")}</div>
      <div class="dlg-body">${body}</div>`;
  }

  // One value per job, joined with + in job order; "?" keeps the place of a missing one.
  // same: show one value when every job has it (Save then gives it to every job).
  const perJob = (vals, same) => {
    const v = vals.map(x => U.str(x));
    if (!v.some(Boolean)) return "";
    if (same && v.every(x => x === v[0])) return v[0];
    return v.map(x => x || "?").join(" + ");
  };
  const splitPlus = t => (t ? t.split(/\s*\+\s*/).filter(Boolean).map(x => (x === "?" ? "" : x)) : []);
  // doubts: what the app isn't sure about (Plan.issues). Those fields are marked, with the reason under them.
  function stopFields(st, doubts) {
    const v = st || { last: "", start: null, end: null, address: "", phone: "", jobs: [] };
    const jobs = v.jobs || [];
    const notes = st ? jobs.map(j => j.notes).filter(Boolean).join(" / ") : "";
    const h = st ? Plan.haulOf(st) : null;
    const by = {};
    for (const d of doubts || []) { const f = d.field === "pin" ? "address" : d.field; (by[f] = by[f] || []).push(d); }
    const mark = f => (by[f] ? " needs-check" : "");
    const why = f => (by[f] ? `<small class="why">${icon("alert")}${by[f].map(d => esc(d.text)).join(" ")}${by[f].some(d => d.field === "pin") ? " Or close this and use Move pin." : ""}</small>` : "");
    const allJobs = state.route.stops.concat(state.route.extras || []).flatMap(s => s.jobs || []);
    const kindsSeen = [...new Set(["Install", "Work Order"].concat(allJobs.map(j => U.str(j.kind)).filter(Boolean)))];
    const seen = [...new Set(["Scheduled"].concat(state.route.stops.concat(state.route.extras || []).flatMap(s => (s.jobs || []).map(j => U.str(j.status))).filter(Boolean)))];
    return `
      <div class="field${mark("last")}"><label for="f-last">Customer last name</label><input id="f-last" name="last" value="${esc(v.last)}" autocomplete="off" required ${st ? "" : "autofocus"}>${why("last")}</div>
      <div class="grid2">
        <div class="field${mark("window")}"><label for="f-start">Window starts</label><input id="f-start" name="start" type="time" value="${U.toInputTime(v.start)}"></div>
        <div class="field${mark("window")}"><label for="f-end">Window ends</label><input id="f-end" name="end" type="time" value="${U.toInputTime(v.end)}"></div>
      </div>${why("window")}
      <div class="field${mark("address")}"><label for="f-addr">Address</label><input id="f-addr" name="address" value="${esc(v.address)}" autocomplete="off" placeholder="600 2nd Ave NE, St. Petersburg, FL 33701">${why("address")}</div>
      <div class="field${mark("phone")}"><label for="f-phone">Phone</label><input id="f-phone" name="phone" type="tel" value="${esc(v.mobile || v.phone || "")}" autocomplete="off">${why("phone")}</div>
      <div class="grid2">
        <div class="field${mark("kind")}"><label for="f-kind">Type</label><input id="f-kind" name="kind" list="kindList" value="${esc(st ? perJob(jobs.map(j => j.kind), true) : "")}" autocomplete="off" placeholder="Install or Work Order"></div>
        <div class="field${mark("job")}"><label for="f-job">Job</label><input id="f-job" name="job" value="${esc(st ? perJob(jobs.map(j => j.type)) : "")}" autocomplete="off" placeholder="Dishwasher"></div>
      </div>${why("kind")}${why("job")}
      <datalist id="kindList">${kindsSeen.map(x => `<option value="${esc(x)}">`).join("")}</datalist>
      <div class="grid2">
        <div class="field${mark("status")}"><label for="f-status">Status</label><input id="f-status" name="status" list="statusList" value="${esc(st ? perJob(jobs.map(j => j.status), true) : "Scheduled")}" autocomplete="off"></div>
        <div class="field${mark("store")}"><label for="f-store">Store #</label><input id="f-store" name="store" inputmode="numeric" value="${esc(st ? perJob(jobs.map(j => j.store), true) : "")}" autocomplete="off"></div>
      </div>${why("status")}${why("store")}
      <datalist id="statusList">${seen.map(x => `<option value="${esc(x)}">`).join("")}</datalist>
      <div class="field"><label for="f-haul">Haul away</label><select id="f-haul" name="haul"><option value="" ${h == null ? "selected" : ""}>Not known</option><option value="yes" ${h === true ? "selected" : ""}>Yes</option><option value="no" ${h === false ? "selected" : ""}>No</option></select></div>
      ${jobs.length > 1 ? `<p class="help">This stop has ${jobs.length} jobs. Separate their Types, jobs, statuses and store numbers with +, in the same order.</p>` : ""}
      <div class="field"><label for="f-notes">Notes</label><textarea id="f-notes" name="notes" rows="3">${esc(notes)}</textarea></div>`;
  }
  function stopFormHTML(st) {
    if (!st) return dlgHead("Stop not found") + `<div class="dlg-body"><p>This stop is no longer in the route.</p></div>`;
    const confirmDel = state.confirm === "delete:" + st.id;
    const doubts = issuesFor(st);
    return dlgHead(`Edit ${st.last}`) + `<div class="dlg-body">${doubts.length ? `<p class="checknote">${icon("alert")}The app isn't sure about the marked fields. Fix them, or tap Save if they're right.</p>` : ""}<form id="stopForm" data-form="${esc(st.id)}" class="stack-form">${stopFields(st, doubts)}
      <div class="row">
        <button class="btn primary" type="submit">Save</button>
        <button class="btn quiet" type="button" data-act="close-dialog">Cancel</button>
        ${confirmDel ? "" : `<button class="btn quiet danger" type="button" data-act="ask-delete" data-id="${esc(st.id)}">Delete stop</button>`}
      </div>
      ${confirmDel ? `<div class="confirm" role="alert"><p>Delete ${esc(st.last)}? You can undo right after.</p><div class="row"><button class="btn danger" type="button" data-act="delete" data-id="${esc(st.id)}">Delete</button><button class="btn quiet" type="button" data-act="cancel-confirm">Keep</button></div></div>` : ""}
    </form></div>`;
  }
  const FAIL_REASONS = ["No one home", "Customer cancelled", "Wrong or damaged product", "Needs parts or another trip", "Site not ready", "Other"];
  // Inside Claude the iPhone app can block phone and text links that start in a page,
  // so Call and Text open this panel: the number large, copied already, and a second try.
  // The Claude iPhone app refuses phone and text links from a page ("This link can't be opened here"),
  // so inside Claude, Call and Text copy what's needed and show the steps. The number stays a link
  // for viewers where such links do open.
  function contactHTML(d) {
    const call = d.kind === "call";
    const link = call ? U.telHref(d.phone) : U.smsHref(d.phone, d.body || "");
    const num = link ? `<a class="bignum" href="${esc(link)}" data-act="contact-try">${esc(d.phone)}</a>` : `<p class="bignum">${esc(d.phone)}</p>`;
    const copied = d.copied ? `<p class="info" role="status">${call ? "Number copied." : "Message copied."}</p>` : "";
    const steps = call
      ? `<li>Open the <b>Phone</b> app and tap <b>Keypad</b>.</li><li>Press and hold just above the keys, then tap <b>Paste</b>.</li><li>Tap the green call button.</li>`
      : `<li>Open <b>Messages</b> and start a new message to ${esc(d.phone)}.</li><li>Press and hold in the text box, then tap <b>Paste</b>.</li><li>Send it.</li>`;
    return `${dlgHead(call ? `Call ${d.name || "customer"}` : `Text ${d.name || "customer"}`)}
      <div class="dlg-body contact">
        ${num}
        ${call ? "" : `<p class="smsprev">${esc(d.body)}</p>`}
        ${copied}
        <ol class="steps">${steps}</ol>
        <div class="row">
          ${call ? "" : `<button class="btn primary" type="button" data-act="copy" data-v="${esc(d.body)}" data-msg="Message copied.">${icon("copy")}Copy message</button>`}
          <button class="btn${call ? " primary" : ""}" type="button" data-act="copy" data-v="${esc(d.phone)}" data-msg="Number copied.">${icon("copy")}Copy number</button>
        </div>
        <p class="help">The Claude app doesn't let a page start a ${call ? "call" : "text"}. In the installed app (added to your Home Screen from Safari), ${call ? "Call opens the call pop-up" : "Text opens Messages"} directly.</p>
      </div>`;
  }
  async function openContact(b, kind) {
    const phone = kind === "call" ? b.dataset.v : b.dataset.phone;
    const body = kind === "call" ? "" : b.dataset.v;
    openDialog("contact", { kind, phone: phone || "", body: body || "", name: b.dataset.name || "" });
    let ok = false;
    try { await navigator.clipboard.writeText(kind === "call" ? phone : body); ok = true; } catch (e) {}
    if (ok && state.dialog && state.dialog.type === "contact") { state.dialog.copied = true; renderDialog(); }
  }

  function failHTML(st) {
    if (!st) return dlgHead("Stop not found") + `<div class="dlg-body"></div>`;
    return dlgHead(`Can't complete ${st.last}`, "The stop is marked as not completed and drops off the rest of the route.") + `<div class="dlg-body">
      <form id="failForm" data-id="${esc(st.id)}" class="stack-form">
        <fieldset class="choices"><legend>Reason</legend>
          ${FAIL_REASONS.map((r, k) => `<label class="choice"><input type="radio" name="reason" value="${esc(r)}" ${k === 0 ? "checked" : ""}><span>${esc(r)}</span></label>`).join("")}
        </fieldset>
        <div class="field"><label for="failNote">Note (optional)</label><input id="failNote" name="note" autocomplete="off"></div>
        <div class="row"><button class="btn danger" type="submit">Mark not completed</button><button class="btn quiet" type="button" data-act="close-dialog">Cancel</button></div>
      </form></div>`;
  }

  function settingsHTML() {
    const s = state.settings;
    const opt = (v, cur, label) => `<option value="${esc(v)}" ${String(v) === String(cur) ? "selected" : ""}>${esc(label)}</option>`;
    const backup = JSON.stringify(body());
    return dlgHead("Settings") + `<div class="dlg-body stack-form">
      <h3>Timing</h3>
      <div class="grid2">
        <div class="field"><label for="s-per">Time at each stop</label><select id="s-per" data-setting="perStop">${[30, 45, 60, 75, 90, 120].map(v => opt(v, s.perStop, U.dur(v))).join("")}</select></div>
        <div class="field"><label for="s-extra">Each extra job adds</label><select id="s-extra" data-setting="extraJob">${[0, 15, 30, 45, 60].map(v => opt(v, s.extraJob, U.dur(v))).join("")}</select></div>
      </div>
      <div class="field"><label for="s-start">Start the day at</label><input id="s-start" type="time" data-setting="start" value="${s.start != null ? U.toInputTime(s.start) : ""}"></div>
      <p class="help">Leave the start blank to begin at the first stop's window. Drive times are estimates from straight-line distance; tap live traffic between stops for real times.</p>

      <h3>Navigation</h3>
      <div class="field"><label for="s-nav">Open directions in</label><select id="s-nav" data-setting="nav">${opt("apple", s.nav, "Apple Maps")}${opt("google", s.nav, "Google Maps")}${opt("waze", s.nav, "Waze (one stop at a time)")}</select></div>

      <h3>Map</h3>
      ${P.inClaude ? `<p class="help">Inside Claude the built-in Florida map is used, since pages here can't load street tiles. The installed app shows full street maps.</p>`
        : `<div class="field"><label for="s-tiles">Map style</label><select id="s-tiles" data-setting="tiles">${opt("osm", s.tiles, "Streets (OpenStreetMap)")}${opt("carto", s.tiles, "Clean streets (CARTO Voyager)")}${opt("builtin", s.tiles, "Built-in, works offline")}</select></div>
          <p class="help">Addresses the built-in street data can't place are looked up on OpenStreetMap (the address only, no names or phone numbers).</p>`}

      <h3>Reading job lists</h3>
      <div class="field"><label for="s-parser">Pasted text is read by</label><select id="s-parser" data-setting="parser">
        ${opt("auto", s.parser, P.inClaude ? "Claude, or this phone if Claude can't" : "This phone")}
        ${opt("local", s.parser, "This phone only (instant, offline)")}
        ${P.inClaude ? opt("claude", s.parser, "Claude only") : ""}
      </select></div>

      <h3>Backup</h3>
      <p class="help">Your route and settings as text. Keep a copy in Notes, or paste one below to restore it.</p>
      <div class="row">
        <button class="btn" type="button" data-act="copy-backup">${icon("copy")}Copy backup</button>
        ${P.inClaude ? "" : `<button class="btn" type="button" data-act="download-backup">Download file</button>`}
      </div>
      <div class="field"><label for="restoreBox">Restore from a backup</label><textarea id="restoreBox" rows="3" spellcheck="false" placeholder='Paste backup text that starts with {"v":1'></textarea></div>
      <div class="row"><button class="btn" type="button" data-act="restore">Restore</button></div>
      <textarea class="sr-only" id="backupText" readonly tabindex="-1" aria-hidden="true">${esc(backup)}</textarea>

      <h3>About</h3>
      <p class="help">Version ${esc(U.VERSION)} (${esc(U.VERSION_DATE)}) · ${esc(P.modeLabel())}. Street data: U.S. Census TIGER. Map: Leaflet${P.inClaude ? "" : ", OpenStreetMap"}. Screenshot reading: Tesseract.</p>
      <div class="row"><button class="btn" type="button" data-act="debug">${icon("bug")}Debug checklist</button></div>
    </div>`;
  }

  function debugHTML() {
    const s = D.load(), c = D.counts(s);
    const items = area => D.ITEMS.filter(i => i[1] === area).map(([id, , what, expect]) => {
      const it = s.items[id] || {};
      return `<li class="dbg ${it.r || ""}" data-dbg="${id}">
        <p class="dbg-what">${esc(what)}</p>
        <p class="dbg-expect"><b>Should:</b> ${esc(expect)}</p>
        <div class="seg" role="group" aria-label="Result">
          ${["pass", "fail", "skip"].map(r => `<button type="button" class="${it.r === r ? "on " + r : ""}" data-act="dbg-mark" data-id="${id}" data-r="${r}" aria-pressed="${it.r === r}">${{ pass: "Pass", fail: "Fail", skip: "Skip" }[r]}</button>`).join("")}
        </div>
        <input class="dbg-note" data-dbg-note="${id}" value="${esc(it.note || "")}" placeholder="${it.r === "fail" ? "What happened instead?" : "Note (optional)"}" aria-label="Note">
      </li>`;
    }).join("");
    return dlgHead("Debug checklist", `${c.pass} pass · ${c.fail} fail · ${c.skip} skipped · ${c.todo} to try`) + `<div class="dlg-body">
      <p class="help">Try each item on this version and mark it. When you're done, tap Copy report and paste it to Claude with the changes you want. Results stay on this phone.</p>
      <div class="row sticky-row">
        <button class="btn primary" type="button" data-act="dbg-copy">${icon("copy")}Copy report</button>
        <button class="btn quiet" type="button" data-act="dbg-reset">Start over</button>
      </div>
      ${D.areas().map(a => `<section class="dbg-area"><h3>${esc(a)}</h3><ul>${items(a)}</ul></section>`).join("")}
      <section class="dbg-area"><h3>Changes I'd like</h3>
        <textarea id="dbgNotes" rows="4" placeholder="Anything to add, change or fix in the next version">${esc(s.notes || "")}</textarea></section>
      <section class="dbg-area"><h3>This device</h3><dl class="diag" id="diag"><dt>Checking…</dt></dl>
        <h3>Recent errors</h3><div id="errlog"></div>
        <div class="row"><button class="btn sm quiet" type="button" data-act="dbg-clear-errors">Clear errors</button><button class="btn sm quiet" type="button" data-act="dbg-sample">Try a sample job list</button></div>
      </section>
      <textarea id="reportText" class="report" rows="6" readonly hidden></textarea>
    </div>`;
  }
  function diagExtra() {
    const r = route();
    return { "Route": state.example ? "example" : `${r.day || "no day"}, ${r.stops.length} stops, ${(r.extras || []).length} other-day`, "Map base": `${M.state.base}${M.state.fellBack ? " (fell back to built-in)" : ""}`, "Save status": P.cloud.status || "?" };
  }
  async function fillDiagnostics() {
    const rows = await D.diagnostics(diagExtra());
    const el = $("diag");
    if (el) el.innerHTML = rows.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join("");
    const errs = P.errors();
    const eb = $("errlog");
    if (eb) eb.innerHTML = errs.length ? `<ul class="errs">${errs.slice(-10).reverse().map(e => `<li><small>${esc(new Date(e.t).toLocaleString())} · ${esc(e.kind)}</small> ${esc(e.msg)}</li>`).join("")}</ul>` : `<p class="help">None.</p>`;
  }

  // ---------- Bottom sheet: drag to resize, snaps to peek / half / full ----------
  const sheet = $("sheet"), appEl = $("app");
  const wide = () => window.matchMedia("(min-width: 900px)").matches;
  function snapHeights() {
    const H = appEl.clientHeight, topH = $("topbar").getBoundingClientRect().bottom;
    const head = sheet.querySelector(".sheet-head");
    const peek = Math.round(Math.min(H * 0.4, 34 + (head ? head.offsetHeight : 56) + 8));
    return { peek, half: Math.round(Math.max(peek + 80, H * 0.52)), full: Math.round(H - topH - 6) };
  }
  function applySheet(px, animate) {
    if (wide()) {
      sheet.style.height = "";
      M.setPadding({ bottom: 0, left: sheet.offsetWidth + 16, top: $("topbar").getBoundingClientRect().bottom });
      appEl.style.setProperty("--sheet-h", "0px");
      return;
    }
    const hs = snapHeights();
    const h = Math.round(px != null ? Math.max(hs.peek - 30, Math.min(hs.full, px)) : hs[state.snap]);
    sheet.classList.toggle("anim", !!animate);
    sheet.style.height = h + "px";
    sheet.dataset.snap = px != null ? "drag" : state.snap;
    appEl.dataset.snap = sheet.dataset.snap;
    appEl.style.setProperty("--sheet-h", h + "px");
    M.setPadding({ bottom: Math.min(h, appEl.clientHeight * 0.62), left: 0, top: $("topbar").getBoundingClientRect().bottom });
  }
  function setSnap(name) { state.snap = name; applySheet(null, true); }
  (() => {
    let drag = null;
    const grab = $("sheetGrab");
    const down = e => {
      if (wide()) return;
      if (e.target.closest("button, a, input, textarea, select") && e.currentTarget !== grab) return;
      drag = { y: e.clientY, h: sheet.getBoundingClientRect().height, t: Date.now(), moved: false, id: e.pointerId, el: e.currentTarget };
      try { e.currentTarget.setPointerCapture(e.pointerId); } catch (x) {}
    };
    const move = e => {
      if (!drag || e.pointerId !== drag.id) return;
      const dy = drag.y - e.clientY;
      if (!drag.moved && Math.abs(dy) < 6) return;
      drag.moved = true;
      applySheet(drag.h + dy, false);
      e.preventDefault();
    };
    const up = e => {
      if (!drag || e.pointerId !== drag.id) return;
      const d = drag; drag = null;
      if (!d.moved) {
        if (d.el === grab) setSnap(state.snap === "full" ? "half" : state.snap === "half" ? "full" : "half");
        return;
      }
      const h = sheet.getBoundingClientRect().height, hs = snapHeights();
      const v = (d.h - h) / Math.max(1, Date.now() - d.t);   // px/ms, positive = moving down
      let name;
      if (v > 0.6) name = h < hs.half ? "peek" : "half";
      else if (v < -0.6) name = h > hs.half ? "full" : "half";
      else name = ["peek", "half", "full"].reduce((a, b) => (Math.abs(hs[b] - h) < Math.abs(hs[a] - h) ? b : a));
      setSnap(name);
    };
    for (const el of [grab, $("sheetBody")]) {
      el.addEventListener("pointerdown", e => {
        // From the list itself, only a drag on the header moves the sheet.
        if (el !== grab && !e.target.closest(".sheet-head")) return;
        down(e);
      });
      el.addEventListener("pointermove", move);
      el.addEventListener("pointerup", up);
      el.addEventListener("pointercancel", up);
    }
    grab.addEventListener("keydown", e => {
      if (e.key === "ArrowUp") { setSnap(state.snap === "peek" ? "half" : "full"); e.preventDefault(); }
      if (e.key === "ArrowDown") { setSnap(state.snap === "full" ? "half" : "peek"); e.preventDefault(); }
    });
  })();
  window.addEventListener("resize", U.debounce(() => { applySheet(null, false); M.invalidate(); }, 120));

  // ---------- Actions ----------
  function selectPin(id) {
    state.sel = id;
    if (id && !wide() && state.snap !== "peek") setSnap("peek");
    renderPinCard(); renderSheet(); drawMap();
  }
  function snapshotOrder() { return state.route.stops.map(s => s.id); }
  function restoreOrder(ids) {
    const byId = new Map(state.route.stops.map(s => [s.id, s]));
    const out = ids.map(id => byId.get(id)).filter(Boolean);
    for (const s of state.route.stops) if (!ids.includes(s.id)) out.push(s);
    state.route.stops = out;
  }
  function routeText() {
    const r = state.route, plans = plan(r.stops);
    const lines = [`${r.day ? r.day + " route" : "Route"} (${r.stops.length} stops)`];
    r.stops.forEach((st, i) => {
      const jobs = jobLine(st), ph = st.mobile || st.phone;
      lines.push(`${i + 1}. ${st.last}: ${winLabel(st)}${st.failed ? " (not completed)" : st.done ? " (done)" : ` · arrive ~${U.fmt(plans[i].arrive)}`}`);
      lines.push(`   ${st.address}${ph ? " · " + ph : ""}${jobs ? " · " + jobs : ""}${Plan.haulOf(st) ? " · Haul away" : ""}`);
    });
    return lines.join("\n");
  }
  function markDone(st, failed, reason) {
    st.done = true; st.doneAt = U.nowMin();
    if (failed) { st.failed = true; st.failReason = reason || ""; } else { delete st.failed; delete st.failReason; }
    state.open.delete(st.id);
    markEdited(); renderAll();
    toast(failed ? `${st.last} marked not completed.` : `${st.last} done.`, () => { st.done = false; st.doneAt = null; delete st.failed; delete st.failReason; markEdited(); renderAll(); });
  }

  const actions = {
    import: () => { state.tab = state.tab || "paste"; openDialog("import"); },
    tab: b => { state.tab = b.dataset.tab; state.importMsg = null; renderDialog(); },
    "close-dialog": () => closeDialog(),
    settings: () => openDialog("settings"),
    debug: () => openDialog("debug"),
    "pick-files": () => { const fi = $("fileInput"); fi.value = ""; fi.click(); },
    "stop-reading": () => { if (state.reading) state.reading.ctl.abort(); },
    "clear-paste": () => { state.pasteText = ""; saveDraft(); renderDialog(); },
    toggle: b => {
      const id = b.dataset.id;
      if (state.open.has(id)) state.open.delete(id); else state.open.add(id);
      renderSheet();
    },
    up: b => move(b, -1), down: b => move(b, 1),
    done: b => { const st = findAny(b.dataset.id); if (st && state.route.stops.includes(st)) markDone(st, false); },
    undone: b => {
      const st = findAny(b.dataset.id); if (!st) return;
      st.done = false; st.doneAt = null; delete st.failed; delete st.failReason;
      markEdited(); renderAll();
    },
    fail: b => openDialog("fail", { id: b.dataset.id }),
    "use-order": () => {
      const bo = betterOrder(state.route.stops, plan(state.route.stops));
      if (bo) applyOrder(bo); else { toast("This is already the best order."); renderAll(); }
    },
    "keep-order": () => {
      state.route.keptOrder = orderIds(); markEdited(); renderAll();
      toast("Keeping your order. The green line is hidden until the stops change.", () => { delete state.route.keptOrder; markEdited(); renderAll(); });
    },
    "show-order": () => { delete state.route.keptOrder; markEdited(); renderAll(); },
    pick: b => {
      const r = state.route, x = (r.extras || []).find(s => s.id === b.dataset.id);
      if (!x) return;
      if (!Plan.canPick(x)) { toast(`${x.last} isn't listed as Scheduled, so it can't be picked up.`); return; }
      const before = U.clone(r), d = Plan.detourFor(x, r.stops);
      r.extras = r.extras.filter(s => s !== x);
      r.stops.splice(d ? d.at : r.stops.length, 0, x);
      markEdited(); renderAll();
      toast(`Added ${x.last} (${x.day} job) as stop ${r.stops.indexOf(x) + 1}. Call them first to make sure today works.`, () => { state.route = before; save(); renderAll(); });
    },
    unpick: b => {
      const r = state.route, i = findIdx(b.dataset.id);
      if (i < 0) return;
      const [x] = r.stops.splice(i, 1);
      r.extras = (r.extras || []).concat(x);
      markEdited(); renderAll();
      toast(`${x.last} moved back to ${x.day}'s jobs.`);
    },
    "route-day": b => setRouteDay(b.dataset.day),
    "pending-pickups": () => { if (state.pending) addPickups(state.pending); },
    "pending-route": () => { const pd = state.pending; if (pd) startRoute(pd.stops, pd.jobCount, pd.expected, pd.source, pd.days[0], pd.note); },
    "pending-cancel": () => { state.pending = null; renderAll(); },
    "copy-route": () => copyText(routeText(), "Route copied."),
    "goto-picks": () => { setSnap("full"); setTimeout(() => { const el = $("pickups"); if (el) el.scrollIntoView({ behavior: "smooth", block: "start" }); }, 280); },
    call: (b, e) => {
      if (P.inClaude && viaBridge(b)) {
        navigator.clipboard.writeText(b.dataset.v || "").catch(() => {});
        toast("Opening the call page. If no call pop-up appears, the number is copied.", () => openContact(b, "call"), "Show steps");
        return "follow";
      }
      if (P.inClaude) { e.preventDefault(); return openContact(b, "call"); }
      if (onPhone()) return "follow";   // the phone's own prompt takes it from here
      copyText(b.dataset.v || "", `Number copied: ${b.dataset.v || ""}. If the call didn't start, open Phone and paste it.`); return "follow";
    },
    sms: (b, e) => {
      if (P.inClaude && viaBridge(b)) {
        navigator.clipboard.writeText(b.dataset.v || "").catch(() => {});
        toast("Opening the text page. If Messages doesn't open, the message is copied.", () => openContact(b, "sms"), "Show steps");
        return "follow";
      }
      if (P.inClaude) { e.preventDefault(); return openContact(b, "sms"); }
      if (onPhone()) return "follow";
      copyText(b.dataset.v || "", `Message copied. If Messages didn't open, text ${b.dataset.phone || "the customer"} and paste it.`); return "follow";
    },
    // The panel's own Call / Open Messages link: let it open; count tries for the debug report.
    "contact-try": () => { P.log("contact", "Tapped the number in the Claude call/text panel"); return "follow"; },
    copy: b => copyText(b.dataset.v || "", b.dataset.msg || "Copied."),
    edit: b => openDialog("stop", { id: b.dataset.id }),
    "looks-right": b => {
      const st = findAny(b.dataset.id); if (!st) return;
      confirmIssues(st, issuesFor(st).filter(i => i.level === "warn").map(i => i.key));
      markEdited(); renderAll();
      toast(`${st.last} is marked as checked. If a detail changes, it will be checked again.`);
    },
    "ask-delete": b => { state.confirm = "delete:" + b.dataset.id; renderDialog(); },
    "cancel-confirm": () => { state.confirm = null; if (state.dialog) renderDialog(); else renderSheet(); },
    delete: b => {
      const stops = state.route.stops, i = findIdx(b.dataset.id);
      let removed, fromExtras = false, j = -1;
      if (i >= 0) [removed] = stops.splice(i, 1);
      else { j = (state.route.extras || []).findIndex(s => s.id === b.dataset.id); if (j < 0) return; [removed] = state.route.extras.splice(j, 1); fromExtras = true; }
      if (state.sel === removed.id) state.sel = null;
      closeDialog(); markEdited(); renderAll();
      toast(`${removed.last} removed.`, () => { if (fromExtras) state.route.extras.splice(j, 0, removed); else stops.splice(i, 0, removed); markEdited(); renderAll(); });
    },
    find: b => { const st = findAny(b.dataset.id); if (st) locateOne(st); },
    "ask-clear": () => { state.confirm = "clear"; renderSheet(); setTimeout(() => { const c = $("sheetBody").querySelector(".confirm"); if (c) c.scrollIntoView({ behavior: "smooth", block: "center" }); }, 30); },
    clear: () => {
      const prev = U.clone(state.route);
      state.route = cloneExample(); state.example = true; state.confirm = null; state.sel = null;
      state.settings.start = null; state.fitNext = true; state.pending = null;
      save(); renderAll();
      toast("Route cleared.", () => { state.route = prev; state.example = false; state.fitNext = true; save(); renderAll(); });
    },
    "dismiss-note": () => { if (state.route.readNote) { state.route.readNote = null; save(true); renderSheet(); } },
    "pin-close": () => { state.moving = null; selectPin(null); },
    "show-in-list": b => {
      const id = b.dataset.id;
      state.open.add(id); state.sel = null; setSnap("full"); renderAll();
      setTimeout(() => { const el = $("sheetBody").querySelector(`[data-stop="${CSS.escape(id)}"]`); if (el) { el.scrollIntoView({ behavior: "smooth", block: "center" }); el.classList.add("flash"); setTimeout(() => el.classList.remove("flash"), 1600); } }, 300);
    },
    "move-pin": b => {
      const st = findAny(b.dataset.id); if (!st) return;
      if (state.moving === st.id) { state.moving = null; renderAll(); return; }
      const ms = G.mapStatus(state.route.stops);
      if (!U.validLatLng(st.lat, st.lng) || ms.wrong.includes(st)) { const c = M.map().getCenter(); st.lat = +c.lat.toFixed(5); st.lng = +c.lng.toFixed(5); st.geo = "manual"; st.geoWarn = ""; }
      state.moving = st.id; state.sel = st.id;
      if (!wide()) setSnap("peek");
      renderAll();
      toast("Drag the pin to the right spot.");
    },
    fit: () => { state.fitNext = false; state.autoFit = true; M.fit(true, true); },
    // Live location: off -> on and following you -> (after you move the map) follow again -> off.
    locate: () => {
      const r = M.track.tap();
      if (r !== "off") { state.autoFit = false; state.fitNext = false; }
      U.storage.setRaw(LOC_KEY, M.track.state().on ? "1" : "");
      if (r === "off") toast("Live location is off.");
    },
    "zoom-in": () => { state.autoFit = false; M.zoom(1); }, "zoom-out": () => { state.autoFit = false; M.zoom(-1); },
    "copy-backup": () => copyText(JSON.stringify(body()), "Backup copied. Paste it into Notes to keep it."),
    "download-backup": () => {
      const blob = new Blob([JSON.stringify(body(), null, 1)], { type: "application/json" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `route-backup-${new Date().toLocaleDateString("en-CA")}.json`;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    },
    restore: () => {
      const raw = str($("restoreBox") && $("restoreBox").value);
      let d = null;
      try { d = JSON.parse(raw); } catch (e) {}
      if (!d || !d.route || !Array.isArray(d.route.stops)) { toast("That isn't a backup from this app. Copy the whole backup text and try again."); return; }
      const prev = U.clone(body()), wasExample = state.example;
      state.route = d.route; state.example = false; takeSettings(d.settings);
      state.route.stops.forEach(s => { if (!s.id) s.id = U.mkId(); });
      state.fitNext = true; state.sel = null;
      save(); closeDialog(); renderAll();
      toast(`Restored a route with ${state.route.stops.length} stops.`, () => {
        state.route = prev.route || cloneExample(); state.example = wasExample || !prev.route; takeSettings(prev.settings); state.fitNext = true; save(); renderAll();
      });
    },
    "qb-save": () => { S.qb.set(readQB()); state.importMsg = { kind: "info", text: "Saved on this phone." }; renderDialog(); },
    "qb-forget": () => { S.qb.clear(); state.importMsg = { kind: "info", text: "Database settings removed from this phone." }; renderDialog(); },
    "qb-test": async () => {
      const cfg = readQB(); S.qb.set(cfg);
      state.importMsg = { kind: "info", text: "Testing…" }; renderDialog();
      try {
        const t = await S.qb.test(cfg);
        state.importMsg = { kind: t.missing.length ? "error" : "info", text: `Connected. The report has ${t.count} row${t.count === 1 ? "" : "s"}, ${t.jobs} usable as jobs.${t.missing.length ? ` No column matched: ${t.missing.join(", ")}. Columns found: ${t.labels.slice(0, 20).join(", ")}.` : ""}` };
      } catch (e) { state.importMsg = { kind: "error", text: S.errMsg(e) }; }
      renderDialog();
    },
    "qb-load": () => { S.qb.set(readQB()); handleDatabase(); },
    "dbg-mark": b => {
      const s = D.load(), id = b.dataset.id, r = b.dataset.r;
      const it = s.items[id] || (s.items[id] = {});
      it.r = it.r === r ? undefined : r; it.t = Date.now();
      D.save(s); renderDialog();
      if (it.r === "fail") setTimeout(() => { const n = document.querySelector(`[data-dbg-note="${id}"]`); if (n) n.focus(); }, 30);
    },
    "dbg-copy": async () => {
      const text = await D.report(diagExtra());
      const ta = $("reportText");
      if (ta) { ta.value = text; ta.hidden = false; }
      // The copy has to start inside the tap; the report is built fast enough on a phone.
      copyText(text, "Report copied. Paste it to Claude with your changes.");
    },
    "dbg-reset": () => {
      const s = D.load();
      if (!state.confirm) { state.confirm = "dbg-reset"; toast("Tap Start over again to clear every mark and note.", () => { state.confirm = null; }, "Keep"); setTimeout(() => { if (state.confirm === "dbg-reset") state.confirm = null; }, 6000); return; }
      state.confirm = null; D.reset(); renderDialog();
      toast("Checklist cleared.", () => { D.save(s); renderDialog(); });
    },
    "dbg-clear-errors": () => { P.clearErrors(); fillDiagnostics(); },
    "dbg-sample": () => { state.pasteText = SAMPLE_TEXT; saveDraft(); state.tab = "paste"; openDialog("import"); }
  };
  function readQB() {
    const f = $("qbForm");
    if (!f) return S.qb.get();
    const fd = new FormData(f);
    return { realm: fd.get("realm"), token: fd.get("token"), tableId: fd.get("tableId"), reportId: fd.get("reportId") };
  }
  function move(b, dir) {
    const stops = state.route.stops, id = b.dataset.id, i = findIdx(id), j = i + dir;
    if (i < 0 || j < 0 || j >= stops.length) return;
    [stops[i], stops[j]] = [stops[j], stops[i]];
    markEdited(); renderAll();
    const btn = document.querySelector(`[data-act="${dir < 0 ? "up" : "down"}"][data-id="${CSS.escape(id)}"]`);
    if (btn && !btn.disabled) btn.focus({ preventScroll: true });
  }

  document.addEventListener("click", e => {
    const b = e.target.closest("[data-act]");
    if (!b) return;
    const fn = actions[b.dataset.act];
    if (!fn) return;
    // Links (Call, Text) still open; buttons don't submit forms.
    if (b.tagName !== "A") e.preventDefault();
    try {
      const r = fn(b, e);
      if (r && typeof r.catch === "function") r.catch(err => P.log("action", `${b.dataset.act}: ${(err && err.message) || err}`));
    } catch (err) {
      P.log("action", `${b.dataset.act}: ${(err && err.message) || err}`, err && err.stack);
      toast("Something went wrong with that button. It's been noted in the debug checklist.");
    }
  });
  $("overlay").addEventListener("click", e => { if (e.target === $("overlay") && !state.reading) closeDialog(); });
  document.addEventListener("keydown", e => {
    if (e.key !== "Escape") return;
    if (state.dialog) { if (!state.reading) closeDialog(); }
    else if (state.sel) selectPin(null);
  });

  document.addEventListener("input", e => {
    const t = e.target;
    if (t.id === "pasteBox") { state.pasteText = t.value; saveDraft(); }
    else if (t.dataset && t.dataset.dbgNote) { const s = D.load(); (s.items[t.dataset.dbgNote] || (s.items[t.dataset.dbgNote] = {})).note = t.value; D.save(s); }
    else if (t.id === "dbgNotes") { const s = D.load(); s.notes = t.value; D.save(s); }
  });

  document.addEventListener("submit", e => {
    const form = e.target;
    e.preventDefault();
    if (form.id === "pasteForm") { handleText($("pasteBox").value); return; }
    if (form.id === "qbForm") { actions["qb-load"](); return; }
    if (form.id === "failForm") {
      const st = findAny(form.dataset.id), fd = new FormData(form);
      if (!st) return;
      const reason = [str(fd.get("reason")), str(fd.get("note"))].filter(Boolean).join(": ");
      closeDialog(); markDone(st, true, reason);
      return;
    }
    if (!form.dataset.form) return;
    const fd = new FormData(form);
    const last = str(fd.get("last"));
    if (!last) { $("f-last").focus(); return; }
    const address = str(fd.get("address"));
    const start = U.parseTime(fd.get("start")), end = U.parseTime(fd.get("end"));
    const phone = str(fd.get("phone")), jobTxt = str(fd.get("job")), notes = str(fd.get("notes"));
    const statuses = splitPlus(str(fd.get("status"))), stores = splitPlus(str(fd.get("store"))), kinds = splitPlus(str(fd.get("kind")));
    const haul = { yes: true, no: false }[fd.get("haul")];
    if (form.dataset.form === "add") {
      if (state.example) { state.route = { day: U.todayName(), stops: [], extras: [], createdAt: Date.now() }; state.example = false; state.fitNext = true; }
      const st = { id: U.mkId(), last, client: last, start, end, address, addressCut: false, phone, mobile: "", lat: null, lng: null, geo: null,
        jobs: [{ type: jobTxt || "Job", kind: kinds[0] || "", status: statuses[0] || "", store: stores[0] || "", notes, notesCut: false, haulaway: haul == null ? null : haul }], done: false, doneAt: null };
      G.applyGrid(st);
      state.route.stops.push(st);
      save(); closeDialog(); renderAll();
      if (address) locateOne(st);
      toast(`${last} added at the end. If it fits better somewhere else, a better order shows as a green line.`);
      return;
    }
    const st = findAny(form.dataset.form);
    if (!st) return;
    // Saving the form counts as checking what it showed (not the map pin: that's Move pin or Looks right).
    const shown = issuesFor(st).filter(i => i.level === "warn" && i.field !== "pin").map(i => i.key);
    const addrChanged = address !== st.address;
    st.last = last; st.start = start; st.end = end; st.address = address;
    if (phone !== (st.mobile || st.phone)) { st.mobile = ""; st.phone = phone; st.checkPhone = false; }
    const types = splitPlus(jobTxt);
    if (types.some(Boolean)) {
      const old = st.jobs || [];
      st.jobs = types.map((t, k) => Object.assign({ status: "Scheduled", store: (old[0] || {}).store || "", notes: "", notesCut: false }, old[k] || {}, { type: t }));
    }
    if (!(st.jobs || []).length && (statuses.length || stores.length)) st.jobs = [{ type: "Job", status: "", store: "", notes: "", notesCut: false }];
    (st.jobs || []).forEach((j, k) => {
      j.kind = kinds.length ? kinds[Math.min(k, kinds.length - 1)] : "";
      j.status = statuses.length ? statuses[Math.min(k, statuses.length - 1)] : "";
      j.store = stores.length ? stores[Math.min(k, stores.length - 1)] : "";
    });
    const oldNotes = (st.jobs || []).map(j => j.notes).filter(Boolean).join(" / ");
    if (notes !== oldNotes) st.jobs.forEach((j, k) => { j.notes = k === 0 ? notes : ""; j.notesCut = false; });
    if (haul !== undefined || fd.get("haul") === "") st.jobs.forEach(j => { j.haulaway = haul == null ? null : haul; });
    if (addrChanged) { st.lat = null; st.lng = null; st.geo = null; st.geoWarn = ""; st.addressCut = false; st.checkAddr = false; geoTried.delete(st.id); G.applyGrid(st); }
    confirmIssues(st, shown);
    closeDialog(); markEdited(); renderAll();
    if (addrChanged && address) locateOne(st);
  });

  document.addEventListener("change", e => {
    const t = e.target;
    if (t.id === "fileInput") { handleFiles(t.files); return; }
    const key = t.dataset && t.dataset.setting;
    if (!key) return;
    if (key === "start") state.settings.start = t.value ? U.parseTime(t.value) : null;
    else if (CHOICES[key]) state.settings[key] = t.value;
    else state.settings[key] = Number(t.value);
    if (key === "tiles") M.setBase(state.settings.tiles);
    save();
    renderAll();
    if (key === "parser" && state.dialog && state.dialog.type === "import") renderDialog();
  });

  // Drop screenshots anywhere (desktop), or paste an image.
  document.addEventListener("dragover", e => { if (e.dataTransfer && [...e.dataTransfer.types].includes("Files")) e.preventDefault(); });
  document.addEventListener("drop", e => {
    if (!e.dataTransfer || !e.dataTransfer.files.length) return;
    e.preventDefault();
    handleFiles(e.dataTransfer.files);
  });
  document.addEventListener("paste", e => {
    const files = [...((e.clipboardData && e.clipboardData.files) || [])].filter(f => /^image\//.test(f.type));
    if (files.length) { e.preventDefault(); handleFiles(files); }
  });

  // A sample list for trying the reader (from the debug checklist). Made-up customers, public places.
  const SAMPLE_TEXT = `8 PROJECTS
APPL - DISHWASHERS
Client Name
ANA RIVERA
Day Of Week
Tuesday
Arrival Window
8AM-12PM
Installation Address
600 2ND AVE NE, SAINT PETERSBURG, FL 33701
Home Phone
(727) 555-0141
Status
Scheduled
Store #
740
APPL - ELEC COOKING
Client Name
DANIEL OKAFOR
Day Of Week
Tuesday
Arrival Window
9AM-12PM
Installation Address
1825 4TH ST N, SAINT P...
Mobile Phone
727-555-0187
Status
Scheduled
Store #
740
Notes for the Installer
Customer asked for a call 30 minutes out.`;

  // ---------- Start ----------
  // The page keeps a fixed size: no pinch or double-tap zoom outside the map (the map zooms itself).
  // On an iPhone a pinch arrives as Safari "gesture" events; double tap is turned off in the CSS.
  let zoomBlocked = false;
  function blockPageZoom() {
    if (zoomBlocked) return;
    zoomBlocked = true;
    ["gesturestart", "gesturechange", "gestureend"].forEach(t => document.addEventListener(t, e => e.preventDefault(), { passive: false }));
  }

  function boot(hot) {
    blockPageZoom();
    load();
    M.init($("map"), {
      base: state.settings.tiles,
      onSelect: id => { if (state.moving) return; selectPin(id); },
      onPinMoved: (id, ll) => {
        const st = findAny(id); if (!st) return;
        st.lat = +ll.lat.toFixed(5); st.lng = +ll.lng.toFixed(5); st.geo = "manual"; st.geoWarn = ""; state.moving = null;
        geoTried.add(st.id); delete state.locating[st.id];
        markEdited(); renderAll();
        toast(`${st.last}'s pin moved. Drive times now use the new spot.`);
      },
      onBaseFallback: why => toast(why),
      onUserMove: () => { state.autoFit = false; },
      onTrack: renderLocate,
      onTrackError: why => {
        if (why !== "denied") return;
        U.storage.setRaw(LOC_KEY, "");
        toast("The iPhone didn't allow location. Turn it on in Settings → Privacy & Security → Location Services → Safari Websites, then tap the location button again.");
      }
    });
    applySheet(null, false);
    renderAll();
    requestAnimationFrame(() => { applySheet(null, false); M.invalidate(); state.fitNext = true; drawMap(); });
    if (!state.example) locateStops(state.route.stops.concat(state.route.extras || [])).then(() => {});
    P.onSaveStatus = renderSave;
    P.initCloud({
      getBody: body,
      getLocalAt: () => state.savedAt,
      canAdopt: () => !state.reading && !(state.dialog && ["stop", "fail"].includes(state.dialog.type)),
      onRemote: (d, first) => {
        const hadRoute = !state.example;
        takeSettings(d.settings);
        if (d.route && Array.isArray(d.route.stops)) { state.route = d.route; state.example = false; state.route.stops.forEach(G.applyGrid); }
        else { state.route = cloneExample(); state.example = true; }
        state.savedAt = d.savedAt;
        saveLocal();
        state.sel = null; state.pending = null; state.fitNext = true;
        M.setBase(state.settings.tiles);
        renderAll();
        if (!state.example) locateStops(state.route.stops.concat(state.route.extras || []));
        if (!state.example) toast(first && !hadRoute ? "Restored your last route." : "Updated with your latest changes from another device.");
      }
    });
    $("locateBtn").hidden = !M.canLocate();
    // Left on last time: the arrow comes back on its own (the map shows your stops until you tap the button).
    if (M.canLocate() && U.storage.getRaw(LOC_KEY) === "1") M.track.start({ follow: false });
    P.onUpdateReady = () => toast("A new version is ready.", () => location.reload(), "Reload");
    P.registerSW();
    window.addEventListener("online", renderSave);
    window.addEventListener("offline", renderSave);
    if (hot && hot.dialog && ["import", "settings", "debug"].includes(hot.dialog)) { state.tab = hot.tab || "paste"; openDialog(hot.dialog); }
    // Kept across a new version's reload inside Claude: the open dialog and tab (the route itself is saved).
    if (window.claude && window.claude.hot && window.claude.hot.snapshot) window.claude.hot.snapshot(() => ({ dialog: state.dialog ? state.dialog.type : null, tab: state.tab }));
  }
  RP.app = { state, actions, renderAll, plan, routeText, finishRead, handleText, save, body };
  const hot = window.claude && window.claude.hot;
  if (hot && hot.ready) hot.ready(d => boot(d || {})); else boot((hot && hot.data) || {});
})();
