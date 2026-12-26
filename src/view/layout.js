/**
 * Decides where everything in the tree is. Distances are in world units, which are pixels at zoom level 1.
 * The ground is at y = 0 and y grows downwards. "Lean" is an angle from straight up, positive to the right.
 */
import { crownProfile, growBoughs, needsBoughs } from './boughs.js';
import { createBends, growCurve, growLimb, LIMB_SAMPLES, pointAt, randomFrom, shareAlong } from './curves.js';

const DEGREE = Math.PI / 180;

// The tree grows slower than its history, so that both 10 and 10 000 commits look good.
const TRUNK_BASE_LENGTH = 300;
const TRUNK_LENGTH_PER_COMMIT = 55;
const TRUNK_LENGTH_EXPONENT = 0.42;
const TRUNK_SAMPLES = 80;
// The lowest part of the trunk has no commits, which leaves room between the ground and the first limb.
const TRUNK_BARE_PART = 0.14;

const LIMB_BASE_LENGTH = 60;
const LIMB_LENGTH_PER_COMMIT = 32;
const LIMB_LENGTH_EXPONENT = 0.75;
const LIMB_BARE_PART = 0.2;
const SPROUT_LENGTH = 34;
const MAX_LENGTH_OF_TRUNK = 0.6;
// Limbs of limbs are shorter: the longest allowed length shrinks this much at every level.
const LENGTH_LEFT_PER_LEVEL = 0.8;

const SAPLING_DISTANCE = 220;

const MAX_ROOTS = 8;
const ROOT_LENGTH = 90;
const ROOT_LENGTH_SHARE = 0.17;
const ROOT_SPREAD = 74 * DEGREE;
const ROOT_SAMPLES = 14;

export function createLayout(history, limbs) {
  const trunkLength =
    TRUNK_BASE_LENGTH + TRUNK_LENGTH_PER_COMMIT * history.commits.length ** TRUNK_LENGTH_EXPONENT;
  const forks = assignForks(limbs);
  const hasCrown = needsBoughs(limbs[0].commits.length, trunkLength);
  const shapes = [];
  let saplingCount = 0;

  for (const limb of limbs) {
    const fork = forks.get(limb);
    const seed = randomFrom(`${limb.name}:${limb.id}`);
    let points;
    let length;
    let level = 0;
    if (limb.id === 0) {
      length = trunkLength;
      points = growCurve({ x: 0, y: 0 }, length, TRUNK_SAMPLES, trunkLean);
    } else if (fork.parent === null) {
      saplingCount++;
      const side = saplingCount % 2 === 0 ? -1 : 1;
      const start = { x: side * SAPLING_DISTANCE * Math.ceil(saplingCount / 2) * (1 + seed / 4), y: 0 };
      length = limbLength(limb, seed, trunkLength * MAX_LENGTH_OF_TRUNK);
      points = growCurve(start, length, LIMB_SAMPLES, share => side * 0.12 * Math.sin(share * 3));
    } else {
      const parentShape = shapes[fork.parent.id];
      const start = pointAt(parentShape.points, fork.fraction);
      level = parentShape.level + 1;
      const levelShare = LENGTH_LEFT_PER_LEVEL ** (level - 1);
      // In a tree with a crown, branches keep to its shape instead of sticking out at the top.
      const crownShare = hasCrown && level === 1 ? crownProfile(fork.fraction) : 1;
      const maxLength = trunkLength * MAX_LENGTH_OF_TRUNK * levelShare * crownShare;
      length = limbLength(limb, seed, maxLength);
      points = growLimb(start, length, fork, seed, createBends(`${limb.name}:${limb.id}`, length));
    }
    shapes.push({
      level,
      limb,
      commits: limb.commits,
      isBough: false,
      points,
      length,
      forkFraction: fork.fraction,
      parentId: fork.parent?.id ?? null,
    });
  }

  // Boughs come after all limbs, so that a limb's id is also the index of its shape.
  for (const { limb } of [...shapes]) {
    growBoughs(shapes, limb.id, ordinaryCommits(history, limb));
  }

  const roots = growRoots(history.directories, trunkLength);
  return { shapes, roots, trunkLength, bounds: findBounds(shapes, roots) };
}

/** Merge commits stay on the limb itself, where the merged branches are. */
function ordinaryCommits(history, limb) {
  return limb.commits
    .map((commitIndex, position) => ({ commitIndex, fraction: commitFraction(limb, position) }))
    .filter(({ commitIndex }) => history.commits[commitIndex].parents.length <= 1);
}

