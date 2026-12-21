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
    map.on("dragstart", () => opts.onUserMove && opts.onUserMove());
    el.addEventListener("wheel", () => opts.onUserMove && opts.onUserMove(), { passive: true });
    el.addEventListener("touchstart", e => { if (e.touches.length > 1 && opts.onUserMove) opts.onUserMove(); }, { passive: true });
    map.on("zoomend", () => { placeZoom(); declutter(); });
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

  // draw({stops, extras, nextIdx, selId, ok: Set, pickable: fn})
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
    if (rest.length > 1) {
      L.polyline(rest.map(ll), { color: css("--route-halo") || "#fff", weight: 8, opacity: 0.9, interactive: false }).addTo(routeLayer);
      L.polyline(rest.map(ll), { color: css("--primary") || "#1f5bd8", weight: 4.5, opacity: 0.95, dashArray: "1 9", lineCap: "round", interactive: false }).addTo(routeLayer);
      L.polyline(rest.map(ll), { color: css("--primary") || "#1f5bd8", weight: 3, opacity: 0.55, interactive: false }).addTo(routeLayer);
    }
    for (const o of onMap) {
      const s = o.s, kind = s.failed ? "failed" : s.done ? "done" : "todo";
      const text = s.failed ? "✕" : s.done ? "✓" : String(o.i + 1);
      const moving = s.id === d.moving;
      const m = L.marker([s.lat, s.lng], {
        icon: pinIcon(kind + (moving ? " moving" : ""), text, s.last, s.id === d.selId, o.i === d.nextIdx, moving ? 0 : shiftFor(s.lat, s.lng)),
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
    const z = Math.max(map.getZoom(), 13);
    const p = map.project(m.getLatLng(), z);
    // Keep the pin in the part of the map the sheet doesn't cover.
    const visibleMid = (pad.top + (map.getSize().y - pad.bottom)) / 2;
    const shift = map.getSize().y / 2 - visibleMid;
    map.setView(map.unproject(p.add([-(pad.left / 2), shift]), z), z, { animate: true });
  };

  // ---------- Where am I (standalone; inside Claude the page can't ask for location) ----------
  M.canLocate = () => !P.inClaude && "geolocation" in navigator;
  M.locateMe = () => new Promise((res, rej) => {
    if (!M.canLocate()) { rej(new Error("Location isn't available here.")); return; }
    navigator.geolocation.getCurrentPosition(pos => {
      const ll = [pos.coords.latitude, pos.coords.longitude];
      if (meLayer) map.removeLayer(meLayer);
      meLayer = L.layerGroup([
        L.circle(ll, { radius: Math.min(pos.coords.accuracy || 50, 500), color: "#2a7cff", weight: 1, fillOpacity: 0.12, interactive: false }),
        L.circleMarker(ll, { radius: 7, color: "#fff", weight: 3, fillColor: "#2a7cff", fillOpacity: 1, interactive: false })
      ]).addTo(map);
      map.setView(ll, Math.max(map.getZoom(), 13), { animate: true });
      res({ lat: ll[0], lng: ll[1] });
    }, e => rej(new Error(e && e.code === 1 ? "Location permission was denied." : "Couldn't get your location.")), { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 });
  });

  M.zoom = d => { if (map) map.setZoom(map.getZoom() + d); };

  RP.M = M;
})();
