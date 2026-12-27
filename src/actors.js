(function (root) {
  'use strict';

  // Timeline durations are in simulation ticks, independent of render rate.
  function samplePose(clip, tick) {
    const total = clip.timeline.reduce((sum, entry) => sum + entry[1], 0);
    let time = Math.max(0, Math.floor(tick));
    time = clip.loop ? time % total : Math.min(time, total - 1);
    for (const [index, duration] of clip.timeline) {
      if (time < duration) return index;
      time -= duration;
    }
    return clip.timeline[clip.timeline.length - 1][0];
  }

  function bossClip(boss) {
    const left = boss.left === 0;
    const right = boss.right === 0;
    let variant = left && right ? 'mingfan-both-broken'
      : left ? 'mingfan-left-broken' : right ? 'mingfan-right-broken' : 'mingfan';
    let action = boss.action;
    if (action === 'break') {
      if (left && right) action = 'struggle';
      else {
        variant = boss.breakSide === 'right' ? 'mingfan-right-broken' : 'mingfan-left-broken';
      }
    }
    return variant + '.' + action;
  }

  // Fit the authored anticipation, impact and recovery to the simulation stage.
  function stageTick(clip, boss) {
    const total = clip.timeline.reduce((sum, entry) => sum + entry[1], 0);
    if (clip.loop) return boss.age || 0;
    const marks = clip.phases.map(entry => entry[0]);
    if (marks.length === 2 && (boss.stage === 'warn' || boss.stage === 'recover')) {
      const start = boss.stage === 'warn' ? marks[0] : marks[1];
      const end = boss.stage === 'warn' ? marks[1] : total;
      const fraction = Math.min(.999, Math.max(0, (boss.age || 0) / Math.max(1, boss.duration)));
      return start + Math.floor((end - start) * fraction);
    }
    if (marks.length < 3) return Math.min(boss.age || 0, total - 1);
    const index = { warn: 0, hit: 1, recover: 2 }[boss.stage] ?? 0;
    const start = marks[index];
    const end = marks[index + 1] ?? total;
    const fraction = Math.min(0.999, Math.max(0, (boss.age || 0) / Math.max(1, boss.duration)));
    return start + Math.floor((end - start) * fraction);
  }

  function drawActor(ctx, clip, images, tick, x, y, scale, facing) {
    const frame = clip.frames[samplePose(clip, tick)];
    const image = images.get(frame.url);
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(scale * facing, scale);
    ctx.drawImage(image, -frame.anchorX, -frame.anchorY, frame.width, frame.height);
    ctx.restore();
  }

  const api = { samplePose, bossClip, stageTick, drawActor };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.AWActors = api;
})(globalThis);
