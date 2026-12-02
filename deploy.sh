#!/usr/bin/env bash
# Update Grid Dashboard on the Pi: pull, install, build, restart.
# The collector timer is paused while dist/ is rebuilt, so no run uses a half-written build.
set -euo pipefail
cd "$(dirname "$0")"

git pull --ff-only

sudo systemctl stop grid-collect.timer
# Start the timer again however the script ends, so a failed build never stops collection.
trap 'sudo systemctl start grid-collect.timer' EXIT
while systemctl is-active --quiet grid-collect.service; do sleep 1; done

npm ci
npm run build
sudo systemctl restart grid-web
sudo systemctl start grid-collect.timer
trap - EXIT
systemctl --no-pager --lines=0 status grid-web grid-collect.timer

# This script doesn't install unit files. Warn when one in the repo differs from the installed copy.
for f in deploy/*.service deploy/*.timer; do
  [ -e "$f" ] || continue
  cmp -s "$f" "/etc/systemd/system/$(basename "$f")" ||
    echo "WARNING: $f differs from the installed unit. Copy it: sudo cp $f /etc/systemd/system/ && sudo systemctl daemon-reload"
done
