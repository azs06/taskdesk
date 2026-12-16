<p align="center">
  <img src="assets/Taskdesk.png" width="88" alt="Taskdesk logo">
</p>

<h1 align="center">Taskdesk</h1>

<p align="center">
  <b>Hand it over. It gets done.</b><br>
  Background AI agents with your tools, your logins and your connectors.<br>
  They work until the job is done and bring you only what really needs you.
</p>

<p align="center">
  <a href="https://github.com/taskdeskdev/taskdesk/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/taskdeskdev/taskdesk/actions/workflows/ci.yml/badge.svg"></a>
  <a href="LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-blue"></a>
  <a href="https://github.com/taskdeskdev/taskdesk/releases/latest"><img alt="Latest stable release" src="https://img.shields.io/github/v/release/taskdeskdev/taskdesk?label=stable&color=brightgreen"></a>
  <img alt="Runs on Linux, Windows, macOS, iOS and Android" src="https://img.shields.io/badge/runs%20on-Linux%20%7C%20Windows%20%7C%20macOS%20%7C%20iOS%20%7C%20Android-lightgrey">
  <a href="https://github.com/taskdeskdev/taskdesk/stargazers"><img alt="GitHub stars" src="https://img.shields.io/github/stars/taskdeskdev/taskdesk?style=flat&logo=github"></a>
  <a href="https://discord.gg/2MFMbFEd"><img alt="Join the Discord server" src="https://img.shields.io/badge/chat-Discord-5865F2?logo=discord&logoColor=white"></a>
</p>

<p align="center">
  <a href="https://taskdesk.dev/">Website</a> ·
  <a href="#get-started">Get started</a> ·
  <a href="docs/README.md">Docs</a> ·
  <a href="docs/security-model.md">Security model</a> ·
  <a href="https://github.com/taskdeskdev/taskdesk/discussions">Discussions</a>
</p>

<p align="center">
  <sub>Using Taskdesk, or just curious? <a href="https://github.com/taskdeskdev/taskdesk">A ⭐ on GitHub</a> helps other people find it.</sub>
</p>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/readme/story-dark.gif">
  <img src="assets/readme/story.gif" alt="Taskdesk in action: you start a chat and close your laptop, it keeps running on your server, signs in with your password manager after you approve on your phone, asks one question as a card, and reports when it is done.">
</picture>

Agents in a terminal stop all the time ("should I continue?"), need you to watch them and end when you close the
laptop. Taskdesk runs each chat as a real agent session in the background (Claude Code, Codex, Antigravity or a model of your
choice), on your own computer or your own server.
After every stop an orchestrator decides: go on, answer the agent itself, or ask you. What reaches you is a card with
buttons, in one list, Needs you, on the web, the desktop app, your phone and WhatsApp.

> **Before you start.** Agents act with your real logins, files and money, so mistakes can cost you. Start on a machine
> and accounts you can afford to lose, and read the [security model](docs/security-model.md) first.

## Get started

### 1. The desktop app (recommended)

Download it, open it, and a short welcome tour installs what Taskdesk needs (Claude Code, the GitHub CLI, on a Mac
Cua Driver; no admin rights) and connects your model account (Claude, Codex, Antigravity, OpenRouter or a local model). Then Taskdesk's own setup chat walks you through the rest, one step at a time, and offers you a server
of your own when you want agents that keep working while your computer sleeps.

