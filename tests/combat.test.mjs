import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

function newGame() {
  return require('../src/combat.js').createGame();
}

function advance(game, count, input = {}) {
  const events = [];
  for (let i = 0; i < count; i += 1) {
    game.step(input);
    events.push(...game.snapshot().events);
  }
  return events;
}

test('exploration, movement bounds, and gate cooldown use fixed ticks', () => {
  const game = newGame();
  assert.equal(game.snapshot().status, 'explore');
  advance(game, 57, { x: 1 });
  assert.equal(game.snapshot().status, 'fight');
  assert.equal(game.snapshot().gate.near, true);
  advance(game, 1, { interact: true });
  assert.equal(game.snapshot().gate.open, 240);
  assert.equal(game.snapshot().gate.cooldown, 600);
  advance(game, 1, { interact: true });
  assert.equal(game.snapshot().gate.open, 239);
  advance(game, 100, { y: -1 });
  assert.equal(game.snapshot().player.y, 780);
  advance(game, 200, { y: 1 });
  assert.equal(game.snapshot().player.y, 915);
});

test('one attack deals damage once and can break a cuff', () => {
  const game = newGame();
  advance(game, 86, { x: 1 });
  const before = game.snapshot().boss.left;
  const events = advance(game, 27, { attack: true });
  assert.equal(before - game.snapshot().boss.left, 15);
  assert.equal(events.filter(event => event.type === 'cuff').length, 1);
  const next = playToWin(game, 'left').events;
  assert.equal(game.snapshot().boss.left, 0);
  assert.ok(next.some(event => event.type === 'break'));
});

test('a dodge has a fixed duration and does not repeat while held', () => {
  const game = newGame();
  advance(game, 2, { dodge: true });
  assert.equal(game.snapshot().player.action, 'dodge');
  advance(game, 30, { dodge: true });
  assert.notEqual(game.snapshot().player.action, 'dodge');
});

// Drive the public input API. Move out of the marked depth band before attacking.
function playToWin(game, first) {
  const events = [];
  let interacting = false;
  for (let i = 0; i < 10000; i += 1) {
    const s = game.snapshot();
    const p = s.player;
    const b = s.boss;
    if (s.status === 'won' || s.status === 'lost') break;
    const second = first === 'left' ? 'right' : 'left';
    const side = b[first] ? first : b[second] ? second : null;
    const target = (side ? s.targets[side].x : 1160) - 85;
    const x = Math.abs(target - p.x) > 5 ? Math.sign(target - p.x) : 1;
    const z = b.zone;
    const danger = z && p.x + 18 >= z.x && p.x - 18 <= z.x + z.w;
    let y = danger ? (z.y < 800 ? (p.y < 875 ? 1 : 0) : (p.y > 820 ? -1 : 0)) : 0;
    if (!danger && Math.abs(p.y - 850) > 35) y = Math.sign(850 - p.y);
    const interact = s.gate.near && !s.gate.cooldown && !interacting;
    interacting = interact;
    game.step({ x, y, attack: Math.abs(target - p.x) <= 5 && !y, interact });
    events.push(...game.snapshot().events);
  }
  return { events };
}

for (const first of ['left', 'right']) test(`a fight can break ${first} first, win and restart`, () => {
  const game = newGame();
  const { events } = playToWin(game, first);
  const result = game.snapshot();
  assert.equal(result.boss.left, 0);
  assert.equal(result.boss.right, 0);
  assert.equal(result.status, 'won');
  assert.ok(events.some(event => event.type === 'phase'));
  const breaks = events.filter(event => event.type === 'break');
  assert.equal(breaks[0].x, result.targets[first].x);
  advance(game, 1, { restart: true });
  assert.equal(game.snapshot().status, 'explore');
  assert.equal(game.snapshot().player.hp, 100);
  assert.equal(game.snapshot().boss.left, 60);
  assert.equal(game.snapshot().gate.cooldown, 0);
});

test('dodge invulnerability starts at tick 5 and ends at tick 18', () => {
  function dodgeBeforeHit(remaining) {
    const game = newGame();
    advance(game, 60, { x: 1 });
    while (game.snapshot().boss.duration - game.snapshot().boss.age > remaining) game.step();
    game.step({ dodge: true });
    advance(game, 24);
    return game.snapshot().player.hp;
  }
  assert.equal(dodgeBeforeHit(5), 100);
  assert.equal(dodgeBeforeHit(18), 78);
});

test('dodge is buffered during attack while attack remains held', () => {
  const game = newGame();
  game.step({ attack: true });
  game.step({ attack: true, dodge: true });
  const events = advance(game, 16, { attack: true });
  assert.ok(events.some(event => event.type === 'dodge'));
  assert.equal(game.snapshot().player.action, 'dodge');
});

test('the open gate exposes a weak point worth four ordinary hits', () => {
  function firstCoreHit(openGate) {
    const game = newGame();
    advance(game, 57, { x: 1 });
    if (openGate) game.step({ interact: true });
    advance(game, 7, { x: 1, y: -1 });
    for (let i = 0; i < 100; i += 1) {
      const p = game.snapshot().player;
      const events = advance(game, 1, { x: p.x < 1025 ? 1 : 0, attack: p.x >= 1025 });
      const hit = events.find(event => event.type === 'hit');
      if (hit) return hit.value;
    }
    assert.fail('No core hit while in range');
  }
  assert.equal(firstCoreHit(false), 6);
  assert.equal(firstCoreHit(true), 24);
});

