#!/usr/bin/env bash
# Linux desktop self-test (the Linux fork, 2026-12-19): the R11 gate that
# desktop.yml's bundle-windows job runs in PowerShell, for a Linux build.
#
#   bash tools/linux-selftest.sh <guidon binary or .AppImage> <report.json> <min routes>
#
# Launches the app once with GUIDON_SELFTEST_OUT set (src-tauri/src/selftest.rs:
# the page reports {routes, themes, windows, fork, ...} and the process exits),
# under a virtual display when there is no real one, then gates the report the
# same way the Windows job does: routes >= <min routes>, exactly 30 themes,
# exactly one window labelled "main", fork "tauri".
#
# Exit 0 = gate passed. Exit 1 = the app failed, reported nothing, or the
# report failed the gate. Exit 2 = a precondition is missing.
set -uo pipefail

BIN="${1:-}"; OUT="${2:-}"; MIN="${3:-35}"
if [ -z "$BIN" ] || [ -z "$OUT" ]; then
  echo "usage: linux-selftest.sh <binary|AppImage> <report.json> [min routes]" >&2
  exit 2
fi
if [ ! -x "$BIN" ]; then echo "linux-selftest: $BIN is missing or not executable" >&2; exit 2; fi
command -v node >/dev/null 2>&1 || { echo "linux-selftest: node is needed to read the report" >&2; exit 2; }

mkdir -p "$(dirname "$OUT")"
rm -f "$OUT"
OUT_ABS="$(cd "$(dirname "$OUT")" && pwd)/$(basename "$OUT")"

# A throwaway profile, so a self-test never opens anyone's real study data
# (the Linux counterpart of WEBVIEW2_USER_DATA_FOLDER in desktop-smoke.ps1).
SANDBOX="$(mktemp -d "${RUNNER_TEMP:-/tmp}/guidon-selftest.XXXXXX")"
trap 'rm -rf "$SANDBOX"' EXIT
export HOME="$SANDBOX/home" XDG_DATA_HOME="$SANDBOX/data" XDG_CONFIG_HOME="$SANDBOX/config" XDG_CACHE_HOME="$SANDBOX/cache"
mkdir -p "$HOME" "$XDG_DATA_HOME" "$XDG_CONFIG_HOME" "$XDG_CACHE_HOME"

export GUIDON_SELFTEST_OUT="$OUT_ABS"
export GUIDON_SELFTEST_EXPECT_ROUTES="$MIN"
# Hosted runners have no GPU: WebKitGTK's GPU compositor can leave a blank,
# never-loading page there. Software rendering is slower but always works.
export WEBKIT_DISABLE_COMPOSITING_MODE=1 WEBKIT_DISABLE_DMABUF_RENDERER=1 LIBGL_ALWAYS_SOFTWARE=1
# An AppImage on a runner without FUSE: unpack and run instead of mounting.
export APPIMAGE_EXTRACT_AND_RUN=1

run() { timeout 120 "$BIN"; }
if [ -z "${DISPLAY:-}" ] && [ -z "${WAYLAND_DISPLAY:-}" ]; then
  command -v xvfb-run >/dev/null 2>&1 || { echo "linux-selftest: no display and no xvfb-run" >&2; exit 2; }
  xvfb-run -a -s "-screen 0 1280x900x24" timeout 120 "$BIN"
  CODE=$?
else
  run
  CODE=$?
fi

[ -f "$OUT_ABS" ] && cat "$OUT_ABS" && echo
if [ "$CODE" -ne 0 ]; then echo "self-test exit $CODE"; exit 1; fi
[ -s "$OUT_ABS" ] || { echo "self-test wrote no report"; exit 1; }

node -e '
  const r = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"));
  const min = Number(process.argv[2]);
  const bad = [];
  if (!(r.routes >= min)) bad.push(`routes ${r.routes} < ${min}`);
  if (r.themes !== 30) bad.push(`themes ${r.themes} != 30`);
  const w = Array.isArray(r.windows) ? r.windows : [];
  if (w.length !== 1 || w[0] !== "main") bad.push(`windows [${w.join(",")}]`);
  if (r.fork !== "tauri") bad.push(`fork ${r.fork}`);
  if (bad.length) { console.log("self-test gate: " + bad.join("; ")); process.exit(1); }
  console.log(`self-test gate ok: routes ${r.routes}, themes ${r.themes}, windows [${w.join(",")}], hash "${r.hash}"`);
' "$OUT_ABS" "$MIN"
