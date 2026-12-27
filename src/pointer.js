(function (root) {
  'use strict';

  const ANCHORS = {
    left: { x: 953, y: 850 }, right: { x: 1198, y: 850 },
    weak: { x: 1160, y: 850 }, body: { x: 1270, y: 850 }, gate: { x: 700, y: 850 },
  };
  const SPEED = 7;
  const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

  function ellipse(x, y, cx, cy, rx, ry) {
    return ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1;
  }

  // Ground markers have small hit areas. The remaining floor stays walkable.
  function hitTest(x, y, s) {
    if (x < 0 || x > 1920 || y < 0 || y > 1080) return null;
    if (ellipse(x, y, 700, 818, 22, 20)) return 'gate';
    const marks = ['left', 'right', ...(s.gate.open ? ['weak'] : [])]
      .filter(kind => kind === 'weak' || s.boss[kind])
      .filter(kind => ellipse(x, y, ANCHORS[kind].x, 850, 35, 11))
      .sort((a, b) => Math.abs(ANCHORS[a].x - x) - Math.abs(ANCHORS[b].x - x));
    if (marks.length) return marks[0];
    if (y >= 800) return 'ground';
    if (x >= 560 && x <= 700 && y >= 470 && y <= 735) return 'gate';
    if (s.boss.left && ellipse(x, y, 953, 650, 72, 70)) return 'left';
    if (s.boss.right && ellipse(x, y, 1198, 760, 70, 45)) return 'right';
    if (s.gate.open && ellipse(x, y, 1160, 620, 65, 65)) return 'weak';
    if (ellipse(x, y, 1300, 570, 300, 230) ||
        ellipse(x, y, 1110, 445, 175, 190) ||
        ellipse(x, y, 1210, 310, 125, 185) ||
        ellipse(x, y, 1490, 330, 170, 210)) return 'body';
    return 'ground';
  }

  function groundPoint(x, y) {
    return { x: clamp(x, 90, 1810), y: clamp(y, 780, 915) };
  }

  function toward(player, point) {
    const dx = point.x - player.x;
    const dy = point.y - player.y;
    const scale = Math.max(SPEED, Math.hypot(dx, dy));
    return { x: dx / scale, y: dy / scale, moveOnly: true };
  }

  function keyboardActive(k) {
    return k.x || k.y || k.attack || k.dodge || k.interact || k.restart;
  }

  class Controller {
    constructor() { this.clear(); }

    clear() {
      this.cursor = null;
      this.mode = null;
      this.preferred = null;
      this.point = null;
      this.leftHeld = false;
      this.rightHeld = false;
      this.dodgePoint = null;
      this.sentAttack = false;
      this.startedAttack = false;
    }

    down(button, x, y, shift, s) {
      this.cursor = { x, y };
      if (button === 2) {
        this.rightHeld = true;
        this.dodgePoint = { x, y };
        return;
      }
      if (button !== 0) return;
      const kind = hitTest(x, y, s);
      if (!kind) return;
      this.leftHeld = true;
      this.sentAttack = false;
      this.startedAttack = false;
      this.preferred = null;
      if (shift) {
        this.mode = 'stand';
        this.preferred = kind === 'ground' || kind === 'gate' ? null : kind;
        this.point = groundPoint(x, y);
      } else if (kind === 'ground') {
        this.mode = 'ground';
        this.point = groundPoint(x, y);
      } else if (kind === 'gate') {
        this.mode = 'gate';
        this.point = ANCHORS.gate;
      } else {
        this.mode = 'boss';
        this.preferred = kind;
      }
    }

    move(x, y, s) {
      this.cursor = x < 0 || y < 0 || x > 1920 || y > 1080 ? null : { x, y };
      if (!this.cursor || !this.leftHeld) return;
      if (this.mode === 'ground' || this.mode === 'stand' && !this.preferred) {
        this.point = groundPoint(x, y);
      }
    }

    up(button) {
      if (button === 0) {
        this.leftHeld = false;
        if (this.startedAttack) this.mode = null;
      }
      if (button === 2) this.rightHeld = false;
    }

    // Resolve a body click to the nearest intact cuff, then the body.
    bossTarget(s) {
      if (this.preferred === 'weak' && s.gate.open) return 'weak';
      if ((this.preferred === 'left' || this.preferred === 'right') && s.boss[this.preferred]) {
        return this.preferred;
      }
      const cuffs = ['left', 'right'].filter(side => s.boss[side]);
      cuffs.sort((a, b) => Math.abs(ANCHORS[a].x - s.player.x) - Math.abs(ANCHORS[b].x - s.player.x));
      return cuffs[0] || (s.gate.open ? 'weak' : 'body');
    }

    view(s) {
      const hover = this.cursor ? hitTest(this.cursor.x, this.cursor.y, s) : null;
      const command = this.mode === 'boss' ? this.bossTarget(s)
        : this.mode === 'stand' ? (this.preferred || 'ground') : this.mode;
      const point = this.mode === 'boss' ? ANCHORS[command]
        : this.mode === 'stand' && this.preferred ? ANCHORS[this.preferred] : this.point;
      return { hover, command, point: command && point ? { ...point } : null, held: this.leftHeld || this.rightHeld };
    }

    read(s, keyboard = {}) {
      keyboard = { x: 0, y: 0, attack: false, dodge: false, interact: false, restart: false, ...keyboard };
      if (keyboardActive(keyboard)) {
        this.clear();
        return keyboard;
      }
      if (s.status === 'won' || s.status === 'lost') {
        this.clear();
        return keyboard;
      }
      if (this.dodgePoint) {
        const point = this.dodgePoint;
        this.dodgePoint = null;
        const dx = point.x - s.player.x;
        const dy = clamp(point.y, 780, 915) - s.player.y;
        return { ...keyboard, dodge: true, dodgeX: dx, dodgeY: dy, moveOnly: true };
      }
      if (!this.mode) return keyboard;
      if (this.sentAttack && s.events.some(event => event.type === 'attack')) {
        this.sentAttack = false;
        this.startedAttack = true;
        if (!this.leftHeld) {
          this.mode = null;
          return keyboard;
        }
      }
      if (this.mode === 'ground') {
        const distance = Math.hypot(this.point.x - s.player.x, this.point.y - s.player.y);
        if (distance < 1) {
          if (!this.leftHeld) this.mode = null;
          return { ...keyboard, moveOnly: true };
        }
        return { ...keyboard, ...toward(s.player, this.point) };
      }
      if (this.mode === 'gate') {
        if (s.gate.near) {
          this.mode = null;
          return { ...keyboard, interact: !s.gate.cooldown, moveOnly: true };
        }
        return { ...keyboard, ...toward(s.player, ANCHORS.gate) };
      }
      const target = this.mode === 'boss' ? this.bossTarget(s) : this.preferred;
      const point = target ? ANCHORS[target] : this.point;
      if (this.mode !== 'stand') {
        const radius = target === 'weak' ? 35 : target === 'body' ? 40 : 25;
        const dx = point.x - s.player.x;
        if (Math.abs(dx) > 145 + radius - 12 || Math.abs(point.y - s.player.y) > 35) {
          const stop = {
            x: Math.abs(dx) > 145 + radius - 12
              ? point.x - Math.sign(dx) * (145 + radius - 12) : s.player.x,
            y: Math.abs(point.y - s.player.y) > 35 ? point.y : s.player.y,
          };
          return { ...keyboard, ...toward(s.player, stop) };
        }
      }
      const x = Math.sign(point.x - s.player.x) || s.player.facing;
      this.sentAttack = true;
      return { ...keyboard, x, attack: true, stationary: this.mode === 'stand', ...(target ? { target } : {}) };
    }
  }

  const api = { Controller };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.AWPointer = api;
})(globalThis);
