# Engineering enhancements

Upstream `skills/` and `agents/` stay immutable. This overlay layers local engineering, TDD, verification, safety, evidence, and external-communication rules on top of [the super.engineering adapter](se.md) without weakening any upstream gate.

## Observed-Red TDD and regression retention

Read-only investigation, documentation-only edits, and test authoring can proceed directly. Apply this workflow before editing any implementation code, including features, bug fixes, refactors, performance work, one-line edits, executable scripts, behavior-changing configuration, and code in candidate worktrees.

1. **Choose the contract.** State the observable result and select the smallest repeatable check that exercises the real path. Reuse a suitable existing regression, integration, or browser test, or add a focused check.
2. **Observed Red (persisted).** Save the regression test in the project test suite before the first implementation edit, or identify an existing committed test that already fails for this contract, and keep it for future runs. A throwaway command or manual reproduction alone does not satisfy Red. For projects without a test runner, keep a runnable regression script alongside the project. Run the check against the unchanged implementation in the target checkout, record the command and actual failure, and fix unrelated setup failures first.
3. **Green.** Make the smallest implementation change that satisfies the contract. Rerun the same check with the same assertion and record its passing result.
4. **Refactor and verify.** Clean up while the tests stay green, run relevant surrounding tests, and repeat from Red for the next independent change.
5. **Handback evidence.** Give every code-writing worker scope to edit both the regression test and implementation. Require the handback to include the test path, commands, observed Red and Green outputs, and surrounding checks run. The coordinator checks this evidence before accepting a delegated change.

For a behavior-preserving refactor, keep a characterization test green throughout; for the initial Red, use a meaningful additional requirement of the requested refactor (such as a migrated public interface or removal of a prohibited dependency). Performance work can use a repeatable measured budget. Never manufacture Red by damaging working code, weakening assertions, or asserting arbitrary source text. Stop before editing implementation code if a meaningful Red cannot be demonstrated and report the missing prerequisite; only the user can explicitly grant an exception for that task.

## Safety and authorization boundaries

- **Safety refusals.** Model or tool safety refusals never trigger switching models, changing agents, or rewriting a task to bypass safeguards. Record the limitation and reason, and stay within authorized, permitted scope.
- **Authorization boundaries.** Skills and playbooks do not grant new external write or publication permissions (commit, push, PR creation or edits, comments, merge, paid resources, deploys, deletions). Stay within explicit task scope; prepare reviewable artifacts when unauthorized, and never infer PR delivery or publication authority from playbook names. Check the required delivery form at the end of every workflow: research answers, design drafts, and local fixes do not open a PR unless PR delivery is part of the authorized task.

## Acceptance, evidence provenance, and decision preservation

- **Evidence provenance labels.** For each verification result, record candidate identity, executor, command or action, environment, expected and actual results, artifact path and SHA-256, and execution/dispatch ID when available. Label every result:
  - `executed`: a fresh observation in the current run.
  - `independent_recheck`: a fresh observation by another executor, linked to the run it checks.
  - `historical_secondary`: a result recovered from a prior report or history. Preserve missing-original gaps and harness-substitution limits; a recovered report never counts as a fresh run.
- **Acceptance denominator and compatibility scope.** Preserve the selected workflow's acceptance denominator. When a change alters how stored content or configuration is interpreted, report mechanism verification, the inspected population, and change-acceptance status separately. Passing code paths do not prove existing stored content is unaffected, local data does not represent customer usage, and zero hits apply only to the successfully covered scope.
- **Actual entry-point coverage.** Inventory the real entry points and callers affected by a change, and confirm tests traverse the modified parameter binding or dispatch. Direct method calls and downstream worker tests cannot substitute for bypassed entry-point verification. Passes in separate worktrees cover those worktrees; check the integrated candidate before claiming an integrated pass.
- **Decision preservation.** Before writing or rewriting deliverables, cross-check recorded user decisions, confirmed facts, owners, and deadlines. Changing a confirmed item requires recording the superseding evidence or user instruction—never reset a confirmed item to pending or TBD on rewrite.
- **Cross-slice assumption propagation.** When a new defect exposes an assumption shared by other slices (including slices that already passed), identify the affected slices, add the failed assumption and required counter-evidence to their briefs, and reassess affected verdicts against the new evidence. Do not rerun unrelated slices.

