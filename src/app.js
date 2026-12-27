(function () {
  'use strict';

  const el = id => document.getElementById(id);
  const canvas = el('scene');
  const overlay = el('overlay');
  const primary = el('primary');
  const secondary = el('secondary');
  let game, input, clock, renderer, audio;
  let ready = false;
  let paused = false;
  let time = 0;
  let lastFrame = null;
  let terminalAt = null;
  let dialog = 'loading';

  function showDialog(kind, tag, title, text, action, second) {
    dialog = kind;
    el('dialog-tag').textContent = tag;
    el('dialog-title').textContent = title;
    el('dialog-text').textContent = text;
    primary.hidden = !action;
    primary.textContent = action || '';
    secondary.hidden = !second;
    secondary.textContent = second || '';
    overlay.hidden = false;
  }

  function hideDialog() {
    dialog = '';
    overlay.hidden = true;
  }

  function objective(s) {
    if (s.status === 'explore') return '向右进入穿岩庭，靠近闸门可按 E 开启';
    if (s.status === 'won') return '鸣帆已脱困，穿岩庭恢复平静';
    if (s.status === 'lost') return '按 R 重新开始';
    if (s.boss.left && s.boss.right) return '靠近金色标记，攻击并破坏两枚根箍';
    if (s.boss.left || s.boss.right) return '继续破坏剩余根箍，留意地面预警';
    if (s.gate.open) return '弱点已暴露，靠近绿色标记攻击';
    return '攻击鸣帆躯干降低挣扎值，或回到闸门开启弱点';
  }

  function updateObjective(s) {
    const text = objective(s);
    if (el('objective').textContent !== text) el('objective').textContent = text;
  }

  function resetGame() {
    game = AWCombat.createGame();
    input.clear();
    renderer.reset();
    time = 0;
    terminalAt = null;
    paused = false;
    clock.resume();
    lastFrame = null;
    el('pause').textContent = '暂停';
    el('pause').setAttribute('aria-pressed', 'false');
    hideDialog();
    updateObjective(game.snapshot());
  }

  function togglePause() {
    if (!ready || ['won', 'lost'].includes(game.snapshot().status)) return;
    paused = !paused;
    input.clear();
    lastFrame = null;
    if (paused) {
      clock.pause();
      showDialog('pause', '穿岩庭', '游戏已暂停', '准备好后继续探索。', '继续游戏', '重新开始');
    } else {
      clock.resume();
      hideDialog();
    }
    el('pause').textContent = paused ? '继续' : '暂停';
    el('pause').setAttribute('aria-pressed', String(paused));
  }

  function step() {
    const controls = input.read();
    if (controls.restart) {
      resetGame();
      return;
    }
    game.step(controls);
    const s = game.snapshot();
    renderer.advance(1 / 60);
    renderer.events(s.events, s);
    audio.play(s.events);
    updateObjective(s);
    if ((s.status === 'won' || s.status === 'lost') && terminalAt === null) terminalAt = time;
  }

  function showTerminal(s) {
    if (s.status === 'won') {
      showDialog('won', '穿岩庭 · 完成', '鸣帆脱困', '根箍已破坏，鸣帆平静地离开了庭院。', '重新开始');
    } else if (s.status === 'lost') {
      showDialog('lost', '穿岩庭', '巡庭人倒下', '观察预警范围，利用闪避和闸门寻找机会。', '重新开始');
    }
  }

  function frame(timestamp) {
    const dt = lastFrame === null ? 0 : Math.min(.25, (timestamp - lastFrame) / 1000);
    lastFrame = timestamp;
    if (!paused && !document.hidden) {
      time += dt;
      clock.advance(dt);
    }
    const s = game.snapshot();
    const endingReady = s.status === 'won' ? s.endAge >= 175 : time - terminalAt >= 1.8;
    if (terminalAt !== null && endingReady && !dialog) showTerminal(s);
    renderer.render(s, time);
    requestAnimationFrame(frame);
  }

  function installControls() {
    window.addEventListener('keydown', event => {
      if (!ready || event.ctrlKey || event.metaKey || event.altKey) return;
      if (event.code === 'KeyP' || event.code === 'Escape') {
        event.preventDefault();
        if (!event.repeat) togglePause();
        return;
      }
      if (event.code === 'KeyR' && paused) {
        event.preventDefault();
        if (!event.repeat) resetGame();
        return;
      }
      if (!paused && input.press(event.code)) event.preventDefault();
    });
    window.addEventListener('keyup', event => input.release(event.code));
    window.addEventListener('blur', () => { if (input) input.clear(); });
    document.addEventListener('visibilitychange', () => {
      lastFrame = null;
      if (document.hidden && ready && !paused) togglePause();
    });
    canvas.addEventListener('pointerdown', () => canvas.focus({ preventScroll: true }));
    el('pause').addEventListener('click', togglePause);
    primary.addEventListener('click', () => {
      if (dialog === 'pause') togglePause();
      else if (dialog === 'error') location.reload();
      else if (dialog === 'won' || dialog === 'lost') resetGame();
    });
    secondary.addEventListener('click', resetGame);
    el('sound').addEventListener('click', async () => {
      if (!audio) return;
      const enabled = await audio.toggle();
      el('sound').textContent = enabled ? '音效开' : '音效关';
      el('sound').setAttribute('aria-pressed', String(enabled));
    });
    el('fullscreen').addEventListener('click', async () => {
      try {
        if (document.fullscreenElement) await document.exitFullscreen();
        else if (el('game').requestFullscreen) await el('game').requestFullscreen();
      } catch (_) {
        el('fullscreen').title = '浏览器未允许全屏';
      }
    });
    document.addEventListener('fullscreenchange', () => {
      el('fullscreen').textContent = document.fullscreenElement ? '退出全屏' : '全屏';
    });
  }

  async function start() {
    try {
      game = AWCombat.createGame();
      input = new AWInput.GameInput();
      audio = new AWAudio.GameAudio();
      clock = new AWClock.FixedClock(step);
      installControls();
      window.AWGame = {
        snapshot: () => ({ ...game.snapshot(), paused, ready }),
      };
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('浏览器不支持画布');
      const garden = await AWGarden.load();
      renderer = AWRender.createRenderer(ctx, garden);
      ready = true;
      hideDialog();
      updateObjective(game.snapshot());
      requestAnimationFrame(frame);
    } catch (error) {
      showDialog('error', '资源加载失败', '场景无法启动',
        `请检查游戏资源和本地启动方式。\n${error.message || error}`, '重新加载');
    }
  }

  start();
})();
