/**
 * Team Training leader results view (ROADMAP 3g "Later": "a leader-side
 * results view for Team Training"; AUDIT-2026-09 section 6 M: "a Leader view
 * of Team Training results kept out of any one Soldier's record").
 *
 * Before this, a leader could run group training but not see how the group
 * did afterwards: the only trace was a completion count on each card (and a
 * row in the device owner's personal attempt log). Now:
 *
 *   - a finished collective lane hands the TEAM's result back to its caller
 *     (G.engine reportExit -> result.team = { total, choices, score })
 *   - every finished exercise run adds one row to team:results:v1 with, per
 *     scenario lane, the team score, decisions and per-attribute points; a
 *     talk-through exercise records only that it was run
 *   - #/team shows a "Team results on this device" leader panel: latest runs
 *     first, the change since that lane's last run, and the attributes the
 *     team earned the most and fewest points in; nothing before any run
 *   - a cancelled relay records nothing; "Clear team results" empties the
 *     list but keeps the cards' completion counts
 *   - no row holds a name, callsign or roster field
 *   - a backup restore accepts real rows and rejects malformed ones
 */
import { bootApp, waitForRoute, until, untilAsync, clickWhenStable, check, finish, expectNoConsoleNoise } from "./testkit.mjs";

const WATCHDOG_MS = 240000;
setTimeout(() => { console.log("  FAIL  suite watchdog: no verdict after " + WATCHDOG_MS + " ms"); process.exit(99); }, WATCHDOG_MS).unref();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const { page, noise } = await bootApp({ viewport: { width: 884, height: 1104 } });
const KEY = await page.evaluate(() => G.teamTraining.RESULTS_KEY);
check(KEY === "team:results:v1", "Team Training exposes its results key", "RESULTS_KEY: " + KEY);
const rows = () => page.evaluate(async (k) => G.db.getSetting(k, []), KEY);

async function openTeam() {
  await waitForRoute(page, "#/team", { ready: page.locator('[data-team-start="contact-relay"]'), fresh: true });
}
async function walkLane(stop, maxSteps = 150) {
  for (let i = 0; i < maxSteps; i++) {
    if (await stop()) return true;
    const acted = await page.evaluate(() => {
      const host = document.querySelector("[data-team-session] .team-engine-host");
      if (!host) return "none";
      const usable = (sel) => Array.from(host.querySelectorAll(sel)).filter((b) => !b.disabled);
      const byText = (re) => usable("button").find((b) => re.test((b.textContent || "").trim()));
      const done = byText(/^Done$/i); if (done) { done.click(); return "done"; }
      const cont = byText(/^Continue$/i); if (cont) { cont.click(); return "continue"; }
      const commit = byText(/^Commit team answer$/i); if (commit) { commit.click(); return "commit"; }
      const choice = usable(".collective-choice")[0]; if (choice) { choice.click(); return "choice"; }
      const early = byText(/^Lock decision early$/i); if (early) { early.click(); return "early"; }
      const primary = usable("button.btn.primary")[0]; if (primary) { primary.click(); return "primary"; }
      return "stuck";
    });
    if (acted === "stuck" || acted === "none") await sleep(120);
    await sleep(40);
  }
  return false;
}
const sessionText = () => page.evaluate(() => ((document.querySelector("[data-team-session]") || {}).textContent || "").replace(/\s+/g, " "));

// 1) Nothing recorded: no panel.
await page.evaluate(async (k) => { await G.db.setSetting(k, []); await G.db.setSetting("team:training:v1", {}); }, KEY);
await openTeam();
check(await page.evaluate(() => !document.querySelector("[data-team-results]")), "no leader results panel before any run", "the panel rendered with nothing in it");

