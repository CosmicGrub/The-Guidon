// diet-routekeys.mjs --root <variants dir> --variant seedinert : which seed keys does each route first touch (and what did the parse cost)?
import { chromium } from "playwright";
import { serve } from "../server.mjs";
import { resolve } from "node:path";
import { seedProfile, PROBE_INIT } from "./diet-common.mjs";
const argv = process.argv.slice(2);
const opt = (n, d) => { const i = argv.indexOf("--" + n); return i >= 0 ? argv[i + 1] : d; };
const ROOT = resolve(opt("root")), V = opt("variant", "seedinert");
const { server, url } = await serve(ROOT);
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1280, height: 880 }, serviceWorkers: "block" });
const page = await ctx.newPage();
await page.addInitScript(PROBE_INIT);
await page.addInitScript(() => { window.__seedTrace = []; });
const base = url + V + "/";
await seedProfile(page, base);
await page.goto(base + "index.html", { waitUntil: "load" });
await page.waitForFunction(() => window.__diet && window.__diet.homeAt, null, { timeout: 60000 });
await page.waitForTimeout(1500);
const routes = await page.evaluate(() => window.G.routes.map((r) => r.hash));
const rows = [];
let seen = new Set(await page.evaluate(() => window.__seedTrace.map((e) => e.k)));
rows.push({ route: "#/home (boot)", keys: [...seen].map((k) => k), note: "all keys touched through Home + 1.5 s" });
for (const h of routes) {
  if (h === "#/home") continue;
  const before = await page.evaluate(() => window.__seedTrace.length);
  await page.evaluate((x) => { location.hash = x; }, h);
  await page.waitForTimeout(700);
  const added = await page.evaluate((n) => window.__seedTrace.slice(n).map((e) => e.k + "(" + e.ms + "ms)"), before);
  rows.push({ route: h, keys: added });
}
for (const r of rows) console.log(r.route.padEnd(22), r.keys.length ? r.keys.join(", ") : "-", r.note ? " // " + r.note : "");
const sizes = await page.evaluate(() => window.__seedTrace.map((e) => e.k + ":" + e.ms));
console.log("\nparse ms per key (first access, 1x, this machine under load):", sizes.join(" "));
await browser.close();
server.close();
