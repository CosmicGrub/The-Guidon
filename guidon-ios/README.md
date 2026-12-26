# GUIDON for iPhone, in Swift

A native iPhone app written from scratch in Swift and SwiftUI. It is separate
from the web app: it has its own folder, its own bundle id
(`app.guidon.native`) and its own workflow (`.github/workflows/ios-native.yml`),
and it installs beside the Home Screen app without touching it. The web app's
existing iPhone wrapper stays in `guidon-app/ios/`.

## Layout

```
Packages/GuidonCore/   study engine: schedule, quizzes, boards, scoring, forms,
                       rooms, search, progress. No UI, so it is tested on Linux.
GuidonNative/          the SwiftUI app
GuidonNativeUITests/   drives the real app on a Simulator and keeps screenshots
tools/                 content export, checks against the web app, test rooms
```

- **Content has one source.** `tools/export-content.mjs` reads the same
  assembled bank the web app ships and writes
  `content.json`; `tools/export-reference.mjs` writes the forms, tables, pages
  and publications. Both go to `GuidonNative/Resources/Generated/`, which is
  never committed.
- **The study schedule is held to the web app's.**
  `tools/export-schedule-vectors.mjs` runs the web app's own `schedule()` and
  records the results; the Swift tests replay them. CI runs it with `--check`,
  so a change to the web schedule fails here until it is ported.
- **So is the arithmetic.** `tools/export-tool-vectors.mjs` does the same for
  the fitness and promotion calculators.
- **Progress** is one JSON file in the app's own storage. It can be started
  from a web or Android backup (`guidon.backup/v1`). Merging keeps the more
  recent review of each card.

## Build

```bash
node tools/export-content.mjs                    # always first
node tools/export-reference.mjs
swift test --package-path Packages/GuidonCore    # macOS or Linux
open GuidonNative.xcodeproj                      # needs a Mac with Xcode 26
```

Without a Mac, push to a `claude/native-iphone` branch or open a pull request
and take `GUIDON-iOS-unsigned` from the workflow run.

## Install on an iPhone from Windows

The file is unsigned on purpose: this repository holds no Apple certificate.
Sideloadly signs it with the installer's own Apple ID. A free Apple ID allows
three such apps at a time, each for seven days before it must be refreshed.

## Study Rooms

The app joins a room that GUIDON on a computer hosts; it can't host one.
`RoomSeat` in GuidonCore holds the rules and is tested against messages
recorded from the web app's own host (`tools/export-room-vectors.mjs`).
The UI tests join real rooms opened by `tools/host-test-rooms.mjs`, one plain
and one secure. A secure link is only opened when the host's key matches the
one in the link. A plain link is only opened on a local address.

## Not built yet

Still only in the web app: hosting a Study Room and opening what a host
shares, Team Training, the Board Simulator, the PT planner and log, the
readiness page and calendar, unit decks and scenario authoring.
