/**
 * tools/ios-simulator-run-with-retry.sh, tested on its own (audit R14).
 *
 * The wrapper decides whether the iOS lane is red or green - it gates both
 * .github/workflows/ios.yml and the release workflow - and it had no test.
 * That is how a "release: normalize" commit (24ff2fa) replaced the merged,
 * per-device-deadline version with PR #175's first unbounded draft without
 * anything noticing, and how the merged version's own 180 s deadline (shorter
 * than a healthy device, which takes 200-380 s) went out the door red.
 *
 * It needs no Mac: the wrapper only ever talks to "the verifier" through a
 * summary file and an exit code, so this suite swaps in a stub verifier
 * (IOS_VERIFIER) that follows a per-device, per-attempt script, points the
 * evidence at a temp directory (IOS_EVIDENCE_DIR), and asserts what the REAL
 * wrapper then does - how many times it ran each device, what it wrote, how
 * long it took, what it exited with. Pure bash + node; no browser.
 *
 * Proven here:
 *   - every device passes first time: green, no retry
 *   - a known runner flake is retried exactly ONCE, one device at a time, and
 *     the first attempt's evidence is kept
 *   - a flake that repeats is red (never a third try)
 *   - a deterministic failure is NOT retried
 *   - a flake clause that arrives WITH a real one ("process died after
 *     launch; WKWebView rendered blank") is NOT retried - the old substring
 *     match retried it
 *   - a verifier that hangs is killed at the per-device deadline and retried
 *     once; hanging twice is red; the whole thing stays bounded
 *   - a verifier that dies without a verdict is NOT retried
 *   - a crash report naming the app blocks the retry; one naming some other
 *     process does not
 *   - the whole run has a time budget: a retry that no longer fits is not
 *     started, an attempt is cut to what is left, and a device whose turn
 *     comes after the budget is spent is reported "not run" (red) - so the
 *     wrapper, not the job timeout, always gets to write the verdict
 *   - a deadline that is not a number is refused up front
 *   - the default deadline is longer than the slowest healthy device measured
 *   - the verifier itself (ios-simulator-run.sh, against a stand-in xcrun):
 *     waits for an app that is slow to start instead of calling it dead, and
 *     still fails one that never starts, dies, or stays on the launch screen
 *
 * bash: on Windows this looks for Git Bash (or $GUIDON_BASH) first, because a
 * bare `bash` on a Windows PATH is usually the WSL launcher.
 */
import { spawn, spawnSync } from "node:child_process";
import { mkdtemp, mkdir, writeFile, readFile, rm } from "node:fs/promises";
import { existsSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { deflateSync, crc32 } from "node:zlib";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const WRAPPER = path.join(HERE, "ios-simulator-run-with-retry.sh");
const fwd = (p) => p.split(path.sep).join("/");

let fails = 0;
const ok = (m) => console.log("  PASS  " + m);
const bad = (m) => { fails++; console.log("  FAIL  " + m); };
const check = (cond, pass, fail) => (cond ? ok(pass) : bad(fail));

function findBash() {
  if (process.env.GUIDON_BASH) return process.env.GUIDON_BASH;
  if (process.platform !== "win32") return "bash";
  const roots = [process.env.ProgramFiles, process.env["ProgramFiles(x86)"], process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, "Programs")].filter(Boolean);
  for (const r of roots) { const c = path.join(r, "Git", "bin", "bash.exe"); if (existsSync(c)) return c; }
  return "bash";
}
const BASH = findBash();
{
  const probe = spawnSync(BASH, ["-c", "command -v awk sed tr date >/dev/null && echo ready"], { encoding: "utf8" });
  if (probe.error || !/ready/.test(probe.stdout || "")) {
    bad(`no usable bash (tried ${BASH}): ${probe.error ? probe.error.message : (probe.stderr || "").trim() || "awk/sed/tr/date missing"} - on Windows install Git Bash or set GUIDON_BASH`);
    console.log("\n1 FAILURE(S)");
    process.exit(1);
  }
}

