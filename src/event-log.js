import { appendFileSync, existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";

// Six calendar months is at most 184 days, so nothing is ever removed early.
const RETENTION_MS = 184 * 24 * 60 * 60 * 1000;

// One JSON object per line, so a power failure can only damage the last line.
export function createEventLog(file) {
  const read = () => {
    if (!existsSync(file)) return [];
    return readFileSync(file, "utf8").split("\n").flatMap((line) => {
      try {
        return [JSON.parse(line)];
      } catch {
        return []; // blank or cut-short line
      }
    });
  };

  const toLine = (event) => `${JSON.stringify(event)}\n`;

  // A logging problem, such as a full disk, must never stop the siren.
  const reportErrors = (action) => {
    try {
      action();
    } catch (error) {
      console.error(`Gate event log: ${error.message}`);
    }
  };

  return {
    read,
    add: (event) =>
      reportErrors(() => appendFileSync(file, toLine({ time: new Date().toISOString(), ...event }))),
    cull: () =>
      reportErrors(() => {
        if (!existsSync(file)) return;
        const cutoff = Date.now() - RETENTION_MS;
        const kept = read().filter((event) => Date.parse(event.time) >= cutoff);
        writeFileSync(`${file}.tmp`, kept.map(toLine).join(""));
        renameSync(`${file}.tmp`, file);
      }),
  };
}

// Turns open/close events into one readable line per opening.
export function formatEvents(events) {
  return events.flatMap(({ time, event }, i) => {
    if (event !== "open") return [];
    const next = events[i + 1];
    const when = localTime(new Date(time));
    if (next?.event !== "close") return [`${when}  no close recorded`];
    return [`${when}  open for ${(next.openMs / 1000).toFixed(1)}s  ${next.siren ? "siren" : "no siren"}`];
  });
}

function localTime(date) {
  const pad = (n) => String(n).padStart(2, "0");
  const day = [date.getFullYear(), pad(date.getMonth() + 1), pad(date.getDate())].join("-");
  return `${day} ${[date.getHours(), date.getMinutes(), date.getSeconds()].map(pad).join(":")}`;
}
