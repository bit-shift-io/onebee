import assert from "node:assert/strict";
import { beforeEach, mock, test } from "node:test";
import { createGate } from "../gate.js";

const OPEN = false; // a reed switch reports contact: false when the gate is open
const CLOSED = true;

let gate, sounds, events;

beforeEach(() => {
  mock.timers.reset();
  mock.timers.enable({ apis: ["setTimeout", "Date"], now: Date.parse("2026-12-24T10:00:00Z") });
  sounds = 0;
  events = [];
  gate = createGate({
    openDelayMs: 250,
    closeDelayMs: 250,
    sound: () => sounds++,
    log: (event) => events.push(event),
  });
});

const wait = (ms) => mock.timers.tick(ms);

test("sounds once the gate has stayed open for the delay", () => {
  gate.update(CLOSED);
  gate.update(OPEN);
  wait(249);
  assert.equal(sounds, 0);
  wait(1);
  assert.equal(sounds, 1);
});

test("stays silent when the gate closes again within the delay", () => {
  gate.update(CLOSED);
  gate.update(OPEN);
  wait(100);
  gate.update(CLOSED);
  wait(5000);
  assert.equal(sounds, 0);
});

test("ignores repeated open messages, without restarting the delay", () => {
  gate.update(CLOSED);
  gate.update(OPEN);
  wait(200);
  gate.update(OPEN);
  wait(50);
  gate.update(OPEN);
  wait(60000);
  assert.equal(sounds, 1);
});

test("sounds again after the gate has properly closed and reopened", () => {
  gate.update(CLOSED);
  gate.update(OPEN);
  wait(1000);
  gate.update(CLOSED);
  wait(250);
  gate.update(OPEN);
  wait(250);
  assert.equal(sounds, 2);
});

test("does not re-arm when an open gate only brushes the switch", () => {
  gate.update(CLOSED);
  gate.update(OPEN);
  wait(1000);
  gate.update(CLOSED);
  wait(100);
  gate.update(OPEN);
  wait(5000);
  assert.equal(sounds, 1);
});

test("a gate already open at startup is silent until it closes and reopens", () => {
  gate.update(OPEN);
  wait(5000);
  assert.equal(sounds, 0);
  gate.update(CLOSED);
  wait(250);
  gate.update(OPEN);
  wait(250);
  assert.equal(sounds, 1);
});

test("ignores messages that carry no contact state, such as battery reports", () => {
  gate.update(CLOSED);
  gate.update(undefined);
  wait(1000);
  assert.equal(sounds, 0);
  assert.deepEqual(events, []);
});

test("logs each opening straight away, then how long it lasted and whether the siren sounded", () => {
  gate.update(CLOSED);
  gate.update(OPEN);
  assert.deepEqual(events, [{ event: "open" }]);
  wait(8000);
  gate.update(CLOSED);
  assert.deepEqual(events[1], { event: "close", openMs: 8000, siren: true });
});

test("logs short wind bounces as openings without the siren", () => {
  gate.update(CLOSED);
  gate.update(OPEN);
  wait(100);
  gate.update(CLOSED);
  assert.deepEqual(events, [{ event: "open" }, { event: "close", openMs: 100, siren: false }]);
});
