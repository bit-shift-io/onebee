import { createGate } from "./src/gate.js";

// Friendly names, as set in the Zigbee2MQTT web UI
const GATE = "gate";
const SIREN = "siren";

const OPEN_DELAY_MS = 250; // must stay open this long to sound (filters out wind)
const CLOSE_DELAY_MS = 250; // must stay closed this long to re-arm
const SIREN_SECONDS = 3;

// Restart onebee after changing this file: systemctl --user restart onebee
export default function automations({ hub, eventLog }) {
  const gate = createGate({
    openDelayMs: OPEN_DELAY_MS,
    closeDelayMs: CLOSE_DELAY_MS,
    log: eventLog.add,
    sound() {
      // Melody and volume are whatever was last chosen in the web UI
      hub.setDevice(SIREN, { duration: SIREN_SECONDS, alarm: true });
      // In case the siren ignores the duration
      setTimeout(() => hub.setDevice(SIREN, { alarm: false }), SIREN_SECONDS * 1000);
    },
  });

  hub.onDevice(GATE, (message) => gate.update(message.contact));
}
