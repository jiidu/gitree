/** The curves that all wood in the tree is made of. "Lean" is an angle from straight up, positive to the right. */

const DEGREE = Math.PI / 180;

export const LIMB_SAMPLES = 36;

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
const SLIGHT_BEND = 6 * DEGREE;
const STRONG_BEND = 18 * DEGREE;
const STRONG_BEND_SHARE = 0.25;
// Short limbs have no room for big turns.
const FULL_BEND_LENGTH = 220;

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
export function createBends(name, length) {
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
export function growCurve(start, length, samples, leanAt) {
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

/** Grows a side limb from a point of another one. `fork.fanPosition` makes it steeper, negative values flatter. */
export function growLimb(start, length, fork, seed, bendAt, samples = LIMB_SAMPLES) {
  const angle = FORK_ANGLE - fork.fanPosition * FAN_STEP + (seed - 0.5) * 2 * FORK_ANGLE_VARIATION;
  const wantedLean = start.lean + fork.side * Math.max(angle, MIN_FORK_ANGLE);
  const lean = Math.min(Math.max(wantedLean, -MAX_LEAN), MAX_LEAN);

  return growCurve(
    start,
    length,
    samples,
    share => lean * (1 - (1 - LEAN_LEFT_AT_END) * share) + bendAt(share)
  );
}

/** How far along its curve the commit at `position` of `count` is, when the start of the curve is left bare. */
export function shareAlong(position, count, barePart) {
  return barePart + (1 - barePart) * ((position + 1) / count);
}
