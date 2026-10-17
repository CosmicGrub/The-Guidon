// diet-seed-split.mjs : ONE-SHOT converter for the spike. Reads the inline seed literal out of src/index.html (old shape),
// writes src/data/seed/*.json, and replaces the 5.5 MB line with the placeholder. Run from guidon-app/.
import { readFileSync, writeFileSync } from "node:fs";
import { readSeed } from "../seed-io.mjs";
import { writeSeedFiles, SEED_ANCHOR, usesSeedFiles } from "../seed-files.mjs";

const SRC = "src/index.html";
const txt = readFileSync(SRC, "utf8");
if (usesSeedFiles(txt)) { console.log("already split"); process.exit(0); }
const { data, raw } = readSeed(SRC);
const changed = writeSeedFiles(data);
const marker = "window.GUIDON_SEED = ";
const at = txt.indexOf(marker);
const eol = txt.indexOf("\n", at);
const line = txt.slice(at, eol);
if (!line.endsWith("};")) throw new Error("unexpected seed line ending: " + line.slice(-20));
if (line.slice(marker.length, -1) !== raw) throw new Error("the line is not exactly the literal readSeed() returned");
writeFileSync(SRC, txt.slice(0, at) + SEED_ANCHOR + txt.slice(eol), "utf8");
console.log(`wrote ${changed.length} files, replaced ${line.length} chars of src/index.html with the placeholder`);
