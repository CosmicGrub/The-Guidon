// diet-smoke.mjs --root <variants dir> --variants a,b,c : does every variant still boot to Home and keep the contracts the spike touches?
import { chromium } from "playwright";
import { serve } from "../server.mjs";
import { resolve, join } from "node:path";
import { pathToFileURL } from "node:url";
import { seedProfile, PROBE_INIT } from "./diet-common.mjs";

const argv = process.argv.slice(2);
const opt = (n, d) => { const i = argv.indexOf("--" + n); return i >= 0 ? argv[i + 1] : d; };
const ROOT = resolve(opt("root"));
const VARIANTS = opt("variants").split(",");
const { server, url } = await serve(ROOT);
const browser = await chromium.launch();
let bad = 0;
for (const v of VARIANTS) {
  const base = argv.includes("--file") ? pathToFileURL(join(ROOT, v)).href + "/" : url + v + "/";
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 880 }, serviceWorkers: "block" });
  const page = await ctx.newPage();
  const noise = [];
  page.on("console", (m) => { if (m.type() === "error" || m.type() === "warning") noise.push(m.type() + ": " + m.text().slice(0, 160)); });
  page.on("pageerror", (e) => noise.push("pageerror: " + String(e.message).slice(0, 200)));
  await page.addInitScript(PROBE_INIT);
  await page.addInitScript(() => { window.__seedTrace = []; });
  await seedProfile(page, base);
  const out = { v };
  try {
    await page.goto(base + "index.html", { waitUntil: "load" });
    await page.waitForFunction(() => window.__diet && window.__diet.homeAt, null, { timeout: 60000 });
    await page.waitForTimeout(800);
    out.home = Math.round(await page.evaluate(() => window.__diet.homeAt));
    out.traceBeforeHome = await page.evaluate(() => (window.__seedTrace || []).filter((e) => !e.home).map((e) => e.k + ":" + e.ms + "ms"));
    out.traceAfterHome = await page.evaluate(() => (window.__seedTrace || []).filter((e) => e.home).map((e) => e.k + ":" + e.ms + "ms"));
    out.contracts = await page.evaluate(async () => {
      const r = {};
      r.boardCards = G.store.boardQuestions().length;
      r.seedBoard = window.GUIDON_SEED.board.questions.length;
      r.cyberCards = G.opsec && G.opsec.fundamentals ? G.opsec.fundamentals.cards.length : null;
      r.docs = G.library.DOCS.length;
      r.navBoardTitle = (document.querySelector('a[href="#/board"]') || {}).title || null;
      return r;
    });
    // open the library and a document
    const t0 = Date.now();
    await page.evaluate(() => { location.hash = "#/library"; });
    await page.waitForFunction(() => document.querySelector("#route .card.click"), null, { timeout: 30000 });
    out.libList = Date.now() - t0;
    const t1 = Date.now();
    await page.locator("#route .card.click").first().click();
    await page.waitForFunction(() => document.querySelectorAll("#route [data-page]").length > 10, null, { timeout: 30000 });
    out.libOpenMs = Date.now() - t1;
    out.libPages = await page.evaluate(() => document.querySelectorAll("#route [data-page]").length);
    // library search inside the doc
    const input = page.locator("#route input[type=search], #route input[type=text]").first();
    if (await input.count()) {
      await input.fill("mission command");
      await page.waitForTimeout(600);
      out.libSearchHits = await page.evaluate(() => document.querySelectorAll("#route mark").length);
    }
    // the PDF stacks: web builds fetch assets/*.js, the standalone-inert variants read their inline text
    out.pdf = await page.evaluate(async () => {
      if (!(window.G && G.pdfAssets && G.pdfjsAssets)) return "no shims (inline eager build)";
      const before = { lib: !!(window.PDFLib || window.pdfLib), js: !!window.pdfjsLib };
      await G.pdfAssets.ensure(); await G.pdfjsAssets.ensure();
      return { before, after: { lib: !!(window.PDFLib || window.pdfLib), b64: !!window.GUIDON_DA4856_B64, js: !!window.pdfjsLib, worker: !!window.pdfjsWorker } };
    }).catch((e) => "ERR " + e.message);
    // moi lookup contract
    out.moi = await page.evaluate(() => { try { return typeof G.moiImport === "object"; } catch (e) { return "err"; } });
    // a route that reads many seed keys
    for (const h of ["#/doctrine", "#/dictionary", "#/board", "#/train"]) {
      await page.evaluate((x) => { location.hash = x; }, h);
      await page.waitForTimeout(500);
    }
    out.routesOk = true;
  } catch (e) { out.error = String(e.message).split("\n")[0]; bad++; }
  out.noise = noise.filter((n) => !/favicon|Failed to load resource.*(404|docs\/)|Service Worker registration blocked|SW registration failed/.test(n)).slice(0, 5);
  if (out.noise.length) bad++;
  console.log(JSON.stringify(out));
  await ctx.close();
}
await browser.close();
server.close();
console.log(bad ? `${bad} VARIANT(S) WITH PROBLEMS` : "all variants booted and passed the smoke contracts");
process.exit(bad ? 1 : 0);
