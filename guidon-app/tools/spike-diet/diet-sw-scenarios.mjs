/**
 * diet-sw-scenarios.mjs --a <variant dir (build A)> --scratch <scratch dir>
 * Failure-mode drills for a variant whose library text is fetched (libfetch): offline first run, a precache that
 * cannot complete, a fetch failure with a retry, and a service-worker update while a page is open.
 * Serves ONE live directory (so "deploying B" is a file copy), with fault injection per URL.
 */
import { chromium } from "playwright";
import { createServer } from "node:http";
import { readFileSync, writeFileSync, cpSync, rmSync, mkdirSync, existsSync, statSync, readdirSync } from "node:fs";
import { join, resolve, extname, normalize } from "node:path";
import { seedProfile, PROBE_INIT } from "./diet-common.mjs";

const argv = process.argv.slice(2);
const opt = (n, d) => { const i = argv.indexOf("--" + n); return i >= 0 ? argv[i + 1] : d; };
const A = resolve(opt("a")), SCRATCH = resolve(opt("scratch"));
const LIVE = join(SCRATCH, "diet-live"), B = join(SCRATCH, "diet-buildB");
const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".json": "application/json; charset=utf-8", ".webmanifest": "application/manifest+json", ".png": "image/png", ".svg": "image/svg+xml" };
const faults = new Set();           // url paths answered with 500
const hits = [];                    // every request path the server saw, in order
const server = createServer((req, res) => {
  const p = decodeURIComponent(new URL(req.url, "http://x").pathname);
  hits.push(p);
  if (faults.has(p)) { res.writeHead(500); return res.end("fault"); }
  const f = join(LIVE, normalize(p === "/" ? "/index.html" : p));
  if (!existsSync(f) || !statSync(f).isFile()) { res.writeHead(404); return res.end("404"); }
  const body = readFileSync(f);
  res.writeHead(200, { "content-type": MIME[extname(f)] || "application/octet-stream", "content-length": body.length, "cache-control": f.endsWith("sw.js") ? "no-cache" : "public, max-age=0" });
  res.end(body);
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const url = `http://127.0.0.1:${server.address().port}/`;
let bad = 0;
const ok = (m) => console.log("  PASS  " + m);
const no = (m) => { bad++; console.log("  FAIL  " + m); };
const check = (c, m) => (c ? ok(m) : no(m));
const deploy = (dir) => { rmSync(LIVE, { recursive: true, force: true }); cpSync(dir, LIVE, { recursive: true }); };

// build B = A with one library file changed and a new service-worker version
rmSync(B, { recursive: true, force: true }); cpSync(A, B, { recursive: true });
{
  const f = join(B, "assets/library/adp-6-0.json");
  const pages = JSON.parse(readFileSync(f, "utf8")); pages[0] = "BUILD B MARKER " + pages[0]; writeFileSync(f, JSON.stringify(pages));
  const sw = readFileSync(join(B, "sw.js"), "utf8").replace(/const VERSION = "[0-9a-f]+";/, 'const VERSION = "bbbbbbbbbbbb";');
  writeFileSync(join(B, "sw.js"), sw);
}
const precacheLen = (dir) => { const m = readFileSync(join(dir, "sw.js"), "utf8").match(/const PRECACHE = JSON\.parse\("(.*)"\);/); return JSON.parse(JSON.parse('"' + m[1] + '"')).length; };

const browser = await chromium.launch();
async function newPage(opts = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1200, height: 800 }, ...opts });
  const page = await ctx.newPage();
  await page.addInitScript(PROBE_INIT);
  await seedProfile(page, url);
  return { ctx, page };
}
const cacheCount = (page) => page.evaluate(async () => { let n = 0; for (const k of await caches.keys()) n += (await (await caches.open(k)).keys()).length; return { n, names: await caches.keys() }; });
const waitPrecache = async (page, want) => { for (let i = 0; i < 240; i++) { const c = await cacheCount(page).catch(() => ({ n: 0 })); if (c.n >= want) return c; await page.waitForTimeout(250); } return null; };
const openFirstDoc = async (page) => {
  await page.evaluate(() => { location.hash = "#/library"; });
  await page.waitForFunction(() => document.querySelector("#route .card.click"), null, { timeout: 30000 });
  await page.locator("#route .card.click").first().click();
};
const pagesShown = (page) => page.waitForFunction(() => document.querySelectorAll("#route [data-page]").length > 10, null, { timeout: 15000 }).then(() => true, () => false);

/* ---------------- S1: offline first run ---------------- */
console.log("\n[S1] install, go offline, reload, read a library document from the precache");
deploy(A);
{
  const { ctx, page } = await newPage();
  await page.goto(url + "index.html", { waitUntil: "load" });
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  const want = precacheLen(A);
  const c = await waitPrecache(page, want);
  check(!!c, `precache complete (${c ? c.n : "timeout"} of ${want} entries, caches ${c ? c.names : "-"})`);
  await ctx.setOffline(true);
  await page.reload({ waitUntil: "load" });
  await page.waitForFunction(() => window.__diet && window.__diet.homeAt, null, { timeout: 30000 });
  ok("offline reload reached Home");
  hits.length = 0;
  await openFirstDoc(page);
  check(await pagesShown(page), "offline: the first library document opened from the service-worker cache");
  check(!hits.some((h) => h.includes("/assets/library/")), "offline: no request for the library file reached the server");
  await ctx.close();
}

