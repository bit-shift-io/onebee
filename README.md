# onebee

Sounds a Zigbee siren when the gate opens, and keeps a log of every opening.

One container runs everything: [Zigbee2MQTT](https://www.zigbee2mqtt.io), a small built-in
MQTT broker, and the rules in `automations.js`.

## Install (Fedora)

1. Stop any old Zigbee2MQTT container. Only one program can use the stick at a time.
2. Plug in the Zigbee stick and run `bash install.sh`. It finds the stick, suggests the right
   type (press Enter to accept) and checks that onebee starts. If it asks you to reboot, do that,
   then run `bash check.sh`.
3. Open <http://localhost:8080> on that machine and turn on **Permit join**.
4. Pair the gate switch and rename it to `gate`.
5. Pair the siren and rename it to `siren`. Its melody, volume and duration are set at the top of
   `automations.js`.

Run `bash install.sh` again after pulling new code or changing sticks. It never changes an existing
`data/configuration.yaml`, but warns you if the settings do not suit the stick.

## If it does not work

```bash
bash check.sh
```

This changes nothing. It checks the stick, settings, permissions and log, then tells you what to fix.

| Problem | Fix |
| --- | --- |
| No stick found | Try another USB port. `lsusb` should list the stick. |
| Permission denied | Run `sudo usermod -aG dialout $USER`, then reboot. Needed again after reinstalling Fedora. |
| Another program is using the stick | Stop the old Zigbee2MQTT or Home Assistant. Check `podman ps` and `sudo podman ps`. |
| Wrong stick type | Fix `adapter` in `data/configuration.yaml`, then run `systemctl --user restart onebee`. |
| Firmware is too old | Silicon Labs (`ember`) sticks need 7.4 or newer. For a ZBDongle-E, run `bash flash.sh`. For others, use [coordinator firmware for your exact model](https://www.zigbee2mqtt.io/guide/adapters/emberznet.html). |
| Poor range or dropouts | Use a USB extension cable to keep the stick away from USB 3.0 ports and drives. |

The two similar SONOFF sticks need different types and firmware. **ZBDongle-E** ("Dongle Plus V2")
is `ember`. **ZBDongle-P** ("Dongle Plus") is `zstack`.

## Update the stick's firmware (ZBDongle-E)

```bash
bash flash.sh
```

This puts Zigbee coordinator firmware on the stick, pausing onebee while it works. If the stick
already has that version, it changes nothing. Do not unplug the stick while it is flashing.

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
bash check.sh                      # is it working? if not, why?
systemctl --user status onebee     # service status
journalctl --user -u onebee -f     # live output
npm install && npm test            # run the tests
```

## Back up `data/`

It holds the device pairings, the Zigbee network key and the gate log. It is not in git.
Without it, you would have to pair everything again.
