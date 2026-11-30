# Pi configuration

This directory contains the Pi extensions managed by Dotbot.

## Managed extensions

- `agency-mcp.ts` — automatic Agency MCP Gateway integration when the CLI is available
- `claude-statusline.ts`
- `copilot-web-search.ts` (`web_search` via Copilot plus a direct, SSRF-guarded, token-efficient `web_fetch`)
- `herdr-agent-name.ts` (inside Herdr App/Core, uses `github-copilot/gpt-5.6-luna` to derive a task name from the session's first prompt, then applies it to the Core terminal title shown by the App)
- `lazygit.ts` (`/lazygit` temporarily opens lazygit in the current directory, then returns to the same Pi session)
- `neovim.ts` (`Ctrl+G` edits the current prompt in Neovim, using a Herdr popup when available)
- `yazi.ts` (`/yazi` opens Yazi and follows the selected directory like the shell `y` wrapper)
- `amplitude/` — opt-in official Amplitude MCP tools and skills
- `revenuecat/` — opt-in official RevenueCat MCP tools and AI Toolkit skills

The install configurations link each file into Pi's global extension directory instead of replacing the whole directory, so machine-local extensions with other names can coexist with the managed files. Existing files with the managed names are replaced during installation.

| Installer | Target |
| --- | --- |
| `./install` | `~/.pi/agent/extensions/` |
| `.\install.personal.ps1` / `.\install.work.ps1` | `~/.pi/agent/extensions/` |
| `./install.msys2` | `D:/.pi/agent/extensions/` |

The installer runs `npm install` in the source extension directory so dependencies resolve beside the symlink targets. After installation, restart Pi or run `/reload` in an active Pi session.

## Work / personal guidance and Hindsight

Windows has two explicit [profile installers](../INSTALL.md). Dotbot symlinks
`instructions/work.md` or `instructions/personal.md` as user guidance for
Pi and Copilot; source edits need no reinstall, only a client reload.
Hindsight is temporarily disabled: neither profile installs its runtime or checks the tunnel.
Both remove only this adapter's MCP registrations from Pi, Copilot, Claude Code,
Codex and legacy Cursor settings, preserving unrelated servers, credentials and memory data.
The adapter code remains in `hindsight/` for later use. Use `-AgentsOnly` to switch without reinstalling
common dotfiles. Other platforms default to personal guidance;
`DOTFILES_PROFILE=work ./install` selects work guidance without registering MCPs.

## Neovim prompt editor

`Ctrl+G` uses `agent/extensions/neovim.lua` via `nvim -u` in both the current
terminal and a Herdr popup. It requires the dotfiles Neovim 0.12+ configuration
and reuses its native options, autocmds, platform settings, and editing keymaps.
Normal `nvim` startup is unchanged.

The prompt profile bypasses Lazy, LSP/Mason, Git, and Markdown rendering. It uses
native Markdown syntax and loads only already-installed Catppuccin, surround,
and autopairs (without Treesitter). Insert-mode `jk`/`jj` use native Escape mappings,
so they also work without plugins. The leader is Space: `<leader>w` saves and
`<leader>q` quits the window, confirming unsaved changes. Catppuccin uses a
separate cache with automatic integrations disabled. Missing plugins are skipped;
a missing theme falls back to `habamax`. No plugins or tools are installed.
Plugin-manager, Mason, Snacks, and render-markdown keymaps are omitted in this profile.

Reload Pi with `/reload` after updating. The existing Windows terminal handoff
delay and Herdr popup lifecycle are unchanged.

Regression checks (Node 22.18+; Neovim checks skip if the executable is absent):

```bash
node --test pi/agent/extensions/tests/neovim.test.cjs
```

## Third-party packages

Do not commit `~/.pi/agent/settings.json` or `~/.pi/agent/npm/`. Those are machine-local.

Do not edit [`agent/packages`](agent/packages) by hand.

```bash
pi install npm:@scope/pkg   # this machine
pi remove npm:@scope/pkg
git commit                  # pre-commit copies settings.packages into agent/packages
```

`./install` on another machine reads that file and runs `pi install` for each line. `pi` must already be on PATH.

## Default response style

Both guidance profiles use [humanizer-zh](https://github.com/op7418/Humanizer-zh)
for natural wording while preserving facts, uncertainty, and technical details.
The Pi package installers also install this skill with the Skills CLI:

```bash
npx --yes skills add op7418/Humanizer-zh --skill humanizer-zh --global --agent pi --agent github-copilot --yes
```

The skill lives at `~/.agents/skills/humanizer-zh/`, which Pi discovers directly;
existing skill links from other agents use the same copy. This is a standalone
skill, not a Pi extension package, so it is not listed in `agent/packages`.
When switching profiles with `-AgentsOnly`, run the command above if the skill
is not installed yet. Restart existing agent sessions after changing the default style.

## Goal-X

The default package is `pi-goal-x@0.32.3`, pinned to the version checked with
Pi `1.0.0`. `/goal <idea>` discusses a plan before confirmation;
`/goal-direct <objective>` starts immediately. `/sisyphus` plans ordered work.
Use `/goal-list` and `/goal-focus` to switch between open goals, and
`/goal-pause` / `/goal-resume` to stop or continue the focused goal.

[`agent/pi-goal-x-settings.json`](agent/pi-goal-x-settings.json) sets:

- `maxAutonomousRuns: 100`: allow 100 extension-started runs per creation/resume.
  One run can contain multiple model responses/tool loops, so this is not the
  old package's response-count unit or a dollar cap. Adjust it in `/goal-settings`.
- `autoSelectSingleGoal: false`: a fresh session does not automatically focus
  the project's only open goal. Select and explicitly resume it yourself.
- `auditorProjectResources: false`: the independent auditor uses its isolated
  SDK session, not the parent's extensions.

Auditing remains enabled by default and uses the current model unless changed
in `/goal-settings`. It adds model calls. Its tools include `bash`, so isolation
from extensions is **not** a read-only OS sandbox.
All installers link the settings into Pi's agent directory. Goal files, evidence,
ledgers and archives live in `.pi/goals/`; keep that directory out of Git.
Old goals are not migrated from the other package's session format.

The old Goal configuration is no longer managed or retained. Existing machines
must remove `npm:@narumitw/pi-goal` before using Goal-X: both register `/goal`,
and installers install listed packages without pruning unlisted ones.
Restart Pi after migration rather than reloading an in-flight goal.

## billion-context and Goal-X

The package list installs the main `billion-context` package for context
compression and sub-agent delegation. Do not also install the legacy
`billion-context-pi` or standalone `billion-context-pi-subagents` packages.

Configure the bundled subagents in
`~/.config/billion-context/billion-context.json`:

```json
{
  "pi": {
    "subagents": {
      "enabled": true,
      "maxDepth": 2,
      "maxConcurrent": 5
    }
  }
}
```

This keeps one sub-agent implementation and provides the `researcher`,
`planner`, `reviewer`, `worker`, and `oracle` roles. Changes take effect in a
new Pi session.

Goal-X tools stay on Pi's native tool path. There is no `goal_complete` or
`goal_wait`; completion uses `update_goal({status: "complete"})`. New
external-wait declarations require Goal-X's opt-in `strictExecutionContract`;
leave it off for ordinary auto-continuation.

Keep goal ownership in the parent session. Do not resume its goal in workers or
enable automatic single-goal selection. Use fresh task-scoped children rather
than forks inheriting an active goal transcript until that path is verified.

`herdr-agent-name.ts` uses `HC_TERMINAL_ID` to store the generated name in the
Core label `herdr.pi.agent_name` and updates Pi's terminal title, which the App's
agent view uses for each terminal. This avoids the shared App tab name, so agents
in different panes remain distinguishable. Resumed sessions restore the stored
name; `/new` and quitting clear it. The extension skips `PI_SUBAGENT_CHILD=1`
children so they do not rename an inherited parent terminal.

## Agency MCP (automatic)

Start Pi normally:

```bash
pi
```

At session startup, the extension checks `agency --version` with a five-second
timeout and connects to Agency's MCP Gateway in the background, so neither step
blocks the UI; no startup flag is needed. If the CLI is missing, fails the check,
or times out, it silently skips MCP startup without registering Agency tools or
injecting its system-prompt guidance. Gateway connection errors after a successful
check are still reported. An immediate first prompt waits for background startup
before reaching the model, so its Agency tools and guidance are not missed.
Shutdown/reload cancels pending detection/connection and closes the Gateway.
CLI detection uses a hidden, output-capturing process on Windows; Gateway stderr
is also piped instead of inheriting the active terminal.

These changes remove Agency's handshake from the UI startup path, not the import
cost of other extensions. When measuring interactive startup, use the installed
`pi` command (its bundled entry), not the unbundled SDK CLI or RPC readiness.

Use `/agency-status` to inspect detection, connection, and availability state. After installing
Agency or changing PATH, restart Pi (or `/reload` if this process already has the
updated PATH).

The extension exposes the Gateway's tools under the `agency_` prefix. It loads
only the Gateway initially; use `agency_search_tools` and `agency_load_toolset`
to discover and load any Agency MCP toolset without starting every server.

### Finish PR long waits

`agency_call_tool` calls targeting the default `watch` toolset's
`finish_pull_request` tool go directly to `agency mcp watch` over stdio.
The legacy `finish-pr` toolset alias uses the same dedicated route.
Discovery/schema lookup still uses Gateway; other tool calls are unchanged.
After updating the extension, use `/reload` to activate the new routing.
This avoids Gateway's 180-second backend timeout. The dedicated MCP receives
Pi's current working directory and is closed on completion, cancellation, error,
or session shutdown/reload. A 120-second silence timeout is refreshed by Agency's
30-second progress notifications; `max_wait_seconds` remains server-controlled
(default 1800). A terminal MCP error remains an error, not a successful result.

On Windows, the dedicated client also sends serial MCP `ping` requests once per
second. These unblock Agency's Git startup when inheriting stdin races with the
MCP reader. Pings never become progress updates or reset the tool's silence timer;
only Agency's real progress notifications do that. Ping failures fail the call,
and completion/cancellation/shutdown stops the timer. No Agency source patch or
local Rust build is required.

Use `/skill:finish-pr <PR URL or id>` after installing the skills. The existing
Dotbot skill glob includes `agent/skills/finish-pr`. To try it without installing:

```bash
pi --skill ./pi/agent/skills/finish-pr/SKILL.md
```

The watcher can requeue policies and merge/push target-branch updates for conflicts;
it never force-pushes. Use `dry_run: true` for read-only monitoring, and do not run
parallel model polling alongside it.

Regression check (real MCP SDK, simulated clock; no PR access):

```bash
node --test pi/agent/extensions/tests/agency-finish-pr.test.cjs
```

Set `PI_FINISH_PR_STDIO_PROBE=1` when running that test to also exercise a real
stdio child for 185 seconds and verify process cleanup on completion/cancel.
The child is a local fixture, not Agency; neither test mode touches a PR.

## Amplitude (opt-in)

Amplitude is disabled by default. Enable its MCP connection and the official skills from
[`amplitude/mcp-marketplace`](https://github.com/amplitude/mcp-marketplace) for one Pi process:

```bash
pi --amplititude
```

The spelling above is retained for compatibility with the original flag request;
`pi --amplitude` is also accepted. The extension registers a native HTTP MCP server
with Pi. Use `/mcp` to inspect its connection or `/mcp login amplitude` to sign in.
The endpoint can be overridden with `PI_AMPLITUDE_MCP_URL`.

## RevenueCat (opt-in)

RevenueCat is disabled by default. Enable its hosted MCP tools and the main plugin skills from
[`RevenueCat/ai-toolkit`](https://github.com/RevenueCat/ai-toolkit) for one Pi process:

```bash
pi --revenuecat
```

The extension registers a native HTTP MCP server with Pi. Use `/mcp` to inspect
its connection or `/mcp login revenuecat` to sign in. Override the hosted endpoint
with `PI_REVENUECAT_MCP_URL` when needed. The specialized `revenuecat-play-billing`
skill pack is not loaded by this flag.

### Native MCP requirements and migration

These two integrations require Pi's `registerMcpServer` API and built-in MCP support
(tested with Pi 0.99.2). They retain the opt-in flags and official skills, but Pi now
owns OAuth, connection cleanup, tool discovery, and result handling; no `mcp-remote`
process is started. Agency is unchanged.

- Tools use `mcp__amplitude__<tool>` and `mcp__revenuecat__<tool>` names and default
  to `codemode` exposure. Discover them through native codemode/tool search.
- Existing `mcp-remote` credentials are not imported. Sign in again inside the
  enabled session; Pi stores its tokens in `~/.pi/agent/mcp-auth.json`.
- `/amplitude-status` and `/revenuecat-status` point to the native `/mcp` UI.
  Shell `pi mcp list/login` does not load extension registrations, so use the
  in-session commands for these flag-enabled servers.
- A server of the same name in `mcp.json` overrides the extension. Avoid separately
  configuring these servers if you want the flags to remain the only opt-in.
- An extension that takes over `/mcp` disables Pi's built-in MCP in sessions.
  Remove that conflict before using these integrations.

Regression check (no remote MCP calls or credentials required):

```bash
node --test pi/agent/extensions/tests/native-mcp.test.cjs
```

The MCP extensions use upstream Git submodules and the shared Pi extension npm dependencies.
The Dotbot installers initialize the submodules and install dependencies automatically.
For manual setup:

```bash
git submodule update --init --recursive
npm install --prefix pi/agent/extensions
```

Do not commit Pi runtime data or credentials such as `~/.pi/agent/auth.json`, sessions, history, or trust settings.
