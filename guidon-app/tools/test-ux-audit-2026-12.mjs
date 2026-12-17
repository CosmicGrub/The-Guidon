/**
 * UX audit, December 2026 (GUIDON files/ROADMAP.md §3h): the small fixes,
 * pinned at the sizes the audit measured them on.
 *
 *   A1  the phone dock fits a Fold5 cover screen (344px): no scrolling, no
 *       edge fade over SECTIONS
 *   A2  the Sections sheet: Home spans the top row and the six group tiles
 *       pair up two per row (a closed group body takes no grid cell)
 *   A3  on a phone, Board Drill's help and filters fold behind one remembered
 *       "Filters & help" toggle, so the first card is on the first screen;
 *       from 600px up nothing folds
 *   A4  Board Drill's mode tabs wrap on a phone; every mode is on screen
 *   A6  a labelled checklist box is at least 24px on a touchscreen
 *   A7  a Resources link is a 44px row
 *   A5  Board Drill's icon-only rail (800-1499px) shows no pin stars and
 *       keeps its group names; the 600-799px compact rail keeps its stars,
 *       since pinning there is covered by test-nav-pinned-favorites.mjs
 *   A8  Progress's weekly-target minus/plus are 44 x 44
 *   iOS text inputs, selects and textareas are at least 16px on a phone, so
 *       iOS does not zoom the page when one takes focus
 */
import { chromium } from "playwright";
import { serve } from "./server.mjs";
import { pastOnboarding } from "./dismiss-onboarding.mjs";
import { waitForRoute, until } from "./testkit.mjs";

let fails = 0;
const ok = (m) => console.log("  PASS  " + m);
const bad = (m) => { fails++; console.log("  FAIL  " + m); };
const WATCHDOG_MS = 180000;
setTimeout(() => { console.log("  FAIL  suite watchdog: no verdict after " + WATCHDOG_MS + " ms"); process.exit(99); }, WATCHDOG_MS).unref();

