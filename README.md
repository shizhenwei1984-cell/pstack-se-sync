# pstack for super.engineering (Upstream Sync)

Community build of Lauren Tan's [pstack](https://github.com/cursor/plugins/tree/main/pstack), adapted from the Orca port lineage for [super.engineering](https://super.engineering). It installs pstack skill stubs for Claude Code, Codex, Antigravity, Cursor, Grok, OpenCode, and Pi, with a super.engineering adapter for explicit cross-provider orchestration. See [NOTICE.md](NOTICE.md) for attribution and [tree/VERSION](tree/VERSION) for the exact upstream revisions.

The bundle is zero-npm-dependency: the installer uses Node's standard library, and its Python helpers use Python's standard library.

## Install

Requires Node 20 or newer. From a checkout or package installation, run:

```sh
node scripts/place.mjs install
# or, when the package bin is on PATH:
pstack-se install
```

The installer stores the full bundle in `~/.pstack-se-sync` and adds one small stub per skill to the skill directories of agents already set up on the machine. It preserves existing skill folders created by another installer or by you. A folder owned by the Orca installer (`.pstack-orca-sync.json`) is never overwritten; use a prefixed installation when you want both families side by side:

```sh
pstack-se install --prefix se-
pstack-se status
pstack-se uninstall --prefix se-
```

With `--prefix se-`, installed folders and skill names look like `se-poteto-mode`, while each stub marker still names the canonical source skill (`poteto-mode`) for doctor checks. The installer records the active prefix in `~/.pstack-se-sync/INSTALL.json`. Plain `pstack-se status` counts placed stubs across every prefix and reports the active prefix; `pstack-se status --prefix se-` filters that count. A mismatched uninstall prefix is protective rather than destructive: it removes nothing, keeps the bundle and any WSL registration, and tells you which prefix to pass.

Check an install without writing anything:

```sh
node scripts/doctor.mjs --home "$HOME"
```

`doctor` exits 0 when every stub is present and current, 1 for broken, missing, mixed, corrupt, or stale stubs, and 2 for bad arguments. It reports Orca-owned stubs only as an informational hint unless they are mixed with a pstack-se marker, which is a conflict.

On Windows, install also checks WSL distributions for agent folders in the default Linux user's home. Each matching distribution gets its own bundle and Linux paths in its skill entries. Status and uninstall include recorded WSL installations. Docker Desktop distributions are skipped. An explicit CLI `--home` limits placement to that folder.

The shipped update path is to run the installer again, with the same prefix when one was used:

```sh
pstack-se install [--prefix <prefix>]
```

Reinstalling preserves your edited `pstack-models.md`. The internal refresh helper also preserves the recorded active prefix when its optional prefix argument is omitted; it refreshes only running WSL distributions.

## super.engineering adapter

The [super.engineering adapter](adapter/se.md) maps Cursor-specific names to documented `se` commands. It keeps ordinary single-agent work on native subagents, uses `se layout` or `se team` only when the human explicitly asks for pstack orchestration or cross-provider/model work, forbids delegated workers from spawning more orchestration, and maps parallel-write isolation to external sandbox copies rather than app-managed worktrees.

The adapter also defines the dual-layer read-only guard. Coordinators snapshot a repository with `readonly_guard.py` before dispatch; read-only workers self-check before reporting; coordinators independently recheck afterward. `--repo` must be the exact Git worktree root. The protected scope is HEAD, the index, every tracked file's type/symlink target/executable bit, semantic tracked worktree differences, and every non-ignored untracked file or symlink, including files inside nested Git repositories. Gitignored files are outside the protected scope. The helper is Python 3.10+ stdlib-only, uses non-writing Git invocations, and is copied into `tree/skills/poteto-mode/scripts/readonly_guard.py` with executable mode.

## Upstream releases

GitHub Actions checks Cursor's pstack source every hour. When its commit changes, the workflow rebuilds the bundled skills, checks the generated tree, runs Node and Python tests, and tests the installer in isolated home directories with both default and `--prefix se-` placement. Passing updates increment this package's patch version and push a new tag. A failed check leaves the published tag intact. You can run the same check manually from the Actions tab.

This package's version tracks its releases. The pstack version itself lives in [tree/VERSION](tree/VERSION). The five Matt Pocock skills stay at the recorded revision until changed intentionally.

## Rebuild locally

Use checkouts of `cursor/plugins` and `mattpocock/skills` at the commits you want to package.

```sh
node scripts/build-tree.mjs ../cursor-plugins ../mattpocock-skills
node scripts/build-tree.mjs ../cursor-plugins ../mattpocock-skills --check
node --test scripts/policy.test.mjs scripts/refresh.test.mjs
python3 -m unittest tests/test_readonly_guard.py tests/test_design_preflight.py tests/test_pre_pr_gate.py -v
```

See [LICENSE](LICENSE) and [NOTICE.md](NOTICE.md) for licensing and upstream authorship.
