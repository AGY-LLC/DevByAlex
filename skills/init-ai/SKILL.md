---
name: init-ai
description: "Provision or reconcile project-scoped DevByAlex skills and project state. Preserve existing work, identify the active tracker and release process, and recommend the next approved step."
argument-hint: "[path to the app folder: defaults to cwd]"
license: MIT
metadata:
  author: alex-yoza
  version: "0.2.0"
---

# init-ai: Bootstrap or integrate the DevByAlex workflow

## Goal

Prepare the target (argument or current directory) for Claude Code and
Codex. Establish accurate state, preserve existing work and recommend the
next action. Read applicable project instructions before choosing a mode.

## Done when

- **AGY default.** Use the reviewed installer with `--workflow-only --dry-run`,
  then `--workflow-only` for the standalone script. If a managed copy exists,
  use that single copy. Keep the existing project records and release gates.
  Use the pinned repository file check. Do not create a documentation kit
  unless explicitly requested. On Linear, checkpoint every push and every
  handoff on the issue. Skip local work queues, STATUS and AI_WORKFLOW
  templates even in full mode. Preserve existing files as project context.
- **Full tools.** If the target already has a DevByAlex stamp and the
  installed skills, templates and knowledge, continue directly to inventory.
  Resolve the real skill directory first, then use `../../templates/` and
  `../../knowledge/` from there. An installed skill does not contain the installer.
  For a first install, use a trusted DevByAlex source checkout. Preview
  `./install.sh "<app>" --dry-run`, then install from the same checkout.
  For incomplete or legacy installs use `dev-update` to verify the source
  and plan repairs. Never reinstall automatically during reconciliation.
- **Inventoried** (read-only): VCS state; stack (manifest, framework, package
  manager, TypeScript, ORM, test runner, lint, CI); built surfaces (routes,
  components, API, schema, payments); auth presence, kept separate from
  validation, which code can't show; existing screens; UI copy with decision
  leakage (universal rule 31: explanatory paragraphs, spec or ADR text,
  doc-style headings); existing tests; existing DevByAlex docs (present means
  integrating: read and preserve them); scattered feature or decision docs
  outside the workflow files; orphans (dead routes and exports, unused deps,
  scratch scripts, `.bak` copies, superseded docs), split into substantial
  work and trivial litter. Check applicable AGENTS.md, CLAUDE.md, README,
  tracker ownership, active PRs, deployment workflows and release rules.
- **Tracker.** On AGY-LLC repositories establish [Linear](../../knowledge/workflow/linear.md)
  as the engineering tracker. Verify workspace and team from the approved
  mapping, confirm repository ID and base, and record the route for both
  AGENTS.md and CLAUDE.md without exposing private links publicly. For other
  organizations preserve their choice. Verify a live read from each runtime
  before enabling a worker. Keep local queue history read-only on Linear.
- **Classified** as blank (no app code), scaffolded (skeleton and tooling, no
  features), partial (some features or auth) or mature (broad coverage, mostly
  validation and launch work left).
- **Stamped** for full onboarding only. For tooling-only installs, keep
  existing project conventions and skip creating workflow documents. In full
  mode copy only absent files. Fill app name, stack, project identifier and
  date. Use the approved staging URL when available, otherwise record pending.
  Skip local queues when the project uses a tracker. Never create parallel
  sources of work.

  | Template | Destination |
  |----------|-------------|
  | `DECISIONS.md`, `SPEC.md`, `IMPLEMENTATION_GUIDE.md`, `ACCEPTANCE_TESTS.md`, `secrets.manifest.json` | same name in `docs/` as needed |
  | `STATUS.md`, `BUGS.md`, `TWEAKS.md`, `TODO.md`, `FEEDBACK.md`, `AI_WORKFLOW.md` | local queue projects only, under `docs/` |
  | `auth-feature-card.md` | `docs/features/authentication.md` |
  | `feature-card.md` | `docs/features/_TEMPLATE.md` |
  | `adr-README.md`, `adr-feature.md` | `docs/adr/README.md`, `docs/adr/_TEMPLATE.md` |
  | `wireframes-README.md` | `docs/wireframes/README.md` |
  | `verify-SKILL.md` | `.claude/skills/verify/SKILL.md` (app-owned). If free, link `.agents/skills/verify` to `../../.claude/skills/verify`. |

- **Backfilled additively** into files that already exist, appending only
  what is missing and leaving every line and checkbox as found: in
  `SPEC.md`, the **Auth & access**, **Legal, privacy & compliance** and **SEO &
  discoverability** sections as `(needs review)` stubs; in `STATUS.md`, the two
  hard gates, brand and feature-ADR plan rows, release-scope work, CI,
  staging deployment, acceptance authoring and execution, and applicable
  launch and live checks. Start new checks unchecked. In `DECISIONS.md`
  add missing Goal, Project delivery and Hard rules sections from the
  template above the existing log. Tag an unapproved goal `(needs review)`. A section that may
  exist under other wording is flagged, not duplicated.
