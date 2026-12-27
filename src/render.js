(function (root) {
  'use strict';

  const COLORS = {
    attack: ['#fff6c3', '#8af1d3'], dodge: ['#a8f9d5', '#82b7ec'],
    hit: ['#fff1af', '#f8b477'], cuff: ['#ffe5a2', '#ef9a55'],
    break: ['#ffe6a8', '#efac61'], hurt: ['#ffb09d', '#e96372'],
    gate: ['#9cf4dc', '#73c8e7'], phase: ['#e4b5f0', '#ffcc94'],
    win: ['#aff8d7', '#ffdb98'], lose: ['#f49a85', '#d66674'],
  };
  const LIFE = { attack: .42, dodge: .45, hit: .55, cuff: .6, break: 1.1,
    hurt: .65, gate: 1, phase: 1.1, win: 1.5, lose: .8 };

  function effectPosition(event) {
    if (event.type === 'cuff' || event.type === 'break') {
      return { x: event.x, y: event.x < 1100 ? 650 : 760 };
    }
    if (event.type === 'hit') return { x: event.x, y: 620 };
    return { x: event.x, y: event.y };
  }

  // Effects use simulation events and never change combat state.
  class Effects {
    constructor() { this.items = []; }

    add(events, snapshot) {
      for (const event of events) {
        const life = LIFE[event.type];
        if (!life) continue;
        this.items.push({ ...event, ...effectPosition(event), life, age: 0,
          facing: snapshot.player.facing, seed: snapshot.ticks + event.x });
      }
    }

    advance(dt) {
      this.items = this.items.filter(item => {
        item.age += dt;
        return item.age < item.life;
      });
    }

    clear() { this.items = []; }

    draw(ctx) {
      for (const item of this.items) {
        const p = item.age / item.life;
        const colors = COLORS[item.type];
        ctx.save();
        ctx.globalAlpha = Math.min(1, (1 - p) * 2);
        if (item.type === 'attack') drawSwing(ctx, item, p, colors);
        else if (item.type === 'dodge') drawRing(ctx, item.x, item.y, p, colors[0], 65);
        else if (item.type === 'gate') drawRing(ctx, item.x, item.y, p, colors[0], 90);
        else {
          const radius = item.type === 'break' ? 100 : item.type === 'phase' ? 90 : 48;
          drawRing(ctx, item.x, item.y, p, colors[0], radius);
          drawSparks(ctx, item, p, colors, radius);
          if (item.value > 0 && ['hit', 'cuff', 'hurt'].includes(item.type)) {
            ctx.font = '700 29px system-ui, sans-serif';
            ctx.textAlign = 'center';
            ctx.lineWidth = 5;
            ctx.strokeStyle = '#35263d';
            ctx.fillStyle = colors[0];
            const text = item.type === 'hurt' ? `−${item.value}` : String(item.value);
            ctx.strokeText(text, item.x, item.y - 28 - p * 55);
            ctx.fillText(text, item.x, item.y - 28 - p * 55);
          }
        }
        ctx.restore();
      }
    }
  }

  function drawSwing(ctx, item, p, colors) {
    ctx.translate(item.x, item.y - 65);
    ctx.scale(item.facing, 1);
    const angle = -1.15 + p * 1.8;
    ctx.rotate(angle);
    ctx.beginPath();
    ctx.moveTo(24, -14);
    ctx.quadraticCurveTo(90, -65, 145, -22);
    ctx.quadraticCurveTo(100, -42, 32, 4);
    ctx.closePath();
    ctx.fillStyle = colors[1];
    ctx.fill();
    ctx.strokeStyle = colors[0];
    ctx.lineWidth = 3;
    ctx.stroke();
  }

  function drawRing(ctx, x, y, p, color, radius) {
    ctx.beginPath();
    ctx.ellipse(x, y, Math.max(2, radius * p), Math.max(1, radius * p * .38), 0, 0, Math.PI * 2);
    ctx.strokeStyle = color;
    ctx.lineWidth = 2 + (1 - p) * 4;
    ctx.stroke();
  }

  function drawSparks(ctx, item, p, colors, radius) {
    for (let i = 0; i < 12; i++) {
      const angle = i * 2.39996 + item.seed;
      const distance = radius * p * (.5 + (i % 5) * .17);
      const x = item.x + Math.cos(angle) * distance;
      const y = item.y + Math.sin(angle) * distance * .7 + p * p * 22;
      const size = (1 - p) * (3 + i % 4);
      ctx.fillStyle = colors[i % 2];
      ctx.beginPath();
      ctx.moveTo(x, y - size * 1.7);
      ctx.lineTo(x + size, y);
      ctx.lineTo(x, y + size * 1.7);
      ctx.lineTo(x - size, y);
      ctx.closePath();
      ctx.fill();
    }
  }

  function createRenderer(ctx, garden) {
    const effects = new Effects();
    return {
      events: (events, snapshot) => effects.add(events, snapshot),
      advance: dt => effects.advance(dt),
      reset: () => effects.clear(),
      render(snapshot, time) {
        ctx.clearRect(0, 0, 1920, 1080);
        garden.draw(ctx, snapshot, time);
        if (snapshot.status === 'fight') root.AWHud.drawWarning(ctx, snapshot.boss, time);
        root.AWHud.drawMarkers(ctx, snapshot, time);
        garden.foreground(ctx, snapshot, time);
        effects.draw(ctx);
        root.AWHud.drawHud(ctx, snapshot, time);
      },
    };
  }

  root.AWRender = { createRenderer };
})(globalThis);
