# Device test plan: the owner's Galaxy Z Fold5 and iPhone 17 Pro Max

What CI proves, and the short list of things only the real phones can prove.
Written 2026-12-19. Run it after every release you install.

## What CI already covers on every change

| Check | Where | Proves |
|---|---|---|
| All 48 screens on Fold5 cover + inner, iPhone 17 Pro Max, portrait + landscape | `npm run test:target-devices` (in `npm test` and `ci.yml`) | every screen draws, nothing scrolls sideways, no console errors; boot and per-screen timings in `artifacts/devices/` |
| iPhone 17 Pro Max in real WebKit | `npm run ios:verify` (ios.yml) | Safari engine layout, 44 px tap targets, 16 px inputs (no zoom on focus) |
| iPhone 17 Pro Max Simulator | ios.yml "Build + Simulator verify" | the iOS app shell launches and renders |
| Fold cover wordmark, Fold rail split | `test:responsive`, `test:fold-narrow-split` | the cover-screen and SM-F9xx rail rules |

Benchmarks are recorded at 2x CPU throttle on a CI runner. They are for spotting
a screen that got slower between releases, not a promise of phone timings.

## Galaxy Z Fold5 (Android, the APK)

Install: download `GUIDON-android.apk` from the latest release on the phone,
allow the install. Your data carries over an update when the APK is signed with
the same key as the one already installed.

Automated, with the phone on USB debugging and `adb devices` showing it:

```
npm run test:android          # boots the installed app's WebView, sweeps screens
npm run test:android:back     # Android back button behaviour
npm run test:android:links    # external links leave the app correctly
npm run netfloor:android      # a real Study Room round trip (needs the PC host too)
```

By hand (about 10 minutes):

1. Cover screen, portrait: open Home, Board Drill, Quiz, Settings. Nothing cut
   off at the right edge; the bottom dock shows all its labels.
2. Unfold while on Board Drill mid-card. The same card stays up, no reload.
3. Fold back to the cover screen. Still the same card.
4. Inner screen, landscape: the side rail is the compact 96 px one with icons.
5. Study Rooms: host a room, join it from another device on the same Wi-Fi.
6. Turn on airplane mode, close and reopen the app. Everything still opens.
7. Settings > Fingerprint lock: lock, background the app, reopen, unlock.
8. Rotate several times on Rapid Fire. The timer and score survive.

## iPhone 17 Pro Max (iOS, the Home Screen app)

Install: open the hosted page in **Safari** (not Chrome), tap Share, then
**Add to Home Screen**. Open GUIDON from the Home Screen icon from then on: it
is a separate app with its own storage, not the Safari tab.

By hand (about 10 minutes):

1. Portrait: nothing sits under the Dynamic Island or the home indicator; the
   top bar and bottom dock clear both.
2. Tap a text box on Forms and Search. The page must not zoom in.
3. Landscape: the side rail and content clear the camera cut-out on the left
   or right.
4. Board Drill swipe gestures: swipe a card both ways, then use the edge-swipe
   back gesture. Back goes back one screen, not out of the app.
5. Turn on airplane mode, force-quit GUIDON, reopen it. It opens and works.
6. Settings > Backup: make a backup and save it to Files. iOS may clear a Home
   Screen app's storage if it goes unused for weeks; a backup is the safety net.
7. Leave it for a day, reopen: progress is still there.

## Recording results

Note the release, the device, and anything that failed in the project thread.
A failure becomes a fix plus a new check in `test-target-devices.mjs` or
`verify-ios-webkit.mjs`, so CI catches it next time.
