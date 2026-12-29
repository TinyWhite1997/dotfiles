# Windows: personal / work installation

Run from PowerShell (7 recommended). The two public entrypoints share `install.ps1`; no duplicated package/Dotbot logic.

```powershell
# Personal computer: common dotfiles + personal Pi/Copilot guidance.
.\install.personal.ps1

# Work computer: common dotfiles + work Pi/Copilot guidance.
.\install.work.ps1

# Already installed dotfiles? Only switch guidance:
.\install.work.ps1 -AgentsOnly
.\install.personal.ps1 -AgentsOnly
```

`install.ps1` alone defaults to **personal** for compatibility. Use `-DotbotArgs @('--only', 'link')` to pass explicit arguments to Dotbot. `-AgentsOnly` skips the shared winget package list and common Dotbot configuration, but still runs the guidance-only YAML. Python and the Dotbot submodule are required even in this mode. Neither profile installer changes MCP settings.

## Exactly two guidance files

- `instructions/work.md`: work-machine guidance and company data-handling requirements.
- `instructions/personal.md`: personal tasks; keep personal content out of work services.

Dotbot links DeepSeek Harness, Pi, Pi Roam, and Copilot directly to the selected source file, at their native user-level paths:

- `~/.dsh/AGENTS.md`
- `~/.pi/agent/AGENTS.md`
- `~/.config/pi/AGENTS.md`
- `~/.copilot/copilot-instructions.md`

[`install.conf-agents.yaml`](install.conf-agents.yaml) uses Dotbot's native `path: instructions/${DOTFILES_PROFILE}.md` expansion. The Windows installer sets this variable to its validated profile for the installation and restores the previous environment afterward. Both full installation and `-AgentsOnly` run this YAML. There are no generated guidance copies or duplicated work/personal YAML files.

Edit `instructions/work.md` or `instructions/personal.md` and the linked file immediately reflects the change; reload/restart the agent to reread its instructions. Rerun an installer only to **switch** which profile the link points to. Dotbot backs up existing regular files as `<file>.dotbot-backup.<timestamp>` and relinks existing symlinks without touching their targets. Windows requires Developer Mode or symlink privileges; there is no fallback to copying.

The Unix and MSYS2 YAML files use the same variable. Their entrypoints default it to `personal` and reject values other than `work`/`personal`. `DOTFILES_PROFILE=work ./install` (or `./install.msys2`) selects work guidance. Direct Dotbot invocations must supply `DOTFILES_PROFILE` explicitly.

Close clients while installing to avoid concurrent writes. Restart DeepSeek Harness, Claude Code, Copilot and Codex, and `/reload` Pi afterward: an already-running session can still hold previous guidance. No permissions or destructive-tool auto-approval settings are changed.

## Optional DeepSeek Harness web search

The [Copilot web search bundle](dsh/copilot-web-search/README.md) is stored in this repository and installed separately into a DSH profile. It reuses DSH or Pi Copilot credentials and the native `web_search` tool; `web_fetch` stays on DSH's HTTP provider. The common Dotbot installers do not change DSH profiles or credentials. See the bundle documentation for installation, compatibility, configuration and tests.

## Verification

```powershell
node --test scripts/guidance.test.mjs
pwsh -NoProfile -File scripts/install.test.ps1
pwsh -NoProfile -File scripts/install-windows.test.ps1
```
