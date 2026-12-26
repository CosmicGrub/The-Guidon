/**
 * GUIDON opened from an iPhone's Home Screen icon: saving files, the Library, launch and status bar
 *
 * WHY THIS SUITE EXISTS: the Home Screen app is how GUIDON ships on iPhone, and
 * iOS treats it differently from the same page in Safari. Two of those
 * differences lost work: a blob download covered the app with a preview that
 * only force-quitting could leave (so "Export backup" cost the Soldier the app
 * and reported success), and the Library's Original PDF frame showed page 1 of
 * a regulation as if it were all of it. And every cold start - iOS drops a
 * backgrounded app often - parsed 7 MB of Library text nobody had asked for.
 *
 * Playwright cannot add a page to a Home Screen, so navigator.standalone (the
 * flag iOS sets) and the share sheet are stand-ins here; what a real iPhone
 * does with the sheet stays on the by-hand list (ROADMAP 3j). Runs on an iPhone 17
 * Pro Max profile from the built web/ with one tiny PDF in place of the real ones.
 */
import { mkdtempSync, cpSync, writeFileSync, mkdirSync, rmSync, readdirSync, readFileSync, openSync, readSync, closeSync } from "node:fs";
import vm from "node:vm";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { devices } from "playwright";
import { bootApp, check, finish, waitForRoute, clickWhenStable, until, untilAsync, expectNoConsoleNoise } from "./testkit.mjs";
import { ICON_TARGETS, LAUNCH_TARGETS } from "./icon-spec.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const WEB = path.resolve(HERE, "..", "web");
const overlay = mkdtempSync(path.join(os.tmpdir(), "guidon-ioshome-"));
for (const name of readdirSync(WEB)) {
  if (name !== "docs") cpSync(path.join(WEB, name), path.join(overlay, name), { recursive: true });
}
mkdirSync(path.join(overlay, "docs"));
writeFileSync(path.join(overlay, "docs/ADP_6-0_Mission_Command.pdf"), "%PDF-1.4\ntrailer<<>>\n%%EOF\n");

const { defaultBrowserType, ...iphone } = devices["iPhone 17 Pro Max"];

/* The share sheet stand-in. window.__sheet picks what the Soldier (or iOS) does
   next: "save", "close", or "late" - iOS refusing because the tap is too old. */
const standIn = (standalone) => {
  Object.defineProperty(navigator, "standalone", { value: standalone, configurable: true });
  window.__shared = []; window.__anchors = []; window.__sheet = ["save"];
  navigator.canShare = (d) => !!(d && d.files && d.files.length);
  navigator.share = async (d) => {
    const next = window.__sheet.length > 1 ? window.__sheet.shift() : window.__sheet[0];
    if (next === "late") throw new DOMException("no recent tap", "NotAllowedError");
    if (next === "close") throw new DOMException("closed", "AbortError");
    window.__shared.push({ name: d.files[0].name, type: d.files[0].type, text: await d.files[0].text() });
  };
  const click = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function () { if (this.download) window.__anchors.push(this.download); else click.call(this); };
};
const session = (standalone) => ({ dir: overlay, contextOptions: iphone, beforeLoad: ({ page }) => page.addInitScript(standIn, standalone) });

