# Zigbee stick knowledge shared by install.sh, check.sh and flash.sh.

# Sets STICK_MODEL, STICK_ADAPTER and STICK_OPTIONS (extra serial settings) from a USB name.
# STICK_MODEL is empty if the stick is not recognised. Names come from zigbee-herdsman's
# adapterDiscovery.js. Specific names must stay above general ones.
identify_stick() {
  STICK_OPTIONS=""
  case "$(basename "$1" | tr '[:upper:]' '[:lower:]')" in
    *sonoff*cc2674p10*) STICK_MODEL="SONOFF Dongle (CC2674P10)"; STICK_ADAPTER=zstack ;;
    *sonoff*plus_mg24*) STICK_MODEL="SONOFF Dongle Plus MG24"; STICK_ADAPTER=ember ;;
    *sonoff*lite_mg21*) STICK_MODEL="SONOFF Dongle Lite MG21"; STICK_ADAPTER=ember ;;
    *sonoff*max*) STICK_MODEL="SONOFF Dongle Max"; STICK_ADAPTER=ember ;;
    *sonoff*dongle_plus_v2* | *dongle-e*) STICK_MODEL="SONOFF ZBDongle-E"; STICK_ADAPTER=ember ;;
    *sonoff*dongle_plus*) STICK_MODEL="SONOFF ZBDongle-P"; STICK_ADAPTER=zstack ;;
    *zbt-2*)
      STICK_MODEL="Home Assistant Connect ZBT-2"; STICK_ADAPTER=ember
      STICK_OPTIONS=$'\n  baudrate: 460800\n  rtscts: true' ;;
    *skyconnect* | *zbt-1*)
      STICK_MODEL="Home Assistant SkyConnect / ZBT-1"; STICK_ADAPTER=ember
      STICK_OPTIONS=$'\n  rtscts: true' ;;
    *conbee* | *raspbee* | *dresden*) STICK_MODEL="ConBee / RaspBee"; STICK_ADAPTER=deconz ;;
    *cc2531* | *cc2538* | *cc2652* | *texas_instruments*)
      STICK_MODEL="Texas Instruments stick"; STICK_ADAPTER=zstack ;;
    *) STICK_MODEL=""; STICK_ADAPTER=zstack ;;
  esac
}

# Finds the plugged-in stick in a folder such as /dev/serial/by-id, asking if there are several.
# Sets STICK and, through identify_stick, STICK_MODEL. Exits if there is none.
choose_stick() {
  local dir="$1" path label sticks labels=()
  echo "finding zigbee stick..."
  shopt -s nullglob
  sticks=("$dir"/*)
  shopt -u nullglob
  STICK=""
  if [ ${#sticks[@]} -eq 0 ]; then
    echo "No USB serial device found in $dir. Plug in the Zigbee stick and run this again."
    echo "If it is plugged in, try another USB port, then look for it with: lsusb"
    exit 1
  elif [ ${#sticks[@]} -eq 1 ]; then
    STICK="${sticks[0]}"
  else
    echo "Several USB serial devices found. Which one is the Zigbee stick?"
    for path in "${sticks[@]}"; do
      identify_stick "$path"
      labels+=("${STICK_MODEL:-not recognised} - $(basename "$path")")
    done
    select label in "${labels[@]}"; do
      [ -n "$label" ] && STICK="${sticks[REPLY - 1]}" && break
    done
  fi
  [ -n "$STICK" ] || { echo "No stick chosen."; exit 1; }
  identify_stick "$STICK"
}

# Reads one setting from the "serial:" section of a Zigbee2MQTT configuration.yaml.
serial_setting() {
  awk -v key="$2:" '
    /^[^ #]/ { in_serial = ($1 == "serial:") }
    in_serial && $1 == key { gsub(/["\047]/, "", $2); print $2; exit }
  ' "$1"
}

# Warns about settings that do not suit the stick. Never changes the file.
check_config() {
  local config="$1" stick="$2" port adapter
  port="$(serial_setting "$config" port)"
  adapter="$(serial_setting "$config" adapter)"
  identify_stick "$stick"
  if [ "$port" != /dev/zigbee ]; then
    echo "WARNING: in $config, the serial port is \"$port\". onebee needs \"/dev/zigbee\"."
  fi
  if [ -n "$STICK_MODEL" ] && [ "$adapter" != "$STICK_ADAPTER" ]; then
    echo "WARNING: in $config, the adapter is \"$adapter\", but a $STICK_MODEL normally needs \"$STICK_ADAPTER\"."
  fi
}

# Warns about running containers that may be holding the stick.
check_other_containers() {
  local tool found
  for tool in podman docker; do
    command -v "$tool" > /dev/null || continue
    found="$("$tool" ps --format '{{.Names}} {{.Image}}' 2> /dev/null \
      | grep -iE 'zigbee2mqtt|deconz|home-?assistant' | grep -v '^onebee ' || true)"
    [ -z "$found" ] || echo "WARNING: these $tool containers may be using the stick. Only one program can:
$found"
  done
}

# Explains a failed start, given the log.
explain_log() {
  local log="$1" version
  if [[ "$log" =~ EZSP\ protocol\ version\ \(([0-9]+)\)\ is\ not\ supported ]]; then
    version="${BASH_REMATCH[1]}"
    if [ "$version" -lt 13 ]; then
      echo "The stick's firmware is too old. For a ZBDongle-E, run: bash flash.sh"
      echo "For others, use coordinator (NCP) firmware 7.4 or newer for your exact model:"
      echo "  https://www.zigbee2mqtt.io/guide/adapters/emberznet.html"
    else
      echo "The stick's firmware is newer than this version of Zigbee2MQTT supports."
      echo "Update the Zigbee2MQTT version in Containerfile, then run: bash install.sh"
    fi
  elif grep -qiE 'permission denied.*cannot open' <<< "$log"; then
    echo "onebee is not allowed to use the stick. Run: sudo usermod -aG dialout \$USER"
    echo "Then reboot."
  elif grep -qiE 'cannot lock port|resource busy' <<< "$log"; then
    echo "Another program is using the stick. Look for an old Zigbee2MQTT or Home Assistant:"
    echo "  podman ps; sudo podman ps; systemctl list-units '*zigbee*'"
  elif grep -qi 'address already in use' <<< "$log"; then
    echo "Another program is using port 8080, perhaps an old Zigbee2MQTT. Find it with:"
    echo "  sudo ss -ltnp 'sport = :8080'"
  elif grep -qi 'configuration-adapter mismatch' <<< "$log"; then
    echo "The network stored on the stick does not match the one in data/. If you have a backup of"
    echo "data/ from when it last worked, restore it. Do not delete data/: it holds your pairings."
  elif grep -qE 'HOST_FATAL_ERROR|Failed to connect to the adapter' <<< "$log"; then
    echo "The stick did not answer. Try these in order:"
    echo "  1. Unplug it, wait 10 seconds and plug it back in."
    echo "  2. Make sure nothing else is using it, such as an old Zigbee2MQTT."
    echo "  3. Check that \"adapter\" in data/configuration.yaml suits the stick."
    echo "  4. Update its firmware."
  else
    echo "The cause was not recognised. Read the log with:"
    echo "  journalctl --user -u onebee -n 100 --no-pager"
  fi
}
