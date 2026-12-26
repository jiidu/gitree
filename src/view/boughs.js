/**
 * A long history does not fit on one limb as leaves. It is divided into boughs instead: side limbs that each carry
 * one stretch of the history, and that are divided again as long as they are too crowded. Together they make the
 * crown of a large tree. A bough is not a git branch, only a part of the limb it grows from.
 */
import { createBends, growLimb, pointAt, randomFrom, shareAlong } from './curves.js';

export const BOUGH_BARE_PART = 0.15;

// A limb gets boughs when its commits would be closer to each other than this, in world units.
const MIN_COMMIT_SPACING = 7;
const MIN_COMMITS_TO_DIVIDE = 40;
const MAX_LEVELS = 3;

const COMMITS_PER_SMALL_BOUGH = 12;
const MIN_BOUGH_SPACING = 40;
const BOUGH_SPACING_SHARE = 0.02; // of the length of the parent

const BOUGH_BASE_LENGTH = 45;
const BOUGH_LENGTH_PER_COMMIT = 17;
// Large trees have over a thousand boughs, so each is drawn with fewer points than a limb.
const BOUGH_SAMPLES = 14;
const MAX_LENGTH_OF_PARENT = 0.44;

// Boughs spread wide at the bottom of the crown and rise steeply at its top. See `fanPosition` in curves.js.
const LOWEST_FAN_POSITION = -1.3;
const HIGHEST_FAN_POSITION = 2;

const LOWEST_SHARE = 0.18;
const SMALLEST_PROFILE = 0.22;

export function needsBoughs(commitCount, length) {
  return commitCount >= MIN_COMMITS_TO_DIVIDE && length / commitCount < MIN_COMMIT_SPACING;
}

/**
 * How wide the crown is at a height from 0 to 1, as a share of its widest place: rather wide at the bottom, widest
 * a little below the middle, and round at the top.
 */
export function crownProfile(height) {
  const angle = Math.PI * (LOWEST_SHARE + (1 - LOWEST_SHARE) * height);
  return Math.max(Math.sin(angle) ** 0.7, SMALLEST_PROFILE);
}

/**
 * Adds the boughs of one shape, and the boughs of those, to the end of `shapes`.
 * `commits` is a list of { commitIndex, fraction }: the commits to move and their places on the shape.
 */
export function growBoughs(shapes, parentId, commits, level = 1) {
  const parent = shapes[parentId];
  if (level > MAX_LEVELS || !needsBoughs(commits.length, parent.length)) {
    return;
  }
  const spacing = Math.max(MIN_BOUGH_SPACING, parent.length * BOUGH_SPACING_SHARE);
  const boughCount = Math.min(
    Math.floor(parent.length / spacing),
    Math.ceil(commits.length / COMMITS_PER_SMALL_BOUGH)
  );

  for (let number = 0; number < boughCount; number++) {
    const start = Math.round((number * commits.length) / boughCount);
    const end = Math.round(((number + 1) * commits.length) / boughCount);
    const stretch = commits.slice(start, end);
    const bough = createBough(parent, parentId, stretch, number);
    const boughId = shapes.push(bough) - 1;
    const placesOnBough = stretch.map(({ commitIndex }, position) => ({
      commitIndex,
      fraction: shareAlong(position, stretch.length, BOUGH_BARE_PART),
    }));
    growBoughs(shapes, boughId, placesOnBough, level + 1);
  }
}

function createBough(parent, parentId, commits, number) {
  // The bough starts where its first commit would be, so that it appears at the right moment of the history.
  const forkFraction = commits[0].fraction;
  const name = `${parent.limb.name}:${parentId}:${number}`;
  const seed = randomFrom(name);
  const maxLength = parent.length * MAX_LENGTH_OF_PARENT * crownProfile(forkFraction);
  const wantedLength = BOUGH_BASE_LENGTH + BOUGH_LENGTH_PER_COMMIT * commits.length;
  const length = Math.min(wantedLength, maxLength) * (0.8 + 0.35 * seed);
  const fork = {
    side: number % 2 === 0 ? 1 : -1,
    fanPosition: LOWEST_FAN_POSITION + (HIGHEST_FAN_POSITION - LOWEST_FAN_POSITION) * forkFraction,
  };
  return {
    level: parent.level + 1,
    limb: parent.limb,
    commits: commits.map(({ commitIndex }) => commitIndex),
    isBough: true,
    points: growLimb(
      pointAt(parent.points, forkFraction),
      length,
      fork,
      seed,
      createBends(name, length),
      BOUGH_SAMPLES
    ),
    length,
    forkFraction,
    parentId,
  };
}