- **Secrets.** Record the names-only manifest under the project key when
  applicable. Replace example fields with the actual names. Follow
  [the secrets guide](../../knowledge/stack/secrets-passworder.md) for an
  authorized migration only. Missing access is a pending setup item.
- **Local queues only.** Reconcile STATUS using the rules under Decisions.
- **Routing.** Record the tracker, release filter, supported surfaces,
  account posture, PR base, CI requirements and deployment method in the
  project's decisions or link to their existing homes. Use the
  [delivery policy](../../knowledge/workflow/delivery.md) for bugs, orphan
  reports and design findings. Report substantial orphaned work for a
  keep-or-remove decision. Never file external issues without authorization.
- **Wired in.** Offer a shared pointer in AGENTS.md to the workflow map,
  with CLAUDE.md importing it where appropriate. Avoid circular imports.
  Preserve existing instructions. Commit project-scoped workflow files
  together when committing is authorized.
- **Reported:** path, stack and maturity; files created vs. left alone;
  backfilled stubs; stage and the one next action; what is present but
  unvalidated (auth, count of validation-pending features) with the note that
  the goal run starts by validating and hardening, not building; the ADR
  ledger and scattered docs slated for consolidation; the working branch (or
  that none exists); blockers and `(needs review)` items.

## Decisions (and why)

- **Project scope.** Use portable copies by default. The runtimes share
  one set of skills and guides. A local symlink install is for development.
- **Presence is not validation.** Authentication is checked only when a doc
  records it was security-validated; otherwise it gets "(auth present: needs
  validation)". Feature rows: Impl ✅ `(needs review)` when code exists, Tests ✅
  only when tests exist, Feat-Valid, Integ-Valid, E2E and Aligned stay ⬜
  (E2E `n/a` only for features with no user-facing flow), and Status is
  `in-progress`, not `done`. Why: a shipped but never validated feature is not
  done, and the board must not reward mere presence.
- **Stage from maturity:** `plan` for an empty repo, `dev` for real features.
  Plan rows are checked only for docs with real content; **Design style
  chosen** only when `docs/DESIGN.md` records a style (an existing app's
  de-facto style is `(needs review)`; changing it is `/plan-design restyle`).
  Scaffold is checked when tooling, skeleton and CI exist. Launch rows only
  when the artifact exists and passed; on integration the compliance rows and
  hard gates stay unchecked as not yet verified, not broken.
- **Backfill ADRs before the full feature loop on existing repos**
  (`/plan-guide adr-backfill`: every feature gets `docs/adr/<NN>-<slug>.md`,
  inferred entries `(needs review)`, scattered docs consolidated or removed).
  Why: without a record of what's intentional, validators flag conscious
  choices as gaps. The doc set is closed
  (`knowledge/workflow/doc-maintenance.md`): an extra doc is consolidated,
  kept by a recorded decision, or queued for removal.
- **Project delivery.** Use a topic branch and the approved PR base. Check
  ownership and Waiting on Alex before selecting work.
- **Routing**, first match wins:

  | Repo state | Next action |
  |------------|-------------|
  | existing app, requested maintenance | `/dev-goal <task>` under existing approvals and project rules |
  | launched, explicit feedback review | `/live-triage` |
  | blank, no spec | `/plan-spec` |
  | code, no spec, full onboarding | `/plan-spec reverse`, then Alex reviews the spec |
  | spec written, approval outstanding | Alex reviews the spec before the guide unless explicitly cleared to draft it |
  | approved spec, public-facing, no brand | `/marketer-brand-generation` |
  | spec, no guide | `/plan-guide` |
  | guide, no UI planned and no exemption yet | record the surface decision and request Alex's wireframe exemption if absent |
  | new UI planned, design required and missing | `/plan-design` |
  | design ready, new UI, no boards or exemption | `/plan-wireframes` |
  | existing UI without inventory or recorded exemption | `/plan-wireframes capture` |
  | approval outstanding | Alex reviews the applicable gates |
  | gates approved, no scaffold | `/dev-scaffold` |
  | no account decision | `/plan-guide` to record one |
  | accounts required, missing or unverified | `/dev-auth` or `/dev-auth validate` |
  | explicit no accounts, boundaries not yet checked | verify remaining access boundaries and record authentication as inapplicable, then continue |
  | missing ADR | `/plan-guide adr-backfill` |
  | features remain | `/dev-goal <approved scope>` |
  | all features built and validated | `/launch-observability`, `/launch-acceptance`, `/launch-verify`, then `/launch-compliance` and `/launch-readiness` |

## Hard rules

The hard rules in `docs/DECISIONS.md` apply, plus:

- Never overwrite an existing `docs/*` file without explicit confirmation.
- Never check an approval gate or a hard launch gate; they are Alex's.
- Never build anything or delete anything here; this sets up state and
  routes.
- Re-runs are idempotent: re-reconcile, never duplicate rows or re-stamp.
- Keep observed facts apart from guesses; tag every inference `(needs
  review)`, and keep STATUS short, with detail in cards and the log.
