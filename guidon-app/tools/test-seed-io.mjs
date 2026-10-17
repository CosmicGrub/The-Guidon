/**
 * Unit test for tools/seed-io.mjs — the shared readSeed()/writeSeed() helper
 * every content-fix agent used to hand-roll its own (mismatched) version of
 * (see seed-io.mjs's own header for the full rationale).
 *
 * Unlike the rest of this suite, this doesn't launch a browser: seed-io.mjs
 * is pure Node fs/JSON logic with nothing that runs in a page, so there's
 * nothing a browser would add here.
 *
 * Covers, in order:
 *   1. readSeed() against the REAL src/index.html: known content survives
 *      parsing, and JSON.stringify(data) reproduces the extracted raw text
 *      exactly (a strong end-to-end round-trip check on real data).
 *   2. writeSeed() against a TEMP COPY of the file (never the real one):
 *      mutate a field, re-read, confirm the mutation landed, confirm every
 *      byte outside the seed line is unchanged.
 *   3. writeSeed() given data that can't be serialized (a circular
 *      reference): confirms it throws and leaves the temp file byte-for-
 *      byte untouched — the "never corrupt the file" guarantee.
 *   4. Confirms the REAL src/index.html is still byte-identical to how it
 *      started — this test must never actually modify it.
 *
 * The temp copy lives in the OS temp dir (not inside the repo), and is
 * removed in a finally block so it's cleaned up even if an assertion above
 * it throws.
 */
