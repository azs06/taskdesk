---
paths:
  - "server/people.ts"
  - "server/identity.ts"
  - "server/authz.ts"
  - "server/runas.ts"
  - "server/tasktmp.ts"
  - "deploy/taskdesk-as"
  - "server/kit.ts"
  - "server/tokenstore.ts"
  - "server/migrate.ts"
  - "server/avatars.ts"
---

Multiplayer (a shared server with `people.json`): `server/people.ts` (the people, their Tailscale logins and `td-*` Linux users), `identity.ts` (who sent a request), `authz.ts` (who may do what to a task), `runas.ts` (runs a person's agents as their Linux user through the root wrapper `taskdesk-as`), `kit.ts` (a person's own taskdesk, run as them), `tokenstore.ts` (account tokens and provider keys as service-only files), `migrate.ts` (single-user data to multiplayer at startup).

A task's /tmp (issue #1141): every unit of a task (its turns, its `-ctl` rewind unit, Codex operations, the task's terminals) runs with `--tmp task-<id>` (`tmpKeyForTask`, `tmpKeyOfUnit` in `runas.ts`), and the wrapper binds `/var/lib/taskdesk-tmp/<person>/<key>/{tmp,var-tmp}` as `/tmp` and `/var/tmp` instead of `PrivateTmp=yes`: files an agent leaves in /tmp are there in the next turn. Root owns everything down to the key (0700), only the two leaves are the person's, so nobody can list another person's or reach another task's, and a person cannot put a link where systemd binds from. Units without a task (`td-run-*`, `td-up-*`, …), an older wrapper (`wrapperHasTaskTmp`), or a folder that cannot be made keep a fresh private /tmp; people with general sudo (no sandbox) use the system's /tmp. The folders go with the task: `tmp-purge` when it is deleted (`routes/tasks.ts`), `tmp-sweep` every 6 h (`tasktmp.ts`) for archived and vanished tasks (not used for a day, no running unit). `install-server.sh` adds the path to the service's `ReadWritePaths` (the wrapper runs in its mount namespace). Tests: `runas.test.ts` (task /tmp), `tasktmp.test.ts`.

See also (notes that name the same files; read them before you change shared rules): `incognito`, `taskdesk-network-mesh`, `bots`.

`server/kit.ts`: a cancelled request must not start a kit unit. Remove the abort listener on process error or close so a later cancellation cannot stop a finished call. Covered by the fake wrapper in `server/kit.test.ts`.
Profile pictures (`server/avatars.ts`): each person shows as their sign-in account's picture (`tailscale serve` names it in the Tailscale-User-Profile-Pic header of their own requests; trusted like the login header: serve's socket only, sent once; `/api/me` keeps a copy in the background, fetched only from Google's and GitHub's picture hosts, https, at most 1 MB and a real PNG, JPEG, WebP or GIF), a picture they upload in Settings › Maintenance (the app cuts it square to 256 px; `POST /api/profile-picture`, the person only, never an agent, like the name), or their initial (the default while there is no picture; nobody picks it). "Use your GitHub picture" (or Google; `from` in `GET /api/profile-picture`, `ssoProvider`) goes back from an upload to the sign-in picture, and Settings says under the row where the picture comes from ("From GitHub", "Your own picture", "Your initial"; web `pictureSource`, the phones the same; on the iPhone one menu row, not loose buttons). An upload wins over a newer sign-in picture. Files in `<data>/avatars/` (`<id>.img`, `index.json` with a version per person). The apps load `/avatar/<id>?v=<n>` (outside `/api/`, since an `<img>` cannot send the x-taskdesk header: Host check plus a person of the server); `/api/me` and `/api/people` give each person's `avatar` address. Web: `Avatar` in `web/Team.tsx` draws it everywhere (falls back to the initial when it does not load), and the task list shows the owner's picture on each row while Everyone is picked. The phone apps still draw initials. Tests `server/avatars.test.ts`.

A teammate's message in an owned task is never run as a slash command (`/compact`, the owner's skills and custom commands): `deliver` in `runner.ts` sends it as text behind the "[… wrote this, not …]" line, which `commandRefused` in `routes/tasks.ts` relies on to let it through; only the owner's own messages (and those in incognito or unowned tasks, which `commandRefused` limits to who may change the task) go as a command. Test `server/sendnow.test.ts` (a teammate's slash command in the owner's idle task).
