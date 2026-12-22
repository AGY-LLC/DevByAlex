---
name: dev-goal
description: "Deliver one requested issue or change, or drive an explicitly requested batch or full DevByAlex build. Check ownership, project gates, evidence and review status."
argument-hint: "[repo] [issue or goal] [--branch <topic>]"
license: MIT
---

# Deliver a scoped goal

## Goal

Meet the requested outcome within the project's release rules. Read
[the delivery policy](../../knowledge/workflow/delivery.md) first. Resolve
the repo, requested scope, work branch and PR base separately. Read applicable
project instructions, STATUS and DECISIONS where present, and relevant ADRs.
An existing project can use its own tracker and conventions for maintenance.
Offer `init-ai` when a full workflow is requested and its state is missing.

On Linear projects the owner drives each story through independent subagent
review, corrections, promotion and verified delivery. Take the next authorized
step whenever the expected result is established and testable. Escalate only
a specific decision or action that requires Alex. Recheck eligibility before
each claim. Use [the Linear procedure](../../knowledge/workflow/linear.md).

## Decisions

- **One task by default.** Check ownership, related PRs and Waiting on Alex.
  A named blocked task stays blocked. Never substitute unrelated work.
  For an eligible defect, confirm it with `issue-checker`, capture a regression
  and use `fix-errors`. Route tweaks and planned changes per the delivery policy.
- **Full build only on request.** Require the spec, guide and wireframe gates
  before building new scope. Only Alex may exempt wireframes. Honor existing
  approval requirements during maintenance. Do not restart planning for a
  previously approved fix.
- **Within an explicit batch**, use [Linear queue order](../../knowledge/workflow/linear.md)
  on Linear projects. For a local queue prioritize eligible bugs by severity,
  then tweaks and planned changes. For a full build, continue with scaffold,
  the approved access posture, missing ADRs, then validation of existing
  features and new work in dependency order. An approved no-account posture
  requires checking any remaining access boundaries and recording the decision,
  without adding login. Apply `dev-auth` to applicable identity surfaces.
- **One feature at a time.** Use `feature-builder` and `feature-loop` with the
  goal, branch, PR base and hard rules. Coordinate specialists according to
  [model routing](../../knowledge/workflow/model-routing.md). If a worker cannot
  delegate, the coordinator arranges the independent checks. Disclose any
  unavailable validation. Never let the author sign off their own work.
- **Keep going within scope.** A blocker pauses the affected unit. Leave
  unreproduced bugs open and blocked. After two unsuccessful attempts,
  change approach or ask for independent diagnosis. Record unavailable
  prerequisites as Blocked. Reserve Waiting on Alex for decisions or
  actions only he can supply, including unresolved ADR conflicts. Consult the
  [secrets guide](../../knowledge/stack/secrets-passworder.md) for missing access.

## Done when

- Each requested item has a verified result or an explicit blocker. Reconcile
  the authoritative queue and report verification, PR and deployment separately.
  The coordinator records one [handoff](../../knowledge/workflow/delivery.md#handoff)
  per changed unit, including the tested revision, affected surfaces and
  evidence URL, pending or n/a. Reuse workers' evidence.
- A full build is complete only when the applicable scaffold, access checks,
  features and tests pass and the [release scope](../../knowledge/workflow/delivery.md#release-scope)
  has no open bugs, tweaks or TODOs. Recommend the applicable staging and
  launch checks. Never self-approve or run `launch-submit`.

## Hard rules

Stay within the requested scope. Never bypass review, weaken tests, close
unverified defects or change an active decision without Alex's confirmation.
