# onebee

Sounds a Zigbee siren when the gate opens, and keeps a log of every opening.

One container runs everything: [Zigbee2MQTT](https://www.zigbee2mqtt.io), a small built-in
MQTT broker, and the rules in `automations.js`.

## Install (Fedora)

1. Stop any old Zigbee2MQTT container. Only one program can use the stick at a time.
2. Plug in the Zigbee stick and run `bash install.sh`. Reboot if it asks you to.
3. Open <http://localhost:8080> on that machine and turn on **Permit join**.
4. Pair the gate switch and rename it to `gate`.
5. Pair the siren and rename it to `siren`. Choose its melody and volume on its **Exposes** tab.

Run `bash install.sh` again after pulling new code.

## See who came through the gate

```bash
podman exec onebee node /onebee/src/show-log.js
```

```
2026-12-24 15:08:15  open for 0.1s  no siren
2026-12-24 15:08:16  open for 4.5s  siren
```

Openings are kept for six months in `data/gate-events.jsonl`. Nothing is recorded while the
computer is off, or while the gate switch has a flat battery or is out of range.

## Tune the wind filter

The gate must stay open for `OPEN_DELAY_MS` before the siren sounds. If wind still sets it off,
check the log for how long those openings last and set the delay a little higher in
`automations.js`. Then run `systemctl --user restart onebee`.

## Useful commands

```bash
systemctl --user status onebee     # is it running?
journalctl --user -u onebee -f     # live output
npm install && npm test            # run the tests
```

## Back up `data/`

It holds the device pairings, the Zigbee network key and the gate log. It is not in git.
Without it, you would have to pair everything again.
