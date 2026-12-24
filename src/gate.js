// Decides when the gate alarm sounds, given a stream of reed switch readings.
//
// Every opening is logged, but the siren only sounds once the gate has stayed open
// for openDelayMs. It then re-arms after the gate has stayed closed for closeDelayMs.
export function createGate({ openDelayMs, closeDelayMs, sound, log }) {
  let isOpen; // undefined until the first reading
  let armed = false;
  let sirenSounded = false;
  let openedAt;
  let timer;

  return {
    // contact is true when the gate is closed, false when it is open
    update(contact) {
      if (typeof contact !== "boolean" || isOpen === !contact) return;

      const isFirstReading = isOpen === undefined;
      isOpen = !contact;
      clearTimeout(timer);

      if (isOpen) {
        openedAt = Date.now();
        sirenSounded = false;
        log({ event: "open" });
        if (armed) {
          timer = setTimeout(() => {
            armed = false;
            sirenSounded = true;
            sound();
          }, openDelayMs);
        }
      } else if (isFirstReading) {
        armed = true;
      } else {
        log({ event: "close", openMs: Date.now() - openedAt, siren: sirenSounded });
        timer = setTimeout(() => {
          armed = true;
        }, closeDelayMs);
      }
    },
  };
}
