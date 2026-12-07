# Independent review finding triage

Apply this rubric whenever an independent review, verification, `swarm` verification wave, or `interrogate` pass reports findings (`ISSUES`, `FAIL`, `CHANGES_REQUESTED`, or defect reports). Run every finding through the mechanical gate below before dispatching any fix wave or re-review round.

For PR Bugbot / review-automation threads during PR babysitting, use `playbooks/babysit.md` instead.

## Mechanical decision order

Evaluate each finding strictly in order (Step 1 → Step 2 → Step 3 → Step 4). Stop at the first rule that matches.

### Step 1: Verification and scope pre-filter (`DROP` / `DEFER`)

Check these objective facts against current `HEAD` first:

1. **`P1` Contradicted or unverified claim → `DROP`**:
   - The reviewer's reproduction command passes on current `HEAD`, OR
   - The cited file, symbol, or code path does not exist or already enforces the claimed guard at `HEAD`, OR
   - Neither a reproduction command nor a reachable `HEAD` file/line call path is provided.
2. **`P2` Pre-existing on base → `DEFER`**:
   - The exact failure reproduces identically on the base commit (merge-base / trunk), AND
   - The current diff neither copies that code nor adds a new caller or entry point reaching it.
3. **`P3` Out-of-scope or preference-only → `DEFER`**:
   - The finding asks for naming, formatting, comment style, speculative refactoring, or behavior outside the restated goal and success predicate, AND fails no existing test, build, lint, or contract check.

### Step 2: Mandatory-fix gate (`MUST_FIX`)

Classify any finding surviving Step 1 as **`MUST_FIX`** if **any** of `S1`–`S4` matches. Evaluate `S1`–`S4` before Step 3 so security and data-safety findings are never deferred as edge cases:

- **`S1` Security, safety, or privilege boundary**: Authentication, authorization, permission or isolation bypass, injection (SQL, command, XSS, template, path traversal), SSRF, secret/PII/cross-user data exposure, unsafe deserialization, cryptography misuse, or denial-of-service reachable from untrusted input.
- **`S2` Data loss, corruption, or integrity**: Silent data loss, overwrite, or corruption; broken migration or schema compatibility; non-idempotent retried writes causing duplicate side effects; or billing, quota, or audit integrity errors.
- **`S3` Gate or contract failure**: Fails an existing test, build, typecheck, lint, documented public API/CLI/schema contract, or stated task acceptance criterion on valid inputs.
- **`S4` Normal-path functional defect**: Reproduces from a documented public entry point with one ordinary (non-contrived) input in the declared target environment, causing a crash, wrong output, hang/deadlock, resource leak, or broken user flow.

### Step 3: Non-security edge-case gate (`DEFER` vs. bounded `FIX_NOW`)

Any finding surviving Step 1 that matches **none** of `S1`–`S4` is a **non-security edge case**. Assign the matching code (`E1`–`E4`):

- **`E1` Blocked by existing invariant**: Triggering the path requires violating a type invariant, schema validator, framework guard, or caller contract already enforced on `HEAD` (verified by reading the enforcing site). Always **`DEFER`** (never add redundant internal guards).
- **`E2` Multi-fault or out-of-envelope condition**: Triggering the path requires **≥ 2 independent unlikely faults simultaneously** (for example, mid-write process crash combined with clock skew or concurrent manual file corruption) or an OS, runtime, or configuration outside the project's declared support matrix.
- **`E3` Pathological or internal-only input**: Triggering the path requires mutating private internal state, bypassing public entry points, or crafting degenerate synthetic inputs with no `S1`/`S2` impact.
- **`E4` Zero user/caller impact**: Observable behavior differs only in internal diagnostics, unused metadata, or a degenerate no-op case where callers and users observe the same valid outcome.

Binary partition check when classification seems unclear: run a single reachability test—can a documented public entry point reproduce a user-visible or caller-visible failure with one ordinary input in the supported environment? **Yes → `S4` (`MUST_FIX`). No → `E1`–`E4`.**

Mechanical disposition for `E2`–`E4` findings:

- **Default → `DEFER`**: Do not edit code and do not start a fix wave or re-review round. Record the finding as a deferred follow-up with its `E2`–`E4` code and evidence. When the repository is a personal GitHub repo and issue creation is authorized by the operator, file a concise follow-up issue via `gh issue create` (applying Recipient Review) so deferred edge cases can be revisited later by recurrence frequency; otherwise record the follow-up entry in the final reply without unauthorized external writes.
- **Exception → `FIX_NOW` only when ALL 4 mechanical conditions hold**:
  1. **Active Round-1 `MUST_FIX` wave**: Current round is Round 1 AND at least one `MUST_FIX` finding is already opening a fix wave (never open a standalone fix wave or re-review round solely for `E1`–`E4` findings); AND
  2. **Bounded edit size**: The fix plus its regression test touches **≤ 2 files** and **≤ 20 changed lines** total; AND
  3. **Zero API or contract churn**: Does not alter public signatures, schemas, config formats, or existing passing test assertions; AND
  4. **Deterministic local check**: Has a fast, deterministic regression check runnable locally without external infrastructure.

### Step 4: Mechanical loop-termination rules

Record the round counter in the coordinator ledger and enforce these hard stops:

1. **Zero-`MUST_FIX` stop**: If a review or verification pass yields **0 `MUST_FIX`** findings (only `DROP` and/or `DEFER`), **stop the review loop immediately** and proceed to completion or delivery.
2. **Hard cap of 2 fix-and-re-verify rounds**:
   - **Round 1**: Fix all `MUST_FIX` findings (plus any `E2`–`E4` findings meeting all 4 `FIX_NOW` bounds). Re-verify only the fixed predicates and the fix diff.
   - **Round 2**: Allowed **only** if Round 1 re-verification still fails an unfixed Round-1 `MUST_FIX` or surfaces a new `S1`–`S4` regression introduced by the Round-1 fix. Any newly raised non-`MUST_FIX` (`E1`–`E4` / `P3`) finding in Round 2+ is **mechanically `DEFER`** regardless of edit size.
   - **After Round 2**: Stop looping. Do not start Round 3 automatically. If any `MUST_FIX` finding still fails after 2 fix rounds, apply `../../principle-attack-the-premise/SKILL.md` when two fixes failed the same gate, and report `BLOCKED` (or escalate to the operator) with the failing repros and round ledger.
3. **Scoped re-verification**: Re-verification checks the previously failed predicates and the fix diff; it does not widen into a fresh full-codebase audit or reset the round counter.

## Required reviewer brief fields

When dispatching an independent reviewer or verifier whose findings feed this rubric, require each reported finding to state:

- title and affected file/line on `HEAD`;
- exact reproduction command and observed vs. expected output (or exact `HEAD` call-path proof for static `S1`–`S3` defects);
- whether it crosses a security, auth, isolation, or data-loss boundary (`S1`/`S2`: yes/no);
- exact preconditions required to reach the defect from a documented public entry point.

## Required triage ledger

Before dispatching any fix wave or declaring a review pass clear, record one row per finding in the coordinator thread (and durable evidence trail when used):

| Finding | Round | Verified on `HEAD`? | Code (`P1`–`P3` / `S1`–`S4` / `E1`–`E4`) | Disposition (`MUST_FIX` / `FIX_NOW` / `DEFER` / `DROP`) | Evidence / Reason |
| --- | --- | --- | --- | --- | --- |

Include the final triage counts (`MUST_FIX` fixed, `FIX_NOW` fixed, `DEFER` parked, `DROP` disproved, rounds used) in the coordinator's final reply so the operator can audit what was fixed and what was deferred.
