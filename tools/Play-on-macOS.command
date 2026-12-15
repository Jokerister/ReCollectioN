#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"

# Finder launches minimal PATH on Apple Silicon / Intel Macs; include Homebrew & nvm locations.
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
if [ -d "$HOME/.nvm/versions/node" ]; then
  NVM_BIN=$(ls -1d "$HOME/.nvm/versions/node"/*/bin 2>/dev/null | sort -V | tail -n 1 || true)
  [ -n "${NVM_BIN:-}" ] && export PATH="$NVM_BIN:$PATH"
fi

if ! command -v node >/dev/null 2>&1; then
  echo ""
  echo "Node.js is required to run ReCollectioN."
  echo "Install it from https://nodejs.org/ or run: brew install node"
  echo ""
  read -r -p "Press Enter to close..."
  exit 1
fi

set +e
node browser-launch.cjs "$@"
STATUS=$?
set -e
if [ "$STATUS" -ne 0 ]; then
  echo ""
  read -r -p "Press Enter to close..."
fi
exit "$STATUS"
