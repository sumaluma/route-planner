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

  function costOf(order, base, start0, settings, route) {
    const p = L.plan(base.concat(order), settings, route, start0);
    let late = 0, fin = 0;
    for (let i = base.length; i < p.length; i++) { late += p[i].late || 0; fin = p[i].depart; }
    return late * 100 + fin;
  }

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
    if (n <= 9) {
      let best = null, bestCost = Infinity;
      const used = new Array(n).fill(false), cur = [];
      const dfs = (clock, prev, late) => {
        if (late * 100 + (clock == null ? 0 : clock) >= bestCost) return;
        if (cur.length === n) { bestCost = late * 100 + clock; best = cur.slice(); return; }
        for (let i = 0; i < n; i++) {
          if (used[i]) continue;
          const st = rest[i];
          const arrive = clock == null ? start0 : clock + leg(prev, st);
          const other = L.otherDay(st, route);
          const ws = other ? null : st.start, we = other ? null : st.end;
          const begin = ws != null ? Math.max(arrive, ws) : arrive;
          const l = we != null && arrive > we ? arrive - we : 0;
          used[i] = true; cur.push(i);
          dfs(begin + L.serviceMin(st, settings), st, late + l);
          cur.pop(); used[i] = false;
        }
      };
      dfs(clock0, prev0, 0);
      return base.concat(best.map(i => rest[i]));
    }
    let order = rest.slice().sort((a, b) => (a.start ?? 9999) - (b.start ?? 9999));
    let cost = costOf(order, base, start0, settings, route), improved = true, rounds = 0;
    while (improved && rounds < 50) {
      improved = false; rounds++;
      for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
        if (i === j) continue;
        const t = order.slice();
        const x = t.splice(i, 1)[0];
        t.splice(j, 0, x);
        const c = costOf(t, base, start0, settings, route);
        if (c < cost - 0.01) { order = t; cost = c; improved = true; }
      }
    }
    return base.concat(order);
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
