// diet-assets.mjs <webRoot> : every file the web build ships next to index.html, bytes raw/gzip/brotli, and what sw.js precaches
import { readFileSync, statSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { gzipSync, brotliCompressSync, constants } from "node:zlib";
const root = process.argv[2] || "web";
const comp = (buf) => ({ raw: buf.length, gz: gzipSync(buf, { level: 9 }).length, br: brotliCompressSync(buf, { params: { [constants.BROTLI_PARAM_QUALITY]: 11, [constants.BROTLI_PARAM_LGWIN]: 24, [constants.BROTLI_PARAM_SIZE_HINT]: buf.length } }).length });
const sw = readFileSync(join(root, "sw.js"), "utf8");
const m = sw.match(/const PRECACHE = JSON\.parse\("(.*)"\);/);
const precache = JSON.parse(JSON.parse('"' + m[1] + '"'));
console.log("sw.js precache (" + precache.length + "): " + precache.join(" "));
let totalRaw = 0, totalGz = 0, totalBr = 0;
const rows = [];
for (const p of precache) {
  if (p === "./index.html") continue;
  const buf = readFileSync(join(root, p));
  const c = comp(buf); totalRaw += c.raw; totalGz += c.gz; totalBr += c.br;
  rows.push(`${p.padEnd(28)} raw ${String(c.raw).padStart(9)}  gz ${String(c.gz).padStart(8)}  br ${String(c.br).padStart(8)}`);
}
rows.forEach((r) => console.log(r));
console.log(`sum of the 11 non-index precache files: raw ${totalRaw}  gz ${totalGz}  br ${totalBr}`);
const idx = statSync(join(root, "index.html")).size;
console.log(`index.html raw ${idx}; total precache raw ${idx + totalRaw} (${((idx + totalRaw) / 1048576).toFixed(2)} MB)`);
const docs = readdirSync(join(root, "docs")).filter((f) => f.endsWith(".pdf"));
console.log(`NOT precached: docs/*.pdf x${docs.length} = ${(docs.reduce((a, f) => a + statSync(join(root, "docs", f)).size, 0) / 1048576).toFixed(1)} MB (cached on first open by the runtime fetch handler)`);