test('a broken cuff prevents its corresponding attack from returning', () => {
  const game = newGame();
  advance(game, 86, { x: 1 });
  for (let i = 0; i < 500 && game.snapshot().boss.left; i += 1) {
    game.step({ attack: true });
  }
  assert.equal(game.snapshot().boss.left, 0);
  for (let i = 0; i < 400; i += 1) {
    const state = game.snapshot();
    assert.notEqual(state.boss.action, 'sweep');
    game.step({ y: i % 120 < 60 ? -1 : 1 });
  }
});

test('a stationary player can lose, and restart clears the fight', () => {
  const game = newGame();
  advance(game, 80, { x: 1 });
  advance(game, 2000);
  assert.equal(game.snapshot().status, 'lost');
  const hp = game.snapshot().player.hp;
  advance(game, 20, { attack: true });
  assert.equal(game.snapshot().player.hp, hp);
  game.step({ restart: true });
  assert.equal(game.snapshot().status, 'explore');
  assert.equal(game.snapshot().endAge, 0);
});

test('the extended thrust reaches the left cuff on the fourth hit tick', () => {
  const game = newGame();
  advance(game, 66, { x: 1 });
  advance(game, 5, { y: -1 });
  advance(game, 13, { attack: true });
  advance(game, 14);
  advance(game, 5, { x: 1 });
  assert.equal(game.snapshot().player.x, 797);
  assert.equal(game.snapshot().player.y, 815);
  assert.equal(game.snapshot().aim.kind, 'left');
  assert.equal(game.snapshot().aim.reach, 170);
  assert.equal(advance(game, 12, { attack: true }).some(event => event.type === 'cuff'), false);
  const hit = advance(game, 1, { attack: true }).find(event => event.type === 'cuff');
  assert.equal(hit.kind, 'left');
  assert.equal(game.snapshot().boss.left, 45);
});

test('a distant cuff takes priority over a nearby body during the first hit ticks', () => {
  const game = newGame();
  advance(game, 66, { x: 1 });
  advance(game, 5, { y: -1 });
  advance(game, 42, { x: 1 });
  assert.equal(game.snapshot().aim.kind, 'right');
  const early = advance(game, 12, { attack: true });
  assert.equal(early.some(event => ['cuff', 'hit'].includes(event.type)), false);
  const hit = advance(game, 1, { attack: true }).find(event => event.type === 'cuff');
  assert.equal(hit.kind, 'right');
});

test('holding direction and attack advances through both cuffs', () => {
  const game = newGame();
  const events = advance(game, 400, { x: 1, attack: true });
  assert.ok(events.some(event => event.type === 'cuff' && event.kind === 'left'));
  assert.ok(events.some(event => event.type === 'cuff' && event.kind === 'right'));
  assert.equal(game.snapshot().boss.left, 0);
  assert.equal(game.snapshot().boss.right, 0);
});

test('attack recovery can move without shortening the attack interval', () => {
  const game = newGame();
  game.step({ attack: true, x: 1 });
  advance(game, 14, { attack: true, x: 1 });
  const before = game.snapshot().player.x;
  game.step({ x: 1 });
  assert.ok(game.snapshot().player.x > before);
  advance(game, 5);
  game.step({ attack: true });
  const events = advance(game, 8);
  assert.ok(events.some(event => event.type === 'attack'));
  assert.equal(game.snapshot().ticks, 30);
});

test('a short attack press in the last six ticks buffers the next attack', () => {
  const game = newGame();
  game.step({ attack: true });
  advance(game, 20);
  game.step({ attack: true });
  assert.equal(advance(game, 5).some(event => event.type === 'attack'), false);
  assert.ok(advance(game, 1).some(event => event.type === 'attack'));
  assert.equal(game.snapshot().ticks, 28);
});

test('first entry grants up to one second of safety until a new action', () => {
  const game = newGame();
  advance(game, 36, { x: 1 });
  assert.equal(game.snapshot().introSafe, 60);
  advance(game, 10, { x: 1 });
  assert.equal(game.snapshot().introSafe, 50);
  game.step({ attack: true });
  assert.equal(game.snapshot().introSafe, 0);
});

test('breaking a cuff restores at most 20 health up to the maximum', () => {
  const game = newGame();
  const events = [];
  advance(game, 36, { x: 1 });
  game.step({ attack: true });
  for (let i = 0; i < 400 && game.snapshot().boss.left; i += 1) {
    const p = game.snapshot().player;
    game.step({ x: p.x < 900 ? 1 : 0, attack: p.x >= 900 });
    events.push(...game.snapshot().events);
  }
  const heals = events.filter(event => event.type === 'heal');
  assert.ok(heals.length > 0);
  assert.ok(heals.every(event => event.value > 0 && event.value <= 20));
  assert.ok(game.snapshot().player.hp <= 100);
});
