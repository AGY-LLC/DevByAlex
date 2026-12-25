---
name: dev-scaffold
description: "One-time DevByAlex project baseline. Use when the user says 'scaffold the app' or 'set up the project baseline', after the guide and wireframes are approved, or when a goal run reaches an unscaffolded repo. Sets up the agreed topology, branch model, stack, lint and test commands, design baseline, CI and deploy pipeline. Runs once per project."
argument-hint: "[optional: stack overrides]"
license: MIT
metadata:
  author: alex-yoza
  version: "0.3.0"
---

# dev-scaffold: Stand up the project baseline (once)

## Goal

A runnable, linted, tested skeleton with the right topology, branch model and
deploy pipeline, so authentication and features build on solid ground instead
of bootstrapping structure mid-feature. Runs once: if **Dev → Scaffold** is
checked, consult the approved access decision and continue with the next
applicable check.

Before starting: the spec and guide are approved and the wireframe gate is approved or explicitly exempted by Alex in
`docs/STATUS.md` (else stop: the dev stage is blocked). Read the guide's stack
decisions, the spec (user-facing? mobile?), `docs/DECISIONS.md`, and
`../../knowledge/practices/data-modeling.yaml`, `project-kickoff.yaml` and
`testing.yaml`.

## Done when

- The repo has the agreed topology and shared formatting, editor, ignore,
  lint, and compiler configuration where applicable. TypeScript workspaces
  use the [DBA presets](../../knowledge/practices/README.md) or existing
  equivalent checks through the project's own configs and scripts.
- Follow [project delivery](../../knowledge/workflow/delivery.md). Record the
  tracker and integration base. Verify that the remote branches match the
  project's approved branch model.
- AGY-LLC uses [Linear](../../knowledge/workflow/linear.md). Verify the
  tracker route, including Waiting on Alex. Skip GitHub issue setup.
- Provision `waiting-on-alex` only for a GitHub Issues tracker on
  `github.com` owned by `alexanderyoza`. Confirm the owner,
  that Issues are enabled and that the repository is unarchived from
  repository metadata before any write. Read the label with
  `gh api --hostname github.com repos/OWNER/REPO/labels/waiting-on-alex --jq .name`.
  If absence is confirmed and creation is authorized, run
  `gh label create waiting-on-alex --repo github.com/OWNER/REPO --color D4C5F9 --description 'Needs Alex to review, decide, or add context'`.
  Read the label back, including when another process created it first.
  Preserve existing labels, issues and assignees. Report missing access
  or an unverified label as a blocker.
- Each workspace starts and has a passing example test. Validate configuration
  when it reads environment variables and document the variable names. The
  default Next.js `web/` app organizes code in `app/`, `components/`,
  `services/`, `lib/`, and `tests/`. It uses a Zod env schema, `.env.example`,
  and an `/api/health` route. If it uses Prisma, include the schema and initial
  migration plumbing.
- For the default user-facing layout, `marketing/` has a home route, brand
  tokens from `docs/BRAND.md` and a CTA to the app. An Expo `app/` boots to a
  screen that uses the app's API.
- For projects with a UI, implement the design baseline from
  `docs/design/RESOURCES.md`. The default web loader covers initial load,
  route transitions, and Suspense with a reduced-motion fallback. Record
  approved overrides in `RESOURCES.md`. Public Next.js surfaces add a
  1200×630 `opengraph-image.tsx` using brand tokens and absolute metadata URLs.
  Update the **Custom app loader** row in STATUS where applicable.
- Provision and verify secrets through the project's chosen provider. For
  Passworder, follow the [secrets playbook](../../knowledge/stack/secrets-passworder.md)
  for the manifest, local env file, and synchronization with configured
  targets. Record any required access or secrets that still block a target
  in STATUS.
