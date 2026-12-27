(function () {
  'use strict';

  const data = JSON.parse(document.getElementById('motion-data').textContent);
  const element = id => document.getElementById(id);
  const canvas = element('stage');
  const context = canvas.getContext('2d');
  const images = new Map();
  const state = { actor: 'cen', action: '', tick: 0, playing: true, last: null, request: 0, exporting: false };
  const { clampFrame, segmentAtTick, phaseAt, fitView, actorKey } = MotionPlayback;

  function loadImage(path) {
    if (!images.has(path)) {
      images.set(path, new Promise((resolve, reject) => {
        const image = new Image();
        image.onload = () => resolve(image);
        image.onerror = () => reject(new Error('资源无法加载：' + path));
        image.src = path;
      }));
    }
    return images.get(path);
  }

  function currentClip() {
    return data.actors[state.actor]?.actions[state.action];
  }

  function totalTicks(clip) {
    return clip.timeline.reduce((sum, [, duration]) => sum + duration, 0);
  }

  function segmentAt(clip, tick) {
    return segmentAtTick(clip.timeline, tick);
  }

  function segmentStart(clip, position) {
    return clip.timeline.slice(0, position).reduce((sum, [, duration]) => sum + duration, 0);
  }

  function loadSelection() {
    const clip = currentClip();
    if (!clip) return;
    canvas.dataset.ready = 'false';
    const request = ++state.request;
    state.tick = 0;
    state.last = null;
    state.playing = true;
    element('loop').checked = clip.loop;
    element('scrub').max = totalTicks(clip) - 1;
    element('keys').replaceChildren();
    clip.timeline.forEach(([index], position) => {
      const button = document.createElement('button');
      button.textContent = '帧 ' + index;
      button.type = 'button';
      button.onclick = () => seek(segmentStart(clip, position));
      element('keys').append(button);
    });
    element('phases').replaceChildren();
    clip.phases.forEach(([start, name], index) => {
      const end = clip.phases[index + 1]?.[0] ?? totalTicks(clip);
      const label = document.createElement('span');
      label.textContent = name;
      label.style.flexGrow = Math.max(1, end - start);
      element('phases').append(label);
    });
    Promise.all([loadImage(data.background), ...clip.frames.map(frame => frame ? loadImage(frame.path) : null)])
      .then(() => {
        if (request !== state.request) return;
        element('error').hidden = true;
        canvas.dataset.ready = 'true';
        draw();
      }).catch(error => {
        if (request !== state.request) return;
        state.playing = false;
        element('error').textContent = error.message;
        element('error').hidden = false;
      });
  }

  function chooseActor() {
    const actor = element('actor').value;
    element('part-select').hidden = actor !== 'mingfan';
    state.actor = actorKey(actor, element('part-state').value);
    const select = element('action');
    select.replaceChildren();
    for (const [id, clip] of Object.entries(data.actors[state.actor].actions)) {
      const option = document.createElement('option');
      option.value = id;
      option.textContent = clip.label;
      select.append(option);
    }
    state.action = select.value;
    loadSelection();
  }

  function seek(tick) {
    state.tick = Math.max(0, Math.min(totalTicks(currentClip()) - 1, tick));
    state.playing = false;
    state.last = null;
    draw();
  }

  function step(delta) {
    const clip = currentClip();
    const position = clampFrame(segmentAt(clip, state.tick) + delta, clip.timeline.length);
    seek(segmentStart(clip, position));
  }

  function drawStage(actor, clip, tick, focus) {
    const bg = images.get(data.background);
    const frame = clip.frames[clip.timeline[segmentAt(clip, tick)][0]];
    if (!bg || !frame) return;
    const picture = images.get(frame.path);
    if (!picture) return;
    // Resolved images are kept separately so drawing never waits on a promise.
    const background = resolved.get(data.background);
    const figure = resolved.get(frame.path);
    if (!background || !figure) return;
    const w = canvas.width, h = canvas.height;
    const { x, y: ground, zoom, cameraX, cameraY } = fitView(clip.frames, actor, focus);
    const cameraW = 1920 / zoom, cameraH = 1080 / zoom;
    context.save();
    context.clearRect(0, 0, w, h);
    context.scale(w / cameraW, h / cameraH);
    context.translate(-cameraX, -cameraY);
    const scale = Math.max(1920 / background.width, 1080 / background.height);
    context.drawImage(background, (1920 - background.width * scale) / 2,
      (1080 - background.height * scale) / 2, background.width * scale, background.height * scale);
    context.save();
    context.translate(x, ground);
    context.scale(actor === 'cen' ? 62 : 260, actor === 'cen' ? 9 : 24);
    const shadow = context.createRadialGradient(0, 0, 0, 0, 0, 1);
    shadow.addColorStop(0, 'rgba(35,22,42,.4)');
    shadow.addColorStop(1, 'rgba(35,22,42,0)');
    context.fillStyle = shadow;
    context.fillRect(-1, -1, 2, 2);
    context.restore();
    context.imageSmoothingQuality = 'high';
    context.drawImage(figure, x - frame.anchorX, ground - frame.anchorY, frame.width, frame.height);
    context.restore();
  }

  const resolved = new Map();
  const originalLoad = loadImage;
  function readyImage(path) {
    return originalLoad(path).then(image => { resolved.set(path, image); return image; });
  }

  function draw() {
    const clip = currentClip();
    if (!clip) return;
    drawStage(state.actor, clip, state.tick, element('focus').checked);
    const position = segmentAt(clip, state.tick);
    const index = clip.timeline[position][0];
    const phase = phaseAt(clip.phases, state.tick * 1000 / 60);
    element('readout').textContent = '关键帧 ' + index + ' · ' + Math.floor(state.tick) + ' / ' + totalTicks(clip) + ' 步';
    element('phase').textContent = phase;
    element('scrub').value = Math.floor(state.tick);
    element('play').textContent = state.playing ? '暂停' : '播放';
    [...element('keys').children].forEach((key, i) => key.classList.toggle('current', i === position));
  }

  function animate(timestamp) {
    if (state.exporting) return;
    const clip = currentClip();
    if (clip && state.playing && state.last !== null) {
      state.tick += Math.min(100, timestamp - state.last) * 60 / 1000 * Number(element('speed').value);
      if (state.tick >= totalTicks(clip)) {
        if (element('loop').checked) state.tick %= totalTicks(clip);
        else { state.tick = totalTicks(clip) - 1; state.playing = false; }
      }
    }
    state.last = timestamp;
    draw();
    requestAnimationFrame(animate);
  }

  // Export uses the same scene renderer and timeline as the interactive page.
  async function exportFrame(actor, action, tick, speed = '1×') {
    state.exporting = true;
    const clip = data.actors[actor].actions[action];
    await Promise.all([readyImage(data.background), ...clip.frames.map(frame => frame ? readyImage(frame.path) : null)]);
    canvas.width = 1920;
    canvas.height = 1080;
    drawStage(actor, clip, Math.min(tick, totalTicks(clip) - 1), true);
    const phase = phaseAt(clip.phases, tick * 1000 / 60);
    context.fillStyle = 'rgba(28, 20, 34, .88)';
    context.fillRect(0, 0, 1920, 92);
    context.fillRect(0, 1008, 1920, 72);
    context.fillStyle = '#edbb78';
    context.font = 'bold 24px -apple-system, "PingFang SC", sans-serif';
    context.fillText('ANCIENT WILDS  /  G3', 45, 57);
    context.fillStyle = '#fff0db';
    context.font = 'bold 34px -apple-system, "PingFang SC", sans-serif';
    context.fillText(data.actors[actor].label + '  ·  ' + clip.label, 475, 60);
    context.textAlign = 'right';
    context.font = '24px -apple-system, "PingFang SC", sans-serif';
    const stateLabel = data.actors[actor].stateLabel;
    const stateText = action === 'break' ? '完整 → ' + stateLabel : stateLabel;
    context.fillText((stateText ? stateText + '  /  ' : '动作审阅  /  ') + speed, 1875, 57);
    context.textAlign = 'left';
    context.fillText(phase + '   /   ' + Math.floor(tick) + ' / ' + totalTicks(clip) + ' 步', 45, 1040);
    const progress = Math.min(1, tick / totalTicks(clip));
    context.fillStyle = '#62485c';
    context.fillRect(45, 1055, 1830, 7);
    context.fillStyle = '#edbb78';
    context.fillRect(45, 1055, 1830 * progress, 7);
    return canvas.toDataURL('image/jpeg', .92).split(',')[1];
  }

  // Resolve images once for both playback and video export.
  loadImage = readyImage;
  element('actor').onchange = chooseActor;
  element('part-state').onchange = chooseActor;
  element('action').onchange = () => { state.action = element('action').value; loadSelection(); };
  element('restart').onclick = () => { state.tick = 0; state.playing = true; state.last = null; };
  element('play').onclick = () => {
    if (!state.playing && state.tick >= totalTicks(currentClip()) - 1) state.tick = 0;
    state.playing = !state.playing;
    state.last = null;
  };
  element('previous').onclick = () => step(-1);
  element('next').onclick = () => step(1);
  element('scrub').oninput = event => seek(Number(event.target.value));
  window.MotionReview = { exportFrame };
  if (data.actors.cen && data.actors.mingfan) chooseActor();
  else {
    element('error').textContent = '请先构建动作审阅数据。';
    element('error').hidden = false;
  }
  requestAnimationFrame(animate);
})();
