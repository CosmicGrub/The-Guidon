/**
 * diet-bench.mjs : INTERLEAVED A/B boot benchmark for the boot-diet design spike (not shipped, not in npm test).
 *
 *   node tools/spike-diet/diet-bench.mjs --root <dir with one sub-folder per variant> --variants base,libinert,... \
 *        --rates 1,4,6 --runs 9 --out <results.json> [--label text]
 *
 * One Chromium. A FRESH context per sample (service workers blocked, so every load is a cold parse), a returning
 * Soldier's profile seeded through raw IndexedDB (no onboarding overlay), CDP CPU throttle set before navigation.
 * Order is interleaved: for each run, for each rate, the variants are visited in a ROTATED order, so no variant is
 * systematically first/last while other processes on the machine come and go.
 *
 * Per sample: time-to-Home (first moment #route holds the Home screen), FCP, DCL, load, long tasks (count / total /
 * max, before Home and overall), CDP Performance.getMetrics (ScriptDuration, V8CompileDuration, TaskDuration -
 * main-thread busy time), transfer/decoded bytes of every resource, and V8 heap in use after a forced double GC
 * measured AFTER all timing was taken. System CPU utilisation (all cores) is sampled right before every sample so
 * a noisy sample can be recognised afterwards.
 */
import { chromium } from "playwright";
import { serve } from "../server.mjs";
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { seedProfile, PROBE_INIT, median, quartiles, cpuUtil, otherProcs } from "./diet-common.mjs";

const argv = process.argv.slice(2);
const opt = (n, d) => { const i = argv.indexOf("--" + n); return i >= 0 ? argv[i + 1] : d; };
const ROOT = resolve(opt("root"));
const VARIANTS = opt("variants").split(",");
const RATES = opt("rates", "1,4,6").split(",").map(Number);
const RUNS = Number(opt("runs", "9"));
const OUT = opt("out");
const ENTRY = opt("entry", "index.html");
const HOME_TIMEOUT = 120000;

const { server, url } = await serve(ROOT);
const browser = await chromium.launch();
const samples = [];
const loadLog = [];

async function sample(variant, rate) {
  const util = await cpuUtil(250);
  const base = url + variant + "/";
  const ctx = await browser.newContext({ viewport: { width: 412, height: 915 }, hasTouch: true, serviceWorkers: "block" });
  try {
    const page = await ctx.newPage();
    const cdp = await ctx.newCDPSession(page);
    await page.addInitScript(PROBE_INIT);
    await seedProfile(page, base);
    await cdp.send("Performance.enable");
    if (rate > 1) await cdp.send("Emulation.setCPUThrottlingRate", { rate });
    const m0 = await cdp.send("Performance.getMetrics");
    const t0 = Date.now();
    await page.goto(base + ENTRY, { waitUntil: "commit" });
    await page.waitForFunction(() => window.__diet && window.__diet.homeAt, null, { timeout: HOME_TIMEOUT, polling: 50 });
    await page.waitForLoadState("load", { timeout: HOME_TIMEOUT });
    // let post-Home work (idle callbacks, lazy init) settle, still throttled
    await page.waitForTimeout(rate > 1 ? 1200 : 600);
    const r = await page.evaluate(() => {
      const nav = performance.getEntriesByType("navigation")[0] || {};
      const fcp = performance.getEntriesByName("first-contentful-paint")[0];
      const res = performance.getEntriesByType("resource").map((e) => ({ n: e.name.split("/").slice(-2).join("/"), enc: e.encodedBodySize, dec: e.decodedBodySize, xfer: e.transferSize }));
      const d = window.__diet;
      const toHome = d.long.filter((l) => l[0] < d.homeAt);
      return {
        home: Math.round(d.homeAt), fcp: Math.round(fcp ? fcp.startTime : 0), dcl: Math.round(nav.domContentLoadedEventEnd || 0), load: Math.round(nav.loadEventEnd || 0),
        respEnd: Math.round(nav.responseEnd || 0), docEnc: nav.encodedBodySize || 0, docDec: nav.decodedBodySize || 0,
        ltN: d.long.length, ltTotal: d.long.reduce((a, l) => a + l[1], 0), ltMax: d.long.reduce((a, l) => Math.max(a, l[1]), 0),
        ltHomeN: toHome.length, ltHomeTotal: toHome.reduce((a, l) => a + l[1], 0), ltHomeMax: toHome.reduce((a, l) => Math.max(a, l[1]), 0),
        res,
      };
    });
    const m1 = await cdp.send("Performance.getMetrics");
    const g = (m, n) => (m.metrics.find((x) => x.name === n) || {}).value || 0;
    r.script = Math.round((g(m1, "ScriptDuration") - g(m0, "ScriptDuration")) * 1000);
    r.compile = Math.round((g(m1, "V8CompileDuration") - g(m0, "V8CompileDuration")) * 1000);
    r.task = Math.round((g(m1, "TaskDuration") - g(m0, "TaskDuration")) * 1000);
    r.layout = Math.round((g(m1, "LayoutDuration") - g(m0, "LayoutDuration")) * 1000);
    r.style = Math.round((g(m1, "RecalcStyleDuration") - g(m0, "RecalcStyleDuration")) * 1000);
    r.thread = Math.round((g(m1, "ThreadTime") - g(m0, "ThreadTime")) * 1000);
    r.proc = Math.round((g(m1, "ProcessTime") - g(m0, "ProcessTime")) * 1000);
    r.wallMs = Date.now() - t0;
    // heap AFTER timing: force two GCs, un-throttled, then read V8 usage
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 });
    await cdp.send("HeapProfiler.enable");
    await cdp.send("HeapProfiler.collectGarbage"); await cdp.send("HeapProfiler.collectGarbage");
    const hu = await cdp.send("Runtime.getHeapUsage");
    r.heapUsedMB = +(hu.usedSize / 1048576).toFixed(2);
    r.heapTotalMB = +(hu.totalSize / 1048576).toFixed(2);
    r.nodes = await page.evaluate(() => document.getElementsByTagName("*").length);
    return Object.assign({ variant, rate, util }, r);
  } finally { await ctx.close(); }
}

