# Working with DevByAlex

Start with the project's instructions and [delivery rules](../knowledge/workflow/delivery.md).
The project defines its tracker, branches, supported platforms, approvals and
release process. The sections below describe how to choose the next skill.
Claude Code uses `/init-ai`. Codex uses `$init-ai`. Both load the same guidance.

## Onboard or update

- Follow [installation and updates](LIVE-SYNC.md) for provisioning. Use
  [dev-update](../skills/dev-update/SKILL.md) for a requested refresh.
  Review the source commit, preview the file changes and resolve local edits
  before applying them.
- [init-ai](../skills/init-ai/SKILL.md) inventories existing work. A tooling-only
  install keeps the project's current documentation. Full onboarding fills
  missing templates, records the tracker, release scope and project decisions,
  and distinguishes implemented features from verified ones. Preserve approvals
  and flag inferred decisions for review.
- Follow [document maintenance](../knowledge/workflow/doc-maintenance.md).
  Keep the project goal and hard rules in DECISIONS, feature decisions in
  ADRs, and current progress and evidence links in STATUS. Only the coordinator
  updates STATUS for a change. Child roles return a [handoff](../knowledge/workflow/delivery.md#handoff).
  An app-owned `verify` skill describes the project's actual checks.

## Change an existing product

Give [dev-goal](../skills/dev-goal/SKILL.md) one task. Check the active
tracker, assignee, dependencies, Waiting on Alex and open PRs first.
A batch or full build requires an explicit request. Use local queue files
only when they are the project's source of work.

| Request | Next action |
|---|---|
| Defect | Reproduce with [issue-checker](../skills/issue-checker/SKILL.md), add a regression and use [fix-errors](../skills/fix-errors/SKILL.md). Leave an unreproduced report open and blocked with the question and evidence link. |
| Cosmetic adjustment | Use [dev-tweak](../skills/dev-tweak/SKILL.md) for a presentation-only change. |
| Planned behavior change within scope | Route to [dev-todo](../skills/dev-todo/SKILL.md) and verify the affected flow. |
| New scope or a decision that conflicts with an ADR | Ask Alex for a decision before implementation. |
| Production feedback | [live-triage](../skills/live-triage/SKILL.md) records sanitized observations, reproduction steps and a restricted source reference. Keep original messages, identifiers and raw telemetry out of Git. |

Use a topic branch based on the project's approved integration base.
Report local checks, review, CI, merge and deployment separately. Publication,
promotion, migrations, store submission and over-the-air updates each require
appropriate authorization. The starter pipeline has deployment disabled
until the project configures it.

## Plan an approved build

1. [plan-spec](../skills/plan-spec/SKILL.md) captures the product goal,
   supported surfaces, account posture and acceptance criteria. Reverse
   existing behavior during full onboarding. Ask Alex to review the spec
   before drafting the guide unless Alex explicitly clears that draft.
2. Public products use [marketer-brand-generation](../skills/marketer-brand-generation/SKILL.md)
   and [marketer-copywriting](../skills/marketer-copywriting/SKILL.md) where
   needed. [plan-guide](../skills/plan-guide/SKILL.md) creates the build order,
   feature cards and ADRs. Backfill the decision record for existing features
   before running the full feature loop.
3. [plan-design](../skills/plan-design/SKILL.md) records the binding style.
   [plan-wireframes](../skills/plan-wireframes/SKILL.md) uses real copy, type,
   tokens and layout for new boards. Capture mode inventories existing
   screens. Follow the [Penpot guide](../knowledge/workflow/penpot-wireframes.md).
   Refresh boards on request. Keep the screen inventory current as the UI changes.
4. Before building new scope, obtain Alex's approval for the spec, guide and
   wireframes. Only Alex can record a wireframe exemption. A draft go-ahead
   leaves the corresponding approval outstanding.

## Build and review

Run [dev-scaffold](../skills/dev-scaffold/SKILL.md) only for missing foundations.
Use [dev-auth](../skills/dev-auth/SKILL.md) for the approved account surfaces.
For an explicit no-account decision, check remaining service or operator
boundaries and document why login is inapplicable. Recheck relevant access
regressions as features change.

The [feature loop](../skills/feature-loop/SKILL.md) handles one feature at
a time. Use [model routing](../knowledge/workflow/model-routing.md) and
the project's delegation rules. Codex role names use the `dba-` prefix.
When a worker lacks delegation tools, the coordinator arranges review.
Unavailable independent review stays pending.

| Role | Responsibility |
|---|---|
| [explorer](../agents/explorer.md) | Map existing behavior and locate relevant tests. |
| [feature-builder](../agents/feature-builder.md) | Coordinate one feature and report its outcome. |
| [test-author](../agents/test-author.md) | Derive tests from the approved criteria independently of implementation. |
| [feature-implementer](../agents/feature-implementer.md) | Implement the feature against the same criteria. |
| [feature-validator](../agents/feature-validator.md) | Check the result against the feature card and ADR. |
| [integration-validator](../agents/integration-validator.md) | Check cross-feature behavior and regressions. |
| [design-critic](../agents/design-critic.md) | Evaluate actual rendered screens against the product's design. |

Validators report findings for the implementer to resolve. Require independent
verification for high-risk changes. Follow the [end-to-end gate](../knowledge/workflow/e2e-gate.md)
for user flows and record inapplicable cases explicitly. Use
[test-suite-developer](../skills/test-suite-developer/SKILL.md) for coverage gaps,
[scout](../skills/scout/SKILL.md) for broader review and the
[review checklist](../knowledge/checklists/code-review.md) for a diff.
[uiux-audit](../skills/uiux-audit/SKILL.md), [uiux-redesign](../skills/uiux-redesign/SKILL.md)
and [ios-audit](../skills/ios-audit/SKILL.md) apply to the relevant surfaces.

Read the active ADR before changing a feature. Cite deliberate omissions.
Report drift against the governing entry. Route evidence of harm from the
decision itself to Alex as an `ADR-challenge`. Security, legal and accessibility
conflicts remain reportable as `ADR-conflict`. Only Alex can authorize a
supersession. An ADR cannot waive hard launch gates.

## Verify and release

1. Confirm the [release scope](../knowledge/workflow/delivery.md#release-scope)
   and check bugs, tweaks and TODOs, including blocked work. Record the
   staging revision, its CI result and the actual deployment independently.
2. Configure [launch-observability](../skills/launch-observability/SKILL.md).
   [launch-acceptance](../skills/launch-acceptance/SKILL.md) writes and
   compile-checks scenarios. [launch-verify](../skills/launch-verify/SKILL.md)
   executes them on staging. Collect [evidence](../skills/launch-verify/evidence.md)
   for every required surface and manual step. Recheck the full scope on a
   changed revision. Share evidence that another reviewer can open.
3. Run [launch-visual-qa](../skills/launch-visual-qa/SKILL.md),
   [staging-smoke-test](../skills/staging-smoke-test/SKILL.md),
   [launch-compliance](../skills/launch-compliance/SKILL.md) and
   [accessibility-critique](../skills/accessibility-critique/SKILL.md).
   Include [seo-audit](../skills/seo-audit/SKILL.md) and
   [prose-check](../skills/prose-check/SKILL.md) where applicable.
   [launch-readiness](../skills/launch-readiness/SKILL.md) reviews remaining
   gaps. Alex signs off compliance and accessibility.
4. Follow the project media guide for [media](../skills/media/SKILL.md),
   [create-demo](../skills/create-demo/SKILL.md) and
   [launch-store-assets](../skills/launch-store-assets/SKILL.md). For AGY
   verify originals, editable sources and approved exports in private S3.
   Keep temporary Drive handoffs unless Alex requests removal.
5. Recheck the candidate, approvals and open work. Use
   [launch-submit](../skills/launch-submit/SKILL.md) only for explicitly
   requested internal mobile distribution. Follow the project's separate
   authorization and promotion procedure for production.
