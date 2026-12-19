/**
 * Release asset manifest for GUIDON: the ONE list of file names a GitHub
 * Release is supposed to carry, the plain-language "Downloads" section built
 * from whatever is really attached, and the verdict on whether a release is
 * complete enough to be marked Latest.
 *
 * WHY THIS EXISTS. The in-app #/share page (the landing page of the install
 * QR) links to
 *   https://github.com/<repo>/releases/latest/download/GUIDON-android.apk
 *   https://github.com/<repo>/releases/latest/download/GUIDON-windows-setup.exe
 * Those permalinks only work while the release GitHub calls "Latest" carries
 * files under exactly those VERSION-LESS names. That used to be a step the
 * owner remembered by hand. The automated pipeline never adopted it: v1.10.0
 * was published, became Latest with two versioned Windows files and nothing
 * else, and both install buttons in the shipped app went to a GitHub 404.
 * The release body also lost the Downloads table v1.9.0 had. Both are now
 * mechanical: the release workflows upload the aliases named here, and the
 * finalize job below refuses to mark a release Latest until they are
 * attached.
 *
 * The aliases are declared here AND read back out of src/index.html by
 * tools/lint-release-state.mjs, so a new download button in the app with no
 * matching upload fails lint instead of failing a Soldier.
 *
 * THE MAC FIXED-NAME FILE IS DIFFERENT ON PURPOSE (decision recorded
 * 2026-09-25, AUDIT-2026-09 item 17 / roadmap item L). release-apple.yml
 * uploads the same .dmg bytes a second time as GUIDON-macos-universal.dmg, but
 * that name is an OPTIONAL alias (OPTIONAL_ALIASES): it is never required, so
 * the Apple lane - which runs on its own clock on flaky hosted macOS runners -
 * can never hold a release out of Latest. The price is that GitHub's
 * /releases/latest/download/<name> permalink cannot fall back to anything when
 * the file is missing, so a bare in-app direct link to it could be a dead link
 * for any Latest release whose Mac build failed. The app therefore keeps its
 * Mac button on the releases list until the owner deliberately switches the
 * direct link on (MAC_DIRECT_LINK in src/index.html, documented in
 * docs/release-runbook.md); lint-release-state.mjs check (f) keeps the two
 * sides honest and proves the Mac lane still cannot decide Latest.
 *
 * Usage (from anywhere; no dependencies, no network):
 *   node tools/release-manifest.mjs names --version 1.12.1
 *       print every expected asset name, one per line
 *   node tools/release-manifest.mjs finalize --version 1.12.1 --tag v1.12.1 \
 *        --repo owner/name --release-json release.json --notes-out notes.md
 *       release.json is `gh release view <tag> --json assets,body` output.
 *       Writes the release body with the Downloads section refreshed and
 *       prints the verdict. Exit 0 = complete (safe to mark Latest),
 *       exit 3 = incomplete (notes still written; do NOT mark Latest),
 *       exit 1 = bad input.
 *
 * Everything the CLI does is exported so tools/test-release-pipeline.mjs can
 * drive the same code the workflows run.
 */
import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

/** The version-less names the app links to. Keep in step with #/share. */
export const ALIASES = {
  android: "GUIDON-android.apk",
  windows: "GUIDON-windows-setup.exe",
};

/**
 * Version-less names a release MAY carry but is never held back for. The Mac
 * disk image is built by release-apple.yml, a separate lane that must never be
 * able to keep a release from becoming Latest, so its fixed name is optional
 * here where ALIASES' names are required. See the header note.
 */
export const OPTIONAL_ALIASES = {
  macos: "GUIDON-macos-universal.dmg",
  // The Linux fork (2026-12-19): release-linux.yml, its own lane on its own
  // clock exactly like the Mac one, so optional for the same reason.
  linux: "GUIDON-linux-x86_64.AppImage",
};

/**
 * The last release that shipped with no Linux build at all. Linux files are
 * optional either way; this only keeps the Downloads section of releases
 * that predate the Linux fork from promising a Linux file they never had.
 */
export const LINUX_AFTER = "1.18.1";

