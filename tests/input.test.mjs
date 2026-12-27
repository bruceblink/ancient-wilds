import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { GameInput } = require('../src/input.js');

test('movement and held attack persist while action edges are consumed once', () => {
  const input = new GameInput();
  input.press('KeyD');
  input.press('ArrowUp');
  input.press('KeyJ');
  input.press('KeyK');
  assert.deepEqual(input.read(), { x: 1, y: -1, attack: true, dodge: true, interact: false, restart: false });
  input.press('KeyK');
  assert.equal(input.read().dodge, false);
  input.release('KeyK');
  input.press('KeyK');
  assert.equal(input.read().dodge, true);
  input.release('KeyD');
  input.release('ArrowUp');
  input.release('KeyJ');
  assert.deepEqual(input.read(), { x: 0, y: 0, attack: false, dodge: false, interact: false, restart: false });
});

test('aliases, opposing directions, and focus loss have deterministic behavior', () => {
  const input = new GameInput();
  input.press('KeyA');
  input.press('ArrowRight');
  input.press('KeyE');
  assert.equal(input.read().x, 0);
  input.release('KeyA');
  assert.equal(input.read().x, 1);
  input.press('KeyR');
  input.clear();
  assert.deepEqual(input.read(), { x: 0, y: 0, attack: false, dodge: false, interact: false, restart: false });
  assert.equal(input.press('KeyQ'), false);
});

test('a short attack tap survives until the next simulation step', () => {
  const input = new GameInput();
  input.press('KeyJ');
  input.release('KeyJ');
  assert.equal(input.read().attack, true);
  assert.equal(input.read().attack, false);
});
