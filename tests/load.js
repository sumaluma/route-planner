// Loads the app's plain scripts into a Node sandbox for unit tests.
const fs = require("fs"), path = require("path"), vm = require("vm");
module.exports = function load(files) {
  const ctx = { console, setTimeout, clearTimeout, Promise, fetch: async () => ({ ok: false }), navigator: { userAgent: "node", onLine: true },
    localStorage: (() => { const m = new Map(); return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k) }; })(),
    addEventListener() {}, document: { getElementById: () => null, addEventListener() {} }, matchMedia: () => ({ matches: false }) };
  ctx.window = ctx; ctx.self = ctx;
  vm.createContext(ctx);
  for (const f of files) vm.runInContext(fs.readFileSync(path.join(__dirname, "..", "js", f), "utf8"), ctx, { filename: f });
  return ctx.RP;
};
