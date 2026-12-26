import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findTreeAt, plantForest, setForestMoment } from '../../src/view/forest.js';

const DAY = 24 * 60 * 60;

/** A straight history of one commit a day. */
function sourceOf(name, firstDay, commitCount) {
  const commits = Array.from({ length: commitCount }, (_, i) => ({
    hash: `${name}${i}`,
    parents: i === 0 ? [] : [`${name}${i - 1}`],
    author: 'A',
    time: (firstDay + i) * DAY,
    subject: '',
  }));
  const tip = commits.at(-1).hash;
  const refs = [{ name: 'main', hash: tip, kind: 'branch' }];
  return { name, shortName: name, commits, refs, defaultBranch: 'main', headHash: tip, directories: [] };
}

const manySources = Array.from({ length: 12 }, (_, i) => sourceOf(`r${i}`, i, 5 + i * 10));

test('trees do not stand on each other', () => {
  const { trees } = plantForest(manySources, { width: 1000, height: 700 });
  for (const a of trees) {
    for (const b of trees) {
      const isSameRow = a.y === b.y;
      assert.ok(a === b || !isSameRow || Math.abs(a.x - b.x) >= (a.width + b.width) / 2 - 1e-6);
      assert.ok(isSameRow || Math.abs(a.y - b.y) >= Math.min(a.height, b.height));
    }
  }
});

test('the shape of the screen decides the number of rows', () => {
  const rowsOn = (width, height) => plantForest(manySources, { width, height }).rows.length;
  assert.equal(rowsOn(20000, 500), 1);
  assert.ok(rowsOn(400, 800) > rowsOn(1000, 700));
});

test('trees grow by the calendar', () => {
  const forest = plantForest([sourceOf('old', 0, 10), sourceOf('young', 5, 10)], {
    width: 1000,
    height: 700,
  });
  const visibleCounts = () => forest.trees.map(tree => tree.scene.visibleCount);
  setForestMoment(forest, 1);
  assert.deepEqual(visibleCounts(), [1, 0]);
  // The seventh commit is one of the two that were made on day 5.
  setForestMoment(forest, 7);
  assert.deepEqual(visibleCounts(), [6, 1]);
  setForestMoment(forest, 20);
  assert.deepEqual(visibleCounts(), [10, 10]);
});

test('finds the tree at a point', () => {
  const forest = plantForest(manySources, { width: 1000, height: 700 });
  const tree = forest.trees[4];
  assert.equal(findTreeAt(forest, { x: tree.x, y: tree.y - 10 }), tree);
  assert.equal(findTreeAt(forest, { x: tree.x, y: 1e6 }), null);
});
