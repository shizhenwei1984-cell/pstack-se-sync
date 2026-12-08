# pstack in super.engineering

pstack skills use Cursor names. In an agent running inside super.engineering, read this file once per session, then map each Cursor name in a skill with the tables below. Also read [engineering enhancements](enhancements.md) once per session: it layers Observed-Red TDD, safety and authorization boundaries, evidence provenance, recipient review, CI handoff, and cross-platform helpers on top without editing upstream skills. `<pstack>` means the folder that holds `skills/` and `docs/`, which is the folder two levels above this file. If a Cursor field has no row, drop it and say so. Never pass a flag or value that the tool or the `se` CLI rejects.

## Dual-track orchestration

super.engineering has a clear opt-in boundary for `se` orchestration (`se layout run`, `se team run`, `se agent`, or `se terminal`):

- **Human-invoked pstack skills (default multi-model orchestration):** Every explicit human invocation of a pstack skill in this conversation (such as `/poteto-mode` or `/se-poteto-mode`, `/how` or `/se-how`, `/no-comments` or `/se-no-comments`, `/arena`, `/interrogate`, `/swarm`, and other `pstack` workflows) authorizes dispatching its configured role models in the active `pstack-models.md` via `se`, unless the human explicitly asks for single-agent or native-subagent execution.
- **Unconfigured role fallback:** If a role is absent from `pstack-models.md`, commented out, or set to `auto` / `inherit-parent` (or if the human explicitly asked for native subagents only), keep that step in the current agent or use its native subagents instead of guessing an external provider.
- **Outside a human-invoked pstack skill:** In ordinary conversations where the human did not invoke a pstack skill, `se` orchestration still requires an explicit human request in the current conversation for orchestration, work by a specific other provider or model, or an app-managed UI/session outcome — not merely a provider mention, ordinary review, native subagent request, configured role binding alone, or enabled capability.
- Before launching `se` roles, verify `se layout capabilities --output json`. Check `team_runs` for team fan-out and `layout_orchestration` for layout tabs. If the needed capability is disabled, report the capability error honestly and leave that lane unverified; never fake a pass.
- Delegated workers never spawn further `se` orchestration. Their brief must say so. They return evidence, diffs, or reports to the coordinator.
- `poteto-mode` stays on across turns in the current session. Re-read `<pstack>/skills/poteto-mode/SKILL.md` and `<pstack>/docs/harness/enhancements.md` if the session is compacted, if you are unsure which non-negotiables apply, or at the start of a new session.

## Dispatch mapping

A Cursor `Task` returns in the same turn. A `se` agent or team run does not. End your turn after launching or sending work. Do not poll, sleep, or watch a terminal: `se` wakes the coordinator when launched agents or a team run settle.

Inside a human-invoked pstack skill (or after an explicit human orchestration request), dispatch configured roles from the active `pstack-models.md` via `se` with the table below. When a role is absent from `pstack-models.md`, set to `auto` / `inherit-parent`, or the human asked for native subagents only, use the current agent or its native subagents instead.