/**
 * The last release that shipped WITHOUT the handheld's deck list
 * (GUIDON-X.Y.Z-esp32-lanes.json, ROADMAP "Later": MOS decks on the ESP32
 * handheld). v1.16.0 and every release before it are published, permanent and
 * lack that file; a rule that demanded it of them would fail
 * `lint-release-state.mjs --published`, and would refuse to mark Latest any of
 * them that is ever re-finalised. So the file is part of a release's expected
 * set only for versions NEWER than this one - required from the next release
 * onward, not mentioned for the ones already out. (A release that predates a
 * file simply is not expected to carry it; this is the same trick to use for
 * the next file that joins the set.)
 */
export const ESP32_LANES_AFTER = "1.16.0";

/** True when x.y.z `v` is strictly newer than `base`, compared number by
 *  number (so 1.16.10 is newer than 1.16.9, and 1.9.0 is older than 1.16.0). */
export function isNewerVersion(v, base) {
  const a = String(v).split(".").map(Number), b = String(base).split(".").map(Number);
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] > b[i];
  return false;
}

/**
 * Every asset a release is expected to carry.
 *   required: true  -> the release is not complete (never Latest) without it.
 *   required: false -> listed when attached, called out plainly when not.
 * Apple files are built by a separate workflow on its own clock and have
 * never yet been produced by a real run, so they must not be able to hold
 * the working Android and Windows download buttons hostage.
 * The handheld's deck list is required only from the release after
 * ESP32_LANES_AFTER (see there).
 */
export function expectedAssets(version) {
  const v = String(version || "").trim();
  if (!/^\d+\.\d+\.\d+$/.test(v)) throw new Error(`release-manifest: "${version}" is not an x.y.z version`);
  const lanes = isNewerVersion(v, ESP32_LANES_AFTER) ? [{ name: `GUIDON-${v}-esp32-lanes.json`, group: "esp32", required: true }] : [];
  return [
    { name: ALIASES.android, group: "android", alias: true, required: true },
    { name: `GUIDON-${v}-android.apk`, group: "android", required: true },
    { name: `GUIDON-${v}-android.aab`, group: "android", required: true },
    { name: ALIASES.windows, group: "windows", alias: true, required: true },
    { name: `GUIDON-${v}-windows-setup.exe`, group: "windows", required: true },
    { name: `GUIDON-${v}-windows.msi`, group: "windows", required: true },
    { name: `GUIDON-${v}-web-pwa.zip`, group: "web", required: true },
    { name: `GUIDON-${v}-standalone.html`, group: "web", required: true },
    { name: `GUIDON-${v}-esp32-flashcardos.bin`, group: "esp32", required: true },
    { name: `GUIDON-${v}-esp32-bootloader.bin`, group: "esp32", required: true },
    { name: `GUIDON-${v}-esp32-partitions.bin`, group: "esp32", required: true },
    { name: `GUIDON-${v}-esp32-cards.ndjson`, group: "esp32", required: true },
    { name: `GUIDON-${v}-esp32-categories.json`, group: "esp32", required: true },
    ...lanes,
    { name: `GUIDON-${v}-macos-universal.dmg`, group: "macos", required: false },
    { name: OPTIONAL_ALIASES.macos, group: "macos", alias: true, required: false },
    { name: `GUIDON-${v}-ios-simulator.zip`, group: "ios-simulator", required: false },
    ...(isNewerVersion(v, LINUX_AFTER) ? [
      { name: `GUIDON-${v}-linux-x86_64.AppImage`, group: "linux", required: false },
      { name: OPTIONAL_ALIASES.linux, group: "linux", alias: true, required: false },
      { name: `GUIDON-${v}-linux-amd64.deb`, group: "linux", required: false },
      { name: `GUIDON-${v}-linux-x86_64.rpm`, group: "linux", required: false },
    ] : []),
  ];
}

/** complete === every required name (aliases included) is attached. */
export function verdict(version, presentNames) {
  const v = String(version || "").trim();
  const present = new Set(presentNames || []);
  const expected = expectedAssets(version);
  const missingRequired = expected.filter((a) => a.required && !present.has(a.name)).map((a) => a.name);
  const missingOptional = expected.filter((a) => !a.required && !present.has(a.name)).map((a) => a.name);
  // Only the aliases a release cannot be Latest without. The optional Mac
  // name is reported separately (macAliasGap) so it can never look like a
  // reason to hold a release back.
  const missingAliases = expected.filter((a) => a.alias && a.required && !present.has(a.name)).map((a) => a.name);
  // The Mac build is attached under its versioned name but not under the
  // fixed name: the Apple lane stopped part-way, and a direct link to the
  // fixed name would be dead. Never affects `complete`.
  const macAliasGap = present.has(`GUIDON-${v}-macos-universal.dmg`) && !present.has(OPTIONAL_ALIASES.macos);
  return { complete: missingRequired.length === 0, missingRequired, missingOptional, missingAliases, macAliasGap };
}

