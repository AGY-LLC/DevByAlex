# Engineering practices

Keep repeatable requirements in the project's checked-in configuration, scripts,
and tests. Run the same commands in local verification and CI. Review changes to
those checks with the same care as changes to the application.

## Repository checks

The [Pipeline by Alex scaffold](../../templates/pba.yml) includes two Git checks.
Keep them in the app's `pba.yml` when it adopts the scaffold.

- `verification-artifacts` rejects tracked run output. Save captures and traces
  to CI artifacts, shared storage, or the ignored `verification-artifacts/`.
- `local-env-files` checks tracked paths for `.env`, `.env.local`, and
  `.env.*.local` at any depth. Use matching ignore entries. Commit a names-only
  `.env.example` for setup and use the project's secret scanner to check file
  contents.

The default TypeScript component steps run the app's `typecheck`, `lint`, and
`test` scripts in CI. Use `/verify` to run the commands locally, or wire them
into the project's Git hooks for automatic local enforcement.

## TypeScript checks

For a project that chooses TypeScript, copy the
[presets](../../templates/quality/) to `config/devbyalex/` with
`./install.sh <app-path> --with-typescript-checks`. An app with vendored
DBA templates can copy the same files from `.claude/templates/quality/`.
Commit the copies as app-owned files.

1. Extend `tsconfig.strict.json` from each TypeScript workspace's config or
   from its shared parent. Keep the framework's config and use a relative path
   from the file that extends the preset.
2. Import `eslint-typescript.mjs` into the app's flat ESLint config and append it
   after the framework's TypeScript config. That config supplies the TypeScript
   parser and `@typescript-eslint` plugin. The preset checks explicit `any`,
   TypeScript suppressions, unused lint suppressions, empty blocks, and
   unnecessary `let` declarations.
3. Run `tsc --noEmit` and ESLint through each workspace's existing scripts.
   Keep applicable CI jobs required for the project's merge workflow. Projects
   with established equivalent checks can use their own configuration.

Update or extend an app's checks in a reviewed app change. For a new reusable
check, exercise an accepted case and a rejected case through the command CI
will run. Review the scope of any project-specific exception.

## Workflows and stack choices

Use the [workflow playbooks](../workflow/), [stack guides](../stack/), and
practice notes here for choices that need context. Keep planning, review,
launch and recovery procedures easy to follow in writing. Choose the stack in
the project guide, record decisions in the app's ADRs, and use the checks that
fit that project.
