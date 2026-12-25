---
name: launch-submit
description: "Builds and submits the React Native app to TestFlight and Google Play internal testing. Use only when the user explicitly says 'submit to the stores', 'ship to TestFlight', 'push to Play internal testing', 'eas submit', 'run the release lane' or 'deliver the build'; never on a schedule. Detects Expo (EAS) or bare RN (Fastlane), then hard-preflights: audits clean, legal and accessibility gates signed off, acceptance green, store assets present, version and build bumped. Records the submission in STATUS. Never promotes to production; that stays Alex's call."
argument-hint: "[authorized store targets, ios | android | both] [--dry-run for preflight only]"
license: MIT
metadata:
  author: alex-yoza
  version: "0.2.0"
---

# launch-submit: Build and submit to TestFlight + Play internal

On Linear projects follow [the Linear workflow](../../knowledge/workflow/linear.md).
Read the current release scope including blocked and parked issues. A failed lookup cannot count as an empty queue.


## Goal

A verified build reaches the requested TestFlight or Play internal track,
with the remaining human steps
spelled out. Runs only when the user explicitly asks ("submit to the stores",
"ship to TestFlight", "push to Play internal", "eas submit", "run the release
lane", "deliver the build"). `--dry-run` reports go or no-go per gate and
builds nothing. Resolve the supported targets from the project. Require
explicit authorization for each selected store before submitting.

## Done when

- **Preflight passed**, every gate confirmed before anything irreversible:
  - STATUS hard gates *Legal & compliance passed* and *Accessibility (WCAG 2.2
    AA) passed* are checked by Alex;
  - check the [release scope](../../knowledge/workflow/delivery.md#release-scope)
    again. No open bugs, tweaks or TODOs may remain in scope, including
    blocked items. An unavailable tracker leaves preflight pending.
  - `launch-readiness` is clean and current (run it if stale);
  - review the applicable store requirements with `launch-compliance` and,
    for Apple submissions, a current `ios-audit`.
  - confirm **Acceptance suite passed against staging** against the exact
    candidate. Check the actual CI, deployment, required surface results,
    manual sign-offs and linked [staging evidence](../launch-verify/evidence.md).
    Re-run `check-evidence.mjs` with current counts. Missing, skipped,
    partial or stale evidence blocks submission even if STATUS is checked.
  - verify applicable visual QA, smoke and readiness checks and the target
    store's `metadata.json`. For AGY, verify approved S3 exports against the
    manifest. Use only the requested supported stores.
  - marketing version and build numbers are bumped, consistent across
    selected platforms and unused on each target store.
  - required signing credentials and API access for each selected target
    are available via the approved release environment.
  A failed gate ends the run with a report naming it; a missing secret is
  named, never worked around.
- Follow the project's approved store workflow first. A web deployment,
  over-the-air update and signed store release require separate authorization.
  If the project has no dedicated workflow, use the following fallback only
  for explicit store submissions. Build with EAS (`eas build` with the
  store-submission profile) when `eas.json` or Expo config exists, else
  Fastlane (`gym`/`build_app` for iOS, `gradle bundleRelease` AAB for
  Android). A failed build stops the run. With neither EAS nor Fastlane set up,
  stop and recommend the one that fits rather than half-configuring a release
  pipeline.
- **Submitted**: iOS to TestFlight's internal group (`eas submit` or `pilot`),
  Android to the `internal` track (`eas submit` or `supply`), store metadata
  uploaded where the lane supports it or flagged for a manual paste, and
  store-side processing notes surfaced.
- STATUS has **Launch → Internal delivery recorded**
  checked with version, build numbers, date and build links, plus a log line;
  material decisions are in `docs/DECISIONS.md`.
- The report lists what stays human: export compliance, tester invites,
  promotion past internal, and App Review submission.

## Decisions (and why)

- **Human-triggered, every time.** Never from a cron, a schedule or `dev-goal`;
  when the dev loop reaches "ready to submit", it suggests this skill. Why: a
  submission reaches reviewers and testers and burns a build number for good.
- **Stop at TestFlight and Play internal.** Promotion to closed, open or
  production tracks, App Review submission and public release are left to
  Alex. Why: the public release is Alex's call in the store consoles.
- **Preflight before build.** Why: everything after the build is irreversible,
  and a duplicate build number is the most common avoidable failure.

## Hard rules

The hard rules in `docs/DECISIONS.md` apply, plus:

- Never self-check the Legal or Accessibility gate.
- Signing keys, API keys and service-account JSON never touch the repo, disk
  in the project, or logs.
- Never submit a failed or stale artifact.
- `--dry-run` never builds or submits.
- Never promote past TestFlight or Play `internal`.
