#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"

export PATH="$HOME/.volta/bin:$HOME/.fnm/current/bin:$HOME/.local/bin:/home/linuxbrew/.linuxbrew/bin:/usr/local/bin:$PATH"
if [ -d "$HOME/.nvm/versions/node" ]; then
  NVM_BIN=$(ls -1d "$HOME/.nvm/versions/node"/*/bin 2>/dev/null | awk -F/ '{v=$(NF-1); sub(/^v/,"",v); split(v,a,"."); printf "%05d.%05d.%05d %s\n", a[1], a[2], a[3], $0}' | sort | tail -n 1 | cut -d' ' -f2- || true)
  [ -n "${NVM_BIN:-}" ] && export PATH="$NVM_BIN:$PATH"
fi

if ! command -v node >/dev/null 2>&1; then
  echo "Node.js is required to run ReCollectioN." >&2
  echo "Install Node.js from https://nodejs.org/, your distro package manager (nodejs)," >&2
  echo "or on Steam Deck via nvm / distrobox / Discover." >&2
  exit 1
fi

exec node browser-launch.cjs "$@"
