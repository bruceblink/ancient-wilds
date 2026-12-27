(function (root) {
  'use strict';

  // Timelines use simulation ticks at 60 Hz. A segment holds a source frame.
  function clampFrame(index, count) {
    return Math.max(0, Math.min(count - 1, index));
  }

  function frameAt(frames, milliseconds) {
    let elapsed = 0;
    for (let i = 0; i < frames.length; i++) {
      elapsed += frames[i].durationMs;
      if (milliseconds < elapsed) return i;
    }
    return Math.max(0, frames.length - 1);
  }

  function segmentAtTick(timeline, tick) {
    let end = 0;
    for (let i = 0; i < timeline.length; i++) {
      end += timeline[i][1];
      if (tick < end) return i;
    }
    return Math.max(0, timeline.length - 1);
  }

  function phaseAt(phases, milliseconds) {
    let phase = phases[0]?.[1] || '动作';
    for (const [start, label] of phases) {
      if (milliseconds < start * 1000 / 60) break;
      phase = label;
    }
    return phase;
  }

  // Left and right refer to the visible sides of the stage.
  function actorKey(actor, part) {
    if (actor !== 'mingfan' || part === 'intact') return actor;
    return 'mingfan-' + part + '-broken';
  }

  // Use the union of all visible frame bounds so the camera stays fixed per action.
  function fitView(frames, actor, focus) {
    const bounds = frames.filter(Boolean).map(frame => {
      const b = frame.bounds || { x: 0, y: 0, width: frame.width, height: frame.height };
      return {
        left: b.x - frame.anchorX, top: b.y - frame.anchorY,
        right: b.x + b.width - frame.anchorX, bottom: b.y + b.height - frame.anchorY,
      };
    });
    const left = Math.min(...bounds.map(b => b.left)), right = Math.max(...bounds.map(b => b.right));
    const top = Math.min(...bounds.map(b => b.top)), bottom = Math.max(...bounds.map(b => b.bottom));
    const zoom = Math.min(focus ? (actor === 'cen' ? 2.7 : 1.12) : 1,
      1824 / (right - left), 888 / (bottom - top));
    if (!Number.isFinite(zoom) || zoom <= 0) throw new Error('动作范围无效');
    const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
    const x = clamp(actor === 'cen' ? 400 : 1380, 48 / zoom - left, 1920 - 48 / zoom - right);
    const y = clamp(actor === 'cen' ? 965 : 940, 112 / zoom - top, 1080 - 80 / zoom - bottom);
    const cameraW = 1920 / zoom, cameraH = 1080 / zoom;
    const cameraX = clamp(x + (left + right) / 2 - cameraW / 2,
      Math.max(0, x + right - 1872 / zoom), Math.min(1920 - cameraW, x + left - 48 / zoom));
    const cameraY = clamp(y - 925 / zoom,
      Math.max(0, y + bottom - 1000 / zoom), Math.min(1080 - cameraH, y + top - 112 / zoom));
    return { x, y, zoom, cameraX, cameraY };
  }

  const api = { clampFrame, frameAt, segmentAtTick, phaseAt, fitView, actorKey };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.MotionPlayback = api;
})(globalThis);
