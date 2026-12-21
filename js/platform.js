/* Where the app is running and what it can use there.
   Inside Claude: Claude reads job lists and screenshots, and routes are saved to the viewer's Claude account.
   Standalone (home-screen app or any web host): everything runs on the phone; data stays in this browser. */
(() => {
  const { U } = RP;
  const P = {};

  P.inClaude = !!(window.claude && typeof window.claude.use === "function");
  P.isStandaloneDisplay = (() => {
    try { return window.matchMedia("(display-mode: standalone)").matches || navigator.standalone === true; } catch (e) { return false; }
  })();
  P.mode = P.inClaude ? "claude" : (P.isStandaloneDisplay ? "installed" : "browser");
  P.modeLabel = () => ({ claude: "Inside Claude", installed: "Installed app", browser: "Web browser" }[P.mode]);

  // ---------- Error log: kept on this phone so a problem can be reported with the debug checklist ----------
  const LOG_KEY = "install-route-planner:log";
  P.log = (kind, msg, extra) => {
    const list = U.storage.get(LOG_KEY, []);
    list.push({ t: Date.now(), kind, msg: String(msg).slice(0, 400), extra: extra ? String(extra).slice(0, 400) : undefined, v: U.VERSION });
    U.storage.set(LOG_KEY, list.slice(-40));
  };
  P.errors = () => U.storage.get(LOG_KEY, []);
  P.clearErrors = () => U.storage.del(LOG_KEY);
  window.addEventListener("error", e => P.log("error", e.message || "Script error", e.filename ? `${e.filename}:${e.lineno}` : ""));
  window.addEventListener("unhandledrejection", e => {
    const r = e.reason;
    if (r && (r.name === "AbortError" || r.code === "cancelled")) return;
    P.log("promise", (r && (r.message || r.code)) || String(r));
  });

  // ---------- Claude features (only inside Claude) ----------
  P.samplePromise = P.inClaude
    ? Promise.resolve(window.claude.use("sample")).catch(() => null)
    : Promise.resolve(null);
  P.sampleLimits = P.samplePromise.then(s => (s && s.limits ? s.limits().catch(() => null) : null)).catch(() => null);

  // ---------- Cloud copy of the route (Claude account, private to the viewer) ----------
  // Hooks set by the app: getBody() -> what to save, getLocalAt() -> savedAt of the local copy,
  // onRemote(data, first) -> adopt a newer copy, canAdopt() -> false while a form or read is open.
  const cloud = { ref: null, ready: false, status: "", busy: false, dirty: false, timer: null, retries: 0, lastSaved: 0, pulling: false, hooks: null };
  P.cloud = cloud;
  P.onSaveStatus = () => {};
  function setStatus(s) { if (s !== undefined) cloud.status = s; P.onSaveStatus(cloud.status, cloud.lastSaved); }

  P.queueCloudSave = () => {
    if (!cloud.ref) return;
    cloud.dirty = true;
    cloud.retries = 0;
    clearTimeout(cloud.timer);
    cloud.timer = setTimeout(flush, 800);
  };
  async function flush() {
    if (!cloud.ref || !cloud.ready || cloud.busy || !cloud.dirty) return;
    cloud.busy = true; cloud.dirty = false;
    setStatus("saving");
    let retry = false;
    try {
      await cloud.ref.set(U.clone(cloud.hooks.getBody()));
      cloud.lastSaved = Date.now();
      setStatus("saved");
    } catch (e) {
      const code = e && e.code;
      P.log("cloud", "Save failed: " + (code || e));
      if ((code === "unavailable" || code === "resource_exhausted") && cloud.retries < 4) {
        cloud.retries++; cloud.dirty = true; retry = true;
        setStatus("offline");
        setTimeout(flush, 4000 * cloud.retries + Math.random() * 2000);
      } else if (code === "unavailable" || code === "resource_exhausted") {
        setStatus("offline");
      } else {
        cloud.ref = null;   // no permission or store full: keep using the phone copy
        setStatus("local");
      }
    } finally {
      cloud.busy = false;
      if (!retry && cloud.dirty) flush();
    }
  }
  async function pull(first) {
    if (!cloud.ref || cloud.pulling) return;
    cloud.pulling = true;
    let d = null, ok = true;
    try {
      const snap = await Promise.race([
        cloud.ref.get(),
        new Promise((_, reject) => setTimeout(() => reject({ code: "unavailable" }), 10000))
      ]);
      d = snap && snap.exists ? U.clone(snap.data()) : null;
    } catch (e) { ok = false; }
    cloud.pulling = false;
    cloud.ready = true;
    if (!ok) { setStatus("offline"); if (cloud.dirty) flush(); return; }
    const remoteAt = d && Number.isFinite(d.savedAt) ? d.savedAt : 0;
    const localAt = cloud.hooks.getLocalAt() || 0;
    if (d && remoteAt > localAt) {
      cloud.lastSaved = remoteAt;
      setStatus("saved");
      if (cloud.hooks.canAdopt()) cloud.hooks.onRemote(d, first);
    } else if (localAt > remoteAt) {
      cloud.dirty = true;
      flush();
    } else {
      if (d) cloud.lastSaved = remoteAt;
      setStatus(d ? "saved" : "ready");
      if (cloud.dirty) flush();
    }
  }
  P.initCloud = async hooks => {
    cloud.hooks = hooks;
    if (!P.inClaude) { setStatus("device"); return; }
    let db = null, user = null, uid = null;
    try {
      [db, user] = await Promise.all([
        Promise.resolve(window.claude.use("db")).catch(() => null),
        Promise.resolve(window.claude.use("user")).catch(() => null)
      ]);
      if (db && user && typeof user.id === "function") uid = await user.id();
    } catch (e) {}
    if (!db || !uid) { setStatus("local"); return; }
    try { cloud.ref = db.doc("data/users/" + uid + "/planner"); } catch (e) { setStatus("local"); return; }
    await pull(true);
    document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") pull(false); });
  };

  // ---------- Offline support for the standalone app ----------
  P.registerSW = () => {
    if (P.inClaude || !("serviceWorker" in navigator)) return;
    if (!(location.protocol === "https:" || location.hostname === "localhost" || location.hostname === "127.0.0.1")) return;
    try {
      navigator.serviceWorker.register("sw.js").then(reg => {
        reg.addEventListener("updatefound", () => {
          const w = reg.installing;
          if (w) w.addEventListener("statechange", () => {
            if (w.state === "installed" && navigator.serviceWorker.controller) P.onUpdateReady && P.onUpdateReady();
          });
        });
      }).catch(e => P.log("sw", "Service worker failed: " + (e && e.message)));
    } catch (e) {}
  };

  P.online = () => navigator.onLine !== false;

  RP.P = P;
})();
