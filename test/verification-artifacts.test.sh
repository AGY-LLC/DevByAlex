#!/usr/bin/env bash
set -euo pipefail

source_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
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
mkdir -p docs/visual-qa/revision docs/acceptance-runs/revision verification-artifacts/revision
printf '# Acceptance scenarios\n' > docs/ACCEPTANCE_TESTS.md
git add docs/ACCEPTANCE_TESTS.md
bash .claude/templates/check-verification-artifacts.sh

for file in verification-artifacts/revision/trace.zip docs/visual-qa/revision/FINDINGS.md docs/acceptance-runs/revision/result.json; do
  printf 'test evidence\n' > "$file"
  git add -f -- "$file"
  if bash .claude/templates/check-verification-artifacts.sh 2>"$scratch/guard.log"; then
    printf 'Tracked artifact was accepted: %s\n' "$file" >&2
    exit 1
  fi
  grep -Fxq "$file" "$scratch/guard.log"
  git rm --cached -q -- "$file"
done

grep -Fq 'run: bash .claude/templates/check-verification-artifacts.sh' .claude/templates/pba.yml
