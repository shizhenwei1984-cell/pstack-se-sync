---
name: interrogate
description: "Use for \"interrogate\", \"adversarial review\", \"multi-model review\", \"challenge this\", \"stress test this code\", \"find blind spots\", or \"tear this apart\". Adversaries try to break a change or design, and only findings proven by a run survive."
disable-model-invocation: true
---

# Interrogate

In super.engineering, read [the super.engineering adapter](../../docs/harness/se.md) once per session before you follow this skill. It maps the Cursor names in pstack skills to super.engineering operations in docs/harness/se.md.

Adversaries try to break a change or a design. A finding survives only when a run proves it. Report the findings. Do not apply fixes.

## Frame

The scope is what the user names. Otherwise it is the branch diff from its merge base with the base branch, through the working tree. State the intent with the **in-your-own-words** skill, from the user's message, the commits, and the PR description. Ask the user when the intent is unclear.

## Fan out

Run Phase A steps 3 and 4 and Phase B of the **arena** skill, with four changes. Read the `interrogate reviewers` line in place of `arena runners`. Copy the scope's uncommitted changes into each worktree. Spawn each adversary as `generalPurpose`. In place of the arena task and rationale, give each adversary the scope, the intent, and this brief:

> Break this change. Challenge the design document's premises against the current system. Probe early and short-circuit responses for skipped downstream lifecycle hooks, including response headers and logging. Audit adjacent sibling routes and handlers for the same assumptions. Record the outcomes in `design_premises_challenged`, `skipped_lifecycle_hooks`, and `adjacent_routes_checked` for the HEAD-bound review receipt. Prove each finding with a run against the real code, such as a failing test, a repro script, or command output that shows the wrong behavior. For each finding, state the affected HEAD file and line, whether it crosses a security, auth, isolation, or data-loss boundary (`S1/S2`: yes/no), and the exact public trigger preconditions per `../poteto-mode/references/review-finding-triage.md`. For a design or plan, run a prototype or probe the current tree. Keep repros in your own worktree. Report each finding with a title, the exact command, the output it printed, and the output the intent requires. Leave out anything you did not run. That covers style, naming, structure, and risks that need a future change to matter. No findings is a valid result.

## Verify

Verify each finding per arena Phase F by rerunning its command. Keep a finding when the output shows the failure and the failure breaks the intent. Drop the rest. Merge findings that share a root cause.

Skip arena Phases C, D, and E. Adversaries find different failures, so the verdict keeps every verified finding, not one adversary's list.

## Output

- **Intent**: the restatement.
- **Findings**: for each verified finding, the command, its output, how it breaks the intent, the adversaries that found it, and its `S1`–`S4` or `E1`–`E4` code and trigger preconditions per [review-finding-triage.md](../poteto-mode/references/review-finding-triage.md) so the caller can triage mechanically without blindly fixing every finding. Say "no verified findings" when none survive.
- **Dropped**: for each adversary, the count of dropped findings and why.
