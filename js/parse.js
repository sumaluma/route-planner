/* Reading job lists.
   1. readText(): a parser that runs on the phone, for text copied from Quickbase or from screenshots (Live Text / OCR).
      It needs no internet and no Claude, and returns the same shape Claude does.
   2. jobFromFields(): turns one job's {label: value} pairs into a job. Shared with the database adapter.
   3. buildStops(): groups jobs into stops (same customer at the same address = one stop). */
(() => {
  const { U } = RP;
  const X = {};

  // ---------- Field labels as Quickbase shows them, with the other names they go by ----------
  const LABELS = [
    ["client", "client name|customer name|client|customer|name"],
    ["mobile", "mobile phone|mobile|cell phone|cell"],
    ["phone", "home phone|phone number|phone|home"],
    ["day", "day of week|day of the week|day"],
    ["window", "arrival windows?|time windows?|windows?|arrival time|time slot"],
    ["notes", "notes for the installer|notes to the installer|notes for installer|installer notes|install notes|notes"],
    ["address", "installation address|install address|service address|job address|address"],
    ["status", "job status|status"],
    ["store", "store #|store number|store no\\.?|store"],
    ["type", "job type|type"],
    ["haul", "haul[ -]?away\\??|haulaway\\??|haul off|remove old"],
    ["date", "installation date|install date|scheduled date|schedule date|date"],
    ["items", "project items?|items"]
  ];
  const LABEL_FULL = LABELS.map(([k, alt]) => [k, new RegExp(`^(?:${alt})\\s*[:#]?\\s*$`, "i")]);
  // Without a colon, only labels too specific to start an ordinary sentence count ("Client Name ANA RIVERA").
  const PREFIX_SAFE = [
    ["client", "client name|customer name"], ["mobile", "mobile phone|cell phone"], ["phone", "home phone"],
    ["day", "day of week|day of the week"], ["window", "arrival windows?|time windows?|windows"],
    ["notes", "notes for the installer|notes to the installer|notes for installer|installer notes"],
    ["address", "installation address|install address|service address"], ["store", "store #|store number"],
    ["status", "job status"], ["haul", "haul[ -]?away\\??"]
  ];
  const LABEL_PREFIX = PREFIX_SAFE.map(([k, alt]) => [k, new RegExp(`^(?:${alt})\\s*(?:-|\\s)\\s*(.+)$`, "i")]);
  // "Store # 740" keeps its "#" in the label; the value is what follows.
  const labelOf = line => { for (const [k, re] of LABEL_FULL) if (re.test(line)) return k; return null; };
  X.labelOf = labelOf;
  // A line made only of labels, as screenshots with two fields side by side read: "Type Status",
  // "Store # Client Name", "Home Phone Day Of Week". Returns the labels in order, or null.
  const LABEL_AT = LABELS.flatMap(([k, alt]) => alt.split("|").map(a => [k, a]))
    .sort((a, b) => b[1].length - a[1].length)
    .map(([k, a]) => [k, new RegExp(`^(?:${a})(?:\\s*[:#])?(?:\\s+|$)`, "i")]);
  function labelsOf(line) {
    const keys = [];
    let rest = line.trim();
    while (rest) {
      let hit = null;
      for (const [k, re] of LABEL_AT) { const m = rest.match(re); if (m) { hit = [k, m[0].length]; break; } }
      if (!hit) return null;
      keys.push(hit[0]);
      rest = rest.slice(hit[1]).trim();
    }
    return keys.length >= 2 ? keys : null;
  }
  // "Client Name: Ana Rivera"
  function colonOf(line) {
    const c = line.match(/^([^:]{2,30}):\s*(.+)$/);
    if (c) { const k = labelOf(c[1]); if (k) return [k, c[2].trim()]; }
    return null;
  }
  function inlineOf(line) {
    const c = colonOf(line);
    if (c) return c;
    for (const [k, re] of LABEL_PREFIX) { const m = line.match(re); if (m && m[1].trim()) return [k, m[1].trim()]; }
    // Label and value on one row, where the label is a common word: only when the value plainly fits it.
    for (const [k, re, ok] of LOOSE) { const m = line.match(re); if (m && ok(m[1].trim())) return [k, m[1].trim()]; }
    return null;
  }
  // "Status Scheduled", "Type Install", "Installation 600 2nd Ave NE" (the word "Address" wrapped to the next line).
  const LOOSE = [
    ["status", /^(?:job\s+)?status\s*[-:]?\s+(.+)$/i, v => RX.status.test(v)],
    ["type", /^(?:job\s+)?type\s*[-:]?\s+(.+)$/i, v => /^[a-z][a-z -]{1,20}$/i.test(v) && v.split(/\s+/).length <= 2],
    ["address", /^(?:installation|install|service|job)\s+(\d.+)$/i, v => RX.address.test(v)],
    ["store", /^store\s*(?:#|no\.?|number)?\s*[-:]?\s*(\d{2,5})$/i, () => true],
    ["day", /^day\s*[-:]?\s+(.+)$/i, v => RX.day.test(v)],
    ["phone", /^phone\s*[-:]?\s+(.+)$/i, v => RX.phone.test(v) && v.replace(RX.phone, "").trim().length < 6],
    ["window", /^(?:window|arrival)\s*[-:]?\s+(.+)$/i, v => RX.window.test(v) && v.length < 30]
  ];

  // ---------- What a value looks like ----------
  const RX = {
    phone: /(?:\+?1[\s.-]*)?\(?\d{3}\)?[\s.-]*\d{3}[\s.-]*\d{4}(?:\s*(?:x|ext\.?)\s*\d+)?/i,
    window: /(\d{1,2}(?::\d{2})?\s*(?:[ap]\.?m?\.?)?)\s*(?:-|–|—|to)\s*(\d{1,2}(?::\d{2})?\s*(?:[ap]\.?m?\.?)?)/i,
    day: /^(monday|tuesday|wednesday|thursday|friday|saturday|sunday)$/i,
    address: /^\d+[a-z]?\s+(?:[nsew]\.?\s+)?[a-z0-9]/i,
    heading: /^[A-Z][A-Z0-9]{1,7}\s*[-–]\s*[A-Z0-9][A-Z0-9 &\/.,'()-]{1,40}$/,
    projects: /\b(\d{1,3})\s+projects?\b/i,
    status: /^(scheduled|completed|complete|left message|pending|cancell?ed|on hold|rescheduled|in progress|not scheduled|unscheduled|needs scheduling|confirmed|tentative|no answer|waiting.*|awaiting.*)$/i,
    cityLine: /^[a-z .'-]{3,40}(?:,?\s*(?:fl|florida))?(?:,?\s*\d{5})?\s*(?:\.{2,}|…)?$/i
  };
  const VALID = {
    phone: v => RX.phone.test(v),
    mobile: v => RX.phone.test(v),
    window: v => RX.window.test(v),
    day: v => !!U.cleanDay(v) && v.length < 20,
    address: v => RX.address.test(v),
    store: v => /^[a-z]?\d{1,6}[a-z]?$/i.test(v.replace(/^#\s*/, "")),
    client: v => /[a-z]/i.test(v) && !/\d{3}/.test(v) && v.length <= 60,
    status: v => v.length <= 40 && !RX.phone.test(v),
    type: v => v.length <= 40,
    notes: () => true,
    haul: v => U.haulVal(v) !== null || /haul|remove/i.test(v),
    date: v => /\d/.test(v),
    items: () => true
  };

  // "8AM-12PM", "8:00 AM - 12:00 PM", "8-12", "1-5pm" -> [start, end] minutes
  X.parseWindow = v => {
    const m = U.str(v).match(RX.window);
    if (!m) return [null, null];
    const ap = t => { const x = t.toLowerCase().match(/([ap])/); return x ? x[1] : ""; };
    const hr = t => +t.match(/\d{1,2}/)[0];
    let a = m[1].trim(), b = m[2].trim();
    let pa = ap(a), pb = ap(b);
    const ha = hr(a), hb = hr(b);
    if (!pa && !pb) { pa = ha >= 7 && ha <= 11 ? "a" : "p"; pb = hb >= 7 && hb <= 11 && hb > ha ? "a" : "p"; }
    else if (!pa) pa = pb === "a" ? "a" : (ha === 12 || ha < (hb % 12 || 12) && hb !== 12 ? "p" : "a");
    else if (!pb) pb = pa === "p" ? "p" : (hb === 12 || hb < ha ? "p" : "a");
    const norm = (t, p) => t.replace(/\s*[ap]\.?m?\.?\s*$/i, "") + p + "m";
    return [U.parseTime(norm(a, pa)), U.parseTime(norm(b, pb))];
  };

  // ---------- Job type from the card heading ----------
  // The card's Type field: what kind of visit it is ("Install", "Work Order"), shown on every stop.
  X.jobKind = v => {
    const t = U.str(v).replace(/\s+/g, " ");
    if (!t || /^(type|status|store|n\/?a)$/i.test(t)) return "";
    return t.toLowerCase().replace(/(^|[\s/-])([a-z])/g, (m, a, c) => a + c.toUpperCase());
  };
  // The appliance or trade, from the card heading ("APPL - DISHWASHERS" -> Dishwasher). The Type field is
  // only used when there's no heading and it isn't a kind of visit.
  const KIND_WORDS = /^(install(ation)?|re-?install|work\s*order|service( call)?|repair|warranty|return( trip)?|recall|call\s*back|measure|delivery|pick\s*up|removal|inspection)$/i;
  X.jobType = (heading, typeField) => {
    const h = U.str(heading).toUpperCase();
    const map = [
      [/DISH\s*WASH/, "Dishwasher"], [/ELEC\w*\s*COOK|ELECTRIC\s*RANGE/, "Elec Cooking"], [/GAS\s*COOK|GAS\s*RANGE/, "Gas Cooking"],
      [/PLUMB/, "Plumbing"], [/MICRO/, "Microwave"], [/REFRIG|FRIDGE/, "Refrigerator"], [/WASHER.*DRYER|LAUNDRY/, "Laundry"],
      [/DRYER/, "Dryer"], [/WASH(ER|ING)/, "Washer"], [/HOOD|VENT/, "Vent Hood"], [/WATER\s*HEAT/, "Water Heater"],
      [/DISPOSAL/, "Disposal"], [/ICE\s*MAKER/, "Ice Maker"], [/FAUCET/, "Faucet"], [/TOILET/, "Toilet"], [/COOKTOP/, "Cooktop"], [/OVEN/, "Wall Oven"]
    ];
    for (const [re, name] of map) if (re.test(h)) return name;
    const tail = h.includes("-") ? h.split(/\s*[-–]\s*/).slice(1).join(" ") : h;
    const words = U.nameCase(tail).split(/\s+/).filter(Boolean).slice(0, 3).join(" ");
    return words || (KIND_WORDS.test(U.str(typeField)) ? "" : U.str(typeField)) || "Job";
  };

  // ---------- Town names for finishing a cut-off city ("SAINT P..." -> St. Petersburg) ----------
  const CITIES = ["St. Petersburg", "Pinellas Park", "Largo", "Seminole", "Clearwater", "Dunedin", "Palm Harbor", "Tarpon Springs",
    "Safety Harbor", "Oldsmar", "Gulfport", "St Pete Beach", "Treasure Island", "Madeira Beach", "Redington Shores", "Redington Beach",
    "Indian Rocks Beach", "Indian Shores", "Belleair", "Belleair Bluffs", "Belleair Beach", "Kenneth City", "South Pasadena", "Tierra Verde",
    "Tampa", "Brandon", "Riverview", "Valrico", "Lutz", "Land O' Lakes", "Wesley Chapel", "Odessa", "Apollo Beach", "Ruskin",
    "Sun City Center", "Plant City", "Seffner", "Temple Terrace", "Thonotosassa", "Gibsonton", "New Port Richey", "Port Richey",
    "Holiday", "Hudson", "Trinity", "Zephyrhills", "Dade City", "Spring Hill", "Brooksville", "Bradenton", "Palmetto", "Ellenton",
    "Parrish", "Lakewood Ranch", "Sarasota", "Venice", "Osprey", "Nokomis", "North Port", "Lakeland", "Winter Haven", "Orlando"];
  X.finishCity = cut => {
    const raw = U.str(cut).replace(/\.{2,}|…/g, "").trim();
    if (raw.length < 3) return null;
    const key = s => s.toLowerCase().replace(/\./g, "").replace(/\bsaint\b/g, "st").replace(/\s+/g, " ").trim();
    const k = key(raw);
    const hits = CITIES.filter(c => key(c).startsWith(k));
    if (hits.length === 1) return hits[0];
    // "SAINT P..." is St. Petersburg: the big city wins a tie with a beach town that shares its start.
    return hits.find(c => ["St. Petersburg", "Tampa", "Clearwater", "Largo"].includes(c)) || null;
  };
  // Address as written, title-cased; a cut-off city is finished only when certain.
  X.cleanAddress = (raw, cityLine) => {
    let s = U.str(raw).replace(/\s+/g, " ");
    if (cityLine) s += ", " + U.str(cityLine);
    let parts = s.split(",").map(p => U.addressCase(p.trim())).filter(Boolean);
    let addressCut = false;
    const street = parts[0] || "";
    if (/\.{2,}|…/.test(street)) {
      addressCut = true;
      parts[0] = street.replace(/\s*(\.{2,}|…)\s*$/, "").replace(/\s+(apt|unit|ste|suite|bldg|lot|#)\.?\s*[a-z0-9-]{0,1}$/i, "").trim();
    }
    for (let i = 1; i < parts.length; i++) {
      if (/\.{2,}|…/.test(parts[i])) {
        const done = X.finishCity(parts[i]);
        parts[i] = done || parts[i].replace(/\s*(\.{2,}|…)\s*$/, "").trim();
        parts = parts.slice(0, i + 1);
        break;
      }
    }
    if (parts.length >= 2 && !parts.some(p => /\b(fl|florida)\b/i.test(p))) {
      const last = parts[parts.length - 1];
      const zip = last.match(/\b(\d{5})$/);
      if (zip) parts[parts.length - 1] = last.replace(/\s*\d{5}$/, "") + ", FL " + zip[1];
      else parts.push("FL");
    }
    let out = parts.join(", ").replace(/,\s*FL,\s*(\d{5})/i, ", FL $1");
    out = out.replace(/\b(Saint|St)\.? Petersburg\b/i, "St. Petersburg");
    return { address: out, addressCut };
  };

  // ---------- One job's fields -> job (same shape as Claude's answer) ----------
  X.jobFromFields = (f, heading) => {
    const g = k => U.str(f[k]);
    const client = U.nameCase(g("client"));
    const [ws, we] = X.parseWindow(g("window"));
    let notes = g("notes"), notesCut = false;
    if (/(\.{3,}|…)$/.test(notes)) { notesCut = true; notes = notes.replace(/\s*(\.{3,}|…)$/, ""); }
    let haul = U.haulVal(g("haul"));
    const blob = [g("haul"), g("items"), f._extra || ""].join(" \n ");
    if (haul === null && /haul(?:ed|ing)?[\s-]*(away|off)|\bremoval\b|remove\s+(old|existing)/i.test(blob)) haul = !/\bno\s+haul/i.test(blob);
    if (haul === null && /haul(?:ed|ing)?[\s-]*(away|off)/i.test(notes)) haul = !/\b(no|not|don'?t)\s+(need\s+)?(to\s+be\s+)?haul/i.test(notes);
    const addr = g("address") ? X.cleanAddress(g("address")) : { address: "", addressCut: false };
    const st = g("status");
    return {
      client,
      last_name: U.nameCase(U.lastFrom(client)),
      job: X.jobType(heading, g("type")),
      type: X.jobKind(g("type")),
      status: st ? st.replace(/\s+/g, " ") : "",
      day: U.cleanDay(g("day")),
      store: g("store").replace(/^#\s*/, ""),
      window_start: ws != null ? U.fmt(ws) : "",
      window_end: we != null ? U.fmt(we) : "",
      phone: g("phone"),
      mobile: g("mobile"),
      address: addr.address,
      address_cut: addr.addressCut,
      notes,
      notes_cut: notesCut,
      haulaway: haul,
      lat: null, lng: null
    };
  };

  // ---------- Splitting pasted text into jobs and pairing labels with values ----------
  function cleanLines(text) {
    return String(text).replace(/\r/g, "").split("\n")
      .map(l => l.replace(/[\u200b\u00a0\t]+/g, " ").replace(/\s+/g, " ").trim())
      .filter(l => l && !/^[•·|>]+$/.test(l));
  }
  // Icons around a heading come through as stray characters: "+ APPL - DISHWASHERS >".
  function headingOf(line) {
    const t = line.replace(/^[^A-Za-z0-9]+/, "").replace(/[^A-Za-z0-9).]+$/, "");
    return RX.heading.test(t) && !RX.projects.test(t) ? t : null;
  }
  // What a line is, for telling where one job ends: a label (with or without its value) or a kind of value.
  function tokenOf(line) {
    if (headingOf(line) || (RX.projects.test(line) && line.length < 20)) return null;
    const ls = labelsOf(line);
    if (ls) return { label: ls[0], all: ls, bare: true };
    const k = labelOf(line);
    if (k) return { label: k, all: [k], bare: true };
    const inl = inlineOf(line);
    if (inl) return { label: inl[0], all: [inl[0]], bare: false };
    let v = guessKind(line);
    if (v === "store" && !/^#?\s*\d{2,4}$/.test(line)) v = "";   // a lone ZIP code isn't a store number
    return v ? { value: v } : null;
  }
  // Fields a job has only once. Phones can come twice (home and mobile) and notes run over several lines.
  const ONCE = new Set(["client", "address", "day", "window", "store", "status", "type", "date", "haul"]);
  const ONCE_VALUES = new Set(["address", "day", "window", "store", "status", "type"]);
  const contLine = l => /,|\b\d{5}\b/.test(l) && !RX.phone.test(l);   // second line of an address
  // Cards whose heading didn't come through: a new job starts when a field it has only once comes round again.
  // Uses the labels when the text has them, else the values (when OCR dropped faint labels).
  function splitByRepeats(block) {
    const lines = block.lines;
    if (lines.some(l => /project\s*items?/i.test(l))) return [block];   // a job's detail page
    const toks = lines.map(tokenOf);
    const useLabels = toks.filter(t => t && t.label).length >= 3;
    const keysOf = t => !t ? [] : useLabels ? (t.all || []).filter(k => ONCE.has(k)) : (t.value && ONCE_VALUES.has(t.value) ? [t.value] : []);
    const anchor = t => !!t && (useLabels ? !!t.label : !!t.value);
    const out = [];
    let seg = { heading: block.heading, lines: [], toks: [] }, seen = new Set(), prev = null;
    for (let i = 0; i < lines.length; i++) {
      const t = toks[i];
      let keys = keysOf(t);
      // "Installation 600 2nd Ave NE" then "Address" on its own line: still the same field.
      if (t && t.bare && prev && prev.label && !prev.bare && keys.length === 1 && keys[0] === prev.label) keys = [];
      if (keys.some(k => seen.has(k)) && seg.lines.length) {
        // Keep the last field (and its value, and an address's second line) with this job; the rest starts the next.
        let L = -1;
        for (let j = seg.toks.length - 1; j >= 0; j--) if (anchor(seg.toks[j])) { L = j; break; }
        let keep = L + 1;
        if (L >= 0 && useLabels && seg.toks[L].bare && keep < seg.lines.length && !anchor(seg.toks[keep])) keep++;
        if (keep < seg.lines.length && contLine(seg.lines[keep]) && !anchor(seg.toks[keep])) keep++;
        const moved = { lines: seg.lines.splice(keep), toks: seg.toks.splice(keep) };
        out.push(seg);
        seg = { heading: "", lines: moved.lines, toks: moved.toks };
        seen = new Set();
      }
      keys.forEach(k => seen.add(k));
      seg.lines.push(lines[i]); seg.toks.push(t);
      prev = t;
    }
    out.push(seg);
    return out.filter(s => s.lines.length).map(s => ({ heading: s.heading, lines: s.lines }));
  }
  function splitBlocks(lines) {
    const blocks = [];
    let cur = null;
    const start = heading => { cur = { heading, lines: [] }; blocks.push(cur); };
    for (const line of lines) {
      const h = headingOf(line);
      if (h) { start(h); continue; }
      if (!cur) start("");
      cur.lines.push(line);
    }
    return blocks.flatMap(splitByRepeats);
  }
  function guessKind(v) {
    if (RX.day.test(v)) return "day";
    if (RX.window.test(v) && v.length < 30 && !/\d{3}/.test(v.replace(/:\d{2}/g, ""))) return "window";
    if (RX.phone.test(v) && v.replace(RX.phone, "").trim().length < 6) return "phone";
    if (RX.address.test(v) && /[a-z]{2}/i.test(v)) return "address";
    if (RX.status.test(v)) return "status";
    if (KIND_WORDS.test(v)) return "type";
    if (/^#?\s*\d{2,5}$/.test(v)) return "store";
    return "";
  }
  // How well a piece of text fits a field: 2 plainly, 1 possibly, 0 not.
  function fits(k, v) {
    const g = guessKind(v);
    if (k === "client") return !/\d/.test(v) && !g && /^[a-z][a-z.' -]+$/i.test(v) && v.split(/\s+/).length <= 5 ? 2 : 0;
    if (k === "type") return g === "type" ? 2 : !/\d/.test(v) && !g && v.split(/\s+/).length <= 2 ? 1 : 0;
    if (k === "phone" || k === "mobile") return g === "phone" ? 2 : 0;
    if (g === k) return 2;
    return !g && VALID[k] && VALID[k](v) ? 1 : 0;
  }
  // "740 ANA RIVERA" under "Store # Client Name" -> [["store","740"],["client","ANA RIVERA"]]
  function splitValues(line, keys) {
    if (keys.length < 2 || keys.length > 3) return null;
    const words = line.split(" ");
    let best = null;
    const walk = (i, ki, acc, score) => {
      if (ki === keys.length - 1) {
        const v = words.slice(i).join(" "), s = v ? fits(keys[ki], v) : 0;
        if (s && (!best || score + s > best.score)) best = { score: score + s, parts: [...acc, [keys[ki], v]] };
        return;
      }
      for (let j = i + 1; j <= words.length - (keys.length - 1 - ki); j++) {
        const v = words.slice(i, j).join(" "), s = fits(keys[ki], v);
        if (s) walk(j, ki + 1, [...acc, [keys[ki], v]], score + s);
      }
    };
    walk(0, 0, [], 0);
    return best && best.parts;
  }
  function parseBlock(block) {
    const f = {}, pending = [], orphans = [];
    let last = null, multi = null;
    const put = (k, v) => {
      if (k === "phone" && f.phone && !f.mobile && /cell|mobile/i.test(v)) k = "mobile";
      if (f[k] && k !== "notes" && k !== "items") { if (U.str(v).length > U.str(f[k]).length && VALID[k](v)) f[k] = v; return; }
      f[k] = f[k] && (k === "notes" || k === "items") ? f[k] + " " + v : v;
      last = k;
    };
    for (const line of block.lines) {
      if (RX.projects.test(line) && line.length < 20) continue;   // "8 PROJECTS"
      const ls = labelsOf(line);
      if (ls) { pending.push(...ls); multi = ls; last = null; continue; }
      const k = labelOf(line);
      if (k) { pending.push(k); multi = null; last = null; continue; }
      if (multi) {
        const parts = splitValues(line, multi);
        multi = null;
        if (parts) { for (const [pk, pv] of parts) { const pi = pending.indexOf(pk); if (pi >= 0) pending.splice(pi, 1); put(pk, pv); } continue; }
      }
      const col = colonOf(line);
      if (col && VALID[col[0]](col[1])) { put(col[0], col[1]); continue; }
      // A value. Give it to a label still waiting: first one it plainly belongs to, else the oldest it fits.
      if (pending.length) {
        const kind = guessKind(line);
        let idx = kind ? pending.indexOf(kind === "phone" && !pending.includes("phone") ? "mobile" : kind) : -1;
        if (idx < 0) idx = pending.findIndex(p => VALID[p](line) && !(p === "notes" && kind && pending.includes(kind)));
        if (idx >= 0) { const key = pending.splice(idx, 1)[0]; put(key, line); continue; }
      }
      const inl = inlineOf(line);
      if (inl && VALID[inl[0]](inl[1])) { put(inl[0], inl[1]); continue; }
      // A second line of the address (the city) or of the notes.
      if (last === "address" && !/,.*,/.test(f.address) && RX.cityLine.test(line) && !RX.day.test(line) && !RX.status.test(line)) { f.address += ", " + line; continue; }
      if ((last === "notes" || last === "items") && !guessKind(line) && !RX.heading.test(line)) { f[last] += " " + line; continue; }
      orphans.push(line);
    }
    // Values with no label: place them by what they look like.
    const rest = [];
    for (const v of orphans) {
      const k = guessKind(v);
      if (k === "phone") { if (!f.phone) f.phone = v; else if (!f.mobile && U.phoneParts(v).d !== U.phoneParts(f.phone).d) f.mobile = v; continue; }
      if (k && !f[k]) { f[k] = v; continue; }
      rest.push(v);
    }
    // A customer name is often a lone all-caps line with no label.
    if (!f.client) {
      const nm = rest.find(v => /^[A-Z][A-Z.'-]+(?:\s+[A-Z][A-Z.'-]*){1,3}$/.test(v) && !RX.heading.test(v) && !/\b(PROJECTS?|SCHEDULED|STATUS)\b/.test(v));
      if (nm) { f.client = nm; rest.splice(rest.indexOf(nm), 1); }
    }
    f._extra = rest.join(" \n ") + " \n " + block.lines.join(" \n ");
    return f;
  }

  // Full read of pasted text: {day, project_count, kind, jobs, warnings}
  X.readText = text => {
    const lines = cleanLines(text);
    const counts = lines.map(l => (l.match(RX.projects) || [])[1]).filter(Boolean).map(Number);
    const blocks = splitBlocks(lines);
    const jobs = [], warnings = [];
    const seen = new Map();
    for (const b of blocks) {
      const f = parseBlock(b);
      if (!f.client && !f.address) continue;
      const j = X.jobFromFields(f, b.heading);
      if (!j.client && !j.address) continue;
      // Overlapping screenshots repeat a job: keep one, with the fuller details.
      let key = `${U.normAddr(j.address)}|${j.last_name.toLowerCase()}|${j.job.toLowerCase()}`;
      // An Install and a Work Order for the same customer and appliance are two jobs, not a repeat.
      const twin = seen.get(key);
      if (twin && twin.type && j.type && twin.type.toLowerCase() !== j.type.toLowerCase()) key += "|" + j.type.toLowerCase();
      // (A piece with no name left over at the same address is part of that job too.)
      const sameCustomer = p => U.normAddr(p.address) === U.normAddr(j.address) && (!j.last_name || p.last_name.toLowerCase() === j.last_name.toLowerCase());
      const partOf = !b.heading && j.address ? jobs.find(sameCustomer) : null;
      if (seen.has(key) || partOf) {
        const prev = seen.get(key) || partOf;
        for (const [k, v] of Object.entries(j)) if (v && (!prev[k] || String(v).length > String(prev[k]).length)) prev[k] = v;
        continue;
      }
      seen.set(key, j);
      jobs.push(j);
    }
    jobs.forEach((j, i) => {
      const who = j.last_name || `Job ${i + 1}`;
      if (!j.address) warnings.push(`${who}: no address found`);
      if (!j.window_start) warnings.push(`${who}: no arrival window found`);
      if (!j.phone && !j.mobile) warnings.push(`${who}: no phone number found`);
    });
    const days = [...new Set(jobs.map(j => j.day).filter(Boolean))];
    const details = /project\s*items?/i.test(text) && !counts.length && jobs.length <= 3;
    return { day: days.length === 1 ? days[0] : "", project_count: counts.length ? Math.max(...counts) : null, kind: details ? "details" : "list", jobs, warnings, parser: "local" };
  };

  // ---------- Jobs -> stops ----------
  X.buildStops = data => {
    const jobs = Array.isArray(data) ? data : (data && Array.isArray(data.jobs) ? data.jobs : []);
    const groups = [], byKey = new Map();
    let jobCount = 0;
    for (const j of jobs) {
      if (!j || typeof j !== "object") continue;
      const address = U.str(j.address), client = U.str(j.client);
      if (!address && !client) continue;
      jobCount++;
      const last = U.str(j.last_name) || U.lastFrom(client) || "Customer";
      const day = U.cleanDay(j.day);
      const key = (U.normAddr(address) || "no-address") + "|" + last.toLowerCase() + "|" + day;
      const job = { type: U.str(j.job) || "Job", kind: X.jobKind(j.type), status: U.str(j.status), store: U.str(j.store), notes: U.str(j.notes), notesCut: !!j.notes_cut, haulaway: U.haulVal(j.haulaway) };
      const start = U.parseTime(j.window_start), end = U.parseTime(j.window_end);
      let g = byKey.get(key);
      if (!g) {
        const lat = U.num(j.lat), lng = U.num(j.lng);
        const ok = U.validLatLng(lat, lng);
        g = {
          id: U.mkId(), last, client, start, end, address, day,
          addressCut: !!j.address_cut, phone: U.str(j.phone), mobile: U.str(j.mobile),
          lat: ok ? lat : null, lng: ok ? lng : null, geo: ok ? "est" : null,
          jobs: [], done: false, doneAt: null
        };
        RP.G.applyGrid(g);
        byKey.set(key, g); groups.push(g);
      } else {
        if (start != null && (g.start == null || start < g.start)) g.start = start;
        if (end != null && (g.end == null || end > g.end)) g.end = end;
        if (!g.mobile && U.str(j.mobile)) g.mobile = U.str(j.mobile);
        if (!g.phone && U.str(j.phone)) g.phone = U.str(j.phone);
        g.addressCut = g.addressCut || !!j.address_cut;
      }
      g.jobs.push(job);
    }
    groups.sort((a, b) => (a.start ?? 9999) - (b.start ?? 9999) || (a.end ?? 9999) - (b.end ?? 9999));
    return { stops: groups, jobCount };
  };

  // Checks an answer against the pasted text itself, so a misread address or phone is flagged.
  X.verifyAgainstText = (stops, text) => {
    const norm = s => " " + String(s).toLowerCase().replace(/[^a-z0-9]+/g, " ").trim() + " ";
    const T = norm(text);
    const phones = new Set((String(text).match(/\(?\d{3}\)?[\s.-]*\d{3}[\s.-]*\d{4}/g) || []).map(p => p.replace(/\D/g, "")));
    for (const st of stops) {
      const toks = norm(U.str(st.address).split(",")[0]).trim().split(" ");
      st.checkAddr = toks.length >= 2 && /^\d+$/.test(toks[0]) && !T.includes(` ${toks[0]} ${toks[1]} `);
      const pd = U.phoneParts(st.mobile || st.phone).d.slice(-10);
      st.checkPhone = pd.length === 10 && phones.size > 0 && !phones.has(pd);
    }
  };
  // The job app shows "8 PROJECTS" above the list; that number catches a job that didn't get read.
  X.expectedCount = (data, text) => {
    let n = U.num(data && data.project_count);
    if (text) {
      const found = [...String(text).matchAll(/\b(\d{1,3})\s+projects?\b/gi)].map(m => +m[1]);
      if (found.length) n = Math.max(...found);
    }
    return n && n > 0 && n < 200 ? Math.round(n) : null;
  };

  // ---------- Prompts for Claude (used inside Claude) ----------
  X.JOB_FIELDS = `For every job, in the order shown, return:
- "client": the customer's name, capitalized normally (e.g. "VIRGINIA MCCARTHY" becomes "Virginia McCarthy")
- "last_name": the customer's last name, capitalized normally, without suffixes (e.g. "Lee A Crouch Jr" becomes "Crouch")
- "job": a short job type ("Dishwasher" for APPL - DISHWASHERS, "Elec Cooking" for APPL - ELEC COOKING, "Plumbing" for PLUMB - GENERAL; otherwise a 1-3 word version of the card heading)
- "type": the job's Type exactly as written on its card (for example "Install" or "Work Order"); "" if it isn't shown. Never guess it.
- "status": the Status exactly as written on this job (e.g. "Scheduled", "Completed", "Left Message", "Pending"); "" if it isn't shown. Never guess it.
- "day": the Day Of Week shown on this job, such as "Monday"; "" if it isn't shown
- "store": the store number as text
- "window_start" and "window_end": the arrival window, e.g. "9am" and "12pm"
- "phone": the home phone as shown, including any extension; "" if none
- "mobile": the mobile phone as shown; "" if none
- "address": the installation address. Copy the house number and street name exactly as written, character for character; never change, correct or guess any number or street name. The app cuts long addresses off with "...". You may finish a cut-off city name when the visible start of it makes it certain (for example "SAINT P..." is St. Petersburg), then add ", FL". Do not add a ZIP code unless one is written. Never make up unit, apartment, building or lot numbers.
- "address_cut": true if a unit, apartment, building or lot number was cut off; false if only the city was cut off
- "notes": the installer notes exactly as visible; "" if none
- "notes_cut": true if the notes were cut off
- "haulaway": true if the job includes hauling away the customer's old appliance (a haul-away field that is checked or "Yes", a project item such as a haul-away or removal line, or notes saying the old unit is to be hauled away); false if a haul-away field is shown as unchecked or "No"; null if the text doesn't say
- "lat" and "lng": your best estimate of the address's coordinates in decimal degrees with 4 decimal places, or null if you cannot place it

Also return "day": the day of the week the jobs are for, if it is shown; "project_count": the number in the "N PROJECTS" heading at the top of the list, or null if it isn't shown; and "kind": "list" if this is a list of jobs (several job cards, or an "N PROJECTS" heading), or "details" if it is the detail page of one or more single jobs (for example with their project items).

Reply with only JSON in this shape:
{"day": "Tuesday", "project_count": 8, "kind": "list", "jobs": [{"client": "", "last_name": "", "job": "", "type": "", "status": "", "store": "", "window_start": "", "window_end": "", "phone": "", "mobile": "", "address": "", "address_cut": false, "notes": "", "notes_cut": false, "haulaway": null, "lat": 27.7, "lng": -82.6}]}`;
  X.EXTRACT_PROMPT = `These images are screenshots of one installer's job list from a field-service app. Each card is one job. Screenshots can overlap, so a card may appear in two images: list each job once. Two cards with the same customer but different job types, or a different Type (such as an Install and a Work Order), are separate jobs, so keep both. Read every card, including ones only partly visible at the top or bottom of a screenshot.

${X.JOB_FIELDS}`;
  X.TEXT_PROMPT = text => `Below is text from one installer's field-service app (Quickbase): either the job list, or the detail page of one or more single jobs including their project items, or both. It was copied either straight from the app or from screenshots with iPhone Live Text, so labels and their values may be out of order or split across lines, and where screenshots overlapped the same job may appear twice: list each job once. Each job starts with a heading such as "APPL - DISHWASHERS" and has fields such as Type, Status, Store #, Client Name, Home Phone, Mobile Phone, Day Of Week, Windows, Notes For The Installer and Installation Address. Two jobs with the same customer but different job types, or a different Type (such as an Install and a Work Order), are separate jobs, so keep both.

${X.JOB_FIELDS}

The job list text:
<<<
${text}
>>>`;

  RP.X = X;
})();
