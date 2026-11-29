#!/usr/bin/env bash
set -euo pipefail

source_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
pba_dir="$(cd "${1:?Pass the path to a PipelineByAlex checkout with dependencies installed}" && pwd)"
scratch="$(mktemp -d)"
trap 'rm -rf "$scratch"' EXIT
export GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_SYSTEM=/dev/null
unset GIT_DIR GIT_INDEX_FILE GIT_WORK_TREE GIT_COMMON_DIR

mkdir -p "$scratch/devbyalex" "$scratch/app"
cp -R "$source_dir"/{install.sh,templates,agents,knowledge,skills,.claude-plugin} "$scratch/devbyalex/"
git -C "$scratch/app" init -q
printf 'node_modules/\n' > "$scratch/app/.gitignore"
bash "$scratch/devbyalex/install.sh" "$scratch/app" > /dev/null
bash "$scratch/devbyalex/install.sh" "$scratch/app" --update > /dev/null

cd "$scratch/app"
grep -Fxq 'node_modules/' .gitignore
test "$(grep -Fxc '/verification-artifacts/' .gitignore)" -eq 1
git check-ignore -q -- verification-artifacts/revision/trace.zip
sed 's/{{APP_NAME}}/Artifact fixture/; s/{{APP_DOMAIN}}/example.test/g' .claude/templates/pba.yml > pba.yml

for event in push pull_request; do
  GITHUB_OUTPUT="$scratch/$event.plan" "$pba_dir/node_modules/.bin/tsx" "$pba_dir/src/index.ts" \
    plan --config pba.yml --ref refs/heads/staging --event "$event" --base-ref staging
  node - "$scratch/$event.plan" > "$scratch/$event.gate" <<'NODE'
const fs = require('node:fs');
const plan = fs.readFileSync(process.argv[2], 'utf8').split('\n');
const gates = plan.find((line) => line.startsWith('gates='));
const gate = JSON.parse(gates.slice('gates='.length)).find(({ id }) => id === 'verification-artifacts');
if (!gate?.script_b64 || !plan.includes('deploy_enabled=false')) process.exit(1);
process.stdout.write(Buffer.from(gate.script_b64, 'base64'));
NODE
done

mkdir -p docs/visual-qa/revision docs/acceptance-runs/revision verification-artifacts/revision
printf '# Acceptance scenarios\n' > docs/ACCEPTANCE_TESTS.md
git add docs/ACCEPTANCE_TESTS.md
bash "$scratch/push.gate"
bash "$scratch/devbyalex/install.sh" "$scratch/app" --uninstall > /dev/null
test ! -e .claude/templates
bash "$scratch/pull_request.gate"

for file in verification-artifacts/revision/trace.zip docs/visual-qa/revision/FINDINGS.md docs/acceptance-runs/revision/result.json; do
  printf 'test evidence\n' > "$file"
  git add -f -- "$file"
  if bash "$scratch/pull_request.gate" 2>"$scratch/guard.log"; then
    printf 'Tracked artifact was accepted: %s\n' "$file" >&2
    exit 1
  fi
  grep -Fxq "$file" "$scratch/guard.log"
  git rm --cached -q -- "$file"
done

git init -q "$scratch/app-with-ignore-link"
printf 'node_modules/\n' > "$scratch/team-ignore"
ln -s "$scratch/team-ignore" "$scratch/app-with-ignore-link/.gitignore"
bash "$scratch/devbyalex/install.sh" "$scratch/app-with-ignore-link" > /dev/null
bash "$scratch/devbyalex/install.sh" "$scratch/app-with-ignore-link" --update > /dev/null
test -L "$scratch/app-with-ignore-link/.gitignore"
test "$(cat "$scratch/team-ignore")" = 'node_modules/'
test "$(grep -Fxc '/verification-artifacts/' "$scratch/app-with-ignore-link/.git/info/exclude")" -eq 1
git -C "$scratch/app-with-ignore-link" check-ignore -q -- verification-artifacts/revision/trace.zip 2> /dev/null
