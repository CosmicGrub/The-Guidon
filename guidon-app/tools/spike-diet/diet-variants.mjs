/**
 * diet-variants.mjs : builds throwaway MEASUREMENT variants of the built web page for the boot-diet design spike.
 * Not a shipped artifact and not part of npm test. Every variant is a text transform of the REAL web/index.html
 * (so it carries the real seed, real library data and real app code); the transforms are deliberately small and
 * each one is an asserted exactly-once edit, in the build.mjs style.
 *
 *   node tools/spike-diet/diet-variants.mjs --web web --out <dir> [--names base,ascii,...]
 *
 * Variants (see the design document for what each one means):
 *   base        web/ as built
 *   ascii       seed + library literals re-encoded ASCII-only (\\uXXXX inside the JSON text) so the script source
 *               stays a one-byte string and V8's one-byte JSON fast path is used; no structural change
 *   libtail     library DATA moves to its own <script> at the very end of <body>, AFTER an explicit app.start()
 *               trigger, so Home can render while the blob is still being tokenised/evaluated
 *   libinert    library page text -> one inert <script type="application/json"> per document, parsed on first open
 *   libfetch    library page text -> assets/library/<id>.json, fetched on first open of that document
 *   seedinert   seed -> one inert JSON block per top-level key + lazy per-key accessors (sync, no await anywhere)
 *   seedfetch   seed -> assets/seed.json fetched from <head>, store.init() awaits it (load-time readers deferred)
 *   inertall    libinert + seedinert
 *   fetchall    libfetch + seedfetch
 *   inertnolib  seedinert only on top of libfetch  (seed inert, library fetched)
 */
import { readFileSync, writeFileSync, mkdirSync, cpSync, rmSync, existsSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { gzipSync, brotliCompressSync, constants } from "node:zlib";

const argv = process.argv.slice(2);
const opt = (n, d) => { const i = argv.indexOf("--" + n); return i >= 0 ? argv[i + 1] : d; };
const WEB = resolve(opt("web", "web"));
const OUT = resolve(opt("out"));
const NAMES = opt("names", "base,ascii,libtail,libinert,libfetch,seedinert,seedfetch,inertall,fetchall").split(",");

const baseHtml = readFileSync(join(WEB, "index.html"), "utf8");

/* ------------------------------------------------------------------ helpers */
function once(html, find, replace, label) {
  const parts = html.split(find);
  if (parts.length !== 2) throw new Error(`variants: anchor "${label}" matched ${parts.length - 1} times (expected exactly 1)`);
  return parts[0] + replace + parts[1];
}
function regexOnce(html, re, fn, label) {
  const ms = [...html.matchAll(re)];
  if (ms.length !== 1) throw new Error(`variants: regex anchor "${label}" matched ${ms.length} times (expected exactly 1)`);
  const m = ms[0];
  return html.slice(0, m.index) + fn(m) + html.slice(m.index + m[0].length);
}
/** [start,end) of the "..." JS string literal that begins at html[from]. */
function stringLiteralAt(html, from) {
  if (html[from] !== '"') throw new Error("variants: expected a string literal at " + from);
  let esc = false;
  for (let i = from + 1; i < html.length; i++) {
    const c = html[i];
    if (esc) { esc = false; continue; }
    if (c === "\\") { esc = true; continue; }
    if (c === '"') return [from, i + 1];
  }
  throw new Error("variants: unterminated string literal");
}
/** JSON text with every char >= 0x7f written as \\uXXXX (valid JSON, ASCII only, one-byte JS string). */
const asciiJson = (json) => json.replace(/[\u007f-￿]/g, (c) => "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0"));
/** same, plus every "<" as < so an inert <script type=application/json> block can never contain "</script" or "<!--". */
const inertJson = (json) => asciiJson(json).replace(/</g, "\\u003c");
/** a JS string literal for `text` (JSON.stringify gives correct escaping; ASCII input stays ASCII). */
const jsLit = (text) => JSON.stringify(text);