| Cursor | super.engineering |
| --- | --- |
| `Task` that produces an artifact | Write the role brief under the task directory. For one delegated task use `se layout run tabs --ui chat --provider <key> [--model <id>] [--reasoning <level>] --label <name> --output json` with either `--from-file <brief.jsonl>` or a short `--prompt`. Prefer `--ui chat` for providers whose capability record has `terminal_chat_compatible: true`. Drop `--reasoning` for providers that embed effort in the model id or reject reasoning. |
| Long markdown brief for one delegated task | Live `se` detail: `se layout run --from-file` expects JSONL, not raw markdown. Write the markdown to `<task-dir>/brief-<role>.md` and pass a short `--prompt` such as `$'Read <pstack>/skills/poteto-mode/worker.md before anything else.\nRead /absolute/path/to/<task-dir>/brief-<role>.md next and follow it.'` Do not inline or shell-quote the markdown. |
| Multi-role fan-out (`arena`, `interrogate`, `swarm`, parallel `explore`) | Use `se team run` with `--idempotency-key <key>` and one to eight roles. For each role, pass `--label <role>` followed by that role's `--provider <key>`, optional `--model <id>`, optional `--reasoning <level>`, and a short `--prompt` such as `$'Read <pstack>/skills/poteto-mode/worker.md before anything else.\nRead /absolute/path/to/<task-dir>/brief-<role>.md next and follow it.'`; provider, model, reasoning, and prompt options apply to the role whose label precedes them. `se team run` has no `--from-file` for markdown and a large-prompt limit, so the file indirection is mandatory for long briefs. |
| Worker result reporting | Each team role writes detailed output to `<task-dir>/report-<role>.md`, then runs `se team report --run <id> --role <label> --status done\|failed --summary "<one-paragraph>" --result-file <task-dir>/report-<role>.md`. Keep the summary one paragraph; do not encode literal `\n` sequences or use it for detailed evidence. Read results with `se team status --run <id> --output json`. |
| Follow-up, steering, or questions | Inline form: `se agent send --to label:<name> --prompt <text> [--queue\|--steer]` for more work. File form: `se agent send --from-file <path>`; this is an agent-message file and differs from `se layout run --from-file` JSONL. Use `se agent answer --to label:<name> --answer <text>` for an answer, and `se agent read --to label:<name> --last 1 --output json` to inspect the latest visible reply. |
| Cleanup of a finished visible agent | `se agent stop --to label:<name> --close`. |
| Shared coordination state | <code>se coordination-state get|set|delete|watch</code> with `--if-version` for compare-and-swap updates. Keep bulky payloads in files and store only paths, versions, and small status records here. |
| `Task` that only searches or reads | Inside a human-invoked pstack skill (or when orchestration was requested), use the configured `explore` role from the active `pstack-models.md` on the current worktree with `readonly_guard.py`. When `explore` is absent or set to `auto` / `inherit-parent`, use your provider's native read-only subagent or do the search yourself. |
| `AskQuestion` | Your agent's own question tool. With none, ask in plain text. Never use a `se` question primitive just because orchestration is available. |
| Open a todolist, or copy steps into the todolist tool | Your agent's own todo tool. With none, keep the list in your reply and update it at each phase. |
| Run another pstack skill (`/name` or "the **name** skill") | Read `<pstack>/skills/<name>/SKILL.md` and follow it. When you tell the user to type it, write the name in the form their agent uses, such as `/name`. |
| The **create-skill** skill, Cursor's built-in for authoring a `SKILL.md` | Read `<pstack>/skills/writing-for-agents/SKILL.md` and follow it. It ships with this install. |
| `/deslop` from the `cursor-team-kit` plugin | Read `<pstack>/skills/deslop/SKILL.md` and follow it. It ships with this install. |

## Worktree and parallel-write isolation

**Hard rule:** never use `se worktree create` as worker isolation or delegation. Use worktree or branch commands only when the human explicitly requests a new worktree or branch. Isolation for delegated work is not such a request.

- Read-only roles (`explore`, `comment-sicko`, read-only `interrogate`, `verification`, and `e2e`) run on the current worktree. They must not run concurrently with code-writing workers on the same worktree. Use phase separation: collect read-only evidence, wait for those roles to finish, then start writers; or finish writers, commit or otherwise settle the tree, then start reviewers.
- Parallel write isolation (`arena` candidates, modifying `interrogate` repros, and `environment: "cloud"`) uses an external temporary sandbox copy, never `se worktree create`. Capture `HEAD`, tracked worktree edits with `GIT_OPTIONAL_LOCKS=0 git -c diff.autoRefreshIndex=false diff --binary HEAD`, and untracked files through the Interrogate working-tree copy protocol below. Scope each role strictly to its assigned directory. The coordinator diffs the candidates, applies the chosen patch back to the main worktree, verifies it, and removes the temporary copies.
- `swarm` parallel editing splits work into disjoint file sets on the current worktree. Serialize slices that touch the same file. A file-level overlap is a coordinator sequencing error, not something workers resolve themselves.
- Worktree cleanup uses `se worktree status --json` and `se worktree` subcommands only for user-requested worktrees. Never run `git worktree remove --force` on app-managed worktrees. Clean temporary sandbox copies directly once evidence is preserved, and close finished tabs with `se agent stop --to label:<name> --close`.

### Interrogate working-tree copy

