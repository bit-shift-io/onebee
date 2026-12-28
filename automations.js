import { createGate } from "./src/gate.js";

// Friendly names, as set in the Zigbee2MQTT web UI
const GATE = "gate";
const SIREN = "siren";

const OPEN_DELAY_MS = 250; // must stay open this long to sound (filters out wind)
const CLOSE_DELAY_MS = 250; // must stay closed this long to re-arm

const SIREN_MELODY = 2; // 1 to 18. Try them on the siren's Exposes tab in the web UI
const SIREN_VOLUME = "high"; // low, medium or high
const SIREN_SECONDS = 7;
// The siren ignores the alarm if it arrives while it is still taking the settings above
const SETTINGS_DELAY_MS = 1000;

// Restart onebee after changing this file: systemctl --user restart onebee
export default function automations({ hub, eventLog }) {
  const gate = createGate({
    openDelayMs: OPEN_DELAY_MS,
    closeDelayMs: CLOSE_DELAY_MS,
    log: eventLog.add,
    sound() {
      hub.setDevice(SIREN, { melody: SIREN_MELODY, volume: SIREN_VOLUME, duration: SIREN_SECONDS });
      setTimeout(() => {
        hub.setDevice(SIREN, { alarm: true });
        // In case the siren ignores the duration
        setTimeout(() => hub.setDevice(SIREN, { alarm: false }), SIREN_SECONDS * 1000);
      }, SETTINGS_DELAY_MS);
    },
  });

  hub.onDevice(GATE, (message) => gate.update(message.contact));
}