console.log("test-ux-audit-2026-12: Fold5 cover (344 x 882), touch\n");
const { server, url } = await serve("web");
const browser = await chromium.launch();
try {
  const ctx = await browser.newContext({ viewport: { width: 344, height: 882 }, hasTouch: true, isMobile: true });
  const page = await ctx.newPage();
  const noise = [];
  page.on("pageerror", (e) => noise.push("pageerror: " + e.message));
  await pastOnboarding(page, url);
  const READY = { "#/home": "nav.nav .nav-more-btn", "#/board": ".segmented.board-modes", "#/records": "input[type=checkbox] + label[for]", "#/resources": "a.res-url", "#/progress": "button[aria-label$='weekly target']" };
  const go = (h) => waitForRoute(page, h, { ready: READY[h] });

  /* A1 */
  await go("#/home");
  const dock = await page.evaluate(() => { const n = document.querySelector("nav.nav"); const last = n && n.lastElementChild && n.lastElementChild.getBoundingClientRect(); return n && { sw: n.scrollWidth, cw: n.clientWidth, attr: n.getAttribute("data-scroll"), lastRight: last && Math.round(last.right), vw: innerWidth }; });
  dock && dock.sw <= dock.cw + 1 && !dock.attr && dock.lastRight <= dock.vw
    ? ok(`A1 dock fits (${dock.sw} <= ${dock.cw}), no edge fade, last button ends at ${dock.lastRight}px`)
    : bad("A1 dock: " + JSON.stringify(dock));
  /* A1, long pinned names: pinning "Creeds & Branch Identities" and
     "Cybersecurity & OPSEC" puts them in equal dock slots; their labels end in
     an ellipsis inside their own slot instead of running into the next one
     (Codex review on #299). Own context, so the pins don't leak into A2. */
  {
    const c2 = await browser.newContext({ viewport: { width: 344, height: 882 }, hasTouch: true, isMobile: true });
    const p2 = await c2.newPage();
    p2.on("pageerror", (e) => noise.push("pageerror(pins): " + e.message));
    await pastOnboarding(p2, url);
    await waitForRoute(p2, "#/home", { ready: "nav.nav .nav-more-btn" });
    await p2.locator(".nav-more-btn").first().click();
    await p2.waitForSelector(".nav-drawer-back.modaltrap-open .nav-drawer-head");
    for (const h of ["#/creeds", "#/cyber-opsec"]) {
      /* open the route's group in the sheet first (closed groups are hidden), then tap its star */
      await p2.evaluate((hh) => { const body = document.querySelector(`.nav-drawer a[data-hash="${hh}"]`).closest(".nav-group-body"); if (body && !body.classList.contains("open")) body.previousElementSibling.click(); }, h);
      await p2.locator(`.nav-drawer a[data-hash="${h}"]`).locator("xpath=ancestor::div[contains(@class,'nav-item-row')]").locator(".nav-pin-btn").click();
      await until(p2, (hh) => !!document.querySelector(`nav.nav > a[data-hash="${hh}"]`), h);
    }
    const slots = await p2.evaluate(() => [...document.querySelectorAll("nav.nav > :is(a, button)")].map((a) => ({ name: a.getAttribute("aria-label"), sw: a.scrollWidth, cw: a.clientWidth })));
    const long = slots.filter((x) => /Creeds|Cybersecurity/.test(x.name || ""));
    long.length === 2 && slots.every((x) => x.sw <= x.cw + 1)
      ? ok("A1 long pinned names (Creeds & Branch Identities, Cybersecurity & OPSEC) stay inside their dock slots")
      : bad("A1 long pinned names overflow their dock slots: " + JSON.stringify(slots));
    await c2.close();
  }

  /* A2 */
  await page.locator(".nav-more-btn").first().click();
  await page.waitForSelector(".nav-drawer-back.modaltrap-open .nav-drawer-head");
  /* the sheet slides up: measure once it has stopped moving */
  await until(page, () => { const d = document.querySelector(".nav-drawer"); return d && getComputedStyle(d).transform === "none" || /matrix\(1, 0, 0, 1, 0, 0\)/.test(getComputedStyle(d).transform); });
  const sheet = await page.evaluate(() => {
    const body = document.querySelector(".nav-drawer-body");
    const home = body.querySelector(":scope > a[data-hash='#/home'], :scope > button[data-hash='#/home']");
    const drawer = document.querySelector(".nav-drawer").getBoundingClientRect();
    const tiles = [...body.querySelectorAll(":scope > .nav-group-header")].map((t) => t.getBoundingClientRect());
    const rows = new Map();
    for (const r of tiles) { const k = Math.round(r.top); rows.set(k, (rows.get(k) || 0) + 1); }
    const hr = home && home.getBoundingClientRect();
    return { homeWide: hr ? hr.width / drawer.width : 0, tiles: tiles.length, perRow: [...rows.values()] };
  });
  sheet.homeWide > 0.85 ? ok(`A2 Home spans the sheet's top row (${Math.round(sheet.homeWide * 100)}% wide)`) : bad("A2 Home: " + JSON.stringify(sheet));
  sheet.tiles >= 2 && sheet.perRow.every((n, i) => n === 2 || (i === sheet.perRow.length - 1 && n === 1))
    ? ok(`A2 ${sheet.tiles} group tiles pair up (${sheet.perRow.join(" / ")} per row)`)
    : bad("A2 tiles per row: " + JSON.stringify(sheet));
  await page.keyboard.press("Escape");
  await until(page, () => !document.querySelector(".nav-drawer-back.modaltrap-open"));

  /* A4 + iOS input size on Board Drill */
  await go("#/board");
  const modes = await page.evaluate(() => { const s = document.querySelector(".segmented.board-modes"); return s && { sw: s.scrollWidth, cw: s.clientWidth, off: [...s.children].filter((b) => b.getBoundingClientRect().right > innerWidth + 1).map((b) => b.textContent) }; });
  modes && modes.sw <= modes.cw + 1 && modes.off.length === 0 ? ok("A4 every Board Drill mode tab is on screen (the row wraps)") : bad("A4 mode tabs: " + JSON.stringify(modes));
  const inputs = await page.evaluate(() => [...document.querySelectorAll("input, select, textarea")].filter((e) => e.offsetParent && !/^(checkbox|radio|range|color|file|button|submit|reset|image|hidden)$/.test(e.type)).map((e) => [e.tagName + (e.type ? "[" + e.type + "]" : ""), parseFloat(getComputedStyle(e).fontSize)]));
  const small = inputs.filter(([, px]) => px < 16);
  inputs.length && !small.length ? ok(`iOS ${inputs.length} form control(s) on Board Drill are all 16px or more`) : bad("iOS small controls: " + JSON.stringify(small.length ? small : inputs));

  /* A3 */
  const fold = await page.evaluate(() => { const t = document.querySelector(".drill-filters-toggle"); const card = document.querySelector(".qz-card"); const f = document.querySelector(".drill-filters"); return { expanded: t && t.getAttribute("aria-expanded"), shown: !!(t && t.offsetParent), cardTop: card && Math.round(card.getBoundingClientRect().top + scrollY), filtersShown: !!(f && f.offsetParent), vh: innerHeight }; });
  fold.shown && fold.expanded === "false" && !fold.filtersShown && fold.cardTop < fold.vh
    ? ok(`A3 filters & help folded by default; the first card starts at ${fold.cardTop}px, on the first ${fold.vh}px screen`)
    : bad("A3 folded state: " + JSON.stringify(fold));
  await page.locator(".drill-filters-toggle").click();
  const opened = await until(page, () => { const f = document.querySelector(".drill-filters"); return !!(f && f.offsetParent) && document.querySelector(".drill-filters-toggle").getAttribute("aria-expanded") === "true"; });
  opened ? ok("A3 the toggle opens the filters (aria-expanded true)") : bad("A3 toggle did not open the filters");
  await waitForRoute(page, "#/board", { ready: ".drill-filters-toggle", fresh: true });
  const kept = await until(page, () => { const f = document.querySelector(".drill-filters"); return !!(f && f.offsetParent); });
  kept ? ok("A3 the open fold is remembered when Board Drill is opened again") : bad("A3 fold state was not remembered");
  await page.locator(".drill-filters-toggle").click();
  await until(page, () => document.querySelector(".drill-filters-toggle").getAttribute("aria-expanded") === "false");

  /* A6 */
  await go("#/records");
  const box = await page.evaluate(() => { const c = [...document.querySelectorAll("input[type=checkbox]")].find((x) => x.offsetParent && x.nextElementSibling && x.nextElementSibling.matches("label[for]")); const r = c && c.getBoundingClientRect(); return r && [Math.round(r.width), Math.round(r.height)]; });
  box && box[0] >= 24 && box[1] >= 24 ? ok(`A6 a Records checklist box is ${box[0]} x ${box[1]}`) : bad("A6 checkbox: " + JSON.stringify(box));

  /* A7 */
  await go("#/resources");
  const link = await page.evaluate(() => { const a = [...document.querySelectorAll("a.res-url")].find((x) => x.offsetParent); return a && Math.round(a.getBoundingClientRect().height); });
  link >= 44 ? ok(`A7 a Resources link is a ${link}px row`) : bad("A7 res-url height: " + link);

  /* A8 */
  await go("#/progress");
  const steps = await page.evaluate(() => [...document.querySelectorAll("button[aria-label$='weekly target']")].map((b) => { const r = b.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)]; }));
  steps.length === 2 && steps.every(([w, h]) => w >= 44 && h >= 44) ? ok("A8 weekly-target minus/plus are " + steps.map((s) => s.join(" x ")).join(" and ")) : bad("A8 steps: " + JSON.stringify(steps));

  noise.length === 0 ? ok("no page errors") : bad("page errors: " + noise.slice(0, 3).join(" | "));
  await ctx.close();

  /* A3 (wide) + A5: compact rails */
  const railCheck = async (vp, hash) => {
    const c = await browser.newContext({ viewport: vp });
    const p = await c.newPage();
    p.on("pageerror", (e) => noise.push("pageerror: " + e.message));
    await pastOnboarding(p, url);
    await waitForRoute(p, hash, { ready: "nav.nav a[data-hash]" });
    const r = await p.evaluate(() => ({
      stars: [...document.querySelectorAll("nav.nav .nav-pin-btn")].filter((b) => b.offsetParent).length,
      headerPx: Math.min(...[...document.querySelectorAll("nav.nav .nav-group-header")].map((h) => parseFloat(getComputedStyle(h).fontSize))),
      toggle: !!(document.querySelector(".drill-filters-toggle") || {}).offsetParent,
      filters: !!(document.querySelector(".drill-filters") || {}).offsetParent,
    }));
    await c.close();
    return r;
  };
  const tab700 = await railCheck({ width: 700, height: 900 }, "#/home");
  tab700.stars > 0 ? ok(`A5 the 700px compact rail keeps pinning (${tab700.stars} stars)`) : bad("A5 700px rail stars: " + JSON.stringify(tab700));
  const board1280 = await railCheck({ width: 1280, height: 800 }, "#/board");
  board1280.stars === 0 && board1280.headerPx > 0
    ? ok(`A5 Board Drill's 1280px rail: no pin stars, group names kept (${board1280.headerPx}px)`)
    : bad("A5 Board Drill 1280px rail: " + JSON.stringify(board1280));
  !board1280.toggle && board1280.filters ? ok("A3 at 1280px there is no fold: filters always show") : bad("A3 wide: " + JSON.stringify(board1280));
  const board1600 = await railCheck({ width: 1600, height: 900 }, "#/board");
  board1600.stars > 0 ? ok(`A5 from 1500px Board Drill's labelled rail keeps its pin stars (${board1600.stars})`) : bad("A5 1600px rail lost its stars: " + JSON.stringify(board1600));
  const home1280 = await railCheck({ width: 1280, height: 800 }, "#/home");
  home1280.stars > 0 ? ok(`A5 the full labelled rail elsewhere keeps its pin stars (${home1280.stars})`) : bad("A5 1280px home rail: " + JSON.stringify(home1280));
} catch (e) {
  bad("suite error: " + (e && e.stack ? e.stack.split("\n").slice(0, 3).join(" ") : String(e)));
}
await browser.close();
server.close();
console.log("\n" + (fails ? `UX AUDIT 2026-12: ${fails} FAILURE(S)` : "UX AUDIT 2026-12: all passed"));
process.exit(fails ? 1 : 0);