/** the JSON.parse("...") literal whose call starts at `startMarker`; returns {json, litStart, litEnd}. */
function jsonLiteralAfter(html, startMarker, from = 0) {
  const at = html.indexOf(startMarker, from);
  if (at < 0) throw new Error("variants: marker not found: " + startMarker);
  const [litStart, litEnd] = stringLiteralAt(html, at + startMarker.length);
  const json = JSON.parse(html.slice(litStart, litEnd));
  return { json, litStart, litEnd, at };
}
function scriptBlockAround(html, idx) {
  const open = html.lastIndexOf("<script", idx);
  const openEnd = html.indexOf(">", open) + 1;
  const close = html.indexOf("</script>", idx);
  return { open, openEnd, close, closeEnd: close + "</script>".length, body: html.slice(openEnd, close) };
}
function blockWithMarker(html, marker) {
  const idx = html.indexOf(marker);
  if (idx < 0) throw new Error("variants: block marker not found: " + marker);
  if (html.indexOf(marker, idx + 1) >= 0) throw new Error("variants: block marker not unique: " + marker);
  return scriptBlockAround(html, idx);
}
function replaceBlockBody(html, blk, newBody) { return html.slice(0, blk.openEnd) + newBody + html.slice(blk.close); }

const SEED_START = "window.GUIDON_SEED = JSON.parse(";
const LIB_MARK = "/* ==== js/library.js ==== */";
const DOCS_START = "const DOCS = JSON.parse(";

/* ------------------------------------------------------------------ transforms */
function tAscii(html) {
  // seed
  const s = jsonLiteralAfter(html, SEED_START);
  const seedJson = JSON.parse(s.json);
  void seedJson;
  html = html.slice(0, s.litStart) + jsLit(asciiJson(s.json)) + html.slice(s.litEnd);
  // library
  const libBlk = blockWithMarker(html, LIB_MARK);
  const l = jsonLiteralAfter(html, DOCS_START, libBlk.open);
  html = html.slice(0, l.litStart) + jsLit(asciiJson(l.json)) + html.slice(l.litEnd);
  return html;
}

/** Library: returns {html, docs} with the DOCS literal replaced by a catalogue (no pages) and the module patched
 *  to call ensurePages(d) before the reader opens a document. `mode` = "fetch" | "inert". */
function tLibrary(html, mode, extras) {
  const libBlk = blockWithMarker(html, LIB_MARK);
  const l = jsonLiteralAfter(html, DOCS_START, libBlk.open);
  const docs = JSON.parse(l.json);
  const pagesById = {};
  const catalogue = docs.map((d) => { pagesById[d.id] = d.pages; const c = Object.assign({}, d); delete c.pages; return c; });
  let body = libBlk.body;
  const litRel = [l.litStart - libBlk.openEnd, l.litEnd - libBlk.openEnd];
  body = body.slice(0, litRel[0]) + jsLit(asciiJson(JSON.stringify(catalogue))) + body.slice(litRel[1]);
  const helper = `
  /* ---- spike: page text is NOT in the DOCS catalogue; ensurePages(d) loads it (mode: ${mode}) ---- */
  const __pagesP = {};
  function ensurePages(d) {
    if (d.pages) return Promise.resolve(d);
    if (__pagesP[d.id]) return __pagesP[d.id];
    return (__pagesP[d.id] = (async () => {
      ${mode === "fetch"
        ? `const r = await fetch("assets/library/" + d.id + ".json"); if (!r.ok) throw new Error("library " + d.id + ": HTTP " + r.status); d.pages = await r.json();`
        : `const n = document.getElementById("guidon-lib-" + d.id); if (!n) throw new Error("library " + d.id + ": data block missing"); d.pages = JSON.parse(n.textContent);`}
      return d;
    })());
  }
`;
  body = once(body, "  function byId(id) {", helper + "  function byId(id) {", "library byId anchor");
  body = once(body, "    if (activeDoc) return renderDetail(mount);\n    return renderList(mount);",
    "    if (activeDoc) { const __d = byId(activeDoc); if (__d) { try { await ensurePages(__d); } catch (e) { mount.appendChild(el(\"p.hint\", { text: \"This document could not be loaded: \" + (e && e.message) })); return; } } return renderDetail(mount); }\n    return renderList(mount);", "library render tail");
  html = replaceBlockBody(html, libBlk, body);
  let inertBlocks = "";
  for (const d of docs) {
    if (mode === "inert") inertBlocks += `<script type="application/json" id="guidon-lib-${d.id}">${inertJson(JSON.stringify(pagesById[d.id]))}</script>\n`;
    else extras.files["assets/library/" + d.id + ".json"] = Buffer.from(JSON.stringify(pagesById[d.id]), "utf8");
  }
  if (mode === "inert") {
    // put the inert text where the module was, so document order matches the base layout
    const blk2 = blockWithMarker(html, LIB_MARK);
    html = html.slice(0, blk2.closeEnd) + "\n" + inertBlocks + html.slice(blk2.closeEnd);
  }
  return html;
}

