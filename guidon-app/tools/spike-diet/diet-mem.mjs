/**
 * diet-mem.mjs --root <variants dir> --variants a,b --runs 3 [--then-library]
 * Whole-renderer memory (Windows private bytes and working set of the page's renderer process) after Home, GC'd, next to
 * the V8 heap figure. V8's heap number alone hides big strings that live in the DOM (inert <script> text) or in
 * external strings; this one does not.
 */
import { chromium } from "playwright";
import { serve } from "../server.mjs";
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { seedProfile, PROBE_INIT, median } from "./diet-common.mjs";

const argv = process.argv.slice(2);
const opt = (n, d) => { const i = argv.indexOf("--" + n); return i >= 0 ? argv[i + 1] : d; };
const ROOT = resolve(opt("root")), VARIANTS = opt("variants").split(","), RUNS = Number(opt("runs", "3"));
const THEN_LIB = argv.includes("--then-library");
const { server, url } = await serve(ROOT);
const browser = await chromium.launch();
const bsession = await browser.newBrowserCDPSession();
const rendererPids = async () => (await bsession.send("SystemInfo.getProcessInfo")).processInfo.filter((p) => p.type === "renderer").map((p) => p.id);
const mem = (pid) => {
  const out = execFileSync("powershell", ["-NoProfile", "-Command", `$p = Get-Process -Id ${pid}; "$($p.PrivateMemorySize64) $($p.WorkingSet64)"`], { encoding: "utf8" }).trim().split(" ").map(Number);
  return { privateMB: +(out[0] / 1048576).toFixed(1), workingMB: +(out[1] / 1048576).toFixed(1) };
};
const rows = {};
for (let run = 0; run < RUNS; run++) {
  for (let k = 0; k < VARIANTS.length; k++) {
    const v = VARIANTS[(k + run) % VARIANTS.length];
    const base = url + v + "/";
    const before = new Set(await rendererPids());
    const ctx = await browser.newContext({ viewport: { width: 412, height: 915 }, serviceWorkers: "block" });
    try {
      const page = await ctx.newPage();
      const cdp = await ctx.newCDPSession(page);
      await page.addInitScript(PROBE_INIT);
      await seedProfile(page, base);
      await page.goto(base + "index.html", { waitUntil: "load" });
      await page.waitForFunction(() => window.__diet && window.__diet.homeAt, null, { timeout: 60000 });
      await page.waitForTimeout(1500);
      const settle = async () => { await cdp.send("HeapProfiler.enable"); await cdp.send("HeapProfiler.collectGarbage"); await cdp.send("HeapProfiler.collectGarbage"); await page.waitForTimeout(500); };
      await settle();
      const now = (await rendererPids()).filter((p) => !before.has(p));
      const heap = (await cdp.send("Runtime.getHeapUsage")).usedSize / 1048576;
      // the page's renderer = the new renderer process with the largest private memory
      const cands = now.map((p) => ({ pid: p, ...mem(p) })).sort((a, b) => b.privateMB - a.privateMB);
      const r = { heapMB: +heap.toFixed(1), ...(cands[0] || {}) };
      (rows[v] = rows[v] || { atHome: [] }).atHome.push(r);
      if (THEN_LIB) {
        await page.evaluate(() => { location.hash = "#/library"; });
        await page.waitForFunction(() => document.querySelector("#route .card.click"), null, { timeout: 30000 });
        for (let i = 0; i < 3; i++) { await page.locator("#route .card.click").nth(i).click(); await page.waitForFunction(() => document.querySelectorAll("#route [data-page]").length > 10, null, { timeout: 30000 }); await page.evaluate(() => { location.hash = "#/library"; }); await page.waitForFunction(() => document.querySelector("#route .card.click"), null, { timeout: 30000 }); }
        await settle();
        const heap2 = (await cdp.send("Runtime.getHeapUsage")).usedSize / 1048576;
        const m2 = cands[0] ? mem(cands[0].pid) : {};
        (rows[v].afterLib = rows[v].afterLib || []).push({ heapMB: +heap2.toFixed(1), ...m2 });
      }
    } finally { await ctx.close(); }
  }
}
await browser.close(); server.close();
for (const v of VARIANTS) {
  const f = (arr, k) => median(arr.map((x) => x[k]));
  console.log(`${v.padEnd(12)} at Home: V8 heap ${f(rows[v].atHome, "heapMB")} MB, renderer private ${f(rows[v].atHome, "privateMB")} MB, working set ${f(rows[v].atHome, "workingMB")} MB` + (rows[v].afterLib ? `   | after opening 3 library docs: V8 heap ${f(rows[v].afterLib, "heapMB")} MB, private ${f(rows[v].afterLib, "privateMB")} MB` : ""));
}
