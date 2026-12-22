---
name: launch-visual-qa
description: "Review screenshots of the running app on each supported platform against the current design and screen inventory. Use Maestro on native targets and browser captures on web. Report evidence by revision and route findings for repair."
argument-hint: "[optional: screens/flows to focus on, or a platform: web | ios | android (defaults to supported surfaces)]"
license: MIT
metadata:
  author: alex-yoza
  version: "0.2.0"
---

# Review the running app across supported platforms

## Goal

Review critical screens on each supported platform against the current
spec, design and screen inventory. Require an independent reviewer.
Use browser captures for web and Maestro with the corresponding simulator
or emulator for native targets. Read the guide, feature cards and STATUS.
Route findings to `fix-errors`.

## Done when

- Every in-scope screen is captured on each required platform in its empty, loading,
  error, populated and any onboarding or upgrade state, using the approved web flows or native
  Maestro flows under `.maestro/`. Use stable device profiles and seed data. States the
  UI can't reach are `[manual]`. Screenshots are named
  `<platform>-<screen>-<state>` under `verification-artifacts/visual-qa/<revision>/` by platform.
  Missing tooling or outstanding manual checks keep that surface pending.
- `design-critic` (`agents/design-critic.md`, or `general-purpose` with that
  brief) reviewed every screenshot against the current screen inventory, `docs/DESIGN.md`,
  the Universal Checklist in
  [`../../knowledge/design/universal-design-rules.md`](../../knowledge/design/universal-design-rules.md)
  and the spec, for layout breakage (clipping, overlap, truncation, safe
  areas, keyboard), contrast in each supported light and dark mode, state
  correctness (loading always shown, empty states, error recovery), platform
  feel (navigation, back and swipe-back, hit targets, Dynamic Type and font
  scaling), iOS and Android parity bugs, and clear AI-UI tells (depth is
  `uiux-audit`'s).
- Capture files are uploaded to CI or shared verification storage for the
  exact revision. The pull request or existing issue links that run and lists
  each `VIS-xxx` finding with severity, screenshot name, affected platforms,
  likely source file, and expected and observed behavior. Record evidence as
  pending while captures are only available locally.
- `fix-errors` drove the queue to zero (`issue-checker` first on findings that
  are ambiguous from the screenshot), and the affected screens were
  re-captured and match intent, or remaining items are STATUS blockers with
  reasons.
- The coordinator checks Visual QA only for complete shared evidence on
  every required platform at the candidate revision. A focused run updates
  only the affected feature. Report unresolved items and the next action.

## Decisions (and why)

- **The critic is never the builder.** Why: a builder vetting its own
  screenshots grades its own work.
- **Judge against intent.** Assess the approved design and spec. Stale Penpot
  boards alone are insufficient grounds for a finding.
- **Report uncertain findings as `low`; never invent one.** Why: dropped
  findings hide real bugs and invented ones waste fix cycles.
- **A visual fix counts only once the re-captured screenshot looks right.**
  Why: a code change is not proof of a visual result.
- **Appearance only.** Flow correctness (`launch-acceptance`,
  `launch-verify`), compliance (`launch-compliance`) and a full design audit
  (`uiux-audit`) stay separate.

## Hard rules

The hard rules in `docs/DECISIONS.md` apply, plus:

- Audit, don't fix.
- Never imply both platforms ran when one was skipped.
- Seed or test accounts only in screenshots; no real user data or secrets.
