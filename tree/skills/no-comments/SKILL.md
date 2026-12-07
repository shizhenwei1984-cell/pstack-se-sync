---
name: no-comments
description: "Spawn Comment Sicko, fix accepted findings, and offer encodings for claimed constraints."
disable-model-invocation: true
---

# No comments

In super.engineering, read [the super.engineering adapter](../../docs/harness/se.md) once per session before you follow this skill. It maps the Cursor names in pstack skills to super.engineering operations in docs/harness/se.md.

Spawn Comment Sicko. Act on accepted findings.

Defer to Comment Sicko's fresh perspective.

## Scope

Use the caller's files or diff. Otherwise use the current diff against the base branch, default `main`, including the working tree.

## Steps

1. Spawn one read-only `comment-sicko` worker on the current worktree (so it sees uncommitted changes) with the dual-layer `readonly_guard.py` check using the fixed `comment-review` role from the active model file with no per-job effort adjustment. If `comment-review` is unavailable or fails, report the error and leave the review open without silently substituting another model.
2. Review the worker's proposed dispositions (`Remove` / `Keep` / `Parent review`) against the scoped code. Audit missed lint and TypeScript suppressions (`eslint-disable`, `@ts-expect-error`). Verify safety, correctness, concurrency, and external or platform constraints before deleting anything, and keep a comment while a consequential constraint is unresolved. If the worker edited files or escaped scope, reject its report and leave the screening open. Use delegated `se` roles only when the human explicitly requested orchestration; otherwise use the current agent or its native read-only subagent or native subagents.
3. Fix trivial accepted flags directly by deleting a dead path, dropping a parameter, or using the real API. If any fix needs a shape, run `/architect` once for the accepted set and surrounding code. Stop at the sketch. Architect shapes. Step 4 implements.
4. Implement the smallest root-cause fix in scope. Remove every named workaround. If the root cause is out of scope, land the smallest in-scope fix and report the rest open. The **principle-fix-root-causes** and **principle-redesign-from-first-principles** skills guide intent only. Neither authorizes widening the fence nor fixing instances outside it. Never bolt on symptom guards.
5. Constraint comments say `do not remove`, `do not change wording`, or `talk to X before changing`. Leave keeps about things we cannot change. Offer the cheapest in-scope type, runtime, test, or CI lint. Wait for interactive approval. Unattended and eval require caller pre-approval. If approved, encode then delete. Otherwise delete, report the constraint open, and sketch out-of-scope work.
6. Report the deletion count, restored comments, reruns, architect sketch, fixes, encoding offers, encodings, unenforced constraints, and other open work.
