# Install

Copies `tree/` to `<home>/.pstack-se-sync` and writes one stub folder per skill into each agent's skills folder.

## Sub-features

- Only agents whose home folder exists get stubs. The summary line for the others says `agent not found, nothing placed`.
- Each stub folder holds `SKILL.md` and `.pstack-se-sync.json`. The marker stores the installed version, canonical source `skill`, and `prefix`. For Codex, a skill marked `disable-model-invocation: true` also gets `agents/openai.yaml`.
- Each stub names the pstack home by absolute path, with forward slashes, and points at `docs/harness/se.md` plus the canonical skill file.
- With `--prefix se-`, placed folders, frontmatter `name:`, and H1s are prefixed (`se-poteto-mode`) while marker `skill` remains canonical (`poteto-mode`).
- Reinstalling replaces the copy and active stubs, retires owned stubs from an older prefix or retired skill set, and leaves `<home>/.pstack-se-sync/pstack-models.md` byte for byte as it was.
- `--dry-run` reports the same counts and writes nothing.

## How to get to it (user POV)

`node scripts/place.mjs install` after downloading or installing the CLI package. Use `--home` only for an isolated test home.

## Driving it with the CLI

```text
node HOME_SH new claude codex opencode pi
node scripts/place.mjs install --home <home>
node HOME_SH snapshot <home>
```

Proof of a working install: the summary says every present agent received the number of skill directories in `tree/skills`; the snapshot has that many `dir` lines directly under each present agent's skills folder; `<home>/.pstack-se-sync/VERSION` exists; and the path inside any stub's `SKILL.md` resolves to an existing file.

For the prefix claim, run `node scripts/place.mjs install --home <home> --prefix se-` in a fresh scratch home and inspect `.claude/skills/se-poteto-mode/SKILL.md` and `.pstack-se-sync.json`.

For the reinstall claim, write any text to `<home>/.pstack-se-sync/pstack-models.md`, install again, and compare that file's line in the two snapshots.

## Gotchas

- The count follows `tree/skills`. When a source adds or drops a skill, read the expected number from `ls tree/skills`.
- A relative `--home` is resolved against the current directory, so run from the repository root.
- Codex stubs go in `.agents/skills`, not `.codex/skills`, although the agent's home folder is `.codex`.
- OpenCode and Pi agent homes are `.config/opencode` and `.pi`; their skills roots are `.config/opencode/skills` and `.pi/agent/skills`.

On Windows, the target runner also installs into each eligible WSL default user's home. Run `node --test scripts/refresh.test.mjs` for isolated WSL discovery, placement, refresh, and removal checks. The CLI scratch-home drive targets only the supplied home.
