(function (root) {
  'use strict';

  // Display the current snapshot without changing simulation state.
  function createRenderer(document) {
    const location = document.getElementById('location');
    const status = document.getElementById('status');
    const ticks = document.getElementById('ticks');
    const button = document.getElementById('pause');
    return {
      render(snapshot, paused) {
        location.textContent = snapshot.location;
        status.textContent = paused ? '已暂停' : '已初始化';
        ticks.textContent = String(snapshot.ticks);
        button.textContent = paused ? '恢复' : '暂停';
        button.setAttribute('aria-pressed', String(paused));
      },
    };
  }
  root.AWRender = { createRenderer };
})(globalThis);
