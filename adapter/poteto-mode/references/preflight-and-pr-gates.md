# Preflight and PR gates

Run these scripts from `<pstack>/skills/poteto-mode/scripts/` with Python 3.10 or newer. They use the standard library, Git for repository checks, and `gh` for live forge checks. Both CLIs print JSON. Use `--json` for compact output. Exit 0 means pass or an explicit pre-PR skip, 1 means a gate failed, and 2 means a usage error or inputs could not be checked. See `--help` on each subcommand for its flags.

## Design preflight

Run `design_preflight.py all --manifest design-preflight.json --json` before locking PR splits from a design document. Keep the report with the design evidence. Include every check that applies. Resolve failed findings and rerun the affected checks before settling the split.

| Subcommand | Inputs and evidence |
| --- | --- |
| `drift` | Give `--repo`, `--base`, `--remote`, `--branch`, comma-separated `--paths` and `--symbols`. The script fetches the named branch into its remote tracking ref and checks watched paths for commits and added diff lines for literal symbol matches. Use `--no-fetch` to check the existing tracking ref. Use an empty list for a watch that does not apply. |
| `forge-hosts` | Give `--repo-name owner/repo`, `--target-host` and comma-separated `--hosts`, including the target. Use `--fixture hosts.json` for offline replay. The target must exist and be active. Every other active host must have an equal or earlier push time. A missing push timestamp sorts before a dated push. |
| `routes` | Repeat `--template` for each CloudFront template and give `--scope`. JSON and CloudFormation block-style YAML are supported. Classify `DefaultCacheBehavior` as `*`. For `!Sub` use the template text with placeholders, and for `!Ref` use `!Ref ParameterName`. JSON supports `Fn::Sub` and `Ref`. Provide a JSON export for unsupported YAML structures or dynamic behavior lists. |
| `callers` | Give comma-separated `--roots`, a line-oriented Python regex as `--pattern`, and `--disposition`. Roots need distinct directory names. The scan skips `.git`, `node_modules`, additional directory names in `--exclude-dirs`, symlinks and non-UTF-8 or NUL-containing files. Matches use `<root-name>/<relative-file>` with 1-based line numbers. |

Each check reports `check`, `passed`, `issues`, `details` and `error` (null when the check ran). `all` reports those results under `checks` by check name. If a check encounters an input error, the consolidated exit code is 2.

Use any non-empty subset of these manifest entries. Paths in a manifest are relative to that manifest. List options accept arrays in JSON and comma-separated strings where the CLI accepts them.

```json
{
  "drift": {
    "repo": "./edge", "base": "<design-base-sha>", "remote": "origin", "branch": "main",
    "paths": ["infra/edge.yml"], "symbols": ["resolveTenant"], "no_fetch": false
  },
  "forge_hosts": {
    "repo_name": "team/edge", "target_host": "github.example.com",
    "hosts": ["github.example.com", "github.com"], "fixture": "hosts.json"
  },
  "routes": {"templates": ["edge/infra/edge.yml"], "scope": "route-scope.json"},
  "callers": {
    "roots": ["./service"], "pattern": "tenant\\.example/(api/v2|v2/)",
    "disposition": "caller-disposition.json", "exclude_dirs": ["vendor"]
  }
}
```

- `hosts.json` maps hostnames to repository metadata. Example `{"github.example.com":{"exists":true,"archived":false,"pushed_at":"2026-01-01T12:00:00Z","html_url":"https://github.example.com/team/edge"},"github.com":{"exists":false}}`.
- `route-scope.json` classifies exact pattern strings. Example `{"included":["*","/api/v2/*"],"excluded":[{"pattern":"/assets/*","reason":"Static assets bypass the API"}]}`.
- `caller-disposition.json` matches exact file names or directory prefixes by path segment. Each matched file needs a status of `allowlisted`, `private_only` or `out_of_scope` and a non-empty reason. Example `{"dispositions":[{"match":"service/src/client.py","status":"allowlisted","reason":"Uses the approved service identity"}]}`.

## Read-only guard

Run `readonly_guard.py snapshot --repo <path> --out <baseline.json>` before dispatching a delegated read-only worker. The helper needs Python 3.10 or newer, uses only the standard library and Git, and never mutates the repository. `--repo` must resolve to the exact Git worktree root; a subdirectory exits 2 with `repo_not_root` so a caller cannot accidentally guard only part of a repository. Git subprocesses run with `GIT_OPTIONAL_LOCKS=0` and `diff.autoRefreshIndex=false`, so even a stat-only change cannot refresh `.git/index`. Keep the baseline in a coordinator-owned task directory outside the repository when possible.

