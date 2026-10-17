// diet-keytrace.mjs <webRoot> : which top-level GUIDON_SEED keys / G.library.DOCS are touched, by whom, before Home renders
import { chromium } from "playwright";
import { createRequire } from "node:module";
import { resolve, join } from "node:path";
import { pathToFileURL } from "node:url";
const { serve } = await import("../server.mjs");
const root = resolve(process.argv[2] || "web");
const { server, url } = await serve(root);
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 412, height: 915 }, serviceWorkers: "block" });
const page = await ctx.newPage();
await page.addInitScript(() => {
  window.__keyTrace = [];
  let real;
  Object.defineProperty(window, "GUIDON_SEED", {
    configurable: true,
    get() { return real; },
    set(v) {
      const proxy = {};
      for (const k of Object.keys(v)) {
        Object.defineProperty(proxy, k, {
          enumerable: true, configurable: true,
          get() {
            const st = new Error().stack.split("\n").slice(2, 5).map((s) => s.trim().replace(/^at /, "").slice(0, 110));
            window.__keyTrace.push({ k, t: Math.round(performance.now()), phase: window.__homeAt ? "after-home" : "before-home", stack: st });
            return v[k];
          },
          set(x) { v[k] = x; },
        });
      }
      real = proxy;
    },
  });
});
// Home-ready marker
await page.addInitScript(() => {
  const check = () => {
    const r = document.getElementById("route");
    if (!window.__homeAt && r && r.children.length && !/Loading GUIDON/.test(r.textContent || "") && location.hash === "#/home") window.__homeAt = Math.round(performance.now());
  };
  new MutationObserver(check).observe(document, { childList: true, subtree: true });
});
// seed the profile via raw IDB on a blank doc from the same origin
await page.goto(url + "icons/icon.svg").catch(() => {});
await page.evaluate(async () => {
  await new Promise((res, rej) => {
    const r = indexedDB.open("guidon", 1);
    r.onupgradeneeded = (e) => { const db = e.target.result; db.createObjectStore("kv", { keyPath: "k" }); db.createObjectStore("meta", { keyPath: "k" }); db.createObjectStore("userScenarios", { keyPath: "id" }); const s = db.createObjectStore("attempts", { keyPath: "id" }); s.createIndex("byScenario", "scenarioId"); s.createIndex("byTs", "ts"); };
    r.onsuccess = () => { const db = r.result; const tx = db.transaction("kv", "readwrite"); tx.objectStore("kv").put({ k: "guidon:profile:v1", v: { onboardingComplete: true, mode: "personal", tier: "E5", rank: "SGT", displayName: "SGT BENCH", lastName: "BENCH", anonymous: false, studyWeakPoints: [], readinessConcerns: [], actionPlan: [], promoPoints: {} } }); tx.oncomplete = () => { db.close(); res(); }; tx.onerror = () => rej(tx.error); };
    r.onerror = () => rej(r.error);
  });
});
await page.goto(url + "index.html", { waitUntil: "load" });
await page.waitForFunction(() => window.__homeAt, null, { timeout: 60000 });
await page.waitForTimeout(1500);
const out = await page.evaluate(() => ({ homeAt: window.__homeAt, hash: location.hash, trace: window.__keyTrace }));
console.log("homeAt", out.homeAt, "hash", out.hash);
const seen = {};
for (const e of out.trace) { (seen[e.k] = seen[e.k] || []).push(e); }
for (const k of Object.keys(seen)) {
  const first = seen[k][0];
  console.log(k.padEnd(16), "first@", String(first.t).padStart(5), first.phase.padEnd(11), "n=" + seen[k].length, "|", first.stack.join(" <- "));
}
const dom = await page.evaluate(() => ({ nodes: document.getElementsByTagName("*").length, title: document.title, routeHead: (document.getElementById("route").innerText || "").slice(0, 120) }));
console.log(JSON.stringify(dom));
await browser.close();
server.close();
