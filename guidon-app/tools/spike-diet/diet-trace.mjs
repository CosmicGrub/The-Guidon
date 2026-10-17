/**
 * diet-trace.mjs --root <variants dir> --variants base,libfetch,... [--runs 3] [--rate 1] --out <json>
 * Chromium trace of ONE returning-Soldier boot per sample: where does the main thread spend time between
 * navigation start and Home? Self-time per event kind (ParseHTML, v8.compile, EvaluateScript, GC, layout...) and the
 * heaviest EvaluateScript events mapped back to the <script> block they came from (by document line).
 */
import { chromium } from "playwright";
import { serve } from "../server.mjs";
import { readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { seedProfile, PROBE_INIT, median } from "./diet-common.mjs";

const argv = process.argv.slice(2);
const opt = (n, d) => { const i = argv.indexOf("--" + n); return i >= 0 ? argv[i + 1] : d; };
const ROOT = resolve(opt("root"));
const VARIANTS = opt("variants").split(",");
const RUNS = Number(opt("runs", "3"));
const RATE = Number(opt("rate", "1"));
const OUT = opt("out");
const CATS = ["devtools.timeline", "v8", "v8.execute", "disabled-by-default-devtools.timeline", "blink", "loading"].join(",");

function lineIndex(html) { const idx = [0]; for (let i = html.indexOf("\n"); i >= 0; i = html.indexOf("\n", i + 1)) idx.push(i + 1); return idx; }
function blockAtLine(blocks, line) { for (const b of blocks) if (line >= b.l0 && line <= b.l1) return b; return null; }
function blocksOf(html) {
  const li = lineIndex(html);
  const lineOf = (pos) => { let lo = 0, hi = li.length - 1; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (li[m] <= pos) lo = m; else hi = m - 1; } return lo; };
  const out = []; const re = /<script\b([^>]*)>([\s\S]*?)<\/script>/g; let m;
  while ((m = re.exec(html))) {
    const body = m[2]; const nm = body.match(/\/\* ==== (js\/[a-z0-9._-]+) ==== \*\//);
    out.push({ l0: lineOf(m.index), l1: lineOf(m.index + m[0].length), bytes: body.length, type: (/type="([^"]+)"/.exec(m[1]) || [])[1] || "classic", label: nm ? nm[1] : body.trim().slice(0, 40).replace(/\s+/g, " ") });
  }
  return out;
}

function analyse(events) {
  // main renderer thread = the thread with the most EvaluateScript events
  const counts = new Map();
  for (const e of events) if (e.name === "EvaluateScript" && e.ph === "X") { const k = e.pid + ":" + e.tid; counts.set(k, (counts.get(k) || 0) + 1); }
  const [key] = [...counts.entries()].sort((a, b) => b[1] - a[1])[0] || [];
  if (!key) return null;
  const [pid, tid] = key.split(":").map(Number);
  const ev = events.filter((e) => e.pid === pid && e.tid === tid && e.ph === "X" && e.dur != null).sort((a, b) => a.ts - b.ts || b.dur - a.dur);
  // self time via a stack
  const self = new Map(); const stack = []; const scripts = [];
  for (const e of ev) {
    while (stack.length && stack[stack.length - 1].end <= e.ts) stack.pop();
    const node = { e, end: e.ts + e.dur, child: 0 };
    if (stack.length) stack[stack.length - 1].child += e.dur;
    stack.push(node);
    node.finish = () => { self.set(e.name, (self.get(e.name) || 0) + (e.dur - node.child)); };
    e.__node = node;
  }
  for (const e of ev) e.__node.finish();
  for (const e of ev) if (e.name === "EvaluateScript" || e.name === "v8.compile") scripts.push({ name: e.name, dur: e.dur, url: (e.args && e.args.data && (e.args.data.url || e.args.fileName)) || "", line: e.args && e.args.data && e.args.data.lineNumber, col: e.args && e.args.data && e.args.data.columnNumber });
  return { self, scripts, pid, tid };
}

const { server, url } = await serve(ROOT);
const browser = await chromium.launch();
const results = {};
for (const v of VARIANTS) {
  const html = readFileSync(join(ROOT, v, "index.html"), "utf8");
  results[v] = { blocks: blocksOf(html), samples: [] };
}
for (let run = 0; run < RUNS; run++) {
  for (let k = 0; k < VARIANTS.length; k++) {
    const v = VARIANTS[(k + run) % VARIANTS.length];
    const base = url + v + "/";
    const ctx = await browser.newContext({ viewport: { width: 412, height: 915 }, hasTouch: true, serviceWorkers: "block" });
    try {
      const page = await ctx.newPage();
      const cdp = await ctx.newCDPSession(page);
      await page.addInitScript(PROBE_INIT);
      await seedProfile(page, base);
      if (RATE > 1) await cdp.send("Emulation.setCPUThrottlingRate", { rate: RATE });
      const events = [];
      cdp.on("Tracing.dataCollected", (d) => events.push(...d.value));
      const done = new Promise((r) => cdp.once("Tracing.tracingComplete", r));
      await cdp.send("Tracing.start", { categories: CATS, transferMode: "ReportEvents" });
      await page.goto(base + "index.html", { waitUntil: "commit" });
      await page.waitForFunction(() => window.__diet && window.__diet.homeAt, null, { timeout: 120000, polling: 50 });
      const homeAt = await page.evaluate(() => window.__diet.homeAt);
      await page.waitForTimeout(500);
      await cdp.send("Tracing.end"); await done;
      const a = analyse(events);
      if (!a) continue;
      const o = { homeAt: Math.round(homeAt), self: Object.fromEntries([...a.self.entries()].map(([n, us]) => [n, Math.round(us / 1000)])), scripts: a.scripts.filter((s) => s.dur > 5000).map((s) => ({ name: s.name, ms: Math.round(s.dur / 1000), line: s.line, col: s.col })) };
      results[v].samples.push(o);
      console.log(`run ${run + 1} ${v.padEnd(10)} home ${o.homeAt} parseHTML ${o.self.ParseHTML || 0} evalScript(self) ${o.self.EvaluateScript || 0} compile ${o.self["v8.compile"] || 0} gc ${(o.self.MajorGC || 0) + (o.self.MinorGC || 0)}`);
    } finally { await ctx.close(); }
  }
}
await browser.close(); server.close();
const names = ["ParseHTML", "EvaluateScript", "v8.compile", "FunctionCall", "MajorGC", "MinorGC", "UpdateLayoutTree", "Layout", "Paint", "RunTask", "TimerFire", "FireAnimationFrame", "EventDispatch", "XHRReadyStateChange", "V8.GC_MC_BACKGROUND_MARKING"];
console.log("\nself-time per event kind, ms, median of " + RUNS + " (rate " + RATE + "x)");
console.log("variant".padEnd(11) + names.map((n) => n.slice(0, 12).padStart(13)).join(""));
for (const v of VARIANTS) console.log(v.padEnd(11) + names.map((n) => String(median(results[v].samples.map((s) => s.self[n] || 0)) || 0).padStart(13)).join(""));
console.log("\nheaviest EvaluateScript events (>5 ms), last sample, mapped to <script> blocks");
for (const v of VARIANTS) {
  const s = results[v].samples[results[v].samples.length - 1]; if (!s) continue;
  console.log("-- " + v);
  for (const sc of s.scripts.filter((x) => x.name === "EvaluateScript").sort((a, b) => b.ms - a.ms).slice(0, 6)) {
    const b = blockAtLine(results[v].blocks, (sc.line || 0));
    console.log(`   ${String(sc.ms).padStart(5)} ms  line ${sc.line}  ${b ? b.label.slice(0, 40) + " (" + b.type + ", " + b.bytes + " B)" : "?"}`);
  }
}
writeFileSync(OUT, JSON.stringify(results, null, 1));
