---
name: dev-update
description: "Preview and refresh one project's installed DevByAlex files from a verified local source checkout. Use for workflow updates and drift checks."
argument-hint: "[absolute path to a trusted DevByAlex checkout]"
license: MIT
---

# Update DevByAlex

## Goal

Update only the requested project's managed files from an identified,
reviewed revision. Report the old and new commits, local conflicts, outdated
instructions and any project-owned follow-up. Never self-update during a build.

## Done when

- Read `version` and `source_ref` from `.claude/.devbyalex.json` when present.
  A repository name or URL identifies the
  source. An old absolute path is only a hint. Prefer an explicit trusted
  checkout. From this skill directory, run
  `node resolve-source.mjs "<app>" "<absolute-checkout>"`. Omit the second
  argument only to validate a legacy local path. Verify trust independently
  before executing anything there. A matching remote alone cannot establish it.
- For latest, on a clean local `main` run `git fetch origin main` then
  `git merge --ff-only FETCH_HEAD`. Confirm HEAD equals the fetched commit.
  For an explicitly pinned update confirm HEAD equals the reviewed full SHA.
  Re-run the resolver and record the revision before using the installer.
- Run `./install.sh "<app>" --update --dry-run` from that checkout. Resolve
  conflicts and compare changed app-owned instructions, verify skill and
  retired runtime copies separately. If the stamp is missing, report it and
  preview a first install instead. Never guess ownership.
- When an update is requested and the preview is clear, repeat without
  `--dry-run`. Verify the installed source ref, review the diff and follow
  [project delivery](../../knowledge/workflow/delivery.md). Report the old
  and new versions and commits, including an unchanged result. Flag skill
  changes that affect work in progress. Report missing
  verify, decisions or secrets setup for additive `init-ai` backfill.

## Hard rules

Stop on a failed refresh, dirty source, unverified revision or unresolved
collision. Never force a pull, replace app-owned docs or run a bulk update.
