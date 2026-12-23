/* Timing and ordering: when you'll get to each stop, and the order that keeps you on time.
   All functions take the route and settings in, so they can be tested on their own. */
(() => {
  const { U, G } = RP;
  const L = {};

  // A job whose day isn't the route's day: listed as a possible pickup, or added to today by choice.
  L.otherDay = (st, route) => !!(st && st.day && route && route.day && st.day !== route.day);
  L.serviceMin = (st, settings) => settings.perStop + settings.extraJob * Math.max(0, (st.jobs || []).length - 1);

  L.defaultStart = (stops, settings, route) => {
    if (settings.start != null) return settings.start;
    const first = stops.find(s => !s.done && !L.otherDay(s, route));
    if (first && first.start != null) return first.start;
    const starts = stops.filter(s => !L.otherDay(s, route)).map(s => s.start).filter(v => v != null);
    return starts.length ? Math.min(...starts) : 480;
  };

  // One entry per stop: arrive, begin (after waiting for the window), wait, late, depart, leg (drive minutes in).
  L.plan = (stops, settings, route, startOverride) => {
    const out = [];
    let clock = null, prev = null;
    const start0 = startOverride != null ? startOverride : L.defaultStart(stops, settings, route);
    for (const st of stops) {
      let leg = prev ? G.driveMin(prev, st) : 0;
      const legUnknown = !!prev && leg == null;
      if (leg == null) leg = G.UNKNOWN_LEG;
      const miles = prev ? G.driveMiles(prev, st) : 0;
      if (st.done && st.doneAt != null) {
        out.push({ done: true, leg, legUnknown, miles, depart: st.doneAt });
        clock = st.doneAt; prev = st;
        continue;
      }
      const arrive = clock == null ? start0 : clock + leg;
      const other = L.otherDay(st, route);
      const ws = other ? null : st.start, we = other ? null : st.end;
      const begin = ws != null ? Math.max(arrive, ws) : arrive;
      const wait = begin - arrive;
      const late = we != null && arrive > we ? arrive - we : 0;
      const depart = begin + L.serviceMin(st, settings);
      out.push({ done: !!st.done, arrive, begin, wait, late, depart, leg, legUnknown, miles });
      clock = depart; prev = st;
    }
    return out;
  };

  // Best order for the stops not yet done: fewest minutes late first, then the earliest finish.
  // Up to 9 stops: every order is tried. More: start by window, then keep any move that helps.
  L.optimizeOrder = (route, settings) => {
    const stops = route.stops;
    const base = stops.filter(s => s.done);
    const rest = stops.filter(s => !s.done);
    if (rest.length < 2) return null;
    const starts = rest.filter(s => !L.otherDay(s, route)).map(s => s.start).filter(v => v != null);
    const start0 = settings.start != null ? settings.start : (starts.length ? Math.min(...starts) : 480);
    let clock0 = null, prev0 = null;
    if (base.length) {
      const pb = L.plan(base, settings, route, start0);
      clock0 = pb[pb.length - 1].depart;
      prev0 = base[base.length - 1];
    }
    const n = rest.length;
    const D = new Map();
    const leg = (a, b) => {
      if (!a) return 0;
      const k = a.id + ">" + b.id;
      if (!D.has(k)) { const v = G.driveMin(a, b); D.set(k, v == null ? G.UNKNOWN_LEG : v); }
      return D.get(k);
    };
    const svc = rest.map(s => L.serviceMin(s, settings));
    const win = rest.map(s => (L.otherDay(s, route) ? [null, null] : [s.start, s.end]));
    // Minutes late * 100 + finish time: being on time comes first, then finishing early.
    const costIdx = idx => {
      let clock = clock0, prev = prev0, late = 0;
      for (const i of idx) {
        const arrive = clock == null ? start0 : clock + leg(prev, rest[i]);
        const [ws, we] = win[i];
        if (we != null && arrive > we) late += arrive - we;
        clock = (ws != null ? Math.max(arrive, ws) : arrive) + svc[i];
        prev = rest[i];
      }
      return late * 100 + clock;
    };
    const mine = rest.map((_, i) => i);
    if (n <= 9) {
      // Every order, cut short as soon as one can't beat the best so far. Starting from your own order
      // means a tie keeps it, and trying early windows first finds good orders quickly.
      let best = mine, bestCost = costIdx(mine);
      const tryOrder = mine.slice().sort((a, b) => (win[a][0] ?? 9999) - (win[b][0] ?? 9999));
      const used = new Array(n).fill(false), cur = [];
      // What's left can't take less than its time on site plus the shortest drive into each stop.
      const minIn = mine.map(i => Math.min(...mine.filter(j => j !== i).map(j => leg(rest[j], rest[i])).concat(prev0 ? [leg(prev0, rest[i])] : [])));
      let svcLeft = svc.reduce((a, b) => a + b, 0), legLeft = minIn.reduce((a, b) => a + b, 0);
      const dfs = (clock, prev, late) => {
        if (late * 100 + (clock == null ? start0 : clock + legLeft) + svcLeft >= bestCost) return;
        if (cur.length === n) { bestCost = late * 100 + clock; best = cur.slice(); return; }
        for (const i of tryOrder) {
          if (used[i]) continue;
          const st = rest[i];
          const arrive = clock == null ? start0 : clock + leg(prev, st);
          const [ws, we] = win[i];
          const begin = ws != null ? Math.max(arrive, ws) : arrive;
          used[i] = true; cur.push(i); svcLeft -= svc[i]; legLeft -= minIn[i];
          dfs(begin + svc[i], st, late + (we != null && arrive > we ? arrive - we : 0));
          svcLeft += svc[i]; legLeft += minIn[i]; cur.pop(); used[i] = false;
        }
      };
      dfs(clock0, prev0, 0);
      return base.concat(best.map(i => rest[i]));
    }
    // More stops: start from the better of your order and window order, then keep any single move that helps.
    const byWindow = mine.slice().sort((a, b) => (win[a][0] ?? 9999) - (win[b][0] ?? 9999));
    let order = costIdx(byWindow) < costIdx(mine) ? byWindow : mine;
    let cost = costIdx(order), improved = true, rounds = 0;
    while (improved && rounds < 50) {
      improved = false; rounds++;
      for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
        if (i === j) continue;
        const t = order.slice();
        const x = t.splice(i, 1)[0];
        t.splice(j, 0, x);
        const c = costIdx(t);
        if (c < cost - 0.01) { order = t; cost = c; improved = true; }
      }
    }
    return base.concat(order.map(i => rest[i]));
  };

  // Extra driving to fit a job into what's left of the route, and where it fits best.
  L.detourFor = (x, stops) => {
    if (!U.validLatLng(x.lat, x.lng)) return null;
    const legm = (a, b) => { const v = G.driveMin(a, b); return v == null ? G.UNKNOWN_LEG : v; };
    let lastDone = -1;
    stops.forEach((s, i) => { if (s.done) lastDone = i; });
    let best = null;
    for (let i = lastDone; i < stops.length; i++) {
      const a = i >= 0 ? stops[i] : null, b = stops[i + 1] || null;
      if ((!a && !b) || (a && !U.validLatLng(a.lat, a.lng)) || (b && !U.validLatLng(b.lat, b.lng))) continue;
      const add = Math.max(0, a && b ? legm(a, x) + legm(x, b) - legm(a, b) : a ? legm(a, x) : legm(x, b));
      const near = !a ? b : !b ? a : (legm(a, x) <= legm(x, b) ? a : b);
      if (!best || add < best.min) best = { min: add, near, at: i + 1 };
    }
    return best;
  };

  // Only a job whose Status is "Scheduled" can be done. "" means the status wasn't in what was read.
  L.isSched = v => /^scheduled\b/i.test(U.str(v));
  L.jobSched = j => { const v = U.str(j && j.status); return !v ? "unknown" : L.isSched(v) ? "yes" : "no"; };
  L.canPick = st => { const jobs = (st && st.jobs) || []; return !jobs.length || jobs.some(j => L.jobSched(j) !== "no"); };
  // ---------- Is the app sure about this job? ----------
  // Every doubt about a stop: { code, field, level, text, key }. level "bad" has to be fixed; "warn" can be
  // confirmed with Looks right. key holds the value the doubt is about, so a confirmation only covers that
  // value: change the address and its doubts come back. o.locating: still being looked up; o.far: the pin
  // is far from the rest of the route; o.all: include doubts already confirmed.
  const MISREAD = /[|{}\[\]<>@^~_=\\]|\?/;
  L.issues = (st, o = {}) => {
    const out = [];
    if (!st) return out;
    const add = (code, field, level, text, val) => out.push({ code, field, level, text, key: code + "|" + (val == null ? "" : String(val)) });
    // Customer
    const name = U.str(st.last);
    if (!name) add("name", "last", "bad", "No customer name.", "");
    else if (/\d/.test(name) || MISREAD.test(name) || name.length < 2) add("name-odd", "last", "warn", `The name "${name}" may be misread.`, name);
    // Time window
    const s = st.start, e = st.end, win = `${s}-${e}`;
    if (s == null && e == null) add("win-none", "window", "warn", "No time window.", win);
    else if (s == null || e == null) add("win-half", "window", "warn", `The window has no ${s == null ? "start" : "end"} time.`, win);
    else if (e <= s) add("win-order", "window", "bad", `The window ends (${U.fmt(e)}) before it starts (${U.fmt(s)}).`, win);
    else if (s < 6 * 60 || e > 21 * 60) add("win-odd", "window", "warn", `The window ${U.fmt(s)}–${U.fmt(e)} is outside normal hours. It may be misread.`, win);
    // Address
    const a = U.str(st.address);
    if (!a) add("addr-none", "address", "bad", "No address.", "");
    else {
      const parts = a.split(",").map(x => x.trim()).filter(Boolean);
      const zips = a.match(/\b\d{5}\b/g) || [], zip = zips[zips.length - 1] || "";
      if (!/^\d/.test(parts[0])) add("addr-house", "address", "bad", "The address has no house number.", a);
      else if (/^\d*[OoIlSB|]\d/.test(parts[0])) add("addr-num", "address", "warn", "The house number has a letter in it. It may be misread.", a);
      if (parts.length < 2 && !zip) add("addr-town", "address", "warn", "The address has no town or ZIP.", a);
      else if (zip && !/^3[234]\d{3}$/.test(zip)) add("addr-zip", "address", "warn", `ZIP ${zip} isn't a Florida ZIP. It may be misread.`, a);
      if (MISREAD.test(a)) add("addr-odd", "address", "warn", "The address has odd characters in it. It may be misread.", a);
      if (st.addressCut) add("addr-cut", "address", "warn", "The unit or apartment number was cut off. Check it in your job app.", a);
      if (st.checkAddr) add("addr-text", "address", "bad", "The address doesn't match the text you pasted.", a);
      // Where the pin landed
      if (!o.locating) {
        const placed = U.validLatLng(st.lat, st.lng), ll = placed ? `${a}@${st.lat},${st.lng}` : a;
        if (!placed) add("pin-none", "pin", "bad", "Not on the map. Fix the address, or place the pin yourself.", ll);
        else if (o.far) add("pin-far", "pin", "bad", "The pin is far from the rest of the route. The address may be wrong.", ll);
        else if (st.geo !== "manual") {
          if (st.geoWarn === "zip") add("pin-zip", "pin", "warn", `The street was found, but not in ZIP ${zip || "given"}. The pin may be on a street with the same name somewhere else.`, ll);
          else if (st.geoWarn === "town") add("pin-town", "pin", "warn", "The street was found, but not near the town in the address. The pin may be on a street with the same name somewhere else.", ll);
          else if (st.geoWarn === "street") add("pin-street", "pin", "warn", "The closest match is a street with a different type or direction (Ave/St, N/S). The pin may be on the wrong street.", ll);
          else if (st.geoWarn === "house") add("pin-house", "pin", "warn", "The house number isn't in the street data, so the pin may be a block or two off.", ll);
          else if (st.geo === "grid-lat") add("pin-rough", "pin", "warn", "The pin is only roughly placed.", ll);
          else if (st.geo === "est") add("pin-est", "pin", "warn", "The pin is an estimate, not an exact match.", ll);
        }
      }
    }
    // Phone
    const ph = U.str(st.mobile || st.phone);
    if (!ph) add("phone-none", "phone", "warn", "No phone number.", "");
    else {
      const main = ph.replace(/\s*(?:ext\.?|x|#)\s*\d+\s*$/i, "");
      const d = main.replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");
      if (d.length !== 10 || /[a-z]/i.test(main)) add("phone-bad", "phone", "bad", `The phone number ${ph} looks incomplete or misread.`, ph);
      if (st.checkPhone) add("phone-text", "phone", "warn", "The phone number doesn't match the text you pasted.", ph);
    }
    // Jobs
    const jobs = st.jobs || [];
    const kindless = jobs.filter(j => "kind" in j && !U.str(j.kind));   // jobs saved before Types were read have no "kind"
    if (kindless.length) add("job-kind", "kind", "warn", jobs.length > 1 ? `No Type (Install, Work Order…) for ${kindless.map(j => j.type || "a job").join(", ")}.` : "No Type (Install, Work Order…).", jobs.map(j => j.kind).join("+"));
    const types = jobs.map(j => U.str(j.type)).filter(t => t && t !== "Job");
    if (!types.length) add("job-type", "job", "warn", "The job (like Dishwasher) isn't known.", jobs.map(j => j.type).join("+"));
    const unread = jobs.filter(j => L.jobSched(j) === "unknown");
    if (unread.length) add("job-status", "status", "warn", jobs.length > 1 ? `Status wasn't read for ${unread.map(j => j.type || "a job").join(", ")}.` : "The job status wasn't read.", jobs.map(j => j.status).join("+"));
    const stores = jobs.map(j => U.str(j.store)).filter(Boolean);
    if (stores.some(v => !/^\d{2,6}$/.test(v))) add("job-store", "store", "warn", `Store number ${stores.find(v => !/^\d{2,6}$/.test(v))} may be misread.`, stores.join("+"));
    if (o.all) return out;
    const ok = new Set(st.ok || []);
    return out.filter(i => i.level === "bad" || !ok.has(i.key));
  };

  // A stop has a haul-away if any of its jobs does; "no" only when every job says no.
  L.haulOf = st => {
    const v = (st.jobs || []).map(j => j.haulaway);
    return v.includes(true) ? true : v.length && v.every(x => x === false) ? false : null;
  };
  // Which day a list is for when it holds several: today if it's there, otherwise the next one coming up.
  L.pickRouteDay = (days, fallback) => {
    const list = [...new Set(days.filter(Boolean))];
    if (!list.length) return U.cleanDay(fallback) || "";
    if (list.length === 1) return list[0];
    const today = new Date().getDay();
    let best = list[0], gapBest = 99;
    for (const d of list) {
      const gap = (U.WEEK.indexOf(d) - today + 7) % 7;
      if (gap < gapBest) { gapBest = gap; best = d; }
    }
    return best;
  };

  RP.L = L;
})();
