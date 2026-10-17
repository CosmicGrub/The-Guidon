/**
 * diet-merge-demo.mjs --inline <commit with the one-line seed> --split <commit with seed files> --scratch <dir>
 * What does the single-line seed do to merges? Builds pairs of throwaway commits with git plumbing (a private index file,
 * the working tree is never touched) that each make ONE small content edit, then asks git to merge them (merge-tree).
 * Run for the old shape (src/index.html line) and the new one (src/data/seed/*.json).
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const argv = process.argv.slice(2);
const opt = (n) => { const i = argv.indexOf("--" + n); return i >= 0 ? argv[i + 1] : null; };
const REPO = resolve("..");           // run from guidon-app/
const INLINE = opt("inline"), SPLIT = opt("split"), SCRATCH = resolve(opt("scratch"));
mkdirSync(SCRATCH, { recursive: true });
const git = (args, env = {}, input) => execFileSync("git", args, { cwd: REPO, encoding: "utf8", env: { ...process.env, ...env }, input, maxBuffer: 256 * 1024 * 1024, stdio: ["pipe", "pipe", "pipe"] });
const show = (commit, path) => git(["show", `${commit}:${path}`]);
const author = { GIT_AUTHOR_NAME: "diet", GIT_AUTHOR_EMAIL: "diet@example.invalid", GIT_COMMITTER_NAME: "diet", GIT_COMMITTER_EMAIL: "diet@example.invalid" };

function commitWith(base, edits, tag) {
  const idx = join(SCRATCH, "diet-idx-" + tag);
  rmSync(idx, { force: true });
  const env = { GIT_INDEX_FILE: idx, ...author };
  git(["read-tree", base], env);
  for (const [path, text] of edits) {
    const blob = git(["hash-object", "-w", "--stdin"], env, text).trim();
    git(["update-index", "--cacheinfo", `100644,${blob},${path}`], env);
  }
  const tree = git(["write-tree"], env).trim();
  const c = git(["commit-tree", tree, "-p", base, "-m", tag], env).trim();
  rmSync(idx, { force: true });
  return c;
}
function merge(a, b) {
  try { git(["merge-tree", "--write-tree", "--name-only", a, b]); return { conflict: false }; }
  catch (e) { const out = String(e.stdout || ""); return { conflict: true, files: out.split("\n").slice(1).filter((l) => l && !l.startsWith("CONFLICT") && !l.startsWith("Auto-merging")).slice(0, 4), msg: out.split("\n").filter((l) => l.startsWith("CONFLICT")).slice(0, 2).join(" | ") }; }
}
const replaceOnce = (text, from, to) => { const i = text.indexOf(from); if (i < 0 || text.indexOf(from, i + 1) >= 0) throw new Error("edit anchor not unique: " + from.slice(0, 60)); return text.slice(0, i) + to + text.slice(i + from.length); };

const rows = [];
// ---- the two edit sites we use: board cards bq1 / bq2 and doctrine's first entry
const INL = "guidon-app/src/index.html";
const inlineText = show(INLINE, INL);
const cardQ = (text, n) => { const m = [...text.matchAll(/"q":"([^"\\]{20,120})"/g)][n]; return m[0]; };
const boardEdit = (n, tag) => [cardQ(inlineText, n), cardQ(inlineText, n).replace(/"$/, ` (${tag})"`)];
const doctrineTitle = [...inlineText.matchAll(/"title":"([^"\\]{15,80})"/g)][0][0];
const A = boardEdit(5, "edit A"), B = boardEdit(400, "edit B"), A2 = boardEdit(5, "edit B on the same card");

function scenario(name, editsFor) {
  const inl = [commitWith(INLINE, editsFor("inline", 1), name + "-i1"), commitWith(INLINE, editsFor("inline", 2), name + "-i2")];
  const spl = [commitWith(SPLIT, editsFor("split", 1), name + "-s1"), commitWith(SPLIT, editsFor("split", 2), name + "-s2")];
  rows.push({ name, inline: merge(inl[0], inl[1]), split: merge(spl[0], spl[1]) });
}
const inlineEdit = (sites) => [[INL, sites.reduce((t, [f, to]) => replaceOnce(t, f, to), inlineText)]];
const splitPath = "guidon-app/src/data/seed/board.json";
const splitBoard = show(SPLIT, splitPath);
const splitEdit = (path, text, sites) => [[path, sites.reduce((t, [f, to]) => replaceOnce(t, f, to), text)]];

scenario("two PRs fix two DIFFERENT board cards", (shape, who) => {
  const site = who === 1 ? A : B;
  return shape === "inline" ? inlineEdit([site]) : splitEdit(splitPath, splitBoard, [site]);
});
scenario("two PRs fix the SAME board card differently", (shape, who) => {
  const site = who === 1 ? A : A2;
  return shape === "inline" ? inlineEdit([site]) : splitEdit(splitPath, splitBoard, [site]);
});
const splitDoctrine = show(SPLIT, "guidon-app/src/data/seed/doctrine.json");
scenario("one PR edits a board card, another edits a doctrine entry", (shape, who) => {
  if (who === 1) return shape === "inline" ? inlineEdit([A]) : splitEdit(splitPath, splitBoard, [A]);
  const to = doctrineTitle.replace(/"$/, ' (doctrine edit)"');
  return shape === "inline" ? inlineEdit([[doctrineTitle, to]]) : splitEdit("guidon-app/src/data/seed/doctrine.json", splitDoctrine, [[doctrineTitle, to]]);
});
for (const r of rows) console.log(`${r.name.padEnd(62)} one-line seed: ${r.inline.conflict ? "CONFLICT" : "clean"}   seed files: ${r.split.conflict ? "CONFLICT" : "clean"}`);
console.log("\n(each pair = two commits off the same base, each changing one string; git merge-tree --write-tree decides)");
writeFileSync(join(SCRATCH, "diet-merge-demo.json"), JSON.stringify(rows, null, 1));
