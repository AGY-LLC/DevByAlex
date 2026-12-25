---
name: dev-tweak
description: "Apply a selected cosmetic change after qualifying scope and checking visual evidence. Route defects, behavior changes and new features separately."
argument-hint: "[path to the app repo: defaults to cwd] [single tweak or explicitly requested batch]"
license: MIT
metadata:
  author: alex-yoza
  version: "0.2.0"
---

# dev-tweak: The light lane for low-risk cosmetic changes

On Linear projects follow [the Linear workflow](../../knowledge/workflow/linear.md).
Apply queue references to the same Linear issue. Record local verification without closing the story before delivery.


## Goal

Apply one eligible cosmetic change, or an explicitly requested batch.
Follow [project delivery](../../knowledge/workflow/delivery.md) for the
authoritative tracker or local TWEAKS queue, ownership and PR base.

## The qualification test (every entry, every time)

A change is a tweak only if all three hold:

1. It touches only user-visible copy, design tokens or styling values (color,
   spacing, radius, shadow, type scale), static assets, or the ordering or
   visibility of existing elements.
2. It touches no logic or branching, data model, API surface, auth or access
   control, dependency (no additions or bumps), or test file. A test that must
   change means the change is behavioral.
3. It contradicts no `active` ADR entry (`docs/adr/<feature>.md`, or
   `scaffold.md` for global tokens), including recorded copy, voice and token
   decisions. A conflict is a STATUS blocker citing the entry, not a change.

A failing entry is reclassified, never squeezed through: wrong behavior goes
to `docs/BUGS.md`, a deliberate behavior change with no new scope to
`docs/TODO.md`, and anything new to Alex as a feature proposal in STATUS
blockers. The TWEAKS entry notes where it went.

## Done when

- Every selected entry is verified, reclassified or left open with a blocker.
  Record verified results in the tracker or local `## Done` section.
- Each change is the smallest diff that fits the surrounding code and the
  `docs/DESIGN.md` token system: a styling tweak changes or reuses a token,
  never hardcodes a one-off value.
- Typecheck, lint and the existing suite are green. No new tests are written,
  and the e2e gate doesn't apply (`knowledge/workflow/e2e-gate.md` exempts
  this lane, since a change to a user flow fails qualification).
- Changed copy passed a `prose-check`-standard pass (no AI tells, no decision
  leakage into UI copy).
- Anything visual was screenshotted (key states, light and dark where
  supported) under `verification-artifacts/visual-qa/<revision>/` and passed `design-critic`
  with `docs/DESIGN.md` and the universal design rules; `CRIT-xxx` findings
  went through `fix-errors` and were re-captured until it passed.
- A changed screen structure or state set is updated in the screen inventory
  in `docs/wireframes/README.md`.
- Return the IDs and [handoff](../../knowledge/workflow/delivery.md#handoff)
  with the visual evidence link or pending state to the coordinator.

## Decisions (and why)

- **One commit for the batch is fine.** Why: the TWEAKS entries are the
  per-item record.
- **Penpot is not touched for a tweak**
  ([`../../knowledge/workflow/penpot-wireframes.md`](../../knowledge/workflow/penpot-wireframes.md)).
  Why: boards are a plan-time artifact refreshed on demand; the text
  inventory carries current state without a browser.
- **The critic still judges "just cosmetic" changes.** Why: cosmetic is
  exactly what it judges.

## Hard rules

The hard rules in `docs/DECISIONS.md` apply, plus:

- No exceptions to the qualification test.
- An existing test failing after a tweak means the change was behavioral:
  revert it and reclassify it as a bug; never adjust the test.
- Never drop an entry silently.
