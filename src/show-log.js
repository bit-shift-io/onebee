import { join } from "node:path";
import { createEventLog, formatEvents } from "./event-log.js";

const file = join(process.env.ZIGBEE2MQTT_DATA ?? "/app/data", "gate-events.jsonl");
const lines = formatEvents(createEventLog(file).read());
console.log(lines.length ? lines.join("\n") : "No gate events recorded.");
