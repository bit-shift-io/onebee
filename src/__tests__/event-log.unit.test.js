import assert from "node:assert/strict";
import { appendFileSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, mock, test } from "node:test";
import { createEventLog, formatEvents } from "../event-log.js";

const DAY = 24 * 60 * 60 * 1000;
let dir, file, log;

beforeEach(() => {
  mock.timers.reset();
  mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-01-01T00:00:00Z") });
  dir = mkdtempSync(join(tmpdir(), "onebee-"));
  file = join(dir, "gate-events.jsonl");
  log = createEventLog(file);
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

test("events are saved with the time and survive a restart", () => {
  log.add({ event: "open" });
  assert.deepEqual(createEventLog(file).read(), [{ time: "2026-01-01T00:00:00.000Z", event: "open" }]);
});

test("reading before anything has happened gives no events", () => {
  assert.deepEqual(log.read(), []);
});

test("cull removes events older than six months and keeps the rest", () => {
  log.add({ event: "open", id: "old" });
  mock.timers.tick(10 * DAY);
  log.add({ event: "open", id: "recent" });
  mock.timers.tick(180 * DAY);
  log.cull();
  assert.deepEqual(log.read().map((e) => e.id), ["recent"]);
});

test("a line cut short by a power failure does not lose other events", () => {
  log.add({ event: "open", id: 1 });
  appendFileSync(file, '{"time":"2026-01-01T0');
  log.cull();
  log.add({ event: "open", id: 2 });
  assert.deepEqual(log.read().map((e) => e.id), [1, 2]);
});

test("a failed write is reported but does not throw, so the siren still sounds", () => {
  const error = mock.method(console, "error", () => {});
  createEventLog(join(dir, "missing", "log.jsonl")).add({ event: "open" });
  assert.equal(error.mock.callCount(), 1);
  error.mock.restore();
});

test("cull leaves the file untouched when nothing is old", () => {
  log.add({ event: "open" });
  const before = readFileSync(file, "utf8");
  log.cull();
  assert.equal(readFileSync(file, "utf8"), before);
});

test("formatting shows one line per opening, in local time", () => {
  const time = new Date(2026, 11, 24, 14, 3, 12).toISOString();
  const closed = new Date(2026, 11, 24, 14, 3, 20).toISOString();
  const lines = formatEvents([
    { time, event: "open" },
    { time: closed, event: "close", openMs: 8200, siren: true },
    { time, event: "open" },
    { time, event: "close", openMs: 100, siren: false },
    { time, event: "open" },
  ]);
  assert.deepEqual(lines, [
    "2026-12-24 14:03:12  open for 8.2s  siren",
    "2026-12-24 14:03:12  open for 0.1s  no siren",
    "2026-12-24 14:03:12  no close recorded",
  ]);
});
