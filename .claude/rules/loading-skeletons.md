---
paths:
  - "web/skeletons.tsx"
  - "web/components/ui/skeleton.tsx"
  - "web/css/skeletons.css"
  - "web/lazypage.tsx"
  - "web/index.html"
  - "web/Issues.tsx"
  - "web/InboxPage.tsx"
  - "web/InboxCalendar.tsx"
  - "web/Chat.tsx"
  - "web/Usage.tsx"
  - "web/Load.tsx"
  - "web/SidePane.tsx"
  - "web/ModelPicker.tsx"
  - "ios/Taskdesk/Loading.swift"
  - "ios/Taskdesk/Issues.swift"
  - "ios/Taskdesk/TaskListView.swift"
  - "ios/Taskdesk/ChatCache.swift"
  - "ios/Taskdesk/UsageReport.swift"
  - "ios/Taskdesk/LoadView.swift"
  - "ios/Taskdesk/UsageView.swift"
  - "android/app/src/main/java/dev/taskdesk/mobile/ui/Loading.kt"
  - "android/app/src/main/java/dev/taskdesk/mobile/ui/TodosScreen.kt"
  - "android/app/src/main/java/dev/taskdesk/mobile/ui/TaskListScreen.kt"
  - "android/app/src/main/java/dev/taskdesk/mobile/ui/BotsScreen.kt"
  - "android/app/src/main/java/dev/taskdesk/mobile/ui/ChatScreen.kt"
  - "android/app/src/main/java/dev/taskdesk/mobile/ui/UsageReportScreen.kt"
  - "android/app/src/main/java/dev/taskdesk/mobile/ui/LoadScreen.kt"
  - "android/app/src/main/java/dev/taskdesk/mobile/ui/AccountSwitchScreen.kt"
  - "design/skeletons.json"
---

Loading skeletons must always mirror the exact interface that loads next across Web/Desktop, iOS/iPad and Android, and stay coupled to the real layout so future UI adjustments carry over automatically.

1. **Reuse real layout structure, never generic bars on structured screens:**
   - **Web:** every screen skeleton (`web/skeletons.tsx`) reuses the screen's real container and row CSS classes (`.is-simple`, `.is-row`, `.is-board`, `.ib-row`, `.srow`, `.msg-user`, `.aic-total`, `.aic-prov`, `.aic-days`, `.lverdict`, `.usum`, `.lchart`, `.sp-diff`, `.pcard`, `.set-row`) with `.td-skel`. Never paste bare `<SkeletonRows>` onto structured pages, and never add hand-rolled `.skeleton-rows`/`.skeleton-lines`/`.skel-line` CSS (lint `skeleton-legacy`).
   - **Settings & generic lists:** use `SetRowsSkeleton` / `<SkeletonRows variant="settings" leading="…" trailing="…" />` (Web), `SkeletonRows(count:leading:trailing:)` or `.skeletonPlaceholder()` (iOS `Loading.swift`), and `SkeletonRows(..., leading = …, trailing = …, divided = true)` (Android `Loading.kt`). Title bars are always wider than subtitle/meta bars.
   - **No fake counts or empty states before the first response:** counters (like To-dos `N open`) shimmer with `<Skeleton>` until data arrives.
2. **Keep future layout edits in sync:** whenever you change the columns, rows, cards, sections or responsive layout of a screen or row, update its co-located skeleton on Web, iOS and Android in the same PR, update `design/skeletons.json` when adding a new structured surface, and keep `web/skeletons.test.ts` green.
