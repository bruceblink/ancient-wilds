(function () {
  'use strict';

  const el = id => document.getElementById(id);
  const canvas = el('scene');
  const overlay = el('overlay');
  const primary = el('primary');
  const secondary = el('secondary');
  let game, input, clock, renderer, audio, ctx, guide, hitStop;
  let ready = false;
  let paused = false;
  let time = 0;
  let lastFrame = null;
  let frameTimestamp = 0;
  let terminalAt = null;
  let dialog = 'loading';
  let soundChoice = 'auto';
  let activating = false;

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

  function updateObjective(s) {
    const text = AWGuide.guideFor(s).objective;
    if (el('objective').textContent !== text) el('objective').textContent = text;
  }

  function resetGame() {
    game = AWCombat.createGame();
    input.clear();
    renderer.reset();
    time = 0;
    terminalAt = null;
    paused = false;
    hitStop.clear();
    guide.reset();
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
    hitStop.clear();
    lastFrame = null;
    if (paused) {
      clock.pause();
      showDialog('pause', '穿岩庭', '游戏已暂停',
        '1. 按 D 向右，靠近金色标记按住 J。\n2. 看见斜纹，用 W / S 移动或按 K 闪避。\n3. 破箍最多恢复 20 点生命，开闸可暴露弱点。',
        '继续游戏', '重新开始');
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
    if (hitStop.begin(s.events, frameTimestamp)) clock.pause();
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
    frameTimestamp = timestamp;
    const previous = lastFrame;
    lastFrame = timestamp;
    if (!paused && !document.hidden) {
      const timing = hitStop.frame(timestamp, previous);
      if (timing.resumed) clock.resume();
      if (!timing.stopped) {
        time += timing.seconds;
        clock.advance(timing.seconds);
      }
    }
    const s = game.snapshot();
    const endingReady = s.status === 'won' ? s.endAge >= 175 : time - terminalAt >= 1.8;
    if (terminalAt !== null && endingReady && !dialog) showTerminal(s);
    renderer.render(s, time);
    if (!paused && !dialog) guide.draw(ctx, s);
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
      if (!paused && input.press(event.code)) {
        event.preventDefault();
        if (!event.repeat) activateSound();
      }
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
      soundChoice = audio.enabled ? 'off' : 'on';
      try { localStorage.setItem('ancient-wilds-sound', soundChoice); } catch (_) {}
      if (soundChoice === 'off') audio.enabled = false;
      else await audio.activate();
      updateSound();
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

  function updateSound() {
    el('sound').textContent = audio.enabled ? '音效开' : soundChoice === 'auto' ? '音效自动' : '音效关';
    el('sound').setAttribute('aria-pressed', String(audio.enabled));
  }

  async function activateSound() {
    if (!audio || audio.enabled || soundChoice === 'off' || activating) return;
    activating = true;
    await audio.activate();
    if (soundChoice === 'off') audio.enabled = false;
    activating = false;
    updateSound();
  }

  async function start() {
    try {
      game = AWCombat.createGame();
      input = new AWInput.GameInput();
      audio = new AWAudio.GameAudio();
      clock = new AWClock.FixedClock(step);
      hitStop = new AWFeedback.HitStop();
      guide = new AWGuide.Guide();
      try {
        const saved = localStorage.getItem('ancient-wilds-sound');
        if (saved === 'on' || saved === 'off') soundChoice = saved;
      } catch (_) {}
      updateSound();
      installControls();
      window.AWGame = {
        snapshot: () => ({ ...game.snapshot(), paused, ready }),
      };
      ctx = canvas.getContext('2d');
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
