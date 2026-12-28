#!/bin/bash
# Checks that onebee is working and explains common problems. Changes nothing.
# Usage: bash check.sh
set -euo pipefail

cd "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")"
source src/stick.sh
CONFIG="$PWD/data/configuration.yaml"
SERVICE="$HOME/.config/containers/systemd/onebee.container"
WAIT_SECONDS="${ONEBEE_WAIT_SECONDS:-90}"
SINCE="${1:--10min}" # install.sh passes the time it started onebee, to skip older errors

if [ ! -f "$SERVICE" ] || [ ! -f "$CONFIG" ]; then
  echo "onebee is not installed yet. Run: bash install.sh"
  exit 1
fi

STICK="$(sed -n 's/^AddDevice=\(.*\):\/dev\/zigbee$/\1/p' "$SERVICE")"
if [ ! -e "$STICK" ]; then
  echo "PROBLEM: the stick onebee was installed with is not plugged in:"
  echo "  $STICK"
  echo "Plug it back in. If you have changed sticks, run: bash install.sh"
  exit 1
fi
identify_stick "$STICK"
echo "stick: ${STICK_MODEL:-not recognised} ($STICK)"
check_config "$CONFIG" "$STICK"
check_other_containers
if ! id -nG | grep -qw dialout; then
  echo "WARNING: you are not in the dialout group. If you have just run install.sh, reboot."
fi

# The web UI only comes up once Zigbee2MQTT has connected to the stick.
is_running() {
  systemctl --user is-active --quiet onebee.service \
    && curl -fs -o /dev/null --max-time 5 http://127.0.0.1:8080
}
read_log() { journalctl --user -u onebee --since "$SINCE" --no-pager -o cat 2> /dev/null || true; }

echo "waiting for onebee to start (up to $WAIT_SECONDS seconds)..."
deadline=$((SECONDS + WAIT_SECONDS))
until is_running; do
  if [ "$SECONDS" -ge "$deadline" ] || grep -q 'Failed to start zigbee-herdsman' <<< "$(read_log)"; then
    echo ""
    echo "PROBLEM: onebee has not started."
    explain_log "$(read_log)"
    exit 1
  fi
  sleep 3
done
echo "onebee is running: http://localhost:8080"