/** Library data tail: DOCS parsed in a script at the very end of <body>; app.start() fired just before it. */
function tLibTail(html) {
  const libBlk = blockWithMarker(html, LIB_MARK);
  const l = jsonLiteralAfter(html, DOCS_START, libBlk.open);
  let body = libBlk.body;
  const litRel = [l.litStart - libBlk.openEnd, l.litEnd - libBlk.openEnd];
  const lit = body.slice(litRel[0], litRel[1]);
  body = body.slice(0, litRel[0]) + '"[]"' + body.slice(litRel[1]);
  // DOCS stays a const array, filled IN PLACE when the tail script runs; the public render() waits for that fill
  body = once(body, "  G.library = { render: render, DOCS: DOCS, _pdfAvailable: undefined, _openId: null };",
    `  const __ready = new Promise((res) => { window.__guidonLibFill = (arr) => { arr.forEach((x) => DOCS.push(x)); res(); }; });
  G.library = { render: async function (mount) { await __ready; return render(mount); }, DOCS: DOCS, _pdfAvailable: undefined, _openId: null };`, "G.library assign");
  html = replaceBlockBody(html, libBlk, body);
  // start trigger + tail script
  const shellStart = "if (document.readyState === \"loading\") document.addEventListener(\"DOMContentLoaded\", () => app.start());\n  else app.start();";
  html = once(html, shellStart, "window.__guidonStart = () => app.start();", "app.start trigger");
  const tail = `<script>window.__guidonStart();</script>\n<script>\nwindow.__guidonLibFill(JSON.parse(${lit}));\n</script>\n`;
  html = once(html, "</script>\n</body>\n</html>", "</script>\n" + tail + "</body>\n</html>", "document terminator");
  return html;
}

/** Seed lazily parsed per top-level key from inert JSON blocks. */
function tSeedInert(html, opts = {}) {
  const s = jsonLiteralAfter(html, SEED_START);
  const seed = JSON.parse(s.json);
  const keys = Object.keys(seed);
  const blk = scriptBlockAround(html, s.at);
  // 1. the classic script keeps everything except the seed literal; installer + lazy accessors replace it
  const meta = { board: seed.board.questions.length, acronyms: seed.acronyms.terms.length, doctrine: seed.doctrine.entries.length };
  const installer = `window.GUIDON_SEED_META = ${JSON.stringify(meta)};
(function () {
  var cache = Object.create(null), S = {}, trace = window.__seedTrace;
  ${JSON.stringify(keys)}.forEach(function (k) {
    Object.defineProperty(S, k, { enumerable: true, configurable: true,
      get: function () {
        if (!(k in cache)) {
          var t0 = performance.now();
          cache[k] = JSON.parse(document.getElementById("guidon-seed-" + k).textContent);
          if (trace) trace.push({ k: k, t: Math.round(t0), ms: +(performance.now() - t0).toFixed(1), home: !!(window.__diet && window.__diet.homeAt), stack: new Error().stack.split("\\n").slice(2, 5).map(function (x) { return x.trim().slice(0, 90); }) });
        }
        return cache[k];
      },
      set: function (v) { cache[k] = v; } });
  });
  window.GUIDON_SEED = S;
})()`;
  const bodyNew = blk.body.slice(0, s.at - blk.openEnd) + installer + blk.body.slice(s.litEnd + 1 - blk.openEnd);
  // NOTE: s.litEnd is the end of the literal; the char after it is ")" of JSON.parse(...) - consumed via +1
  html = replaceBlockBody(html, blk, bodyNew);
  // 2. inert blocks BEFORE the installer's block (so ids exist), ASCII-only JSON
  const blk2 = scriptBlockAround(html, html.indexOf("var cache = Object.create(null), S = {}, trace"));
  let inert = "";
  for (const k of keys) inert += `<script type="application/json" id="guidon-seed-${k}">${inertJson(JSON.stringify(seed[k]))}</script>\n`;
  html = html.slice(0, blk2.open) + inert + html.slice(blk2.open);
  return metaPatches(html);
}
function metaPatches(html) {
  // DEMO_NOTES["#/board"] and the tour stop read board.questions.length synchronously at buildShell()
  const boardRe = /const n = \(s && s\.board && s\.board\.questions && s\.board\.questions\.length\) \|\| null;/g;
  const nb = (html.match(boardRe) || []).length;
  if (nb !== 3) throw new Error("variants: expected 3 board-count readers, found " + nb);
  html = html.replace(boardRe, "const n = (window.GUIDON_SEED_META && window.GUIDON_SEED_META.board) || null;");
  html = once(html, "const terms = (window.GUIDON_SEED && window.GUIDON_SEED.acronyms && window.GUIDON_SEED.acronyms.terms) || [];", "const terms = { length: (window.GUIDON_SEED_META && window.GUIDON_SEED_META.acronyms) || 0 };", "acronym count reader");
  return html;
}
function tLoadContentLazy(html) {
  // eager copy -> lazy per-key accessors on state.seed
  const a = html.indexOf("    if (window.GUIDON_SEED) {\n      const S = window.GUIDON_SEED;");
  const b = html.indexOf("      state.seed.prt = S.prt;\n      return;", a);
  if (a < 0 || b < 0) throw new Error("variants: loadContent embedded branch not found");
  let seg = html.slice(a, b);
  seg = seg.replace(/^\s*state\.seed\.(\w+) = (S\.\w+ \|\| [^;]+);$/gm, (m0, k, rhs) => (k === "prt" ? m0 : `      __lz(${JSON.stringify(k)}, () => ${rhs});`));
  seg = seg.replace("      const S = window.GUIDON_SEED;", `      const S = window.GUIDON_SEED;
      const __lz = (k, thunk) => { let v, has = false; Object.defineProperty(state.seed, k, { configurable: true, enumerable: true, get() { if (!has) { v = thunk(); has = true; } return v; }, set(x) { v = x; has = true; } }); };`);
  return html.slice(0, a) + seg + html.slice(b);
}
function tCyberLazy(html) {
  const m6 = blockWithMarker(html, "/* ==== js/06-opsec-cyber-curriculum.js ==== */");
  let b6 = once(m6.body, "  var scenarioList = seed.scenarios && Array.isArray(seed.scenarios.scenarios) ? seed.scenarios.scenarios : null;",
    "  var scenarioList = { find: function (f) { var l = seed.scenarios && Array.isArray(seed.scenarios.scenarios) ? seed.scenarios.scenarios : null; return l ? l.find(f) : undefined; } };", "scenarioList");
  html = replaceBlockBody(html, m6, b6);
  const m7 = blockWithMarker(html, "/* ==== js/07-cyber-fundamentals.js ==== */");
  const b7 = once(m7.body, "G.opsec.fundamentals = { CATEGORY: CATEGORY, cards: cardsInBank(), terms: termsInBank(), selfCheck: selfCheck.slice() };",
    "G.opsec.fundamentals = { CATEGORY: CATEGORY, get cards() { return cardsInBank(); }, get terms() { return termsInBank(); }, selfCheck: selfCheck.slice() };", "fundamentals");
  return replaceBlockBody(html, m7, b7);
}

