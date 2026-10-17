// diet-common.mjs : shared helpers for the boot-diet spike harnesses (NOT a shipped tool, NOT part of npm test).
import { readFileSync } from "node:fs";
import os from "node:os";
import { execSync } from "node:child_process";

export const PROFILE_ROW = { k: "guidon:profile:v1", v: { onboardingComplete: true, mode: "personal", tier: "E5", rank: "SGT", displayName: "SGT BENCH", lastName: "BENCH", anonymous: false, studyWeakPoints: [], readinessConcerns: [], actionPlan: [], promoPoints: {} } };

/** Writes the finished-profile row through raw IndexedDB (same schema G.db creates) from any same-origin document,
 *  so the next navigation is a RETURNING Soldier's boot (no onboarding overlay). */
export async function seedProfile(page, url) {
  await page.goto(url + "icons/icon.svg");
  await page.evaluate(async (row) => {
    await new Promise((res, rej) => {
      const r = indexedDB.open("guidon", 1);
      r.onupgradeneeded = (e) => {
        const db = e.target.result;
        db.createObjectStore("kv", { keyPath: "k" }); db.createObjectStore("meta", { keyPath: "k" });
        db.createObjectStore("userScenarios", { keyPath: "id" });
        const s = db.createObjectStore("attempts", { keyPath: "id" }); s.createIndex("byScenario", "scenarioId"); s.createIndex("byTs", "ts");
      };
      r.onsuccess = () => { const db = r.result; const tx = db.transaction("kv", "readwrite"); tx.objectStore("kv").put(row); tx.oncomplete = () => { db.close(); res(); }; tx.onerror = () => rej(tx.error); };
      r.onerror = () => rej(r.error);
    });
  }, PROFILE_ROW);
}

/** Init script: records long tasks (buffered) and the moment Home is on screen. Must be added BEFORE navigation. */
export const PROBE_INIT = () => {
  window.__diet = { long: [], homeAt: null, homeHash: null };
  try {
    new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__diet.long.push([Math.round(e.startTime), Math.round(e.duration)]); }).observe({ type: "longtask", buffered: true });
  } catch (e) { /* longtask unsupported */ }
  const check = () => {
    if (window.__diet.homeAt) return;
    const r = document.getElementById("route");
    if (r && r.children.length && !/Loading GUIDON/.test(r.textContent || "") && location.hash === "#/home" && document.title.indexOf("Home") >= 0) {
      window.__diet.homeAt = performance.now();
    }
  };
  new MutationObserver(check).observe(document, { childList: true, subtree: true, characterData: true });
  document.addEventListener("readystatechange", check);
};

export function median(a) { const v = a.slice().sort((x, y) => x - y); const n = v.length; return n ? (n % 2 ? v[(n - 1) / 2] : (v[n / 2 - 1] + v[n / 2]) / 2) : NaN; }
export function quartiles(a) { const v = a.slice().sort((x, y) => x - y); const q = (p) => { const i = (v.length - 1) * p; const lo = Math.floor(i), hi = Math.ceil(i); return v[lo] + (v[hi] - v[lo]) * (i - lo); }; return { min: v[0], q1: q(0.25), med: q(0.5), q3: q(0.75), max: v[v.length - 1] }; }

/** System-wide CPU utilisation over `ms` (all logical cores), 0..100. */
export async function cpuUtil(ms = 400) {
  const snap = () => os.cpus().reduce((a, c) => { const t = c.times; a.idle += t.idle; a.total += t.user + t.nice + t.sys + t.idle + t.irq; return a; }, { idle: 0, total: 0 });
  const a = snap(); await new Promise((r) => setTimeout(r, ms)); const b = snap();
  const dt = b.total - a.total; return dt ? Math.round(100 * (1 - (b.idle - a.idle) / dt)) : 0;
}

/** Count of OTHER browser/test processes currently running (Windows). */
export function otherProcs() {
  try {
    const out = execSync('tasklist /FO CSV /NH', { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
    const rows = out.split(/\r?\n/).filter(Boolean).map((l) => l.split('","')[0].replace(/^"/, "").toLowerCase());
    const c = (re) => rows.filter((n) => re.test(n)).length;
    return { chrome: c(/^(chrome|chromium|headless_shell|chrome-headless-shell)\.exe$/), node: c(/^node\.exe$/), msedge: c(/^msedge/), cargo_rustc: c(/^(cargo|rustc|link)\.exe$/), gradle_java: c(/^java\.exe$/) };
  } catch (e) { return {}; }
}
