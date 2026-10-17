// diet-compare.mjs <a.html> <b.html> : are two built pages byte-identical once the build-sha / dirty stamps are normalised?
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
const norm = (s) => s.replace(/window\.GUIDON_BUILD_SHA = "[0-9a-f]*";/, 'window.GUIDON_BUILD_SHA = "<sha>";').replace(/window\.GUIDON_BUILD_DIRTY = (true|false);/, "window.GUIDON_BUILD_DIRTY = <dirty>;");
const a = norm(readFileSync(process.argv[2], "utf8")), b = norm(readFileSync(process.argv[3], "utf8"));
const h = (s) => createHash("sha256").update(s).digest("hex").slice(0, 16);
console.log(`a ${a.length} chars sha ${h(a)}\nb ${b.length} chars sha ${h(b)}`);
if (a === b) { console.log("IDENTICAL (after normalising BUILD_SHA / BUILD_DIRTY)"); process.exit(0); }
let i = 0; const n = Math.min(a.length, b.length);
while (i < n && a[i] === b[i]) i++;
console.log("DIFFERENT at char " + i + "\n a: " + JSON.stringify(a.slice(Math.max(0, i - 60), i + 80)) + "\n b: " + JSON.stringify(b.slice(Math.max(0, i - 60), i + 80)));
process.exit(1);
