---
name: live-triage
description: "Triage production reports and monitoring events into the project's queue using sanitized evidence, ownership checks and human decisions."
license: MIT
---

# Triage feedback

## Goal

Classify new reports once without exposing customer information or starting
an unrelated fix. Read [project delivery](../../knowledge/workflow/delivery.md)
and use the configured tracker, or the local FEEDBACK inbox if configured.

## Done when

- On [Linear](../../knowledge/workflow/linear.md) run `intake`. Default to Open.
  Use Triage only for missing details. Identify the gaps and move to Open once filled.
  Match the original source and target across migrated records, open PRs,
  parked work and recent releases before filing. Keep routine scan runs with
  the runner. A repeated finding updates the existing issue once.
- Check accessible reports and monitoring events since the previous triage.
  Disclose missing access. Compare with open and resolved issues, including
  linked PRs, ownership and Waiting on Alex. Leave parked items alone.
- Record only a sanitized symptom, affected surface, impact, reproducible
  steps, frequency and restricted source reference. Keep originals in the
  authorized support or monitoring system. Exclude raw messages, identifiers,
  tokens, request bodies and unsanitized traces from Git, PRs and reports.
- Route defects to bugs with severity and a production tag. Flag sensitive
  findings through the project's private escalation process. Treat a
  recurrence after a verified fix as a regression linked to the earlier fix.
  Route qualified cosmetics to tweaks and bounded improvements to TODOs.
  Send new scope or decisions to Alex. Record duplicates and dismissals with
  a reason. If a write is unauthorized, return the proposed routing only.
- Record source and destination IDs once. Report unresolved decisions,
  inaccessible sources and next action. Without new signal make no changes.

## Hard rules

Intake only. Never silently close an unverified issue, turn a wish into
approved work, or publish sensitive details.
