# DevByAlex

An autonomous, stage-gated workflow that takes an app from a one-line idea to
launch-ready: packaged as a Claude Code plugin (skills + specialist agents).

**Plan** it (spec → implementation guide → wireframes, human-approved), **build**
it (scaffold → auth → a per-feature build/validate loop that `/dev-goal` pushes
until the goal is met), **verify** it for launch, then keep it improving **live**
(production errors and user feedback triaged back into the same build loop). State lives in
each target repo's
`docs/STATUS.md`; one command, `init-ai`, brings any repo, blank or existing,
under the workflow.

## Quick start

The workflow installs **per project** (`<app>/.claude/`), never user-scoped,
so it loads only inside the target app and each app's `docs/STATUS.md` stays its
own context. `/init-ai` does this for you; `install.sh` is the same provisioning
you can run by hand to bootstrap a brand-new app before `init-ai` is loaded.

```bash
# 1. Bootstrap a target app (blank or existing). This provisions the workflow
#    into <app>/.claude/ AND stamps its docs/:
/init-ai /path/to/your/app
#    Alternatively, before init-ai is available there, install from the shell:
#    ./install.sh /path/to/your/app   (copies skills+agents+templates; --symlink to dogfood)
#    then open that app and run: /init-ai .

# 2. Plan it (human-gated):
/plan-spec        # interview → docs/SPEC.md: drop screenshots of apps you like
                  #   into docs/design/references/; a picture beats adjectives
/plan-guide       # → docs/IMPLEMENTATION_GUIDE.md + docs/features/*
/plan-design      # → docs/DESIGN.md: pick the named style (PRIMARY × SECONDARY) + web-search real references of it
/plan-wireframes  # → Penpot boards (needs a write-capable Penpot MCP), drawn to that style
#    …then YOU approve the spec, guide, and wireframes in docs/STATUS.md

# 3. Build it (autonomous once gates are approved):
/dev-goal .       # push the build until the goal is met (default: dev stage
#                   complete). A slim orchestrator: each unit runs in a subagent,
#                   one green commit per unit, so it's safe to interrupt + resume.
#    Hit a bug? Jot it in docs/BUGS.md: the loop drains the bug log (fixing +
#    verifying every open bug) BEFORE it touches any feature work.
#    Small cosmetic change (copy, spacing, a color)? Jot it in docs/TWEAKS.md,
#    the light lane (/dev-tweak) drains it right after bugs, without paying the
#    full feature loop.
#    Planned change (rework a flow, adjust behavior)? Jot it in docs/TODO.md,
#    the third lane (/dev-todo) drains it after tweaks: once the app is stable,
#    most iteration is exactly this jot-and-drain rhythm.
#    Every UI-changing unit leaves a visual pulse in STATUS (staging URL +
#    screenshots), so you can judge autonomous runs at a glance.

# 4. Launch readiness (staging deploys via Pipeline by Alex on push to staging):
/launch-observability  # error monitoring + consent-gated analytics + uptime, proven on staging
/launch-acceptance     # Playwright (web) + Maestro (iOS/Android) acceptance suites
/launch-visual-qa      # boot iOS + Android, screenshot every screen, critique → fix
/launch-compliance     # legal / a11y / SEO / prose gates
/launch-store-assets   # App Store + Play icon, screenshots, listing copy
/launch-submit         # YOU run this: build + ship to TestFlight + Play internal

# 5. Live (post-launch: the loop keeps running):
#    Paste user feedback / error reports into docs/FEEDBACK.md, then:
/live-triage           # routes each item → BUGS.md [prod] / TWEAKS.md / a question
                       #   for you, and the next /dev-goal run drains those as usual
```

The committed `.claude/` is fully self-contained (skills + agents + templates +
knowledge all vendored), so any checkout, local or a CI/cloud runner, carries
the whole workflow with no MCP token or network brain.

## What's in here

```
.claude-plugin/plugin.json   plugin manifest
install.sh                   provision skills+agents+templates+knowledge into <app>/.claude; --update / --update-all re-vendor an onboarded app to the latest (version-stamped)
skills/                      all 36 skills, the workflow stages (init-ai, plan-*, dev-*, launch-*, live-*) and the supporting skills they call (scout, fix-errors, seo-audit, marketer-*, …), full committed copies, no external brain
agents/                      the 7 specialist agents the feature loop deploys, each carrying its model tier (incl. explorer: the fast-tier evidence collector, and design-critic: vets screenshots of every design change before it counts as done)
knowledge/                   written engineering practices, stack guides, checklists, workflow playbooks, and design references
templates/                   project docs, the PBA pipeline, TypeScript and ESLint presets, the local /verify skill, and media starter files
tools/media/                 opt-in media toolkit (`./install.sh <app> --with-media` -> <app>/tools/media): project media in one private, shared S3 bucket, verified + resumable transfers, run manifests, approval-gated exports, render integration, CloudFormation for the bucket and per-project roles. See tools/media/README.md
docs/WORKFLOW.md             the full architecture and invariants
docs/AUTH-PORTFOLIO.md       audited account/auth posture across registered DBA apps, with each app's governing ADR and review gaps
docs/LIVE-SYNC.md            the fully-vendored skill model (everything committed, nothing served live) + the --update pipeline
IMPLEMENT.md                 the original brief this implements
```

