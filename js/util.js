/* Install Route Planner — shared helpers.
   Plain script (no build step). Everything hangs off window.RP so each file can be read on its own. */
window.RP = window.RP || {};
(() => {
  const U = {};

  U.VERSION = "14.4";
  U.VERSION_DATE = "Dec 21, 2026";
  // Web address of the hosted app (for example https://name.github.io/route-planner/).
  // Inside Claude, Call and Text go through its contact.html page, because the Claude app
  // won't open phone links from a page. Leave empty to use the copy-and-paste panel instead.
  U.SITE = "https://sumaluma.github.io/route-planner/";

  U.$ = id => document.getElementById(id);
  U.mkId = () => Math.random().toString(36).slice(2, 10);
  U.str = v => (v == null ? "" : String(v)).trim();
  U.esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  U.num = v => {
    if (v === null || v === undefined || v === "") return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  };
  U.validLatLng = (lat, lng) => lat != null && lng != null && Number.isFinite(lat) && Number.isFinite(lng) &&
    Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && !(lat === 0 && lng === 0);
  U.clone = o => JSON.parse(JSON.stringify(o));

  // "9am", "9:30 AM", "12pm", "noon", "14:00" -> minutes after midnight
  U.parseTime = s => {
    if (s == null) return null;
    const raw = String(s).trim().toLowerCase();
    if (!raw) return null;
    if (/^noon$/.test(raw)) return 720;
    if (/^midnight$/.test(raw)) return 0;
    const m = raw.replace(/\s+/g, "").replace(/\./g, "").match(/^(\d{1,2})(?::?(\d{2}))?(a|am|p|pm)?$/);
    if (!m) return null;
    let h = +m[1];
    const mi = +(m[2] || 0);
    const ap = m[3];
    if (ap) {
      if (h < 1 || h > 12) return null;
      if (ap[0] === "p" && h < 12) h += 12;
      if (ap[0] === "a" && h === 12) h = 0;
    }
    if (h > 23 || mi > 59) return null;
    return h * 60 + mi;
  };
  U.fmt = min => {
    if (min == null || !Number.isFinite(min)) return "?";
    min = Math.round(min);
    const h = Math.floor(min / 60) % 24;
    const m = ((min % 60) + 60) % 60;
    const ap = h >= 12 ? "pm" : "am";
    const hh = h % 12 || 12;
    return m ? `${hh}:${String(m).padStart(2, "0")}${ap}` : `${hh}${ap}`;
  };
  U.toInputTime = min => {
    if (min == null) return "";
    const h = Math.floor(min / 60) % 24, m = min % 60;
    return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
  };
  U.dur = m => {
    m = Math.max(0, Math.round(m));
    if (m < 60) return `${m} min`;
    const h = Math.floor(m / 60), r = m % 60;
    return r ? `${h} h ${r} min` : `${h} h`;
  };
  U.nowMin = () => { const d = new Date(); return d.getHours() * 60 + d.getMinutes(); };
  U.WEEK = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  U.cleanDay = d => {
    const m = U.str(d).match(/\b(mon|tues?|wed(?:nes)?|thu(?:rs?)?|fri|sat(?:ur)?|sun)(?:day)?\b/i);
    if (!m) return "";
    const k = m[1].slice(0, 3).toLowerCase();
    return { mon: "Monday", tue: "Tuesday", wed: "Wednesday", thu: "Thursday", fri: "Friday", sat: "Saturday", sun: "Sunday" }[k] || "";
  };
  U.todayName = () => U.WEEK[new Date().getDay()];

  // "VIRGINIA MCCARTHY" -> "Virginia McCarthy"; keeps Jr / II / O'Brien / Smith-Jones readable.
  U.nameCase = s => U.str(s).toLowerCase().replace(/[a-z][a-z']*/g, w => {
    if (/^(ii|iii|iv)$/.test(w)) return w.toUpperCase();
    let out = w[0].toUpperCase() + w.slice(1);
    out = out.replace(/^Mc([a-z])/, (_, c) => "Mc" + c.toUpperCase()).replace(/^O'([a-z])/, (_, c) => "O'" + c.toUpperCase());
    return out;
  });
  U.lastFrom = client => {
    const parts = U.str(client).replace(/[,]?\s+\b(jr|sr|ii|iii|iv)\.?$/i, "").trim().split(/\s+/);
    return parts[parts.length - 1] || U.str(client);
  };
  U.firstName = st => {
    const f = (st.client || "").split(/\s+/)[0] || "";
    if (!f || f.toLowerCase() === (st.last || "").toLowerCase()) return "";
    return f[0].toUpperCase() + f.slice(1).toLowerCase();
  };

  // Street part of an address, lower-cased and with common words shortened, for matching.
  U.normAddr = a => U.str(a).toLowerCase().split(",")[0]
    .replace(/[^a-z0-9 ]/g, " ")
    .replace(/\bnorth\b/g, "n").replace(/\bsouth\b/g, "s").replace(/\beast\b/g, "e").replace(/\bwest\b/g, "w")
    .replace(/\bstreet\b/g, "st").replace(/\bavenue\b/g, "ave").replace(/\bterrace\b/g, "ter").replace(/\bboulevard\b/g, "blvd")
    .replace(/\s+/g, " ").trim();
  U.streetKey = a => U.normAddr(a).split(" ").slice(0, 2).join(" ");

  // "600 2ND AVE NE, SAINT PETERSBURG, FL 33701" -> "600 2nd Ave NE, Saint Petersburg, FL 33701"
  U.addressCase = a => {
    const s = U.str(a);
    if (!s || /[a-z]/.test(s)) return s;   // already mixed case: leave it as typed
    return s.toLowerCase().replace(/[a-z0-9][a-z0-9'.]*/g, w => {
      if (/^(n|s|e|w|ne|nw|se|sw|fl|us|sr|cr|po|apt|ste)$/.test(w)) return /^(apt|ste)$/.test(w) ? w[0].toUpperCase() + w.slice(1) : w.toUpperCase();
      if (/^\d/.test(w)) return w;   // 2nd, 33701
      return w[0].toUpperCase() + w.slice(1);
    });
  };

  U.phoneParts = p => {
    const s = U.str(p);
    const m = s.match(/^(.*?)(?:\s*(?:x|ext\.?|extension)\s*(\d+))\s*$/i);
    const main = m ? m[1] : s;
    let d = main.replace(/\D/g, "");
    if (d.length === 10) d = "1" + d;
    return { d, ext: m ? m[2] : "" };
  };
  U.telHref = p => {
    const { d, ext } = U.phoneParts(p);
    if (d.length < 7) return null;
    return "tel:" + (d.length === 11 ? "+" : "") + d + (ext ? "," + ext : "");
  };
  // Link to the hosted contact.html hand-off page; null when no site is set.
  U.bridgeHref = (kind, p, body) => {
    if (!U.SITE) return null;
    const { d, ext } = U.phoneParts(p);
    if (d.length < 7 || d.length > 15) return null;
    const num = (d.length === 11 ? "+" : "") + d + (ext ? "," + ext : "");
    return U.SITE.replace(/\/*$/, "/") + "contact.html#" + kind + "/" + num + (kind === "text" ? "/" + encodeURIComponent(body || "") : "");
  };
  U.smsHref = (p, body) => {
    const { d } = U.phoneParts(p);
    if (d.length < 7) return null;
    // iPhone reads "&body=", Android "?body="; pick by device.
    const sep = /android/i.test(navigator.userAgent) ? "?" : "&";
    return "sms:" + (d.length === 11 ? "+" : "") + d + sep + "body=" + encodeURIComponent(body);
  };

  // Navigation links for the app the person picked in Settings.
  U.nav = {
    to(app, a) {
      const q = encodeURIComponent(a);
      if (app === "google") return `https://www.google.com/maps/dir/?api=1&destination=${q}&travelmode=driving`;
      if (app === "waze") return `https://waze.com/ul?q=${q}&navigate=yes`;
      return `https://maps.apple.com/?daddr=${q}&dirflg=d`;
    },
    leg(app, a, b) {
      if (app === "google") return `https://www.google.com/maps/dir/?api=1&origin=${encodeURIComponent(a)}&destination=${encodeURIComponent(b)}&travelmode=driving`;
      if (app === "waze") return U.nav.to("waze", b);
      return `https://maps.apple.com/?saddr=${encodeURIComponent(a)}&daddr=${encodeURIComponent(b)}&dirflg=d`;
    },
    route(app, list) {
      if (!list.length) return "";
      if (app === "google") {
        const dest = list[list.length - 1], way = list.slice(0, -1).slice(0, 9);
        return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(dest)}${way.length ? "&waypoints=" + way.map(encodeURIComponent).join("%7C") : ""}&travelmode=driving`;
      }
      if (app === "waze") return U.nav.to("waze", list[0]);   // Waze takes one stop at a time
      return `https://maps.apple.com/?daddr=${list.map(encodeURIComponent).join("+to:")}&dirflg=d`;
    },
    name: app => ({ google: "Google Maps", waze: "Waze" }[app] || "Apple Maps")
  };

  U.haulVal = v => {
    if (v === true || v === false) return v;
    const s = U.str(v).toLowerCase();
    if (/^(true|yes|y|checked|✓|✔|x|1)$/.test(s)) return true;
    if (/^(false|no|n|unchecked|0|none)$/.test(s)) return false;
    return null;
  };

  U.storage = {
    get(k, fallback) { try { const v = localStorage.getItem(k); return v == null ? fallback : JSON.parse(v); } catch (e) { return fallback; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } },
    getRaw(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    setRaw(k, v) { try { localStorage.setItem(k, v); return true; } catch (e) { return false; } },
    del(k) { try { localStorage.removeItem(k); } catch (e) {} }
  };

  U.debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
  U.sleep = ms => new Promise(r => setTimeout(r, ms));

  RP.U = U;
})();
