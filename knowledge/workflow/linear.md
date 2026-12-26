# Linear delivery

Run `node knowledge/workflow/linear.mjs --help` from DevByAlex, or use the
[installed script](linear.mjs) in either runtime. A slim install uses
`node scripts/devbyalex-linear.mjs`. Supply complete, live JSON from trusted
connectors. Recheck immediately before acting. Stop on errors or denied gates.
Keep engineering work in Linear and private details off public branches.

- Validate workspace, team, checkout, repository ID and base. Check all pages,
  dependencies, holds, linked PRs and migrated GitHub references. No fallback
  queue. Dedupe by source and symptom. Run `intake` before filing. Scan findings
  and written tasks go to Open. Use Triage only for missing details. Name the
  gaps and move to Open once filled. Keep Draft and Deferred parked. Only Alex
  clears holds. Use Blocked for technical dependencies.
- For new scope, judgment or Alex-only acceptance, set `pendingDecision`.
  Use `decision` on existing issues. Pass fresh host context to both commands.
  When Alex is present, ask in chat, keep the stage and apply `addLabel`.
  Only unattended automation uses Waiting on Alex. Supply all live label names.
  Keep `Alex decision` and the pending flag until the answer is recorded.
- Run `ready` before Ready. Use `queue` for alarms then oldest or a named target.
  Stay in scope. Require null assignee, delegate and executorLabel before pickup.
  Claim under the shared lock or designated dispatcher. Save the lease and
  Executor label together. Reconcile mismatches. Record `session codex` or
  `session claude` when available.
  Use `claim` with fresh readback, then `start`. Expiry stops actions and preserves
  ownership. Run `recover` under lock after reconciling local and remote work.
  Renew only for the original verified session. Release only on explicit handoff
  or Alex's manual release of a revoked run. Preserve the delivery stage and PR.
- Check `publish` before pushing. After **every push**, PR, review, CI change,
  merge, deployment, blocker or handoff, upsert `checkpoint` links, executor,
  results and next action on the issue by key. Keep previous commit links.
  Read back with `resume`. On restart reconcile missing pushes against live refs
  before acting. Refresh ownership separately. Never put credentials in notes.
- The owner requests independent subagent review on each head, fixes findings
  and repeats. Require `merge` plus project approvals. Run `stage` for every
  staged issue, including yours. Move each pass to Awaiting Promotion. Serialize
  and review the whole promotion, recheck both refs and all issues with `promote`.
  Any qualified session may promote a passing AGY batch. After main, reconcile
  every included issue through Verifying and `done` on all intended surfaces.
  Preserve separate deployment, store and spending approvals.
