import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import mqtt from "mqtt";
import automations from "../../automations.js";
import { createEventLog } from "../event-log.js";
import { startHub } from "../hub.js";

test("opening the gate over MQTT sounds the siren, stops it and logs the visit", { timeout: 20000 }, async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "onebee-"));
  const hub = await startHub({ port: 0 });
  const eventLog = createEventLog(join(dir, "gate-events.jsonl"));
  automations({ hub, eventLog });

  // Stands in for Zigbee2MQTT
  const client = await mqtt.connectAsync(`mqtt://127.0.0.1:${hub.port}`);
  t.after(async () => {
    await client.endAsync();
    await hub.close();
    rmSync(dir, { recursive: true, force: true });
  });
  await client.subscribeAsync("zigbee2mqtt/siren/set");
  const report = (state) => client.publishAsync("zigbee2mqtt/gate", state);
  const nextCommand = async () => JSON.parse((await once(client, "message"))[1]);

  await report("not json"); // must not take the program down
  await report(JSON.stringify({ contact: true, battery: 90 }));
  const started = nextCommand();
  await report(JSON.stringify({ contact: false, battery: 90 }));

  // The siren must have its settings before the alarm, or it plays nothing
  assert.deepEqual(await started, { melody: 2, volume: "high", duration: 7 });
  assert.deepEqual(await nextCommand(), { alarm: true });
  assert.deepEqual(await nextCommand(), { alarm: false });

  await report(JSON.stringify({ contact: true }));
  await sleep(100);
  const [open, close] = eventLog.read();
  assert.equal(open.event, "open");
  assert.equal(close.siren, true);
});
