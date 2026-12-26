import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createExampleSource } from '../../src/model/example-history.js';
import { createHistory } from '../../src/model/history.js';
import { buildLimbs } from '../../src/model/limbs.js';
import { Flock } from '../../src/view/flock.js';
import { createLayout } from '../../src/view/layout.js';
import { TreeScene } from '../../src/view/tree-scene.js';

const FRAME_MS = 16;
const FRAMES_IN_TEN_SECONDS = 625;

function createFlock() {
  const history = createHistory(createExampleSource());
  const limbs = buildLimbs(history);
  const scene = new TreeScene(history, limbs, createLayout(history, limbs));
  return { scene, flock: new Flock(scene, { random: () => 0.25 }) };
}

function flyTenSeconds(flock) {
  for (let frame = 0; frame < FRAMES_IN_TEN_SECONDS; frame++) {
    flock.step(frame * FRAME_MS);
  }
}

test('every recent author has a bird by their newest commit', () => {
  const { scene, flock } = createFlock();
  const { commits } = scene.history;
  assert.deepEqual(flock.birds.map(bird => bird.author).sort(), ['Aino', 'Bertil', 'Carmen', 'Dmitri']);
  for (const bird of flock.birds) {
    assert.equal(
      bird.commitIndex,
      commits.findLastIndex(commit => commit.author === bird.author)
    );
  }
});

test('birds fly in, land apart from each other and stop', () => {
  const { flock } = createFlock();
  assert.ok(flock.isMoving);
  flyTenSeconds(flock);
  assert.ok(!flock.isMoving);
  const places = new Set(flock.birds.map(bird => `${bird.x} ${bird.y}`));
  assert.equal(places.size, flock.birds.length);
});

test('a bird comes back from an outing', () => {
  const { flock } = createFlock();
  flock.land();
  flock.startOuting();
  assert.ok(flock.isMoving);
  flyTenSeconds(flock);
  assert.ok(flock.birds.every(bird => bird.x === bird.perch.x && bird.y === bird.perch.y && !bird.isFlying));
});

test('only authors of the visible moment have birds', () => {
  const { scene, flock } = createFlock();
  scene.setVisibleCount(1);
  flock.chooseTargets();
  assert.deepEqual(
    flock.birds.map(bird => bird.author),
    [scene.history.commits[0].author]
  );
});
