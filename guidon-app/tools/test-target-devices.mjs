/**
 * Owner's-device suite (2026-12-19): every screen of GUIDON on the two phones
 * the owner actually carries, plus a benchmark of each.
 *
 *   Galaxy Z Fold5 (Android, SM-F946): cover screen and inner screen, both
 *     orientations, as the installed app (APK) sees them.
 *   iPhone 17 Pro Max (iOS, Safari Home Screen app): portrait and landscape.
 *
 * Every G.routes screen is opened on every profile and must:
 *   - draw (testkit.waitForRoute's "really rendered" proof);
 *   - not scroll sideways (document wider than the screen = a clipped or
 *     overflowing layout, the class of bug the Fold cover audit found);
 *   - not log a console error or an uncaught page error.
 * Those are the gate. The benchmark is recorded, not gated: cold boot time
 * and every screen's open time at the profile's CPU throttle, written to
 * artifacts/devices/<profile>.json and summarised in
 * artifacts/devices/summary.md, so a slow screen shows up beside the device
 * it is slow on. Budgets in BUDGET_MS are printed as WARN lines when crossed.
 *
 * Engine honesty: this suite runs Chromium for every profile (one browser per
 * suite, lint-ci-matrix rule (c)). That is the Fold's real engine (Samsung's
 * WebView is Chromium). For the iPhone it is the right SIZE, touch model and
 * user agent but not WebKit; WebKit itself is covered by
 * tools/verify-ios-webkit.mjs (which now includes iphone-17-pro-max) and the
 * iOS Simulator job in ios.yml (which now boots an iPhone 17 Pro Max).
 *
 * Fold5 sizes are the real CSS viewport at Samsung's default display zoom:
 * cover 904x2316 px and inner 1812x2176 px at a device pixel ratio of 2.625,
 * less the 24 px status bar the APK keeps. Playwright ships Fold6/Fold7
 * descriptors, not a Fold5, so these are written out by hand. The iPhone
 * profiles come from Playwright's own "iPhone 17 Pro Max" descriptors.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { devices } from "playwright";
import { bootApp, waitForRoute, check, ok, bad, finish, PERSONAL_PROFILE } from "./testkit.mjs";

const FOLD5_UA = "Mozilla/5.0 (Linux; Android 14; SM-F946U) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";
const fold = (width, height) => ({ viewport: { width, height }, screen: { width, height: height + 24 }, deviceScaleFactor: 2.625, isMobile: true, hasTouch: true, userAgent: FOLD5_UA });
const iphone = (d) => ({ viewport: d.viewport, screen: d.screen, deviceScaleFactor: d.deviceScaleFactor, isMobile: d.isMobile, hasTouch: d.hasTouch, userAgent: d.userAgent });

// cpu: the Chrome DevTools CPU-throttle rate the benchmark runs at. The Fold5
// (Snapdragon 8 Gen 2) and the iPhone 17 Pro Max (A19 Pro) are both fast
// phones; 2x on a CI runner is a fair stand-in for "a phone, not a desktop".
const PROFILES = [
  { name: "fold5-cover-portrait", device: "Galaxy Z Fold5 cover", ...fold(344, 858), cpu: 2 },
  { name: "fold5-cover-landscape", device: "Galaxy Z Fold5 cover", ...fold(882, 320), cpu: 2 },
  { name: "fold5-inner-portrait", device: "Galaxy Z Fold5 inner", ...fold(690, 805), cpu: 2 },
  { name: "fold5-inner-landscape", device: "Galaxy Z Fold5 inner", ...fold(829, 666), cpu: 2 },
  { name: "iphone17promax-portrait", device: "iPhone 17 Pro Max", ...iphone(devices["iPhone 17 Pro Max"]), cpu: 2 },
  { name: "iphone17promax-landscape", device: "iPhone 17 Pro Max", ...iphone(devices["iPhone 17 Pro Max landscape"]), cpu: 2 },
];

// Informational budgets (WARN, not FAIL): a screen that takes longer than
// this to open on a fast phone is worth a look. Boot is measured from
// navigation start to the first drawn screen.
const BUDGET_MS = { boot: 3000, route: 800 };

const OUT = "artifacts/devices";
mkdirSync(OUT, { recursive: true });
const ONLY = (process.argv.find((a) => a.startsWith("--only=")) || "").slice(7);
const profiles = ONLY ? PROFILES.filter((p) => p.name.includes(ONLY)) : PROFILES;

const noise = [];
const boot = await bootApp({ profile: { ...PERSONAL_PROFILE }, viewport: profiles[0].viewport, contextOptions: profileContext(profiles[0]), noise });
await boot.context.close();

function profileContext(p) {
  return { screen: p.screen, deviceScaleFactor: p.deviceScaleFactor, isMobile: p.isMobile, hasTouch: p.hasTouch, userAgent: p.userAgent };
}

const summary = [];
for (const p of profiles) {
  console.log(`\n${p.name}  (${p.device}, ${p.viewport.width}x${p.viewport.height} CSS px @${p.deviceScaleFactor}x, CPU ${p.cpu}x)`);
  const errors = [];
  const t0 = Date.now();
  const s = await boot.openSession({ profile: { ...PERSONAL_PROFILE }, viewport: p.viewport, contextOptions: profileContext(p), noise: errors, noiseLevels: ["error"] });
  const page = s.page;
  page.on("pageerror", (e) => errors.push("pageerror: " + String(e && e.message).split("\n")[0]));
  // The Library's one-time HEAD probe for a bundled PDF 404s when web/docs/ is
  // not shipped (CI's build artifact leaves the ~120 MB of PDFs out on
  // purpose), and Chromium logs that as a console error no app code can
  // stop. Same allowance as test-library.mjs / test-csp.mjs: count the real
  // /docs/*.pdf 404 responses and forgive exactly that many matching lines.
  let docsProbe404 = 0;
  page.on("response", (r) => { if (!r.ok() && /\/docs\/.*\.pdf$/i.test(new URL(r.url()).pathname)) docsProbe404++; });
  const cdp = await s.context.newCDPSession(page);
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: p.cpu });

  // Cold boot, throttled: reload and time navigation start -> first drawn screen.
  const bootMs = await (async () => {
    const start = Date.now();
    await page.reload({ waitUntil: "load" });
    await page.waitForFunction(() => { const r = document.getElementById("route"); return !!(r && r.firstElementChild && !/Loading GUIDON/.test(r.textContent || "")); }, null, { timeout: 30000 });
    return Date.now() - start;
  })();
  const nav = await page.evaluate(() => { const n = performance.getEntriesByType("navigation")[0]; return n ? { domContentLoaded: Math.round(n.domContentLoadedEventEnd), load: Math.round(n.loadEventEnd) } : null; });
  const heapMb = await page.evaluate(() => (performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : null));

  const routes = await page.evaluate(() => (window.G.routes || []).map((r) => r.hash).filter((h) => typeof h === "string" && h.indexOf("#/") === 0));
  const rows = [];
  const overflow = [];
  for (const hash of routes) {
    const before = errors.length;
    let drawn = true;
    // Leave first (untimed) so every sample is a real screen-to-screen open.
    try { await waitForRoute(page, hash === "#/home" ? "#/settings" : "#/home", { timeout: 30000 }); } catch (e) { /* the timed open below reports it */ }
    const start = Date.now();
    try { await waitForRoute(page, hash, { timeout: 30000 }); }
    catch (e) { drawn = false; errors.push(hash + ": " + String(e.message).split("\n")[0].slice(0, 300)); }
    const ms = Date.now() - start;
    const m = await page.evaluate(() => {
      const se = document.scrollingElement || document.documentElement;
      return { sw: se.scrollWidth, iw: window.innerWidth };
    });
    if (m.sw > m.iw + 1) overflow.push(`${hash} (${m.sw}px wide in a ${m.iw}px screen)`);
    rows.push({ hash, ms, drawn, errors: errors.length - before, scrollWidth: m.sw });
  }

  check(routes.length >= 35, `${p.name}: swept ${routes.length} screens`, `${p.name}: only ${routes.length} screens in G.routes`);
  check(rows.every((r) => r.drawn), `${p.name}: every screen drew`, () => `${p.name}: screens that never drew: ${rows.filter((r) => !r.drawn).map((r) => r.hash).join(", ")}`);
  check(overflow.length === 0, `${p.name}: no screen scrolls sideways`, () => `${p.name}: sideways overflow on ${overflow.join("; ")}`);
  for (let i = 0; i < docsProbe404; i++) {
    const k = errors.findIndex((e) => /Failed to load resource: the server responded with a status of 404/.test(e));
    if (k === -1) break;
    errors.splice(k, 1);
  }
  check(errors.length === 0, `${p.name}: no console or page errors`, () => `${p.name}: ${errors.length} error(s): ${errors.slice(0, 5).join(" | ")}`);

  const times = rows.map((r) => r.ms).sort((a, b) => a - b);
  const pct = (q) => times[Math.min(times.length - 1, Math.floor(q * times.length))];
  const slow = rows.filter((r) => r.ms > BUDGET_MS.route).sort((a, b) => b.ms - a.ms);
  if (bootMs > BUDGET_MS.boot) console.log(`  WARN  ${p.name}: cold boot ${bootMs} ms > ${BUDGET_MS.boot} ms budget`);
  for (const r of slow.slice(0, 5)) console.log(`  WARN  ${p.name}: ${r.hash} took ${r.ms} ms to open (> ${BUDGET_MS.route} ms)`);
  ok(`${p.name}: benchmark - boot ${bootMs} ms, screens p50 ${pct(0.5)} ms / p90 ${pct(0.9)} ms / max ${times[times.length - 1]} ms` + (heapMb != null ? `, JS heap ${heapMb} MB` : ""));

  const record = { profile: p.name, device: p.device, viewport: p.viewport, dpr: p.deviceScaleFactor, cpuThrottle: p.cpu, engine: "chromium", measuredAt: new Date().toISOString(), wallMs: Date.now() - t0, bootMs, navigation: nav, heapMb, routes: rows, overflow, errors };
  writeFileSync(`${OUT}/${p.name}.json`, JSON.stringify(record, null, 2) + "\n");
  summary.push(`| ${p.name} | ${p.viewport.width}x${p.viewport.height} | ${bootMs} | ${pct(0.5)} | ${pct(0.9)} | ${times[times.length - 1]} | ${slow.length ? slow.slice(0, 3).map((r) => `${r.hash} ${r.ms}`).join(", ") : "-"} | ${overflow.length} | ${errors.length} |`);
  await s.context.close();
}

writeFileSync(`${OUT}/summary.md`, [
  "# GUIDON on the owner's devices",
  "",
  `Measured ${new Date().toISOString()} by tools/test-target-devices.mjs (Chromium, CPU-throttled; see the file header for what this does and does not prove about WebKit).`,
  "",
  "| Profile | CSS px | Boot ms | Screen p50 ms | p90 ms | max ms | Slowest screens | Overflowing | Errors |",
  "|---|---|---|---|---|---|---|---|---|",
  ...summary,
  "",
].join("\n"));
console.log(`\n  wrote ${OUT}/summary.md and one JSON per profile`);
if (noise.length) bad("first boot logged: " + noise.slice(0, 3).join(" | "));
await boot.close();
await finish("TARGET DEVICES");
