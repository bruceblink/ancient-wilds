(function (root) {
  'use strict';

  // The simulation owns time and state. The renderer receives a snapshot.
  function createSimulation() {
    let ticks = 0;
    let elapsedSeconds = 0;
    return {
      step(dt) {
        ticks += 1;
        elapsedSeconds = ticks * dt;
      },
      snapshot() {
        return { location: '穿岩庭', status: 'initialized', ticks, elapsedSeconds };
      },
    };
  }

  const api = { createSimulation };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.AWSimulation = api;
})(globalThis);
