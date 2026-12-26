import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createExampleSource } from '../../src/model/example-history.js';
import { createHistory } from '../../src/model/history.js';
import { buildLimbs } from '../../src/model/limbs.js';
import { createLayout } from '../../src/view/layout.js';
import { TreeScene } from '../../src/view/tree-scene.js';

const DAY = 24 * 60 * 60;

function sceneOf(source) {
  const history = createHistory(source);
  const limbs = buildLimbs(history);
  return new TreeScene(history, limbs, createLayout(history, limbs));
}

/** One straight history without branches. */
function longSource(commitCount) {
  const commits = Array.from({ length: commitCount }, (_, i) => ({
    hash: `c${i}`,
    parents: i === 0 ? [] : [`c${i - 1}`],
    author: 'A',
    time: i * DAY,
    subject: '',
  }));
  const tip = `c${commitCount - 1}`;
  const refs = [{ name: 'main', hash: tip, kind: 'branch' }];
  return { commits, refs, defaultBranch: 'main', headHash: tip, directories: [] };
}

test('a short history has no boughs', () => {
  const scene = sceneOf(createExampleSource());
  assert.ok(scene.layout.shapes.every(shape => !shape.isBough));
});

test('a long history grows a wide crown', () => {
  const { layout } = sceneOf(longSource(5000));
  const { left, right, top } = layout.bounds;
  assert.ok(layout.shapes.some(shape => shape.isBough));
  assert.ok(right - left > -top * 0.5, 'the crown should be at least half as wide as the tree is high');
});

test('every commit has a place on a shape that contains it, and boughs come after their parents', () => {
  const scene = sceneOf(longSource(5000));
  scene.commitPlaces.forEach((place, commitIndex) => {
    assert.ok(scene.layout.shapes[place.shapeIndex].commits.includes(commitIndex));
  });
  scene.layout.shapes.forEach((shape, index) => {
    assert.ok(shape.parentId === null || shape.parentId < index);
  });
});

test('boughs appear as the history grows', () => {
  const scene = sceneOf(longSource(5000));
  const countVisible = () => scene.woodViews.filter(view => view.isVisible).length;
  const grown = countVisible();
  scene.setVisibleCount(500);
  const young = countVisible();
  assert.ok(young > 1 && young < grown / 2);
});
