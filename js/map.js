/* The map behind the route sheet (Leaflet).
   Base map: street tiles from the internet in the standalone app; inside Claude (which can't load outside
   images) and whenever tiles fail or you're offline, the built-in Florida map drawn from map/*.json. */
(() => {
  const { U, G, P } = RP;
  const M = {};
  let map = null, opts = {}, base = null, vector = null, placesLayer = null, routeLayer = null, pinLayer = null, meLayer = null;
  let pad = { top: 80, bottom: 200, left: 0 };
  let markers = new Map();   // id -> marker
  let lastFitKey = "", tileOk = 0, tileErr = 0, fellBack = false;
  M.state = { base: "", fellBack: false, vectorTiles: 0, error: "" };

  // ---------- Built-in vector map ----------
  const css = name => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  const tileData = new Map();
  function dataTile(key) {
    if (!tileData.has(key)) tileData.set(key, fetch(`map/t_${key}.json`).then(r => (r.ok ? r.json() : null)).catch(() => null));
    return tileData.get(key);
  }
  const VectorBase = L.GridLayer.extend({
    createTile(coords, done) {
      const size = this.getTileSize();
      const r = Math.min(2, window.devicePixelRatio || 1);
      const c = document.createElement("canvas");
      c.width = size.x * r; c.height = size.y * r;
      const nwPx = coords.scaleBy(size);
      const z = coords.z;
      const nw = this._map.unproject(nwPx, z), se = this._map.unproject(nwPx.add(size), z);
      G.mapIndex().then(async idx => {
        const keys = [];
        if (idx && idx.tileSet) {
          for (let x = Math.floor(nw.lng - 0.02); x <= Math.floor(se.lng + 0.02); x++)
            for (let y = Math.floor(se.lat - 0.02); y <= Math.floor(nw.lat + 0.02); y++)
              if (idx.tileSet.has(`${x}_${y}`)) keys.push(`${x}_${y}`);
        }
        const tiles = (await Promise.all(keys.map(dataTile))).filter(Boolean);
        const g = c.getContext("2d");
        g.scale(r, r);
        g.fillStyle = css("--water") || "#cfe3ea";
        g.fillRect(0, 0, size.x, size.y);
        const pt = (lng, lat) => { const p = this._map.project([lat, lng], z); return [p.x - nwPx.x, p.y - nwPx.y]; };
        g.beginPath();
        for (const t of tiles) for (const poly of t.land || []) for (const ring of poly) {
          ring.forEach(([lng, lat], i) => { const [x, y] = pt(lng, lat); i ? g.lineTo(x, y) : g.moveTo(x, y); });
          g.closePath();
        }
        g.fillStyle = css("--land") || "#f7f6f1";
        g.fill("evenodd");
        g.strokeStyle = css("--land") || "#f7f6f1"; g.lineWidth = 1; g.stroke();
        g.lineCap = "round"; g.lineJoin = "round";
        for (const k of [2, 1]) {
          if (k === 2 && z < 8) continue;
          g.beginPath();
          for (const t of tiles) for (const rd of t.roads || []) {
            if (rd.k !== k) continue;
            rd.c.forEach(([lng, lat], i) => { const [x, y] = pt(lng, lat); i ? g.lineTo(x, y) : g.moveTo(x, y); });
          }
          g.strokeStyle = k === 1 ? (css("--road-major") || "#e2ae48") : (css("--road") || "#d8d2c1");
          g.lineWidth = k === 1 ? Math.max(1.5, Math.min(5, (z - 6) * 0.8)) : Math.max(1, Math.min(3.5, (z - 7) * 0.6));
          g.stroke();
        }
        M.state.vectorTiles++;
        done(null, c);
      }).catch(e => done(e, c));
      return c;
    }
  });
  function addPlaces() {
    if (placesLayer) return;
    placesLayer = L.layerGroup();
    G.mapIndex().then(idx => {
      for (const [name, lat, lng, tier] of (idx && idx.places) || []) {
        const m = L.marker([lat, lng], { pane: "places", interactive: false, keyboard: false, icon: L.divIcon({ className: `place t${tier}`, html: `<span>${U.esc(name)}</span>`, iconSize: [0, 0] }) });
        m.tier = tier;
        placesLayer.addLayer(m);
      }
      placeZoom();
    });
  }
  function placeZoom() {
    if (!map || !placesLayer) return;
    const z = map.getZoom();
    placesLayer.eachLayer(m => {
      const el = m.getElement && m.getElement();
      if (el) el.style.display = (m.tier === 1 && z >= 6) || (m.tier === 2 && z >= 9) || (m.tier === 3 && z >= 11) ? "" : "none";
    });
  }
  function useVector(why) {
    if (!vector) vector = new VectorBase({ tileSize: 256, updateWhenZooming: false, keepBuffer: 3, className: "vector-base", attribution: "Built-in map: U.S. Census TIGER" });
    if (!map.hasLayer(vector)) vector.addTo(map);
    vector.bringToBack();
    addPlaces();
    if (!map.hasLayer(placesLayer)) placesLayer.addTo(map);
    if (why) { fellBack = true; M.state.fellBack = true; M.state.error = why; opts.onBaseFallback && opts.onBaseFallback(why); }
  }

  // ---------- Street tiles (standalone only) ----------
  const RASTER = {
    osm: { url: "https://tile.openstreetmap.org/{z}/{x}/{y}.png", attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors', maxZoom: 19 },
    carto: { url: "https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png", attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> © <a href="https://carto.com/attributions">CARTO</a>', maxZoom: 20, subdomains: "abcd" }
  };
  M.effectiveBase = mode => (P.inClaude || !RASTER[mode] ? "builtin" : mode);
  M.setBase = mode => {
    if (!map) return;
    const eff = M.effectiveBase(mode);
    if (eff === M.state.base) return;
    M.state.base = eff; M.state.fellBack = false; M.state.error = ""; fellBack = false; tileOk = 0; tileErr = 0;
    if (base) { map.removeLayer(base); base = null; }
    if (eff === "builtin") { useVector(); return; }
    if (vector && map.hasLayer(vector)) map.removeLayer(vector);
    if (placesLayer && map.hasLayer(placesLayer)) map.removeLayer(placesLayer);
    const cfg = RASTER[eff];
    base = L.tileLayer(cfg.url, { maxZoom: cfg.maxZoom, attribution: cfg.attribution, subdomains: cfg.subdomains || "abc", crossOrigin: true, detectRetina: false });
    base.on("tileload", () => { tileOk++; });
    base.on("tileerror", () => {
      tileErr++;
      if (!fellBack && tileErr >= 3 && tileOk === 0) useVector(P.online() ? "Street tiles didn't load, so the built-in map is showing." : "You're offline, so the built-in map is showing.");
    });
    base.addTo(map);
    if (!P.online()) useVector("You're offline, so the built-in map is showing.");
  };

  // ---------- Setup ----------
  M.init = (el, o) => {
    opts = o || {};
    map = L.map(el, {
      zoomControl: false, attributionControl: true, preferCanvas: false, minZoom: 5, maxZoom: 19,
      zoomSnap: 0.5, wheelPxPerZoomLevel: 90, tap: true
    }).setView([27.86, -82.7], 10);
    map.attributionControl.setPrefix(false);
    map.createPane("places").style.zIndex = 350;   // town names sit under the route line and pins
    map.getPane("places").style.pointerEvents = "none";
    routeLayer = L.layerGroup().addTo(map);
    pinLayer = L.layerGroup().addTo(map);
    map.on("click", () => opts.onSelect && opts.onSelect(null));
    // Once the map is dragged, pinched or wheeled by hand, the app stops re-fitting it on its own.
    map.on("dragstart", () => { if (ME.follow) setFollow(false); if (opts.onUserMove) opts.onUserMove(); });
    el.addEventListener("wheel", () => opts.onUserMove && opts.onUserMove(), { passive: true });
    el.addEventListener("touchstart", e => { if (e.touches.length > 1 && opts.onUserMove) opts.onUserMove(); }, { passive: true });
    map.on("zoomend", () => { placeZoom(); declutter(); if (ME.follow && ME.fix && !ME.jump) centerOn(ME.fix); });
    map.on("moveend", declutter);
    window.addEventListener("online", () => { if (fellBack && M.state.base !== "builtin") { const m = M.state.base; M.state.base = ""; M.setBase(m); } });
    M.setBase(opts.base || "osm");
    return map;
  };
  M.map = () => map;
  M.invalidate = () => { if (map) map.invalidateSize({ pan: false }); };
  M.setPadding = p => { pad = Object.assign(pad, p); };

  // ---------- Pins and route line ----------
  function pinIcon(kind, text, label, sel, next, shift) {
    const cls = ["pin", kind, sel ? "sel" : "", next ? "next" : ""].join(" ");
    const html = `<div class="${cls}"><div class="pd"><span>${U.esc(text)}</span></div>${label ? `<b class="plabel">${U.esc(label)}</b>` : ""}</div>`;
    return L.divIcon({ className: "pin-wrap", html, iconSize: [34, 36], iconAnchor: [17 - shift, 33] });
  }
  function ringIcon(label, sel, shift) {
    const html = `<div class="xring ${sel ? "sel" : ""}"><i></i>${label ? `<b class="plabel">${U.esc(label)}</b>` : ""}</div>`;
    return L.divIcon({ className: "pin-wrap", html, iconSize: [22, 22], iconAnchor: [11 - shift, 11] });
  }

  // draw({stops, extras, nextIdx, selId, ok: Set, pickable: fn, moving, check: Map id -> "warn"|"bad", better: stops in a better order or null})
  let last = null;
  M.draw = d => {
    if (!map) return;
    last = d;
    pinLayer.clearLayers(); routeLayer.clearLayers(); markers = new Map();
    const placed = new Map();
    const shiftFor = (lat, lng) => {
      const k = lat.toFixed(4) + "," + lng.toFixed(4);
      const n = placed.get(k) || 0; placed.set(k, n + 1);
      return n * -26;   // same spot (two jobs in one complex): fan out sideways
    };
    const onMap = d.stops.map((s, i) => ({ s, i })).filter(o => d.ok.has(o.s));
    // Route line: done part in gray, the rest in the route color.
    const lastDone = onMap.reduce((a, o, k) => (o.s.done ? k : a), -1);
    const ll = o => [o.s.lat, o.s.lng];
    if (lastDone > 0) L.polyline(onMap.slice(0, lastDone + 1).map(ll), { color: css("--done-line") || "#9aa3ad", weight: 4, opacity: 0.8, interactive: false }).addTo(routeLayer);
    const rest = onMap.slice(Math.max(0, lastDone));
    const dim = d.better ? 0.45 : 1;   // with a better order showing, the list's order steps back
    if (rest.length > 1) {
      L.polyline(rest.map(ll), { color: css("--route-halo") || "#fff", weight: 8, opacity: 0.9 * dim, interactive: false }).addTo(routeLayer);
      L.polyline(rest.map(ll), { color: css("--primary") || "#1f5bd8", weight: 4.5, opacity: 0.95 * dim, dashArray: "1 9", lineCap: "round", interactive: false }).addTo(routeLayer);
      L.polyline(rest.map(ll), { color: css("--primary") || "#1f5bd8", weight: 3, opacity: 0.55 * dim, interactive: false }).addTo(routeLayer);
    }
    if (d.better) drawBetter(d.better.filter(s => d.ok.has(s)));
    for (const o of onMap) {
      const s = o.s, kind = s.failed ? "failed" : s.done ? "done" : "todo";
      const text = s.failed ? "✕" : s.done ? "✓" : String(o.i + 1);
      const moving = s.id === d.moving;
      const m = L.marker([s.lat, s.lng], {
        icon: pinIcon(kind + (moving ? " moving" : "") + (d.check && d.check.get(s.id) ? " check " + d.check.get(s.id) : ""), text, s.last, s.id === d.selId, o.i === d.nextIdx, moving ? 0 : shiftFor(s.lat, s.lng)),
        zIndexOffset: moving ? 3000 : s.id === d.selId ? 2000 : o.i === d.nextIdx ? 1000 : s.done ? -500 : 0,
        keyboard: true, title: `Stop ${o.i + 1}: ${s.last}`, riseOnHover: true, draggable: moving, autoPan: true
      });
      if (moving) m.on("dragend", () => opts.onPinMoved && opts.onPinMoved(s.id, m.getLatLng()));
      m.on("click", e => { L.DomEvent.stopPropagation(e); opts.onSelect && opts.onSelect(s.id); });
      m.prio = s.id === d.selId ? 0 : o.i === d.nextIdx ? 1 : s.done ? 3 : 2;
      m.addTo(pinLayer); markers.set(s.id, m);
    }
    for (const x of d.extras || []) {
      if (!U.validLatLng(x.lat, x.lng) || !d.pickable(x)) continue;
      const moving = x.id === d.moving;
      const m = L.marker([x.lat, x.lng], {
        icon: ringIcon(`${x.last} · ${(x.day || "").slice(0, 3)}`, x.id === d.selId || moving, moving ? 0 : shiftFor(x.lat, x.lng)),
        zIndexOffset: moving ? 3000 : x.id === d.selId ? 2000 : -800, title: `${x.day} job: ${x.last}`, draggable: moving, autoPan: true
      });
      if (moving) m.on("dragend", () => opts.onPinMoved && opts.onPinMoved(x.id, m.getLatLng()));
      m.on("click", e => { L.DomEvent.stopPropagation(e); opts.onSelect && opts.onSelect(x.id); });
      m.prio = x.id === d.selId ? 0 : 4;
      m.addTo(pinLayer); markers.set(x.id, m);
    }
    requestAnimationFrame(declutter);
  };

  // A better order: a green line from the last finished stop through the rest, with an arrow on each leg.
  function drawBetter(order) {
    const k = order.reduce((a, s, i) => (s.done ? i : a), -1);
    const path = order.slice(Math.max(0, k)).map(s => [s.lat, s.lng]);
    if (path.length < 2) return;
    const green = css("--better") || "#0f9d58";
    L.polyline(path, { color: css("--route-halo") || "#fff", weight: 10, opacity: 0.95, interactive: false, className: "better-halo" }).addTo(routeLayer);
    L.polyline(path, { color: green, weight: 5.5, opacity: 1, interactive: false, lineJoin: "round", className: "better-line" }).addTo(routeLayer);
    const proj = p => L.Projection.SphericalMercator.project(L.latLng(p));
    for (let i = 1; i < path.length; i++) {
      const a = proj(path[i - 1]), b = proj(path[i]);
      if (a.distanceTo(b) < 1) continue;
      const deg = Math.atan2(-(b.y - a.y), b.x - a.x) * 180 / Math.PI;   // screen angle; north is up
      const mid = [(path[i - 1][0] + path[i][0]) / 2, (path[i - 1][1] + path[i][1]) / 2];
      L.marker(mid, {
        icon: L.divIcon({ className: "bt-arrow-wrap", html: `<svg class="bt-arrow" viewBox="0 0 24 24" style="transform:rotate(${deg.toFixed(1)}deg)"><circle cx="12" cy="12" r="10"/><path d="M9.5 7 14.5 12 9.5 17"/></svg>`, iconSize: [24, 24], iconAnchor: [12, 12] }),
        interactive: false, keyboard: false, zIndexOffset: -2000
      }).addTo(routeLayer);
    }
  }

  // Names that would cover each other: keep the most important, hide the rest until you zoom in.
  function declutter() {
    if (!map) return;
    const list = [...markers.values()].sort((a, b) => a.prio - b.prio);
    const boxes = [];
    const zoomedOut = map.getZoom() < 9;
    for (const m of list) {
      const el = m.getElement && m.getElement();
      const lab = el && el.querySelector(".plabel");
      if (!lab) continue;
      lab.style.visibility = "hidden"; lab.classList.remove("left");
      if (zoomedOut && m.prio > 1) continue;
      const pin = el.getBoundingClientRect();
      boxes.push(pin);
      let r = lab.getBoundingClientRect();
      const hits = rr => boxes.some(b => b !== pin && rr.left < b.right && rr.right > b.left && rr.top < b.bottom && rr.bottom > b.top);
      if (hits(r)) { lab.classList.add("left"); r = lab.getBoundingClientRect(); if (hits(r)) { lab.classList.remove("left"); continue; } }
      lab.style.visibility = "visible";
      boxes.push(r);
    }
  }

  // ---------- Camera ----------
  M.fit = (force, animate) => {
    if (!map || !last) return;
    const pts = last.stops.filter(s => last.ok.has(s)).map(s => [s.lat, s.lng]);
    if (!pts.length) (last.extras || []).forEach(x => { if (U.validLatLng(x.lat, x.lng)) pts.push([x.lat, x.lng]); });
    const key = pts.map(p => p.join()).join("|") + `|${pad.top}|${pad.bottom}|${pad.left}`;
    if (!force && key === lastFitKey) return;
    lastFitKey = key;
    if (ME.follow) setFollow(false);   // showing the stops ends following you
    const tl = [pad.left + 36, pad.top + 36], br = [36, pad.bottom + 30];
    if (!pts.length) { map.setView([27.86, -82.7], 10, { animate: !!animate }); return; }
    if (pts.length === 1) {
      const z = 14, p = map.project(pts[0], z).add([(tl[0] - br[0]) / -2, (tl[1] - br[1]) / -2]);
      map.setView(map.unproject(p, z), z, { animate: !!animate });
      return;
    }
    map.fitBounds(L.latLngBounds(pts), { paddingTopLeft: tl, paddingBottomRight: br, maxZoom: 15, animate: !!animate });
  };
  M.focus = id => {
    const m = markers.get(id);
    if (!m || !map) return;
    if (ME.follow) setFollow(false);   // looking at a stop ends following you
    const z = Math.max(map.getZoom(), 13);
    const p = map.project(m.getLatLng(), z);
    // Keep the pin in the part of the map the sheet doesn't cover.
    const visibleMid = (pad.top + (map.getSize().y - pad.bottom)) / 2;
    const shift = map.getSize().y / 2 - visibleMid;
    map.setView(map.unproject(p.add([-(pad.left / 2), shift]), z), z, { animate: true });
  };

  // ---------- Live location (standalone; inside Claude the page can't ask for location) ----------
  // A blue arrow that moves with you. Its direction: the GPS course while you're driving, the compass when
  // you stop (the iPhone asks once for Motion & Orientation), otherwise the way you last moved. A dot
  // shows when no direction is known. Location and compass are switched off while the app is hidden.
  M.canLocate = () => !P.inClaude && "geolocation" in navigator;
  const ME = {
    on: false, follow: false, jump: false, watch: null, timer: 0, tween: 0, turnQ: 0, errors: 0,
    fix: null, shown: null, anchor: null, moving: false, movingAt: 0,
    course: null, courseAt: 0, courseSrc: "",
    compass: null, compassAt: 0, compassOn: false, compassOk: false, angle: 0
  };
  let meMarker = null, meCircle = null;
  const ARROW = '<div class="me-rot"><svg viewBox="0 0 40 40" aria-hidden="true">' +
    '<path class="me-arrow" d="M20 4.5 32.5 33.5 20 27 7.5 33.5Z"/><circle class="me-dot" cx="20" cy="20" r="8"/></svg></div>';
  const notify = () => { if (opts.onTrack) opts.onTrack(M.track.state()); };
  const turnBy = (from, to) => ((to - from) % 360 + 540) % 360 - 180;   // shortest way round, -180..180
  function bearing(a, b) {
    const r = Math.PI / 180, dl = (b.lng - a.lng) * r;
    const y = Math.sin(dl) * Math.cos(b.lat * r);
    const x = Math.cos(a.lat * r) * Math.sin(b.lat * r) - Math.sin(a.lat * r) * Math.cos(b.lat * r) * Math.cos(dl);
    return (Math.atan2(y, x) / r + 360) % 360;
  }
  function heading() {
    const t = Date.now();
    if (ME.course != null && ME.moving && t - ME.courseAt < 10000) return { deg: ME.course, src: ME.courseSrc };
    // Stopped at a light: keep the way the van was going, not wherever the phone in its mount points.
    if (ME.course != null && t - ME.movingAt < 30000) return { deg: ME.course, src: "last move" };
    if (ME.compass != null && t - ME.compassAt < 4000) return { deg: ME.compass, src: "compass" };
    if (ME.course != null && t - ME.courseAt < 120000) return { deg: ME.course, src: "last move" };
    return null;
  }

  // Drawing
  function ensureMarker(ll) {
    if (meMarker || !map) return;
    meCircle = L.circle([ll.lat, ll.lng], { radius: 10, color: "#2a7cff", weight: 1, opacity: 0.45, fillColor: "#2a7cff", fillOpacity: 0.12, interactive: false });
    meMarker = L.marker([ll.lat, ll.lng], {
      icon: L.divIcon({ className: "me nohead", html: ARROW, iconSize: [40, 40], iconAnchor: [20, 20] }),
      interactive: false, keyboard: false, zIndexOffset: 5000
    });
    meLayer = L.layerGroup([meCircle, meMarker]).addTo(map);
  }
  function place(ll) { ME.shown = { lat: ll.lat, lng: ll.lng }; meMarker.setLatLng([ll.lat, ll.lng]); meCircle.setLatLng([ll.lat, ll.lng]); }
  // Glide to each new fix (about a second apart while driving) instead of jumping.
  function moveTo(ll) {
    ensureMarker(ll);
    if (!meMarker) return;
    cancelAnimationFrame(ME.tween);
    const from = ME.shown, d = from ? G.km(from, ll) * 1000 : 0;
    if (!from || d < 0.5 || d > 3000 || document.hidden || matchMedia("(prefers-reduced-motion: reduce)").matches) { place(ll); return; }
    const t0 = performance.now(), dur = 900;
    const step = now => {
      const k = Math.min(1, (now - t0) / dur);
      place({ lat: from.lat + (ll.lat - from.lat) * k, lng: from.lng + (ll.lng - from.lng) * k });
      if (k < 1) ME.tween = requestAnimationFrame(step);
    };
    ME.tween = requestAnimationFrame(step);
  }
  function turn() {
    const el = meMarker && meMarker.getElement();
    if (!el) return;
    const h = heading();
    el.classList.toggle("nohead", !h);
    el.classList.toggle("stale", !!ME.fix && Date.now() - ME.fix.t > 60000);
    if (!h) return;
    const d = turnBy(ME.angle, h.deg);
    if (Math.abs(d) < 1) return;
    ME.angle += d;          // never wraps, so the arrow always turns the short way
    el.firstChild.style.transform = `rotate(${ME.angle.toFixed(1)}deg)`;
  }
  const queueTurn = () => { if (!ME.turnQ) ME.turnQ = requestAnimationFrame(() => { ME.turnQ = 0; turn(); }); };
  // Keep you in the middle of the part of the map the sheet doesn't cover.
  function centerOn(ll, zoom) {
    if (!map || !ll) return;
    const z = zoom == null ? map.getZoom() : zoom, size = map.getSize();
    const visibleMid = (pad.top + (size.y - pad.bottom)) / 2;
    const c = map.unproject(map.project([ll.lat, ll.lng], z).add([-(pad.left / 2), size.y / 2 - visibleMid]), z);
    if (zoom != null && zoom !== map.getZoom()) map.setView(c, z, { animate: true });
    else map.setView(c, z, { animate: true, duration: 0.9, pan: { easeLinearity: 1 } });
  }

  // GPS
  function onFix(pos) {
    const c = pos.coords, t = Date.now();
    const ll = { lat: c.latitude, lng: c.longitude };
    if (!ME.on || !U.validLatLng(ll.lat, ll.lng)) return;
    const acc = Number.isFinite(c.accuracy) && c.accuracy > 0 ? c.accuracy : 50;
    let speed = Number.isFinite(c.speed) && c.speed >= 0 ? c.speed : null;
    const a = ME.anchor;
    if (Number.isFinite(c.heading) && speed != null && speed >= 1) {
      ME.course = c.heading; ME.courseAt = t; ME.courseSrc = "GPS"; ME.anchor = { lat: ll.lat, lng: ll.lng, t, acc };
    } else if (!a) ME.anchor = { lat: ll.lat, lng: ll.lng, t, acc };
    else {
      // No course from the phone: use the bearing from an earlier fix far enough away to trust.
      const m = G.km(a, ll) * 1000;
      if (m >= Math.max(15, acc, a.acc)) {
        ME.course = bearing(a, ll); ME.courseAt = t; ME.courseSrc = "movement";
        if (speed == null && t > a.t) speed = m / ((t - a.t) / 1000);
        ME.anchor = { lat: ll.lat, lng: ll.lng, t, acc };
      } else if (speed == null && t - a.t > 15000) speed = 0;
    }
    ME.moving = speed != null && speed >= 1.5;
    if (ME.moving) ME.movingAt = t;
    ME.fix = { lat: ll.lat, lng: ll.lng, acc, t, speed };
    if (ME.errors) P.log("location", "Location is back.");
    ME.errors = 0;
    moveTo(ll);
    if (meCircle) meCircle.setRadius(Math.min(acc, 1500));
    turn();
    if (ME.follow) { centerOn(ll, ME.jump ? Math.max(map.getZoom(), 15) : null); ME.jump = false; }
    notify();
  }
  function onFixErr(e) {
    if (!ME.on) return;
    if (e && e.code === 1) {
      P.log("location", "Location permission was denied.");
      M.track.stop();
      if (opts.onTrackError) opts.onTrackError("denied");
      return;
    }
    // A timeout or lost signal: keep watching. The arrow turns gray after a minute without a fix.
    ME.errors++;
    if (ME.errors === 1) P.log("location", e && e.code === 3 ? "No location fix yet (timed out); still trying." : `Location unavailable: ${(e && e.message) || "no signal"}; still trying.`);
    turn();
  }
  function watchOn() {
    if (ME.watch != null) return;
    try { ME.watch = navigator.geolocation.watchPosition(onFix, onFixErr, { enableHighAccuracy: true, maximumAge: 3000, timeout: 30000 }); }
    catch (e) { P.log("location", `Couldn't start location: ${e.message || e}`); }
  }
  function watchOff() { if (ME.watch != null) { try { navigator.geolocation.clearWatch(ME.watch); } catch (e) { /* gone */ } } ME.watch = null; }

  // Compass
  function onCompass(e) {
    let h = null;
    if (typeof e.webkitCompassHeading === "number" && !Number.isNaN(e.webkitCompassHeading)) {
      if (typeof e.webkitCompassAccuracy === "number" && e.webkitCompassAccuracy < 0) return;   // iPhone: not calibrated
      h = e.webkitCompassHeading;
    } else if (e.absolute && typeof e.alpha === "number") h = 360 - e.alpha;
    if (h == null) return;
    const so = screen.orientation && typeof screen.orientation.angle === "number" ? screen.orientation.angle
      : typeof window.orientation === "number" ? window.orientation : 0;
    h = ((h + so) % 360 + 360) % 360;      // the top of the screen, not the top of the phone
    ME.compass = ME.compass == null ? h : (ME.compass + turnBy(ME.compass, h) * 0.3 + 360) % 360;   // smooth the jitter
    ME.compassAt = Date.now();
    queueTurn();
  }
  function compassAttach() {
    if (ME.compassOn || !ME.on || document.hidden) return;
    ME.compassOn = true;
    window.addEventListener("deviceorientationabsolute", onCompass);
    window.addEventListener("deviceorientation", onCompass);
  }
  // ask = called from a tap. The iPhone only shows its Motion & Orientation question from a tap.
  function compassOn(ask) {
    const DOE = window.DeviceOrientationEvent;
    if (ME.compassOn || !DOE) return;
    if (typeof DOE.requestPermission !== "function") { compassAttach(); return; }
    if (ME.compassOk) { compassAttach(); return; }
    if (!ask) return;
    let p;
    try { p = DOE.requestPermission(); } catch (e) { return; }
    Promise.resolve(p).then(r => {
      ME.compassOk = r === "granted";
      if (ME.compassOk) compassAttach();
      else P.log("location", "Motion & Orientation wasn't allowed, so the arrow only turns while you're moving.");
      notify();
    }).catch(e => P.log("location", `Compass: ${(e && e.message) || e}`));
  }
  function compassOff() {
    if (!ME.compassOn) return;
    ME.compassOn = false;
    window.removeEventListener("deviceorientationabsolute", onCompass);
    window.removeEventListener("deviceorientation", onCompass);
  }
  document.addEventListener("visibilitychange", () => {
    if (!ME.on) return;
    if (document.hidden) { watchOff(); compassOff(); }
    else { watchOn(); compassOn(false); turn(); }
  });

  function setFollow(on) {
    on = !!on && ME.on;
    if (on === ME.follow) return;
    ME.follow = on;
    if (on) {
      ME.jump = true;
      if (ME.fix) { centerOn(ME.fix, Math.max(map.getZoom(), 15)); ME.jump = false; }
    }
    notify();
  }
  M.track = {
    state: () => {
      const h = ME.on ? heading() : null;
      return {
        on: ME.on, follow: ME.follow, fix: ME.fix ? { lat: ME.fix.lat, lng: ME.fix.lng, acc: Math.round(ME.fix.acc), age: Date.now() - ME.fix.t } : null,
        heading: h ? Math.round(h.deg) : null, source: h ? h.src : "", compass: ME.compassOn, compassOk: ME.compassOk,
        shown: ME.shown, angle: ME.angle
      };
    },
    start(o) {
      o = o || {};
      if (!map || !M.canLocate()) return false;
      if (!ME.on) {
        ME.on = true; ME.errors = 0;
        watchOn();
        ME.timer = setInterval(turn, 15000);
      }
      compassOn(!!o.ask);
      if (o.follow) setFollow(true);
      notify();
      return true;
    },
    stop() {
      ME.on = false; ME.follow = false; ME.jump = false;
      watchOff(); compassOff();
      clearInterval(ME.timer); cancelAnimationFrame(ME.tween);
      if (meLayer && map) map.removeLayer(meLayer);
      meLayer = meMarker = meCircle = null;
      ME.fix = ME.shown = ME.anchor = null; ME.course = ME.compass = null; ME.moving = false; ME.movingAt = 0;
      notify();
    },
    // The location button: off -> on and following -> (after you move the map) follow again -> off.
    tap() {
      if (!ME.on) { M.track.start({ follow: true, ask: true }); return "on"; }
      if (!ME.follow) { compassOn(true); setFollow(true); return "follow"; }
      M.track.stop();
      return "off";
    },
    follow: setFollow
  };

  M.zoom = d => { if (map) map.setZoom(map.getZoom() + d); };

  RP.M = M;
})();
