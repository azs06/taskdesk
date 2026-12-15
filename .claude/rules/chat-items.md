---
paths:
  - "shared/contracts/**"
  - "scripts/gen-contracts.ts"
  - "shared/items/chatitem.ts"
  - "shared/items/chatitem.test.ts"
  - "ios/Taskdesk/Gen/**"
  - "android/app/src/main/java/dev/taskdesk/mobile/gen/**"
---

# Chat items: one typed contract for every chat row

- **The contract** is `shared/contracts/chatitem.schema.json` (JSON Schema, the subset `scripts/gen-contracts.ts` reads). One union `ChatItem` by `type`; every item has `id`, `type`, `at`, `status` and the label fields (`labelKey`, `vars`, `subs`, `icon`, `act`). Change the schema, then run `node scripts/gen-contracts.ts`: it writes `shared/contracts/chatitem.gen.ts`, `ios/Taskdesk/Gen/ChatItem.swift` and `android/.../mobile/gen/ChatItem.kt`. Never edit those by hand; `shared/contracts/contracts.test.ts` fails when they are stale (or run `node scripts/gen-contracts.ts --check`).
- **Readers are lenient.** An unknown `type` reads as `UnknownItem` / `.unknown` and the app skips it; an unknown enum value reads as `UNKNOWN` (required) or missing (optional); a broken field reads as its default. A new item type or value never breaks an older app. Shared cases for all three: `shared/contracts/chatitem.cases.json`.
- **One converter.** `toItem(event)` in `shared/items/chatitem.ts` turns every stored `ChatEvent` kind (server/store.ts, also old shapes and the phone's slim events) into an item. Pure, never throws, null for a kind no app shows. A new event kind or field: add it there and a case in `chatitem.test.ts` (a test fails when a stored kind has no case; a fuzz run checks every item against the schema).
- **Dual-write on the wire, not on disk.** The server adds `item` next to the older fields when it serves an event: `GET /api/tasks/:id/events` (all forms), the phone's `slimEvents` (outputs cut to the phone's size) and the live `event` messages (server/index.ts). Stored events stay as they are. A served `status: running` means "no result yet": the apps still show a step of a turn that is over as stopped.
- **What the engines say** goes on the stored event where it is made (runner.ts, antigravity.ts): a tool's `status` and `exitCode` (Claude's tool result, Codex's item status and exit code, ACP's tool status), an agent text's `phase` (Claude: `commentary` when a tool call follows, `final_answer` at a good end of the turn; Codex says none), a message's `origin` (a scheduled run: `automation` with its job).
- **Who reads it.** The web reads `item` when present (ToolSteps: failed and running) and falls back to the older fields; iOS and Android decode it and do not use it yet.
- **Removing the older fields** happens only when no phone still needs them: no phone seen in the last 30 days (Settings › Versions, `seen-devices.json`, from `GET /api/track`) runs a build below the first one that reads `item` (track it as an issue). Until then every served event keeps both.
