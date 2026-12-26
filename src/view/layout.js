/**
 * Decides where everything in the tree is. Distances are in world units, which are pixels at zoom level 1.
 * The ground is at y = 0 and y grows downwards. "Lean" is an angle from straight up, positive to the right.
 */

const DEGREE = Math.PI / 180;

// The size of the tree follows the square root of the history, so that both 10 and 10 000 commits look good.
const TRUNK_BASE_LENGTH = 300;
const TRUNK_LENGTH_PER_ROOT_COMMIT = 36;
const TRUNK_SAMPLES = 80;
// The lowest part of the trunk has no commits, which leaves room between the ground and the first limb.
const TRUNK_BARE_PART = 0.14;

const LIMB_BASE_LENGTH = 60;
const LIMB_LENGTH_PER_COMMIT = 32;
const LIMB_LENGTH_EXPONENT = 0.75;
const LIMB_BARE_PART = 0.2;
const LIMB_SAMPLES = 36;
const SPROUT_LENGTH = 34;
const MAX_LENGTH_OF_TRUNK = 0.6;
// Limbs of limbs are shorter: the longest allowed length shrinks this much at every level.
const LENGTH_LEFT_PER_LEVEL = 0.8;

const FORK_ANGLE = 58 * DEGREE;
const FORK_ANGLE_VARIATION = 9 * DEGREE;
// Limbs that start from the same commit fan out by this much.
const FAN_STEP = 14 * DEGREE;
const MIN_FORK_ANGLE = 14 * DEGREE;
const MAX_LEAN = 86 * DEGREE;
// A limb bends towards the light: at its end this much of the original lean is left.
const LEAN_LEFT_AT_END = 0.4;

// Limbs do not grow straight: their direction wanders between bends. Most bend a little, some a lot.
const BENDS_PER_LIMB = 5;
const SLIGHT_BEND = 14 * DEGREE;
const STRONG_BEND = 42 * DEGREE;
const STRONG_BEND_SHARE = 0.35;
// Short limbs have no room for big turns.
const FULL_BEND_LENGTH = 220;

const SAPLING_DISTANCE = 220;

const MAX_ROOTS = 8;
const ROOT_LENGTH = 90;
const ROOT_LENGTH_SHARE = 0.17;
const ROOT_SPREAD = 74 * DEGREE;
const ROOT_SAMPLES = 14;

/** A repeatable "random" number between 0 and 1, so that the same repository always gives the same tree. */
export function randomFrom(text) {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i++) {
    hash = Math.imul(hash ^ text.charCodeAt(i), 16777619);
  }
  hash = Math.imul(hash ^ (hash >>> 15), 2246822507);
  return ((hash ^ (hash >>> 13)) >>> 0) / 2 ** 32;
}

/**
 * Returns how much the direction of a limb differs from its smooth curve at each point (0–1). The turns go to
 * alternating sides, so that a crooked limb still ends up about where a straight one would.
 */
function createBends(name, length) {
  const isStrong = randomFrom(`${name} strength`) < STRONG_BEND_SHARE;
  const size = (isStrong ? STRONG_BEND : SLIGHT_BEND) * Math.min(length / FULL_BEND_LENGTH, 1);
  const firstSide = randomFrom(`${name} side`) < 0.5 ? -1 : 1;
  const turns = [0];
  for (let bend = 1; bend <= BENDS_PER_LIMB; bend++) {
    const side = bend % 2 === 0 ? -firstSide : firstSide;
    turns.push(side * size * (0.3 + 0.7 * randomFrom(`${name} bend ${bend}`)));
  }
  return share => {
    const position = share * BENDS_PER_LIMB;
    const index = Math.min(Math.floor(position), BENDS_PER_LIMB - 1);
    const progress = position - index;
    // Easing keeps the wood round at the bends instead of breaking it into straight pieces.
    const eased = progress * progress * (3 - 2 * progress);
    return turns[index] + (turns[index + 1] - turns[index]) * eased;
  };
}

/** Draws a line of the given length whose direction at each point (0–1) comes from `leanAt`. */
function growCurve(start, length, samples, leanAt) {
  const points = [];
  let { x, y } = start;
  const step = length / samples;
  for (let i = 0; i <= samples; i++) {
    const lean = leanAt(i / samples);
    points.push({ x, y, lean });
    x += Math.sin(lean) * step;
    y -= Math.cos(lean) * step;
  }
  return points;
}

export function pointAt(points, fraction) {
  const position = Math.min(Math.max(fraction, 0), 1) * (points.length - 1);
  const index = Math.min(Math.floor(position), points.length - 2);
  const share = position - index;
  const from = points[index];
  const to = points[index + 1];
  return {
    x: from.x + (to.x - from.x) * share,
    y: from.y + (to.y - from.y) * share,
    lean: from.lean + (to.lean - from.lean) * share,
  };
}

export function createLayout(history, limbs) {
  const trunkLength = TRUNK_BASE_LENGTH + TRUNK_LENGTH_PER_ROOT_COMMIT * Math.sqrt(history.commits.length);
  const forks = assignForks(limbs);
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
      const maxLength = trunkLength * MAX_LENGTH_OF_TRUNK * LENGTH_LEFT_PER_LEVEL ** (level - 1);
      length = limbLength(limb, seed, maxLength);
      points = growLimb(start, length, fork, seed, createBends(`${limb.name}:${limb.id}`, length));
    }
    shapes.push({
      level,
      limb,
      points,
      length,
      forkFraction: fork.fraction,
      parentId: fork.parent?.id ?? null,
    });
  }

  const roots = growRoots(history.directories, trunkLength);
  return { shapes, roots, trunkLength, bounds: findBounds(shapes, roots) };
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

function growLimb(start, length, fork, seed, bendAt) {
  const angle = FORK_ANGLE - fork.fanPosition * FAN_STEP + (seed - 0.5) * 2 * FORK_ANGLE_VARIATION;
  const wantedLean = start.lean + fork.side * Math.max(angle, MIN_FORK_ANGLE);
  const lean = Math.min(Math.max(wantedLean, -MAX_LEAN), MAX_LEAN);

  return growCurve(
    start,
    length,
    LIMB_SAMPLES,
    share => lean * (1 - (1 - LEAN_LEFT_AT_END) * share) + bendAt(share)
  );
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
  return barePart + (1 - barePart) * ((position + 1) / limb.commits.length);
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
