# Slash commands for Lobster

This repo now ships a `lobster-slash` helper that makes it trivial to expose Lobster workflows as `/lobster …` commands inside other coding agents (Codex CLI, Claude Code CLI, OpenCode, etc.). The helper takes the free-form text that comes after the slash command, turns it into a Lobster pipeline or workflow invocation, runs Lobster in `--mode tool`, and formats the response (including approval pauses) back into plain text.

## 1. Prerequisites

1. Install dependencies and expose the CLI pair on your `$PATH`:
   ```bash
   pnpm install  # or npm install
   pnpm link --global  # exposes `lobster` and `lobster-slash`
   ```
   If you do not want to link globally, call them with explicit paths (`node ./bin/lobster-slash.js …`).
2. Ensure Lobster can reach your Clawdbot instance (or any Lobster-compatible tool host). Set:
   ```bash
   export CLAWD_URL=http://127.0.0.1:8291
   export CLAWD_TOKEN=…  # optional bearer token, see docs/CLAWD_BRIDGE.md
   ```
3. Confirm the helper works:
   ```bash
   lobster-slash list
   lobster-slash workflow email.triage max=5
   ```
   The second command will halt for approval once it reaches `approve`. Use the printed `/lobster resume …` snippet to continue.

## 2. Slash syntax understood by `lobster-slash`

| Input shape | What it does |
|-------------|--------------|
| `workflow <name> key=value …` | Calls `workflows.run` with the provided args (`key=value`, `key:json`, or `args-json='{…}'`). |
| `resume <token> approve=yes|no` | Calls `lobster resume` with the encoded token. |
| `list` | Runs `workflows.list` to show packaged workflows. |
| anything else | Treated as a literal pipeline string (e.g. `exec --json --shell 'echo [1]' | json`). |

Flags for operators:

- `--slash-name` : slash alias string used when printing resume instructions (default `/lobster`).
- `--text` : provide the raw slash text directly (instead of positional args).
- `--json` : emit the raw Lobster tool-mode envelope (useful for debugging adapters).

## 3. Approval + resume loop

When a pipeline hits `approve` (or any command that returns `{ type: 'approval_request' }`), `lobster-slash`:

1. Returns a text block with the prompt, preview items, and ready-to-run `/lobster resume <token> …` commands.
2. Stores the exact resume token in the output so the user (or platform) can decide later.
3. When the user runs `/lobster resume TOKEN approve=yes`, the helper calls `lobster resume` and carries on from the next stage. Rejecting (`approve=no`) cancels the run.

## 4. Platform templates

Each coding agent exposes its own configuration surface for registering slash commands. Drop-in templates live under `integrations/<platform>/slash-command.json`; replace `{{INPUT}}` with the variable the target CLI provides for "the text after the slash command".

| Platform | Template | Notes |
|----------|----------|-------|
| Codex CLI | `integrations/codex/slash-command.json` | Works with `codex` custom commands. Replace `{{INPUT}}` with the Codex placeholder (the stock builds expose `${text}`—check `codex help slash` for your version). |
| Claude Code CLI | `integrations/claude-code/slash-command.json` | Claude exposes slash commands via plugins. Use the template as the `command` for a custom plugin entry and replace `{{INPUT}}` with the substitution token your version documents (recent builds use `%s`). |
| OpenCode CLI | `integrations/opencode/slash-command.json` | OpenCode uses JSON descriptors in `~/.opencode/commands`. Substitute the placeholder with the CLI-provided variable (commonly `$TEXT`). |

> 📝 Keep the `CLAWD_URL`/`CLAWD_TOKEN` environment variables in sync with the machine that actually has access to your Clawdbot runtime. Because Lobster never mints OAuth credentials, the slash command wrapper simply passes through whatever tokens/tools your local Clawdbot already exposes.

### 4.1 Codex CLI quick publish

1. Copy `integrations/codex/slash-command.json` to `~/.codex/slash.d/lobster.json` (or import via the Codex settings UI).
2. Replace `{{INPUT}}` with the placeholder Codex uses for the slash body (most releases use `${text}`).
3. `codex config reload` (or restart the CLI) so the new definition is picked up.
4. Try `/lobster list` inside Codex; you should see the packaged workflows. Approvals show the ready-to-paste `/lobster resume …` command.

### 4.2 Claude Code CLI quick publish

1. Create a tiny plugin manifest that shells out to `lobster-slash`. Claude plugins accept arbitrary shell commands; add something like:
   ```json
   {
     "name": "lobster",
     "command": "lobster-slash --slash-name /lobster --text \"%s\"",
     "description": "Run Lobster workflows with approval gates"
   }
   ```
2. Install the plugin via `claude plugin install path/to/manifest` or drop it under `~/.claude/plugins/repos/local/lobster`.
3. Restart `claude`. The `/lobster` slash command is now available. Use `/lobster workflow email.triage max=5` to exercise the full flow.

### 4.3 OpenCode CLI quick publish

1. Copy `integrations/opencode/slash-command.json` into `~/.opencode/commands/lobster.json`.
2. Replace `{{INPUT}}` with the placeholder OpenCode exposes for slash text (the default is `$TEXT`).
3. Reload OpenCode (`opencode --reload-config`).
4. Test `/lobster exec --json --shell 'echo [1]' | json`.

## 5. Troubleshooting

- **`lobster-slash` missing?** Re-run `pnpm link --global` (or `npm link`). Ensure the folder containing `lobster-slash` is on `$PATH` for the shell that launches the coding agent.
- **Approvals never appear?** Confirm you are running Lobster in tool mode (the helper forces `--mode tool`) and that the slash platform prints multi-line text (no markdown stripping).
- **`clawd.invoke` errors?** Re-check `CLAWD_URL`/`CLAWD_TOKEN` and confirm the Clawdbot HTTP bridge from `docs/CLAWD_BRIDGE.md` is reachable.
- **Need JSON instead of formatted text?** Add `--json` to the `command` in the template; your platform can then render the envelope itself.

Once you register these slash commands, all three coding agents can call the same deterministic Lobster workflows without reimplementing orchestration logic.
