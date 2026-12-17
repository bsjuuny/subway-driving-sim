// Momentary RDOS contacts: both must be held together. The existing Run owns
// the door latch, closing sequence, power checks and stopped-train interlock.
// No guessed simultaneity timer: the two pressed intervals must overlap.
export class DoorButtons {
  constructor(open, changed = () => {}) { this.open = open; this.changed = changed; this.inputs = new Map(); }
  held(button) { return [...this.inputs.values()].includes(button); }
  get both() { return this.held(1) && this.held(2); }
  down(source, button) {
    if (button !== 1 && button !== 2 || this.inputs.has(source)) return;
    const before = this.both;
    this.inputs.set(source, button); this.changed(this.held(1), this.held(2));
    if (!before && this.both) this.open();
  }
  up(source) { this.inputs.delete(source); this.changed(this.held(1), this.held(2)); }
  reset() { this.inputs.clear(); this.changed(false, false); }
}
