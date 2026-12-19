/**
 * Flow audit, December 2026 (GUIDON files/ROADMAP.md §3h): the activities
 * played end to end at the Fold5 cover size (344 x 882), not just rendered.
 *
 * The walk (Quiz, Mock Board, Rapid Fire, a scenario, Board Simulator,
 * Forms, Team Training at 344px, 884px and 1280px) found no horizontal
 * overflow and no console errors. It found one thing that slowed every
 * activity down: whole sentences set in capitals, because .btn and the
 * global label rule are built for short captions.
 *
 *   F1  Quiz answer options, Collective Decision questions and choices,
 *       checklist items, the OPSEC self-check answers, Doctrine card titles,
 *       the Settings backup hint and Career Channels' topic lines are in
 *       sentence case (no visible run of 60+ characters is uppercase on
 *       these screens)
 *   F1  a checklist item's label reads at 14px or more, not the 9.6px
 *       caption size it inherited
 *   --  none of these screens scrolls sideways at 344px, and no console
 *       error is raised on the way
 */
import { bootApp, waitForRoute, until, clickWhenStable, check, finish, expectNoConsoleNoise } from "./testkit.mjs";

const WATCHDOG_MS = 240000;
setTimeout(() => { console.log("  FAIL  suite watchdog: no verdict after " + WATCHDOG_MS + " ms"); process.exit(99); }, WATCHDOG_MS).unref();

console.log("test-flow-audit-2026-12: Fold5 cover (344 x 882)\n");
const { page, noise } = await bootApp({ viewport: { width: 344, height: 882 } });

// Visible elements whose OWN text is a sentence (60+ characters) and whose
// computed style sets it in capitals. Real headings (h1, h2) stay out: a
// screen title is a caption by design.
const longCaps = () => page.evaluate(() => [...document.querySelectorAll("body *")]
  .filter((el) => el.offsetParent && !/^H[12]$/.test(el.tagName)
    && [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim().length >= 60)
    && getComputedStyle(el).textTransform === "uppercase")
  .map((el) => el.tagName.toLowerCase() + "." + String(el.className).trim().split(/\s+/).join(".") + ": " + el.textContent.trim().slice(0, 50)));
const sideways = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

async function screen(name, open) {
  await open();
  const caps = await longCaps();
  check(caps.length === 0, name + ": no sentence is set in capitals", () => name + ": " + caps.length + " sentence(s) in capitals: " + JSON.stringify(caps.slice(0, 4)));
  const extra = await sideways();
  check(extra <= 1, name + ": nothing scrolls sideways at 344px", name + ": page is " + extra + "px wider than the screen");
}

// Quiz: a question with its answers, then the same card after answering.
await screen("Quiz question", async () => {
  await waitForRoute(page, "#/board", { ready: page.locator("button", { hasText: /^Quiz$/ }) });
  await clickWhenStable(page, page.locator("button", { hasText: /^Quiz$/ }));
  await clickWhenStable(page, page.locator("button", { hasText: /^Start Quiz$/ }));
  await until(page, () => document.querySelectorAll(".quiz-card .quiz-opt").length >= 2);
});
await screen("Quiz answered", async () => {
  await clickWhenStable(page, page.locator(".quiz-card .quiz-opt").first());
  await until(page, () => !!document.querySelector(".quiz-opt.quiz-correct"));
});

// Collective Decision (Team Training's relay is one): the question and choices.
await screen("Collective Decision", async () => {
  await waitForRoute(page, "#/team", { ready: page.locator("button", { hasText: /^Start$/ }).first() });
  await clickWhenStable(page, page.locator("button", { hasText: /^Start$/ }).first());
  await until(page, () => document.querySelectorAll(".collective-choice").length >= 2);
});

// Checklists: BLC readiness and the records review.
await screen("BLC checklist", async () => {
  await waitForRoute(page, "#/blc");
  await until(page, () => !!document.querySelector('input[type="checkbox"] + label'));
});
const labelPx = await page.evaluate(() => parseFloat(getComputedStyle(document.querySelector('input[type="checkbox"] + label')).fontSize));
check(labelPx >= 14, "a checklist item reads at " + labelPx + "px (14px or more)", "a checklist item is still " + labelPx + "px");
await screen("Records checklist", async () => {
  await waitForRoute(page, "#/records");
  await until(page, () => !!document.querySelector('input[type="checkbox"] + label'));
});

// The rest the walk flagged.
await screen("Doctrine cards", async () => {
  await waitForRoute(page, "#/doctrine");
  await until(page, () => !!document.querySelector(".doc-title"));
});
await screen("Settings backup hint", async () => {
  await waitForRoute(page, "#/settings");
  await until(page, () => !!document.querySelector("label.mini-row > .hint"));
});
await screen("Career Channels", async () => {
  await waitForRoute(page, "#/channels");
  await until(page, () => !!document.querySelector(".ob-plan-cat"));
});
await screen("Risk matrix", async () => {
  await waitForRoute(page, "#/risk");
  await until(page, () => !!document.querySelector("label.sentence"));
});
await screen("OPSEC self-check", async () => {
  await waitForRoute(page, "#/cyber-opsec");
  await until(page, () => !!document.querySelector('[aria-labelledby="opsec-selfcheck-q"] .btn'));
});

expectNoConsoleNoise(noise, { pass: "no console errors or warnings on the walk" });
await finish("FLOW AUDIT 2026-12");