/** Seed fetched from <head>; store.init() awaits; the three load-time readers deferred behind GUIDON_SEED_READY. */
function tSeedFetch(html, extras) {
  const s = jsonLiteralAfter(html, SEED_START);
  const seed = JSON.parse(s.json);
  extras.files["assets/seed.json"] = Buffer.from(s.json, "utf8");
  const blk = scriptBlockAround(html, s.at);
  const bodyNew = blk.body.slice(0, s.at - blk.openEnd) + "window.GUIDON_SEED = undefined" + blk.body.slice(s.litEnd + 1 - blk.openEnd);
  html = replaceBlockBody(html, blk, bodyNew);
  // metadata for the sync readers + the head fetch
  const meta = { board: seed.board.questions.length, acronyms: seed.acronyms.terms.length, doctrine: seed.doctrine.entries.length };
  html = once(html, "<!DOCTYPE html>\n<html lang=\"en\" data-theme=\"field-manual\" data-motion=\"rich\" data-type=\"command\">\n<head>\n<script>", `<!DOCTYPE html>\n<html lang="en" data-theme="field-manual" data-motion="rich" data-type="command">\n<head>\n<script>window.GUIDON_SEED_META = ${JSON.stringify(meta)};\nwindow.GUIDON_SEED_PROMISE = fetch("assets/seed.json").then(function (r) { if (!r.ok) throw new Error("seed HTTP " + r.status); return r.json(); });\nwindow.GUIDON_SEED_READY = window.GUIDON_SEED_PROMISE.then(function (s) { window.GUIDON_SEED = s; return s; });</script>\n<script>`, "head fetch");
  html = metaPatches(html);
  html = once(html, "    if (window.GUIDON_SEED) {\n      const S = window.GUIDON_SEED;", "    if (window.GUIDON_SEED_READY) await window.GUIDON_SEED_READY;\n    if (window.GUIDON_SEED) {\n      const S = window.GUIDON_SEED;", "loadContent await");
  // load-time readers -> run once the seed has arrived (same order, ahead of loadContent's own continuation)
  for (const [mark, tail] of [["/* ==== js/06-opsec-cyber-curriculum.js ==== */", true], ["/* ==== js/07-cyber-fundamentals.js ==== */", true]]) {
    const m = blockWithMarker(html, mark);
    let b = m.body;
    const first = b.indexOf("(function () {");
    const last = b.lastIndexOf("})();");
    if (first < 0 || last < 0) throw new Error("variants: IIFE not found in " + mark);
    b = b.slice(0, first) + "window.GUIDON_SEED_READY.then(function () {" + b.slice(first + "(function () {".length, last) + "});" + b.slice(last + "})();".length);
    html = replaceBlockBody(html, m, b);
  }
  // 00-mos-decks-core: only its seedFromBakedSeed IIFE needs the seed
  const m0 = scriptBlockAround(html, html.indexOf("(function seedFromBakedSeed() {"));
  let b0 = once(m0.body, "(function seedFromBakedSeed() {", "window.GUIDON_SEED_READY.then(function seedFromBakedSeed() {", "mos seed IIFE");
  b0 = once(b0, "    baked.forEach(function (d) { register(d); });\n  })();", "    baked.forEach(function (d) { register(d); });\n  });", "mos seed IIFE close");
  html = replaceBlockBody(html, m0, b0);
  return html;
}

