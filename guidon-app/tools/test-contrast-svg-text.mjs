/**
 * Text inside the inline-SVG charts reaches 4.5:1 in every theme.
 *
 * Why this exists: the full contrast gate (test-contrast-full.mjs) runs
 * axe-core, and axe does not measure text drawn inside an <svg> (CHANGELOG
 * v1.18.0, "text inside <svg> charts is not measured"). The three shared
 * chart primitives - G.chart.radar, G.chart.heatmapGrid and
 * G.chart.densityTimeline - draw their axis, row, column and date labels as
 * SVG <text> at 8.5 to 11px, so they need the small-text floor of 4.5:1.
 *
 * What it does: mounts each primitive twice, once inside a .panel (where the
 * Progress radar, the Readiness heatmap and the history timelines live) and
 * once straight on the page, then for every theme the stylesheet declares
 * (applied through the app's own G.theme.applyTheme) reads each label's
 * computed fill and compares it with the surface under it: the panel, the
 * page, and any filled chart shape whose box the label overlaps. The lowest
 * ratio per theme is reported; anything under 4.5:1 fails and is named.
 *
 * A planted check proves the measurement can fail: one label is given a
 * fill equal to the panel colour and must come back under 1.1:1.
 *
 * Second part, the --ink-* tokens: since 2026-12-26 no rule in the main
 * stylesheet uses a raw accent (--cyan, --violet, --red, --green, --amber)
 * as text colour; they all use the matching --ink-* blend, and
 * lint-patterns.mjs check (a) holds that count at zero. That is only safe
 * while every --ink-* token reads at 4.5:1 on every surface text sits on, so
 * this suite measures each token against --bg, --bg-2, --panel and --panel-2
 * in every theme. A new or retuned theme that breaks it fails here, by name.
 */
import { bootApp, ok, bad, check, finish, expectNoConsoleNoise } from "./testkit.mjs";

const MIN = 4.5;

const boot = await bootApp({ viewport: { width: 1280, height: 900 } });
const { page, noise } = boot;
await page.addStyleTag({ content: "*, *::before, *::after { transition: none !important; animation: none !important; }" });

const themes = await page.evaluate(() => {
  const set = new Set();
  for (const sheet of document.styleSheets) {
    let rules; try { rules = sheet.cssRules; } catch (e) { continue; }
    for (const r of rules) { const m = r.selectorText && /data-theme="([a-z-]+)"/.exec(r.selectorText); if (m) set.add(m[1]); }
  }
  return [...set].sort();
});
check(themes.length >= 30, "the stylesheet declares " + themes.length + " themes", "only " + themes.length + " themes found");

const mounted = await page.evaluate(() => {
  const G = window.G;
  if (!G || !G.chart) return { error: "G.chart is missing" };
  const build = () => {
    const nodes = [];
    nodes.push(G.chart.radar({
      axes: [
        { label: "Leads", value: 70 }, { label: "Develops", value: 40 }, { label: "Achieves", value: 90 },
        { label: "Character", value: 55 }, { label: "Presence", value: 30 }, { label: "Intellect", value: 65 },
      ],
      ariaLabel: "QA radar",
    }));
    nodes.push(G.chart.heatmapGrid({
      rows: ["Army Programs", "Leadership", "Weapons"], cols: ["New", "Learning", "Mature"],
      values: [[0, 5, 10], [3, 7, 1], [10, 0, 6]], min: 0, max: 10, ariaLabel: "QA heatmap",
    }));
    nodes.push(G.chart.densityTimeline({
      days: Array.from({ length: 30 }, (_, i) => ({ date: "d" + i, label: "D" + i, value: i % 5 })),
      ariaLabel: "QA timeline",
    }));
    return nodes;
  };
  const host = document.createElement("div");
  host.id = "svgt-host";
  host.style.cssText = "position:absolute; left:0; top:0; width:1200px; z-index:99999;";
  const inPanel = document.createElement("div");
  inPanel.className = "panel";
  inPanel.id = "svgt-panel";
  inPanel.style.cssText = "padding:16px; margin:8px;";
  const onPage = document.createElement("div");
  onPage.id = "svgt-page";
  onPage.style.cssText = "padding:16px; margin:8px; background:var(--bg);";
  for (const n of build()) inPanel.appendChild(n);
  for (const n of build()) onPage.appendChild(n);
  host.appendChild(inPanel);
  host.appendChild(onPage);
  document.body.appendChild(host);
  return { texts: host.querySelectorAll("svg text").length };
});
if (mounted.error) bad(mounted.error);
check(mounted.texts > 20, "the three chart primitives drew " + mounted.texts + " SVG labels to measure", "only " + mounted.texts + " SVG labels found");

