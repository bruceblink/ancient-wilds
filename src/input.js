(function (root) {
  'use strict';

  const KEYS = new Set([
    'KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowLeft', 'ArrowDown', 'ArrowRight',
    'KeyJ', 'KeyK', 'KeyE', 'KeyR',
  ]);
  const EDGES = { KeyK: 'dodge', KeyE: 'interact', KeyR: 'restart' };

  // Read consumes action edges once per simulation step. Held keys survive until release.
  class GameInput {
    constructor() {
      this.held = new Set();
      this.edges = new Set();
      this.attackTap = false;
    }

    press(code) {
      if (!KEYS.has(code)) return false;
      if (code === 'KeyJ' && !this.held.has(code)) this.attackTap = true;
      if (!this.held.has(code) && EDGES[code]) this.edges.add(EDGES[code]);
      this.held.add(code);
      return true;
    }

    release(code) {
      this.held.delete(code);
    }

    clear() {
      this.held.clear();
      this.edges.clear();
      this.attackTap = false;
    }

    read() {
      const has = (...codes) => Number(codes.some(code => this.held.has(code)));
      const result = {
        x: has('KeyD', 'ArrowRight') - has('KeyA', 'ArrowLeft'),
        y: has('KeyS', 'ArrowDown') - has('KeyW', 'ArrowUp'),
        attack: Boolean(has('KeyJ') || this.attackTap),
        dodge: this.edges.has('dodge'),
        interact: this.edges.has('interact'),
        restart: this.edges.has('restart'),
      };
      this.edges.clear();
      this.attackTap = false;
      return result;
    }
  }

  const api = { GameInput, KEYS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.AWInput = api;
})(globalThis);
