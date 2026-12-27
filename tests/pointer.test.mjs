import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { createGame } = require('../src/combat.js');
const { Controller } = require('../src/pointer.js');

function advance(game, count, input) {
  for (let i = 0; i < count; i += 1) game.step(input);
}

test('ground click walks after release and dragging keeps ground mode', () => {
  const game = createGame();
  const pointer = new Controller();
  pointer.down(0, 500, 890, false, game.snapshot());
  assert.equal(pointer.view(game.snapshot()).command, 'ground');
  pointer.move(953, 650, game.snapshot());
  assert.equal(pointer.view(game.snapshot()).command, 'ground');
  pointer.move(500, 890, game.snapshot());
  pointer.up(0);
  for (let i = 0; i < 100; i += 1) game.step(pointer.read(game.snapshot(), {}));
  assert.ok(Math.abs(game.snapshot().player.x - 500) <= 7);
  assert.ok(Math.abs(game.snapshot().player.y - 890) <= 7);
  assert.equal(pointer.view(game.snapshot()).command, null);
});

test('a released target click approaches and starts exactly one attack', () => {
  const game = createGame();
  const pointer = new Controller();
  pointer.down(0, 953, 650, false, game.snapshot());
  pointer.up(0);
  const events = [];
  for (let i = 0; i < 180; i += 1) {
    game.step(pointer.read(game.snapshot(), {}));
    events.push(...game.snapshot().events);
  }
  assert.equal(events.filter(event => event.type === 'attack').length, 1);
  assert.equal(pointer.view(game.snapshot()).command, null);
});

test('holding a boss click retains pursuit and advances to the next cuff', () => {
  const game = createGame();
  const pointer = new Controller();
  pointer.down(0, 1270, 600, false, game.snapshot());
  const hits = [];
  for (let i = 0; i < 550 && game.snapshot().status !== 'lost'; i += 1) {
    game.step(pointer.read(game.snapshot(), {}));
    hits.push(...game.snapshot().events.filter(event => event.type === 'cuff'));
  }
  assert.ok(hits.some(event => event.kind === 'left'));
  assert.ok(hits.some(event => event.kind === 'right'));
  assert.equal(game.snapshot().boss.left, 0);
  assert.equal(game.snapshot().boss.right, 0);
});

test('water click approaches the gate and interacts once', () => {
  const game = createGame();
  const pointer = new Controller();
  pointer.down(0, 630, 690, false, game.snapshot());
  pointer.up(0);
  let opens = 0;
  for (let i = 0; i < 100; i += 1) {
    game.step(pointer.read(game.snapshot(), {}));
    opens += game.snapshot().events.filter(event => event.type === 'gate').length;
  }
  assert.equal(opens, 1);
  assert.ok(game.snapshot().gate.open > 0);
});

test('shift click attacks in place and right click dodges diagonally once', () => {
  const game = createGame();
  const pointer = new Controller();
  const initial = game.snapshot().player;
  pointer.down(0, 500, 790, true, game.snapshot());
  pointer.up(0);
  game.step(pointer.read(game.snapshot(), {}));
  assert.equal(game.snapshot().player.x, initial.x);
  assert.equal(game.snapshot().player.action, 'attack');
  pointer.down(2, 500, 790, false, game.snapshot());
  const dodge = pointer.read(game.snapshot(), {});
  assert.equal(dodge.dodge, true);
  assert.ok(dodge.dodgeX > 0 && dodge.dodgeY < 0);
  assert.equal(pointer.read(game.snapshot(), {}).dodge, false);
  advance(game, 16, dodge);
  assert.ok(game.snapshot().player.y < initial.y);
});

test('a new ground command cancels attack on the next step and clears its buffer', () => {
  const game = createGame();
  const pointer = new Controller();
  game.step({ attack: true });
  advance(game, 5);
  const before = game.snapshot().player.x;
  pointer.down(0, 600, 850, false, game.snapshot());
  const control = pointer.read(game.snapshot(), {});
  assert.equal(control.moveOnly, true);
  game.step(control);
  assert.ok(game.snapshot().player.x > before);
  assert.equal(game.snapshot().player.action, 'run');
  for (let i = 0; i < 30; i += 1) {
    game.step(pointer.read(game.snapshot(), {}));
    assert.equal(game.snapshot().events.some(event => event.type === 'attack'), false);
  }
});

