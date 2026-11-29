#!/usr/bin/env bash
set -euo pipefail

files=$(git ls-files -- verification-artifacts/ docs/acceptance-runs/ docs/visual-qa/)
if [ -n "$files" ]; then
  printf 'Save verification evidence as a CI artifact or in ignored local storage. Remove these tracked files:\n%s\n' "$files" >&2
  exit 1
fi
