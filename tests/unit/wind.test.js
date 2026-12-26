import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Wind } from '../../src/view/wind.js';

const TREE_SIZE = 1000;
const FRAME_MS = 33;

function blow(wind, seconds, onFrame = () => {}) {
  const start = wind.lastStepAt ?? 0;
  for (let time = start; time <= start + seconds * 1000; time += FRAME_MS) {
    wind.step(time);
    onFrame();
  }
}

test('nothing moves without wind', () => {
  const wind = new Wind(TREE_SIZE);
  blow(wind, 3);
  assert.ok(!wind.isMoving);
  assert.deepEqual(wind.offsetAt({ x: 300, y: -900 }), { x: 0, y: 0 });
  assert.equal(wind.flutterAt(0.5), 0);
});

test('the top moves, the ground does not, and nothing goes too far', () => {
  const wind = new Wind(TREE_SIZE);
  wind.isOn = true;
  let furthest = 0;
  blow(wind, 60, () => {
    const { x, y } = wind.offsetAt({ x: 500, y: -1000 });
    furthest = Math.max(furthest, Math.hypot(x, y));
    assert.ok(Math.hypot(x, y) <= wind.maxOffset);
    assert.deepEqual(wind.offsetAt({ x: 500, y: 0 }), { x: 0, y: 0 });
  });
  assert.ok(furthest > TREE_SIZE * 0.005);
});

test('the tree calms down after the wind stops', () => {
  const wind = new Wind(TREE_SIZE);
  wind.isOn = true;
  blow(wind, 3);
  wind.isOn = false;
  assert.ok(wind.isMoving);
  blow(wind, 3);
  assert.ok(!wind.isMoving);
});
