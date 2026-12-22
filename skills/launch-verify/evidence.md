# Staging evidence

Determine required surfaces and manual steps from the approved acceptance
plan **before** running tests. Keep these inputs separate from runner output.
A narrower diagnostic run cannot redefine the release scope.

Save the following files under `verification-artifacts/acceptance/<revision>/`.
Use the independently confirmed full staging commit for `STAGING_SHA`.
Set `RUN` to the absolute directory holding both files. From this skill's directory, run

```sh
node check-evidence.mjs "$STAGING_SHA" "$RUN/scope.json" "$RUN/evidence.json"
```

For example, a release requiring web, iOS and a manual inbox check uses
this `scope.json`. Use an empty array when no manual steps are required.

```json
{"surfaces":["web","ios"],"manual":["inbox"]}
```

In `evidence.json` include `revision`, `environment` (staging), `ci`,
`deployment`, `surfaces`, `manual` and `open`. Each result, including CI
and deployment, carries its own revision, environment, status and a shared
HTTPS evidence link. The following example is intentionally incomplete.

```json
{
  "revision": "<staging commit>",
  "environment": "staging",
  "ci": {"status":"passed","environment":"staging","revision":"<staging commit>","url":"https://example.org/ci/1"},
  "deployment": null,
  "surfaces": {"web": null, "ios": null},
  "manual": {"inbox": null},
  "open": {"bugs": 0, "tweaks": 0, "todos": 1}
}
```

Replace each null with the verified result. Use an access-controlled
record of manual verification. Source `open` from a fresh check of the
[release scope](../../knowledge/workflow/delivery.md#release-scope).
Unknown or skipped results stay pending. Check the links, review the actual
runs and compare the deployed revision with the release candidate. The
script checks completeness only. It cannot authenticate evidence, approve
a release, or replace independent review. Keep the shared run link and
revision in STATUS. Invalidate the entry when the candidate changes.
