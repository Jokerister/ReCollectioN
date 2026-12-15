#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"

# Finder launches minimal PATH on Apple Silicon / Intel Macs; include Homebrew, Volta, fnm & nvm locations.
export PATH="$HOME/.volta/bin:$HOME/.fnm/current/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"
if [ -d "$HOME/.nvm/versions/node" ]; then
  NVM_BIN=$(ls -1d "$HOME/.nvm/versions/node"/*/bin 2>/dev/null | awk -F/ '{v=$(NF-1); sub(/^v/,"",v); split(v,a,"."); printf "%05d.%05d.%05d %s\n", a[1], a[2], a[3], $0}' | sort | tail -n 1 | cut -d' ' -f2- || true)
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
