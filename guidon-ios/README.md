# GUIDON for iPhone, in Swift

A native iPhone app written from scratch in Swift and SwiftUI. It is separate
from the web app: it has its own folder, its own bundle id
(`app.guidon.native`) and its own workflow (`.github/workflows/ios-native.yml`),
and it installs beside the Home Screen app without touching it. The web app's
existing iPhone wrapper stays in `guidon-app/ios/`.

## Layout

```
Packages/GuidonCore/   study engine: schedule, drill queue, scenarios, search,
                       progress, backup import. No UI, so it is tested on Linux.
GuidonNative/          the SwiftUI app
GuidonNativeUITests/   drives the real app on a Simulator and keeps screenshots
tools/                 content export and the schedule check
```

- **Content has one source.** `tools/export-content.mjs` reads the same
  assembled bank the web app ships and writes
  `GuidonNative/Resources/Generated/content.json`. That file is never committed.
- **The study schedule is held to the web app's.**
  `tools/export-schedule-vectors.mjs` runs the web app's own `schedule()` and
  records the results; the Swift tests replay them. CI runs it with `--check`,
  so a change to the web schedule fails here until it is ported.
- **Progress** is one JSON file in the app's own storage. It can be started
  from a web or Android backup (`guidon.backup/v1`). Merging keeps the more
  recent review of each card.

## Build

```bash
node tools/export-content.mjs                    # always first
swift test --package-path Packages/GuidonCore    # macOS or Linux
open GuidonNative.xcodeproj                      # needs a Mac with Xcode 26
```

Without a Mac, push to a `claude/native-iphone` branch or open a pull request
and take `GUIDON-iOS-unsigned` from the workflow run.

## Install on an iPhone from Windows

The file is unsigned on purpose: this repository holds no Apple certificate.
Sideloadly signs it with the installer's own Apple ID. A free Apple ID allows
three such apps at a time, each for seven days before it must be refreshed.

## Not built yet

The web app has 48 screens. This version covers Board Drill, scenarios,
lessons, doctrine, creeds, terms, reminders and the board countdown. Still only
in the web app: Quiz, Rapid Fire, Mock Board, Study Rooms, forms and
counseling, fitness and PRT, career, money and transition tools, the
publication library, unit decks and scenario authoring.