function trunkLean(share) {
  return 0.07 * Math.sin(share * 5.2) + 0.03 * Math.sin(share * 13);
}

function limbLength(limb, seed, maxLength) {
  if (limb.commits.length === 0) {
    return SPROUT_LENGTH;
  }
  const length = LIMB_BASE_LENGTH + LIMB_LENGTH_PER_COMMIT * limb.commits.length ** LIMB_LENGTH_EXPONENT;
  return Math.min(length, maxLength) * (0.88 + 0.24 * seed);
}

/** Chooses for every limb the place on its parent, and the side: neighbouring limbs go to opposite sides. */
function assignForks(limbs) {
  const trunk = limbs[0];
  const forks = new Map();
  const childrenByParent = new Map();

  for (const limb of limbs) {
    const isTrunk = limb === trunk;
    // The start of this limb was not loaded, so it is only known to come from somewhere low.
    const isCut = !isTrunk && limb.parent === null && limb.startsFromMissingParent;
    const parent = isCut ? trunk : limb.parent;
    let fraction = 0;
    if (isCut) {
      fraction = TRUNK_BARE_PART / 2;
    } else if (parent) {
      fraction = commitFraction(parent, parent.commits.indexOf(limb.forkCommit));
    }
    const fork = { parent, fraction, side: 1, fanPosition: 0 };
    forks.set(limb, fork);
    if (parent) {
      childrenByParent.set(parent, [...(childrenByParent.get(parent) ?? []), fork]);
    }
  }

  for (const [parent, children] of childrenByParent) {
    children.sort((a, b) => a.fraction - b.fraction);
    let side = randomFrom(parent.name) < 0.5 ? -1 : 1;
    let positionInGroup = 0;
    children.forEach((fork, index) => {
      const isSameGroup = index > 0 && children[index - 1].fraction === fork.fraction;
      positionInGroup = isSameGroup ? positionInGroup + 1 : 0;
      fork.side = side;
      fork.fanPosition = Math.floor(positionInGroup / 2);
      side = -side;
    });
  }
  return forks;
}

/** How far along its limb a commit is, from 0 at the base to 1 at the tip. */
export function commitFraction(limb, position) {
  const barePart = limb.id === 0 ? TRUNK_BARE_PART : LIMB_BARE_PART;
  return shareAlong(position, limb.commits.length, barePart);
}

/** The top-level directories of the repository are the roots: the more files, the longer and thicker. */
function growRoots(directories, trunkLength) {
  const sorted = [...directories].sort((a, b) => b.fileCount - a.fileCount);
  const shown = sorted.slice(0, MAX_ROOTS);
  const others = sorted.slice(MAX_ROOTS);
  if (others.length > 0) {
    const fileCount = others.reduce((sum, directory) => sum + directory.fileCount, 0);
    shown.push({ name: `${others.length} other directories`, fileCount });
  }
  if (shown.length === 0) {
    return [];
  }

  const largest = Math.max(...shown.map(directory => directory.fileCount));
  // Alternating sides puts the largest directories in the middle and the smallest ones at the edges.
  const ordered = [];
  shown.forEach((directory, index) =>
    index % 2 === 0 ? ordered.push(directory) : ordered.unshift(directory)
  );

  return ordered.map((directory, index) => {
    const share = Math.sqrt(directory.fileCount / largest);
    const side = ordered.length === 1 ? 0 : (index / (ordered.length - 1)) * 2 - 1;
    const length = (ROOT_LENGTH + trunkLength * ROOT_LENGTH_SHARE) * (0.55 + 0.45 * share);
    const downwards = Math.PI - side * ROOT_SPREAD;
    const seed = randomFrom(directory.name);
    const points = growCurve(
      { x: 0, y: 0 },
      length,
      ROOT_SAMPLES,
      along => downwards + 0.35 * Math.sin(along * 7 + seed * 6) * along
    );
    return { ...directory, share, points };
  });
}

function findBounds(shapes, roots) {
  const bounds = { left: 0, right: 0, top: 0, bottom: 0 };
  for (const { points } of [...shapes, ...roots]) {
    for (const { x, y } of points) {
      bounds.left = Math.min(bounds.left, x);
      bounds.right = Math.max(bounds.right, x);
      bounds.top = Math.min(bounds.top, y);
      bounds.bottom = Math.max(bounds.bottom, y);
    }
  }
  return bounds;
}