/* ------------------------------------------------------------------ assemble */
function build(name) {
  const extras = { files: {} };
  let html = baseHtml;
  switch (name) {
    case "base": break;
    case "ascii": html = tAscii(html); break;
    case "libtail": html = tLibTail(html); break;
    case "libinert": html = tLibrary(html, "inert", extras); break;
    case "libfetch": html = tLibrary(html, "fetch", extras); break;
    case "seedinert": html = tCyberLazy(tLoadContentLazy(tSeedInert(html))); break;
    case "seedfetch": html = tSeedFetch(html, extras); break;
    case "inertall": html = tLibrary(html, "inert", extras); html = tCyberLazy(tLoadContentLazy(tSeedInert(html))); break;
    case "fetchall": html = tLibrary(html, "fetch", extras); html = tSeedFetch(html, extras); break;
    case "inertnolib": html = tLibrary(html, "fetch", extras); html = tCyberLazy(tLoadContentLazy(tSeedInert(html))); break;
    default: throw new Error("unknown variant " + name);
  }
  return { html, extras };
}

mkdirSync(OUT, { recursive: true });
const comp = (buf) => ({ raw: buf.length, gz: gzipSync(buf, { level: 9 }).length, br: argv.includes("--br") ? brotliCompressSync(buf, { params: { [constants.BROTLI_PARAM_QUALITY]: 9, [constants.BROTLI_PARAM_LGWIN]: 24, [constants.BROTLI_PARAM_SIZE_HINT]: buf.length } }).length : 0 });
const report = {};
for (const name of NAMES) {
  const dir = join(OUT, name);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const { html, extras } = build(name);
  writeFileSync(join(dir, "index.html"), html);
  cpSync(join(WEB, "icons"), join(dir, "icons"), { recursive: true });
  cpSync(join(WEB, "manifest.webmanifest"), join(dir, "manifest.webmanifest"));
  cpSync(join(WEB, "sw.js"), join(dir, "sw.js"));
  mkdirSync(join(dir, "assets"), { recursive: true });
  for (const f of ["da4856.js", "pdf-lib.js", "pdfjs.js", "pdfjs-worker.js"]) cpSync(join(WEB, "assets", f), join(dir, "assets", f));
  let extraBytes = 0;
  for (const [rel, buf] of Object.entries(extras.files)) {
    mkdirSync(join(dir, rel, ".."), { recursive: true });
    writeFileSync(join(dir, rel), buf);
    extraBytes += buf.length;
  }
  const doc = Buffer.from(html, "utf8");
  report[name] = { html: comp(doc), extraFiles: Object.keys(extras.files).length, extraBytes, extraGz: Object.values(extras.files).reduce((a, b) => a + gzipSync(b, { level: 9 }).length, 0) };
  console.log(`${name.padEnd(12)} index.html ${(doc.length / 1048576).toFixed(2)} MB (gz ${(report[name].html.gz / 1048576).toFixed(2)} MB)  + ${report[name].extraFiles} files ${(extraBytes / 1048576).toFixed(2)} MB`);
}
writeFileSync(join(OUT, "variants-report.json"), JSON.stringify(report, null, 1));
