# Working in Linear

Use this procedure for AGY engineering work and projects that choose it.
GitHub owns code, PRs, checks and releases. Linear owns issues, decisions,
claims, delivery and follow-up. Local BUGS, TWEAKS, TODO, FEEDBACK and
STATUS entries are context in a Linear project. Keep product records such
as editorial calendars, release evidence and research datasets in place.

## Resolve context before a write

Use the authenticated Linear connection in the current runtime. Resolve the
workspace, team and state IDs from live data. Confirm the issue's target
against the repository URL, immutable repository ID, checkout origin and
approved base. The team is a focus, never an access grant. Work one team
at a time by default. A shared rollout can span repos with one child per
target, linked to a parent. Reuse a child by parent and repository ID.
Check each repo independently and verify all targets before closing the parent.

Read all result pages including holds, dependencies, comments, related PRs
and recent deliveries. A failed or partial query means unknown. Retry
transient failures with backoff and read back ambiguous writes before retrying.
Do not fall back to GitHub Issues. Keep private links and decisions out of
public branches and PRs. Link the PR from Linear. For migrated work use the
original GitHub URL and opening time in the description. A closed source
record means historical context only.

## From a note to a claim

- **Draft** keeps Alex's dictation verbatim. Only his instruction or move to
  **Open** authorizes evaluation. **Deferred** is the Horizon view. Leave it
  parked until he resumes it, even if time passes or a blocker disappears.
- External findings enter **Triage**. Identify repeats by product, source
  and symptom. Check parked work, PRs and fixes before creating anything.
  Add new evidence once to an existing issue. A clean recurring scan creates
  nothing. Keep schedules and scan histories with their runner.
- Use one project for a bounded outcome where helpful. Link the approved
  spec, guide, designs and decisions. Reconcile existing stories before
  creating gaps. Record acceptance tests, target surfaces and dependencies.
  One fix can support several goals. Preserve spec, design and launch gates.
- Evaluate **Open** or triaged work in scope. Advance to **Ready** yourself
  when the expected behavior is established, scoped and independently
  testable, evidence supports the change and no decisions or blockers remain.
  Reproduce a defect first. Continue on objective UI fixes against approved
  designs. New scope, taste, nuanced architecture, an Alex-only test or a
  required human approval goes to **Waiting on Alex** with one specific
  question, options and a recommendation. Freeze that change and its PR.
  Only Alex clears a human hold. Verify the decision through an authenticated
  Alex channel. A shared account name or an agent's summary is insufficient.
- **Blocked** means an actual dependency, missing tool or unavailable
  evidence. Record owner, prior state, blocker and retry trigger. Recheck
  after it changes. Keep unrelated work moving within scope.
- A named task stays named. For a queue run take eligible alarms first,
  then oldest by original creation time within each group. Honor an explicit
  count or time limit. Requery after each item. Never substitute another
  story on a single-issue request. Only claim **Ready**.
- Serialize competing pickups with a shared runner lock keyed by workspace
  and issue ID. Without that facility, use a single designated dispatcher
  or an explicit exclusive assignment. A read then an update cannot lock
  competing sessions. Inside the lock re-read holds, scope, state, owner,
  dependencies and open PRs. Record **Claimed**, executor, unique run ID,
  claim version, expiry and branch. Confirm the same live version before
  starting and before publishing. Keep the accountable human separate from
  the executor. On expiry reconcile existing work and invalidate the old
  claim before handing off. Never dispatch twice.

## Deliver the whole change

1. The owner moves to **In Progress**, implements and verifies the change,
   enters **Needs Review** and immediately launches an independent subagent
   on the exact head. Move to **In Review** when it starts. The reviewer
   cannot have implemented any part. Return findings to the same owner in
   In Progress, fix and repeat with fresh independent review. Missing
   reviewers are a tooling blocker. A changed head invalidates the pass.
2. Enter **Ready to Merge** after independent review and required PR checks
   pass. Re-read all holds including PR labels. Honor branch rules and
   additional reviewer requirements. Merge to the approved base, then enter
   **Verifying**. On staging, verify the actual deployed revision, checks
   and acceptance evidence. Enter **Awaiting Promotion** for every ready
   change, including your own, even when it is the only change.
3. For AGY, any authorized session may promote immediately under standing
   permission once the whole batch qualifies. Enumerate the complete
   main-to-staging diff and all included issues across owners. Block on an
   unmapped change, stale evidence, a hold, an unready issue or a failed
   check. Preserve the ready items in Awaiting Promotion. Review the entire
   promotion independently. Serialize by repository and candidate, re-read
   both refs and all issues before merging the promotion PR. Recompute on
   drift. Never bypass protections. Reuse an existing promotion.
4. For a direct integration into main, skip staging only where the project
   allows it. After any main merge, reconcile the actual included changes
   across owners. Return each to Verifying. Confirm main inclusion, intended
   rollout and acceptance on every affected surface. Use **Ready for Release**
   for pending separate distribution, then Verifying. Drive the authorized
   release path. Store, OTA, paid actions and explicit sign-offs retain their
   own gates. A failed deployment stays open. A non-code outcome needs its
   own acceptance evidence.
5. The promoting session moves every verified included story to **Done**
   and records the delivered revision, tests and evidence links. Leave
   unrelated work alone. Reconcile interrupted or manual merges against
   current state and actual commits before replay. Never close reopened work
   on the strength of an old pass. Preserve a next action and owner for
   every outstanding item. A later regression gets a linked issue.

## Reproducible checks

Run `node linear.mjs` from this directory with a normalized JSON snapshot
on stdin. The checker makes no network calls or writes. Supply trusted
context separately from issue data in the input. Use a complete live
snapshot from the connector and GitHub. See [the checker](linear.mjs) for
the fields. It orders a queue, validates a promotion or checks an individual
delivery. Revalidate at the point of action. An output never grants access
or replaces a repository check, lock, deployment or approval.

The optional `claim` helper accepts a runner's existing exclusive lock and
authenticated read/write functions. It rechecks eligibility inside the lock
and confirms the claim token after writing. The runner must supply lock
exclusion across all competing sessions, a distinct version on each change
and an expiry check on subsequent actions. The CLI itself never takes a lock.
