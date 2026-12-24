#!/bin/bash
# Builds onebee and installs it as a user service that starts at boot (Fedora, rootless podman).
# Safe to run again after changing the code. Usage: bash install.sh
set -euo pipefail

cd "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")"
REPO="$PWD"
DATA="$REPO/data"
CONFIG="$DATA/configuration.yaml"
QUADLET_DIR="$HOME/.config/containers/systemd"

echo "finding zigbee stick..."
shopt -s nullglob
sticks=(/dev/serial/by-id/*)
shopt -u nullglob
if [ ${#sticks[@]} -eq 0 ]; then
  echo "No USB serial device found in /dev/serial/by-id/. Plug in the Zigbee stick and run this again."
  exit 1
elif [ ${#sticks[@]} -eq 1 ]; then
  STICK="${sticks[0]}"
else
  echo "Several USB serial devices found. Which one is the Zigbee stick?"
  select STICK in "${sticks[@]}"; do [ -n "$STICK" ] && break; done
fi
[ -n "${STICK:-}" ] || { echo "No stick chosen."; exit 1; }
echo "using $STICK"

if ! command -v podman > /dev/null; then
  echo "installing podman..."
  sudo dnf install -y podman
fi

mkdir -p "$DATA" "$QUADLET_DIR"

if [ ! -f "$CONFIG" ]; then
  # Best guess from the USB name; Zigbee2MQTT needs to know which chip family it is.
  case "$(basename "$STICK" | tr '[:upper:]' '[:lower:]')" in
    *dongle_plus_v2* | *dongle-e* | *skyconnect* | *zbt-1* | *zbt-2*) guess=ember ;;
    *conbee* | *raspbee* | *dresden*) guess=deconz ;;
    *) guess=zstack ;;
  esac
  echo ""
  echo "Stick type: zstack (Texas Instruments), ember (Silicon Labs) or deconz (ConBee)."
  echo "If unsure, look yours up: https://www.zigbee2mqtt.io/guide/adapters/"
  read -r -p "Type [$guess]: " ADAPTER
  ADAPTER="${ADAPTER:-$guess}"

  cat > "$CONFIG" << EOL
version: 5
mqtt:
  base_topic: zigbee2mqtt
  server: mqtt://127.0.0.1:1883
serial:
  port: /dev/zigbee
  adapter: $ADAPTER
frontend:
  enabled: true
  port: 8080
homeassistant:
  enabled: false
advanced:
  network_key: GENERATE
  pan_id: GENERATE
  ext_pan_id: GENERATE
  log_output:
    - console
EOL
fi

echo "building..."
podman build -t localhost/onebee:latest "$REPO"

echo "installing service..."
cat > "$QUADLET_DIR/onebee.container" << EOL
[Unit]
Description=onebee - Zigbee gate alarm

[Container]
Image=localhost/onebee:latest
ContainerName=onebee
AddDevice=$STICK:/dev/zigbee
Volume=$DATA:/app/data
Volume=$REPO/automations.js:/onebee/automations.js:ro
# The web UI has no password, so it is only reachable from this machine
PublishPort=127.0.0.1:8080:8080
Timezone=local
# Lets the container use the USB stick through your dialout group
GroupAdd=keep-groups
SecurityLabelDisable=true

[Service]
Restart=always
RestartSec=10

[Install]
WantedBy=default.target
EOL

# Start at boot, without waiting for a login
sudo loginctl enable-linger "$USER"
systemctl --user daemon-reload

if ! id -nG "$USER" | grep -qw dialout; then
  sudo usermod -aG dialout "$USER"
fi
if ! id -nG | grep -qw dialout; then
  echo ""
  echo "You have been added to the dialout group, which allows access to the stick."
  echo "Reboot to apply it. onebee will start by itself."
  exit 0
fi

systemctl --user restart onebee.service
echo ""
echo "done. Pair your devices at http://localhost:8080"