/* ---------------- S2: a precache that cannot complete ---------------- */
console.log("\n[S2] one library file fails during install (HTTP 500)");
deploy(A);
faults.add("/assets/library/tc-3-21-5.json");
{
  const { ctx, page } = await newPage();
  await page.goto(url + "index.html", { waitUntil: "load" });
  const outcome = await page.evaluate(async () => {
    const reg = await navigator.serviceWorker.getRegistration();
    await new Promise((r) => setTimeout(r, 6000));
    const reg2 = await navigator.serviceWorker.getRegistration();
    return { active: !!(reg2 && reg2.active), installing: !!(reg2 && reg2.installing), waiting: !!(reg2 && reg2.waiting), controller: !!navigator.serviceWorker.controller };
  });
  check(!outcome.active, "install FAILED as a whole (library files are CRITICAL, like index.html today): " + JSON.stringify(outcome));
  const caches0 = await cacheCount(page).catch(() => ({ n: -1 }));
  check(caches0.n === 0, `the half-built cache generation was deleted (entries left: ${caches0.n})`);
  // the app itself must still work, online, with no service worker
  await page.evaluate(() => { location.hash = "#/library"; });
  await page.waitForFunction(() => document.querySelector("#route .card.click"), null, { timeout: 30000 });
  ok("the app still runs online while the install is failing");
  faults.delete("/assets/library/tc-3-21-5.json");
  await page.reload({ waitUntil: "load" });
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  const c = await waitPrecache(page, precacheLen(A));
  check(!!c, "after the fault clears, the next page load installs cleanly");
  await ctx.close();
}

/* ---------------- S3: fetch failure and retry (no service worker) ---------------- */
console.log("\n[S3] a library file fails when the Soldier opens it, then recovers");
deploy(A);
{
  const { ctx, page } = await newPage({ serviceWorkers: "block" });
  await page.goto(url + "index.html", { waitUntil: "load" });
  await page.waitForFunction(() => window.__diet && window.__diet.homeAt, null, { timeout: 30000 });
  faults.add("/assets/library/adp-6-0.json");
  await openFirstDoc(page);
  await page.waitForSelector("#library-load-error", { timeout: 15000 }).then(() => ok("a plain-language message is shown instead of a blank or broken screen"), () => no("no error message shown"));
  const msg = await page.evaluate(() => (document.getElementById("library-load-error") || {}).textContent || "");
  console.log("        message: " + JSON.stringify(msg));
  faults.delete("/assets/library/adp-6-0.json");
  await page.locator("#route button", { hasText: "Back to the Reference Library" }).click();
  await openFirstDoc(page);
  check(await pagesShown(page), "retry after recovery works (a failed load is not cached as a failure)");
  await ctx.close();
}

/* ---------------- S4: service-worker update while a page is open ---------------- */
console.log("\n[S4] build B is deployed while a page from build A is open");
deploy(A);
{
  const { ctx, page } = await newPage();
  await page.goto(url + "index.html", { waitUntil: "load" });
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await waitPrecache(page, precacheLen(A));
  const before = await cacheCount(page);
  await page.reload({ waitUntil: "load" });                      // page now controlled by SW A
  await page.waitForFunction(() => window.__diet && window.__diet.homeAt, null, { timeout: 30000 });
  deploy(B);
  const updated = await page.evaluate(async () => { const reg = await navigator.serviceWorker.getRegistration(); await reg.update(); await new Promise((r) => setTimeout(r, 8000)); return { waiting: !!reg.waiting, active: !!reg.active }; });
  check(updated.waiting, "build B installed in the background and is WAITING (the open page was not swapped)");
  const mid = await cacheCount(page);
  console.log("        caches while both exist: " + JSON.stringify(mid.names) + " (" + mid.n + " entries)");
  // the still-open page A lazily reads a document it has not fetched yet
  await openFirstDoc(page);
  check(await pagesShown(page), "page A, still open, can open a library document while B waits");
  const first = await page.evaluate(() => (document.querySelector("#route [data-page]") || {}).textContent || "");
  check(!first.includes("BUILD B MARKER"), "...and it got build A's text (no version skew inside a page)");
  // accept the update the way the app does
  await Promise.all([page.waitForEvent("load", { timeout: 30000 }).catch(() => null), page.evaluate(() => { navigator.serviceWorker.getRegistration().then((r) => r.waiting && r.waiting.postMessage({ type: "SKIP_WAITING" })); })]);
  await page.waitForFunction(() => window.__diet && window.__diet.homeAt, null, { timeout: 30000 }).catch(() => {});
  await page.waitForTimeout(1500);
  const after = await cacheCount(page);
  check(after.names.length === 1, "after the update only the new cache generation remains: " + JSON.stringify(after.names));
  await openFirstDoc(page);
  await pagesShown(page);
  const second = await page.evaluate(() => (document.querySelector("#route [data-page]") || {}).textContent || "");
  check(second.includes("BUILD B MARKER"), "after reload the page is build B and reads build B's text");
  await ctx.close();
}
await browser.close(); server.close();
console.log(bad ? `\n${bad} FAILURE(S)` : "\nall scenarios behaved as designed");
process.exit(bad ? 1 : 0);