import { readFileSync, writeFileSync, unlinkSync, existsSync, mkdtempSync, mkdirSync, cpSync, rmSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { readSeed, writeSeed } from "./seed-io.mjs";
import { SEED_ANCHOR, SEED_DIR, usesSeedFiles } from "./seed-files.mjs";
import { loadManifest } from "./content-manifest.mjs";
import { renderCitation } from "./cite-schema.mjs";   // a card's source is a structured array since ROADMAP item F Wave 2

const REAL_PATH = "src/index.html";

let fails = 0;
const ok = (m) => console.log("  PASS  " + m);
const bad = (m) => { fails++; console.log("  FAIL  " + m); };

// Snapshot the real file's exact bytes up front so step 4 can prove this
// test never touched it, regardless of what happens in between.
const realBefore = readFileSync(REAL_PATH, "utf8");

// ── 1. readSeed() against the real file ──────────────────────────────────
const real = readSeed(REAL_PATH);

real.data && typeof real.data === "object"
  ? ok("readSeed() parses window.GUIDON_SEED from the real src/index.html")
  : bad("readSeed() did not return a parsed object");

const bq1 = real.data.board && Array.isArray(real.data.board.questions)
  ? real.data.board.questions.find((q) => q.id === "bq1")
  : null;
bq1 && bq1.q === "What are the seven Army Values?" && renderCitation(bq1.source) === "ADP 6-22"
  ? ok('known card "bq1" (Army Values, ADP 6-22) survived parsing intact')
  : bad("known card bq1 missing or changed: " + JSON.stringify(bq1));

// Exact, not "more than 900": the content manifest records how many cards the
// STATIC seed holds on its own, before any content pack adds to it.
Array.isArray(real.data.board.questions) && real.data.board.questions.length === loadManifest().seedOnly.board
  ? ok(`board.questions holds exactly the ${real.data.board.questions.length} seed-only cards the content manifest records`)
  : bad("board.questions holds " + (real.data.board.questions || []).length + " cards, the content manifest records " + loadManifest().seedOnly.board + " in the static seed (seedOnly.board) - if the seed really changed, run: node tools/content-manifest.mjs --write");

JSON.stringify(real.data) === real.raw
  ? ok("JSON.stringify(readSeed().data) reproduces the extracted raw text exactly")
  : bad("re-serializing readSeed().data did not reproduce the raw extracted text");

// ── 2. writeSeed() against a temp copy — mutate, re-read, confirm ───────
const tmpPath = join(tmpdir(), `guidon-seed-io-test-${process.pid}-${Date.now()}.html`);
try {
  // The INLINE shape (`window.GUIDON_SEED = {...};` on one line) is what src/index.html carried until the seed moved
  // to src/data/seed/*.json; readSeed/writeSeed still support it, so this section keeps proving it, on a temp copy
  // built by writing the real seed back inline into the real document.
  writeFileSync(tmpPath, usesSeedFiles(realBefore) ? realBefore.replace(SEED_ANCHOR, "window.GUIDON_SEED = " + real.raw + ";") : realBefore);
  const tmpOriginal = readFileSync(tmpPath, "utf8");

  const { data: before } = readSeed(tmpPath);
  const originalConcept = before.board.questions[0].concept;
  const SENTINEL = "SEED-IO-TEST-SENTINEL " + Date.now();
  before.board.questions[0].concept = SENTINEL;
  const totalCardsBefore = before.board.questions.length;

  const { bytesWritten } = writeSeed(before, tmpPath);
  bytesWritten > 0
    ? ok(`writeSeed() reports bytesWritten (${bytesWritten.toLocaleString()})`)
    : bad("writeSeed() reported zero bytesWritten");

  const { data: after } = readSeed(tmpPath);
  after.board.questions[0].concept === SENTINEL
    ? ok("mutated field landed after writeSeed() + fresh readSeed()")
    : bad("mutation did not land: " + after.board.questions[0].concept);

  after.board.questions.length === totalCardsBefore
    ? ok("board.questions count unchanged by the mutate/write/re-read cycle")
    : bad(`card count changed: ${totalCardsBefore} -> ${after.board.questions.length}`);

  after.board.questions[1] && JSON.stringify(after.board.questions[1]) === JSON.stringify(before.board.questions[1])
    ? ok("an untouched card (index 1) is unchanged")
    : bad("an untouched card changed unexpectedly");

  // Byte-for-byte check on everything OUTSIDE the seed line: locate the
  // marker in both the pre-write temp content and the post-write file, and
  // diff the prefix (before the assignment) and suffix (from the line's
  // newline onward) directly, independent of seed-io's own internals.
  const marker = "window.GUIDON_SEED";
  const tmpAfterRaw = readFileSync(tmpPath, "utf8");
  const idxBefore = tmpOriginal.indexOf(marker);
  const idxAfter = tmpAfterRaw.indexOf(marker);
  const lineEndBefore = tmpOriginal.indexOf("\n", idxBefore);
  const lineEndAfter = tmpAfterRaw.indexOf("\n", idxAfter);

  tmpOriginal.slice(0, idxBefore) === tmpAfterRaw.slice(0, idxAfter)
    ? ok("everything before the seed assignment is byte-for-byte unchanged")
    : bad("content before the seed assignment changed");

  tmpOriginal.slice(lineEndBefore) === tmpAfterRaw.slice(lineEndAfter)
    ? ok("everything after the seed's line (rest of the ~29k-line file) is byte-for-byte unchanged")
    : bad("content after the seed's line changed");

  originalConcept !== SENTINEL
    ? ok("sanity: the mutated field actually had a different original value")
    : bad("sanity check itself was invalid — original value equalled the sentinel");

  // ── 3. writeSeed() with unserializable data must throw and leave the
  // file untouched — the "never corrupt the file" guarantee. ─────────────
  const beforeBadWrite = readFileSync(tmpPath, "utf8");
  const circular = { a: 1 };
  circular.self = circular;
  let threw = false;
  try {
    writeSeed(circular, tmpPath);
  } catch (e) {
    threw = true;
  }
  threw
    ? ok("writeSeed() throws on unserializable data (circular reference) instead of writing garbage")
    : bad("writeSeed() did not throw on a circular reference");

  const afterBadWrite = readFileSync(tmpPath, "utf8");
  afterBadWrite === beforeBadWrite
    ? ok("file is untouched after a writeSeed() call that threw during serialization")
    : bad("file was modified even though writeSeed() threw — corruption risk");

  // No leftover seed-io-internal temp file should survive a failed write.
  const leaked = existsSync(`${tmpPath}.seed-io-${process.pid}`);
  !leaked
    ? ok("no internal temp file leaked after a failed write")
    : bad("an internal temp file was left behind after a failed write");
} finally {
  if (existsSync(tmpPath)) unlinkSync(tmpPath);
}

// ── 2b. The FILES shape: the seed is src/data/seed/<key>.json and the document carries the placeholder ──
if (usesSeedFiles(realBefore)) {
  const dir = mkdtempSync(join(tmpdir(), `guidon-seed-files-${process.pid}-`));
  try {
    mkdirSync(join(dir, "data"), { recursive: true });
    writeFileSync(join(dir, "index.html"), realBefore);
    cpSync(SEED_DIR, join(dir, "data", "seed"), { recursive: true });
    const snap = () => Object.fromEntries(readdirSync(join(dir, "data", "seed")).map((f) => [f, readFileSync(join(dir, "data", "seed", f), "utf8")]));
    const filesBefore = snap();
    const { data: d0 } = readSeed(join(dir, "index.html"));
    JSON.stringify(d0) === real.raw ? ok("files shape: readSeed() returns exactly the object the real files describe (key order included)") : bad("files shape: readSeed() differs from the real seed");
    d0.board.questions[3].concept = "SEED-FILES-TEST " + Date.now();
    writeSeed(d0, join(dir, "index.html"));
    const filesAfter = snap();
    const changed = Object.keys(filesAfter).filter((f) => filesAfter[f] !== filesBefore[f]);
    changed.length === 1 && changed[0] === "board.json"
      ? ok("files shape: editing one card rewrote exactly one file (board.json), no other seed file moved")
      : bad("files shape: expected only board.json to change, got " + JSON.stringify(changed));
    const a = filesBefore["board.json"].split("\n"), b = filesAfter["board.json"].split("\n");
    const diffLines = a.length === b.length ? a.filter((l, i) => l !== b[i]).length : -1;
    diffLines === 1
      ? ok("files shape: ... and exactly ONE line of that file changed - the property that lets two PRs editing different cards merge cleanly")
      : bad("files shape: expected one changed line in board.json, got " + diffLines);
    readFileSync(join(dir, "index.html"), "utf8") === realBefore ? ok("files shape: the document itself is untouched by a seed write") : bad("files shape: writeSeed() modified the HTML");
    const again = writeSeed(readSeed(join(dir, "index.html")).data, join(dir, "index.html"));
    JSON.stringify(snap()) === JSON.stringify(filesAfter) && again.bytesWritten > 0 ? ok("files shape: a second write of the same data changes no file (the serializer is deterministic)") : bad("files shape: a second write changed a file");
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

// ── 4. The real file must be completely untouched by this whole run ─────
const realAfter = readFileSync(REAL_PATH, "utf8");
realAfter === realBefore
  ? ok("the real src/index.html is byte-for-byte unchanged after this test run")
  : bad("the real src/index.html was modified by this test — this must never happen");

console.log("\n" + (fails ? `SEED-IO TEST: ${fails} FAILURE(S)` : "SEED-IO TEST: all passed"));
process.exit(fails ? 1 : 0);
