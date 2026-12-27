(function () {
  'use strict';

  const simulation = AWSimulation.createSimulation();
  const clock = new AWClock.FixedClock((dt) => simulation.step(dt));
  const renderer = AWRender.createRenderer(document);
  let lastFrame = null;

  document.getElementById('pause').addEventListener('click', () => {
    if (clock.paused) clock.resume();
    else clock.pause();
    lastFrame = null;
    renderer.render(simulation.snapshot(), clock.paused);
  });

  // Ignore time spent in a background tab.
  document.addEventListener('visibilitychange', () => { lastFrame = null; });

  function frame(timestamp) {
    if (lastFrame !== null && !document.hidden) {
      clock.advance((timestamp - lastFrame) / 1000);
    }
    lastFrame = timestamp;
    renderer.render(simulation.snapshot(), clock.paused);
    requestAnimationFrame(frame);
  }

  renderer.render(simulation.snapshot(), clock.paused);
  requestAnimationFrame(frame);
})();
