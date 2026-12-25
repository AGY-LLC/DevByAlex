# {{APP_NAME}} project workflow

Read this project's instructions, current decisions and relevant ADRs first.
Use [project delivery](../.claude/knowledge/workflow/delivery.md) for task
selection, ownership, review, evidence and release scope. In Claude Code use
slash commands. In Codex use the same skill names with a dollar sign.

AGY uses [Linear](../.claude/knowledge/workflow/linear.md) for engineering
intake, approved scope, exclusive claims and delivery. Read it before acting.
Other projects use their configured tracker.

## Existing work

Select one eligible issue or requested change with `/dev-goal`. Check the
authoritative tracker, existing PRs and Waiting on Alex. Only use local
BUGS, TWEAKS and TODO files if configured. Check a defect with
`/issue-checker`, route a cosmetic change to `/dev-tweak`, an approved
behavior change to `/dev-todo`, and new scope to Alex. Perform an explicit
batch only on request. Use `/verify` for configured
[project checks](../.claude/knowledge/practices/README.md).

Keep the work branch separate from the PR base. Follow project review and
CI requirements. The coordinator records changed state and links to
verification once in STATUS. Only Alex changes approvals.

## New work

1. Write the spec with `/plan-spec`. Obtain Alex's review before the guide.
   Use `/marketer-brand-generation` for public-facing products.
2. Build the guide, feature cards and ADRs with `/plan-guide`. For new screens
   use `/plan-design` and `/plan-wireframes`. Use capture mode for existing UI.
   Alex approves the spec, guide and wireframes or records an exemption
   for the wireframes.
3. Run `/dev-scaffold` for missing foundations. Use `/dev-auth` when the
   access decision calls for it. For no accounts, verify remaining service
   and operator boundaries. Use `/feature-loop` for approved features with
   independent tests and review, applicable access regression checks,
   visual review and [end-to-end proof](../.claude/knowledge/workflow/e2e-gate.md).

## Launch and live work

Verify CI and deployment independently. Clear bugs, tweaks and TODOs in
the approved release scope. Use `/launch-observability`, `/launch-acceptance`
and `/launch-verify` with [evidence by revision](../.claude/skills/launch-verify/evidence.md).
Complete applicable visual QA, staging smoke checks, compliance and launch
readiness. Alex owns legal, accessibility and production sign-off.
For mobile, prepare `/launch-store-assets` and run `/launch-submit` only
when explicitly requested. Follow the project's release workflow.

Use `/live-triage` for sanitized reports. For AGY media, follow the project
guide and verify editable sources and approved exports in private S3.
