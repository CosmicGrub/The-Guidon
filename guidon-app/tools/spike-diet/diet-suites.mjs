// diet-suites.mjs <name1> <name2> ... : run tools/<name>.mjs one after another, print exit code + the last lines. (spike helper)
import { spawnSync } from "node:child_process";
const names = process.argv.slice(2);
let failed = 0;
for (const n of names) {
  const t0 = Date.now();
  const r = spawnSync(process.execPath, ["tools/" + n + ".mjs"], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  const out = ((r.stdout || "") + (r.stderr || "")).trim().split(/\r?\n/);
  const fails = out.filter((l) => /^\s*FAIL\b/.test(l));
  const tail = out.slice(-2).join(" | ").slice(0, 200);
  console.log(`${r.status === 0 ? "PASS" : "FAIL"} ${n.padEnd(40)} exit ${r.status} ${((Date.now() - t0) / 1000).toFixed(1)}s  ${fails.length ? fails.length + " FAIL lines; first: " + fails[0].trim().slice(0, 180) : tail}`);
  if (r.status !== 0) failed++;
}
console.log(failed ? `${failed} FAILED` : "all passed");
