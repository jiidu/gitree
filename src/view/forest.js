/**
 * Many trees in one view. They stand in rows, each row on its own strip of ground, and grow by the calendar: at any
 * moment every tree is as old as its repository was on that day.
 */
import { createHistory } from '../model/history.js';
import { buildLimbs } from '../model/limbs.js';
import { countBelow } from '../model/sorted-numbers.js';
import { Flock } from './flock.js';
import { createLayout } from './layout.js';
import { TreeScene } from './tree-scene.js';

// Distances are in world units, like everything in layout.js.
const GAP = 90;
const MIN_TREE_WIDTH = 460;
const GROUND_SHARE = 0.16; // of the height of the row's highest tree
const SKY_SHARE = 0.08;

// Five birds in every tree would be a swarm.
const BIRDS_PER_TREE = 1;

export function createScene(source) {
  const history = createHistory(source);
  const limbs = buildLimbs(history);
  return new TreeScene(history, limbs, createLayout(history, limbs));
}

/** `screenArea` is the space the forest should fill well, as { width, height }. */
export function plantForest(sources, screenArea) {
  const trees = sources.map(createTree);
  const { rows, bounds } = chooseRows(trees, screenArea);
  for (const row of rows) {
    placeRow(row);
  }
  const times = Float64Array.from(trees.flatMap(tree => [...tree.times])).sort();
  return { trees, rows, bounds, times };
}

function createTree(source) {
  const scene = createScene(source);
  const { left, right, top } = scene.layout.bounds;
  return {
    source,
    name: source.shortName,
    scene,
    flock: new Flock(scene, { maxBirds: BIRDS_PER_TREE }),
    times: createRisingTimes(scene.history.commits),
    // The trunk is in the middle of the tree's place even when the crown leans to one side.
    width: Math.max(2 * Math.max(-left, right) + GAP, MIN_TREE_WIDTH),
    height: -top,
    x: 0,
    y: 0,
    groundHeight: 0,
  };
}

/** Commits are in order, but their clocks may not be: no commit is taken as older than the ones before it. */
function createRisingTimes(commits) {
  const times = new Float64Array(commits.length);
  let latest = -Infinity;
  commits.forEach((commit, index) => {
    latest = Math.max(latest, commit.time);
    times[index] = latest;
  });
  return times;
}

/** Tries every number of rows and takes the one with which the trees are the largest on the screen. */
function chooseRows(trees, screenArea) {
  let best = null;
  for (let rowCount = 1; rowCount <= trees.length; rowCount++) {
    const candidate = arrangeInRows(trees, rowCount);
    const { left, right, top, bottom } = candidate.bounds;
    const scale = Math.min(screenArea.width / (right - left), screenArea.height / (bottom - top));
    if (best === null || scale > best.scale) {
      best = { ...candidate, scale };
    }
  }
  return best;
}

function arrangeInRows(trees, rowCount) {
  const totalWidth = trees.reduce((sum, tree) => sum + tree.width, 0);
  const wantedWidth = totalWidth / rowCount;
  const rows = [];
  let passedWidth = 0;
  for (const tree of trees) {
    // The middle of the tree decides which row it belongs to.
    const rowIndex = Math.min(Math.floor((passedWidth + tree.width / 2) / wantedWidth), rowCount - 1);
    rows[rowIndex] ??= { trees: [], width: 0, height: 0, groundHeight: 0, y: 0 };
    const row = rows[rowIndex];
    row.trees.push(tree);
    row.width += tree.width;
    row.height = Math.max(row.height, tree.height);
    passedWidth += tree.width;
  }

  const filledRows = rows.filter(Boolean);
  let y = 0;
  for (const row of filledRows) {
    row.groundHeight = row.height * GROUND_SHARE;
    y += row.height * (1 + SKY_SHARE);
    row.y = y;
    y += row.groundHeight;
  }
  const halfWidth = Math.max(...filledRows.map(row => row.width)) / 2;
  return { rows: filledRows, bounds: { left: -halfWidth, right: halfWidth, top: 0, bottom: y } };
}

function placeRow(row) {
  let left = -row.width / 2;
  for (const tree of row.trees) {
    tree.x = left + tree.width / 2;
    tree.y = row.y;
    tree.groundHeight = row.groundHeight;
    left += tree.width;
  }
}

/** Shows the forest as it was when `commitCount` commits had been made in all of its repositories together. */
export function setForestMoment(forest, commitCount) {
  const time = forest.times[commitCount - 1];
  for (const { times, scene, flock } of forest.trees) {
    // Times are whole seconds, so this counts the commits made at that very moment too.
    const visibleCount = countBelow(times, time + 0.5);
    if (visibleCount !== scene.visibleCount) {
      scene.setVisibleCount(visibleCount);
      flock.chooseTargets();
    }
  }
  return time;
}

/** The tree whose place in the forest has the given world point, or null. */
export function findTreeAt(forest, { x, y }) {
  const isInside = tree =>
    Math.abs(x - tree.x) < tree.width / 2 && y > tree.y - tree.height && y < tree.y + tree.groundHeight;
  return forest.trees.find(isInside) ?? null;
}