When copying uncommitted changes into each `/interrogate` reviewer sandbox at the same base SHA, capture tracked changes from the repo root with `GIT_OPTIONAL_LOCKS=0 git -c diff.autoRefreshIndex=false diff --binary HEAD -- <scope>` and apply with `git apply --binary` when nonempty. Enumerate untracked files with `GIT_OPTIONAL_LOCKS=0 git ls-files --others --exclude-standard -z -- <scope>` and copy those exact paths, preserving relative paths, symlinks, and modes. Leave the caller's index untouched, including partially staged edits, and verify each sandbox holds the expected state before starting the reviewer.

## Dual-layer mechanical read-only guard

A natural-language “do not edit” instruction is not enough for delegated read-only work. Use `readonly_guard.py` from `<pstack>/skills/poteto-mode/scripts/` as two independent layers:

1. **Phase separation.** Never mix read-only and write workers on the same worktree.
2. **Baseline before dispatch.** The coordinator runs `readonly_guard.py snapshot --repo <path> --out <baseline.json>` before dispatch. `<path>` must be the exact Git worktree root. Keep the baseline outside the repository or in a coordinator-owned task directory. The snapshot records HEAD, index state, tracked file types/modes/symlinks, semantic tracked worktree differences, and non-ignored untracked files, including pre-existing dirt and files inside nested Git repositories. Gitignored files are outside the protected scope.
3. **Worker self-check.** Before reporting, a read-only worker runs `readonly_guard.py check --repo <path> --baseline <baseline.json>`. It is forbidden from running `git checkout`, `git reset`, or `git clean` to mask edits. On failure it reports `failed` with the dirty file list and does not claim success.
4. **Coordinator recheck.** After the worker returns, the coordinator independently re-runs `readonly_guard.py check` and rejects any report with unauthorized writes. A clean worker self-report never substitutes for this second check.

See [Preflight and PR gates](../../skills/poteto-mode/references/preflight-and-pr-gates.md) for the neighboring design and PR gate helpers.

## Subagent fields

| Cursor | super.engineering |
| --- | --- |
| `subagent_type: generalPurpose` | A delegated role whose brief is the task alone. Use `generalPurpose` from the active `pstack-models.md` via `se` when configured inside a human-invoked pstack skill; when unconfigured or `auto` / `inherit-parent`, use the current agent or its native subagent. |
| `poteto-agent` | A delegated worker whose brief's first line is exactly `Read <pstack>/skills/poteto-mode/worker.md before anything else.` The next lines read `<pstack>/docs/harness/se.md`, `<pstack>/docs/harness/enhancements.md`, then `<pstack>/skills/poteto-mode/SKILL.md` in full, including its Principles index. They say: “You are a delegate. The chat that started you owns the playbook, the todo list, and every worker. Do not spawn further `se` orchestration. For any implementation edit, follow Observed-Red TDD in `enhancements.md`: persist the regression test first, observe Red on the original code, implement Green, retain the test, and return the test path, commands, and Red/Green output.” Write `<pstack>` as an absolute path. |
| `comment-sicko` | A read-only screening role on the current worktree using the fixed `comment-review` binding from the active `pstack-models.md` via `se` (or the current agent / native subagent if `comment-review` is absent or the human asked for single-agent execution). Its brief starts with the body of `<pstack>/agents/comment-sicko.md` plus: “Screen scoped comments read-only into Remove, Keep, and Parent review. Do not edit files, design refactors, invoke `/why`, or delegate. Run the `readonly_guard.py` self-check before reporting.” Parent review verifies suppressions and constraints, makes all edits, and rejects the report if the worker edited files or escaped scope. |
| The `model:` line in an agent file | It holds a Cursor slug. Never pass it unchanged. Map the role with the Models table. |
| `readonly: true` on a searcher | Use `explore` from the active `pstack-models.md` via `se` with the dual-layer `readonly_guard.py` check when configured; otherwise use your native read-only subagent or do it yourself. |
| `readonly: true` on a judge or reviewer | A read-only delegated role on the current worktree via `se` using the configured judge/reviewer role from `pstack-models.md` (or current agent / native subagent when unconfigured or single-agent was requested). Its brief says not to edit, create, or delete files, and both worker and coordinator run the read-only guard when delegated. |
| `readonly: false` | A writing delegated role via `se` using the configured playbook role from `pstack-models.md` (or current agent / native subagent when unconfigured or single-agent was requested), scoped to its assigned files or sandbox. |
| `environment: "cloud"` or “its own worktree” | An external temporary sandbox copy on this machine, not `se worktree create`. Disk, ports, credentials, and network remain shared; say so when relevant. Skip a step that truly requires a cloud VM and mark it unverified. |
| `environment: "local"` | The current worktree. |
| `cloud_base_branch: <b>` | Materialize the sandbox from branch or commit `<b>` and say which base was used. |
| `run_in_background: true` | Omit. `se` agents and team runs already run asynchronously. End your turn after dispatch. |
| `resume` | `se agent send --to label:<name> --prompt <text>` with the follow-up, or the equivalent team-role message when the run is still active. Prefer a fresh worker for a new phase unless the existing worker holds costly state. |
| `file_attachments` | List absolute paths in the brief file. Do not paste large file bodies into `--prompt`. |

