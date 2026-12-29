// npm test
import assert from 'node:assert/strict';
import test from 'node:test';
import { BALL_RADIUS, buildWall, solveShot, traceShot, WALL_DISTANCE } from '../src/physics.js';

const ball = [-3, BALL_RADIUS, 22];
const targets = [
  [-3.05, 2.04],
  [2.9, 0.6],
  [0, 1.2],
];

test('a shot goes where you aimed, with and without bend', () => {
  for (const target of targets)
    for (const curl of [0, 0.5, -0.9]) {
      const { vel, spin } = solveShot(ball, target, 28, curl);
      const arrival = traceShot(ball, vel, spin);
      assert.ok(Math.hypot(arrival.x - target[0], arrival.y - target[1]) < 0.05, `${target} with ${curl}`);
    }
});

test('spin is what bends the ball', () => {
  const { vel, spin } = solveShot(ball, targets[0], 28, 0.9);
  const bent = traceShot(ball, vel, spin);
  const straight = traceShot(ball, vel, [0, 0, 0]);
  assert.ok(Math.abs(bent.x - straight.x) > 2); // meters
});

test('the same kick always gives the same flight', () => {
  const { vel, spin } = solveShot(ball, targets[1], 30, 0.3);
  assert.deepEqual(traceShot(ball, vel, spin, 0, 3, 5), traceShot(ball, vel, spin, 0, 3, 5));
});

test('the wall stands ten yards away, between ball and goal', () => {
  const { center } = buildWall(ball);
  const distance = Math.hypot(center[0] - ball[0], center[2] - ball[2]);
  assert.ok(Math.abs(distance - WALL_DISTANCE) < 0.5);
  assert.ok(center[2] > 0 && center[2] < ball[2]);
});
