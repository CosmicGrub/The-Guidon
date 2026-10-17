// diet-anatomy.mjs : enumerate every <script>/<style> block of a built page with raw/gzip/brotli bytes
import { readFileSync, statSync } from "node:fs";
import { gzipSync, brotliCompressSync, constants } from "node:zlib";
const file = process.argv[2];
const html = readFileSync(file, "utf8");
const comp = (s) => {
  const b = Buffer.from(s, "utf8");
  return {
    raw: b.length,
    gz: gzipSync(b, { level: 9 }).length,
    br: brotliCompressSync(b, { params: { [constants.BROTLI_PARAM_QUALITY]: 11, [constants.BROTLI_PARAM_LGWIN]: 24, [constants.BROTLI_PARAM_SIZE_HINT]: b.length } }).length,
  };
};
const rows = [];
const re = /<(script|style)\b([^>]*)>([\s\S]*?)<\/\1>/g;
let m, idx = 0, last = 0;
while ((m = re.exec(html))) {
  const body = m[3];
  // label: first meaningful snippet
  let label = body.trim().slice(0, 70).replace(/\s+/g, " ");
  const nm = body.match(/\/\* ==== (js\/[a-z0-9._-]+) ==== \*\//);
  if (nm) label = nm[1];
  if (body.includes("window.GUIDON_SEED = JSON.parse(")) label = "SEED (JSON.parse literal) + shell code on neighbours";
  rows.push({ i: idx++, tag: m[1], attrs: m[2].trim(), at: m.index, bytes: Buffer.byteLength(body), label, body });
}
const big = rows.filter((r) => r.bytes > 30000 || r.tag === "style");
console.log("total blocks", rows.length, "file bytes", Buffer.byteLength(html));
let sumScript = 0, sumStyle = 0;
for (const r of rows) { if (r.tag === "script") sumScript += r.bytes; else sumStyle += r.bytes; }
console.log("script bytes", sumScript, "style bytes", sumStyle, "other (markup)", Buffer.byteLength(html) - sumScript - sumStyle);
console.log("\nblocks >30 KB or style:");
for (const r of big) {
  const c = comp(r.body);
  console.log(`#${r.i} <${r.tag}${r.attrs ? " " + r.attrs : ""}> at ${r.at} raw ${c.raw} gz ${c.gz} br ${c.br}  :: ${r.label}`);
}
console.log("\nsmall script blocks (<=30KB): count", rows.filter((r) => r.tag === "script" && r.bytes <= 30000).length, "bytes", rows.filter((r) => r.tag === "script" && r.bytes <= 30000).reduce((a, r) => a + r.bytes, 0));
const whole = comp(html);
console.log("\nWHOLE FILE raw", whole.raw, "gz", whole.gz, "br", whole.br);