const t00 = Date.now();
for (let run = 0; run < RUNS; run++) {
  for (const rate of RATES) {
    const procs = otherProcs();
    loadLog.push({ run, rate, procs, t: Date.now() - t00 });
    for (let k = 0; k < VARIANTS.length; k++) {
      const variant = VARIANTS[(k + run) % VARIANTS.length];
      try {
        const s = await sample(variant, rate);
        s.run = run;
        samples.push(s);
        process.stdout.write(`run ${run + 1}/${RUNS} ${rate}x ${variant.padEnd(14)} home ${String(s.home).padStart(5)} dcl ${String(s.dcl).padStart(5)} fcp ${String(s.fcp).padStart(5)} lt>${s.ltMax} heap ${s.heapUsedMB} util ${s.util}%\n`);
      } catch (e) {
        process.stdout.write(`run ${run + 1}/${RUNS} ${rate}x ${variant} FAILED: ${String(e.message).split("\n")[0]}\n`);
        samples.push({ variant, rate, run, failed: String(e.message).split("\n")[0] });
      }
    }
  }
  writeFileSync(OUT, JSON.stringify({ label: opt("label", ""), when: new Date().toISOString(), RUNS, RATES, VARIANTS, loadLog, samples }, null, 1));
}
await browser.close();
server.close();

// summary
const keys = ["home", "fcp", "dcl", "thread", "ltHomeTotal", "ltHomeMax", "script", "compile", "task", "heapUsedMB"];
for (const rate of RATES) {
  console.log(`\n=== ${rate}x CPU throttle, ${RUNS} interleaved runs (median [q1-q3]) ===`);
  console.log("variant".padEnd(16) + keys.map((k) => k.padStart(18)).join(""));
  for (const v of VARIANTS) {
    const rows = samples.filter((s) => s.variant === v && s.rate === rate && !s.failed);
    console.log(v.padEnd(16) + keys.map((k) => { const q = quartiles(rows.map((s) => s[k])); return (`${+q.med.toFixed(1)} [${+q.q1.toFixed(0)}-${+q.q3.toFixed(0)}]`).padStart(18); }).join(""));
  }
}
