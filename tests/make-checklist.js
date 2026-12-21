// Writes DEBUG_CHECKLIST.md from the same list the app shows (js/debug.js). Run: node tests/make-checklist.js
const fs = require("fs"), path = require("path");
const RP = require("./load")(["util.js", "platform.js", "geo.js", "parse.js", "plan.js", "sources.js", "debug.js"]);
const { D, U } = RP;
const out = [
  `# Debug checklist: Install Route Planner v${U.VERSION} (${U.VERSION_DATE})`, "",
  "The same list is built into the app: open the route sheet, scroll to the bottom and tap **Debug checklist** (or Settings, Debug checklist).",
  "In the app, mark each item Pass, Fail or Skip, add a note, then tap **Copy report** and paste the report to Claude with the changes you want.",
  "The report includes your marks and notes plus device details and recent errors, which makes problems much faster to fix.", "",
  "On paper: mark each box `[x]` pass, `[!]` fail (and say what happened), or `[-]` skipped.", ""
];
for (const area of D.areas()) {
  out.push(`## ${area}`, "");
  for (const [id, a, what, expect] of D.ITEMS.filter(i => i[1] === area)) {
    out.push(`- [ ] **${what}**  `, `  Should: ${expect}  `, `  Note: `, "");
  }
}
out.push("## Changes I'd like in the next version", "", "1. ", "2. ", "3. ", "");
fs.writeFileSync(path.join(__dirname, "..", "DEBUG_CHECKLIST.md"), out.join("\n"));
console.log(`Wrote ${D.ITEMS.length} items`);