export const DOWNLOADS_START = "<!-- guidon-downloads:start -->";
export const DOWNLOADS_END = "<!-- guidon-downloads:end -->";

/**
 * The "Downloads" section of the release page. This is read by Soldiers who
 * followed a link looking for an installer, not by developers - so it is
 * plain language, names the device first, and never lists a file that is
 * not really attached (a row is a promise that the link works).
 */
export function renderDownloads({ version, tag, repo, present }) {
  const have = new Set(present || []);
  const url = (name) => `https://github.com/${repo}/releases/download/${tag}/${name}`;
  const link = (name) => `[${name}](${url(name)})`;
  const v = version;
  // The hosted copy GitHub Pages serves for this same repository - the
  // iPhone/iPad install path, and the fallback for anything with a browser.
  const [owner, name] = String(repo).split("/");
  const hosted = `https://${owner.toLowerCase()}.github.io/${name}/`;
  const rows = [];
  const missing = [];

  if (have.has(`GUIDON-${v}-android.apk`)) {
    rows.push(["Android phone or tablet", link(`GUIDON-${v}-android.apk`), "Open it on the phone and allow the install when asked. Your phone will warn that it did not come from the Play Store - that is expected."]);
  } else missing.push("Android");

  if (have.has(`GUIDON-${v}-windows-setup.exe`)) {
    rows.push(["Windows computer", link(`GUIDON-${v}-windows-setup.exe`), "Run it and follow the prompts. It updates an older GUIDON in place and keeps your study progress."]);
  } else missing.push("Windows");
  if (have.has(`GUIDON-${v}-windows.msi`)) {
    rows.push(["Windows, managed computers", link(`GUIDON-${v}-windows.msi`), "The same app as above, in the installer format some unit IT shops ask for."]);
  }

  rows.push(["iPhone or iPad", `[Open GUIDON in Safari](${hosted})`, "Nothing to download. Open the link in Safari, tap Share, then Add to Home Screen."]);

  const hasMac = have.has(`GUIDON-${v}-macos-universal.dmg`);
  const hasLinux = have.has(`GUIDON-${v}-linux-x86_64.AppImage`);
  if (hasMac) {
    rows.push(["Mac", link(`GUIDON-${v}-macos-universal.dmg`), "Open it and drag GUIDON into Applications. Your Mac may ask you to confirm before it opens an app that did not come from the App Store."]);
  }
  if (hasLinux) {
    rows.push(["Linux computer", link(`GUIDON-${v}-linux-x86_64.AppImage`), "Works on almost any Linux. Save it, mark it as allowed to run (right-click, Properties, Permissions, or chmod +x in a terminal), then double-click it."]);
    if (have.has(`GUIDON-${v}-linux-amd64.deb`)) {
      rows.push(["Ubuntu, Debian, Mint", link(`GUIDON-${v}-linux-amd64.deb`), "The same app as a package that installs into your app menu and updates in place. Open it with your software installer."]);
    }
    if (have.has(`GUIDON-${v}-linux-x86_64.rpm`)) {
      rows.push(["Fedora, openSUSE", link(`GUIDON-${v}-linux-x86_64.rpm`), "The same app as a package for RPM-based systems. Open it with your software installer."]);
    }
  }
  if (!hasMac && !hasLinux) {
    rows.push(["Mac or Linux", `[Open GUIDON in your browser](${hosted})`, "There is no separate download for these yet. The link works fully in any browser."]);
  } else if (!hasMac) {
    rows.push(["Mac", `[Open GUIDON in your browser](${hosted})`, "There is no separate Mac download in this release. The link works fully in any browser."]);
  } else if (!hasLinux) {
    rows.push(["Linux", `[Open GUIDON in your browser](${hosted})`, "There is no separate Linux download in this release. The link works fully in any browser."]);
  }

  if (have.has(`GUIDON-${v}-standalone.html`)) {
    rows.push(["Any computer, no install", link(`GUIDON-${v}-standalone.html`), "One file. Save it, double-click it, and GUIDON opens in your browser with no internet needed."]);
  }
  if (have.has(`GUIDON-${v}-web-pwa.zip`)) {
    rows.push(["Host it yourself", link(`GUIDON-${v}-web-pwa.zip`), "The full web app as a folder, for anyone who wants to put GUIDON on their own web space."]);
  }
  const espNames = expectedAssets(v).filter((a) => a.group === "esp32").map((a) => a.name);
  if (espNames.every((n) => have.has(n))) {
    const hasDecks = espNames.some((n) => /-esp32-lanes\.json$/.test(n));
    rows.push(["GUIDON flashcard handheld", espNames.map(link).join("<br>"), "For the small flashcard device only. The three .bin files go on the device; " + (hasDecks ? "the card files, including the deck list, go on its memory card." : "the card files go on its memory card.")]);
  }
  if (have.has(`GUIDON-${v}-android.aab`)) {
    rows.push(["App store upload (not for phones)", link(`GUIDON-${v}-android.aab`), "Store upload package. It will not install on a phone - use the Android file at the top instead."]);
  }

  const out = [DOWNLOADS_START, "## Downloads", "", "Pick the row that matches your device. Everything here works with no internet once it is installed.", "", "| Your device | Get this | What to do |", "|---|---|---|"];
  for (const r of rows) out.push(`| ${r[0]} | ${r[1]} | ${r[2]} |`);
  if (missing.length) {
    out.push("", `**Not attached yet: ${missing.join(" and ")}.** ${missing.length > 1 ? "Those files are" : "That file is"} still being added to this release. Until then the install button inside GUIDON keeps giving you the previous version, which is safe to use.`);
  }
  out.push("", "Already have GUIDON? Installing a newer version over the top keeps your progress.", DOWNLOADS_END);
  return out.join("\n");
}

