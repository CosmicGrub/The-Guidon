/**
 * Non-text contrast: form-field borders and the keyboard focus ring (WCAG 1.4.11).
 *
 * WHY THIS SUITE EXISTS. v1.18.0's contrast gate measures text. It left two
 * things deferred: a text box's border was the quiet divider colour --line-2,
 * about 1.4:1 against the page in most of the 30 themes, so on a phone in
 * daylight an empty field was close to invisible; and the keyboard focus ring
 * (--cyan) fell under 3:1 in four light themes (bone-neutral, sandstone-sun,
 * parchment-read, overcast-glare). Fields now use --field-border and the ring
 * --focus-ring, each set per theme to at least 3:1.
 *
 * What it checks, in every theme, on REAL rendered controls inside a real
 * .panel (the app's own stylesheet, not copied colours):
 *   1. a text input, a number input, a select and a textarea: the computed
 *      border colour against the field's own background AND the panel behind
 *      it, and against --bg, --bg-2 and --panel-2 (other places fields sit) -
 *      each at least 3:1;
 *   2. a button focused from the keyboard: its :focus-visible outline colour
 *      against the panel and the page - at least 3:1;
 *   3. a ratchet over the stylesheet: no rule that styles an input, select or
 *      textarea may draw its border in var(--line) or var(--line-2) again.
 *
 * Usage: node tools/test-contrast-nontext.mjs   (exit code = FAIL count)
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { bootApp, ok, bad, check, finish, expectNoConsoleNoise, until } from "./testkit.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const MIN = 3;

console.log("test-contrast-nontext: field borders and focus rings at 3:1 in every theme\n");

/* 3. the stylesheet ratchet first: it needs no browser */
{
  const html = readFileSync(path.join(HERE, "..", "src", "index.html"), "utf8");
  const css = [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]).join("\n").replace(/\/\*[\s\S]*?\*\//g, "");
  const offenders = [];
  for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const sel = m[1].trim(), body = m[2];
    if (!/(^|[\s,>+~(])(input|select|textarea)\b|-input\b/.test(sel)) continue;
    if (/:hover|:focus|:checked|checkbox|radio|range/.test(sel)) continue;
    if (/border(-color)?\s*:[^;]*var\(--(line|line-2|border)\)/.test(body)) offenders.push(sel.replace(/\s+/g, " ").slice(0, 90));
  }
  check(offenders.length === 0, "no input/select/textarea rule draws its border in --line, --line-2 or --border (fields use --field-border)",
    offenders.length + " rule(s) still do: " + offenders.slice(0, 5).join(" | "));
}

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

await page.evaluate(() => {
  const wrap = document.createElement("div");
  wrap.id = "nt-probe";
  wrap.className = "panel";
  wrap.style.cssText = "position:fixed; left:20px; top:20px; z-index:99999; width:360px; padding:16px;";
  wrap.innerHTML =
    '<input type="text" id="nt-text" placeholder="x">' +
    '<input type="number" id="nt-num">' +
    '<select id="nt-sel"><option>One</option></select>' +
    '<textarea id="nt-area"></textarea>' +
    '<button type="button" class="btn" id="nt-btn">Probe</button>';
  document.body.appendChild(wrap);
});