- The applicable install, lint, typecheck, test, and build commands pass
  locally and the project's CI runs them. For Pipeline by Alex, use
  `../../templates/pba.yml` with the real components, repository checks,
  test environment, targets, and per-branch chains. The thin caller is
  `../../templates/ci-caller.yml`. Pin both the workflow and interpreter
  to the same reviewed PBA SHA. Inspect the plan with `pba plan` for the
  project's PR and push refs. Each Vercel project managed by PBA has
  `vercel.json` `"git": {"deploymentEnabled": false}`. Enable deploy targets
  only when approved and configured. Verify an actual deployment separately from CI.
  Approved private repositories can pilot pull request checks using
  `../../templates/ci-laptop-caller.yml` as `.github/workflows/ci.yml`.
  Replace each `{{PBA_SHA}}` with the same reviewed PBA commit and allow that
  reusable `pipeline.yml` revision on the runner group. Register the dispatch
  input on the default branch before testing the laptop path. The template
  starts with hosted CI. Set the repository Actions variable
  `PBA_LAPTOP_ENABLED` to `true` when ready to test the laptop. Set it to
  `false` to send new PR runs directly to GitHub-hosted runners.
  Select portable jobs under `ci.laptop_pool.gates` or `components` in
  `pba.yml`. Keep them on their configured Ubuntu runners for ordinary CI
  and fallback. Choose jobs without a deployment environment, database service,
  or dependency on the event payload. The caller runs release pushes, merge
  groups, Dependabot pull requests, and fork pull requests on GitHub. PRs,
  queue entries, and release
  pushes report the same `ci / verify` check.
  If selected checks need to queue, set `laptop_slots` to the number of
  runners required at pickup. Use `ci.laptop_pool.runner_labels` to reserve a
  slot for a longer check. Follow the [PBA runner guide](https://github.com/AGY-LLC/PipelineByAlex/blob/main/docs/usage.md#automatic-github-hosted-fallback).
  Compare CI time and estimated hosted cost for the same revision with the
  laptop available and with hosted fallback before enabling a required check.
- Keep shared project conventions in AGENTS.md. Preserve generated Next.js
  instructions and existing user rules. Import shared guidance from CLAUDE.md
  where appropriate, avoiding cycles.
- `docs/adr/scaffold.md` records the topology and what it ruled out, the
  branch model, any stack pick that diverged from the defaults, and anything
  skipped as `O`-entries, with a one-line pointer in `docs/DECISIONS.md`.
- Return the [handoff](../../knowledge/workflow/delivery.md#handoff) to the
  coordinator. Recommend `/dev-auth` only where identity is required. For
  approved no-account projects, verify remaining boundaries before features.

## Decisions (and why)

- **Topology from the spec.**

  | Workspace | What it is | Domain |
  |---|---|---|
  | `marketing/` | Next.js marketing site (landing, SEO, legal) | `{{domain}}` (apex) |
  | `web/` | Next.js **full-stack** app: UI and route handlers | `app.{{domain}}` |
  | `app/` | Expo client, only if the spec calls for mobile | app stores |

  Web-only products drop `app/`; tools that aren't user-facing (API, CLI,
  library) drop `marketing/` and may be one root project. Why: marketing and
  app have different performance and SEO profiles and deploy separately.
- **`web/` is the server.** Prisma and migrations live there and mobile calls
  `app.{{domain}}/api`. A separate `server/` only when the spec needs it
  (mobile shipping independently of web, sockets, queues, long jobs that fit
  Fly better than Vercel functions). Why: one deployable is simpler, and
  splitting later is additive.
- **Branch model.** Record the project-approved PR base, independent review,
  required checks, deployment and promotion policy. Use a topic branch.
- **Default stack** unless the guide decides otherwise: TypeScript pinned to
  6.0.x (`typescript@~6.0`), Next.js 16 with Cache Components per
  `../../knowledge/stack/nextjs.md`, Expo SDK 58, Zod at boundaries, thin
  handlers over `services/`, Prisma ORM 7 pinned per
  `../../knowledge/stack/prisma.md`, Jest and Playwright, flat ESLint config
  at a version supported by each framework, Stripe, Resend, Sentry, auth per
  `../../knowledge/stack/auth-decision.md`, pnpm workspaces, Node 24 LTS
  (`"engines": { "node": "24.x" }` exactly, not an open range, plus `.nvmrc`;
  `app/eas.json` gets a `base` build profile that `development`, `preview`
  and `production` extend, with `"node"` set to the exact version in
  `.nvmrc`). Why for the pins: npm `latest` is TypeScript 7, which
  typescript-eslint (`<6.1`) and ts-jest (`<7`) don't support yet; Vercel no
  longer deploys Node 20 and resolves an open range to its newest Node; EAS
  `sdk-58` images default to Node 22 and take only an exact version; ESLint
  10 ignores `.eslintrc.*`.
- **Pipeline by Alex is the default pipeline.** Configure its jobs and
  deployment chains in `pba.yml`. Disable Vercel's Git deploys for targets
  managed by the pipeline so they go through the same gates.

## Hard rules

The hard rules in `docs/DECISIONS.md` apply. For the scaffold in particular:

- Work on the project's approved development branch.
- Secret values are never read, printed or pasted by an agent. Keep local
  dotenv files ignored and commit a names-only `.env.example`.
- No feature data models or feature UI: only the baseline.
