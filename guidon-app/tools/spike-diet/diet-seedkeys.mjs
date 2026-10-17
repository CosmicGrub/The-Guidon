// diet-seedkeys.mjs <built-index.html> : top-level seed key sizes, non-Latin1 counts; writes diet-seed.json
import { readFileSync, writeFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const here = dirname(fileURLToPath(import.meta.url));
const html = readFileSync(process.argv[2], "utf8");
const st = "window.GUIDON_SEED = JSON.parse(";
const at = html.indexOf(st);
if (at < 0) throw new Error("no JSON.parse seed");
let p = at + st.length, i = p + 1, esc = false;
for (; i < html.length; i++) { const c = html[i]; if (esc) { esc = false; continue; } if (c === "\\") { esc = true; continue; } if (c === '"') break; }
const lit = html.slice(p, i + 1);
const json = JSON.parse(lit);
const seed = JSON.parse(json);
let tot = 0; const rows = [];
for (const k of Object.keys(seed)) { const s = JSON.stringify(seed[k]); rows.push([k, Buffer.byteLength(s), gzipSync(s, { level: 9 }).length]); tot += Buffer.byteLength(s); }
rows.sort((a, b) => b[1] - a[1]);
console.log("literal chars", lit.length, "json chars", json.length, "json utf8 bytes", Buffer.byteLength(json), "sum of key bytes", tot);
for (const r of rows) console.log(r[0].padEnd(16), String(r[1]).padStart(9), "gz", String(r[2]).padStart(8));
let nonLatin1 = 0, nonAscii = 0;
for (let k = 0; k < json.length; k++) { const c = json.charCodeAt(k); if (c > 255) nonLatin1++; if (c > 127) nonAscii++; }
console.log("non-latin1 chars:", nonLatin1, "non-ascii chars:", nonAscii);
writeFileSync(join(process.env.DIET_OUT, "diet-seed.json"), json);
