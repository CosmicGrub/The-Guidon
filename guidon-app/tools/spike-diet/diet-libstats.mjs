// diet-libstats.mjs : anatomy of the Reference Library blob in src/app-modules/library.js
import { readFileSync, writeFileSync } from "node:fs";
import { gzipSync, brotliCompressSync, constants } from "node:zlib";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const here = dirname(fileURLToPath(import.meta.url));
const src = readFileSync(process.argv[2], "utf8");
const lines = src.split("\n");
const line = lines.find((l) => l.startsWith("  const DOCS = JSON.parse("));
const startIdx = line.indexOf("JSON.parse(") + "JSON.parse(".length;
const lit = line.slice(startIdx, line.lastIndexOf(")"));
const json = JSON.parse(lit);
const docs = JSON.parse(json);
console.log("docs", docs.length, "json chars", json.length, "literal chars", lit.length, "line chars", line.length);
let pages = 0, chars = 0, two = 0, rn = 0, dots = 0, dotRuns = 0, tocChars = 0, ws = 0;
const per = [];
for (const d of docs) {
  let dc = 0, dtwo = 0;
  const toc = new Set(d.tocPageIndices);
  d.pages.forEach((p, i) => {
    pages++; chars += p.length; dc += p.length;
    if (/[^\u0000-ÿ]/.test(p)) { two++; dtwo++; }
    rn += (p.match(/\r\n/g) || []).length;
    for (const m of p.matchAll(/(\.{4,}|_{4,}|-{4,})/g)) { dots += m[0].length; dotRuns++; }
    ws += (p.match(/[ \t]{2,}/g) || []).reduce((a, s) => a + s.length, 0);
    if (toc.has(i)) tocChars += p.length;
  });
  per.push([d.id, d.pageCount, dc, dtwo, d.pdfBytes]);
}
console.log("pages", pages, "page chars", chars, "pages with non-Latin1", two, "CRLF count", rn, "leader runs", dotRuns, "leader chars", dots, "multi-space chars", ws, "toc page chars", tocChars);
for (const r of per) console.log(r[0].padEnd(16), "pages", String(r[1]).padStart(5), "chars", String(r[2]).padStart(8), "two-byte pages", String(r[3]).padStart(4), "pdfBytes", r[4]);
let nonLatin1 = 0;
for (let k = 0; k < json.length; k++) if (json.charCodeAt(k) > 255) nonLatin1++;
console.log("json non-latin1 chars", nonLatin1);
const comp = (s) => { const b = Buffer.from(s, "utf8"); return { raw: b.length, gz: gzipSync(b, { level: 9 }).length, br: brotliCompressSync(b, { params: { [constants.BROTLI_PARAM_QUALITY]: 11, [constants.BROTLI_PARAM_LGWIN]: 24, [constants.BROTLI_PARAM_SIZE_HINT]: b.length } }).length }; };
console.log("json     ", comp(json));
console.log("literal  ", comp(lit));
writeFileSync(join(process.env.DIET_OUT, "diet-library.json"), json);
// variant: CRLF->LF and collapse leader runs (what it would save; NOT recommended without owner sign-off)
const lf = json.replace(/\\r\\n/g, "\\n");
console.log("CRLF->LF json chars saved", json.length - lf.length);
const keys = Object.keys(docs[0]);
console.log("doc keys", keys.join(","));
