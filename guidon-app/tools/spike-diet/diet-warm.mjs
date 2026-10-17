/**
 * diet-warm.mjs --root <variants dir> --variants a,b --rates 1,4,6 --runs 7 --out <json> [--warm 3]
 * The INSTALLED-PWA launch: a persistent profile, the service worker installed and its precache complete, the page
 * loaded --warm times unthrottled (so V8's code cache, which Chromium only writes for scripts it has seen run, has a
 * chance to exist), then ONE measured navigation at the CPU throttle - index.html and every asset come out of Cache
 * Storage through the service worker, exactly like a launched PWA. Interleaved like diet-bench.mjs.
 */
import { chromium } from "playwright";
import { serve } from "../server.mjs";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { seedProfile, PROBE_INIT, quartiles, cpuUtil } from "./diet-common.mjs";

const argv = process.argv.slice(2);
const opt = (n, d) => { const i = argv.indexOf("--" + n); return i >= 0 ? argv[i + 1] : d; };
const ROOT = resolve(opt("root")), VARIANTS = opt("variants").split(","), RATES = opt("rates", "1,4,6").split(",").map(Number), RUNS = Number(opt("runs", "7")), WARM = Number(opt("warm", "3")), OUT = opt("out");
const SCRATCH = opt("tmp", tmpdir());
const { server, url } = await serve(ROOT);
const samples = [];

async function precacheDone(page) {
  for (let i = 0; i < 480; i++) {
    const n = await page.evaluate(async () => { let n = 0; for (const k of await caches.keys()) n += (await (await caches.open(k)).keys()).length; return n; }).catch(() => 0);
    if (n >= 12) { await page.waitForTimeout(800); return n; }
    await page.waitForTimeout(250);
  }
  return 0;
}

async function sample(variant, rate) {
  const util = await cpuUtil(250);
  const dir = mkdtempSync(join(SCRATCH, "diet-prof-"));
  const base = url + variant + "/";
  const ctx = await chromium.launchPersistentContext(dir, { headless: true, viewport: { width: 412, height: 915 }, hasTouch: true });
  try {
    const page = ctx.pages()[0] || await ctx.newPage();
    await page.addInitScript(PROBE_INIT);
    await seedProfile(page, base);
    await page.goto(base + "index.html", { waitUntil: "load" });
    await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
    const cached = await precacheDone(page);
    for (let w = 0; w < WARM; w++) {
      await page.goto(base + "index.html", { waitUntil: "load" });
      await page.waitForFunction(() => window.__diet && window.__diet.homeAt, null, { timeout: 120000 });
      await page.waitForTimeout(700);
    }
    const controlled = await page.evaluate(() => !!navigator.serviceWorker.controller);
    const cdp = await ctx.newCDPSession(page);
    await cdp.send("Performance.enable");
    if (rate > 1) await cdp.send("Emulation.setCPUThrottlingRate", { rate });
    const m0 = await cdp.send("Performance.getMetrics");
    await page.goto(base + "index.html", { waitUntil: "commit" });
    await page.waitForFunction(() => window.__diet && window.__diet.homeAt, null, { timeout: 120000, polling: 50 });
    await page.waitForLoadState("load");
    await page.waitForTimeout(rate > 1 ? 1200 : 600);
    const r = await page.evaluate(() => {
      const nav = performance.getEntriesByType("navigation")[0] || {}; const d = window.__diet;
      const toHome = d.long.filter((l) => l[0] < d.homeAt);
      return { home: Math.round(d.homeAt), dcl: Math.round(nav.domContentLoadedEventEnd || 0), ltHomeTotal: toHome.reduce((a, l) => a + l[1], 0), ltHomeMax: toHome.reduce((a, l) => Math.max(a, l[1]), 0), ltN: d.long.length, ltMax: d.long.reduce((a, l) => Math.max(a, l[1]), 0), swControlled: !!navigator.serviceWorker.controller };
    });
    const m1 = await cdp.send("Performance.getMetrics");
    const g = (m, n) => (m.metrics.find((x) => x.name === n) || {}).value || 0;
    for (const [k, n] of [["script", "ScriptDuration"], ["compile", "V8CompileDuration"], ["task", "TaskDuration"], ["thread", "ThreadTime"]]) r[k] = Math.round((g(m1, n) - g(m0, n)) * 1000);
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 });
    await cdp.send("HeapProfiler.enable"); await cdp.send("HeapProfiler.collectGarbage"); await cdp.send("HeapProfiler.collectGarbage");
    r.heapUsedMB = +((await cdp.send("Runtime.getHeapUsage")).usedSize / 1048576).toFixed(2);
    return Object.assign({ variant, rate, util, cached, controlled }, r);
  } finally { await ctx.close(); try { rmSync(dir, { recursive: true, force: true }); } catch (e) { /* locked on windows: next run */ } }
}

for (let run = 0; run < RUNS; run++) {
  for (const rate of RATES) {
    for (let k = 0; k < VARIANTS.length; k++) {
      const v = VARIANTS[(k + run) % VARIANTS.length];
      try {
        const s = await sample(v, rate); s.run = run; samples.push(s);
        process.stdout.write(`run ${run + 1}/${RUNS} ${rate}x ${v.padEnd(12)} home ${String(s.home).padStart(5)} compile ${String(s.compile).padStart(4)} script ${String(s.script).padStart(4)} thread ${String(s.thread).padStart(5)} sw ${s.swControlled} util ${s.util}%\n`);
      } catch (e) { process.stdout.write(`run ${run + 1}/${RUNS} ${rate}x ${v} FAILED: ${String(e.message).split("\n")[0]}\n`); samples.push({ variant: v, rate, run, failed: String(e.message).split("\n")[0] }); }
    }
  }
  writeFileSync(OUT, JSON.stringify({ when: new Date().toISOString(), RUNS, RATES, VARIANTS, WARM, samples }, null, 1));
}
server.close();
const keys = ["home", "dcl", "thread", "compile", "script", "ltHomeTotal", "ltHomeMax", "heapUsedMB"];
for (const rate of RATES) {
  console.log(`\n=== SW-warm launch, ${rate}x, ${RUNS} interleaved runs (median [q1-q3]) ===`);
  console.log("variant".padEnd(14) + keys.map((k) => k.padStart(17)).join(""));
  for (const v of VARIANTS) {
    const rows = samples.filter((s) => s.variant === v && s.rate === rate && !s.failed);
    console.log(v.padEnd(14) + keys.map((k) => { const q = quartiles(rows.map((s) => s[k])); return (`${+q.med.toFixed(1)} [${+q.q1.toFixed(0)}-${+q.q3.toFixed(0)}]`).padStart(17); }).join(""));
  }
}
