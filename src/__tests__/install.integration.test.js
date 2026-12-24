import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, test } from "node:test";

// Runs the real scripts in a copy of the repo, with stand-ins for the Fedora commands.
const ROOT = join(import.meta.dirname, "../..");
const DONGLE_E = "usb-ITEAD_SONOFF_Zigbee_3.0_USB_Dongle_Plus_V2_20230218155728-if00";
const DONGLE_P = "usb-ITead_Sonoff_Zigbee_3.0_USB_Dongle_Plus_b8b49abd27a6ed11a280eba32981d111-if00-port0";
const ZBT_2 = "usb-Nabu_Casa_ZBT-2_10B41DE58D6C-if00";
const MG24 = "usb-SONOFF_SONOFF_Dongle_Plus_MG24_b023a583a66bef118e30a3adc169b110-if00-port0";
let dir, repo, bin, sticks;

function command(name, body) {
  writeFileSync(join(bin, name), `#!/bin/bash\n${body}\n`);
  chmodSync(join(bin, name), 0o755);
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "onebee-install-"));
  repo = join(dir, "repo");
  bin = join(dir, "bin");
  sticks = join(dir, "by-id");
  for (const path of [repo, bin, sticks, join(repo, "src")]) mkdirSync(path);
  for (const file of ["install.sh", "check.sh", "src/stick.sh", "automations.js"]) {
    if (existsSync(join(ROOT, file))) cpSync(join(ROOT, file), join(repo, file));
  }
  command("sudo", "exit 0");
  command("podman", "exit 0");
  command("docker", "exit 0");
  command("systemctl", "exit 0");
  command("journalctl", 'cat "$FAKE_LOG" 2> /dev/null || true');
  command("curl", 'exit "${FAKE_WEB_UI:-0}"');
  command("id", 'echo "fabian dialout"');
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const plugIn = (name) => writeFileSync(join(sticks, name), "");
const config = () => readFileSync(join(repo, "data/configuration.yaml"), "utf8");

function writeConfig(text) {
  mkdirSync(join(repo, "data"), { recursive: true });
  writeFileSync(join(repo, "data/configuration.yaml"), text);
}

function run(script, { input = "\n", log, webUi = true } = {}) {
  if (log) writeFileSync(join(dir, "log"), log);
  const result = spawnSync("bash", [join(repo, script)], {
    input,
    encoding: "utf8",
    timeout: 20_000,
    env: {
      HOME: dir,
      USER: "fabian",
      PATH: `${bin}:${process.env.PATH}`,
      ONEBEE_STICK_DIR: sticks,
      ONEBEE_WAIT_SECONDS: "0",
      FAKE_LOG: join(dir, "log"),
      FAKE_WEB_UI: webUi ? "0" : "7",
    },
  });
  return { status: result.status, output: result.stdout + result.stderr };
}

for (const [name, model, adapter] of [
  [DONGLE_E, /ZBDongle-E/, "ember"],
  [DONGLE_P, /ZBDongle-P/, "zstack"],
  [MG24, /MG24/, "ember"],
]) {
  test(`installing with ${name} names the stick and accepts ${adapter} by default`, () => {
    plugIn(name);
    const { status, output } = run("install.sh");
    assert.equal(status, 0, output);
    assert.match(output, model);
    assert.match(config(), new RegExp(`adapter: ${adapter}\n`));
  });
}

test("a stick that needs a special speed gets it", () => {
  plugIn(ZBT_2);
  run("install.sh");
  assert.match(config(), /adapter: ember\n {2}baudrate: 460800\n {2}rtscts: true\n/);
});

test("with several sticks, the chosen one is used", () => {
  plugIn(DONGLE_E);
  plugIn(DONGLE_P);
  const { output } = run("install.sh", { input: "2\n\n" });
  const service = readFileSync(join(dir, ".config/containers/systemd/onebee.container"), "utf8");
  // Listed alphabetically, which depends on the locale, so follow what was shown
  const second = output.match(/2\) .*?(ZBDongle-[EP])/)[1];
  assert.ok(service.includes(second === "ZBDongle-E" ? DONGLE_E : DONGLE_P), service);
});

test("installing without a stick explains what to do", () => {
  const { status, output } = run("install.sh");
  assert.equal(status, 1);
  assert.match(output, /Plug in the Zigbee stick/);
});

test("existing settings are kept, with a warning when they do not suit the stick", () => {
  const old = "serial:\n  port: /dev/ttyACM0\n  adapter: zstack\nfrontend:\n  port: 8080\n";
  writeConfig(old);
  plugIn(DONGLE_E);
  const { output } = run("install.sh");
  assert.equal(config(), old);
  assert.match(output, /port is "\/dev\/ttyACM0"/);
  assert.match(output, /adapter is "zstack".*"ember"/);
});

test("another Zigbee2MQTT container is pointed out", () => {
  plugIn(DONGLE_E);
  command("podman", '[ "$1" = ps ] && echo "old-z2m ghcr.io/koenkk/zigbee2mqtt:latest"; exit 0');
  assert.match(run("install.sh").output, /old-z2m/);
});

test("check reports a healthy install", () => {
  plugIn(DONGLE_E);
  run("install.sh");
  const { status, output } = run("check.sh");
  assert.equal(status, 0, output);
  assert.match(output, /onebee is running/);
});

test("check notices the stick has been unplugged", () => {
  plugIn(DONGLE_E);
  run("install.sh");
  rmSync(join(sticks, DONGLE_E));
  const { status, output } = run("check.sh", { webUi: false });
  assert.equal(status, 1);
  assert.match(output, /not plugged in/);
});

test("check before installing says to install", () => {
  const { status, output } = run("check.sh");
  assert.equal(status, 1);
  assert.match(output, /bash install\.sh/);
});

for (const [problem, log, advice] of [
  ["old firmware", "Error: Adapter EZSP protocol version (8) is not supported by Host [13-19].", /firmware is too old/],
  ["firmware that is too new", "Error: Adapter EZSP protocol version (25) is not supported by Host [13-19].", /newer than/],
  ["no permission", "Failed to init port with error Error: Error: Permission denied, cannot open /dev/zigbee", /dialout/],
  ["a busy stick", "Error: Error Resource temporarily unavailable Cannot lock port", /Another program/],
  ["a taken web port", "Error: rootlessport listen tcp 127.0.0.1:8080: bind: address already in use", /port 8080/i],
  ["a silent stick", "Error: Failed to start EZSP layer with status=HOST_FATAL_ERROR.", /did not answer/],
  ["an unknown error", "Error: something new", /journalctl/],
]) {
  test(`when onebee fails to start, check explains ${problem}`, () => {
    plugIn(DONGLE_E);
    run("install.sh");
    const { status, output } = run("check.sh", { log: `${log}\n`, webUi: false });
    assert.equal(status, 1);
    assert.match(output, advice);
  });
}
