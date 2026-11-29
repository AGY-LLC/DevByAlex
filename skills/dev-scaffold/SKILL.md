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
checked, route to `/dev-auth` or the feature loop instead.

Before starting: the spec, guide and wireframe gates are checked in
`docs/STATUS.md` (else stop: the dev stage is blocked). Read the guide's stack
decisions, the spec (user-facing? mobile?), `docs/DECISIONS.md`, and
`../../knowledge/practices/data-modeling.yaml`, `project-kickoff.yaml` and
`testing.yaml`.

## Done when

- The repo has the agreed topology and shared formatting, editor, ignore,
  lint, and compiler configuration where applicable. TypeScript workspaces
  use the [DBA presets](../../knowledge/practices/README.md) or existing
  equivalent checks through the project's own configs and scripts.
- The remote branches reflect the project's approved branch model.
- `web/` boots with its directory conventions (`app/` routes, `components/`,
  `services/`, `lib/`, `tests/`), a Zod-validated env module, `.env.example`
  (names only), Prisma 7 with an empty schema and first-migration plumbing, a
  `/api/health` route, and one green example test.
- `marketing/` (user-facing) boots with a home route, brand tokens from
  `docs/BRAND.md` and a CTA to `app.{{domain}}`; `app/` (mobile) boots to a
  screen against `app.{{domain}}/api` with one green test.
- The design baseline from `docs/design/RESOURCES.md` is in: the custom app
  loader (wired to initial load, route transitions and Suspense, reading as the
  `docs/DESIGN.md` style, with a `prefers-reduced-motion` fallback) or an
  override recorded in `RESOURCES.md`, and a 1200×630 OG image generated from
  brand tokens on every web surface (`opengraph-image.tsx` with `next/og`,
  `og:image` and `twitter:image` as absolute URLs). The **Custom app loader**
  row in STATUS is checked.
- Secrets are provisioned through passworder
  (`../../knowledge/stack/secrets-passworder.md`): `docs/secrets.manifest.json`
  filled, `generated` entries generated, `provided` ones requested with obtain
  hints, the local env file written, the project registered with components
  mirroring the `pba.yml` targets, staging synced and verified. Without the
  passworder MCP, provisioning is a STATUS blocker instead.
- The applicable install, lint, typecheck, test, and build commands pass
  locally and the project's CI runs them. For Pipeline by Alex, use
  `../../templates/pba.yml` with the real components, repository checks,
  test environment, targets, and per-branch chains. The thin caller is
  `../../templates/ci-caller.yml`. Inspect the plan with `pba plan` for the
  project's PR and push refs. Each Vercel project managed by PBA has
  `vercel.json` `"git": {"deploymentEnabled": false}`. Enable deploy targets
  as their secrets become available.
- `CLAUDE.md` documents the workspace layout and conventions. `web/` and
  `marketing/` keep Next's managed `AGENTS.md` block as generated, committed
  and imported from their `CLAUDE.md` (`@AGENTS.md`).
- `docs/adr/scaffold.md` records the topology and what it ruled out, the
  branch model, any stack pick that diverged from the defaults, and anything
  skipped as `O`-entries, with a one-line pointer in `docs/DECISIONS.md`.
- STATUS shows **Dev → Scaffold** checked with a log line (branch, commit,
  workspaces), `## Next action` is `/dev-auth`, and the work is pushed to the
  project's working branch.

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
- **Default branch model.** The initial commit establishes `main` for
  production. Development happens on `staging` or the working branch passed
  to `dev-goal`. Production moves through reviewed promotions.
- **Default stack** unless the guide decides otherwise: TypeScript pinned to
  6.0.x (`typescript@~6.0`), Next.js 16 with Cache Components per
  `../../knowledge/stack/nextjs.md`, Expo SDK 58, Zod at boundaries, thin
  handlers over `services/`, Prisma ORM 7 pinned per
  `../../knowledge/stack/prisma.md`, Jest and Playwright, ESLint 10 flat
  config, Stripe, Resend, Sentry, auth per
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