try {
  const boot = await bootApp(session(true));
  const { page, context, noise } = boot;
  const openAdp = async (p, tab) => {
    await waitForRoute(p, "#/library", { ready: ".card.click[role=button]" });
    await clickWhenStable(p, p.locator(".card.click", { hasText: "ADP 6-0" }));
    if (tab) await clickWhenStable(p, p.locator("button.tab", { hasText: tab }));
  };

  // ---- 1. saving a file goes to the share sheet, and only reports what happened ----
  const saved = await page.evaluate(async () => ({ ok: await G.util.download("notes.json", "{\"a\":1}"), shared: __shared.slice(), anchors: __anchors.slice() }));
  check(saved.ok === true && saved.shared.length === 1 && saved.shared[0].name === "notes.json" && saved.shared[0].text === "{\"a\":1}",
    "a saved file is handed to the share sheet with its name and contents", () => JSON.stringify(saved));
  check(saved.anchors.length === 0, "no blob download is started (it would trap the Soldier in a preview)", () => JSON.stringify(saved.anchors));
  const bin = await page.evaluate(async () => { __shared.length = 0; const ok = await G.util.downloadBinary("form.pdf", new Uint8Array([37, 80, 68, 70]), "application/pdf"); return { ok, s: __shared[0] }; });
  check(bin.ok === true && bin.s && bin.s.type === "application/pdf" && bin.s.text === "%PDF", "a PDF goes the same way, bytes intact", () => JSON.stringify(bin));

  const closed = await page.evaluate(async () => {
    __sheet = ["close"];
    const failed = await G.backup.downloadAll().then(() => false, () => true);
    return { failed, at: await G.backup.getLastExportAt() };
  });
  check(closed.failed && !closed.at, "closing the sheet on a backup is not reported, or dated, as a backup made", () => JSON.stringify(closed));
  // The same closed sheet on the screens that talk about it: no false "saved", and no false "couldn't".
  await page.evaluate(() => { window.__said = []; const t = G.util.toast; G.util.toast = (m, ms) => { window.__said.push(String(m)); return t(m, ms); }; const a = G.util.announce; G.util.announce = (m) => { window.__said.push(String(m)); return a(m); }; });
  const day = new Date(Date.now() + 9 * 864e5).toISOString().slice(0, 10);
  await page.evaluate((date) => G.reminders.add({ kind: "board", label: "Board", date }), day);
  await waitForRoute(page, "#/profile", { ready: ".rem-calendar button" });
  await clickWhenStable(page, page.locator(".rem-calendar button").first());
  check(await until(page, () => window.__said.includes("Not saved.")), "closing the sheet on the calendar file says Not saved, not that it failed", "wrong or no message for a closed calendar sheet");
  await waitForRoute(page, "#/pt-planner", { ready: "[data-pt-export]" });
  for (const [sel, name] of [["[data-pt-export]", "plan file"], ["[data-pt-export-sheet]", "leader sheet"]]) {
    await page.evaluate(() => { window.__said.length = 0; });
    await clickWhenStable(page, page.locator(sel));
    check(await until(page, () => window.__said.includes("Not saved.")) && !(await page.evaluate(() => window.__said.some((m) => / saved\. Send| sheet saved/.test(m)))), "closing the sheet on the PT " + name + " never says it was saved", "the PT " + name + " message is wrong after a closed sheet");
  }
  const kept = await page.evaluate(async () => { __sheet = ["save"]; __shared.length = 0; await G.backup.downloadAll(); return { name: __shared[0] && __shared[0].name, at: await G.backup.getLastExportAt() }; });
  check(/^guidon-backup-.*\.json$/.test(kept.name || "") && !!kept.at, "a backup that was saved is dated", () => JSON.stringify(kept));

  await page.evaluate(() => { __sheet = ["late", "save"]; __shared.length = 0; window.__late = G.util.download("slow.json", "slow"); });
  await clickWhenStable(page, page.locator(".gm-dialog button", { hasText: "Save file" }));
  const late = await page.evaluate(async () => ({ ok: await window.__late, name: __shared[0] && __shared[0].name }));
  check(late.ok === true && late.name === "slow.json", "when iOS wants a fresh tap, one dialog asks for it and the save completes", () => JSON.stringify(late));
  await page.evaluate(() => { __sheet = ["late", "save"]; __shared.length = 0; window.__late = G.util.download("slow.json", "slow"); });
  await clickWhenStable(page, page.locator(".gm-dialog button", { hasText: "Cancel" }));
  const backedOut = await page.evaluate(async () => ({ ok: await window.__late, n: __shared.length }));
  check(backedOut.ok === false && backedOut.n === 0, "cancelling that dialog saves nothing and says so", () => JSON.stringify(backedOut));

  // ---- 2. the Library's text is not in the launch page, and arrives when a document is opened ----
  const atBoot = await page.evaluate(() => ({ docs: G.library.DOCS.length, withText: G.library.DOCS.filter((d) => d.pages).length, hashed: G.library.DOCS.every((d) => /^library\/[a-z0-9-]+\.[0-9a-f]{12}\.json$/.test(d.pagesAsset)) }));
  check(atBoot.docs > 0 && atBoot.withText === 0 && atBoot.hashed, "no publication's text is loaded at launch (" + atBoot.docs + " listed)", () => JSON.stringify(atBoot));
  const allSaved = await untilAsync(page, async () => { for (const d of G.library.DOCS) if (!(await caches.match(d.pagesAsset))) return false; return !!navigator.serviceWorker.controller; });
  check(allSaved, "every publication's text is saved for offline use without being opened", "some publication text was never precached");

  await context.setOffline(true);
  await openAdp(page);
  const read = await until(page, () => { const d = G.library.DOCS.find((x) => x.id === "adp-6-0"); return d.pages && document.querySelectorAll(".lib-page").length === d.pageCount; });
  check(read, "a publication never opened before opens with no signal, every page of it", "ADP 6-0 did not open offline");
  await page.locator("#library-stage input[type=search]").fill("mission command");
  await until(page, () => document.querySelectorAll("#library-stage .list-detail-row").length > 0);
  const snippets = await page.locator("#library-stage .list-detail-row").allTextContents();
  check(snippets.some((t) => /s/.test(t.replace(/mission command/ig, ""))), "search results keep the letter s (it was being replaced by spaces)", () => JSON.stringify(snippets.slice(0, 3)));
  await page.evaluate(() => { const other = G.library.DOCS.find((d) => d.id !== "adp-6-0"); G.library._openId = other.id; location.hash = "#/home"; });
  await waitForRoute(page, "#/library", { ready: ".lib-page" });
  const resident = await page.evaluate(() => G.library.DOCS.filter((d) => d.pages).length);
  check(resident === 1, "only the open publication's text is kept in memory", () => resident + " are resident");
  await context.setOffline(false);

  // A device that never finished saving, with no signal: say so, and let the Soldier retry.
  await page.evaluate(() => { const f = window.fetch; window.__realFetch = f; window.fetch = (u, o) => /^library\//.test(String(u)) ? Promise.reject(new TypeError("offline")) : f(u, o); G.library._openId = "adp-6-0"; location.hash = "#/home"; });
  await waitForRoute(page, "#/library", { ready: "#library-stage [role=alert]" });
  await page.evaluate(() => { window.fetch = window.__realFetch; });
  await clickWhenStable(page, page.locator("#library-stage button", { hasText: "Try again" }));
  check(await until(page, () => document.querySelectorAll(".lib-page").length > 0), "text that is not saved yet says so, and Try again opens it", "Try again did not open the document");

  // Text the site has replaced since this version: Try again could never work, so point at the update.
  await page.evaluate(() => { const f = window.fetch; window.__realFetch = f; window.fetch = (u, o) => /^library\//.test(String(u)) ? Promise.resolve(new Response("", { status: 404 })) : f(u, o); G.library.DOCS.forEach((d) => { d.pages = null; }); G.library._openId = "adp-6-0"; location.hash = "#/home"; });
  await waitForRoute(page, "#/library", { ready: "#library-stage [role=alert]" });
  const replaced = await page.evaluate(() => { window.fetch = window.__realFetch; const s = document.getElementById("library-stage"); return { text: s.textContent, link: !!s.querySelector('a[href="#/share"]') }; });
  check(/newer version/.test(replaced.text) && !/Connect to the internet|Try again/.test(replaced.text) && replaced.link, "text the site has replaced points at the update, not at the signal", () => JSON.stringify(replaced));

  // ---- 3. Original PDF: the whole file to the share sheet, never a one-page frame ----
  await clickWhenStable(page, page.locator("button.tab", { hasText: "Original PDF" }));
  await page.evaluate(() => { __sheet = ["save"]; __shared.length = 0; });
  const frames = await page.locator("#library-stage iframe").count();
  await clickWhenStable(page, page.locator("#library-stage button", { hasText: "Open the original PDF" }));
  const pdf = await until(page, () => __shared.length === 1 && __shared[0]);
  check(frames === 0 && pdf, "Original PDF hands the whole file to the share sheet", () => "frames " + frames);

  // ---- 4. status bar: white iOS text needs a dark strip on light themes only ----
  const strip = () => page.evaluate(() => { const s = getComputedStyle(document.body, "::after"); return s.content !== "none" && s.position === "fixed" ? s.backgroundColor : null; });
  await page.evaluate(() => document.documentElement.classList.remove("light"));
  const dark = await strip();
  await page.evaluate(() => document.documentElement.classList.add("light"));
  const light = await strip();
  check(dark === null && light === "rgb(10, 14, 18)", "a light theme gets a dark strip behind iOS's white clock; a dark theme gets none", () => JSON.stringify({ dark, light }));

  // ---- 5. launch image: exactly one matches this phone, and it is the right size ----
  const launch = await page.evaluate(() => [...document.querySelectorAll("link[rel=apple-touch-startup-image]")].filter((l) => matchMedia(l.media).matches).map((l) => l.getAttribute("href")));
  check(launch.length === 1 && launch[0] === "icons/launch-1320x2868.png", "the iPhone 17 Pro Max gets its own launch image", () => JSON.stringify(launch));
  const wrong = LAUNCH_TARGETS.filter((t) => {
    const fd = openSync(path.join(overlay, "icons", t.file), "r"), head = Buffer.alloc(24);
    readSync(fd, head, 0, 24, 0); closeSync(fd);
    return head.readUInt32BE(16) !== t.w * t.ratio || head.readUInt32BE(20) !== t.h * t.ratio;
  });
  check(wrong.length === 0, "every launch image is the exact pixel size iOS requires (" + LAUNCH_TARGETS.length + ")", () => JSON.stringify(wrong));

  // ---- 6. the same iPhone in a Safari tab keeps Safari's own ways ----
  const tab = await boot.openSession(Object.assign(session(false), { noise }));
  const inTab = await tab.page.evaluate(async () => { await G.util.download("notes.json", "{}"); return { shared: __shared.length, anchors: __anchors }; });
  check(inTab.shared === 0 && inTab.anchors[0] === "notes.json", "in a Safari tab a file still downloads normally", () => JSON.stringify(inTab));
  await openAdp(tab.page, "Original PDF");
  const link = tab.page.locator("#library-stage a", { hasText: "Open the original PDF" });
  check((await tab.page.locator("#library-stage iframe").count()) === 0 && (await link.getAttribute("target")) === "_blank",
    "in a Safari tab the original opens in a new tab, Safari's own full reader", "no new-tab link to the original PDF");

  // ---- 7. an update re-downloads only what changed ----
  const handlers = {}, asked = [], stored = [];
  const sw = readFileSync(path.join(overlay, "sw.js"), "utf8");
  const precache = JSON.parse(JSON.parse('"' + sw.match(/const PRECACHE = JSON\.parse\("(.*)"\);/)[1] + '"'));
  const library = precache.filter((u) => u.startsWith("./library/"));
  const changed = library[0];
  vm.runInNewContext(sw, {
    self: { addEventListener: (t, f) => { handlers[t] = f; }, location: new URL("http://app.test/sw.js") },
    caches: { match: async (u) => (u === changed ? undefined : { from: "device" }), open: async () => ({ put: async (u, r) => { stored.push([u, r.from]); } }) },
    fetch: async (r) => { asked.push(r.u); return { ok: true, from: "network" }; },
    Request: class { constructor(u) { this.u = u; } }, URL, JSON, Promise, Error, console,
  });
  let installed; handlers.install({ waitUntil: (p) => { installed = p; } });
  await installed;
  check(library.length === atBoot.docs && asked.filter((u) => library.includes(u)).join() === changed && stored.length === precache.length,
    "an update downloads only the publications that changed, and still stores all of them", () => JSON.stringify({ asked, stored: stored.length }));
  check(asked.includes("./index.html") && ICON_TARGETS.every((t) => asked.includes("./icons/" + t.file)),
    "...while the app itself and its icons are always downloaded fresh", () => JSON.stringify(asked));

  // ---- 8. a newer version is noticed on the way back in, not only at a cold start ----
  // iOS brings a Home Screen app back as it was, for days, without loading it again.
  await waitForRoute(page, "#/home");
  writeFileSync(path.join(overlay, "sw.js"), sw.replace(/const VERSION = "[^"]*"/, 'const VERSION = "newer"'));
  const comeBack = (minutes) => page.evaluate((m) => {
    const real = Date.now; Date.now = () => real() + m * 60000;
    try { document.dispatchEvent(new Event("visibilitychange")); } finally { Date.now = real; }
  }, minutes);
  await page.evaluate(async () => {
    const reg = await navigator.serviceWorker.getRegistration(), real = reg.update.bind(reg);
    window.__asked = 0; ServiceWorkerRegistration.prototype.update = function () { window.__asked++; return real(); };
  });
  await comeBack(5);
  check((await page.evaluate(() => window.__asked)) === 0, "coming back after 5 minutes does not ask for a newer version again", "it asked within the hour");
  await comeBack(61);
  const offered = await until(page, () => !!document.querySelector(".pwa-update"));
  check(offered && (await page.evaluate(() => window.__asked)) === 1, "coming back after an hour asks once, finds the newer version and offers it", "no update was offered");
  const bar = await page.evaluate(() => {
    const r = document.querySelector(".pwa-update").getBoundingClientRect(), nav = document.querySelector(".nav").getBoundingClientRect();
    return { inside: r.left >= 0 && r.right <= innerWidth && r.bottom <= nav.top, tall: [...document.querySelectorAll(".pwa-update button")].every((b) => b.getBoundingClientRect().height >= 44) };
  });
  check(bar.inside && bar.tall, "the offer sits above the bottom menu with full-size buttons", () => JSON.stringify(bar));
  await clickWhenStable(page, page.locator(".pwa-update button", { hasText: "Later" }));
  check((await page.locator(".pwa-update").count()) === 0, "\"Later\" puts it away", "the offer stayed");
  await comeBack(130);
  await page.evaluate(() => { window.__before = true; });
  await clickWhenStable(page, page.locator(".pwa-update button", { hasText: "Update now" }));
  check(await until(page, () => !window.__before && !!document.querySelector("#route")), "\"Update now\" reloads into the newer version", "the app did not reload");
  check((await page.evaluate(async () => (await caches.keys()).filter((n) => n !== "guidon-docs").join())) === "guidon-newer", "...and only the newer version is left on the device", "older versions were left behind");

  // ---- 9. held sideways, the side menu clears the Dynamic Island ----
  await page.setViewportSize({ width: 956, height: 440 });
  const cdp = await context.newCDPSession(page);
  await cdp.send("Emulation.setSafeAreaInsetsOverride", { insets: { left: 62, right: 62, bottom: 21 } });
  const rail = await until(page, () => {
    const links = [...document.querySelectorAll(".nav :is(a, button)")].map((e) => e.getBoundingClientRect()).filter((r) => r.width > 0);
    const nav = document.querySelector(".nav").getBoundingClientRect(), main = document.querySelector(".main").getBoundingClientRect();
    return links.length > 3 && links.every((r) => r.left >= 62) && Math.round(nav.width) === 270 && main.left >= nav.right - 1;
  });
  check(rail, "sideways, every side-menu button starts clear of the Dynamic Island", "part of the side menu is under the Dynamic Island");
  const stars = await page.evaluate(() => [...document.querySelectorAll(".nav .nav-pin-btn")].map((e) => e.getBoundingClientRect()).filter((r) => r.width > 0).map((r) => [r.width, r.height]));
  check(stars.length > 0 && stars.every(([w, h]) => w >= 44 && h >= 44), "sideways, the pin stars are full touch size", () => JSON.stringify(stars.slice(0, 3)));

  expectNoConsoleNoise(noise, { ignore: [/library: offline/, /library: library text: 404/, /ERR_INTERNET_DISCONNECTED/] });
} finally {
  try { rmSync(overlay, { recursive: true, force: true }); } catch (e) { /* temp folder; the OS clears it eventually */ }
}
await finish("IOS HOME SCREEN");
