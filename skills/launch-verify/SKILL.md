---
name: launch-verify
description: "Run the approved acceptance suite against the actual staging deployment. Check CI, deployment, surfaces, manual steps and open work on the candidate revision. A filtered run reports partial results. Refuse production targets."
argument-hint: "[staging URL or optional surface filter, defaults to approved scope]"
license: MIT
metadata:
  author: alex-yoza
  version: "0.2.0"
---

# launch-verify: Run the acceptance suite against staging and drive it green

On Linear projects follow [the Linear workflow](../../knowledge/workflow/linear.md).
Read the current release scope including blocked and parked issues. A failed lookup cannot count as an empty queue.


## Goal

Verify the approved release scope on the actual staging deployment.
Read [staging evidence](evidence.md). A focused run can prove one surface
without closing the release gate.

Before starting, read the approved scenarios and manual steps, verify the
staging commit, CI and deployment, and resolve the staging URLs and test
account placeholders from the project environment. Require only runners for
supported surfaces. Missing required tooling leaves the gate open.

## Done when

- Run Playwright for required web surfaces and Maestro for each required
  native platform on the staging release build. Check release-only behavior.
  Record unavailable runners as pending. Obtain evidence for each manual
  step. Never drop a required surface because it could not run.
- Run artifacts (reporter output, results, traces, screenshots) are uploaded to
  CI or shared verification storage for the exact revision. Local capture files
  go under `verification-artifacts/acceptance/<revision>/` by surface.
- Every failure is triaged in the pull request or existing issue with a link to the shared run:
  - a real app or staging defect becomes an `ACC-xxx` finding with severity,
    scenario and step, expected vs. actual, artifact path, surface and likely
    source file (`issue-checker` first when it might be a flake);
  - a drifted assertion or selector becomes a `[suite-fix]` item that corrects
    it to the intended behavior;
  - a missing scenario goes back to `/launch-acceptance`.
- `fix-errors` drove the queue to zero and the affected suites re-ran green
  against staging, or the remaining items are explicit STATUS blockers.
- Run `check-evidence.mjs` per [staging evidence](evidence.md). Only check
  **Acceptance suite passed against staging** after all required surfaces
  and manual steps pass on the tested revision, the shared evidence is
  verified and the release scope is clear. Invalidate stale evidence.
  A filtered run records only its own result. Report remaining failures,
  skipped work, blockers, the run link and next action.
- The report names the launch companions still pending: `launch-visual-qa`,
  `launch-compliance`, `staging-smoke-test` and `launch-readiness`, before
  `launch-store-assets` and `launch-submit`.

## Decisions (and why)

- **Run and route; don't author or fix.** New scenarios belong to
  `launch-acceptance` and fixes to `fix-errors`. Why: writing a suite and
  proving it passes are different jobs; merged, a never-run suite can look
  green.
- **A fix counts only when the scenario passes against staging,** not when the
  code changed. Why: staging is what users will hit.
- **Flows working is not the whole launch check.** Visual QA, the config smoke
  test, the codebase audit and the compliance scan stay separate skills.

## Hard rules

The hard rules in `docs/DECISIONS.md` apply, plus:

- Staging only: refuse a production-looking or unset target.
- Never weaken or delete an assertion to force green. A genuinely flaky test
  may be quarantined only with a recorded reason and a blocker, and the row
  stays unchecked while it is.
- Never imply full coverage when a surface was skipped.
- Seed test accounts from env only; no real user data or secrets.
