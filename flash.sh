#!/bin/bash
# Updates the firmware on a SONOFF ZBDongle-E to Zigbee coordinator (NCP) firmware that onebee
# can use. Safe to run again: it does nothing if the stick is already up to date.
# Usage: bash flash.sh [--force]   (--force flashes even if the version already matches)
set -euo pipefail

cd "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")"
source src/stick.sh
STICK_DIR="${ONEBEE_STICK_DIR:-/dev/serial/by-id}"
FORCE=""
[ "${1:-}" = "--force" ] && FORCE=1

# Firmware for the ZBDongle-E only, from https://github.com/darkxst/silabs-firmware-builder
# (the builds the Zigbee2MQTT docs point to). To update: pick a newer stable release, put its
# zbdonglee_zigbee_ncp_*_sw_flow_115200.gbl here, and its sha256sum.
FW_VERSION="8.0.3.0"
FW_URL="https://github.com/darkxst/silabs-firmware-builder/releases/download/20250627/zbdonglee_zigbee_ncp_8.0.3.0_sw_flow_115200.gbl"
FW_SHA256="b9a630cd6fd1a423f1d7176a4bcdc563b8daf732fba0aa1e159be95260872b17"
FLASHER_VERSION="1.3.0" # https://pypi.org/project/universal-silabs-flasher/
FLASHER_IMAGE="localhost/onebee-flasher:$FLASHER_VERSION"
CACHE="${XDG_CACHE_HOME:-$HOME/.cache}/onebee"
FW_FILE="$CACHE/$(basename "$FW_URL")"

choose_stick "$STICK_DIR"
if [ "$STICK_MODEL" != "SONOFF ZBDongle-E" ]; then
  echo "This script only knows the firmware for the SONOFF ZBDongle-E, but found:"
  echo "  ${STICK_MODEL:-a stick that was not recognised} ($STICK)"
  echo "Firmware for the wrong model can stop a stick working. For others, see:"
  echo "  https://www.zigbee2mqtt.io/guide/adapters/"
  exit 1
fi
echo "using $STICK_MODEL ($STICK)"

if ! command -v podman > /dev/null; then
  echo "installing podman..."
  sudo dnf install -y podman
fi
if ! id -nG | grep -qw dialout; then
  echo "You are not allowed to use the stick yet. Run: sudo usermod -aG dialout \$USER"
  echo "Then reboot and run this again."
  exit 1
fi

echo "getting firmware $FW_VERSION..."
mkdir -p "$CACHE"
if ! echo "$FW_SHA256  $FW_FILE" | sha256sum --check --status 2> /dev/null; then
  curl -fsSL --retry 3 -o "$FW_FILE.part" "$FW_URL"
  if ! echo "$FW_SHA256  $FW_FILE.part" | sha256sum --check --status; then
    rm -f "$FW_FILE.part"
    echo "PROBLEM: the downloaded firmware is not the expected file, so it was not used."
    exit 1
  fi
  mv "$FW_FILE.part" "$FW_FILE"
fi

# The flasher runs in a container, so nothing is installed on this machine besides an image.
if ! podman image exists "$FLASHER_IMAGE"; then
  echo "preparing the flasher (only needed once)..."
  context="$(mktemp -d)"
  printf '%s\n' "FROM docker.io/library/python:3.13-slim" \
    "RUN pip install --no-cache-dir --disable-pip-version-check --root-user-action=ignore universal-silabs-flasher==$FLASHER_VERSION" \
    > "$context/Containerfile"
  podman build -q -t "$FLASHER_IMAGE" "$context" > /dev/null
  rm -rf "$context"
fi

# The stick enters its bootloader when the USB serial chip toggles RTS/DTR ("rts_dtr").
# Probing bootloader first also rescues a stick left in its bootloader by an interrupted flash.
flasher() {
  podman run --rm --device "$(readlink -f "$STICK"):/dev/zigbee" --group-add keep-groups \
    --security-opt label=disable -v "$CACHE:/firmware:ro" "$FLASHER_IMAGE" \
    universal-silabs-flasher --device /dev/zigbee \
    --probe-methods bootloader:115200,ezsp:115200,router:115200 \
    --bootloader-reset rts_dtr "$@"
}
# Prints the running firmware's type and version, such as "EZSP 6.10.3.0".
probe() {
  flasher probe 2>&1 \
    | sed -n "s/.*Detected ApplicationType\.\([A-Z_]*\), version '\([^ ']*\).*/\1 \2/p" | tail -1
}

# Only one program can use the stick at a time. Put onebee back as it was when finished.
ONEBEE_WAS_RUNNING=""
if systemctl --user is-active --quiet onebee.service 2> /dev/null; then
  echo "stopping onebee while the stick is updated..."
  systemctl --user stop onebee.service
  ONEBEE_WAS_RUNNING=1
fi
restart_onebee() {
  if [ -n "$ONEBEE_WAS_RUNNING" ]; then
    echo "starting onebee again..."
    systemctl --user start onebee.service || true
  fi
}
trap restart_onebee EXIT
check_other_containers

echo "reading the stick's current firmware..."
before="$(probe)"
if [ -z "$before" ]; then
  echo "PROBLEM: the stick did not answer. Try these in order, then run this again:"
  echo "  1. Make sure nothing else is using it, such as an old Zigbee2MQTT or Home Assistant."
  echo "  2. Unplug it, wait 10 seconds and plug it back in."
  echo "  3. Try another USB port."
  exit 1
fi
echo "current firmware: $before"
if [ "$before" = "EZSP $FW_VERSION" ] && [ -z "$FORCE" ]; then
  echo "The stick already has firmware $FW_VERSION. Nothing to do."
  exit 0
fi

echo ""
echo "Updating to Zigbee coordinator firmware $FW_VERSION. This takes about a minute."
echo "Do not unplug the stick until it says done."
flasher flash --firmware "/firmware/$(basename "$FW_FILE")"

echo "checking..."
after="$(probe)"
if [ "$after" != "EZSP $FW_VERSION" ]; then
  echo "PROBLEM: after flashing, the stick reports \"${after:-nothing}\" instead of EZSP $FW_VERSION."
  echo "Unplug it, wait 10 seconds, plug it back in and run this again."
  exit 1
fi
echo "done. The stick now has firmware $FW_VERSION."
echo "Its type in data/configuration.yaml should be \"ember\"."
