(function (root) {
  'use strict';

  const INK = '#29233b';
  const GOLD = '#ffd899';
  const MINT = '#9cf0ce';
  const FONT = 'system-ui, -apple-system, "PingFang SC", sans-serif';
  const ATTACKS = { sweep: '前肢横扫', slam: '根箍冲击', gust: '翅风' };

  function polygon(ctx, points) {
    ctx.beginPath();
    points.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y));
    ctx.closePath();
  }

  function plate(ctx, x, y, w, h, cut = 12) {
    polygon(ctx, [[x + cut, y], [x + w, y], [x + w, y + h - cut],
      [x + w - cut, y + h], [x, y + h], [x, y + cut]]);
  }

  function label(ctx, value, x, y, size, color = '#fff0d7', align = 'left', weight = 600) {
    ctx.font = `${weight} ${size}px ${FONT}`;
    ctx.textAlign = align;
    ctx.textBaseline = 'middle';
    ctx.fillStyle = color;
    ctx.fillText(value, x, y);
  }

  function bar(ctx, x, y, w, h, fraction, color, bright) {
    plate(ctx, x, y, w, h, 6);
    ctx.fillStyle = '#211e31';
    ctx.fill();
    ctx.save();
    ctx.clip();
    const fill = ctx.createLinearGradient(0, y, 0, y + h);
    fill.addColorStop(0, bright);
    fill.addColorStop(0.4, color);
    fill.addColorStop(1, color);
    ctx.fillStyle = fill;
    ctx.fillRect(x, y, w * Math.max(0, Math.min(1, fraction)), h);
    ctx.fillStyle = '#ffffff25';
    for (let i = 1; i < 10; i++) ctx.fillRect(x + w * i / 10, y, 2, h);
    ctx.restore();
    ctx.strokeStyle = '#f5d6a488';
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }

  function panel(ctx, x, y, w, h) {
    plate(ctx, x, y, w, h, 15);
    ctx.fillStyle = '#292337e8';
    ctx.fill();
    ctx.strokeStyle = '#c9986d';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.strokeStyle = '#f7d09a50';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x + 20, y + 5);
    ctx.lineTo(x + w - 8, y + 5);
    ctx.stroke();
  }

  function diamond(ctx, x, y, r, color) {
    polygon(ctx, [[x, y - r], [x + r * .75, y], [x, y + r], [x - r * .75, y]]);
    ctx.fillStyle = color;
    ctx.fill();
  }

  // The warning uses the exact rectangle supplied by the simulation.
  function drawWarning(ctx, boss, t) {
    if (!boss.zone || !['warn', 'hit'].includes(boss.stage)) return;
    const { x, y, w, h } = boss.zone;
    const active = boss.stage === 'hit';
    ctx.save();
    ctx.fillStyle = active ? '#ffad627a' : '#ff735633';
    ctx.fillRect(x, y, w, h);
    ctx.beginPath();
    ctx.rect(x, y, w, h);
    ctx.clip();
    ctx.strokeStyle = active ? '#fff1abcc' : '#ffc18a88';
    ctx.lineWidth = active ? 5 : 3;
    ctx.beginPath();
    const shift = (t * 25) % 40;
    for (let i = -h - 40; i < w + h; i += 40) {
      ctx.moveTo(x + i + shift, y + h);
      ctx.lineTo(x + i + h + shift, y);
    }
    ctx.stroke();
    ctx.restore();
    ctx.save();
    ctx.strokeStyle = '#493047bc';
    ctx.lineWidth = 8;
    ctx.strokeRect(x, y, w, h);
    ctx.strokeStyle = active ? '#fff0a8' : '#ffab79';
    ctx.lineWidth = 3;
    ctx.setLineDash(active ? [] : [13, 8]);
    ctx.strokeRect(x, y, w, h);
    ctx.restore();
  }

  function groundMark(ctx, x, y, color, t, active, triangle = true) {
    const pulse = (Math.sin(t * 3) + 1) / 2;
    ctx.save();
    ctx.beginPath();
    ctx.ellipse(x, y, 35 + pulse * 3, 11, 0, 0, Math.PI * 2);
    ctx.fillStyle = '#302439b8';
    ctx.fill();
    ctx.strokeStyle = color;
    ctx.lineWidth = active ? 4 : 2.5;
    ctx.stroke();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2;
    if (triangle) {
      polygon(ctx, [[x, y - 27 - pulse * 3], [x + 12, y - 6], [x - 12, y - 6]]);
      ctx.fillStyle = color;
      ctx.fill();
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.moveTo(x - 19, y + 2);
    ctx.lineTo(x + 19, y + 2);
    ctx.stroke();
    ctx.restore();
  }

  function canReach(player, target) {
    const distance = (target.x - player.x) * player.facing;
    return distance >= -25 && distance <= 130 && Math.abs(target.y - player.y) <= 48;
  }

  function targetLabel(ctx, x, y, text, color) {
    panel(ctx, x - 65, y, 130, 36);
    label(ctx, text, x, y + 18, 23, color, 'center');
  }

  function gateMark(ctx, gate, t) {
    const color = '#80dbf2';
    groundMark(ctx, gate.x, gate.y, color, t, gate.near, false);
    ctx.save();
    const y = gate.y - 32 + Math.sin(t * 2) * 2;
    ctx.beginPath();
    ctx.moveTo(gate.x, y - 12);
    ctx.bezierCurveTo(gate.x + 3, y - 6, gate.x + 10, y, gate.x + 10, y + 5);
    ctx.bezierCurveTo(gate.x + 10, y + 17, gate.x - 10, y + 17, gate.x - 10, y + 5);
    ctx.bezierCurveTo(gate.x - 10, y, gate.x - 3, y - 6, gate.x, y - 12);
    ctx.fillStyle = color;
    ctx.fill();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();
    if (!gate.near && gate.cooldown > 0 && !gate.open) {
      targetLabel(ctx, gate.x, gate.y + 19, `冷却 ${Math.ceil(gate.cooldown / 60)} 秒`, color);
    }
  }

  function drawMarkers(ctx, s, t) {
    if (s.status === 'won' || s.status === 'lost') return;
    if (s.status === 'fight') {
      for (const [side, name] of [['left', '左箍'], ['right', '右箍']]) {
        if (!s.boss[side]) continue;
        const target = s.targets[side];
        const active = canReach(s.player, target);
        groundMark(ctx, target.x, target.y, GOLD, t, active);
        if (active) targetLabel(ctx, target.x, target.y + 19, `J · ${name}`, GOLD);
      }
      if (s.gate.open > 0) {
        const target = s.targets.weak;
        const active = canReach(s.player, target);
        groundMark(ctx, target.x, target.y, MINT, t, active);
        if (active && !s.boss.right) targetLabel(ctx, target.x, target.y + 19, 'J · 弱点', MINT);
      }
    }
    gateMark(ctx, s.gate, t);
    if (s.gate.near) {
      panel(ctx, 615, 873, 170, 40);
      const text = s.gate.open > 0 ? `开启 ${Math.ceil(s.gate.open / 60)} 秒`
        : s.gate.cooldown > 0 ? `冷却 ${Math.ceil(s.gate.cooldown / 60)} 秒` : 'E · 开启闸门';
      label(ctx, text, 700, 893, 22, '#a2e9f8', 'center');
    }
  }

  function drawHud(ctx, s, t) {
    panel(ctx, 34, 27, 365, 103);
    diamond(ctx, 60, 55, 13, '#ed9a8a');
    label(ctx, '巡庭人 · 岑', 82, 55, 24);
    label(ctx, `${s.player.hp} / 100`, 375, 55, 17, GOLD, 'right');
    bar(ctx, 53, 79, 326, 22, s.player.hp / 100, '#de6f68', '#ffd0a5');
    label(ctx, '生命', 54, 116, 19, '#d9bec1');

    panel(ctx, 1480, 27, 406, 103);
    label(ctx, '迁徙蝉 · 鸣帆', 1501, 55, 24);
    label(ctx, s.status === 'explore' ? '未交战' : `阶段 ${s.boss.phase}`, 1862, 55, 17, GOLD, 'right');
    bar(ctx, 1500, 79, 365, 22, s.boss.hp / 240, '#b771c2', '#efd0ee');
    label(ctx, '挣扎值', 1501, 116, 19, '#d9bec1');
    label(ctx, `左箍 ${Math.ceil(s.boss.left / 15)}/4   右箍 ${Math.ceil(s.boss.right / 15)}/4`,
      1863, 116, 19, GOLD, 'right');

    if (s.status === 'fight' && s.boss.stage === 'warn' && s.boss.zone) {
      const progress = Math.min(1, s.boss.age / Math.max(1, s.boss.duration));
      panel(ctx, 813, 35, 294, 66);
      diamond(ctx, 840, 65, 10 + Math.sin(t * 12) * 2, '#ff9a72');
      label(ctx, `预警 · ${ATTACKS[s.boss.action] || '攻击'}`, 864, 60, 19, '#ffd1a5');
      bar(ctx, 863, 79, 220, 7, progress, '#f08c65', '#ffe3a0');
    }
    if (s.gate.open > 0) {
      panel(ctx, 42, 146, 180, 38);
      label(ctx, `弱点暴露 · ${Math.ceil(s.gate.open / 60)} 秒`, 132, 165, 17, MINT, 'center');
    }
  }

  root.AWHud = { drawWarning, drawMarkers, drawHud, label, polygon };
})(globalThis);
