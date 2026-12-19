/**
 * Board Simulator history on the Readiness tab (ROADMAP 3g "Later").
 *
 * Before this, "Start over" ended a Board Simulator run's story: the flags
 * and notes were wiped and nothing anywhere said a full board had ever been
 * rehearsed, and the Mock Board's saved scores were only visible inside the
 * Mock Board itself. Now:
 *
 *   - a run that finishes all three steps gets one row in
 *     board:sim:history:v1 (G.mockBoardSim.HISTORY_KEY), with the Mock Board
 *     score saved during that run and the run's "rehearse next" note, which
 *     follows the note box while the run is current
 *   - "Start over" keeps that row
 *   - Board Drill -> Readiness shows a "Board rehearsal" panel with the Mock
 *     Board trend and the Simulator's runs, and shows NOTHING for a Soldier
 *     who has never rehearsed
 *   - a backup restore accepts real history rows and rejects malformed ones
 */
import { bootApp, waitForRoute, until, untilAsync, clickWhenStable, check, finish, expectNoConsoleNoise } from "./testkit.mjs";

const WATCHDOG_MS = 180000;
setTimeout(() => { console.log("  FAIL  suite watchdog: no verdict after " + WATCHDOG_MS + " ms"); process.exit(99); }, WATCHDOG_MS).unref();

const { page, noise } = await bootApp({ viewport: { width: 884, height: 1104 } });
const HISTORY_KEY = await page.evaluate(() => G.mockBoardSim.HISTORY_KEY);
check(HISTORY_KEY === "board:sim:history:v1", "the Simulator exposes its history key", "HISTORY_KEY: " + HISTORY_KEY);

async function openReadiness() {
  await waitForRoute(page, "#/board", { ready: page.locator("button", { hasText: /^Readiness$/ }) });
  await clickWhenStable(page, page.locator("button", { hasText: /^Readiness$/ }));
  await until(page, () => /Board Readiness/i.test(document.body.textContent || "") || !!document.querySelector(".readiness-pillars"));
}

// 1) Nobody has rehearsed yet: no panel.
await page.evaluate(async () => { await G.db.setSetting("board:mockHistory:v1", []); await G.db.setSetting("board:sim:history:v1", []); await G.db.setSetting("board:sim:v1", G.mockBoardSim._fresh()); });
await openReadiness();
check(await page.evaluate(() => !document.querySelector("[data-readiness-board-rehearsal]")), "Readiness shows no Board rehearsal panel before any rehearsal", "the panel rendered with nothing to show");

// 2) A run with steps 1 and 3 done, waiting on its Mock Board. Finishing a
//    Mock Board (a new history entry) completes the run on the next render.
const started = Date.now() - 60000;
await page.evaluate(async (started) => {
  const s = G.mockBoardSim._fresh();
  Object.assign(s, { reportingDone: true, judgmentDone: true, startedAt: started, mockHistoryCount: 1, mockHistoryToken: "x" });
  await G.db.setSetting("board:sim:v1", s);
  await G.db.setSetting("board:mockHistory:v1", [
    { ts: started - 86400000, pct: 55, total: 11, max: 20, count: 5, label: "older" },
    { ts: started + 1000, pct: 80, total: 16, max: 20, count: 5, label: "this run" },
  ]);
}, started);
await waitForRoute(page, "#/board-sim", { ready: page.locator("[data-board-sim-status]") });
await until(page, () => /3 of 3 practice steps done/.test(document.querySelector("[data-board-sim-status]").textContent));
const rows1 = await page.evaluate(async (k) => G.db.getSetting(k, []), HISTORY_KEY);
check(rows1.length === 1 && rows1[0].mockPct === 80 && rows1[0].startedAt === started && rows1[0].completedAt >= started,
  "finishing all three steps saves one history row with this run's Mock Board score (80%, not the older 55%)", () => "rows: " + JSON.stringify(rows1));

// 3) The "rehearse next" note follows the box while the run is current.
const NOTE = "Two-sentence answers on NCOER rater roles";
await page.fill("#board-sim-next", NOTE);
await untilAsync(page, async (k) => ((await G.db.getSetting(k, []))[0] || {}).next === "Two-sentence answers on NCOER rater roles", HISTORY_KEY);
check(true, "the run's history row carries the \"rehearse next\" note");

