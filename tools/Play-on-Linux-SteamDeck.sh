#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"

export PATH="$HOME/.local/bin:/usr/local/bin:$PATH"
if [ -d "$HOME/.nvm/versions/node" ]; then
  NVM_BIN=$(ls -1d "$HOME/.nvm/versions/node"/*/bin 2>/dev/null | sort -V | tail -n 1 || true)
  [ -n "${NVM_BIN:-}" ] && export PATH="$NVM_BIN:$PATH"
fi

if ! command -v node >/dev/null 2>&1; then
  echo "Node.js is required to run ReCollectioN." >&2
  echo "Install Node.js from https://nodejs.org/, your distro package manager (nodejs)," >&2
  echo "or on Steam Deck via nvm / distrobox / Discover." >&2
  exit 1
fi

exec node browser-launch.cjs "$@"
