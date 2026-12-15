---
paths:
  - "server/activity.ts"
  - "server/activity.test.ts"
  - "web/activityitem.ts"
  - "ios/Taskdesk/ActivityRow.swift"
  - "android/app/src/main/java/dev/taskdesk/mobile/Activities.kt"
  - "android/app/src/main/java/dev/taskdesk/mobile/ui/ActivityRow.kt"
---

`server/activity.ts`: activity rows, one quiet pill in the chat (`ChatEvent` kind `activity`: `act`, `text`, optional `ref` link to another task, `who`) for what changes a task without a message: split and Keep together (in both tasks), merge and Keep separate, a card the agent closed, account/model/place switches, schedule, reminder, archive, rename, and another task's agent acting on it (`byOf`: the tool calls carry `via`, the task whose agent asked, also in single-user mode). Web `ActivityRow` in `web/Chat.tsx`, iPhone `ActivityRow` in `ios/Taskdesk/ActivityRow.swift`, Android `ActivityRow` in `ui/ActivityRow.kt` (text by `Activities.kt`); tests `server/activity.test.ts`.

The row's item (`web/activityitem.ts`, pure, the chat's one item model like `web/noteitem.ts`): `activityItem(ev)` matches the English `text` against the server texts (`web/i18n/de/server.ts` through `serverPart` in `web/i18n/server.ts`) and gives `labelKey` + `labelVars` (+ `labelSubs` for parts that are server texts themselves, such as a switch's reason), the same for `who` as `whoKey` + `whoVars`, and an `icon` name by the `act` (`ACT_ICONS`; an unknown act: `clock`). A text the table does not know keeps its words. The server sets it in `addEvent`, `patchEvent` (when text or who change) and on read (`normalizeEvent`, `withCurrentActivity`); the apps only translate and draw, with a fallback by the old fields for an older server. The whole server table has German on the phones (`i18n-de-server.json`, `de-server.json`; equal to the web's, checked by `web/activityitem.test.ts`): a new server text needs no phone change. All three run `web/activityitem.cases.json`.

A title cut at its limit (rename, `set_title`, a reminder's or scheduled run's title, a WhatsApp task, an Inbox conversation's session, a brought-in session) uses `clip` of `web/imagerefs.ts`: never half an emoji, which Node writes as a lone `\ud83d` that the iPhone's JSON decoder refuses for the whole answer. Test in `server/activity.test.ts`.
