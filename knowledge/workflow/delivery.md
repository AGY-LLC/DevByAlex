# Working on a project

Read the applicable project instructions (including AGENTS.md and CLAUDE.md),
the requested outcome, relevant decisions, current branch, open PRs and required
checks before changing anything. Follow the project's approved release rules.
Treat commands such as `/dev-goal` as skill names. In Codex use `$dev-goal`
and the `dba-<role>` agents. In Claude Code use the slash form and the plain
role names. Both read the same project files.

## Resolve the tracker

AGY projects use [Linear](linear.md) for engineering work throughout
planning, delivery and support. Apply that procedure before any queue,
claim, review, release or completion step, including standalone skills.
For other projects honor the selected tracker and the project's explicit
permissions. Local file instructions apply only in local queue mode.

## Choose one task

- For maintenance, work on the requested issue or bounded change. If asked to
  choose, select one eligible item in project priority order. Only an explicit
  batch or full build goal authorizes processing multiple items.
- Use the configured tracker as the single work queue. Check the latest state,
  ownership, labels, dependencies and linked PRs before starting and before
  publishing. Skip work owned by someone else, already addressed, duplicated
  by an open PR or blocked. Follow the project's claim process when authorized.
  If the tracker is unavailable, report the gap. Never infer an empty backlog.
- **Waiting on Alex** and the GitHub label `waiting-on-alex` park an issue
  or PR. Do not claim, work or remove the marker. When a decision is needed,
  summarize the question and recommendation once. Update the tracker only
  when authorized. Continue independent work within the requested scope.
- If a project uses local queues, use `docs/BUGS.md`, `TWEAKS.md` and
  `TODO.md`. References to these files in skills mean the corresponding
  tracker categories on tracker-backed projects. Never maintain two queues.
  Route defects to reproduction and repair, cosmetic work to `dev-tweak`,
  decided behavior changes to `dev-todo` and new scope to Alex.
  A failed reproduction stays open and blocked with the evidence needed.
  Retry only when new evidence arrives. Close only after verification.

## Deliver the change

1. Distinguish the topic branch from the PR base and production branch.
   Use an isolated topic branch or worktree from the project's integration
   base. Preserve other work. A branch argument never grants permission to
   push directly to a protected or integration branch.
2. Verify the requested outcome, rerun affected checks and use the project's
   CI requirements. A missing runner, skipped required check or inaccessible
   evidence stays pending. Capture UI evidence against the tested revision.
3. Report local results. When publication is authorized, push only the topic
   branch and open or update one PR for the change against the approved base.
   Require independent review and passing required checks for its current head.
   If the head changes, recheck. Respect project merge authorization.
4. Where staging exists, verify CI and deployment separately for the resulting
   staging commit. A successful push or green build alone proves no deployment.
   For AGY, standing authorization covers a fully qualified
   [Linear promotion](linear.md). Other projects require their own
   authorization. Always review the entire diff and require the project's
   promotion PR and checks. Never infer production, over-the-air
   publishing, migration or store authorization from permission to merge.

## Handoff

On Linear the coordinator updates the issue after every push and at handoff.
Use STATUS only for local queues. A standalone skill is its own
coordinator. Workers return the outcome, task IDs, branch and tested revision,
checks run and gaps, affected surfaces, staging URL if deployed, shared evidence
URL or `pending` or `n/a`, PR and review state, blockers and next action. Use
`pending` for local-only captures and `n/a` only when no UI evidence applies.
Keep raw logs in ignored verification storage. Write one concise entry only
when tracked project state changed. Avoid a second commit solely to log the
first one's SHA. Put post-commit results on the PR or in the verification run.

## Release scope

Use the project's supported surfaces and approved release scope. For local
queues every open bug, tweak and TODO blocks launch by default. For a tracker,
use the recorded release filter across all three categories. Without an
approved filter include every open item in those categories. Blocked and
parked items still count when in scope. Verify the queue again before release.
A release candidate needs current evidence for every required surface and
manual step. A changed revision invalidates prior passes. Keep Alex's approval
gates separate from measured results.
