/**
 * The study-content seed as FILES (boot-diet spike, standalone step: no runtime change).
 *
 * WHERE THE SEED LIVES. Until this spike it was one 5.5 MB LINE of src/index.html
 * (`window.GUIDON_SEED = {...}`). Every content correction - 68 of the repo's 529
 * commits - rewrote that one line, so two PRs touching two different board cards
 * always conflicted, GitHub could not show the diff, and every tool that edited
 * content read/spliced it through tools/seed-io.mjs.
 *
 * Now the seed is src/data/seed/<key>.json (one file per top-level key, in the order
 * src/data/seed/_order.json lists) and src/index.html carries ONE placeholder line,
 * SEED_ANCHOR. tools/build.mjs injects the files back as the SAME object literal in
 * the SAME key order, so dist/guidon-standalone.html and web/index.html are byte
 * identical to what the old one-line seed produced (the spike asserts exactly that).
 *
 * FILE FORMAT. Valid JSON, line-granular so git can merge it: an object value puts
 * each property on its own line; an array property (board.questions,
 * doctrine.entries, scenarios.scenarios ...) puts each element on its own line,
 * compact. A top-level array (creeds) is one element per line. Everything else is
 * compact. Two PRs that edit different cards touch different lines and merge cleanly;
 * the serializer is deterministic, so a second write changes nothing.
 */
import { readFileSync, writeFileSync, existsSync, mkdirSync, readdirSync, renameSync, unlinkSync } from "node:fs";
import { join } from "node:path";

export const SEED_DIR = "src/data/seed";
export const SEED_ORDER_FILE = "_order.json";
/** The one placeholder in src/index.html that the build replaces with the assembled seed literal. */
export const SEED_ANCHOR = "window.GUIDON_SEED = /*@@SEED@@*/ {};";

const compact = (v) => JSON.stringify(v);

/** Line-granular, deterministic serialization of ONE top-level seed value. */
export function serializeValue(v) {
  const elems = (arr) => (arr.length ? "[\n" + arr.map(compact).join(",\n") + "\n]" : "[]");
  if (Array.isArray(v)) return elems(v) + "\n";
  if (v && typeof v === "object") {
    const keys = Object.keys(v);
    if (!keys.length) return "{}\n";
    const lines = keys.map((k) => JSON.stringify(k) + ": " + (Array.isArray(v[k]) ? elems(v[k]) : compact(v[k])));
    return "{\n" + lines.join(",\n") + "\n}\n";
  }
  return compact(v) + "\n";
}

/** Writes <dir>/<key>.json for every key plus _order.json. Returns the names of the files whose bytes changed. */
export function writeSeedFiles(seed, dir = SEED_DIR) {
  mkdirSync(dir, { recursive: true });
  const keys = Object.keys(seed);
  const changed = [];
  const put = (name, text) => {
    const file = join(dir, name);
    if (existsSync(file) && readFileSync(file, "utf8") === text) return;
    const tmp = file + ".tmp-" + process.pid;
    writeFileSync(tmp, text, "utf8");
    try { renameSync(tmp, file); } finally { if (existsSync(tmp)) { try { unlinkSync(tmp); } catch { /* best effort */ } } }
    changed.push(name);
  };
  for (const k of keys) {
    if (!/^[A-Za-z0-9_]+$/.test(k)) throw new Error(`seed-files: top-level key ${JSON.stringify(k)} is not file-name safe`);
    put(k + ".json", serializeValue(seed[k]));
  }
  put(SEED_ORDER_FILE, JSON.stringify(keys, null, 1) + "\n");
  // a key that no longer exists must not linger as an orphan file
  for (const f of readdirSync(dir)) {
    if (f === SEED_ORDER_FILE || !f.endsWith(".json")) continue;
    if (!keys.includes(f.slice(0, -5))) throw new Error(`seed-files: ${join(dir, f)} is not in the seed any more - delete it (the build refuses orphan seed files)`);
  }
  return changed;
}

/** Reads the seed object back, keys in _order.json order. Refuses a missing, extra or unparsable file loudly. */
export function readSeedFiles(dir = SEED_DIR) {
  const orderPath = join(dir, SEED_ORDER_FILE);
  if (!existsSync(orderPath)) throw new Error(`seed-files: ${orderPath} is missing`);
  const keys = JSON.parse(readFileSync(orderPath, "utf8"));
  if (!Array.isArray(keys) || !keys.length) throw new Error(`seed-files: ${orderPath} must be a non-empty array of top-level seed keys`);
  const onDisk = readdirSync(dir).filter((f) => f.endsWith(".json") && f !== SEED_ORDER_FILE).map((f) => f.slice(0, -5)).sort();
  const want = keys.slice().sort();
  if (JSON.stringify(onDisk) !== JSON.stringify(want)) throw new Error(`seed-files: ${dir} holds [${onDisk.join(",")}] but ${SEED_ORDER_FILE} names [${want.join(",")}]`);
  const seed = {};
  for (const k of keys) {
    const file = join(dir, k + ".json");
    try { seed[k] = JSON.parse(readFileSync(file, "utf8")); }
    catch (e) { throw new Error(`seed-files: ${file} is not valid JSON (${e.message})`); }
  }
  return seed;
}

/** True when `htmlText` carries the placeholder instead of an inline literal. */
export const usesSeedFiles = (htmlText) => htmlText.includes(SEED_ANCHOR);
