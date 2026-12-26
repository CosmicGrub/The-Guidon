#!/usr/bin/env bash
# CI helper: the apt-backed setup the Playwright test jobs need, made patient and bounded.
#
#   bash tools/ci-browser-setup.sh fonts     JetBrains Mono (the app's first-choice --font-mono; see ci.yml)
#   bash tools/ci-browser-setup.sh browser   Chromium's system libraries, then Chromium itself
#
# WHY THIS EXISTS. On 2026-11-02 one test chunk of one pull request sat in
# `playwright install --with-deps chromium` for 13 minutes: the runner's package
# mirror was serving 19 MB at about 24 kB/s, the job's 15-minute budget ran out,
# and the whole run went red although nothing in the code was wrong. A slow
# mirror is not a test failure. So:
#   * apt gives up on a stalled connection after 20 s, retries a failed one, and
#     waits for the dpkg lock instead of dying on it;
#   * a failed attempt's leftover apt-get is ended before the next try, so the
#     next one is not stuck behind its lock (see clear_stuck_apt);
#   * every attempt is bounded (4 minutes) and there are three of them, so a
#     second try can land on a faster connection instead of waiting out the first;
#   * the fonts are a rendering nicety (see ci.yml), so they stay soft-fail but
#     can no longer eat the budget either.
# What this does NOT do: it cannot make a mirror fast. Three slow attempts of
# 4 minutes still use 12 of the job's 15 minutes and the job fails, now with a
# clear "re-run the job" message instead of a bare cancellation. apt resumes a
# partly downloaded package, so each attempt starts where the last one stopped.
# Seen for real on 2026-12-23, a dozen jobs in one day: 5.6 MB took minutes, and
# the killed attempt's apt-get kept the dpkg lock, so attempts 2 and 3 only ever
# waited for it. The runner image already had every library Chromium needs; the
# download was fonts for other scripts and small Pango updates. So after a
# failed attempt Chromium is installed and started: if it starts, the job goes
# on with a warning. If it does not, a library really is missing and we retry.
set -uo pipefail

mode="${1:-}"

# Starts the installed Chromium and draws one page; false if a library is missing.
chromium_starts() {
  npx playwright install chromium && timeout --kill-after=5 60 node --input-type=module -e '
    import { chromium } from "playwright";
    const b = await chromium.launch();
    const p = await b.newPage();
    await p.setContent("<p id=t>GUIDON</p>");
    const w = await p.evaluate(() => document.getElementById("t").getBoundingClientRect().height);
    await b.close();
    process.exit(w > 0 ? 0 : 1);'
}

patient_apt() {
  printf '%s\n' \
    'Acquire::Retries "5";' \
    'Acquire::http::Timeout "20";' \
    'Acquire::https::Timeout "20";' \
    'DPkg::Lock::Timeout "180";' \
    | sudo tee /etc/apt/apt.conf.d/80-guidon-ci >/dev/null
}

# `timeout` stops waiting once npx is gone, but the root apt-get below it can live on and keep the dpkg lock. On
# 2026-12-23 one did: attempts 2 and 3 spent their whole 4 minutes waiting for the first attempt's stalled download.
# The runner is a throwaway machine that this job has to itself, so end the leftover and repair a half-done install.
clear_stuck_apt() {
  sudo pkill -TERM -x apt-get && sleep 3
  sudo pkill -KILL -x apt-get
  sudo timeout --kill-after=15 60 dpkg --configure -a
  return 0
}

case "$mode" in
  fonts)
    patient_apt
    if sudo timeout --kill-after=15 240 apt-get update -qq \
       && sudo timeout --kill-after=15 240 apt-get install -y -qq fonts-jetbrains-mono; then
      echo "fonts-jetbrains-mono installed"
    else
      echo "::warning::fonts-jetbrains-mono unavailable on this runner image (or the mirror was too slow) - mono-font-width CI/local mismatches may persist"
    fi
    ;;
  browser)
    patient_apt
    ok=0
    for attempt in 1 2 3; do
      if timeout --kill-after=15 240 npx playwright install-deps chromium; then ok=1; break; fi
      echo "::warning::browser system libraries: attempt ${attempt} of 3 failed or took over 4 minutes (a slow package mirror?)"
      if chromium_starts; then
        echo "::warning::Chromium starts with the libraries already on this runner - going on without the extra packages"
        exit 0
      fi
      clear_stuck_apt
      sleep 5
    done
    if [ "$ok" != 1 ]; then
      echo "::error::could not install the browser's system libraries after 3 attempts (the package mirror looks slow or down - re-run the job)"
      exit 1
    fi
    npx playwright install chromium
    ;;
  *)
    echo "usage: bash tools/ci-browser-setup.sh fonts|browser" >&2
    exit 2
    ;;
esac