// 2) The engine hands back the team result for a finished collective lane.
const engineResult = await page.evaluate(() => new Promise((resolve) => {
  const host = document.createElement("div"); document.body.appendChild(host);
  const sc = G.teamTraining._findScenario("sc-collective-decision-relay");
  G.engine.runCollective(sc, host, (r) => { host.remove(); resolve(r); }, { discussionSeconds: 1 });
  const tick = () => {
    if (!host.isConnected) return;
    const usable = (sel) => Array.from(host.querySelectorAll(sel)).filter((b) => !b.disabled);
    const byText = (re) => usable("button").find((b) => re.test((b.textContent || "").trim()));
    const b = byText(/^Done$/i) || byText(/^Continue$/i) || byText(/^Commit team answer$/i) || usable(".collective-choice")[0] || byText(/^Lock decision early$/i) || usable("button.btn.primary")[0];
    if (b) b.click();
    setTimeout(tick, 60);
  };
  tick();
}));
check(engineResult && engineResult.completed === true && engineResult.team && typeof engineResult.team.total === "number" && engineResult.team.choices >= 1 && typeof engineResult.team.score === "object",
  "a finished collective lane returns the team's total, decisions and per-attribute points", () => "result: " + JSON.stringify(engineResult));

// 3) A relay run to the end records one row with the lane's team result.
await page.evaluate(async (k) => { await G.db.setSetting(k, []); }, KEY);
await openTeam();
await clickWhenStable(page, page.locator('[data-team-start="contact-relay"]'));
check(await walkLane(async () => /Relay complete/.test(await sessionText())), "Contact Report Relay can be played to the end", "relay never completed");
await untilAsync(page, async (k) => ((await G.db.getSetting(k, [])) || []).length === 1, KEY);
const r1 = await rows();
const lane1 = r1[0] && r1[0].lanes && r1[0].lanes[0];
check(r1.length === 1 && r1[0].id === "contact-relay" && lane1 && lane1.scenarioId === "sc-collective-decision-relay" && lane1.choices >= 1 && typeof lane1.total === "number",
  "the finished relay saves one row with the lane's team score and decisions", () => "rows: " + JSON.stringify(r1));
const leaked = JSON.stringify(r1).match(/name|callsign|roster|rank|soldier/i);
check(!leaked, "the row holds no name, callsign, roster or rank field", "row has: " + (leaked && leaked[0]));

// 4) The leader panel shows it.
await clickWhenStable(page, page.locator("[data-team-return]"));
await until(page, () => !!document.querySelector("[data-team-results]"));
const p1 = await page.evaluate(() => document.querySelector("[data-team-results]").textContent.replace(/\s+/g, " "));
check(/Team results on this device/.test(p1) && /Contact Report Relay/.test(p1) && /team score -?\d+ across \d+ decisions?/.test(p1),
  "the leader panel lists the run with its team score and decisions", "panel: " + p1.slice(0, 300));
check(!/sc-[a-z0-9-]+/.test(p1), "the panel never shows a raw scenario id", "panel: " + p1.slice(0, 300));

// 5) A second run of the same lane shows the change since last time.
await clickWhenStable(page, page.locator('[data-team-start="contact-relay"]'));
await walkLane(async () => /Relay complete/.test(await sessionText()));
await untilAsync(page, async (k) => ((await G.db.getSetting(k, [])) || []).length === 2, KEY);
await clickWhenStable(page, page.locator("[data-team-return]"));
await until(page, () => document.querySelectorAll("[data-team-results] [data-team-result]").length === 2);
const firstLane = await page.evaluate(() => document.querySelector('[data-team-results] [data-team-result] [data-team-lane]').textContent);
check(/(up \d+|down \d+) from last time|same as last time/.test(firstLane), "the newest run says how its score compares with that lane's last run", "lane line: " + firstLane);

// 6) A talk-through exercise records a completion row with no lanes.
await clickWhenStable(page, page.locator('[data-team-start="aar-huddle"]'));
await clickWhenStable(page, page.locator("[data-team-record]"));
await untilAsync(page, async (k) => ((await G.db.getSetting(k, [])) || []).length === 3, KEY);
const r3 = await rows();
check(r3[2].id === "aar-huddle" && Array.isArray(r3[2].lanes) && r3[2].lanes.length === 0, "a talk-through exercise records a run with no lanes", () => "row: " + JSON.stringify(r3[2]));
await until(page, () => /Completed/.test((document.querySelector('[data-team-results] [data-team-result="aar-huddle"]') || {}).textContent || ""));
check(true, "...and the panel shows it as Completed");

