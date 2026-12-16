# Dev servers

Taskdesk runs the dev servers a project names in `.taskdesk/launch.json` (and also reads `.claude/launch.json` as a fallback for existing repos). The local browser pane can then start or restart a
page's server in one click, without an agent turn. Use this launcher for previews that should stay open across agent
turns, provider switches, or quota handoffs. A raw port share routes requests to an existing listener. The listener
keeps its original process lifetime, so a background process in an agent's unit can disappear during a handoff.

## The file

`.taskdesk/launch.json` in the chat's folder (or the top folder of its git repository; `.claude/launch.json` is also read as a fallback):

```json
{
  "version": "0.0.1",
  "configurations": [
    { "name": "web", "runtimeExecutable": "npm", "runtimeArgs": ["run", "dev"], "port": 5173 },
    { "name": "api", "runtimeExecutable": "python3", "runtimeArgs": ["-m", "http.server", "5774"], "port": 5774, "cwd": "api", "autoPort": true }
  ]
}
```

| Field | Meaning |
| --- | --- |
| `name` | 1–60 characters, unique in the file |
| `runtimeExecutable`, `runtimeArgs` | the command; every word is passed as it is (no shell) |
| `port` | where it listens (1024–65535); also given as `$PORT` |
| `cwd` | a folder inside the project (no `..`, no absolute path) |
| `env` | extra environment (`NAME: "value"`) |
| `autoPort` | when the port is taken, the next free one; the port in `runtimeArgs` and `url` moves with it |
| `url` | the address to open; default: on a server its share link on the Taskdesk network `taskdesk://netshare/<id>`, on a computer `http://localhost:<port>` |

A bad entry is skipped; the list call names it in `errors`.

## How it runs (`server/devservers.ts`)

- **Shared server:** as the chat's owner, in a systemd unit of its own (`td-dev-<hash>`, the wrapper's mode `dev`, with
  the same sandbox as the agent's own units). The unit keeps running when the service restarts. Its output goes to the
  journal; `logs` reads it back. On a server still on Tailscale, the server's preview command (`TASKDESK_PREVIEW_COMMAND`,
  default `tailscale serve`) also puts the port on the tailnet first (best effort).
- **A server with the Taskdesk network** (docs/mesh.md, "Pages and links"): the start shares the port as a network-only
  share link (`server/meshshare.ts`) and answers with it, `taskdesk://netshare/<id>`; every app opens it in the
  local browser, also a phone with only the Taskdesk network. The link stays the same across restarts and ends when the chat
  is archived or deleted. A device still on Tailscale gets the tailnet page while the server has that step.
- **A computer or a single-person server:** a detached process group, its output in `<data>/devservers/<unit>.log`.
- **Chats on another place** (an SSH place, the person's computer through the channel) and incognito chats: not
  supported; the calls answer `unsupported` and the agent starts the server itself.
- A start waits up to 45 s until the port answers, else it gives back the last log lines.
- A chat's dev servers stop when the chat is archived or deleted, and at startup the ones whose chat is gone.
- The registry is `<data>/devservers.json`.

## API (owner only; the chat's agent too, through `api`)

- `GET /api/tasks/<id>/devservers`: `{root, servers: [{name, port, url, running, startedAt, configured}], errors}`
- `POST /api/tasks/<id>/devservers/<name>/start` (or `restart`): `{ok, url, port, error?, log?}`
- `POST /api/tasks/<id>/devservers/<name>/stop`
- `GET /api/tasks/<id>/devservers/<name>/logs?lines=200`

## In the app

When a local browser page does not load and it belongs to a configured server (same address, or the same port on this
server or a local address; `web/devservers.ts`), the empty state's main button is **Start server**. A failed start shows
the reason and the last log lines, with **Ask the agent to fix it**. While a page of a configured server is shown, the
pane's header has **Restart server** (⌥⇧R, also in ⌘K).

The phone apps' Local browser list (iPhone `PreviewsList` in `ios/Taskdesk/LocalBrowser.swift`, Android `PreviewsButton` in
`ui/LocalBrowserScreen.kt`) has a **Dev servers** section below the pages, like the desktop app's list
(`web/LocalBrowserList.tsx`): each configured or running server with its state, **Start**, or **Restart** and **Stop**, and a
tap opens a running one in the local browser. It loads again every 5 s while the list shows and is hidden when there are none.
The phone listener allows only the list and start, restart and stop (`allowed` in `server/mobile.ts`); the logs stay on
the computer.
