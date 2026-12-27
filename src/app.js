(function () {
  'use strict';

  const el = id => document.getElementById(id);
  const canvas = el('scene');
  const overlay = el('overlay');
  const primary = el('primary');
  const secondary = el('secondary');
  let game, input, clock, renderer, audio, ctx, guide, hitStop, pointer, pointerView;
  let activePointer = null;
  let dragGround = false;
  let pointerMode = true;
  let limitNextFrame = false;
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
    const hint = AWGuide.withPointer(AWGuide.guideFor(s), pointerMode);
    const text = hint.objective;
    if (el('objective').textContent !== text) el('objective').textContent = text;
  }

  function resetGame() {
    game = AWCombat.createGame();
    input.clear();
    clearPointer();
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
    clearPointer();
    hitStop.clear();
    lastFrame = null;
    if (paused) {
      clock.pause();
      showDialog('pause', '穿岩庭', '游戏已暂停',
        '1. 左键点地走位，按住鸣帆追击（D / J）。\n2. 点地避开斜纹，右键闪避（W / S / K）。\n3. 点击水滴开闸（E），破箍可恢复生命。',
        '继续游戏', '重新开始');
    } else {
      clock.resume();
      hideDialog();
    }
    el('pause').textContent = paused ? '继续' : '暂停';
    el('pause').setAttribute('aria-pressed', String(paused));
  }

  function step() {
    const keyboard = input.read();
    if (keyboard.restart) {
      resetGame();
      return;
    }
    const controls = pointer.read(game.snapshot(), keyboard);
    game.step(controls);
    const s = game.snapshot();
    renderer.advance(1 / 60);
    renderer.events(s.events, s);
    audio.play(s.events);
    if (hitStop.begin(s.events, frameTimestamp)) clock.pause();
    updateObjective(s);
    if ((s.status === 'won' || s.status === 'lost') && terminalAt === null) {
      terminalAt = time;
      clearPointer();
    }
  }

  function showTerminal(s) {
    if (s.status === 'won') {
      showDialog('won', '穿岩庭 · 完成', '鸣帆脱困', '根箍已破坏，鸣帆平静地离开了庭院。', '重新开始');
    } else if (s.status === 'lost') {
      showDialog('lost', '穿岩庭', '巡庭人倒下',
        pointerMode ? '点地走出斜纹，或右键闪避。' : '观察预警范围，利用闪避和闸门寻找机会。', '重新开始');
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
        const seconds = limitNextFrame ? Math.min(timing.seconds, 1 / 60) : timing.seconds;
        limitNextFrame = false;
        time += seconds;
        clock.advance(seconds);
      }
    }
    const s = game.snapshot();
    const endingReady = s.status === 'won' ? s.endAge >= 175 : time - terminalAt >= 1.8;
    if (terminalAt !== null && endingReady && !dialog) showTerminal(s);
    renderer.render({ ...s, pointerMode }, time);
    if (!paused && !dialog) {
      guide.draw(ctx, s, pointerMode);
      pointerView.draw(ctx, pointer.view(s), s);
    }
    requestAnimationFrame(frame);
  }

  function clearPointer() {
    pointer?.clear();
    pointerView?.clear();
    dragGround = false;
    canvas.classList.remove('pointer-active');
    const id = activePointer;
    activePointer = null;
    if (id !== null && canvas.hasPointerCapture(id)) canvas.releasePointerCapture(id);
  }

  function pointAt(event) {
    return AWPointerView.canvasPoint(canvas.getBoundingClientRect(), event.clientX, event.clientY);
  }

  function interruptForMove() {
    if (paused || !ready || hitStop.until === null) return;
    const s = game.snapshot();
    if (s.status !== 'fight' && s.status !== 'explore') return;
    if (pointer.view(s).command !== 'ground') return;
    hitStop.clear();
    clock.resume();
    limitNextFrame = true;
  }

  function pointerAvailable() {
    return ready && !paused && !dialog && !['won', 'lost'].includes(game.snapshot().status);
  }

  function installPointer() {
    canvas.addEventListener('pointerdown', event => {
      if (event.pointerType !== 'mouse' || !pointerAvailable()) return;
      activePointer = event.pointerId;
      canvas.focus({ preventScroll: true });
      try { canvas.setPointerCapture(event.pointerId); } catch (_) { activePointer = null; }
    });
    canvas.addEventListener('mousedown', event => {
      if (!pointerAvailable() || ![0, 2].includes(event.button)) return;
      event.preventDefault();
      const point = pointAt(event);
      input.clear();
      pointerMode = true;
      const s = game.snapshot();
      pointer.down(event.button, point.x, point.y, event.shiftKey, s);
      const view = pointer.view(s);
      if (event.button === 0) dragGround = !event.shiftKey && view.command === 'ground';
      pointerView.move(point, event.shiftKey);
      const ripple = event.button === 2
        ? { x: point.x, y: Math.max(780, Math.min(915, point.y)) } : view.point || point;
      pointerView.click(ripple, event.button, event.shiftKey);
      canvas.classList.add('pointer-active');
      activateSound();
      if (dragGround && event.button === 0) interruptForMove();
      updateObjective(game.snapshot());
    });
    canvas.addEventListener('pointermove', event => {
      if (event.pointerType !== 'mouse' || !pointerAvailable()) return;
      const point = pointAt(event);
      const rect = canvas.getBoundingClientRect();
      const inside = event.clientX >= rect.left && event.clientX <= rect.right &&
        event.clientY >= rect.top && event.clientY <= rect.bottom;
      pointer.move(point.x, point.y, game.snapshot());
      if (inside) pointerView.move(point, event.shiftKey);
      else pointerView.leave();
      canvas.classList.toggle('pointer-active', inside);
      if (activePointer !== null && dragGround) interruptForMove();
    });
    canvas.addEventListener('pointerleave', () => {
      pointerView.leave();
      canvas.classList.remove('pointer-active');
      if (activePointer === null && ready) pointer.move(-1, -1, game.snapshot());
    });
    canvas.addEventListener('contextmenu', event => event.preventDefault());
    window.addEventListener('mouseup', event => {
      if (event.button === 0) dragGround = false;
      pointer.up(event.button);
    });
    window.addEventListener('pointerup', event => {
      if (event.pointerId !== activePointer) return;
      const id = activePointer;
      activePointer = null;
      if (canvas.hasPointerCapture(id)) canvas.releasePointerCapture(id);
    });
    canvas.addEventListener('pointercancel', clearPointer);
    canvas.addEventListener('lostpointercapture', event => {
      if (event.pointerId === activePointer) clearPointer();
    });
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
        pointerMode = false;
        clearPointer();
        if (!event.repeat) activateSound();
      }
      if (event.code === 'ShiftLeft' || event.code === 'ShiftRight') pointerView.shift = true;
    });
    window.addEventListener('keyup', event => {
      input.release(event.code);
      if (event.code === 'ShiftLeft' || event.code === 'ShiftRight') pointerView.shift = event.shiftKey;
    });
    window.addEventListener('blur', () => {
      input.clear();
      clearPointer();
    });
    document.addEventListener('visibilitychange', () => {
      lastFrame = null;
      if (document.hidden && ready && !paused) togglePause();
    });
    installPointer();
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
      pointer = new AWPointer.Controller();
      pointerView = new AWPointerView.PointerView();
      clock = new AWClock.FixedClock(step);
      hitStop = new AWFeedback.HitStop();
      guide = new AWGuide.Guide();
      try {
        const saved = localStorage.getItem('ancient-wilds-sound');
        if (saved === 'on' || saved === 'off') soundChoice = saved;
      } catch (_) {}
      updateSound();
      installControls();
      window.AWGame = { snapshot: () => {
        const s = game.snapshot();
        const view = pointer.view(s);
        return { ...s, paused, ready, pointer: { ...view, point: view.point ? { ...view.point } : null } };
      } };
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
