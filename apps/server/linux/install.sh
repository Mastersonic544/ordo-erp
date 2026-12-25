#!/bin/sh
# Installs ORDO Server for this user on Linux or macOS. Running it again updates the app and keeps all data.
set -e
from=$(cd "$(dirname "$0")" && pwd)
to="$HOME/ordo-server"
if ! command -v node >/dev/null || ! node -e 'const [a,b]=process.versions.node.split(".").map(Number);process.exit(a>22||(a===22&&b>=13)?0:1)'; then
  echo "ORDO Server needs Node.js 22.13 or newer. Install it from https://nodejs.org and run this again."
  exit 1
fi
mkdir -p "$to"
rm -rf "$to/web"
cp -R "$from/app/." "$to/"
if command -v systemctl >/dev/null && systemctl --user show-environment >/dev/null 2>&1; then
  mkdir -p "$HOME/.config/systemd/user"
  printf '%s\n' '[Unit]' 'Description=ORDO Server' '[Service]' "WorkingDirectory=$to" "ExecStart=$(command -v node) --disable-warning=ExperimentalWarning $to/server.mjs" 'Restart=always' '[Install]' 'WantedBy=default.target' > "$HOME/.config/systemd/user/ordo-server.service"
  systemctl --user daemon-reload
  systemctl --user enable ordo-server.service
  systemctl --user restart ordo-server.service
  loginctl enable-linger "$(id -un)" 2>/dev/null || true
  sleep 2
  journalctl --user -u ordo-server.service -n 14 --no-pager -o cat
else
  echo "Starting ORDO Server. Keep this window open."
  exec node --disable-warning=ExperimentalWarning "$to/server.mjs" --open
fi