// 4) Re-rendering does not record the same run twice.
await waitForRoute(page, "#/board", { fresh: true });
await waitForRoute(page, "#/board-sim", { ready: page.locator("[data-board-sim-status]") });
const rows2 = await page.evaluate(async (k) => G.db.getSetting(k, []), HISTORY_KEY);
check(rows2.length === 1, "a second render keeps exactly one row for the run", "rows after re-render: " + rows2.length);

// 5) Start over keeps the history.
await clickWhenStable(page, page.locator("[data-board-sim-reset]"));
const confirmBtn = page.locator(".gm-box[role=dialog] button", { hasText: /^Start over$/ });
await clickWhenStable(page, confirmBtn);
await until(page, () => /0 of 3 practice steps done/.test((document.querySelector("[data-board-sim-status]") || {}).textContent || ""));
const rows3 = await page.evaluate(async (k) => G.db.getSetting(k, []), HISTORY_KEY);
check(rows3.length === 1 && rows3[0].next === NOTE, "Start over keeps the finished run and its note", () => "rows after Start over: " + JSON.stringify(rows3));

// 6) Readiness shows the panel.
await openReadiness();
await until(page, () => !!document.querySelector("[data-readiness-board-rehearsal]"));
const panel = await page.evaluate(() => {
  const p = document.querySelector("[data-readiness-board-rehearsal]");
  return { mock: (p.querySelector('[data-rehearsal="mock"]') || {}).textContent || "", sim: (p.querySelector('[data-rehearsal="sim"]') || {}).textContent || "",
    next: (p.querySelector("[data-rehearsal-next]") || {}).textContent || "", open: !!p.querySelector("[data-rehearsal-open]") };
});
check(/Last 80%/.test(panel.mock) && /2 boards saved/.test(panel.mock) && /average of the last 2: 68%/.test(panel.mock) && /best 80%/.test(panel.mock),
  "the Mock Board row shows the last score, the count, the recent average and the best", "mock row: " + panel.mock);
check(/1 full run/.test(panel.sim) && /Mock Board score in that run: 80%/.test(panel.sim), "the Board Simulator row shows the finished run and its Mock Board score", "sim row: " + panel.sim);
check(panel.next.indexOf(NOTE) !== -1, "the panel repeats what to rehearse next", "next: " + panel.next);
await clickWhenStable(page, page.locator("[data-rehearsal-open]"));
await until(page, () => location.hash === "#/board-sim");
check(true, "Open Board Simulator goes to the Simulator");

// 7) Mock Boards only, no full run: the Simulator row says so instead of hiding.
await page.evaluate(async () => { await G.db.setSetting("board:sim:history:v1", []); });
await openReadiness();
await until(page, () => !!document.querySelector('[data-readiness-board-rehearsal] [data-rehearsal="sim"]'));
const simOnly = await page.evaluate(() => document.querySelector('[data-rehearsal="sim"]').textContent);
check(/no full run yet/.test(simOnly), "with Mock Boards but no full run, the Simulator row says \"no full run yet\"", "sim row: " + simOnly);

// 8) Restore checks.
const verdicts = await page.evaluate(() => {
  const v = (val) => G.backup.validateKvRow({ k: "board:sim:history:v1", v: val });
  return {
    good: v([{ startedAt: 1, completedAt: 2, mockPct: 80, next: "x" }, { startedAt: 1, completedAt: 3, mockPct: null, next: "" }]),
    notArray: v({ completedAt: 2 }),
    noDate: v([{ startedAt: 1, mockPct: 80 }]),
    textPct: v([{ completedAt: 2, mockPct: "80" }]),
    numNote: v([{ completedAt: 2, next: 5 }]),
  };
});
check(verdicts.good && !verdicts.notArray && !verdicts.noDate && !verdicts.textPct && !verdicts.numNote,
  "a restore accepts real history rows and rejects a non-list, a row with no date, a text score and a non-text note", () => JSON.stringify(verdicts));

expectNoConsoleNoise(noise);
await finish("BOARD REHEARSAL READINESS");