The protected scope is HEAD, the index, every tracked file's type/symlink target/executable bit (including mode-only changes under `core.filemode=false`), semantic tracked worktree differences, and every non-ignored untracked file or symlink. Untracked directories that Git summarizes as a single entry, including nested Git repositories, are walked recursively. Gitignored files and directories are outside the protected scope; build caches and dependency directories normally belong there.

The worker runs `readonly_guard.py check --repo <path> --baseline <baseline.json>` before reporting. It must not run `git checkout`, `git reset`, or `git clean` to mask edits. If the check exits 1, the worker reports `failed` with the violation list. The coordinator independently runs the same `check` command after the worker returns and rejects the report if unauthorized writes remain. Exit 0 prints `{"ok":true,"violations":[]}` when the repository still matches the baseline, including any dirt that was present before dispatch; exit 2 is a usage, repository, or baseline input error.

## Pre-PR gate

Run `pre_pr_gate.py check --repo . --base origin/main --json` before `gh pr create`. Use the intended PR base. Supply the project formatter and schema checks as applicable through `--format-check-cmd` and `--schema-check-cmd`. These execute trusted shell commands in `--repo` and report the exit code and output. The command checks committed changes from the merge base and staged changes relative to HEAD. New or changed symlinks require exact repo-relative paths in `--allow-symlinks`. Added `nullable: true` or `| null` in YAML, JSON, and TypeScript files requires `--contract-evidence` pointing to a non-empty file.

Use `--require-review --require-interrogate-fields --review-receipt receipt.json` for the independent review gate on multi-repo, security, access-control, and API contract changes. The receipt's full commit ID must match HEAD. Record distinct `author_model` and `reviewer_model`, or record `"independent":true` and a non-empty `reviewer_id` or `dispatch_id` when model identities are unavailable. Each probe field is a non-empty list describing what was checked and what the reviewer found.

```json
{
  "reviewed_head": "<full-head-sha>",
  "author_model": "<author-model>",
  "reviewer_model": "<fresh-reviewer-model>",
  "design_premises_challenged": ["Probed authentication on the existing proxy path"],
  "skipped_lifecycle_hooks": ["Verified headers and logging on the early response"],
  "adjacent_routes_checked": ["Checked /v2/jobs alongside /v2/status"]
}
```

The report includes `passed`, `skipped`, the resolved `base` and `head`, and per-check results in `checks`. An explicit skip via `--allow-skip-reason` or `SKIP_PRE_PR_GATE_REASON` exits 0 and records a warning with `skipped: true` and `skip_reason`.

### Optional shell hook

Example Claude Code settings entry. Substitute the absolute script path.

```json
{
  "hooks": {
    "PreToolUse": [{
      "matcher": "Bash",
      "hooks": [{"type":"command","command":"python3 /absolute/path/pre_pr_gate.py hook-pre-tool-use"}]
    }]
  }
}
```

The hook reads the tool payload from stdin. It returns `{}` immediately when the command has no direct `gh pr create` invocation. For a PR command, set the shell tool's working directory to the PR worktree. The hook reads `PRE_PR_GATE_CONFIG` as inline JSON or a path, or uses `.pre-pr-gate.json` from the Git root. A config uses `check` option names with underscores and omits `repo` and `json`. Relative gate paths resolve from the Git root. With no config, the hook uses `refs/remotes/origin/HEAD` and the always-on checks. Set a base explicitly when the PR uses another branch. Use trusted config when enabling shell commands.

```json
{
  "base": "origin/main",
  "require_review": true,
  "require_interrogate_fields": true,
  "review_receipt": ".local/pr-review.json",
  "allow_symlinks": []
}
```

The hook exits 2 with a deny report and a reason on stderr when blocked. Cursor's `preToolUse` Shell matcher also supports exit 2 blocking. Antigravity's `PreToolUse` uses the `run_command` matcher and requires an explicit decision on exit 0. Wrap the command below for that client. The same wrapper pattern can return Cursor's `permission` field if a Cursor setup requires an explicit allow on success. [Claude Code hooks](https://code.claude.com/docs/en/hooks) · [Cursor hooks](https://cursor.com/docs/hooks) · [Antigravity hooks](https://antigravity.google/docs/hooks)

```sh
if python3 /absolute/path/pre_pr_gate.py hook-pre-tool-use >/dev/null; then
  printf '%s\n' '{"decision":"allow"}'
else
  printf '%s\n' '{"decision":"deny","reason":"Pre-PR gate blocked the command. See the hook log."}'
fi
```

Use the explicit `check` command for PRs created through aliases, scripts, or other entry points outside the hook's shell command matching.
