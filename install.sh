#!/usr/bin/env bash
# See README.md for setup, preview, update and uninstall examples.
set -euo pipefail
exec node "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/installer.mjs" "$@"
