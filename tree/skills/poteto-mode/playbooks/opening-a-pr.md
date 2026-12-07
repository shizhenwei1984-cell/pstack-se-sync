### Opening a PR

Invoked at the end of every other playbook.

Work from a git worktree off trunk, and keep unrelated work out of it. Rebase into small, landable commits. Run `/deslop` from `cursor-team-kit` over the diff before commit.

Title: `type(scope): subject`, naming a real symbol when one carries the change. Body: a one-minute briefing under 40 lines with these `##` headings in order, dropping empty ones: `## Why`, `## What changed`, `## Scope`, `## Tradeoffs` (only rejected alternatives a reviewer would otherwise ask about), `## Blast Radius`, `## Verification`.

Stack follow-ups by base branch. Open PRs ready, through the run's PR tool with `draft: false`. Without one, use `gh pr create` without `--draft`, or `origin pr create --status open` when Origin's CLI resolves the repository. Run `pre_pr_gate.py check` from [Preflight and PR gates](../references/preflight-and-pr-gates.md) before `gh pr create` and require a pass for the HEAD you are opening. Pass the required review receipt and interrogate flags when the change calls for them, and supply the formatter, schema check, and contract evidence when they apply. When `delegate-external-docs: true` is set, delegate drafting and revising the PR description to the `prose` role while keeping commit messages, `git commit`, `git push`, and authorized PR creation/edits with the coordinator. Apply **Recipient review** before every authorized write and again on the published PR text, and follow **CI handoff** for the pushed HEAD per `docs/harness/enhancements.md`. Opening a PR does not start persistent review/conflict babysitting. Use delegated `se` roles only when the human explicitly requested orchestration; otherwise use the current agent or its native read-only subagent or native subagents.