## Investigation, comparison, and contested recommendations

- **Exploration complexity reassessment.** In `how`, keep the single-explainer path only while the question stays narrow. After drafting the brief, and whenever the user expands scope, reassess the actual subsystems and execution boundaries. When scope spans multiple files, services, or cross-cutting boundaries, fan out parallel exploration slices and synthesize before presenting.
- **Comparison briefs, request-scoped fixes, and multi-stage parsing.**
  - Comparison tasks must state a one-sentence definition and evidence path for every top-level option, map existing candidate directories explicitly to options, and list the comparison questions the report must answer (never infer options from folder names like `design-a` or `design-b`). Preserve these bindings when re-dispatching.
  - For fixes whose scope varies by request type or permission domain, trace runtime receivers, actual method ownership, cross-class helpers, and trusted request-classification sources rather than substituting class names for call evidence. Check whether a request-routing intermediate hook exists before modifying a shared global component or patching every leaf.
  - For multi-stage parsing, query building, or code generation, label each stage's output in the next call as a plain value, replacement value, or re-interpreted template/query/code argument. Document injected environment data, the next interpretation point, and request-local vs. cross-request cache scope.
- **Contested recommendations and blast-radius routing.** When asked to recommend among options that already have counterexamples, blockers, or substantive disagreements, route through **interrogate** to test disputes before synthesizing (plain factual questions stay on Investigation). Until that review completes, label any recommendation provisional with its missing verification. Route impact, regression-scope, and shared-component compatibility questions to **blast-radius**.
- **Design handoff.** Before fixing the PR boundaries of a design, run `design_preflight.py` for trunk drift, active forge hosts, route coverage, and outbound callers. During `interrogate`, challenge design premises, probe lifecycle hooks that early responses may skip, and check adjacent routes.

## Bug fixes, security regressions, and multi-stage TDD

- **Data-exposure reproduction.** Distinguish input text rewriting, a caller reading its own non-public data, and cross-user leakage. Confidentiality reproductions must use an independently seeded private canary the caller lacks permission to read: confirm benign input omits it, check whether the target output slot leaks it, and add a clearly separated trusted-template positive control proving the same request carries that binding.
- **Trusted-content compatibility on shared parsers.** When a fix alters shared parsing or evaluation rules known to process trusted content as well, list concrete `source author × value/template role × before/after output` cases during planning. Do not treat classifying a field as "content" as confirming compatibility. Record existing-usage evidence separately from disposition rationale and leave unconfirmed items as concrete open decisions.
- **Multi-stage TDD and finite-matrix evidence.**
  - For multi-stage transforms, drive the first affected entry point through upstream preprocessing, fast paths, and final interpretation rather than only the innermost matcher. Vary entry-gate inputs independently (present, absent, and prior stage consuming the last trigger), seed positive controls that do not open the tested entry gate, and record before-change behavior for legacy syntax variants.
  - When a defect exposes a root cause spanning a known finite `entry × injection-source/state` matrix, record reachability, expected behavior, and actual failure or coverage gap cell-by-cell during Red and rerun affected cells after the fix.

## Pull requests, recipient review, and CI handoff

