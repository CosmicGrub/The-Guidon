// diet-analyze.mjs <results.json> [baseVariant=base] [--md] : paired (same run index, interleaved) deltas vs the base variant
import { readFileSync } from "node:fs";
import { median, quartiles } from "./diet-common.mjs";
const file = process.argv[2];
const BASE = process.argv.find((a, i) => i > 2 && !a.startsWith("--")) || "base";
const MD = process.argv.includes("--md");
const d = JSON.parse(readFileSync(file, "utf8"));
const ok = d.samples.filter((s) => !s.failed);
const metrics = (process.env.METRICS || "home,thread,ltHomeTotal,ltHomeMax,compile,script,heapUsedMB").split(",");
const fmt = (q) => `${+q.med.toFixed(1)} [${+q.q1.toFixed(0)}-${+q.q3.toFixed(0)}]`;
console.log(`file ${file}  runs ${d.RUNS}  rates ${d.RATES}  variants ${d.VARIANTS.join(",")}  failed samples ${d.samples.length - ok.length}`);
const utils = ok.map((s) => s.util);
console.log(`system CPU utilisation sampled right before each sample: median ${median(utils)}%  q1-q3 ${quartiles(utils).q1}-${quartiles(utils).q3}%  (min ${Math.min(...utils)}, max ${Math.max(...utils)})  samples at >=95%: ${utils.filter((u) => u >= 95).length}/${utils.length}`);
const procs = (d.loadLog || []).map((l) => l.procs).filter(Boolean);
if (procs.length) console.log(`other processes seen by tasklist at the start of each run/rate block: chrome-ish median ${median(procs.map((p) => p.chrome))} (max ${Math.max(...procs.map((p) => p.chrome))}), node median ${median(procs.map((p) => p.node))} (max ${Math.max(...procs.map((p) => p.node))}), java ${median(procs.map((p) => p.gradle_java || 0))}`);
for (const rate of d.RATES) {
  console.log(`\n### ${rate}x CPU throttle`);
  const base = ok.filter((s) => s.variant === BASE && s.rate === rate);
  const hdr = ["variant", ...metrics.map((m) => m)];
  const rows = [];
  for (const v of d.VARIANTS) {
    const mine = ok.filter((s) => s.variant === v && s.rate === rate);
    const cells = metrics.map((m) => {
      const q = quartiles(mine.map((s) => s[m]));
      let delta = "";
      if (v !== BASE) {
        const diffs = [];
        for (const s of mine) { const b = base.find((x) => x.run === s.run); if (b) diffs.push(s[m] - b[m]); }
        const md = median(diffs); const bm = median(base.map((s) => s[m]));
        const wins = diffs.filter((x) => x < 0).length;
        delta = bm ? ` ${md <= 0 ? "" : "+"}${Math.round((100 * md) / bm)}% ${wins}/${diffs.length}` : "";
      }
      return fmt(q) + delta;
    });
    rows.push([v, ...cells]);
  }
  if (MD) {
    console.log("| " + hdr.join(" | ") + " |"); console.log("|" + hdr.map(() => "---").join("|") + "|");
    for (const r of rows) console.log("| " + r.join(" | ") + " |");
  } else {
    console.log(hdr.map((h, i) => (i ? h.padStart(34) : h.padEnd(12))).join(""));
    for (const r of rows) console.log(r.map((c, i) => (i ? c.padStart(34) : c.padEnd(12))).join(""));
  }
}
console.log("\n(cell = median [q1-q3]; for non-base rows: median of PAIRED per-run difference vs base as a % of base's median, then 'faster-or-smaller in N of M paired runs')");