test('keyboard takes priority and clear removes pending pointer actions', () => {
  const pointer = new Controller();
  const game = createGame();
  pointer.down(2, 500, 780, false, game.snapshot());
  const keyboard = { x: -1, y: 0, attack: true, dodge: false, interact: false, restart: false };
  assert.deepEqual(pointer.read(game.snapshot(), keyboard), keyboard);
  assert.equal(pointer.view(game.snapshot()).command, null);
  assert.equal(pointer.read(game.snapshot(), {}).dodge, false);
  pointer.down(0, 953, 650, false, game.snapshot());
  pointer.clear();
  assert.equal(pointer.view(game.snapshot()).command, null);
});

test('small ground markers select targets while surrounding ground remains walkable', () => {
  const game = createGame();
  const pointer = new Controller();
  pointer.down(0, 700, 818, false, game.snapshot());
  assert.equal(pointer.view(game.snapshot()).command, 'gate');
  pointer.clear();
  pointer.down(0, 953, 850, false, game.snapshot());
  assert.equal(pointer.view(game.snapshot()).command, 'left');
  pointer.clear();
  pointer.down(0, 960, 880, false, game.snapshot());
  assert.equal(pointer.view(game.snapshot()).command, 'ground');
});

test('held ground mode survives arrival and can drag to a new destination', () => {
  const game = createGame();
  const pointer = new Controller();
  pointer.down(0, 500, 850, false, game.snapshot());
  for (let i = 0; i < 50; i += 1) game.step(pointer.read(game.snapshot()));
  assert.equal(pointer.view(game.snapshot()).command, 'ground');
  const x = game.snapshot().player.x;
  pointer.move(650, 890, game.snapshot());
  game.step(pointer.read(game.snapshot()));
  assert.ok(game.snapshot().player.x > x);
});

test('shift held outside attack range never moves the player', () => {
  const game = createGame();
  const pointer = new Controller();
  pointer.down(0, 953, 650, true, game.snapshot());
  for (let i = 0; i < 90; i += 1) game.step(pointer.read(game.snapshot()));
  assert.equal(game.snapshot().player.x, 300);
  assert.equal(game.snapshot().player.y, 850);
});

test('a target already within horizontal reach is approached only in depth', () => {
  const game = createGame();
  const pointer = new Controller();
  advance(game, 86, { x: 1 });
  advance(game, 10, { y: -1 });
  pointer.down(0, 953, 650, false, game.snapshot());
  const input = pointer.read(game.snapshot());
  assert.equal(input.x, 0);
  assert.ok(input.y > 0);
});

test('the head and both wings select the boss without selecting nearby ground', () => {
  const game = createGame();
  const pointer = new Controller();
  for (const [x, y] of [[1150, 315], [1250, 245], [1550, 190]]) {
    pointer.down(0, x, y, false, game.snapshot());
    assert.equal(pointer.view(game.snapshot()).hover, 'body');
    assert.equal(pointer.view(game.snapshot()).command, 'left');
    pointer.clear();
  }
  pointer.down(0, 1500, 880, false, game.snapshot());
  assert.equal(pointer.view(game.snapshot()).command, 'ground');
});

test('a held body click prioritizes the exposed weak point after both cuffs break', () => {
  const game = createGame();
  const pointer = new Controller();
  const state = game.snapshot();
  pointer.down(0, 1270, 600, false, state);
  const exposed = { ...state, boss: { ...state.boss, left: 0, right: 0 }, gate: { ...state.gate, open: 120 } };
  assert.equal(pointer.view(exposed).command, 'weak');
  exposed.gate.open = 0;
  assert.equal(pointer.view(exposed).command, 'body');
});

test('a quick click during cooldown is retained until its attack starts', () => {
  const game = createGame();
  const pointer = new Controller();
  game.step({ attack: true });
  pointer.down(0, 953, 650, true, game.snapshot());
  game.step(pointer.read(game.snapshot()));
  pointer.up(0);
  let attacks = 0;
  for (let i = 0; i < 40; i += 1) {
    game.step(pointer.read(game.snapshot()));
    attacks += game.snapshot().events.filter(event => event.type === 'attack').length;
  }
  assert.equal(attacks, 1);
});