const measure = (plant) => page.evaluate((plant) => {
  const toRgb = (c) => { const d = document.createElement("div"); d.style.color = c; document.body.appendChild(d); const v = getComputedStyle(d).color; d.remove(); const n = v.match(/[\d.]+/g).map(Number); return v.startsWith("color(") ? [n[0] * 255, n[1] * 255, n[2] * 255].concat(n.length > 3 ? [n[3]] : []) : n; }; // color-mix() computes to color(srgb 0-1 ...)
  const lum = ([r, g, b]) => { const f = (x) => { x /= 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
  const over = (fg, bg) => { const a = fg.length > 3 ? fg[3] : 1; return [0, 1, 2].map((i) => fg[i] * a + bg[i] * (1 - a)); };
  const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
  const root = getComputedStyle(document.documentElement);
  const pageBg = toRgb(root.getPropertyValue("--bg").trim());
  const panelBg = over(toRgb(getComputedStyle(document.getElementById("svgt-panel")).backgroundColor), pageBg);
  const hit = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
  const texts = [...document.querySelectorAll("#svgt-host svg text")];
  const origFill = texts[0].getAttribute("fill");
  if (plant) texts[0].setAttribute("fill", getComputedStyle(document.getElementById("svgt-panel")).backgroundColor);
  const out = [];
  for (const t of texts) {
    const surface = t.closest("#svgt-panel") ? panelBg : pageBg;
    const cs = getComputedStyle(t);
    const op = Number(cs.opacity) * Number(cs.fillOpacity || 1);
    const fillRaw = toRgb(cs.fill);
    const fill = over([fillRaw[0], fillRaw[1], fillRaw[2], (fillRaw.length > 3 ? fillRaw[3] : 1) * op], surface);
    let worst = { r: ratio(fill, surface), on: t.closest("#svgt-panel") ? "panel" : "page" };
    const box = t.getBoundingClientRect();
    for (const s of t.ownerSVGElement.querySelectorAll("rect, circle, polygon, path")) {
      const scs = getComputedStyle(s);
      if (!scs.fill || scs.fill === "none") continue;
      if (!hit(box, s.getBoundingClientRect())) continue;
      if (s.tagName === "polygon" || s.tagName === "path") continue; // radar web: thin strokes, translucent area, labels sit outside it
      const sf = toRgb(scs.fill);
      const under = over([sf[0], sf[1], sf[2], (sf.length > 3 ? sf[3] : 1) * Number(scs.fillOpacity || 1) * Number(scs.opacity)], surface);
      const r = ratio(fill, under);
      if (r < worst.r) worst = { r, on: s.tagName + "." + (s.getAttribute("class") || "") };
    }
    out.push({ label: t.textContent.slice(0, 24), chart: t.ownerSVGElement.getAttribute("aria-label"), r: Math.round(worst.r * 100) / 100, on: worst.on });
  }
  if (plant) texts[0].setAttribute("fill", origFill);
  return out;
}, plant);

/* the planted check runs first, on one theme, so a broken measurement cannot pass the sweep below */
await page.evaluate((t) => window.G.theme.applyTheme(t), themes[0]);
const planted = await measure(true);
check(planted[0] && planted[0].r < 1.1, "planted: a label filled with the panel colour measures " + (planted[0] && planted[0].r) + ":1 (the check can fail)",
  "a label filled with the panel colour measured " + (planted[0] && planted[0].r) + ":1, so the measurement is broken");

const problems = [];
let lowest = { r: 99 };
for (const theme of themes) {
  await page.evaluate((t) => window.G.theme.applyTheme(t), theme);
  for (const row of await measure(false)) {
    if (row.r < lowest.r) lowest = Object.assign({ theme }, row);
    if (row.r < MIN) problems.push(theme + ": " + row.chart + " '" + row.label + "' " + row.r + ":1 on " + row.on);
  }
}
check(problems.length === 0,
  themes.length + " themes x " + mounted.texts + " chart labels: every one is at least " + MIN + ":1 on what it sits on (lowest " + lowest.r + ":1, " + lowest.theme + ", " + lowest.chart + " '" + lowest.label + "' on " + lowest.on + ")",
  problems.length + " chart label(s) under " + MIN + ":1; first: " + problems.slice(0, 5).join(" | "));

const INKS = ["cyan", "violet", "red", "green", "amber"];
const inkProblems = [];
let inkLowest = { r: 99 };
for (const theme of themes) {
  await page.evaluate((t) => window.G.theme.applyTheme(t), theme);
  const rows = await page.evaluate((INKS) => {
    const toRgb = (c) => { const d = document.createElement("div"); d.style.color = c; document.body.appendChild(d); const v = getComputedStyle(d).color; d.remove(); const n = v.match(/[\d.]+/g).map(Number); return v.startsWith("color(") ? [n[0] * 255, n[1] * 255, n[2] * 255].concat(n.length > 3 ? [n[3]] : []) : n; };
    const lum = ([r, g, b]) => { const f = (x) => { x /= 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
    const over = (fg, bg) => { const a = fg.length > 3 ? fg[3] : 1; return [0, 1, 2].map((i) => fg[i] * a + bg[i] * (1 - a)); };
    const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
    const root = getComputedStyle(document.documentElement);
    const v = (n) => root.getPropertyValue(n).trim();
    const bg = toRgb(v("--bg"));
    const surfaces = { bg, "bg-2": over(toRgb(v("--bg-2")), bg), panel: over(toRgb(v("--panel")), bg), "panel-2": over(toRgb(v("--panel-2")), bg) };
    return INKS.map((a) => {
      const ink = toRgb("var(--ink-" + a + ")");
      let worst = { r: 99, on: "" };
      for (const [k, s] of Object.entries(surfaces)) { const r = ratio(over(ink, s), s); if (r < worst.r) worst = { r, on: k }; }
      return { token: "--ink-" + a, r: Math.round(worst.r * 100) / 100, on: worst.on };
    });
  }, INKS);
  for (const row of rows) {
    if (row.r < inkLowest.r) inkLowest = Object.assign({ theme }, row);
    if (row.r < MIN) inkProblems.push(theme + ": " + row.token + " " + row.r + ":1 on --" + row.on);
  }
}
check(inkProblems.length === 0,
  themes.length + " themes x 5 --ink-* tokens: each is at least " + MIN + ":1 on --bg, --bg-2, --panel and --panel-2 (lowest " + inkLowest.r + ":1, " + inkLowest.theme + " " + inkLowest.token + " on --" + inkLowest.on + ")",
  inkProblems.length + " --ink-* token(s) under " + MIN + ":1; first: " + inkProblems.slice(0, 5).join(" | "));

expectNoConsoleNoise(noise);
await boot.close();
await finish("CONTRAST SVG TEXT");
