(function (root) {
  'use strict';

  const WIDTH = 1920;
  const HEIGHT = 1080;

  function loadImage(url) {
    return new Promise((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error('资源加载失败：' + url));
      image.src = url;
    });
  }

  // Limit concurrent decoding while retaining every approved pose for play.
  async function loadImages(urls) {
    const images = new Map();
    let next = 0;
    async function worker() {
      while (next < urls.length) {
        const url = urls[next++];
        images.set(url, await loadImage(url));
      }
    }
    await Promise.all(Array.from({ length: 12 }, worker));
    return images;
  }

  function shadow(ctx, x, y, width, height) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(width, height);
    const shade = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
    shade.addColorStop(0, 'rgba(51, 30, 49, .58)');
    shade.addColorStop(.62, 'rgba(65, 36, 50, .27)');
    shade.addColorStop(1, 'rgba(65, 36, 50, 0)');
    ctx.fillStyle = shade;
    ctx.fillRect(-1, -1, 2, 2);
    ctx.restore();
  }

  function water(ctx, t) {
    ctx.save();
    for (let i = 0; i < 13; i++) {
      const p = (t * (0.58 + (i % 3) * .04) + i * .137) % 1;
      const x = 611 + (i * 17 % 45) + Math.sin(p * 6.28 + i) * 1.2;
      const y = 559 + p * 144;
      ctx.globalAlpha = Math.sin(p * Math.PI) * .55;
      ctx.fillStyle = i % 3 ? '#a3f5dc' : '#fff0ae';
      ctx.beginPath();
      ctx.ellipse(x, y, 1.3, 3 + p * 6, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    for (let i = 0; i < 3; i++) {
      const p = (t * .48 + i / 3) % 1;
      ctx.globalAlpha = (1 - p) * .38;
      ctx.strokeStyle = '#b6f7d7';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(632, 711, 10 + p * 63, 2 + p * 8, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }

  function atmosphere(ctx, t) {
    ctx.save();
    const glow = ctx.createRadialGradient(230, 275, 10, 230, 275, 980);
    glow.addColorStop(0, 'rgba(255, 210, 119, .13)');
    glow.addColorStop(1, 'rgba(255, 210, 119, 0)');
    ctx.globalAlpha = .8 + .2 * Math.sin(t * .7);
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    for (let i = 0; i < 36; i++) {
      const x = ((i * 137 + t * (5 + i % 5)) % 1960) - 20;
      const y = 260 + (i * 71 % 490) + Math.sin(t * .8 + i) * 12;
      ctx.globalAlpha = (.18 + .15 * Math.sin(t * 1.5 + i)) * (i % 3 ? 1 : .65);
      ctx.fillStyle = i % 3 ? '#ffe8a7' : '#a3f6dc';
      ctx.beginPath();
      ctx.arc(x, y, 1 + i % 3 * .35, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  function drawHero(ctx, state, images, media, motion) {
    const p = state.player;
    const pose = motion.select(p.action, state.status === 'lost' ? state.endAge : p.age, state.ticks);
    const action = pose.action === 'down' ? 'defeat' : pose.action;
    const clip = media['cen.' + action] || media['cen.idle'];
    const scale = 1 + (p.y - 850) / 1500;
    shadow(ctx, p.x, p.y + 2, 52 * scale, 12 * scale);
    AWActors.drawActor(ctx, clip, images, pose.tick, p.x, p.y, scale, p.facing);
  }

  function drawBoss(ctx, state, images, media, impact, t) {
    const b = state.boss;
    let key = AWActors.bossClip(b);
    let tick = b.stage === 'idle' ? state.ticks : b.age;
    let breakPose = false;
    if (b.action === 'struggle' && b.breakSide && b.breakAge < 48 && (b.left === 0) !== (b.right === 0)) {
      key = (b.breakSide === 'left' ? 'mingfan-left-broken' : 'mingfan-right-broken') + '.break';
      tick = b.breakAge;
      breakPose = true;
    }
    let x = b.x;
    let y = b.y;
    let scale = 1 + (b.y - 850) / 3000;
    const facing = 1;
    if (state.status === 'won') {
      key = 'mingfan.release';
      tick = state.endAge;
      const flight = Math.max(0, state.endAge - 65) / 110;
      x -= 1800 * flight * flight;
      y -= 460 * Math.min(1.4, flight);
      scale *= Math.max(.24, 1 - .52 * flight);
    }
    const clip = media[key] || media['mingfan-both-broken.idle'];
    const feedback = impact ? AWFeedback.impactAt(t - impact.at, impact.breaking) : null;
    if (feedback) x += feedback.offset * impact.direction;
    if (state.status !== 'won' && clip && !clip.loop && !breakPose && b.action !== 'break') {
      tick = AWActors.stageTick(clip, b);
    }
    if (state.status !== 'won' || state.endAge < 175) {
      shadow(ctx, x, b.y + 3, 378 * scale, 32 * scale);
      if (state.status !== 'won' && b.stage === 'idle') {
        shadow(ctx, x - 72 * scale, b.y - 4, 86 * scale, 13 * scale);
        shadow(ctx, x + 138 * scale, b.y - 20, 63 * scale, 11 * scale);
      }
      ctx.save();
      if (feedback && feedback.flash > 0) ctx.filter = 'brightness(' + (1 + feedback.flash) + ')';
      AWActors.drawActor(ctx, clip, images, tick, x, y, scale, facing);
      ctx.restore();
    }
  }

  async function load() {
    const media = root.AWMedia;
    const layers = ['../assets/runtime/garden/background.webp', '../assets/runtime/garden/foliage.webp'];
    const poses = Object.values(media).flatMap(clip => clip.frames.filter(Boolean).map(frame => frame.url));
    const images = await loadImages([...new Set([...layers, ...poses])]);
    const background = images.get(layers[0]);
    const foliage = images.get(layers[1]);
    const motion = new AWFeedback.RunTransition();
    let lastTick = -1, impact = null;
    return {
      draw(ctx, state, t) {
        if (state.ticks < lastTick) { impact = null; motion.reset(); }
        if (state.ticks !== lastTick) {
          const event = state.events.find(e => ['break', 'cuff', 'hit'].includes(e.type));
          if (event) impact = { at: t, breaking: event.type === 'break', direction: state.player.facing };
          lastTick = state.ticks;
        }
        if (impact && t - impact.at >= (impact.breaking ? .22 : .15)) impact = null;
        ctx.drawImage(background, 0, 0, WIDTH, HEIGHT);
        water(ctx, t);
        atmosphere(ctx, t);
        drawBoss(ctx, state, images, media, impact, t);
        drawHero(ctx, state, images, media, motion);
      },
      foreground(ctx, state, t) {
        ctx.drawImage(foliage, -115 + Math.sin(t * .45) * 2, -65, 2150, 1210);
      },
    };
  }

  root.AWGarden = { load };
})(globalThis);
