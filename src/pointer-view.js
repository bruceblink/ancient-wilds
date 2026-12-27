(function (root) {
  'use strict';

  const TARGETS = { left: '左箍', right: '右箍', weak: '弱点', body: '鸣帆', gate: '闸门' };

  function targetPoint(kind, s) {
    if (s.targets[kind]) return s.targets[kind];
    if (kind === 'gate') return s.gate;
    if (kind === 'body') return s.boss;
    return null;
  }

  function canvasPoint(rect, clientX, clientY) {
    const x = (clientX - rect.left) * 1920 / rect.width;
    const y = (clientY - rect.top) * 1080 / rect.height;
    return { x: Math.max(0, Math.min(1920, x)), y: Math.max(0, Math.min(1080, y)) };
  }

  function colorFor(kind) {
    return kind === 'gate' ? '#8ce4f5' : kind === 'weak' ? '#a5f4cf'
      : kind === 'ground' || !kind ? '#a6e8d1' : '#ffda91';
  }

  function targetBrackets(ctx, target, color, locked, time) {
    const r = (locked ? 46 : 39) + Math.sin(time / 230) * 2;
    ctx.save();
    ctx.strokeStyle = '#30233e';
    ctx.lineWidth = 6;
    for (const width of [6, 2.5]) {
      ctx.lineWidth = width;
      if (width < 6) ctx.strokeStyle = color;
      ctx.beginPath();
      for (const x of [-1, 1]) for (const y of [-1, 1]) {
        ctx.moveTo(target.x + x * (r - 12), target.y + y * r * .32);
        ctx.lineTo(target.x + x * r, target.y + y * r * .32);
        ctx.lineTo(target.x + x * r, target.y + y * (r * .32 - 7));
      }
      ctx.stroke();
    }
    ctx.restore();
  }

  function groundRing(ctx, point, color, radius, alpha) {
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.beginPath();
    ctx.ellipse(point.x, point.y, radius, radius * .32, 0, 0, Math.PI * 2);
    ctx.strokeStyle = '#30233e';
    ctx.lineWidth = 6;
    ctx.stroke();
    ctx.strokeStyle = color;
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.restore();
  }

  // This layer only reads the controller view. It never issues game commands.
  class PointerView {
    constructor() { this.clear(); }

    clear() { this.position = null; this.ripples = []; this.shift = false; }
    leave() { this.position = null; }
    move(point, shift = false) { this.position = { ...point }; this.shift = shift; }

    click(point, button, shift) {
      this.ripples.push({ ...point, button, shift, at: performance.now() });
      if (this.ripples.length > 8) this.ripples.shift();
    }

    draw(ctx, view, s, time = performance.now()) {
      this.ripples = this.ripples.filter(r => time - r.at < 650);
      for (const r of this.ripples) {
        const p = Math.max(0, (time - r.at) / 650);
        groundRing(ctx, r, r.button === 2 ? '#8ce4f5' : '#a6e8d1', 12 + p * 46, 1 - p);
      }
      if (view.command && view.point) {
        const color = colorFor(view.command);
        groundRing(ctx, view.point, color, 27 + Math.sin(time / 200) * 2, .85);
        if (TARGETS[view.command]) targetBrackets(ctx, view.point, color, true, time);
      }
      if (!this.position) return;
      const hover = view.hover;
      if (TARGETS[hover] && hover !== view.command) {
        const point = targetPoint(hover, s);
        if (point) targetBrackets(ctx, point, colorFor(hover), false, time);
      }
      this.cursor(ctx, hover, view);
    }

    cursor(ctx, hover, view) {
      const { x, y } = this.position;
      const color = colorFor(hover);
      ctx.save();
      ctx.translate(x, y);
      ctx.beginPath();
      ctx.moveTo(0, -11);
      ctx.lineTo(8, 0);
      ctx.lineTo(0, 11);
      ctx.lineTo(-8, 0);
      ctx.closePath();
      ctx.fillStyle = '#30233e';
      ctx.fill();
      ctx.strokeStyle = color;
      ctx.lineWidth = 2.5;
      ctx.stroke();
      ctx.fillStyle = '#fff0c6';
      ctx.fillRect(-2, -2, 4, 4);
      const text = this.shift ? '站桩攻击' : view.held && TARGETS[view.command] && view.command !== 'gate'
        ? `追击 · ${TARGETS[view.command]}`
        : hover === 'gate' ? '开闸'
        : TARGETS[hover] ? `攻击 · ${TARGETS[hover]}` : null;
      if (text) {
        ctx.font = '600 21px system-ui, "PingFang SC", sans-serif';
        const w = ctx.measureText(text).width + 20;
        const tx = x + w + 24 > 1920 ? -w - 18 : 18;
        const ty = y < 170 ? 18 : -38;
        ctx.fillStyle = '#30233eea';
        ctx.fillRect(tx, ty, w, 30);
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.5;
        ctx.strokeRect(tx, ty, w, 30);
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = color;
        ctx.fillText(text, tx + 10, ty + 15);
      }
      ctx.restore();
    }
  }

  const api = { canvasPoint, PointerView };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.AWPointerView = api;
})(globalThis);