| System | Download |
| --- | --- |
| macOS | [Apple silicon](https://github.com/taskdeskdev/taskdesk/releases/download/desktop/Taskdesk-arm64.dmg) (M1 and newer) or [Intel](https://github.com/taskdeskdev/taskdesk/releases/download/desktop/Taskdesk-x64.dmg): open it and drag Taskdesk to Applications |
| Linux | `sudo apt install taskdesk` or `sudo dnf install taskdesk` from our signed repositories ([taskdesk.dev/linux/](https://taskdesk.dev/linux/), set up as in [SETUP.md](SETUP.md)), or the [AppImage](https://github.com/taskdeskdev/taskdesk/releases/download/desktop/Taskdesk-x86_64.AppImage) ([arm64](https://github.com/taskdeskdev/taskdesk/releases/download/desktop/Taskdesk-aarch64.AppImage)) |
| Windows | [TaskdeskSetup.exe](https://github.com/taskdeskdev/taskdesk/releases/download/desktop/TaskdeskSetup.exe): connects to a Taskdesk server for now ([3](#3-on-a-server)) |

These are the **stable** builds. The **beta** gets each release a few days earlier: [Apple silicon](https://github.com/taskdeskdev/taskdesk/releases/download/desktop-beta/Taskdesk-arm64.dmg) / [Intel](https://github.com/taskdeskdev/taskdesk/releases/download/desktop-beta/Taskdesk-x64.dmg),
[TaskdeskSetup.exe](https://github.com/taskdeskdev/taskdesk/releases/download/desktop-beta/TaskdeskSetup.exe),
[AppImage](https://github.com/taskdeskdev/taskdesk/releases/download/desktop-beta/Taskdesk-x86_64.AppImage)
([arm64](https://github.com/taskdeskdev/taskdesk/releases/download/desktop-beta/Taskdesk-aarch64.AppImage)); an app
installed from them stays on beta. Switch any time in Settings › Maintenance › Channel: Stable, Beta, or Edge (every merge).

### 2. Or let your AI agent install it

Paste this into Claude Code, Codex or another agent with a shell. It installs and opens the desktop app, then hands over
to Taskdesk's setup chat ([docs/AGENTS-SETUP.md](docs/AGENTS-SETUP.md)).

```text
Set up Taskdesk for me: follow https://github.com/taskdeskdev/taskdesk/blob/master/docs/AGENTS-SETUP.md step by step.
Do every step yourself; stop only for my clicks, my sign-ins and my passwords. Never ask me for a key or password in this chat.
```

### 3. On a server

Agents keep working around the clock, also while your computer sleeps. You need an Ubuntu 24.04 machine (4 vCPU and
8 GB RAM is a good start; Hetzner, DigitalOcean, Vultr, AWS, Google Cloud or your own box), nothing else: no account anywhere. The
server brings its own private network ([docs/mesh.md](docs/mesh.md)); you open it with the desktop app or the phone app
and the invite link it shows at the end (and on every SSH login until your first device joined). The web UI is never on the public internet. The setup chat of a desktop-app install offers the same
step by step, and the desktop app can create the machine for you (File › Set Up a New Server…).

On a fresh server, as root:

```bash
curl -fsSL https://taskdesk.dev/install.sh | sudo bash
```

That installs the newest stable release. To start on the beta instead:
`curl -fsSL https://taskdesk.dev/install.sh | sudo env TASKDESK_UPDATE_CHANNEL=beta bash`.

Or paste [deploy/cloud-init.yaml](deploy/cloud-init.yaml) into the "user data" field when you create the server, and
it sets itself up on first boot. Then connect with the invite link it gives you; the same welcome tour and setup chat follow. Step by step, per hosting provider: [docs/deploy.md](docs/deploy.md).

From source on a Mac: `git clone https://github.com/taskdeskdev/taskdesk.git && cd taskdesk && ./scripts/install.sh`
(macOS, Node 22.18+, pnpm, Claude Code). Every step and option: [SETUP.md](SETUP.md).

### Apps

| | |
| --- | --- |
| Web | Every Taskdesk service (a Linux server or a Mac) serves the full app in the browser, so any device can use it, Windows included. Only the service itself needs Linux or macOS. |
| macOS | [Apple silicon](https://github.com/taskdeskdev/taskdesk/releases/download/desktop/Taskdesk-arm64.dmg) or [Intel](https://github.com/taskdeskdev/taskdesk/releases/download/desktop/Taskdesk-x64.dmg) (one download each, about 220 MB), updates itself. Carries Taskdesk itself: it runs on this computer with nothing else to install, or connects to your server. `./scripts/install.sh` builds the app of a checkout instead. |
| Windows | [TaskdeskSetup.exe](https://github.com/taskdeskdev/taskdesk/releases/download/desktop/TaskdeskSetup.exe), updates itself. Connects to your server. |
| Linux desktop | [Taskdesk-x86_64.AppImage](https://github.com/taskdeskdev/taskdesk/releases/download/desktop/Taskdesk-x86_64.AppImage) (also [arm64](https://github.com/taskdeskdev/taskdesk/releases/download/desktop/Taskdesk-aarch64.AppImage)), updates itself; or [.deb](https://github.com/taskdeskdev/taskdesk/releases/download/desktop/taskdesk_amd64.deb) / [.rpm](https://github.com/taskdeskdev/taskdesk/releases/download/desktop/taskdesk-x86_64.rpm). Carries Taskdesk itself (it runs while the app is open), or connects to your server. |
| iPhone and iPad | [App Store](https://apps.apple.com/app/id6838464799) (plus a [beta on TestFlight](https://testflight.apple.com/join/5MjGPRa6)), with a demo to try it without a Taskdesk. Push notifications from your own Taskdesk come end-to-end encrypted through our [push relay](push-relay/README.md); or build it yourself with Xcode ([docs/iphone.md](docs/iphone.md)). |
| Android | Google Play (coming soon): every feature of the iPhone app, the server browser's live view included. Until then testers get it through our internal test on Google Play (ask us in an [issue](https://github.com/taskdeskdev/taskdesk/issues)), or build it yourself ([SETUP.md](SETUP.md#6b1-android-app-optional), [docs/android.md](docs/android.md)). |

## What it does

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/readme/shot-done-dark.png">
  <img src="assets/readme/shot-done.png" alt="A done card: the summary of a finished chat with next steps to pick.">
</picture>

**Delegate, don't babysit.** A chat works until it is done. You see real decisions, as cards with options, links and
the commands to run, and a done card with a summary, screenshots and one-click next steps. Keyboard first: `C` new
chat, `1–9` pick an option, `E` archive, `→` next chat, `⌘K` for everything.

**Agents that finish real work.** Each agent has its own browser with your saved sign-ins. Logins and payment cards
come from your password manager (Taskdesk's own vaults, 1Password, Bitwarden or KeePassXC), approved by you with your fingerprint or face; the agent never sees the secret. SMS codes from
your phone, mail and calendar that stay locked until you approve, MCP connectors, commands on your computer, a
terminal in every chat.

**Recurring work and Bots.** Scheduled chats run behind a cheap gate, so a quiet check costs no model call.
Bots are long-running agents with a job, a budget and a team, like a coworker.

**Any engine, no lock-in.** Claude Code, OpenAI Codex, Google Antigravity, OpenRouter (any model), Ollama, LM Studio or
any Anthropic-compatible endpoint, all with the same tools, connectors and cards, per chat and switchable at any time.
When one runs out of quota, the chat moves on to the next by itself and comes back later.

**Your setup stays yours.** Your CLAUDE.md files, skills, hooks and MCP servers keep working; `claude --resume <id>`
opens any chat in the terminal. No telemetry, no service in between.

**For teams.** One server for several people, each with their own Linux user, accounts and keys. Shared Bots, a
manager who gets their questions, and a usage page that shows where the limits go.

**Docs, FAQ & comparisons.** Full setup and security docs on [taskdesk.dev/docs/](https://taskdesk.dev/docs/) (plus [llms.txt](https://taskdesk.dev/llms.txt) and [llms-full.txt](https://taskdesk.dev/llms-full.txt) for AI agents), answers to common questions in the [FAQ](https://taskdesk.dev/faq.html), ready-to-copy [Bot templates](https://taskdesk.dev/bots/templates/), and sourced [comparisons](https://taskdesk.dev/compare/) against Devin, OpenAI Codex cloud, Claude Code on the web, Cursor background agents, Manus, and Conductor.

## FAQ

**Is it safe?** Agents run with bypass permissions: they can change files and run commands as their user without
asking. Run Taskdesk on a machine and with accounts you trust it with. On a server, the app is reachable only over its private
network (the built-in Taskdesk network), every person's agents run as their own Linux user, secrets for logins, cards and protected mail need
your approval per use, and production dashboards are wiped from the browser after each turn. Details:
[docs/security-model.md](docs/security-model.md).

**Which models, and what does it cost?** Taskdesk is free and open source. You bring your own model account: a
Claude subscription or API key, a ChatGPT plan for Codex, a Google account for Antigravity, an OpenRouter key, or a
local model at no cost. Several at once work too: chats move between them when one runs out. A server costs about 10 to 50 USD a month, depending on the provider and size.

**Does it need a Mac?** No. A Linux server with the web app, the Windows or Linux desktop app or the phones works on its own. A Mac
adds the macOS app, computer use and Touch ID approvals.

**Can my team use it?** Yes: one server, each person with their own invite link. See "Several people" in
[SETUP.md](SETUP.md#several-people).

**Where does my data go?** Chats, messages and keys stay on your machine. Taskdesk talks only to the model providers and
services you turn on; the list is in [docs/security-model.md](docs/security-model.md).

## How it works

```
apps (web, desktop, phone) ──► service (Node) ──► Claude Agent SDK / Codex SDK / ACP ──► agent sessions
            ▲                       │                                                     │
            └──── cards, live ◄─────┘◄────────── taskdesk MCP tools (ask_user, report_done, …) ◄┘
```

`server/` is the service (Node 22.18+, runs TypeScript directly), `web/` the React app, `electron/` the desktop shell,
`ios/` and `android/` the phone apps, `kit/` the connector and key layer. [CLAUDE.md](CLAUDE.md) and the feature notes in
[.claude/rules/](.claude/rules/) are the full map of the code, written for coding agents and useful for people too.

## Contribute

Found a bug or want a feature? Open an [issue](https://github.com/taskdeskdev/taskdesk/issues/new/choose): that is enough, the Taskdesk team fixes it. Pull requests are welcome too. In Taskdesk, Report a bug (⇧Q) › Take it to GitHub lets your agent write the issue.

`TASKDESK_INSTALL_HERE=1 ./scripts/install.sh` runs your checkout, `pnpm watch` rebuilds the UI on save,
`pnpm typecheck && pnpm test` before you commit. See [CONTRIBUTING.md](CONTRIBUTING.md). Questions and ideas:
[Discussions](https://github.com/taskdeskdev/taskdesk/discussions) or the [Discord server](https://discord.gg/2MFMbFEd). Security issues: [SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE) © Sauerbier & Gutberlet GmbH and contributors. The name and logo are covered by [TRADEMARK.md](TRADEMARK.md). <!-- private-scan: allow copyright holder -->

Third-party packages keep their own licenses. One to know: the WhatsApp chat uses [Baileys](https://github.com/WhiskeySockets/Baileys), which depends on `libsignal` (GPL-3.0). npm installs it on your machine; Taskdesk ships no binary that contains it. If you redistribute Taskdesk with WhatsApp included, check what GPL-3.0 asks of you, or turn WhatsApp off (`TASKDESK_WHATSAPP=off`).

Taskdesk is not affiliated with Anthropic or OpenAI. It uses the Claude Agent SDK and the Codex SDK, which have their own terms; you need your own Claude (or other provider) account to use it.

Also from the Taskdesk team: [Linedesk](https://github.com/linedesk/linedesk), the open-source AI receptionist.

<sub>Psst, you made it to the end. If Taskdesk saved you some time, <a href="https://github.com/taskdeskdev/taskdesk">a star on GitHub</a> helps others find it.</sub>

<a href="https://www.opensourcealternatives.to"><img src="https://www.opensourcealternatives.to/badge-osa.svg" width="216" height="16" alt="As seen on Open Source Alternatives"></a>
