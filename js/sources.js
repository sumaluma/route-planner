/* Where job lists come from. Each source returns the same shape:
   {day, project_count, kind: "list"|"details", jobs: [...], parser: "claude"|"local"|"ocr"|"quickbase", warnings?}
   - Pasted text: read by Claude inside Claude, by the on-phone parser everywhere else (or when Claude can't).
   - Screenshots: read by Claude inside Claude; standalone, read on the phone with OCR, then the on-phone parser.
   - Database: a Quickbase report, read straight from the API (standalone only, preview). */
(() => {
  const { U, P, X } = RP;
  const S = {};

  const MSG = {
    unavailable: "Reading screenshots with Claude needs the Claude app. Paste the job list text instead, or use the installed app, which reads screenshots on the phone.",
    images_unavailable: "This view can't send screenshots to Claude. Paste the job list text instead.",
    not_granted: "Claude wasn't allowed to read your job list on this page. Reload the page and choose Allow to try again.",
    sampling_disabled: "Claude isn't available on this account, so job lists are read on the phone instead.",
    no_jobs_text: "No jobs were found in that text. Make sure you copied the job list itself, then try again.",
    rate_limited: "You've reached a Claude usage limit. Wait a little while, then try again.",
    session_expired: "Your Claude sign-in expired. Sign in again, then retry.",
    image_rejected: "One of those images couldn't be read. Use PNG or JPEG screenshots and try again.",
    no_jobs: "No jobs were found in those screenshots. Make sure the job cards are visible, then try again.",
    invalid_json: "Claude couldn't turn that into a job list. Try again, or paste the text instead.",
    ocr_failed: "The screenshots couldn't be read on this phone. Try clearer screenshots, or copy the text with Live Text and paste it.",
    too_long: "That's more text than one day's job list. Paste just the job list and try again.",
    empty: "Paste your job list into the box first.",
    generic: "Something went wrong reading that. Try again."
  };
  S.MSG = MSG;
  S.errMsg = e => (e && MSG[e.code]) || (e && e.message && !e.code ? e.message : MSG.generic);

  // Which reader handles pasted text. parser setting: "auto" | "local" | "claude".
  S.textReader = async parserSetting => {
    const sample = await P.samplePromise;
    if (parserSetting === "local" || !sample) return "local";
    return "claude";
  };

  // ---------- Pasted text ----------
  // Returns {data, via, fellBack}. Inside Claude in "auto", a Claude failure falls back to the phone parser.
  S.readText = async (raw, { parser = "auto", signal } = {}) => {
    const text = U.str(raw);
    if (!text) throw { code: "empty" };
    if (text.length > 60000) throw { code: "too_long" };
    const via = await S.textReader(parser);
    if (via === "local") {
      const data = X.readText(text);
      if (!data.jobs.length) throw { code: "no_jobs_text" };
      return { data, via: "local" };
    }
    const sample = await P.samplePromise;
    try {
      const data = await sample.json(X.TEXT_PROMPT(text), { signal });
      if (!data || !Array.isArray(data.jobs) || !data.jobs.length) throw { code: "no_jobs_text" };
      data.parser = "claude";
      return { data, via: "claude" };
    } catch (e) {
      if (e && (e.code === "cancelled" || e.name === "AbortError")) throw e;
      if (parser === "claude") throw e;
      P.log("claude", "Text read failed, used phone parser: " + ((e && (e.code || e.message)) || e));
      const data = X.readText(text);
      if (!data.jobs.length) throw e && e.code ? e : { code: "no_jobs_text" };
      return { data, via: "local", fellBack: e && e.code };
    }
  };

  // ---------- Screenshots ----------
  S.imageReader = async () => ((await P.samplePromise) ? "claude" : "ocr");

  S.readImagesClaude = async (files, { signal } = {}) => {
    const sample = await P.samplePromise;
    if (!sample) throw { code: "unavailable" };
    const lim = await P.sampleLimits;
    if (!lim || !lim.images) throw { code: "images_unavailable" };
    if (files.length > lim.images.maxCount) throw { message: `Pick up to ${lim.images.maxCount} screenshots at a time.` };
    const data = await sample.json(X.EXTRACT_PROMPT, { images: files, signal, modelTier: "complex" });
    if (!data || !Array.isArray(data.jobs) || !data.jobs.length) throw { code: "no_jobs" };
    data.parser = "claude";
    return { data, via: "claude" };
  };

  // On-phone OCR (Tesseract, bundled in vendor/). Loaded the first time it's needed.
  let tessP = null, workerP = null;
  const abs = p => new URL(p, location.href).href;
  function loadTesseract() {
    if (window.Tesseract) return Promise.resolve(window.Tesseract);
    if (!tessP) tessP = new Promise((res, rej) => {
      const s = document.createElement("script");
      s.src = "vendor/tesseract/tesseract.min.js";
      s.onload = () => (window.Tesseract ? res(window.Tesseract) : rej(new Error("OCR didn't load")));
      s.onerror = () => { tessP = null; rej(new Error("OCR files are missing")); };
      document.head.appendChild(s);
    });
    return tessP;
  }
  let ocrProgress = () => {};
  async function ocrWorker() {
    if (!workerP) workerP = (async () => {
      const T = await loadTesseract();
      return T.createWorker("eng", 1, {
        workerPath: abs("vendor/tesseract/worker.min.js"),
        corePath: abs("vendor/tesseract/core/"),
        langPath: abs("vendor/tesseract/lang/"),
        gzip: true,
        workerBlobURL: false,
        logger: m => ocrProgress(m)
      });
    })().catch(e => { workerP = null; throw e; });
    return workerP;
  }
  // The OCR files ship with the installed app only (the Claude page can't serve its language file).
  S.ocrAvailable = () => !P.inClaude && typeof Worker === "function" && typeof WebAssembly === "object";

  // Screenshots are tall and narrow; OCR reads them better a little larger and in grayscale.
  async function prepImage(file) {
    try {
      const bmp = await createImageBitmap(file);
      const scale = bmp.width < 900 ? 2 : 1;
      const c = document.createElement("canvas");
      c.width = bmp.width * scale; c.height = bmp.height * scale;
      const g = c.getContext("2d");
      g.filter = "grayscale(1) contrast(1.2)";
      g.drawImage(bmp, 0, 0, c.width, c.height);
      return c;
    } catch (e) { return file; }
  }

  // onProgress({i, n, pct, stage})
  S.readImagesOCR = async (files, { signal, onProgress = () => {} } = {}) => {
    if (!S.ocrAvailable()) throw { code: "ocr_failed" };
    const n = files.length, texts = [];
    let i = 0;
    ocrProgress = m => {
      if (!m) return;
      const stage = /load|init/i.test(m.status || "") ? "Getting the reader ready" : "Reading";
      onProgress({ i, n, pct: Math.round((m.progress || 0) * 100), stage });
    };
    onProgress({ i: 0, n, pct: 0, stage: "Getting the reader ready" });
    let worker;
    try { worker = await ocrWorker(); } catch (e) { P.log("ocr", "Load failed: " + (e && e.message)); throw { code: "ocr_failed" }; }
    for (i = 0; i < n; i++) {
      if (signal && signal.aborted) throw { code: "cancelled" };
      onProgress({ i, n, pct: 0, stage: "Reading" });
      try {
        const img = await prepImage(files[i]);
        const r = await worker.recognize(img);
        texts.push(U.str(r && r.data && r.data.text));
      } catch (e) {
        P.log("ocr", "Recognize failed: " + (e && (e.message || e)));
        throw { code: "ocr_failed" };
      }
    }
    if (signal && signal.aborted) throw { code: "cancelled" };
    const text = texts.join("\n\n");
    const data = X.readText(text);
    data.parser = "ocr";
    if (!data.jobs.length) throw { code: "no_jobs", text };
    return { data, via: "ocr", text };
  };

  S.readImages = async (files, opts = {}) => ((await S.imageReader()) === "claude" ? S.readImagesClaude(files, opts) : S.readImagesOCR(files, opts));

  // ---------- Database: Quickbase (preview) ----------
  // Settings stay on this phone only: never synced, never in a backup.
  const QB_KEY = "install-route-planner:qb";
  const qb = {};
  qb.get = () => Object.assign({ realm: "", token: "", tableId: "", reportId: "" }, U.storage.get(QB_KEY, {}));
  qb.set = cfg => U.storage.set(QB_KEY, { realm: U.str(cfg.realm), token: U.str(cfg.token), tableId: U.str(cfg.tableId), reportId: U.str(cfg.reportId) });
  qb.clear = () => U.storage.del(QB_KEY);
  qb.ready = cfg => !!(cfg.realm && cfg.token && cfg.tableId && cfg.reportId);
  // Inside Claude the page can't reach other websites, so the database only works in the installed app.
  qb.blockedHere = () => P.inClaude;

  // A Quickbase value can be text, a number, a list, or an object (address, user).
  const qbText = v => {
    if (v == null) return "";
    if (Array.isArray(v)) return v.map(qbText).filter(Boolean).join(", ");
    if (typeof v === "object") {
      if ("street1" in v || "city" in v) return [v.street1, v.street2, v.city, [v.state, v.zip].filter(Boolean).join(" ")].map(U.str).filter(Boolean).join(", ");
      return U.str(v.name || v.email || v.value || "");
    }
    if (typeof v === "boolean") return v ? "Yes" : "No";
    return U.str(v);
  };
  // Pairs each column of the report with a field the app knows, by its label.
  qb.fieldMap = fields => {
    const map = {};
    for (const f of fields || []) {
      const label = U.str(f.label);
      let k = X.labelOf(label);
      if (/window|arrival|time slot/i.test(label) && /\bstart|\bfrom|\bbegin/i.test(label)) k = "windowStart";
      else if (/window|arrival|time slot/i.test(label) && /\bend|\bto\b|\buntil/i.test(label)) k = "windowEnd";
      else if (!k && /client|customer/i.test(label) && /name/i.test(label)) k = "client";
      else if (!k && /address/i.test(label)) k = "address";
      else if (!k && /haul/i.test(label)) k = "haul";
      else if (!k && /status/i.test(label)) k = "status";
      if (k && !Object.values(map).includes(k)) map[f.id] = k;
    }
    return map;
  };
  qb.toData = json => {
    const map = qb.fieldMap(json && json.fields);
    const jobs = [];
    for (const rec of (json && json.data) || []) {
      const f = {};
      for (const [id, cell] of Object.entries(rec)) {
        const k = map[id];
        if (k) f[k] = qbText(cell && typeof cell === "object" && "value" in cell ? cell.value : cell);
      }
      if (f.windowStart || f.windowEnd) f.window = `${f.windowStart || ""}-${f.windowEnd || ""}`;
      const j = X.jobFromFields(f, "");
      if (j.client || j.address) jobs.push(j);
    }
    const days = [...new Set(jobs.map(j => j.day).filter(Boolean))];
    return { day: days.length === 1 ? days[0] : "", project_count: jobs.length, kind: "list", jobs, parser: "quickbase", mapped: Object.values(map) };
  };
  qb.request = async (cfg, { signal } = {}) => {
    if (qb.blockedHere()) throw { message: "The database connection works in the installed app only. Inside Claude, pages can't reach other websites." };
    if (!qb.ready(cfg)) throw { message: "Fill in all four database settings first." };
    if (!P.online()) throw { message: "You're offline. Connect to the internet and try again." };
    let r;
    try {
      r = await fetch(`https://api.quickbase.com/v1/reports/${encodeURIComponent(cfg.reportId)}/run?tableId=${encodeURIComponent(cfg.tableId)}&top=500`, {
        method: "POST", signal,
        headers: {
          "QB-Realm-Hostname": cfg.realm.replace(/^https?:\/\//, "").replace(/\/.*$/, ""),
          "Authorization": "QB-USER-TOKEN " + cfg.token,
          "Content-Type": "application/json"
        }
      });
    } catch (e) {
      if (e && e.name === "AbortError") throw { code: "cancelled" };
      throw { message: "Couldn't reach Quickbase. If you're online, the browser may be blocking it (CORS); see the README's database section." };
    }
    let body = null;
    try { body = await r.json(); } catch (e) {}
    if (!r.ok) {
      const why = body && (body.message || body.description) ? `${body.message || ""} ${body.description || ""}`.trim() : `HTTP ${r.status}`;
      throw { message: r.status === 401 || r.status === 403 ? `Quickbase refused the token (${why}). Check the token and its app access.` : `Quickbase answered: ${why}` };
    }
    return body;
  };
  qb.test = async cfg => {
    const body = await qb.request(cfg);
    const data = qb.toData(body);
    const want = ["client", "address", "window", "phone"];
    const have = new Set(data.mapped.concat(data.mapped.includes("windowStart") ? ["window"] : []));
    return { count: (body.data || []).length, jobs: data.jobs.length, missing: want.filter(k => !have.has(k)), labels: (body.fields || []).map(f => f.label) };
  };
  qb.fetchJobs = async (cfg, opts) => qb.toData(await qb.request(cfg, opts));
  S.qb = qb;

  RP.S = S;
})();