const measure = () => page.evaluate(() => {
  const toRgb = (c) => { const d = document.createElement("div"); d.style.color = c; document.body.appendChild(d); const v = getComputedStyle(d).color; d.remove(); const m = v.match(/[\d.]+/g).map(Number); return m; };
  const lum = ([r, g, b]) => { const f = (x) => { x /= 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
  const over = (fg, bg) => { const a = fg.length > 3 ? fg[3] : 1; return [0, 1, 2].map((i) => fg[i] * a + bg[i] * (1 - a)); };
  const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
  const root = getComputedStyle(document.documentElement);
  const page = toRgb(root.getPropertyValue("--bg").trim());
  const tok = (n) => over(toRgb(root.getPropertyValue(n).trim()), page);
  const panel = over(toRgb(getComputedStyle(document.getElementById("nt-probe")).backgroundColor), page);
  const surfaces = { page, "bg-2": tok("--bg-2"), panel, "panel-2": tok("--panel-2") };
  const out = [];
  for (const id of ["nt-text", "nt-num", "nt-sel", "nt-area"]) {
    const cs = getComputedStyle(document.getElementById(id));
    const own = over(toRgb(cs.backgroundColor), panel);
    const border = over(toRgb(cs.borderTopColor), panel);
    const against = Object.assign({ "its own background": own }, surfaces);
    let worst = null;
    for (const [k, s] of Object.entries(against)) { const r = ratio(border, s); if (!worst || r < worst.r) worst = { r, k }; }
    out.push({ what: id.replace("nt-", "") + " border", r: Math.round(worst.r * 100) / 100, against: worst.k, width: cs.borderTopWidth });
  }
  return out;
});

const problems = [], ringProblems = [];
let lowest = { r: 99 }, lowestRing = { r: 99 };
for (const theme of themes) {
  await page.evaluate((t) => window.G.theme.applyTheme(t), theme); // the app's own switch: data-theme AND the html.light class
  for (const row of await measure()) {
    if (row.r < lowest.r) lowest = Object.assign({ theme }, row);
    if (row.r < MIN) problems.push(theme + ": " + row.what + " " + row.r + ":1 against " + row.against);
    if (row.width === "0px") problems.push(theme + ": " + row.what + " has no border at all");
  }
  /* focus from the keyboard, so :focus-visible (not :focus) is what paints the ring */
  await page.evaluate(() => { const t = document.getElementById("nt-area"); t.focus(); });
  await page.keyboard.press("Tab");
  const focused = await until(page, () => document.activeElement && document.activeElement.id === "nt-btn", null, { timeout: 3000 });
  if (!focused) { ringProblems.push(theme + ": Tab did not reach the probe button"); continue; }
  const ring = await page.evaluate(() => {
    const toRgb = (c) => { const d = document.createElement("div"); d.style.color = c; document.body.appendChild(d); const v = getComputedStyle(d).color; d.remove(); return v.match(/[\d.]+/g).map(Number); };
    const lum = ([r, g, b]) => { const f = (x) => { x /= 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
    const over = (fg, bg) => { const a = fg.length > 3 ? fg[3] : 1; return [0, 1, 2].map((i) => fg[i] * a + bg[i] * (1 - a)); };
    const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
    const cs = getComputedStyle(document.getElementById("nt-btn"));
    const root = getComputedStyle(document.documentElement);
    const pageBg = toRgb(root.getPropertyValue("--bg").trim());
    const panel = over(toRgb(getComputedStyle(document.getElementById("nt-probe")).backgroundColor), pageBg);
    const color = over(toRgb(cs.outlineColor), panel);
    return { style: cs.outlineStyle, width: cs.outlineWidth, r: Math.round(Math.min(ratio(color, panel), ratio(color, pageBg)) * 100) / 100 };
  });
  if (ring.r < lowestRing.r) lowestRing = Object.assign({ theme }, ring);
  if (ring.style === "none" || ring.width === "0px") ringProblems.push(theme + ": the focused button shows no outline");
  else if (ring.r < MIN) ringProblems.push(theme + ": focus ring " + ring.r + ":1");
}
check(problems.length === 0, themes.length + " themes x 4 field types: every border is at least " + MIN + ":1 against the field and every surface it sits on (lowest " + lowest.r + ":1, " + lowest.theme + " " + lowest.what + ")",
  problems.length + " field-border problem(s); first: " + problems.slice(0, 4).join(" | "));
check(ringProblems.length === 0, themes.length + " themes: the keyboard focus ring is at least " + MIN + ":1 against the panel and the page (lowest " + lowestRing.r + ":1, " + lowestRing.theme + ")",
  ringProblems.length + " focus-ring problem(s); first: " + ringProblems.slice(0, 4).join(" | "));

expectNoConsoleNoise(noise);
await boot.close();
await finish("CONTRAST NONTEXT");