/* The stub verifier. It stands in for ios-simulator-run.sh and honours the
   same contract: DEVICES names ONE device, the verdict is a markdown row in
   $IOS_EVIDENCE_DIR/summary.md, per-device evidence goes in a slug directory.
   What it does on each call comes from $STUB_PLAN ("device|attempt|action"). */
const STUB = `#!/usr/bin/env bash
set -u
OUT="$IOS_EVIDENCE_DIR"
mkdir -p "$OUT"
device="$DEVICES"
slug="$(printf '%s' "$device" | tr '[:upper:]' '[:lower:]' | tr -cs 'a-z0-9' '-' | sed -e 's/^-//' -e 's/-$//')"
n=$(( $(cat "$OUT/.calls-$slug" 2>/dev/null || echo 0) + 1 ))
echo "$n" > "$OUT/.calls-$slug"
echo "$device|$n|step_summary=\${GITHUB_STEP_SUMMARY-unset}" >> "$OUT/.calls.log"
action="$(awk -F'|' -v d="$device" -v a="$n" '$1==d && $2==a { print $3; exit }' "$STUB_PLAN")"
mkdir -p "$OUT/$slug"
echo "evidence from attempt $n" > "$OUT/$slug/console.log"
row() { printf '## iOS Simulator verification\\n\\n| Device | Result | Detail |\\n|---|---|---|\\n| %s | %s | %s |\\n' "$device" "$1" "$2" > "$OUT/summary.md"; }
case "$action" in
  pass) row PASS "launched and rendered"; exit 0 ;;
  fail:*) row FAIL "\${action#fail:}"; exit 1 ;;
  appcrash:*) mkdir -p "$OUT/$slug/crashes"; echo '{"app_name":"App","bundleID":"app.guidon.trainer","bug_type":"309"}' > "$OUT/$slug/crashes/App-2026.ips"; row FAIL "\${action#appcrash:}"; exit 1 ;;
  othercrash:*) mkdir -p "$OUT/$slug/crashes"; echo '{"app_name":"mediaanalysisd","bundleID":"com.apple.mediaanalysisd"}' > "$OUT/$slug/crashes/other.ips"; row FAIL "\${action#othercrash:}"; exit 1 ;;
  hang) sleep 60; row PASS "launched and rendered"; exit 0 ;;
  nosummary) exit 1 ;;
  *) echo "stub: no plan for $device attempt $n" >&2; exit 3 ;;
esac
`;

const scratch = await mkdtemp(path.join(os.tmpdir(), "guidon-ios-retry-"));
const stubPath = path.join(scratch, "stub-verifier.sh");
await writeFile(stubPath, STUB.replace(/\r\n/g, "\n"));

