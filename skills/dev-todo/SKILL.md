---
name: dev-todo
description: "Implement a selected planned behavior change with regression coverage. Route defects, tweaks and new scope to the right owner."
argument-hint: "[path to the app repo: defaults to cwd] [--branch <name>]"
license: MIT
metadata:
  author: alex-yoza
  version: "0.2.0"
---

# Implement a planned change

On Linear projects follow [the Linear workflow](../../knowledge/workflow/linear.md).
Apply queue references to the same Linear issue. Record local verification without closing the story before delivery.


## Goal

Apply one eligible change to existing behavior or an explicitly requested
batch. Follow [project delivery](../../knowledge/workflow/delivery.md).
Read the selected tracker item or local TODO and applicable ADRs.

## Done when

- Every selected entry was routed before any work. Send broken behavior to
  `docs/BUGS.md`; cosmetic-only (passes `/dev-tweak`'s qualification test) to
  `docs/TWEAKS.md`; feature-sized (a new capability, data model, API surface,
  substantial dependency, or anything needing a spec conversation) to Alex as
  a feature proposal in STATUS blockers; a conflict with an `active` ADR entry
  as a blocker citing it. Each moved entry notes where it went.
- Each qualified entry, in listed order and respecting dependencies:
  - a behavior change has a test for the new behavior that failed first and
    now passes; a change with no behavior change proves itself by the
    existing suite;
  - typecheck, lint and the full suite are green;
  - changed copy passed a prose pass, and anything visual passed
    `design-critic` on screenshots under `verification-artifacts/visual-qa/<revision>/`;
  - a reshaped user-facing flow covered by an acceptance flow
    (`knowledge/workflow/e2e-gate.md`) has its Playwright or Maestro flow
    updated and re-run green;
  - a material decision is recorded (that feature's `docs/adr/<id>.md`, or
    `docs/DECISIONS.md` when cross-cutting);
  - record the verified outcome in the tracker or local `## Done` section.
- An entry that failed its gate twice is a STATUS blocker with what was
  tried.
- Return IDs, reroutes and [handoff](../../knowledge/workflow/delivery.md#handoff)
  to the coordinator. Leave blocked entries open.

## Decisions (and why)

- **Route before work.** Why: qualification first is what keeps this lane
  from becoming a way around the feature loop and the plan gates.
- Keep work bounded to the requested scope. Check open TODOs alongside
  bugs and tweaks in the approved release scope before launch.

## Hard rules

The hard rules in `docs/DECISIONS.md` apply, plus:

- Nothing feature-sized is built from this lane.
- Suite green at every stop.
