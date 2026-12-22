# Project installation and updates

The source checkout holds the installer. Projects carry committed copies
of the skills, templates, agents and engineering guidance for a known
revision. Updates are deliberate, separate from feature work.

| Location | Ownership |
|---|---|
| `.claude/{skills,agents,knowledge,templates}` | Managed package entries listed in `.claude/.devbyalex.json` |
| `.agents/skills/<name>`, `.agents/knowledge`, `.agents/templates` | Relative links to the shared files for [Codex skills](https://learn.chatgpt.com/docs/build-skills) |
| `.codex/agents/dba-*.toml` | [Codex role definitions](https://learn.chatgpt.com/docs/agent-configuration/subagents) pointing to the same instructions |
| `tools/media` | Managed only after explicit opt-in |
| Project docs, verification skill, instructions, media configuration, guide and TypeScript presets | App-owned, retained on update and uninstall |

Preserve symlinks in your checkout. Use `--symlink` only for local development.
That mode links package files to the source checkout and retains that choice
on update. For a legacy linked install, the installer checks each link
against the original source path and revision before migrating it. A
changed target stops the update. Uninstall before switching modes.

## Update one project

Keep local checkout paths outside Git. The stamp records repository identity,
the full source commit and hashes of managed files. An archive without Git history or a
checkout with local package changes records an unknown revision. Use a clean reviewed checkout for
a reproducible update. A version number alone cannot identify a commit.

Use [dev-update](../skills/dev-update/SKILL.md) or, from the trusted checkout
at the verified revision, run

```sh
./install.sh /path/to/app --update --dry-run
./install.sh /path/to/app --update
```

Review conflicts and app-owned instructions before applying. A conflict stops
the project plan before writing. Resolve any conflicting paths before retrying. Preserve local changes before reconciling a
collision. The installer never recursively removes extra files. Review old
Codex copies and retired commands separately where ownership is unknown.
A legacy stamp needs source history for comparison. For a missing stamp,
preview an initial install and reconcile unowned files first. Never infer
ownership from the presence of a runtime directory.

An older media installation receives a missing config and guide on its first
upgrade. Use an existing root or `video/MEDIA_HANDLING.md` guide in preference
to a new one. Replace configuration placeholders and verify access with
`node tools/media/bin/media.mjs doctor` before making or filing assets.

The ignored `.onboarded-apps` registry is local to a source checkout.
`./install.sh --update-all --dry-run` previews registered directories.
Only an explicit bulk request authorizes `./install.sh --update-all`.
Each project is planned separately. Uninstall removes its registration.
Review changes under each project's own delivery rules.
