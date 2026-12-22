# {{APP_NAME}}: DevByAlex Status

> Keep only current milestones, decisions awaiting Alex, a next action and
> links to the authoritative tracker and verification runs. The coordinator
> reconciles changed state once. Use absolute dates. Mark unverified items
> pending. Keep only applicable project surfaces and record exemptions.

**Stage:** plan <!-- plan | dev | launch | live -->
**Updated:** {{DATE}} <!-- date · commit · branch -->
**Stack:** {{STACK}}
**Queue and release filter** — _tracker link or local BUGS, TWEAKS and TODO_
**PR base and review requirements** — _project rule_
**Required surfaces and manual steps** — _acceptance plan link_

## Gates requiring Alex’s approval

- [ ] Spec approved
- [ ] Implementation guide approved
- [ ] Wireframes approved or exemption recorded by Alex
- [ ] Production promotion approved for the reviewed candidate
- [ ] Legal & compliance passed   ← **hard gate**: not ship-ready until the `/launch-compliance` scan is clean
- [ ] Accessibility (WCAG 2.2 AA) passed   ← **hard gate**: not ship-ready until the a11y audit is clean

## Plan

- [ ] `docs/SPEC.md` written
- [ ] Brand foundation (`docs/BRAND.md`): if public-facing (`/marketer-brand-generation`)
- [ ] `docs/IMPLEMENTATION_GUIDE.md` written
- [ ] Feature ADRs seeded in `docs/adr/` before running the full feature loop
- [ ] Design style chosen (`docs/DESIGN.md`): PRIMARY × SECONDARY via `/plan-design`, with web-searched real-world references recorded (rides under the wireframes gate)
- [ ] Wireframes created (`docs/wireframes/`)
- [ ] Design resources specced (`docs/design/RESOURCES.md`): loader · marketing load-in · OG preview image

## Dev

- [ ] Scaffold (one-time baseline)
- [ ] Custom app loader where applicable, or recorded override
- [ ] Authentication and applicable access checks validated from
      `docs/features/authentication.md`. For no accounts, link the approved ADR
      and any remaining operator or service checks.

> Preserve the access decision in `docs/adr/auth.md`. Later features rerun
> applicable regression checks.

### Features

Build order top-to-bottom. Per-step legend: ⬜ not started · 🟡 in progress · ✅ done · ❌ failing.
Status: `todo` → `in-progress` → `blocked` → `done`.
E2E = golden-path flow green against the running app (Playwright web /
Maestro native); `n/a` when the feature has no user-facing flow.

| # | Feature | Spec | Wireframe | Tests | Impl | Feat-Valid | Integ-Valid | E2E | Aligned | Status |
|---|---------|:----:|:---------:|:-----:|:----:|:----------:|:-----------:|:---:|:-------:|--------|
| 1 | _(seeded by `/plan-guide`)_ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | todo |

## Launch

**Candidate** — _staging SHA, environment, shared evidence URL and run date_

- [ ] No open bugs, tweaks or TODOs in the approved release scope
- [ ] CI passed for the candidate
- [ ] Staging deployment verified for the same commit
- [ ] Observability wired: error monitoring (PII-scrubbed) + consent-gated analytics + uptime, verified on staging (`/launch-observability`)
- [ ] Acceptance tests written (`docs/ACCEPTANCE_TESTS.md`)
- [ ] Acceptance suite passed against staging (`/launch-verify`) for every required surface and manual step on the candidate
- [ ] Visual QA passed on supported platforms with shared evidence
- [ ] Staging smoke test passed
- [ ] Launch-readiness audit passed
- [ ] Legal/compliance scan passed: ToS, privacy policy, cookie consent (`/launch-compliance`)
- [ ] Accessibility audit passed (WCAG 2.2 AA)
- [ ] SEO audit passed
- [ ] Prose pass done
- [ ] Store listing assets verified for applicable stores
- [ ] Internal delivery recorded per requested store, only after explicit authorization

## Live (post-launch)

- [ ] Observability receiving real production events (not just the staging test events)
- [ ] Sanitized feedback triaged in the authoritative queue

## Next action

<!-- One approved next action. Use plan-spec for a new app. -->
→ _requested task or planning step_

## Blockers / open questions

- _(none)_

## Log

<!-- Newest first, about 15 lines maximum. Date, work ID, outcome, tested
revision and affected surfaces. Link the PR and shared evidence, or mark
evidence pending or n/a. Invalidate release results if the candidate changes. -->
- {{DATE}}, init-ai, workflow bootstrapped.
