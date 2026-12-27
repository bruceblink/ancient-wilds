(function (root) {
  'use strict';

  function guideFor(s) {
    if (s.status === 'won') return { key: 'won', objective: '鸣帆已脱困，按 R 重新开始' };
    if (s.status === 'lost') return { key: 'lost', objective: '按 R 重新开始，观察斜纹后用 K 闪避' };
    const left = s.boss.left === 0;
    const right = s.boss.right === 0;
    if (s.gate.open && left && right) return {
      key: 'gate', title: '闸门已开启', text: '靠近绿色标记，按住 J 攻击弱点。',
      objective: '弱点已暴露，靠近绿色标记按住 J 攻击',
    };
    if (s.status === 'explore') return {
      key: 'explore', title: '穿岩庭 · 操作提示',
      text: '按 D 向右，靠近金色标记后按住 J。',
      objective: '按 D 或方向键向右，靠近金色标记后按住 J',
    };
    if (left && right) return {
      key: 'both-' + s.boss.phase, title: '双箍已破坏',
      text: s.boss.phase === 2 ? '看到翅风，松开 J，按 W 或 S 走出斜纹。'
        : '攻击躯干降低挣扎值，或按 E 开闸暴露弱点。',
      objective: '按住 J 攻击躯干，或回闸门按 E 暴露弱点',
    };
    if (s.boss.phase === 2 && !left && !right) return {
      key: 'phase2', title: '鸣帆进入第二阶段',
      text: '看到翅风，松开 J，按 W 或 S 走出斜纹。',
      objective: '看到翅风时松开 J，按 W 或 S 走出斜纹',
    };
    if (left || right) return {
      key: left ? 'left' : 'right', title: '根箍已破坏',
      text: '破箍最多恢复 20 点生命。靠近剩余金色标记按住 J。',
      objective: '破箍最多恢复 20 点生命，靠近剩余金色标记按住 J',
    };
    return {
      key: 'fight', title: '观察鸣帆',
      text: '按住 J 攻击金色标记，W / S 离开斜纹，K 闪避。',
      objective: '按住 J 攻击金色标记，W / S 避开斜纹，K 闪避',
    };
  }

  const POINTER_HINTS = {
    explore: ['左键点地移动，按住鸣帆追击。', '按住鸣帆追击 · 点地走位'],
    fight: ['按住鸣帆追击，点地走出斜纹。右键闪避。', '按住鸣帆追击 · 点地走位'],
    left: ['靠近剩余根箍，按住鸣帆继续攻击。破箍可恢复生命。', '按住鸣帆破坏剩余根箍'],
    right: ['靠近剩余根箍，按住鸣帆继续攻击。破箍可恢复生命。', '按住鸣帆破坏剩余根箍'],
    phase2: ['看到翅风斜纹，点地走出范围，或右键闪避。', '点地避开斜纹 · 右键闪避'],
    'phase2-tip': ['看到翅风斜纹，点地走出范围，或右键闪避。', '点地避开斜纹 · 右键闪避'],
    'both-1': ['按住鸣帆攻击躯干，或点击水滴开闸。', '按住鸣帆攻击躯干 · 点击水滴开闸'],
    'both-2': ['点地避开翅风，按住鸣帆攻击躯干。', '点地避开斜纹 · 按住鸣帆攻击'],
    gate: ['弱点已暴露，按住鸣帆即可攻击。', '按住鸣帆攻击弱点'],
    lost: ['观察斜纹，点地走位或右键闪避。', '点击重新开始再试一次'],
    won: ['鸣帆已离开。', '点击重新开始'],
  };

  function withPointer(hint, pointerMode) {
    if (!pointerMode || !POINTER_HINTS[hint.key]) return hint;
    const [text, objective] = POINTER_HINTS[hint.key];
    return { ...hint, text, objective };
  }

  class Guide {
    constructor() { this.reset(); }

    reset() {
      this.key = null;
      this.since = 0;
      this.phase = 1;
      this.phaseUntil = 0;
    }

    update(s, pointerMode = false) {
      let hint = guideFor(s);
      if (s.boss.phase === 2 && this.phase !== 2) {
        this.phase = 2;
        this.phaseUntil = s.ticks + 360;
      }
      if (s.status === 'fight' && s.ticks < this.phaseUntil && !s.gate.open) {
        hint = { ...hint, key: 'phase2-tip', title: '鸣帆进入第二阶段',
          text: '看到翅风，松开 J，按 W 或 S 走出斜纹。' };
      }
      if (hint.key !== this.key || s.ticks < this.since) {
        this.key = hint.key;
        this.since = s.ticks;
      }
      if (!hint.text) return null;
      if (hint.key !== 'explore' && s.ticks - this.since >= 420) return null;
      return withPointer(hint, pointerMode);
    }

    draw(ctx, s, pointerMode = false) {
      const hint = this.update(s, pointerMode);
      if (!hint) return;
      ctx.save();
      ctx.fillStyle = '#292337ed';
      ctx.fillRect(420, 20, 380, 112);
      ctx.strokeStyle = '#d3a67b';
      ctx.lineWidth = 2;
      ctx.strokeRect(420, 20, 380, 112);
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#ffdb9e';
      ctx.font = '600 21px system-ui, "PingFang SC", sans-serif';
      ctx.fillText(hint.title, 434, 39);
      ctx.fillStyle = '#fff1d9';
      ctx.font = '500 21px system-ui, "PingFang SC", sans-serif';
      let line = '', y = 72;
      for (const char of hint.text) {
        if (ctx.measureText(line + char).width > 350 && line) {
          ctx.fillText(line, 434, y);
          line = '';
          y += 27;
        }
        line += char;
      }
      ctx.fillText(line, 434, y);
      ctx.restore();
    }
  }

  const api = { guideFor, withPointer, Guide };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.AWGuide = api;
})(globalThis);
