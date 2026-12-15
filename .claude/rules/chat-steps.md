---
paths:
  - "web/toolitem.ts"
  - "web/toolitem.test.ts"
  - "web/toolgroup.ts"
  - "web/toolgroup.test.ts"
  - "web/toolgroup.cases.json"
  - "web/toolargs.cases.json"
  - "web/ToolSteps.tsx"
  - "web/css/tool-steps.css"
  - "web/i18n/de/tools.ts"
  - "server/toolitem.test.ts"
  - "ios/Taskdesk/ToolSteps.swift"
  - "ios/TaskdeskTests/ToolStepsTests.swift"
  - "android/app/src/main/java/dev/taskdesk/mobile/ToolGroups.kt"
  - "android/app/src/main/java/dev/taskdesk/mobile/ui/ToolSteps.kt"
  - "android/app/src/test/java/dev/taskdesk/mobile/ToolGroupsTest.kt"
  - "web/turnfold.ts"
  - "web/turnfold.test.ts"
  - "web/turnfold.cases.json"
  - "web/chatitems.ts"
  - "ios/Taskdesk/TurnFold.swift"
  - "ios/TaskdeskTests/TurnFoldTests.swift"
  - "android/app/src/main/java/dev/taskdesk/mobile/TurnFold.kt"
  - "android/app/src/test/java/dev/taskdesk/mobile/TurnFoldTest.kt"
---

The agent's steps in the chat (one item model for every engine).

- `web/toolitem.ts` (pure, shared by server and web): `toolItem(ev)` gives every tool event `act` (command, read, edit, search, web, browser, computer, agent, skill, plan, tool), `label` (English), `labelKey` + `labelVars` (+ `labelSub` for `{sub}`) so each client translates it, `icon` (a name, each client maps it) and `source` (`{name}` of the integration: "Linear", "Computer", "Taskdesk"). Never throws, never JSON on a label; typing tools never show the typed text (passwords). Shell commands are unwrapped (`bash -lc`, `cd x &&`, `sudo`, env, `set -e`), paths tildified, labels cut at `LABEL_MAX` without splitting an emoji. Every label key is in `TOOL_LABEL_KEYS`, and `web/toolitem.test.ts` checks German for each on web, iOS and Android.
- Server: `addEvent` sets the fields, `patchEvent` relabels when name/input/file change, `normalizeEvent` gives every tool event the item of the current rules at read time (old events without one, and a stored label from older rules; worked out once per event object, a WeakMap; the stored file stays as it was). `server/mobile.ts` `slimEvents` sends the phones the item model plus `kv` (the opened step's lines `{k, v, d, label}`, max 30, each value 240), `cmd`, `result` (1500) and `running`. The runner's and Antigravity's JSON summary fallbacks use the label too.
- Opened step (`toolArgs`): never JSON. Plain values on the key's line, a list of plain values joined, objects and other lists as a heading line with their parts indented (depth `d`, to `ARG_DEPTH_MAX`, then "…"; at most `ARG_ROWS_MAX` lines, then "…"), empty values (`null`, `""`, `[]`, `{}`, `observe: {}`) left out. A step list (`[{tool, args}]`, cua_mac's run_steps) gives one line per step with that step's own `label` (the same rules by the parent's tool family; a typing sub-step may say what it typed, `Typed “{text}”`, since the opened step shows its arguments anyway; the closed line never). A click known only by a `uid`/`ref` reads "Clicked in the page"; the uid shows only opened. Each client turns rows into lines with `argLine`/`rowLine` and runs `web/toolargs.cases.json`.
- Group line (`web/toolgroup.ts`): the two kinds with the most steps (ties by `KIND_ORDER`), then "and N more"; integrations read "Used <name>"; one step shows that step; a live group shows the newest step's label, shimmering. iOS `ToolSteps.swift` and Android `ToolGroups.kt` port it; all three run `web/toolgroup.cases.json` (change them together).
- Clients: web `web/ToolSteps.tsx` (`ToolGroup`, `ToolRow`, `StepDetail`: key/value args, then `$ command`, then the output; Copy gives the input as JSON), iOS `ToolSteps.swift` (`ToolGroup` in `TaskDetailView`), Android `ui/ToolSteps.kt` (runs of tool and command rows collapse in `ChatScreen` through `ToolGroups.runs`/`collapse`).
- Fold of finished turns, the person's "Steps in the chat" (`web/turnfold.ts`, pure): `fold` (Fold finished turns), `all` (Show all steps), `hide` (Hide steps, the quietest: a finished turn shows only the person's messages, its final answer (none when a Stop ends it), the last agent text before each card and the cards, plus errors and activity rows such as "You stopped the agent", never the compaction line; a running turn its texts as they come, never a step or compaction line; the live Working line stays). Saved per person as `settings.chatSteps` (null: the default, `chatStepsMode`: Hide steps when `features.developer` is false, else Fold; an explicit choice wins); the web sets it in Settings › Chats › In the chat and ⌘K (the phones the same page) (`chat-steps-<id>`), the phones with `POST /api/settings/chat-steps {mode}` (mobile.ts allows it) and read `chatSteps` (in effect) and `chatStepsSet` from `/api/me`. A turn starts at a person's message (not a queued one, not a card question, not the orchestrator's); its tool groups, commands, orchestrator notes, status lines, the "Stopped" row and the agent's texts on the way fold into one line "Worked for 2m 3s" / "Stopped after 1m" (no times: "Worked"), placed where its first row was; texts that stay: the final answer (the turn's last agent text unless a Stop comes after it) and the last agent text before each card, where the agent answers what the person asked (docs/cards.md; folding it hid those answers) (Hide steps keeps the last text before a Stop: it has no fold line to open). "Sent now: the current step was stopped" folds but is no Stop. The time is the agent's work (`workTime`): from the message (or the end of the turn before, when the message came while that one ran) to its last step, text or card; activity rows (reminders, renames, replies hours later), status lines and commands the person ran from a card do not count, and a question on a card starts the clock again (the wait before it does not count). A turn whose only steps are the person's commands does not fold. Cards, errors, compaction rows (not in Hide steps) and messages stay. A turn that runs never folds (`live` + `liveSince` = `task.turnStartedAt`; without it the last turn runs). A turn without a step or stop does not fold. The setup session always shows all. Web `foldItems` in `web/chatitems.ts` (`TurnFold` in `Chat.tsx`), iOS `TurnFold.swift` (`ChatRow.turn`, folded in `ChatModel.compute`, `TurnFoldLine`), Android `TurnFold.kt` (`TurnFold.shown` in `ChatScreen`, `TurnFoldLine` in `ui/ToolSteps.kt`); all three run `web/turnfold.cases.json` (change them together).
