(function (root) {
  'use strict';

  const STEP_SECONDS = 1 / 60;
  const MAX_STEPS = 15;

  // Convert frame time into fixed simulation steps. Excess time is discarded.
  class FixedClock {
    constructor(onStep) {
      this.onStep = onStep;
      this.tick = 0;
      this.paused = false;
      this.accumulator = 0;
    }

    advance(seconds) {
      if (!Number.isFinite(seconds) || seconds < 0) {
        throw new RangeError('Frame duration must be finite and non-negative');
      }
      if (this.paused) return 0;
      this.accumulator = Math.min(
        this.accumulator + seconds, MAX_STEPS * STEP_SECONDS,
      );
      let steps = 0;
      while (this.accumulator + 1e-10 >= STEP_SECONDS && steps < MAX_STEPS) {
        this.accumulator = Math.max(0, this.accumulator - STEP_SECONDS);
        this.tick += 1;
        this.onStep(STEP_SECONDS);
        steps += 1;
      }
      return steps;
    }

    pause() {
      this.paused = true;
      this.accumulator = 0;
    }

    resume() {
      this.paused = false;
      this.accumulator = 0;
    }
  }

  const api = { FixedClock, STEP_SECONDS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.AWClock = api;
})(globalThis);
