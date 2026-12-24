import { spawn } from "node:child_process";
import { join } from "node:path";
import automations from "../automations.js";
import { createEventLog } from "./event-log.js";
import { startHub } from "./hub.js";

const DATA_DIR = process.env.ZIGBEE2MQTT_DATA ?? "/app/data";
const DAY_MS = 24 * 60 * 60 * 1000;

const eventLog = createEventLog(join(DATA_DIR, "gate-events.jsonl"));
eventLog.cull();
setInterval(eventLog.cull, DAY_MS);

const hub = await startHub({ port: 1883 });
automations({ hub, eventLog });

const zigbee2mqtt = spawn(process.execPath, ["index.js"], { cwd: "/app", stdio: "inherit" });

let stopping = false;
for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => {
    stopping = true;
    zigbee2mqtt.kill(signal);
  });
}

// Nothing works without Zigbee2MQTT, so exit too and let systemd restart everything.
zigbee2mqtt.on("exit", (code) => {
  if (!stopping) console.error(`Zigbee2MQTT stopped unexpectedly (code ${code})`);
  process.exit(stopping ? 0 : 1);
});
