### Feature

**You own the design. Plan, review, verify.** Delegate implementation. Stay in the lead.

1. Trace the affected subsystem. Delegate read-only source, log, trace, and commit evidence collection to the `explore` worker when configured, then synthesize and own the design in the calling thread. For multi-forge work, run the active-host check in [Preflight and PR gates](../references/preflight-and-pr-gates.md). Before proposing a defensive fallback schema, inspect the real data distribution for the values and omissions it would handle. Use delegated `se` roles only when the human explicitly requested orchestration; otherwise use the current agent or its native read-only subagent or native subagents.
2. `architect` for the shape.
3. Write the throughput checkpoint as four todo items. A dimension that genuinely does not apply (single file, no fan-out) keeps its item with `n/a: <reason>` rather than being dropped:
   - **Blocking first steps.** Gates run before fan-out.
   - **Independent workstreams.** Disjoint files, services, or layers parallelize. Shared writes serialize.
   - **Shared mutable state.** Default to splitting the target (the **separate-before-serializing-shared-state** principle skill). Serialize only for real invariants.
   - **Smallest safe decomposition.** If one worker is best, name why.
4. Delegate code-writing to a subagent using your configured feature model (default `claude-opus-5-5-xhigh-fast`) with a specific scope (file paths, named data shape and its organizing structure per **principle-model-the-domain**, a state machine over scattered booleans, a table/registry over branching, a typed model over repeated shape assumptions, chosen before the delegate writes logic, and success criteria). Pick each subagent's reasoning level for the job, per the Subagents section. When the implementation admits multiple valid shapes (error handling, abstraction layer, test structure), delegate via the **arena** skill instead so the runners surface the alternatives and the cross-judge guards the pick. Mandatory: no skip-with-reason escape, and Laziness Protocol does not override it (the gain is review separation, not lines saved). A subagent forbidden to spawn satisfies this by owning the diff directly with the same review separation. No "standing by" reply that waits on a nested agent. Surgical edits, re-ground against the source for upstream-derived files. Port shared-primitive improvements to all consumers and verify each. Commit liberally.
5. Verify on the matching surface. "Inconclusive" or wrong-surface is not a pass. Flag it. When E2E acceptance applies and `e2e` is configured, hand off the finished revision, scenarios, and pass criteria to a fresh `e2e` worker; for non-E2E independent verification, use a fresh `verification` worker (falling back to `swarm workers`). Use delegated `se` roles only when the human explicitly requested orchestration; otherwise use the current agent or its native read-only subagent or native subagents.
6. Rebase into small, ordered commits. Stack follow-ups.
   Use the **sequence-verifiable-units** principle skill, building, verifying, and committing each small unit before the next.
7. If the design is contested, run `interrogate` before shipping. For multi-repo, security, access-control, or API contract changes, also run independent review before Opening a PR with at least one fresh reviewer on a different model or vendor. Use the interrogate probes and record their outcomes with a review receipt for the final HEAD per [Preflight and PR gates](../references/preflight-and-pr-gates.md).
8. Run **Opening a PR**.

Code-coupled work (one feature, one migration) goes to a single owner with the checkpoint inline. That owner fans out internally after the blocking phase. Parent-level fan-out is for slices that produce independent artifacts (audits, cross-subsystem investigations, competing experiments). Rewrite the checkpoint at phase boundaries. Spawn a fresh owner rather than chaining interrupts.

**Reply:** what you built, what you chose and why, the throughput checkpoint, open decisions. Tables for design alternatives.
