(function (root) {
  'use strict';

  class HitStop {
    constructor() { this.until = null; }

    begin(events, now) {
      const duration = events.some(e => e.type === 'break') ? 75
        : events.some(e => ['hit', 'cuff', 'hurt'].includes(e.type)) ? 45 : 0;
      if (!duration) return false;
      this.until = Math.max(this.until ?? now, now + duration);
      return true;
    }

    // Only time after the stop is passed to the fixed clock.
    frame(now, previous) {
      if (this.until !== null && now < this.until) return { seconds: 0, stopped: true, resumed: false };
      const resumed = this.until !== null;
      const start = Math.max(previous ?? now, this.until ?? previous ?? now);
      this.until = null;
      return { seconds: Math.min(.25, Math.max(0, (now - start) / 1000)), stopped: false, resumed };
    }

    clear() { this.until = null; }
  }

  // Keep authored poses intact while entering or leaving the run cycle.
  class RunTransition {
    constructor() { this.reset(); }

    reset() {
      this.previous = null;
      this.lastTick = -1;
      this.runAge = 0;
      this.stop = null;
    }

    select(action, age, ticks) {
      if (ticks < this.lastTick) this.reset();
      if (action === 'run') {
        this.runAge = age + 4;
        this.stop = null;
      } else if (action === 'idle' && this.previous === 'run') {
        const phase = this.runAge % 22;
        const gap = Math.min(...[4, 15].map(p => (p - phase + 22) % 22));
        this.stop = gap > 0 && gap <= 4 ? { at: ticks, age: this.runAge, gap } : null;
      } else if (action !== 'idle') {
        this.stop = null;
      }
      this.previous = action;
      this.lastTick = ticks;
      if (action === 'run') return { action, tick: this.runAge };
      if (action === 'idle' && this.stop && ticks - this.stop.at < this.stop.gap) {
        return { action: 'run', tick: this.stop.age + 1 + ticks - this.stop.at };
      }
      this.stop = null;
      return { action, tick: age };
    }
  }

  function impactAt(seconds, breaking) {
    const p = Math.min(1, Math.max(0, seconds / (breaking ? .22 : .15)));
    return { offset: 10 * (1 - p) * Math.cos(p * 5), flash: (1 - p) ** 2 * .38 };
  }

  const api = { HitStop, RunTransition, impactAt };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.AWFeedback = api;
})(globalThis);
