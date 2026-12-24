import { once } from "node:events";
import { createServer } from "node:net";
import { Aedes } from "aedes";

// The MQTT broker Zigbee2MQTT connects to, plus helpers for talking to devices by
// the friendly name they have in the Zigbee2MQTT web UI. Only reachable locally.
export async function startHub({ port }) {
  const broker = await Aedes.createBroker();
  const server = createServer(broker.handle);
  server.listen(port, "127.0.0.1");
  await once(server, "listening");

  return {
    port: server.address().port,

    onDevice(name, handler) {
      broker.subscribe(`zigbee2mqtt/${name}`, (packet, done) => {
        try {
          handler(JSON.parse(packet.payload.toString()));
        } catch (error) {
          console.error(`Could not handle message from "${name}": ${error.message}`);
        }
        done();
      }, () => {});
    },

    setDevice(name, state) {
      const packet = {
        cmd: "publish",
        topic: `zigbee2mqtt/${name}/set`,
        payload: JSON.stringify(state),
        qos: 0,
        retain: false,
      };
      broker.publish(packet, (error) => {
        if (error) console.error(`Could not send to "${name}": ${error.message}`);
      });
    },

    async close() {
      server.close();
      await new Promise((resolve) => broker.close(resolve));
    },
  };
}
