// diet-profsum.mjs <file.cpuprofile> [topN=18] : self time per function, and total (inclusive) time of named build phases
import { readFileSync } from "node:fs";
const prof = JSON.parse(readFileSync(process.argv[2], "utf8"));
const TOP = Number(process.argv[3] || 18);
const nodes = new Map(prof.nodes.map((n) => [n.id, n]));
const self = new Map();
const dt = prof.timeDeltas; let total = 0;
prof.samples.forEach((id, i) => { const d = (dt[i] || 0) / 1000; total += d; self.set(id, (self.get(id) || 0) + d); });
const byFn = new Map();
for (const [id, ms] of self) {
  const n = nodes.get(id); const cf = n.callFrame; const key = `${cf.functionName || "(anon)"} ${cf.url.split("/").slice(-1)[0]}:${cf.lineNumber + 1}`;
  byFn.set(key, (byFn.get(key) || 0) + ms);
}
console.log(`profile total ${total.toFixed(0)} ms`);
for (const [k, ms] of [...byFn.entries()].sort((a, b) => b[1] - a[1]).slice(0, TOP)) console.log(String(ms.toFixed(0)).padStart(7) + " ms  " + k);
// inclusive time of selected phases
const incl = new Map();
function walk(id) { const n = nodes.get(id); let t = self.get(id) || 0; for (const c of n.children || []) t += walk(c); incl.set(id, t); return t; }
walk(prof.nodes[0].id);
const phases = ["locateSeedLiteral", "mergeSeedContentPacks", "seedAsJsonParse", "injectSeed", "readSeedFiles", "injectInkFallbacks", "deriveThemeIds", "injectWhatsNew", "buildGuestPage", "assembleAppModules", "mergeContentPacks", "stringify", "parse", "writeFile", "readFile", "sub", "countInkFallbacks", "createHash", "assertRouteModulesPresent"];
const acc = new Map();
for (const [id, n] of nodes) { const f = n.callFrame.functionName; if (phases.includes(f)) acc.set(f, Math.max(acc.get(f) || 0, incl.get(id) || 0)); }
console.log("\ninclusive ms of selected functions (largest single call tree each):");
for (const [k, ms] of [...acc.entries()].sort((a, b) => b[1] - a[1])) console.log(String(ms.toFixed(0)).padStart(7) + " ms  " + k);
