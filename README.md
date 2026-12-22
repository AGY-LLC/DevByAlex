# DevByAlex

Shared development scripts and workflows for Claude Code and Codex.

## Script-only installation

Use a trusted, reviewed DevByAlex checkout and the canonical project path.
This installs one self-contained Node script. It leaves instructions, skills,
registration and any existing full installation untouched.

```sh
./install.sh /path/to/app --workflow-only --dry-run
./install.sh /path/to/app --workflow-only
node /path/to/app/scripts/devbyalex-linear.mjs --help
```

Use the same runner in DevByAlex at `knowledge/workflow/linear.mjs`.
For upgrades supply `--previous-sha256 HEX` from the previously approved
release. Point both runtimes at the script in their existing entry point.
See [Linear delivery](knowledge/workflow/linear.md) for the runner contract.

For a single dispatcher host, run `node tools/linear-dispatcher.mjs --help`
in this checkout. Use one private directory on that host for all competing
claims, checkpoints and promotions. Verify each scheduler separately. Workers
on independent machines need a common dispatcher or shared lock. If the writer
cannot enforce the selected Ready version at commit, keep pickup manual.

## Repository checks

From a project checkout run `node /path/to/DevByAlex/knowledge/workflow/repository.mjs BASE [HEAD]`.
[The workflow](.github/workflows/repository-files.yml) runs on pull requests and merge groups.
In another repository replace `uses: ./` with `uses: AGY-LLC/DevByAlex@<reviewed-commit-sha>`.
The action reads Git trees with read-only access. Keep specs and decisions in the
project and work updates in Linear. Store generated test output as CI artifacts.

## Full installation

Use Bash, Git and Node.js 22.18 or newer. From a trusted source checkout,
preview an existing project directory before installing.

```sh
./install.sh /path/to/app --dry-run
./install.sh /path/to/app
```

Open the target project. Use `$init-ai` in Codex or `/init-ai .` in Claude
Code for onboarding. The installed skill uses the files already present.
It can preserve an existing workflow or set up the full planning documents.
Installing alone leaves project instructions, docs and unrelated skills alone.

| Option | Effect |
|---|---|
| `--dry-run` | Show planned files and conflicts without writing. |
| `--update` | Refresh the recorded installation and check for local edits. |
| `--with-typescript-checks` | Seed app-owned [compiler and lint presets](knowledge/practices/README.md). |
| `--with-media` | Install the [media toolkit](tools/media/README.md) and seed missing configuration and guide. Configure the project and verify access before use. |
| `--symlink` | Use local source links for development on this machine. |
| `--uninstall` | Remove unchanged managed files and the local registration. |

Read [installation and updates](docs/LIVE-SYNC.md) before upgrading a
legacy install. Commit the project-scoped runtime files together when
authorized. Both runtimes use the same 36 skills and seven role definitions.

## Existing product

Start with the requested task, for example `$dev-goal fix issue 42` or
`/dev-goal fix issue 42`. Follow [project delivery](knowledge/workflow/delivery.md).
Check the configured tracker, ownership, Waiting on Alex and related PRs.
Use a topic branch and the project's approved PR base. Local verification,
review, CI, deployment and promotion each have distinct evidence. A full
backlog pass or production action requires its own explicit scope.

## New product

The commands below use Claude notation. In Codex invoke the same names
with `$`. Apply only the stages supported by the project.

1. `/plan-spec` writes the product goal and decisions. Alex reviews the spec
   before `/plan-guide`. For a public product establish the brand first.
2. `/plan-guide` creates cards and decision records. Use `/plan-design` and
   `/plan-wireframes` for new screens. Generation needs a write-capable
   Penpot connection. Capture mode inventories existing screens without it.
   Alex approves spec, guide and wireframes, or records a wireframe exemption.
3. `/dev-goal complete the approved build` runs applicable scaffold,
   access and feature checks. An approved no-account posture gets boundary
   checks without adding login.
4. Confirm the release scope and actual staging deployment. Configure
   `/launch-observability`. Write scenarios with `/launch-acceptance`, then
   run `/launch-verify` and check [staging evidence](skills/launch-verify/evidence.md).
   Complete visual QA, smoke testing, compliance and readiness. Alex signs
   off the required gates.
5. For mobile, prepare `/launch-store-assets`. Only explicit authorization
   triggers `/launch-submit` for internal testing. Production promotion,
   public store release and over-the-air updates are separate decisions.
6. `/live-triage` routes sanitized feedback through the project's queue.

See the [workflow](docs/WORKFLOW.md), [engineering practices](knowledge/practices/README.md)
and [verification workflow](.github/workflows/installer.yml). For AGY media,
use the project guide and private S3 for permanent storage.

## Test the workflow

Run `node --test test/*.test.mjs` from this checkout with Git and Bash
available. These tests use temporary projects and synthetic staging results.
They cover migration, conflict handling, portability across clones, release
gates and references between guides. The CI workflow also tests the pinned
PipelineByAlex integration and TypeScript presets.