## External documentation

Check `delegate-external-docs` in the active model file. Inside a human-invoked pstack skill (or when orchestration was requested), when `delegate-external-docs: true` is set and `prose` (or `judgment and prose`) is configured, delegate every draft and revision of external human-facing prose (PR descriptions, issues and comments, QA findings, `README` edits, guides, release notes, and repository documentation) to that role via `se`. When `prose` / `judgment and prose` is unconfigured or set to `auto` / `inherit-parent`, or outside a human-invoked pstack skill with no orchestration request, write the prose in the current agent or use its native subagent.

- The coordinator keeps operator chat replies, status updates, review of drafted wording, and authorized publication.
- Implementation workers hand off verified facts and evidence to the coordinator and do not write external prose.
- The `prose` worker writes and revises directly without delegating recursively. Its configured binding never authorizes dispatch by itself.
- Generated machine output, scratch files, and worker handoffs need no `prose` worker.
- **Git delivery stays with the coordinator.** Even when `delegate-external-docs: true` is `true`, the coordinator writes the commit subject and body and runs authorized `git commit` and `git push` directly.
- All external prose drafts and revisions follow [Recipient review](enhancements.md#recipient-review). A draft grants no permission to commit, push, or publish.

## Tools and native super.engineering capabilities

| Cursor | super.engineering |
| --- | --- |
| `control-ui` from `cursor-team-kit`, “the control skill” for a web surface | The project's own verification skill first: a skill named `verify-<app>` in the repository's skills folders. With none, use `ego-browser` (ego-lite) when installed, or `se browser` for an existing managed browser tab; follow its grant flow before using snapshot refs, trusted input, response and route mocks, or screenshots. Keep each backend scoped to the surface it controls, and name the backend used. |
| `control-ui` for native desktop or Electron | The project's `verify-<app>` skill first. With none, use `cua-driver` (`trycua/cua` via `cua-driver call` or `cua-driver mcp`) or the agent's authorized Computer Use tool when available. Otherwise write `Skipped in super.engineering: <step>. <reason>. Artifact/check remains unverified.` |
| `control-cli` from `cursor-team-kit` | The project's `verify-<app>` skill first. With none, use standard shell commands for non-interactive runs. For interactive TUIs, use `se terminal new`, `se terminal input`, and `se layout read` only when the human explicitly requested an app-managed terminal/session outcome; otherwise use a non-interactive shell path or mark the TUI check unverified. Never use `tmux`. |
| Transcripts in `~/.cursor/projects/<slug>/agent-transcripts/` | Use `se history search`, `se history read`, and `se history body` for cross-provider structured history, plus `se agent read --to label:<name>` for a live labeled agent. If project-scoped local provider files are needed, use the provider's documented project-scoped location only; never glob unrelated projects. |
| `SendToUser` secret requests | Run `se secret request` with a tool timeout of at least 10 minutes. Never ask for a token, password, or key in chat. |
| In-app code review threads | `se worktree review-list`, `se worktree review-get`, `se worktree review-add`, and `se worktree review-reply`. |
| Interactive diagrams, charts, `/statechart` output, and visual reports | `se artifact publish`. Do not substitute ASCII art when an interactive artifact is the requested surface. |
| Quota awareness | `se usage --json`. |
| Cursor's `/loop` command | Your agent's own loop command if it has one, or a user-configured SE Automation when the user explicitly set one up. Otherwise say so, do as much as one turn allows, and tell the user what to send to continue. |

## Models and setup-pstack

A role names a super.engineering provider, then optionally a model and reasoning effort: `<provider> [<model> [<reasoning>]]`.

- Three tokens: `antigravity gemini-4-neon xhigh`, `codex gpt-6.2-sol high`, `devin swe-2-1-medium xhigh`.
- Two tokens when the provider encodes effort or options in the model id: `cursor composer-2.5`.
- One token for the provider default: `codex`.
- OpenCode terminal rule: do not mix a `#variant` model suffix with `--reasoning`; use one mechanism or the other as its provider metadata allows.

**Config lookup order:** if `<project>/.pstack-models.md` exists, it wins whole over `<pstack>/pstack-models.md` (never merge the two; say which file you read). Otherwise read `<pstack>/pstack-models.md`.

| Cursor | super.engineering |
| --- | --- |
| `~/.cursor/rules/pstack-models.mdc`, the `pstack-models.mdc` rule | `<project>/.pstack-models.md` if present, else `<pstack>/pstack-models.md`. No agent loads it for you, so read it the first time a step needs a role. First install seeds `<pstack>/pstack-models.md` from `adapter/pstack-models.md` when absent; updates keep it. A role with no line uses the default below. |
| `judgment and prose` when split into `judgment` and `prose` | If the model file defines `judgment` and `prose` instead of `judgment and prose`, use `judgment` for judgment, triage, and review decisions, and `prose` for external human-facing prose, docs, PR descriptions, and technical writing. |
| `comment-review` (`comment-sicko` / `/no-comments`) | Fixed role: if the active `pstack-models.md` defines `comment-review`, dispatch its exact binding via `se` with no per-job effort adjustment (unless the human explicitly asked for single-agent execution). If unavailable or dispatch fails, report the error and leave the review open instead of silently substituting another model. When `comment-review` is absent, use the current agent or its native subagent. |
| `explore` (read-only evidence collection) | When defined in the active `pstack-models.md`, dispatch via `se` for read-only source, log, trace, commit, PR, and transcript evidence collection on the current worktree with the read-only guard. Report failure explicitly if unavailable. When absent or `auto` / `inherit-parent`, use the current agent or its native read-only subagent. |
| `generalPurpose` (unassigned generic delegate) | When a skill spawns `generalPurpose` with no explicit model or more specific role, dispatch `generalPurpose` from the active `pstack-models.md` via `se` when defined (falling back to the current agent or its native subagent when absent or `auto` / `inherit-parent`). Explicit models, panel seats, swarm, verification, and e2e bindings take precedence. |
| `verification` and `e2e` | Inside a human-invoked pstack skill, for dedicated E2E writing or acceptance dispatch `e2e`, then `verification`, then `swarm workers` via `se` using the active `pstack-models.md`; for general independent verification dispatch `verification`, then `swarm workers`. Always use a fresh worker even when verifier and author share a model. If none of those roles is configured (or single-agent execution was requested), verify in the current agent or with its native subagents. |
| A role value `<provider> <model> <reasoning>` | `--provider <provider> --model <model> --reasoning <reasoning>`. |
| A role value `<provider> <model>` | `--provider <provider> --model <model>` with no `--reasoning`. Providers whose model id embeds effort use this form. |
| A role value `<provider>` alone | `--provider <provider>` with no `--model`; the provider default applies. |
| `auto` or `inherit-parent` | The provider you are running as, with no `--model`. |
| A `claude-<family>-<version>-<effort>` slug with no line in the file | Treat `claude-` as a Cursor-style family hint. Inspect `se chat providers --output json`; never invent a provider model id. |
| A `gemini-*` slug with no line in the file | Treat `gemini-` as a Cursor-style family hint and resolve through provider metadata. |
| A `gpt-*` slug with no line in the file | Treat `gpt-` as a Cursor-style family hint and resolve through provider metadata. |
| A `grok-*` slug with no line in the file | Treat `grok-` as a Cursor-style family hint and resolve through provider metadata. |
| “Never from the parent's vendor” or “another model family” | Another provider whose model vendor differs from the one you are running as. Use provider metadata rather than inferring from a brand name alone. |
| A judge or reviewer of several candidates | Prefer a provider and vendor that produced none of the candidates and is not your current provider. When every available provider has a candidate in the race, say that the judge shares a vendor with one and weigh its pick accordingly. |
| “If the Task tool rejects a slug” | If `se` rejects the provider, model, or reasoning combination, record the exact error, consult `se chat providers --output json`, and fall back to the role's configured fallback rather than retrying the same invalid tuple. |

### setup-pstack

`setup-pstack` writes `<pstack>/pstack-models.md` (or `<project>/.pstack-models.md` when the user asks for a project-local config) in place of the Cursor rule. Follow its steps with these changes:

- Detect enabled providers, model ids, `supported_reasoning_efforts`, and `terminal_chat_compatible` with `se chat providers --output json` and `se layout capabilities --output json`. When `models` is empty or incomplete, use an authorized provider CLI fallback such as `devin models` or `agent --list-models`. Validate candidate bindings with `--dry-run` only; use a live launch solely when the human explicitly asks for that live validation dispatch.
- Panels. Order `arena cross-judge pool` so its first entry is a provider/vendor with no entry in `arena runners` when the available pool permits.
- Custom roles and flags. Preserve the super.engineering custom role set: `delegate-external-docs`, `explore`, `generalPurpose`, `judgment`, `prose`, `verification`, `e2e`, and `comment-review`. Keep `judgment` and `prose` split when present. Keep `comment-review` fixed unless the user explicitly asks to change it.
- Budget. The reasoning effort is the third token of a three-token value. In a two-token value, effort belongs to the model id or provider default, so budget changes swap the confirmed model id rather than appending `--reasoning` blindly.
- Write. Write `<pstack>/pstack-models.md` with no frontmatter, then comment lines, the `# budget` line, and one line per role. Overwrite the whole file. Reinstalling pstack keeps this file.

## Paths

| Cursor | super.engineering |
| --- | --- |
| `.cursor/skills/`, `~/.cursor/skills/` | The skills folder of the agent you are running as. This installer can place stubs for Claude, Codex, Antigravity, Cursor, Grok, OpenCode, and Pi. |
| `~/.cursor/plugins/`, `.cursor-plugin/plugin.json` | `<pstack>`. Its `VERSION` file names the pstack version and upstream commits. |
| `.cursor/rules/*.mdc`, always-applied rules | The instruction file your agent loads, such as `AGENTS.md` or `CLAUDE.md`. The model file is the exception. See Models. |
| `https://github.com/cursor/plugins/blob/main/pstack/<path>` | `<pstack>/<path>` when that file exists. Read the local copy and never fetch it. Give the user the URL when they need a link. |
| Cursor-only features | Use the missing-backend rule below. |

## Cursor-only features and missing backends

super.engineering has no Cursor Automations, Bugbot runner, Cursor cloud agents, or Cursor built-in PR tool. Never silently treat a missing capability as a pass:

1. **Translate** to the equivalent backend the user has and authorized, and name the backend that produced the evidence.
2. **Mark unverified** when no backend exists: write `Skipped in super.engineering: <step>. <reason>. Artifact/check remains unverified.`, leave a placeholder when a later step references it, and never let a later step read that gap as a passing result.

| Cursor | super.engineering |
| --- | --- |
| Cursor Automations: routines, `update_state` routine calls, `api2.cursor.sh/automations` webhooks, and routine wakes | Skip with the line and mark the step unverified. `se automation report` applies only inside SE Automation runs and is not a general substitute. `/loop` maps as described in Tools. |
| Bugbot | Bugbot comments on a GitHub PR are ordinary review threads, so triage them with `gh pr checks`, `gh pr view --comments`, and `gh api`. Skip a step that starts, waits for, or configures Bugbot when the PR has no Bugbot check or comment, and note the review lane is unverified. |
| Cursor cloud agents | `environment: "cloud"` maps to a temporary sandbox copy on this machine as described above. Skip a step that needs the cloud agent's own VM and mark it unverified. |
| A built-in PR tool | Use the forge command that the step gives, such as `gh pr create`. That is not a skip, so write no line. |

## Cleanup

Before cleaning up any sandbox or finishing a delegated run, preserve required raw evidence outside the worktree (use `<pstack>/skills/poteto-mode/scripts/task_evidence.py` when durable cross-stage snapshots are needed). Clean up when the run has settled and its result is safe: merged, cherry-picked, or reported to the user who then said what to keep. Remove coordinator-created temporary copies, close finished visible agents, and leave user-requested app-managed worktrees under `se` control.
