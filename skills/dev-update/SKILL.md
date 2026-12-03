---
name: dev-update
description: "Re-vendors the latest DevByAlex (skills, agents, templates, knowledge/) into the current app's .claude/ with install.sh --update, using a trusted local checkout, with the stamp as a path hint, and reports old to new version. Never touches docs/ or non-managed .claude entries. Use when the user says 'update the workflow', 'pull the latest DevByAlex skills' or 'refresh the skills', or after DevByAlex improved and an onboarded app is stale."
argument-hint: "[optional: path to a local DevByAlex checkout]"
license: MIT
metadata:
  author: alex-yoza
  version: "0.2.0"
---

# dev-update: Re-vendor the latest DevByAlex into this app

## Goal

The current app's DevByAlex-managed files in `.claude/` match the latest
DevByAlex, and the user knows which version it moved from and to. The
workflow is vendored (committed copies) so a clone or CI checkout carries it
with no external brain or MCP; the cost is that an upstream improvement only
reaches an app when it is re-vendored, which is what this does.

## Done when

- Run the bundled resolver from the skill directory:
  `node resolve-source.mjs "<app-root>"` to inspect a stamped local path, or
  `node resolve-source.mjs "<app-root>" "<absolute-checkout-path>"` for an
  explicit checkout. An explicit checkout takes precedence. A stamped URL or
  repository name is provenance, not a checkout path.
- A path returned from the stamp is only a hint. Before executing anything, use
  a local checkout already trusted for this task or confirmed by the user,
  pass its absolute path explicitly to the resolver, and verify the intended
  Git revision. Local origin metadata and tracked files alone do not establish
  trust. If the checkout is missing, dirty, or untrusted, stop and explain.
- Use `source_ref` and `version` from the stamp as the previous lineage.
  Update from the intended reviewed revision in the verified checkout. Refresh
  it only through the established authorized Git workflow, then recheck the
  path, cleanliness, and exact revision. Do not pull an implicit upstream or
  execute from a checkout after a failed refresh.
- Run `"<checked-out-path>/install.sh" "<app-root>" --update` from that
  reviewed checkout. It re-syncs only managed files, prunes ones this version
  no longer ships, rewrites the stamp, and prints `old_ref -> new_ref`.
- The report gives the old and new version (or says it was already current),
  flags skill changes that could shift an in-flight build, and, if
  `docs/secrets.manifest.json` is missing, flags the one-time passworder
  migration (`knowledge/stack/secrets-passworder.md`, run through
  `/init-ai`'s additive backfill); if `docs/DECISIONS.md` has no
  `## Hard rules` section or `.claude/skills/verify/` is missing, it flags
  that `/init-ai` should be re-run to backfill them.

## Decisions (and why)

- **Manual and per app only; goal runs never self-update.** Why: a build
  should not shift underfoot mid-run. Updating every onboarded app is the
  operator command `install.sh --update-all`, not this skill.
- **The secrets migration is flagged, never run here.** Why: it registers the
  project and imports env files, which needs a deliberate step.

## Hard rules

The hard rules in `docs/DECISIONS.md` apply, plus:

- Never force the checkout pull.
- Never touch `docs/`, `STATUS.md` or a `.claude` entry DevByAlex doesn't own.