See **[docs/WORKFLOW.md](docs/WORKFLOW.md)** for the stage map, every skill and
agent, the existing skills it reuses, and the invariants that make autonomy safe.

## Engineering practices

Projects keep their checks in app-owned CI, lint and compiler configuration.
The PBA scaffold checks tracked verification output and local dotenv files.
Projects that choose TypeScript can copy the TypeScript and ESLint presets
with `./install.sh <app-path> --with-typescript-checks`. Use the written
workflows and stack guides to choose and adapt those checks.
See [Engineering practices](knowledge/practices/README.md).

## How it stays safe to automate

- **Human gates** between plan and dev (spec/guide/wireframes approval) and
  before the `staging → main` promotion to production: agents never self-approve.
  Staging itself deploys automatically via Pipeline by Alex on push to `staging`.
- **One green commit per unit of work**, all state in the repo (`docs/STATUS.md`
  plus the three lanes), so a `/dev-goal` push is bounded per unit, resumable,
  and reviewable even when one run covers many units.
- **Push straight to the working branch**: no per-unit branches, no PR pile-up
  that slows iteration. Runs use the current branch unless one is passed
  explicitly (use a dedicated iteration branch like `staging`, never a protected
  default). Green suite is the gate.
- **Tests trace to the spec** (test-author and implementer run blind, in
  parallel); **validators judge but don't fix**; **green suite** at every stop.
- **ADRs govern change**: every feature carries a decision record in
  `docs/adr/` (what it has, what it deliberately doesn't, and why). Automated
  reviews can't flag a documented conscious choice, and breaking an active
  decision needs explicit human confirmation, never a silent divergence.
- **Models routed by reasoning difficulty, not project importance**: fast-tier
  discovery feeds capable-tier implementation, and the strong tier is reserved
  for ambiguity, trust boundaries, and verification, which **always** runs
  strong (`knowledge/workflow/model-routing.md`). Speed comes off the
  mechanical work, never off the gates.
- **Security & privacy first**, most of all in auth.
- **Authentication is a continuously checked foundation**: password is
  app-specific, Create account and Sign in stay distinct, account management is
  optional, role/permission/tenant rules scale to the app, and method/recovery/
  step-up behavior gets an exhaustive contract. Every later feature reruns the
  stable auth regression suite.

## Requirements

- **Claude Code.** That's it for the dev loop: DevByAlex is fully self-contained.
  Every skill and the best-practice `knowledge/` are vendored into the app's
  committed `.claude/`, so there's no external brain, MCP, or token to connect for
  the build to run (locally or on a CI/cloud runner).
- A **write-capable Penpot MCP** for the wireframing stage: Penpot's official MCP
  server (v2.15+), which writes to the canvas via its `execute_code` tool. Enable it
  in Penpot (Your account → Integrations → MCP Server), then connect the cloud
  server over remote HTTP: `claude mcp add --scope user --transport http penpot
  "https://design.penpot.app/mcp/stream?userToken=YOUR_MCP_KEY"`. Read-only
  "design → code" servers can't create boards. `/plan-wireframes` stops and points
  you to setup if none is connected. It's plan-time and human-run: not part of the
  unattended loop.
- **passworder** (recommended), the secrets MCP
  (`~/dev/Startups/AlexOS/passworder`, registered user-scoped): lets the loop
  provision, sync, and locally materialize app secrets by NAME only (agents
  never see values), which live in 1Password and flow to Vercel/Fly/GitHub.
  With it connected, `generated` secrets are fully self-serve and `provided`
  ones become a fill-in-1Password request instead of a manual dashboard chore;
  without it, skills degrade to the old behavior (a needed secret is a human
  blocker). Contract + playbook: `knowledge/stack/secrets-passworder.md`.
  Already-onboarded apps do a one-time migration via `/init-ai` backfill
  (register + manifest + `import_env_file`).
- The **supporting skills** the workflow calls (`test-suite-developer`, `scout`,
  `issue-checker`, `fix-errors`, `staging-smoke-test`, `launch-readiness`,
  `prose-check`, `seo-audit`, `accessibility-critique`, `ios-audit`,
  `create-demo`, `marketer-brand-generation`, `marketer-copywriting`) live in
  `skills/` alongside the stage skills and install into `<app>/.claude/skills/` the
  same way. A committed checkout carries them: nothing is loaded over the network.
  See [docs/LIVE-SYNC.md](docs/LIVE-SYNC.md) for the vendored model and the
  `--update` pipeline.
- For a **GitHub-Actions** runner, the only secret needed is `ANTHROPIC_API_KEY`
  (authenticates Claude Code itself; not project-specific).
