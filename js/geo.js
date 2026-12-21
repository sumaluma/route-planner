/* Placing addresses on the map and estimating drive times.
   Order of trust: U.S. Census street data (bundled, works offline) > Pinellas grid formula > web lookup or Claude estimate. */
(() => {
  const { U } = RP;
  const G = {};

  // ---------- Drive time ----------
  // Straight-line distance x 1.3 road factor at 45 km/h. Rough on purpose; live times come from the maps app.
  G.UNKNOWN_LEG = 15;
  G.km = (a, b) => {
    const rad = d => d * Math.PI / 180;
    const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
    return 2 * 6371 * Math.asin(Math.sqrt(h));
  };
  G.driveMin = (a, b) => {
    if (!a || !b || !U.validLatLng(a.lat, a.lng) || !U.validLatLng(b.lat, b.lng)) return null;
    return Math.max(3, Math.round(G.km(a, b) * 1.3 / 45 * 60));
  };
  G.driveMiles = (a, b) => {
    if (!a || !b || !U.validLatLng(a.lat, a.lng) || !U.validLatLng(b.lat, b.lng)) return null;
    return G.km(a, b) * 1.3 * 0.621371;
  };

  // ---------- Pinellas County numbered grid ----------
  // Avenues run east-west, streets north-south, numbered out from Central Ave and the downtown baseline.
  // Calibrated against real map lookups; typical error under 100 m. Beach towns and Clearwater-area cities use their own numbering.
  const GRID = {
    latN: { k: [0, 10, 20, 35, 50, 65, 80, 100, 125, 160], v: [27.771733, 27.78162, 27.790558, 27.803524, 27.818244, 27.831055, 27.846082, 27.862943, 27.885792, 27.908642] },
    latS: { k: [0, 10, 20, 30, 60, 90], v: [27.770797, 27.760342, 27.750824, 27.740284, 27.713962, 27.687641] },
    lngW: { k: [0, 10, 20, 35, 50, 65, 80, 100, 125, 160], v: [-82.632159, -82.64893, -82.659788, -82.682535, -82.699613, -82.727145, -82.750791, -82.77718, -82.813202, -82.854237] },
    lngE: { k: [0, 100], v: [-82.632159, -82.500069] }
  };
  const GRID_CITIES = /\b((st\.?|saint)\s*petersburg|pinellas park|kenneth city|gulfport|seminole|largo|lealman|bay pines)\b/i;
  const NOT_GRID = /\b((st\.?|saint)\s*pete beach|treasure island|madeira beach|redington|indian rocks|indian shores|belleair|clearwater|dunedin|tarpon springs|oldsmar|safety harbor|palm harbor|tierra verde|tampa)\b/i;
  function interp(g, x) {
    let j = 0;
    while (j < g.k.length - 2 && x > g.k[j + 1]) j++;
    const t = (x - g.k[j]) / (g.k[j + 1] - g.k[j]);
    return g.v[j] + t * (g.v[j + 1] - g.v[j]);
  }
  G.gridLocate = address => {
    const a = U.str(address);
    if (!a || NOT_GRID.test(a) || !GRID_CITIES.test(a)) return null;
    const street = a.split(",")[0].trim();
    const m = street.match(/^(\d+)\s+(\d+)(?:st|nd|rd|th)?\s+(ave|avenue|ter|terrace|st|street|way|ln|lane)\b\.?\s*(ne|se|nw|sw|n|s|north|south)?\b/i);
    if (!m) {
      // Named north-south streets ("Dover St NE") still follow the avenue numbering for north-south position.
      const m2 = street.match(/^(\d+)\s+[a-z][a-z .'-]*?\s+(?:st|street)\.?\s+(ne|se|n|s)\b/i);
      if (!m2 || +m2[1] / 100 > 170) return null;
      return { lat: +interp(m2[2][0].toLowerCase() === "s" ? GRID.latS : GRID.latN, +m2[1] / 100).toFixed(5), lng: null };
    }
    const house = +m[1], n = +m[2], typ = m[3].toLowerCase(), suf = (m[4] || "n").toLowerCase();
    const south = suf[0] === "s", east = suf === "ne" || suf === "se";
    const eastWest = /^(ave|avenue|ter|terrace)$/.test(typ);
    const half = /^(ter|terrace|way|ln|lane)$/.test(typ) ? 0.5 : 0;
    const aIdx = eastWest ? n + half : house / 100;
    const sIdx = eastWest ? house / 100 : n + half;
    if (aIdx > 170 || sIdx > 170) return null;
    return {
      lat: +interp(south ? GRID.latS : GRID.latN, aIdx).toFixed(5),
      lng: +interp(east ? GRID.lngE : GRID.lngW, sIdx).toFixed(5)
    };
  };
  // A grid position wins over an estimate; a street-data position wins over both.
  G.applyGrid = st => {
    if (!st || st.geo === "street" || st.geo === "manual") return false;
    const g = G.gridLocate(st.address);
    if (!g) return false;
    if (g.lng != null) { st.lat = g.lat; st.lng = g.lng; st.geo = "grid"; st.geoWarn = ""; return true; }
    if (U.validLatLng(g.lat, st.lng)) { st.lat = g.lat; st.geo = "grid-lat"; st.geoWarn = ""; return true; }
    return false;
  };

  // ---------- Bundled map index (also gives town centers for the street lookup) ----------
  let mapIndexP = null;
  G.mapIndex = () => {
    if (!mapIndexP) mapIndexP = fetch("map/index.json").then(r => (r.ok ? r.json() : null)).then(d => {
      if (d && Array.isArray(d.tiles)) d.tileSet = new Set(d.tiles);
      return d;
    }).catch(() => null);
    return mapIndexP;
  };

  // ---------- U.S. Census street lookup ----------
  // Every Florida block's street name and house-number range, split in 0.25° tiles; only tiles near a route load.
  const SG_DIRS = { n: "n", s: "s", e: "e", w: "w", ne: "ne", nw: "nw", se: "se", sw: "sw", north: "n", south: "s", east: "e", west: "w", northeast: "ne", northwest: "nw", southeast: "se", southwest: "sw" };
  const SG_TYPES = { st: "st", street: "st", ave: "ave", av: "ave", avenue: "ave", blvd: "blvd", boulevard: "blvd", dr: "dr", drive: "dr", rd: "rd", road: "rd", ct: "ct", court: "ct", pl: "pl", place: "pl", ln: "ln", lane: "ln", ter: "ter", terrace: "ter", terr: "ter", way: "way", cir: "cir", circle: "cir", pkwy: "pkwy", parkway: "pkwy", hwy: "hwy", highway: "hwy", trl: "trl", trail: "trl", pt: "pt", point: "pt", cv: "cv", cove: "cv", loop: "loop", run: "run", path: "path", pass: "pass", plz: "plz", plaza: "plz", sq: "sq", square: "sq", aly: "aly", alley: "aly", row: "row", walk: "walk", xing: "xing", crossing: "xing", bnd: "bnd", bend: "bnd", rdg: "rdg", ridge: "rdg", cres: "cres", crescent: "cres", holw: "holw", hollow: "holw", grv: "grv", grove: "grv", hts: "hts", is: "is", isle: "isle", key: "key", ky: "key", mnr: "mnr", manor: "mnr", pk: "park", park: "park", sta: "sta", station: "sta", tpke: "tpke", turnpike: "tpke", vw: "vw", view: "vw", vis: "vis", vista: "vis", cswy: "cswy", causeway: "cswy", expy: "expy", expressway: "expy", fwy: "fwy", freeway: "fwy", gln: "gln", glen: "gln", hl: "hl", hill: "hl", lndg: "lndg", landing: "lndg", mdws: "mdws", meadows: "mdws", ml: "ml", mill: "ml", opas: "opas", overpass: "opas", pne: "pne", pnes: "pnes", pines: "pnes", spur: "spur", trce: "trce", trace: "trce", ests: "ests", estates: "ests", ext: "ext", extension: "ext", ramp: "ramp", oval: "oval", cmn: "cmn", common: "cmn", mall: "mall", gdns: "gdns", gardens: "gdns", harbor: "hbr", hbr: "hbr", island: "is" };
  const SG_CORE = { saint: "st", highway: "hwy", road: "rd", mount: "mt", fort: "ft", route: "rte" };
  function sgOrd(t) {
    const m = t.match(/^0*(\d+)(st|nd|rd|th)?$/);
    if (m) {
      const n = +m[1];
      if (!m[2]) return String(n);
      const sfx = (n % 100 >= 10 && n % 100 <= 20) ? "th" : ({ 1: "st", 2: "nd", 3: "rd" }[n % 10] || "th");
      return n + sfx;
    }
    return SG_CORE[t] || t;
  }
  function parseStreet(s) {
    let t = String(s).toLowerCase().replace(/[.,#']/g, " ").replace(/-/g, " ").split(/\s+/).filter(Boolean).filter(x => x !== "exd");
    let d = "", typ = "";
    if (t.length >= 2 && SG_DIRS[t[t.length - 1]]) { d = SG_DIRS[t[t.length - 1]]; t = t.slice(0, -1); }
    if (t.length >= 2 && SG_TYPES[t[t.length - 1]]) { typ = SG_TYPES[t[t.length - 1]]; t = t.slice(0, -1); }
    if (t.length >= 2 && SG_DIRS[t[0]] && !d) { d = SG_DIRS[t[0]]; t = t.slice(1); }
    else if (t.length >= 2 && SG_DIRS[t[0]] && ["n", "s", "e", "w"].includes(t[0])) t = t.slice(1);
    let core = t.map(sgOrd).join(" ");
    if (/^\d+$/.test(core)) core = sgOrd(core + "th");   // "121 St N" is "121st St N"
    return { core, typ, d };
  }
  G.parseAddress = a => {
    const parts = String(a || "").split(",").map(x => x.trim()).filter(Boolean);
    if (!parts.length) return null;
    const street = parts[0].replace(/\.{2,}|…/g, " ").replace(/\s+(?:(?:apt|unit|ste|suite|bldg|building|lot|trlr|ph|penthouse|rm|room|fl|floor|spc|space)\b|#).*$/i, "").trim();
    const m = street.match(/^(\d+)[a-z]?\s+(.+)$/i);
    if (!m) return null;
    const zip = (String(a).match(/\b(3[234]\d{3})\b/) || [])[1] || "";
    return Object.assign({ house: +m[1], zip, city: (parts[1] || "").replace(/\.{2,}|…/g, "").trim() }, parseStreet(m[2]));
  };
  function sgPointAlong(seg, frac, ox, oy, Q) {
    const pts = [];
    let x = 0, y = 0;
    for (let i = 5; i + 1 < seg.length; i += 2) {
      if (i === 5) { x = seg[5]; y = seg[6]; } else { x += seg[i]; y += seg[i + 1]; }
      pts.push([ox + x / Q, oy + y / Q]);
    }
    if (pts.length === 1) return pts[0];
    const kx = Math.cos(pts[0][1] * Math.PI / 180);
    const lens = []; let total = 0;
    for (let i = 1; i < pts.length; i++) { const l = Math.hypot((pts[i][0] - pts[i - 1][0]) * kx, pts[i][1] - pts[i - 1][1]); lens.push(l); total += l; }
    let want = Math.max(0, Math.min(1, frac)) * total;
    for (let i = 1; i < pts.length; i++) {
      if (want <= lens[i - 1] || i === pts.length - 1) {
        const f = lens[i - 1] ? Math.min(1, want / lens[i - 1]) : 0;
        return [pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * f, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * f];
      }
      want -= lens[i - 1];
    }
    return pts[pts.length - 1];
  }
  function sgMatch(pa, tiles, anchors, cell, Q) {
    let best = null;
    const km = (lat, lng) => {
      if (!anchors.length) return 0;
      return Math.min(...anchors.map(([la, ln]) => Math.hypot((lng - ln) * 111 * Math.cos(la * Math.PI / 180), (lat - la) * 111)));
    };
    for (const [key, t] of Object.entries(tiles)) {
      const [kx, ky] = key.split("_").map(Number);
      const ox = kx * cell, oy = ky * cell;
      const okNames = new Map();
      t.n.forEach((nm, i) => { if (nm[0] === pa.core) okNames.set(i, nm); });
      if (!okNames.size) continue;
      for (const seg of t.s) {
        const nm = okNames.get(seg[0]);
        if (!nm) continue;
        let pen = 0;
        if (pa.typ && nm[1] && pa.typ !== nm[1]) pen += 3;
        else if (!pa.typ && nm[1]) pen += 0.3;
        if (pa.d && nm[2] && pa.d !== nm[2]) pen += 3;
        else if (!pa.d && nm[2]) pen += 0.3;
        else if (pa.d && !nm[2]) pen += 0.5;
        for (const [from, to] of [[seg[1], seg[2]], [seg[3], seg[4]]]) {
          if (from < 0) continue;
          const lo = Math.min(from, to), hi = Math.max(from, to);
          let miss = 0;
          if (pa.house < lo) miss = lo - pa.house; else if (pa.house > hi) miss = pa.house - hi;
          if (miss > 60) continue;
          const parity = (from % 2) === (pa.house % 2) ? 0 : 0.4;
          const frac = hi === lo ? 0.5 : (pa.house - from) / (to - from);
          const [lng, lat] = sgPointAlong(seg, frac, ox, oy, Q);
          const dist = km(lat, lng);
          const score = pen + parity + miss / 20 + dist / 4;
          if (!best || score < best.score) best = { score, lat, lng, pen, miss, dist };
        }
      }
    }
    return best;
  }
  let addrIndexP = null;
  const addrFiles = new Map();
  G.addrIndex = () => {
    if (!addrIndexP) addrIndexP = fetch("addr/index.json").then(r => (r.ok ? r.json() : null)).catch(() => null);
    return addrIndexP;
  };
  function addrFile(name) {
    if (!addrFiles.has(name)) addrFiles.set(name, fetch("addr/" + name).then(r => (r.ok ? r.json() : null)).catch(() => null));
    return addrFiles.get(name);
  }
  const placeKey = s => U.str(s).toLowerCase().replace(/\./g, "").replace(/\bsaint\b/g, "st").replace(/\s+/g, " ").trim();

  // Places one stop from the street data. centroid = [lat,lng] of the rest of the route, as a clue.
  G.streetLocate = async (st, centroid) => {
    const pa = G.parseAddress(st.address);
    if (!pa || !pa.core) return false;
    const idx = await G.addrIndex();
    if (!idx || !idx.tiles) return false;
    const anchors = [];
    const zipC = pa.zip && idx.zips && idx.zips[pa.zip];
    if (zipC) anchors.push(zipC);
    const townC = await townCenter(pa.city);
    if (townC) anchors.push(townC);
    if (U.validLatLng(st.lat, st.lng)) anchors.push([st.lat, st.lng]);
    if (centroid) anchors.push(centroid);
    if (!anchors.length) return false;
    const R = 0.1, need = new Map();
    for (const [la, ln] of anchors) {
      for (let x = Math.floor((ln - R) / idx.cell); x <= Math.floor((ln + R) / idx.cell); x++) {
        for (let y = Math.floor((la - R) / idx.cell); y <= Math.floor((la + R) / idx.cell); y++) {
          const k = `${x}_${y}`;
          if (idx.tiles[k]) need.set(k, idx.tiles[k]);
        }
      }
    }
    const tiles = {};
    for (const [k, f] of need) { const data = await addrFile(f); if (data && data[k]) tiles[k] = data[k]; }
    const m = sgMatch(pa, tiles, anchors, idx.cell, idx.q);
    // A street whose type or direction doesn't match, or one far from every clue, isn't trusted.
    if (!m || m.pen >= 3 || m.dist > 25) return false;
    st.lat = +m.lat.toFixed(5); st.lng = +m.lng.toFixed(5); st.geo = "street";
    // How sure the match is: outside the ZIP or far from the town, a different Ave/St or N/S, or a house
    // number past the ends of the street's known numbers. Shown as a doubt on the stop (Plan.issues).
    const away = c => (c ? Math.hypot((m.lng - c[1]) * 111 * Math.cos(c[0] * Math.PI / 180), (m.lat - c[0]) * 111) : 0);
    st.geoWarn = zipC && away(zipC) > ZIP_KM ? "zip" : !zipC && townC && away(townC) > TOWN_KM ? "town"
      : m.pen >= 0.5 ? "street" : m.miss > 0 ? "house" : "";
    return true;
  };
  const ZIP_KM = 10, TOWN_KM = 15;
  async function townCenter(city) {
    if (!city) return null;
    const mi = await G.mapIndex();
    const hit = mi && (mi.places || []).find(p => placeKey(p[0]) === placeKey(city));
    return hit ? [hit[1], hit[2]] : null;
  }
  // For a pin placed some other way (web lookup, estimate): is it in the address's ZIP, or near its town?
  G.placeWarn = async st => {
    const pa = G.parseAddress(st.address);
    if (!pa || !U.validLatLng(st.lat, st.lng)) return "";
    const idx = await G.addrIndex();
    const zipC = pa.zip && idx && idx.zips && idx.zips[pa.zip];
    const away = c => Math.hypot((st.lng - c[1]) * 111 * Math.cos(c[0] * Math.PI / 180), (st.lat - c[0]) * 111);
    if (zipC) return away(zipC) > ZIP_KM ? "zip" : "";
    const townC = await townCenter(pa.city);
    return townC && away(townC) > TOWN_KM ? "town" : "";
  };

  // ---------- Web lookup (standalone only; OpenStreetMap Nominatim, one request a second) ----------
  let webChain = Promise.resolve();
  G.webLocate = address => {
    const job = webChain.then(async () => {
      const q = U.str(address).replace(/\.{2,}|…/g, " ");
      if (!q) return null;
      const url = "https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&countrycodes=us&viewbox=-88,31.2,-79.8,24.3&bounded=1&q=" + encodeURIComponent(q);
      try {
        const r = await fetch(url, { headers: { "Accept": "application/json" } });
        if (!r.ok) return null;
        const d = await r.json();
        const hit = Array.isArray(d) && d[0];
        const lat = hit ? U.num(hit.lat) : null, lng = hit ? U.num(hit.lon) : null;
        return U.validLatLng(lat, lng) ? { lat, lng } : null;
      } catch (e) { return null; } finally { await U.sleep(1100); }
    });
    webChain = job.catch(() => null);
    return job;
  };

  // ---------- Claude estimate (inside Claude only) ----------
  G.GEO_PROMPT = list => `Give your most precise estimate of the map coordinates of each of these US addresses. For each one, think about where that street actually runs and where the house number falls along it before answering.

${list}

Reply with only JSON: {"points": [{"n": 1, "lat": 27.12345, "lng": -82.12345}]}, using decimal degrees with 5 decimal places, and null for any address you cannot place.`;

  // ---------- Which stops can go on the map ----------
  // A stop with no location, or one far outside the rest of the route (a bad estimate), is listed instead.
  const FL_BB = [-88.0, 24.3, -79.8, 31.2];
  G.mapStatus = stops => {
    const located = stops.filter(s => U.validLatLng(s.lat, s.lng));
    const missing = stops.filter(s => !U.validLatLng(s.lat, s.lng));
    const inFL = s => s.lng >= FL_BB[0] && s.lng <= FL_BB[2] && s.lat >= FL_BB[1] && s.lat <= FL_BB[3];
    let wrong = located.filter(inFL).length * 2 > located.length ? located.filter(s => !inFL(s)) : [];
    let ok = located.filter(s => !wrong.includes(s));
    if (ok.length >= 3) {
      const med = a => { const v = a.slice().sort((x, y) => x - y); return v[Math.floor(v.length / 2)]; };
      const c = { lat: med(ok.map(s => s.lat)), lng: med(ok.map(s => s.lng)) };
      const far = ok.filter(s => G.km(s, c) > 100);
      if (far.length && far.length * 3 < ok.length) { wrong = wrong.concat(far); ok = ok.filter(s => !far.includes(s)); }
    }
    return { ok, missing, wrong };
  };

  RP.G = G;
})();