let seq = 0;
async function run(plan, { devices = "Phone A,Pad B", env = {} } = {}) {
  const dir = path.join(scratch, "case-" + (++seq));
  await mkdir(dir, { recursive: true });
  const planFile = path.join(dir, "plan.txt");
  await writeFile(planFile, plan.join("\n") + "\n");
  const out = path.join(dir, "evidence");
  const stepSummary = path.join(dir, "step-summary.md");
  const started = Date.now();
  const child = spawn(BASH, [fwd(WRAPPER)], {
    env: { ...process.env, APP_PATH: "/tmp/App.app", DEVICES: devices, IOS_VERIFIER: fwd(stubPath), IOS_EVIDENCE_DIR: fwd(out),
      STUB_PLAN: fwd(planFile), GITHUB_STEP_SUMMARY: fwd(stepSummary), IOS_DEVICE_TIMEOUT: "3", ...env },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let log = "";
  child.stdout.on("data", (d) => { log += d; });
  child.stderr.on("data", (d) => { log += d; });
  // A wrapper that never returns is exactly one of the defects under test -
  // fail that case in 45 s instead of hanging the suite.
  const code = await new Promise((resolve) => {
    const guard = setTimeout(() => { child.kill("SIGKILL"); resolve("HUNG"); }, 45000);
    child.on("close", (c) => { clearTimeout(guard); resolve(c); });
    child.on("error", (e) => { clearTimeout(guard); log += String(e); resolve("SPAWN-ERROR"); });
  });
  const read = async (p) => { try { return (await readFile(p, "utf8")).replace(/\r\n/g, "\n"); } catch (e) { return ""; } };
  const calls = (await read(path.join(out, ".calls.log"))).split("\n").filter(Boolean);
  return { code, log, seconds: (Date.now() - started) / 1000, calls, callsFor: (d) => calls.filter((c) => c.startsWith(d + "|")).length,
    summary: await read(path.join(out, "summary.md")), stepSummary: await read(stepSummary), out, read };
}
const FLAKE = "process died after launch; never progressed past the launch screen";

/* 1 */ {
  const r = await run(["Phone A|1|pass", "Pad B|1|pass"]);
  check(r.code === 0 && r.calls.length === 2, "all devices pass first time: exit 0, each device run once", `all-pass: exit ${r.code}, calls ${JSON.stringify(r.calls)}\n${r.log}`);
  check(r.calls.every((c) => /^(Phone A|Pad B)\|1\|/.test(c)), "the verifier is given ONE device per call, never the whole list", "calls were " + JSON.stringify(r.calls));
  check(/Transient retries used: 0/.test(r.summary) && /All requested devices launched/.test(r.summary), "summary reports zero retries and a verified matrix", "summary: " + r.summary);
  check(r.calls.every((c) => /step_summary=unset/.test(c)) && /## iOS Simulator verification/.test(r.stepSummary) && (r.stepSummary.match(/## iOS Simulator verification/g) || []).length === 1,
    "the job summary gets ONE aggregate verdict (the per-device verifier runs are kept out of it)", "step summary: " + r.stepSummary + " calls " + JSON.stringify(r.calls));
}

/* 2 */ {
  const r = await run(["Phone A|1|fail:" + FLAKE, "Phone A|2|pass", "Pad B|1|pass"]);
  check(r.code === 0, "a known runner flake followed by a clean retry is green", `flake-then-pass exit ${r.code}\n${r.log}`);
  check(r.callsFor("Phone A") === 2 && r.callsFor("Pad B") === 1, "only the flaky device is retried, exactly once", "calls " + JSON.stringify(r.calls));
  check(/evidence from attempt 1/.test(await r.read(path.join(r.out, "attempt-1", "phone-a", "console.log"))) && /evidence from attempt 2/.test(await r.read(path.join(r.out, "phone-a", "console.log"))),
    "first-attempt evidence is kept under attempt-1/, not overwritten by the retry", "attempt-1 evidence missing");
  check(/Phone A \| PASS \| launched and rendered after one transient retry/.test(r.summary) && /Transient retries used: 1/.test(r.summary), "the green row says it needed a retry", "summary: " + r.summary);
  check(/Retried[\s\S]*`Phone A` - process died after launch; never progressed/.test(r.summary), "the flake is written down (device + signature) so the retry rate stays visible", "summary: " + r.summary);
}

/* 3 */ {
  const r = await run(["Phone A|1|fail:never progressed past the launch screen", "Phone A|2|fail:never progressed past the launch screen", "Pad B|1|pass"]);
  check(r.code === 1 && r.callsFor("Phone A") === 2, "a flake that repeats is red after ONE retry - never a third attempt", `exit ${r.code}, calls ${JSON.stringify(r.calls)}`);
  check(r.callsFor("Pad B") === 1 && /Pad B \| PASS/.test(r.summary) && /parity gate remains red/.test(r.summary), "the other device is still verified and the summary says the gate is red", "summary: " + r.summary);
}

/* 4 */ {
  const r = await run(["Phone A|1|fail:WKWebView rendered blank", "Pad B|1|pass"]);
  check(r.code === 1 && r.callsFor("Phone A") === 1, "a deterministic failure (blank web view) is NOT retried", `exit ${r.code}, calls ${JSON.stringify(r.calls)}`);
  check(/non-transient Simulator failure \(WKWebView rendered blank\)/.test(r.log), "...and the log says why", r.log);
}

/* 5 */ {
  const r = await run(["Phone A|1|fail:process died after launch; WKWebView rendered blank", "Phone A|2|pass", "Pad B|1|pass"]);
  check(r.code === 1 && r.callsFor("Phone A") === 1, "a flake clause mixed with a real one is NOT retried (the old substring match retried it to green)", `exit ${r.code}, calls ${JSON.stringify(r.calls)}`);
}

/* 6 */ {
  const r = await run(["Phone A|1|hang", "Phone A|2|pass", "Pad B|1|pass"]);
  check(r.code === 0 && r.callsFor("Phone A") === 2, "a hung verifier is killed at the per-device deadline and retried once", `exit ${r.code}, calls ${JSON.stringify(r.calls)}\n${r.log}`);
  check(r.seconds < 30, `the deadline is enforced: a 60 s hang cost ${r.seconds.toFixed(1)} s with IOS_DEVICE_TIMEOUT=3`, `wrapper took ${r.seconds.toFixed(1)} s - the hang was not bounded`);
  check(/simulator verifier timed out after 3s/.test(r.summary), "the summary records the timeout as the reason for the retry", "summary: " + r.summary);
}

/* 7 */ {
  const r = await run(["Phone A|1|hang", "Phone A|2|hang"], { devices: "Phone A" });
  check(r.code === 1 && r.callsFor("Phone A") === 2 && r.seconds < 40, `hanging twice is red, and still bounded (${r.seconds.toFixed(1)} s)`, `exit ${r.code}, calls ${JSON.stringify(r.calls)}, ${r.seconds.toFixed(1)} s`);
  check(/Phone A \| FAIL \| simulator verifier timed out again after 3s/.test(r.summary), "the red row names the second timeout", "summary: " + r.summary);
}

/* 8 */ {
  const r = await run(["Phone A|1|nosummary", "Pad B|1|pass"]);
  check(r.code === 1 && r.callsFor("Phone A") === 1, "a verifier that dies without a verdict is NOT retried", `exit ${r.code}, calls ${JSON.stringify(r.calls)}`);
  check(/Phone A \| FAIL \| verifier failed before producing a usable device verdict/.test(r.summary), "...and is reported as such", "summary: " + r.summary);
}

/* 9 */ {
  const a = await run(["Phone A|1|appcrash:process died after launch", "Phone A|2|pass"], { devices: "Phone A" });
  check(a.code === 1 && a.callsFor("Phone A") === 1 && /crash report \(App-2026\.ips\)/.test(a.summary), "a crash report naming the app blocks the retry - a real crash is not a runner flake", `exit ${a.code}, calls ${JSON.stringify(a.calls)}, summary ${a.summary}`);
  const b = await run(["Phone A|1|othercrash:process died after launch", "Phone A|2|pass"], { devices: "Phone A" });
  check(b.code === 0 && b.callsFor("Phone A") === 2, "a crash report from some other process does not block the retry", `exit ${b.code}, calls ${JSON.stringify(b.calls)}`);
}

/* 10 - the whole-run budget. Without it four wedged devices cost
   4 x deadline + retries, which at the real numbers is the job's entire hour:
   the job timeout then kills the step before any verdict is written. */
{
  // A retry needs a full deadline (3 s) to fit in what is left of the budget (2 s): refused.
  const r = await run(["Phone A|1|fail:" + FLAKE, "Phone A|2|pass"], { devices: "Phone A", env: { IOS_TOTAL_BUDGET: "2" } });
  check(r.code === 1 && r.callsFor("Phone A") === 1 && /not retried, the job's time budget was spent/.test(r.summary), "when a full retry no longer fits in the time budget, no retry is started and the row says so", `exit ${r.code}, calls ${JSON.stringify(r.calls)}, summary ${r.summary}`);

  // First attempts are bounded too: device 1 wedges for the whole budget, device 2 is reported, not run.
  const s = await run(["Phone A|1|hang", "Pad B|1|pass"], { env: { IOS_TOTAL_BUDGET: "3" } });
  check(s.code === 1 && s.callsFor("Phone A") === 1 && s.callsFor("Pad B") === 0 && /Pad B \| FAIL \| not run: the job's time budget was spent/.test(s.summary),
    "a device whose turn comes after the budget is spent is reported 'not run' (red), not started", `exit ${s.code}, calls ${JSON.stringify(s.calls)}, summary ${s.summary}`);
  check(s.seconds < 20, `...so the whole run stays inside its budget (${s.seconds.toFixed(1)} s for a 3 s budget, not one deadline per device)`, `took ${s.seconds.toFixed(1)} s`);

  // ...and an attempt that starts with less than a full deadline left gets only what is left.
  const t = await run(["Phone A|1|hang"], { devices: "Phone A", env: { IOS_DEVICE_TIMEOUT: "30", IOS_TOTAL_BUDGET: "4" } });
  check(t.code === 1 && t.callsFor("Phone A") === 1 && /Phone A \| FAIL \| simulator verifier timed out after [34]s; not retried/.test(t.summary) && t.seconds < 20,
    `an attempt is cut to what is left of the budget (30 s deadline, 4 s budget: killed after ${t.seconds.toFixed(1)} s)`, `exit ${t.code}, ${t.seconds.toFixed(1)} s, calls ${JSON.stringify(t.calls)}, summary ${t.summary}`);

  const u = await run(["Phone A|1|pass"], { devices: "Phone A", env: { IOS_DEVICE_TIMEOUT: "10m" } });
  check(u.code === 2 && u.calls.length === 0 && /IOS_DEVICE_TIMEOUT must be a whole number/.test(u.log), "a deadline that is not a number is refused up front (exit 2), not discovered as a shell error mid-matrix", `exit ${u.code}, ${u.log}`);
}

/* 11 */ {
  const r = await run([], { devices: "" });
  check(r.code !== 0 && r.calls.length === 0, "no DEVICES: refuses to run rather than reporting an empty green matrix", `exit ${r.code}, calls ${JSON.stringify(r.calls)}`);
}

/* 12 - the number itself. 379 s is the slowest HEALTHY device measured on a
   shared runner (see the wrapper's header); the merged 180 s default failed
   every device on every run. */
{
  const src = (await readFile(WRAPPER, "utf8"));
  const m = src.match(/DEVICE_TIMEOUT="\$\{IOS_DEVICE_TIMEOUT:-(\d+)\}"/);
  check(m && Number(m[1]) >= 500, `default per-device deadline is ${m && m[1]} s - longer than the slowest healthy device measured (379 s)`, "default deadline: " + (m ? m[1] : "not found"));
  check(!/\r/.test(src), "the wrapper is LF-only (a CRLF shell script dies on the macOS runner)", "wrapper contains CR characters");
}

/* 13 - the verifier itself, with a stand-in xcrun. The app gets a PID on the
   launchctl call number START, loses it from call number DIE on, and the
   screen shows home, then the launch screen, then (unless STUCK) the app. */
{
  const png = (seed) => {
    const w = 64, h = 64, rows = [];
    for (let y = 0; y < h; y++) { const r = Buffer.alloc(1 + w * 3); for (let x = 0; x < w; x++) { r[1 + x * 3] = (x * 4 + seed) & 255; r[2 + x * 3] = (y * 4 + seed * 3) & 255; r[3 + x * 3] = (x * y + seed) & 255; } rows.push(r); }
    const chunk = (type, data) => { const body = Buffer.concat([Buffer.from(type), data]); const len = Buffer.alloc(4), crc = Buffer.alloc(4); len.writeUInt32BE(data.length); crc.writeUInt32BE(crc32(body)); return Buffer.concat([len, body, crc]); };
    const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
    return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(Buffer.concat(rows))), chunk("IEND", Buffer.alloc(0))]);
  };
  const bin = path.join(scratch, "bin");
  await mkdir(bin, { recursive: true });
  for (const [name, seed] of [["home", 10], ["splash", 90], ["app", 170]]) await writeFile(path.join(bin, name + ".png"), png(seed));
  const XCRUN = `#!/usr/bin/env bash
here="$(cd "$(dirname "$0")" && pwd)"
shift
polls() { cat "$FAKE/polls" 2>/dev/null || echo 0; }
running() { n="$(polls)"; [ "$n" -ge "$START" ] && [ "$n" -lt "$DIE" ]; }
case "$1" in
  list) echo '{"devices":{"com.apple.CoreSimulator.SimRuntime.iOS-26-5":[{"name":"Phone A","udid":"U1","isAvailable":true}]}}' ;;
  launch) [ "$PAINTED" = 1 ] && echo "[log] - GUIDON_PAINTED"; [ "$PAINTED" = late ] && { sleep 5; echo "[log] - GUIDON_PAINTED"; }; exec sleep 60 ;;
  spawn) case "$3" in
      launchctl) echo $(( $(polls) + 1 )) > "$FAKE/polls"; if running; then echo "4242 0 UIKitApplication:app.guidon.trainer[1]"; fi ;;
      *) exec sleep 60 ;;
    esac ;;
  io) if ! running; then f=home; elif [ -f "$FAKE/seen" ] && [ "$STUCK" != 1 ]; then f=app; else f=splash; touch "$FAKE/seen"; fi; cp "$here/$f.png" "$4" ;;
esac
exit 0
`;
  await writeFile(path.join(bin, "xcrun"), XCRUN, { mode: 0o755 });
  const verify = async (env) => {
    const fake = path.join(scratch, "sim-" + (++seq));
    await mkdir(fake, { recursive: true });
    const r = spawnSync(BASH, ["-c", 'export PATH="$FAKE_BIN:$PATH"; exec bash "$1"', "bash", fwd(path.join(HERE, "ios-simulator-run.sh"))], { encoding: "utf8", timeout: 45000,
      env: { ...process.env, FAKE_BIN: fwd(bin), FAKE: fwd(fake), APP_PATH: "/tmp/App.app", DEVICES: "Phone A", BUNDLE_ID: "app.guidon.trainer", IOS_EVIDENCE_DIR: fwd(path.join(fake, "evidence")), HOME: fwd(fake),
        GITHUB_STEP_SUMMARY: "", SETTLE: "1", LAUNCH_WAIT: "8", START: "1", DIE: "999", STUCK: "0", PAINTED: "0", ...env } });
    return { code: r.status, log: (r.stdout || "") + (r.stderr || "") };
  };
  const slow = await verify({ START: "3" });
  check(slow.code === 0 && /Phone A \| PASS/.test(slow.log) && /started only after about 4s more/.test(slow.log), "an app the runner is slow to start is waited for, then passes (it used to be 'process died after launch')", `exit ${slow.code}\n${slow.log}`);
  const never = await verify({ START: "999", LAUNCH_WAIT: "2" });
  check(never.code === 1 && /Phone A \| FAIL \| app never started; never progressed/.test(never.log), "an app that never starts is still red, and is called that", `exit ${never.code}\n${never.log}`);
  const died = await verify({ DIE: "2" });
  check(died.code === 1 && /Phone A \| FAIL \| process died after launch/.test(died.log), "an app that starts and then goes away is still 'process died after launch'", `exit ${died.code}\n${died.log}`);
  const stuck = await verify({ START: "2", STUCK: "1" });
  check(stuck.code === 1 && /Phone A \| FAIL \| never progressed past the launch screen/.test(stuck.log), "an app that starts late and stays on the launch screen is still red", `exit ${stuck.code}\n${stuck.log}`);
  const drawn = await verify({ START: "2", STUCK: "1", PAINTED: "1" });
  check(drawn.code === 0 && /Phone A \| PASS/.test(drawn.log) && /already drawn its first screen/.test(drawn.log), "two equal frames pass when a late app says it had drawn its first screen before the first one was saved", `exit ${drawn.code}\n${drawn.log}`);
  const late = await verify({ START: "0", STUCK: "1", PAINTED: "late", SETTLE: "5" });
  check(late.code === 1 && /never progressed past the launch screen/.test(late.log), "...but not when it says so only after that frame: the screen should have changed", `exit ${late.code}\n${late.log}`);
  const flake = await run(["Phone A|1|fail:app never started; never progressed past the launch screen", "Phone A|2|pass"], { devices: "Phone A" });
  check(flake.code === 0 && flake.callsFor("Phone A") === 2, "'app never started' is retried once, like the other runner faults", `exit ${flake.code}\n${flake.log}`);
}

await rm(scratch, { recursive: true, force: true }).catch(() => {});
console.log(fails ? `\n${fails} FAILURE(S)` : "\nIOS RETRY WRAPPER: all passed");
process.exit(fails ? 1 : 0);