// 7) Attribute summary from seeded rows.
await page.evaluate(async (k) => {
  await G.db.setSetting(k, [
    { id: "contact-relay", at: Date.now() - 2000, lanes: [{ scenarioId: "sc-collective-decision-relay", total: 6, choices: 3, score: { Leads: 4, Presence: 0, Achieves: 2 } }] },
    { id: "contact-relay", at: Date.now() - 1000, lanes: [{ scenarioId: "sc-collective-decision-relay", total: 4, choices: 3, score: { Leads: 2, Presence: 1, Achieves: 1 } }] },
  ]);
}, KEY);
await openTeam();
await until(page, () => !!document.querySelector("[data-team-results-dims]"));
const dims = await page.evaluate(() => document.querySelector("[data-team-results-dims]").textContent);
check(/most points in Leads \(6\), fewest in Presence \(1\)/.test(dims), "the panel names the attributes with the most and fewest team points", "dims: " + dims);
const down = await page.evaluate(() => document.querySelector("[data-team-results] [data-team-lane]").textContent);
check(/down 2 from last time/.test(down), "a lower score reads \"down 2 from last time\"", "lane: " + down);

// 8) A cancelled relay records nothing.
await clickWhenStable(page, page.locator('[data-team-start="contact-relay"]'));
await page.waitForSelector("[data-team-session] .engine-head");
await clickWhenStable(page, page.locator("[data-team-session] .engine-head button", { hasText: /^Exit$/ }));
await until(page, () => /Session not recorded/.test((document.querySelector("[data-team-session]") || {}).textContent || ""));
await sleep(300);
check((await rows()).length === 2, "exiting a relay early adds no result row", "rows: " + (await rows()).length);

// 9) Clear keeps the completion counts.
await clickWhenStable(page, page.locator("[data-team-return]"));
const countsBefore = await page.evaluate(async () => JSON.stringify(await G.db.getSetting("team:training:v1", {})));
await clickWhenStable(page, page.locator("[data-team-results-clear]"));
await clickWhenStable(page, page.locator(".gm-box[role=dialog] button", { hasText: /^Clear$/ }));
await untilAsync(page, async (k) => ((await G.db.getSetting(k, [1])) || [1]).length === 0, KEY);
await until(page, () => !document.querySelector("[data-team-results]"));
const countsAfter = await page.evaluate(async () => JSON.stringify(await G.db.getSetting("team:training:v1", {})));
check(countsAfter === countsBefore && countsAfter !== "{}", "Clear team results empties the list and hides the panel, and keeps the completion counts", "counts before/after: " + countsBefore + " / " + countsAfter);

// 10) Restore checks.
const verdicts = await page.evaluate(() => {
  const v = (val) => G.backup.validateKvRow({ k: "team:results:v1", v: val });
  return {
    good: v([{ id: "contact-relay", at: 1, lanes: [{ scenarioId: "sc-x", total: 3, choices: 2, score: { Leads: 1 } }] }, { id: "aar-huddle", at: 2, lanes: [] }]),
    notArray: v({ id: "x" }),
    noLanes: v([{ id: "x", at: 1 }]),
    textTotal: v([{ id: "x", at: 1, lanes: [{ scenarioId: "s", total: "3", choices: 1 }] }]),
    textScore: v([{ id: "x", at: 1, lanes: [{ scenarioId: "s", total: 3, choices: 1, score: { Leads: "1" } }] }]),
  };
});
check(verdicts.good && !verdicts.notArray && !verdicts.noLanes && !verdicts.textTotal && !verdicts.textScore,
  "a restore accepts real rows and rejects a non-list, a row with no lanes, a text total and a text attribute score", () => JSON.stringify(verdicts));

expectNoConsoleNoise(noise);
await finish("TEAM RESULTS LEADER VIEW");
