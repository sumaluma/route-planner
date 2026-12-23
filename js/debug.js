/* Debug checklist: what to try in each version, with Pass / Fail / Skip and a note for each,
   plus a report (checklist + device details + recent errors) to paste back when asking for changes. */
(() => {
  const { U, P } = RP;
  const D = {};
  const KEY = "install-route-planner:debug";

  // [id, area, what to do, what should happen]
  D.ITEMS = [
    ["open-claude", "Opening the app", "Open the page in the Claude app on your iPhone.", "The map fills the screen with the route sheet at the bottom. The top bar says Saved to your account (or Saves to your account)."],
    ["install", "Opening the app", "Open the standalone link in Safari, tap Share, then Add to Home Screen. Open it from the new icon.", "It opens full screen with no Safari bars, with the app icon and name."],
    ["offline", "Opening the app", "In the installed app, turn on Airplane Mode, close the app and open it again.", "The app and your route open. The built-in map shows instead of street tiles, and a note says you're offline."],
    ["update", "Opening the app", "After a new version is published, open the installed app.", "A message offers Reload, and after reloading the version number at the bottom of the sheet is the new one."],

    ["paste-list", "Adding jobs", "Copy the day's job list from Quickbase, tap + Add jobs, paste it, tap Build route.", "Every job is a stop, with the right name, window, address and phone. The number of jobs matches the N PROJECTS count."],
    ["paste-livetext", "Adding jobs", "Take screenshots of the job list, use Live Text (Copy All) on each, paste them one after another, Build route.", "Each job appears once, even where screenshots overlapped."],
    ["paste-local", "Adding jobs", "In Settings, set Reading job lists to On this phone, then build a route from pasted text.", "The route builds right away without Claude, and any field it couldn't find is listed in a Check these card."],
    ["screenshots", "Adding jobs", "Tap + Add jobs, Screenshots, and pick 2 or 3 job list screenshots.", "Every job comes out as its own stop with its own address, window and phone (none run together). Inside Claude, Claude reads them. In the installed app they're read on the phone with a progress bar, and the read text is kept in the Paste tab to fix and rebuild."],
    ["details", "Adding jobs", "With a route built, copy one job's detail page with its project items and paste it.", "The route stays. That stop gains Haul away (or No haul away) and any longer address or notes."],
    ["other-day", "Adding jobs", "With a route built, paste a list for a different day.", "A card asks whether to keep your route and list them as pickups, or start a route for that day. The question sits above the buttons and each button's words stay inside it."],
    ["count-alert", "Adding jobs", "Paste a list with one job left out (delete its lines before building).", "A red card says 1 job missing and names the count from the list."],
    ["add-stop", "Adding jobs", "Tap + Add jobs, then Type it in, and add a stop with an address.", "It's added at the end, its pin appears on the map within a few seconds."],
    ["draft", "Adding jobs", "Type in the paste box, close the app, open it again.", "Your text is still in the box."],
    ["job-kind", "Adding jobs", "Build a route that has a Work Order in it, then look at the stop list and the next-stop card.", "Every stop shows its Type from the job list (an INSTALL or WORK ORDER tag) before its window, and the Type is a chip on the cards. Edit shows and changes it."],
    ["check-jobs", "Adding jobs", "After building a route, look for jobs marked Check: on the stop, on its map pin (!) and in the jobs-to-check card at the top.", "Each says what the app isn't sure about (address, pin, window, phone, job type, status, store). Edit job opens the job with those fields marked. Fixing them, Looks right, or Move pin clears the mark, and it comes back if that detail changes."],

    ["times", "Route and timing", "Look at the arrival times for each stop.", "Times follow the windows: no stop is shown arriving before its window opens; late stops show Late by …"],
    ["optimize", "Route and timing", "Build a route whose list order isn't the best (or move a stop down). Look at the map and the top of the list.", "A green line with arrows shows the better order on the map, and a Better order card says what it saves and the order to drive. Use this order changes the list (Undo puts it back); Keep mine hides the line. When the order is already best, the list says so."],
    ["reorder", "Route and timing", "Open a stop and move it up or down.", "The numbers on the list and the map pins update."],
    ["timing-settings", "Route and timing", "In Settings, change Time at each stop and Start the day at.", "Arrival and finish times update."],

    ["navigate", "Working a stop", "Tap Navigate on the next stop (try each navigation app in Settings).", "The chosen maps app opens with the right address."],
    ["call", "Working a stop", "Tap Call on a stop.", "Installed app: the iPhone asks \"Call (number)?\" right over the customer list, and no other page opens. Inside Claude (which blocks phone links): a Call page opens in the browser and the iPhone asks there."],
    ["text", "Working a stop", "Tap Text on the next stop.", "Installed app: Messages opens with the On my way text and arrival time, and no other page opens. Inside Claude: a Text page opens in the browser, then Messages."],
    ["done", "Working a stop", "Mark the next stop done, then tap Undo.", "It turns gray with ✓ and the next stop moves up; Undo brings it back."],
    ["cant", "Working a stop", "Tap Can't complete this stop on the next stop, choose a reason.", "The stop shows a red ✕ with the reason and stops counting toward the route."],
    ["edit", "Working a stop", "Edit a stop and change its address.", "The pin moves to the new address."],
    ["delete", "Working a stop", "Edit a stop, Delete stop, confirm, then Undo.", "It's removed, and Undo puts it back where it was."],
    ["pickup", "Working a stop", "With other-day jobs listed, tap Add to route on one that's Scheduled.", "It joins the route where it adds the least driving."],

    ["pins", "Map", "Look at the pins.", "Numbered in route order, the next stop is larger, done stops gray, other-day jobs are dashed rings."],
    ["pin-place", "Map", "Check 3 pins against the real addresses.", "Each pin is on the right street, near the right block."],
    ["pin-card", "Map", "Tap a pin.", "A card shows the customer, window, arrival, address, phone and buttons that work."],
    ["gestures", "Map", "Drag, pinch to zoom, tap Fit.", "The map moves smoothly; Fit shows all stops above the sheet."],
    ["live-location", "Map", "In the installed app, tap the location button (above Fit) and allow Location and Motion & Orientation. Then drive a short way.", "A blue arrow shows where you are and turns as you drive, and the map follows it. Drag the map and it stops following (tap the button to follow again); tap it while it's following to turn location off. Left on, the arrow comes back when you reopen the app."],
    ["sheet", "Map", "Drag the sheet up and down, and tap its handle.", "It snaps to small, half and full height. The map stays usable when it's small."],
    ["unplaced", "Map", "Add a stop with a made-up address.", "It's marked Check and listed under jobs to check, with Find again and Place on map, and its drive times are marked as guesses."],

    ["reopen", "Saving", "Close the app and open it again.", "The same route, done marks and order."],
    ["sync", "Saving", "Inside Claude, change something on the phone, then open the page on a computer.", "The computer shows the change (after a moment)."],
    ["backup", "Saving", "Settings, Copy backup. Clear the route, then Restore with the copied text.", "The route comes back exactly."],
    ["clear", "Saving", "Clear the route, then Undo.", "The route comes back."],

    ["db-test", "Database (preview)", "In the installed app: + Add jobs, Database. Enter your Quickbase details, Test connection.", "It says how many jobs it found and which fields it matched, or a clear reason it couldn't connect."],

    ["dark", "Look and feel", "Switch the iPhone to Dark Mode.", "Everything is readable; the map and sheet go dark."],
    ["sun", "Look and feel", "Use the app outside in the truck.", "Text and buttons are readable and easy to hit."],
    ["no-zoom", "Look and feel", "Tap into the paste box, build a route, then open Edit job on a stop. Try to pinch or double-tap the list and the form.", "Nothing zooms in or slides sideways: the list and forms stay the same size and only scroll up and down. The map still zooms with two fingers."]
  ];

  D.load = () => Object.assign({ items: {}, notes: "", started: Date.now() }, U.storage.get(KEY, {}));
  D.save = s => U.storage.set(KEY, s);
  D.reset = () => U.storage.del(KEY);
  D.areas = () => [...new Set(D.ITEMS.map(i => i[1]))];
  D.counts = s => {
    const c = { pass: 0, fail: 0, skip: 0, todo: 0 };
    for (const [id] of D.ITEMS) c[(s.items[id] && s.items[id].r) || "todo"]++;
    return c;
  };

  // ---------- Device details ----------
  async function reach(url) {
    try { const r = await fetch(url, { method: "GET", cache: "no-store" }); return r.ok ? "ok" : "HTTP " + r.status; } catch (e) { return "unreachable"; }
  }
  function storageUse() {
    try {
      let n = 0; const keys = [];
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (!/^install-route-planner/.test(k)) continue;
        const v = localStorage.getItem(k) || "";
        n += v.length; keys.push(`${k.replace("install-route-planner:", "")} ${Math.round(v.length / 102.4) / 10} KB`);
      }
      return `${Math.round(n / 102.4) / 10} KB (${keys.join(", ") || "none"})`;
    } catch (e) { return "not available"; }
  }
  function liveLocation() {
    const M = RP.M;
    if (!M || !M.canLocate()) return P.inClaude ? "not available inside Claude" : "not supported here";
    const s = M.track.state();
    if (!s.on) return "off";
    const fix = s.fix ? `±${s.fix.acc} m, ${Math.round(s.fix.age / 1000)} s ago` : "no fix yet";
    return `on, ${s.follow ? "following" : "not following"}, ${fix}, direction: ${s.source || "unknown"}, compass ${s.compass ? "on" : s.compassOk ? "allowed" : "not allowed yet"}`;
  }
  D.diagnostics = async extra => {
    const sample = await P.samplePromise;
    const swCtl = !!(navigator.serviceWorker && navigator.serviceWorker.controller);
    const [addr, map] = await Promise.all([reach("addr/index.json"), reach("map/index.json")]);
    const rows = [
      ["Version", `${U.VERSION} (${U.VERSION_DATE})`],
      ["Running", P.modeLabel()],
      ["Claude reading", sample ? "available" : "not available"],
      ["Device", navigator.userAgent],
      ["Screen", `${window.innerWidth}×${window.innerHeight} @${window.devicePixelRatio || 1}x, ${matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"} mode`],
      ["Online", P.online() ? "yes" : "no"],
      ["Offline copy", swCtl ? "installed (service worker active)" : P.inClaude ? "not used inside Claude" : "not active"],
      ["Saved data", storageUse()],
      ["Street data", addr],
      ["Built-in map", map],
      ["Live location", liveLocation()],
      ["Screenshot reader", RP.S.ocrAvailable() ? (sample ? "Claude" : "on this phone (OCR)") : "not supported"]
    ];
    for (const [k, v] of Object.entries(extra || {})) rows.push([k, v]);
    return rows;
  };

  D.report = async (extra) => {
    const s = D.load(), c = D.counts(s);
    const lines = [`Install Route Planner, debug report`, `Checked ${new Date().toLocaleString()}`, ""];
    lines.push(`Results: ${c.pass} pass, ${c.fail} fail, ${c.skip} skipped, ${c.todo} not tried`, "");
    for (const area of D.areas()) {
      const items = D.ITEMS.filter(i => i[1] === area);
      lines.push(`## ${area}`);
      for (const [id, , what] of items) {
        const it = s.items[id] || {};
        const mark = { pass: "PASS", fail: "FAIL", skip: "SKIP" }[it.r] || "----";
        lines.push(`[${mark}] ${what}${it.note ? `\n       Note: ${it.note}` : ""}`);
      }
      lines.push("");
    }
    if (U.str(s.notes)) lines.push("## Changes I'd like", s.notes.trim(), "");
    lines.push("## Device");
    for (const [k, v] of await D.diagnostics(extra)) lines.push(`${k}: ${v}`);
    const errs = P.errors();
    lines.push("", `## Recent errors (${errs.length})`);
    for (const e of errs.slice(-15)) lines.push(`${new Date(e.t).toLocaleString()} [${e.kind}] v${e.v || "?"} ${e.msg}${e.extra ? " · " + e.extra : ""}`);
    if (!errs.length) lines.push("None");
    return lines.join("\n");
  };

  RP.D = D;
})();
