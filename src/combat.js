(function (root) {
  'use strict';

  const TARGETS = {
    left: { x: 953, y: 850 },
    right: { x: 1198, y: 850 },
    weak: { x: 1160, y: 850 },
  };
  const MOVEMENT = 420 / 60;
  const DODGE_SPEED = 780 / 60;
  const ATTACK_TICKS = 27;
  const DODGE_TICKS = 27;
  const ATTACK_START = 9;
  const ATTACK_END = 15;
  const REACH = 170;
  const DEPTH = 48;
  const MOVES = {
    sweep: { warn: 42, hit: 9, recover: 33, damage: 22, cuff: 'left' },
    slam: { warn: 57, hit: 7, recover: 39, damage: 28, cuff: 'right' },
    gust: { warn: 75, hit: 18, recover: 42, damage: 18 },
    struggle: { warn: 24, hit: 0, recover: 24, damage: 0 },
  };

  function initialState() {
    return {
      ticks: 0,
      status: 'explore',
      player: { x: 300, y: 850, hp: 100, facing: 1, action: 'idle', age: 0 },
      boss: {
        x: 1270, y: 850, hp: 240, left: 60, right: 60, phase: 1,
        action: 'idle', stage: 'idle', age: 0, duration: 0, zone: null, breakSide: null, breakAge: 0,
      },
      gate: { x: 700, y: 850, open: 0, cooldown: 0, near: false },
      events: [], endAge: 0, introSafe: 0,
      previous: { dodge: false, interact: false, restart: false, attack: false, x: 0, y: 0 },
      attackHit: false, dodgeDirection: 1, dodgeY: 0, dodgeVector: null,
      dodgeBuffered: false, bossHit: false, moveIndex: 0,
      attackCooldown: 0, attackBuffered: false, attackTarget: null,
    };
  }

  // Choose the full reach target first, so a nearby body cannot steal a later thrust.
  function findAim(player, boss, gate, preferred = null) {
    const candidates = ['left', 'right'].filter(side => boss[side] > 0)
      .map(side => ({ kind: side, ...TARGETS[side], radius: 25 }));
    if (gate.open) candidates.push({ kind: 'weak', ...TARGETS.weak, radius: 35 });
    const bodyX = Math.max(1060, Math.min(1500, player.x + player.facing * 125));
    const body = { kind: 'body', x: bodyX, y: 850, radius: 40 };
    const distance = target => (target.x - player.x) * player.facing;
    const inReach = target => distance(target) >= -target.radius &&
      distance(target) <= REACH - 25 + target.radius && Math.abs(target.y - player.y) <= DEPTH;
    const cuffs = candidates.filter(target => target.kind !== 'weak' && inReach(target))
      .sort((a, b) => Math.abs(a.x - player.x) - Math.abs(b.x - player.x));
    const weak = candidates.find(target => target.kind === 'weak' && inReach(target));
    const available = [...cuffs, ...(weak ? [weak] : []), ...(inReach(body) ? [body] : [])];
    const chosen = preferred ? available.find(target => target.kind === preferred) : available[0];
    const nearest = [...candidates, body]
      .sort((a, b) => Math.abs(a.x - player.x) - Math.abs(b.x - player.x))[0];
    const point = chosen || nearest;
    return { kind: chosen ? chosen.kind : null, x: point.x, y: point.y, reach: REACH, depth: DEPTH };
  }

  function createGame() {
    let state = initialState();

    function emit(type, x, y, value = 0, kind) {
      state.events.push({ type, x, y, value, ...(kind ? { kind } : {}) });
    }

    function setBossMove(action) {
      const boss = state.boss;
      boss.action = action;
      boss.stage = 'warn';
      boss.age = 0;
      boss.duration = MOVES[action].warn;
      state.bossHit = false;
      const player = state.player;
      // Lock one depth band at warning time. The opposite side remains walkable.
      const band = player.y < 847 ? { y: 780, h: 75 } : { y: 840, h: 75 };
      if (action === 'sweep') {
        boss.zone = player.x < boss.x
          ? { x: 740, y: band.y, w: 570, h: band.h }
          : { x: 1230, y: band.y, w: 570, h: band.h };
      } else if (action === 'slam') {
        boss.zone = { x: Math.max(90, Math.min(1610, player.x - 100)), y: Math.max(780, Math.min(825, player.y - 48)), w: 200, h: 90 };
      } else if (action === 'gust') {
        boss.zone = { x: 550, y: band.y, w: 1250, h: band.h };
      } else {
        boss.zone = null;
      }
    }

    function chooseMove() {
      const boss = state.boss;
      const sequence = boss.phase === 1 ? ['sweep', 'slam'] : ['gust', 'sweep', 'slam'];
      let action = sequence[state.moveIndex % sequence.length];
      state.moveIndex += 1;
      if ((action === 'sweep' && boss.left === 0) || (action === 'slam' && boss.right === 0)) {
        action = 'struggle';
      }
      setBossMove(action);
    }

    function updatePlayer(input) {
      const player = state.player;
      if (state.attackCooldown > 0) state.attackCooldown -= 1;
      const pressed = input.attack && !state.previous.attack;
      if (pressed && state.attackCooldown > 0 && state.attackCooldown <= 6) state.attackBuffered = true;
      if (player.action === 'dodge' && player.age >= DODGE_TICKS ||
          player.action === 'attack' && player.age >= ATTACK_TICKS ||
          player.action === 'hurt' && player.age >= 18) {
        player.action = 'idle';
        player.age = 0;
      }
      const x = Math.max(-1, Math.min(1, input.x || 0));
      const y = Math.max(-1, Math.min(1, input.y || 0));
      const moving = Boolean(x || y);
      if (input.moveOnly) {
        state.attackBuffered = false;
        if (player.action === 'attack') {
          player.action = 'idle';
          player.age = 0;
          state.attackTarget = null;
        }
      }
      const cuffAhead = x && ['left', 'right'].some(side => state.boss[side] > 0 &&
        (TARGETS[side].x - player.x) * Math.sign(x) > 0);
      const aim = findAim({ ...player, facing: x ? Math.sign(x) : player.facing },
        state.boss, state.gate, input.target);
      const advancing = !input.stationary && moving && input.attack && !pressed &&
        (!aim.kind || aim.kind === 'body' && cuffAhead);
      if (player.action === 'attack' && player.age >= ATTACK_END && moving && !input.stationary &&
          (!input.attack || !state.attackHit || cuffAhead && aim.kind === 'body')) {
        player.action = 'run';
        player.age = 0;
      }
      if (input.dodge && !state.previous.dodge && player.action !== 'hurt') {
        state.dodgeBuffered = true;
        state.dodgeVector = input.dodgeX || input.dodgeY ? { x: input.dodgeX || 0, y: input.dodgeY || 0 } : null;
      }
      const canDodge = player.action === 'idle' || player.action === 'run' ||
        player.action === 'attack' && player.age >= ATTACK_END;
      if (state.dodgeBuffered && canDodge) {
        if (x) player.facing = x > 0 ? 1 : -1;
        player.action = 'dodge';
        player.age = 0;
        const vector = state.dodgeVector;
        const length = vector ? Math.hypot(vector.x, vector.y) : 0;
        state.dodgeDirection = length ? vector.x / length : player.facing;
        state.dodgeY = length ? vector.y / length : 0;
        if (state.dodgeDirection) player.facing = Math.sign(state.dodgeDirection);
        state.dodgeBuffered = false;
        emit('dodge', player.x, player.y);
      }
      if (player.action === 'idle' || player.action === 'run') {
        if (x) player.facing = x > 0 ? 1 : -1;
        if (!input.moveOnly && !state.attackCooldown && (state.attackBuffered || input.attack && !advancing)) {
          player.action = 'attack';
          player.age = 0;
          state.attackHit = false;
          state.attackCooldown = ATTACK_TICKS;
          state.attackBuffered = false;
          state.attackTarget = input.target || null;
          emit('attack', player.x, player.y);
        } else {
          const action = moving && !input.stationary ? 'run' : 'idle';
          if (player.action !== action) player.age = 0;
          player.action = action;
        }
      }
      if (player.action === 'dodge') {
        player.x += state.dodgeDirection * DODGE_SPEED;
        player.y += state.dodgeY * DODGE_SPEED;
      } else if (player.action === 'run') {
        const scale = 1 / Math.max(1, Math.hypot(x, y));
        player.x += x * MOVEMENT * scale;
        player.y += y * MOVEMENT * scale;
      }
      player.x = Math.max(90, Math.min(1810, player.x));
      player.y = Math.max(780, Math.min(915, player.y));
    }

    function playerAttack() {
      const player = state.player;
      if (state.status !== 'fight' || player.action !== 'attack' || state.attackHit ||
          player.age < ATTACK_START || player.age >= ATTACK_END) return;
      const boss = state.boss;
      const aim = findAim(player, boss, state.gate, state.attackTarget);
      if (!aim.kind) return;
      const radius = aim.kind === 'weak' ? 35 : aim.kind === 'body' ? 40 : 25;
      const reach = player.age < ATTACK_START + 3 ? 105 : 145;
      if ((aim.x - player.x) * player.facing > reach + radius) return;
      if (aim.kind === 'left' || aim.kind === 'right') {
        const side = aim.kind;
        boss[side] = Math.max(0, boss[side] - 15);
        emit('cuff', aim.x, aim.y, 15, side);
        if (boss[side] === 0) {
          boss.breakSide = side;
          boss.breakAge = 0;
          emit('break', aim.x, aim.y);
          const heal = Math.min(20, 100 - player.hp);
          if (heal > 0) {
            player.hp += heal;
            emit('heal', player.x, player.y, heal);
          }
          if (MOVES[boss.action]?.cuff === side) setBossMove('struggle');
        }
      } else {
        const damage = aim.kind === 'weak' ? 24 : 6;
        const floor = boss.left || boss.right ? 1 : 0;
        const before = boss.hp;
        boss.hp = Math.max(floor, boss.hp - damage);
        emit('hit', aim.x, aim.y, before - boss.hp, aim.kind);
      }
      state.attackHit = true;
      if (boss.phase === 1 && boss.hp <= 120) {
        boss.phase = 2;
        emit('phase', boss.x, boss.y, 2);
      }
    }

    function updateBoss() {
      const boss = state.boss;
      if (boss.stage === 'idle') {
        chooseMove();
        return;
      }
      const move = MOVES[boss.action];
      const player = state.player;
      if (boss.stage === 'hit' && !state.bossHit && boss.zone) {
        const zone = boss.zone;
        const inside = player.x + 18 >= zone.x && player.x - 18 <= zone.x + zone.w &&
          player.y + 12 >= zone.y && player.y - 12 <= zone.y + zone.h;
        const invincible = player.action === 'dodge' && player.age >= 5 && player.age < 18;
        if (inside && !invincible && !state.introSafe) {
          player.hp = Math.max(0, player.hp - move.damage);
          player.action = player.hp ? 'hurt' : 'down';
          player.age = 0;
          state.dodgeBuffered = false;
          state.bossHit = true;
          emit('hurt', player.x, player.y, move.damage);
        }
      }
      boss.age += 1;
      if (boss.age < boss.duration) return;
      boss.age = 0;
      if (boss.stage === 'warn' && move.hit > 0) {
        boss.stage = 'hit';
        boss.duration = move.hit;
      } else if (boss.stage !== 'recover') {
        boss.stage = 'recover';
        boss.duration = Math.round(move.recover * (boss.phase === 2 ? 0.8 : 1));
        boss.zone = null;
      } else {
        chooseMove();
      }
    }

    function step(input = {}) {
      if (input.restart && !state.previous.restart) {
        state = initialState();
        state.previous.restart = true;
        return;
      }
      state.events = [];
      state.previous.restart = Boolean(input.restart);
      if (state.status === 'won' || state.status === 'lost') {
        state.endAge += 1;
        return;
      }
      state.ticks += 1;
      if (state.boss.breakSide) state.boss.breakAge += 1;
      if (state.gate.open > 0) state.gate.open -= 1;
      if (state.gate.cooldown > 0) state.gate.cooldown -= 1;
      updatePlayer(input);
      const player = state.player;
      const gate = state.gate;
      gate.near = Math.abs(player.x - gate.x) <= 75 && Math.abs(player.y - gate.y) <= 65;
      if (input.interact && !state.previous.interact && gate.near && !gate.cooldown) {
        gate.open = 240;
        gate.cooldown = 600;
        emit('gate', gate.x, gate.y);
      }
      if (state.status === 'explore' && player.x >= 550) {
        state.status = 'fight';
        state.introSafe = input.attack || input.dodge ? 0 : 60;
      } else if (state.introSafe > 0) {
        const previous = state.previous;
        const x = input.x || 0;
        const y = input.y || 0;
        const newMovement = (x || y) && (x !== previous.x || y !== previous.y);
        if (newMovement || input.attack && !previous.attack || input.dodge && !previous.dodge) {
          // Finish an attack already in its hit stage without surprise damage.
          if (state.boss.stage === 'hit') state.bossHit = true;
          state.introSafe = 0;
        } else {
          state.introSafe -= 1;
        }
      }
      playerAttack();
      if (state.status === 'fight') updateBoss();
      if (player.hp <= 0) {
        state.status = 'lost';
        emit('lose', player.x, player.y);
      } else if (state.status === 'fight' && state.boss.hp === 0 && !state.boss.left && !state.boss.right) {
        state.status = 'won';
        emit('win', state.boss.x, state.boss.y);
      }
      player.age += 1;
      state.previous.dodge = Boolean(input.dodge);
      state.previous.interact = Boolean(input.interact);
      state.previous.attack = Boolean(input.attack);
      state.previous.x = input.x || 0;
      state.previous.y = input.y || 0;
    }

    function snapshot() {
      const boss = state.boss;
      return {
        ticks: state.ticks, status: state.status, endAge: state.endAge, introSafe: state.introSafe,
        player: { ...state.player },
        boss: { ...boss, zone: boss.zone ? { ...boss.zone } : null },
        gate: { ...state.gate },
        aim: findAim(state.player, boss, state.gate),
        targets: { left: { ...TARGETS.left }, right: { ...TARGETS.right }, weak: { ...TARGETS.weak } },
        events: state.events.map(event => ({ ...event })),
      };
    }
    return { step, snapshot };
  }

  const api = { createGame };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.AWCombat = api;
})(globalThis);
