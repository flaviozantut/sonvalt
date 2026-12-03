// Follows the tempo of an external MIDI clock (24 pulses per quarter note).
// Web MIDI timestamps jitter by a millisecond or more, so the tempo is the mean of the recent
// intervals after dropping outliers, and changes smaller than `threshold` BPM are not reported.

export const PPQ = 24;

export class ClockFollower {
  constructor({ size = PPQ * 2, threshold = 0.5, staleMs = 2000 } = {}) {
    this.size = size;
    this.threshold = threshold;
    this.staleMs = staleMs;
    this.reset();
  }

  reset() {
    this.last = null;
    this.intervals = [];
    this.bpm = null;
    this.reported = null;
  }

  /**
   * Feeds one clock pulse (timestamp in ms). Returns the new tempo when it changed enough to
   * report, otherwise null.
   */
  tick(t) {
    if (this.last !== null) {
      const dt = t - this.last;
      // A long gap means the clock stopped and restarted: start measuring afresh.
      if (dt > this.staleMs) this.intervals = [];
      else if (dt > 0) {
        this.intervals.push(dt);
        if (this.intervals.length > this.size) this.intervals.shift();
      }
    }
    this.last = t;
    if (this.intervals.length < PPQ / 2) return null;
    const sorted = this.intervals.slice().sort((a, b) => a - b);
    const med = sorted[sorted.length >> 1];
    let sum = 0, n = 0;
    for (const d of this.intervals) if (d > med * 0.5 && d < med * 1.5) { sum += d; n++; }
    if (!n) return null;
    const bpm = 60000 / ((sum / n) * PPQ);
    this.bpm = bpm;
    if (this.reported === null || Math.abs(bpm - this.reported) >= this.threshold) {
      this.reported = Math.round(bpm * 10) / 10;
      return this.reported;
    }
    return null;
  }

  isStale(now) { return this.last === null || now - this.last > this.staleMs; }
}