/** Replace an earlier generated section, or put a fresh one at the top. */
export function mergeBody(existingBody, downloadsSection) {
  const body = String(existingBody || "").replace(/\r\n/g, "\n");
  const s = body.indexOf(DOWNLOADS_START);
  const e = body.indexOf(DOWNLOADS_END);
  if (s !== -1 && e !== -1 && e > s) {
    return (body.slice(0, s) + downloadsSection + body.slice(e + DOWNLOADS_END.length)).trim() + "\n";
  }
  return (downloadsSection + (body.trim() ? "\n\n" + body.trim() : "")).trim() + "\n";
}

/* --------------------------------------------------------------------- */
const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const argOf = (flag) => { const i = process.argv.indexOf(flag); return i > 0 && process.argv[i + 1] ? process.argv[i + 1] : null; };
  const cmd = process.argv[2];
  try {
    if (cmd === "names") {
      for (const a of expectedAssets(argOf("--version"))) console.log(a.name);
      process.exit(0);
    }
    if (cmd === "finalize") {
      const version = argOf("--version"), tag = argOf("--tag"), repo = argOf("--repo");
      const relPath = argOf("--release-json"), notesOut = argOf("--notes-out");
      if (!version || !tag || !repo || !relPath || !notesOut) throw new Error("finalize needs --version --tag --repo --release-json --notes-out");
      if (tag !== "v" + version) throw new Error(`tag ${tag} does not match version ${version}`);
      const rel = JSON.parse(await readFile(relPath, "utf-8"));
      const present = (rel.assets || []).map((a) => a.name);
      const v = verdict(version, present);
      await writeFile(notesOut, mergeBody(rel.body, renderDownloads({ version, tag, repo, present })), "utf-8");
      console.log(`release-manifest: ${tag} has ${present.length} attached file(s)`);
      if (v.missingOptional.length) console.log("  not attached (does not block): " + v.missingOptional.join(", "));
      if (v.macAliasGap) console.log(`  NOTE - the Mac build is attached as GUIDON-${version}-macos-universal.dmg but not as ${OPTIONAL_ALIASES.macos}; an in-app direct Mac link would be dead until the Apple lane is re-run (does not block Latest)`);
      if (v.complete) { console.log("  COMPLETE - every required file and both in-app download names are attached"); process.exit(0); }
      console.log("  INCOMPLETE - missing: " + v.missingRequired.join(", "));
      process.exit(3);
    }
    throw new Error("usage: release-manifest.mjs names|finalize ...");
  } catch (e) {
    console.error("release-manifest: " + (e && e.message ? e.message : e));
    process.exit(1);
  }
}
