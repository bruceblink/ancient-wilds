(function (root) {
  'use strict';

  const COLORS = {
    attack: ['#fff6c3', '#8af1d3'], dodge: ['#a8f9d5', '#82b7ec'],
    hit: ['#fff1af', '#f8b477'], cuff: ['#ffe5a2', '#ef9a55'],
    break: ['#ffe6a8', '#efac61'], hurt: ['#ffb09d', '#e96372'],
    gate: ['#9cf4dc', '#73c8e7'], phase: ['#e4b5f0', '#ffcc94'],
    win: ['#aff8d7', '#ffdb98'], lose: ['#f49a85', '#d66674'], heal: ['#acffd0', '#66cba1'],
  };
  const LIFE = { attack: .42, dodge: .45, hit: .55, cuff: .6, break: 1.1,
    hurt: .65, gate: 1, phase: 1.1, win: 1.5, lose: .8, heal: .8 };

  function effectPosition(event, player) {
    if (['cuff', 'break', 'hit'].includes(event.type)) return { x: event.x, y: player.y - 68 };
    if (['hurt', 'heal'].includes(event.type)) return { x: event.x, y: event.y - 68 };
    return { x: event.x, y: event.y };
  }

  // Effects use simulation events and never change combat state.
  class Effects {
    constructor() {
      this.items = [];
      this.shake = 0;
      this.shakeTime = 0;
      this.attackHit = false;
    }

    add(events, snapshot) {
      for (const event of events) {
        const life = LIFE[event.type];
        if (!life) continue;
        if (event.type === 'attack') this.attackHit = false;
        if (['hit', 'cuff'].includes(event.type)) this.attackHit = true;
        const shake = { hit: 3, cuff: 3, hurt: 4, break: 7 }[event.type];
        if (shake) {
          this.shake = shake;
          this.shakeTime = event.type === 'break' ? .15 : .085;
        }
        this.items.push({ ...event, ...effectPosition(event, snapshot.player), life, age: 0,
          facing: snapshot.player.facing, seed: snapshot.ticks + event.x });
      }
    }

    advance(dt) {
      this.shakeTime = Math.max(0, this.shakeTime - dt);
      this.items = this.items.filter(item => {
        item.age += dt;
        return item.age < item.life;
      });
    }

    clear() {
      this.items = [];
      this.shakeTime = 0;
      this.attackHit = false;
    }

    offset(reducedMotion) {
      if (reducedMotion || !this.shakeTime) return [0, 0];
      const strength = this.shake * Math.min(1, this.shakeTime / .06);
      return [Math.sin(this.shakeTime * 340) * strength, Math.cos(this.shakeTime * 290) * strength * .6];
    }

    draw(ctx) {
      for (const item of this.items) {
        if (item.type === 'attack') continue;
        const p = item.age / item.life;
        const colors = item.kind === 'weak' ? ['#caffd9', '#65e4bc'] : COLORS[item.type];
        ctx.save();
        ctx.globalAlpha = Math.min(1, (1 - p) * 2);
        if (item.type === 'dodge') drawRing(ctx, item.x, item.y, p, colors[0], 65);
        else if (item.type === 'gate') drawRing(ctx, item.x, item.y, p, colors[0], 90);
        else {
          const radius = item.type === 'break' ? 95 : item.type === 'phase' ? 90 : 42;
          drawRing(ctx, item.x, item.y, p, colors[0], radius);
          drawSparks(ctx, item, p, colors, radius);
          if (['hit', 'cuff', 'break', 'hurt'].includes(item.type)) drawImpact(ctx, item, p, colors);
          if (item.value > 0 && ['hit', 'cuff', 'hurt', 'heal'].includes(item.type)) {
            ctx.font = '700 29px system-ui, sans-serif';
            ctx.textAlign = 'center';
            ctx.lineWidth = 5;
            ctx.strokeStyle = '#35263d';
            ctx.fillStyle = colors[0];
            const text = item.type === 'hurt' ? `−${item.value}`
              : item.type === 'heal' ? `+${item.value} HP`
              : item.kind === 'weak' ? `弱点 ${item.value}` : String(item.value);
            ctx.strokeText(text, item.x, item.y - 28 - p * 55);
            ctx.fillText(text, item.x, item.y - 28 - p * 55);
          }
        }
        ctx.restore();
      }
    }
  }

  function thrustLength(age) {
    if (age < 7 || age > 21) return 0;
    if (age < 9) return 55 + (age - 7) * 27.5;
    if (age < 12) return 110;
    if (age < 15) return 170;
    return 170 - (age - 14) * 19;
  }

  // The blade follows the two active ranges of the attack.
  function drawThrust(ctx, player, hit) {
    const tip = thrustLength(player.age);
    if (player.action !== 'attack' || !tip) return;
    const age = player.age;
    const strength = age < 9 ? (age - 6) / 3 : age <= 14 ? 1 : (22 - age) / 8;
    ctx.save();
    ctx.translate(player.x, player.y - 68);
    ctx.scale(player.facing, 1);
    ctx.globalAlpha = Math.max(0, Math.min(1, strength)) * (age > 14 && !hit ? .45 : 1);
    const glow = ctx.createLinearGradient(30, 0, tip, 0);
    glow.addColorStop(0, '#83e5c800');
    glow.addColorStop(.55, '#81e6ceaa');
    glow.addColorStop(.88, '#fff5c5');
    glow.addColorStop(1, '#ffffff');
    ctx.fillStyle = glow;
    ctx.shadowColor = '#9affdf';
    ctx.shadowBlur = 13;
    ctx.beginPath();
    ctx.moveTo(25, -2);
    ctx.lineTo(tip - 26, -13);
    ctx.lineTo(tip, 0);
    ctx.lineTo(tip - 26, 11);
    ctx.lineTo(25, 2);
    ctx.closePath();
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#fffbdc';
    ctx.beginPath();
    ctx.moveTo(48, 0);
    ctx.lineTo(tip - 24, -3);
    ctx.lineTo(tip, 0);
    ctx.lineTo(tip - 24, 3);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#d9ffe5';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(45, -18);
    ctx.lineTo(Math.max(46, tip - 20), -18);
    ctx.moveTo(55, 16);
    ctx.lineTo(Math.max(56, tip - 35), 16);
    ctx.stroke();
    ctx.restore();
  }

  function drawImpact(ctx, item, p, colors) {
    const r = (item.type === 'break' ? 38 : 21) * (1 - p);
    ctx.save();
    ctx.translate(item.x, item.y);
    ctx.fillStyle = colors[0];
    ctx.beginPath();
    for (let i = 0; i < 12; i++) {
      const a = i * Math.PI / 6;
      const length = i % 2 ? r * .25 : r * (i % 4 ? .75 : 1);
      const x = Math.cos(a) * length * 1.35, y = Math.sin(a) * length;
      if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y);
    }
    ctx.closePath();
    ctx.fill();
    ctx.restore();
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
    const motion = root.matchMedia('(prefers-reduced-motion: reduce)');
    return {
      events: (events, snapshot) => effects.add(events, snapshot),
      advance: dt => effects.advance(dt),
      reset: () => effects.clear(),
      render(snapshot, time) {
        ctx.clearRect(0, 0, 1920, 1080);
        const [dx, dy] = effects.offset(motion.matches);
        ctx.save();
        if (dx || dy) {
          ctx.translate(960 + dx, 540 + dy);
          ctx.scale(1.012, 1.012);
          ctx.translate(-960, -540);
        }
        garden.draw(ctx, snapshot, time);
        if (snapshot.status === 'fight') root.AWHud.drawWarning(ctx, snapshot.boss, time);
        root.AWHud.drawMarkers(ctx, snapshot, time);
        root.AWHud.drawAimGuide(ctx, snapshot);
        drawThrust(ctx, snapshot.player, effects.attackHit);
        garden.foreground(ctx, snapshot, time);
        effects.draw(ctx);
        ctx.restore();
        root.AWHud.drawHud(ctx, snapshot, time);
      },
    };
  }

  const api = { createRenderer, thrustLength };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.AWRender = api;
})(globalThis);