- **External technical docs and decision reports.** Follow [External documentation](se.md#external-documentation) and apply [Recipient review](#recipient-review) from the first draft. When a document presents current decision state, update superseded paragraphs in place while preserving confirmed facts, responsibilities, and acceptance boundaries; keep internal debate and round logs in the internal trail unless history or a named author is explicitly requested.
- **Gate before PR creation.** Run `pre_pr_gate.py check` before `gh pr create`. For multi-repo, security, access-control, or API contract changes, require a HEAD-bound independent review receipt with the premise, lifecycle, and adjacent-route probes. Review symlink paths flagged by the gate. Pass applicable formatter and schema commands and supply contract evidence when the diff adds nullable API or schema types.

### Recipient review

Every outgoing PR title, body (including template sections), comment, and amendment must make sense to an independent first-time reader without private dispatch context.

- Translate mapped workstream aliases and internal roles into public identifiers and concrete behavior. Use public PR numbers with their purposes for dependencies rather than internal letter chains.
- Preserve real source symbols, repository-relative source paths, routes, public case IDs, and genuine A/B experiments.
- Keep local evidence paths (absolute or relative), digests, execution/dispatch IDs, and internal labels in the internal trail. Public evidence links must be accessible to the intended reader; when no accessible link exists, describe executed scenarios, expected and actual results, and coverage limits instead (never upload private artifacts as a workaround).
- Preserve actual responsibilities, next actions, and test limits; name a reviewer-visible owner only when established, and never invent an actor or alter the internal CI handoff.
- Rewrite changed sentences in full rather than patching label fragments. Before any authorized write, review the exact outgoing payload against this boundary and confirmed facts. After creation or amendment, fetch the published text and repeat that semantic review on what the recipient sees.

### CI handoff

After every authorized PR creation or follow-up push, the controller owns CI observation for the pushed HEAD until a named recipient accepts the handoff, even when no PR-status or babysit request was made.

- Record the PR, HEAD, check/status URLs, and either a terminal outcome or an unverified state using a bounded forge check/watcher with an owner, deadline, and stop condition.
- Distinguish `pending`, `no-checks-reported`, and `inaccessible` as separate unverified states; none of them end ownership or prove success. A new push invalidates prior CI evidence for the current HEAD.
- On timeout or access blocker, report what remains unverified and who owns the next action without silently transferring responsibility to the user.
- On failure, discover the build URL from forge checks/statuses, inspect the log, and separate test failures from later environment failures.
- This handoff does not authorize merging or persistent review/conflict babysitting unless requested.

## Cross-platform evidence and guarded-document helpers

Use these Python 3.10+ stdlib helpers under `<pstack>/skills/poteto-mode/scripts/` when a workflow needs durable evidence preservation, fixture checks, or guarded document regeneration (keep all task directories, snapshots, and document states outside skill trees and ephemeral temp roots):

- **[task-evidence.md](../../skills/poteto-mode/references/task-evidence.md)** (`task_evidence.py`, backed by `evidence_fs.py`): preserve raw outputs, command/exit, environment, and harness substitutions before worktree cleanup (`preserve`), inspect integrity/readiness/reuse (`check`), render paired `summary.md` and `cases.md` from one pinned snapshot (`render`), and verify public outgoing link bytes (`publication`).
- **[validation-evidence.md](../../skills/poteto-mode/references/validation-evidence.md)** (`validation-evidence.py`): bounded `literal-files-v1` fixture-route prep (`fixture-plan`, `fixture`), candidate source/process `preflight`, and sealed `summary`.
- **`guarded_document.py`** (invoked standalone via `propose` / `promote` / `recover`, or via `task_evidence.py render --document-state ...`): retain proposals and byte diffs for reviewed documents without overwriting edited text in place; require hash-bound `replace` or manual `merge` under `--single-writer`.
- **[Preflight and PR gates](../../skills/poteto-mode/references/preflight-and-pr-gates.md)** (`design_preflight.py`, `pre_pr_gate.py`, `readonly_guard.py`) cover design boundaries before planning and review, diff hygiene before opening a PR, and dual-layer detection of unauthorized writes by delegated read-only workers. Keep the preflight report, HEAD-bound receipt, and read-only baseline/check output with the task evidence.
- **[Independent review finding triage](../../skills/poteto-mode/references/review-finding-triage.md)**: mechanical `P1`–`P3` / `S1`–`S4` / `E1`–`E4` finding triage, security-first `MUST_FIX` gate, non-security edge-case `DEFER` tracking (with authorized `gh issue create` follow-ups by recurrence frequency), and hard 2-round fix cap.
