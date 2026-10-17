/**
 * diet-device.mjs --serial <adb serial> [--port 9222] [--runs 4] --out <json>
 * READ-ONLY calibration of the ALREADY-INSTALLED app on a real device: cold-launch it (force-stop, then the launcher
 * intent - nothing is installed, no setting changed), attach to its WebView over adb-forwarded CDP exactly the way
 * tools/test-android.mjs does, and read navigation timing / long tasks / V8 heap once Home is on screen.
 * Leaves the device on its launcher with the port forward removed.
 */
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { attachToPage } from "../cdp.mjs";

const argv = process.argv.slice(2);
const opt = (n, d) => { const i = argv.indexOf("--" + n); return i >= 0 ? argv[i + 1] : d; };
const SERIAL = opt("serial"), PORT = Number(opt("port", "9222")), RUNS = Number(opt("runs", "4")), OUT = opt("out");
const PKG = "app.guidon.trainer";
const adb = (...a) => execFileSync("adb", ["-s", SERIAL, ...a], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const samples = [];
for (let i = 0; i < RUNS; i++) {
  try { adb("shell", "input", "keyevent", "KEYCODE_HOME"); } catch (e) { /* ignore */ }
  adb("shell", "am", "force-stop", PKG);
  await sleep(1500);
  const t0 = Date.now();
  adb("shell", "monkey", "-p", PKG, "-c", "android.intent.category.LAUNCHER", "1");
  let sock = "";
  for (let k = 0; k < 60 && !sock; k++) {
    await sleep(250);
    const m = adb("shell", "cat", "/proc/net/unix").split(/\r?\n/).map((l) => l.trim().split(/\s+/).pop()).filter((n) => n && n.startsWith("@webview_devtools_remote_"));
    if (m.length) sock = m[m.length - 1].slice(1);
  }
  if (!sock) { samples.push({ run: i, failed: "no webview socket" }); continue; }
  adb("forward", "tcp:" + PORT, "localabstract:" + sock);
  let page = null;
  try {
    page = await attachToPage("http://127.0.0.1:" + PORT, (t) => /localhost|guidon|app/i.test(t.url) || true);
    // wait for Home to be on screen (a profile exists on this device) - or report what is shown
    let state = null;
    for (let k = 0; k < 80; k++) {
      state = await page.evaluate(() => ({ title: document.title, hash: location.hash, ready: !!(window.G && window.G.store && document.getElementById("route") && document.getElementById("route").children.length && !/Loading GUIDON/.test(document.getElementById("route").textContent || "")), overlay: !!document.querySelector("#ob-overlay, .lock-screen, [data-biometric]") }));
      if (state.ready && /Home/.test(state.title)) break;
      await sleep(250);
    }
    const sinceLaunchMs = Date.now() - t0;
    const r = await page.evaluate(async () => {
      const nav = performance.getEntriesByType("navigation")[0] || {};
      const fcp = performance.getEntriesByName("first-contentful-paint")[0];
      const lt = await new Promise((res) => { const got = []; try { const o = new PerformanceObserver((l) => got.push(...l.getEntries().map((e) => [Math.round(e.startTime), Math.round(e.duration)]))); o.observe({ type: "longtask", buffered: true }); setTimeout(() => { o.disconnect(); res(got); }, 300); } catch (e) { res([]); } });
      return { ua: navigator.userAgent.replace(/^.*Chrome\//, "Chrome/").slice(0, 60), cores: navigator.hardwareConcurrency, mem: navigator.deviceMemory, version: window.GUIDON_APP_VERSION, fork: window.GUIDON_FORK, origin: location.origin,
        dcl: Math.round(nav.domContentLoadedEventEnd || 0), load: Math.round(nav.loadEventEnd || 0), respEnd: Math.round(nav.responseEnd || 0), fcp: Math.round(fcp ? fcp.startTime : 0), docDec: nav.decodedBodySize,
        ltN: lt.length, ltTotal: lt.reduce((a, l) => a + l[1], 0), ltMax: lt.reduce((a, l) => Math.max(a, l[1]), 0), lt: lt.slice(0, 20), nowMs: Math.round(performance.now()) };
    });
    await page.send("HeapProfiler.enable"); await page.send("HeapProfiler.collectGarbage"); await page.send("HeapProfiler.collectGarbage");
    const hu = await page.send("Runtime.getHeapUsage");
    samples.push(Object.assign({ run: i, state, sinceLaunchMs, heapUsedMB: +(hu.usedSize / 1048576).toFixed(2) }, r));
    console.log(JSON.stringify(samples[samples.length - 1]).slice(0, 400));
    page.close();
  } catch (e) { samples.push({ run: i, failed: String(e.message).slice(0, 200) }); console.log("run " + i + " failed: " + e.message); }
  try { adb("forward", "--remove", "tcp:" + PORT); } catch (e) { /* ignore */ }
}
try { adb("shell", "input", "keyevent", "KEYCODE_HOME"); } catch (e) { /* ignore */ }
try { adb("forward", "--remove", "tcp:" + PORT); } catch (e) { /* ignore */ }
writeFileSync(OUT, JSON.stringify(samples, null, 1));
