/** Works out what the tree looks like at one moment of its history: which commits exist and how thick limbs are. */
import { BOUGH_BARE_PART } from './boughs.js';
import { pointAt, randomFrom, shareAlong } from './curves.js';
import { commitFraction } from './layout.js';
import { Wind } from './wind.js';

const LIMB_BASE_WIDTH = 2;
const LIMB_WIDTH_PER_ROOT_COMMIT = 2.1;
const MAX_WIDTH_OF_PARENT = 0.75;
const TIP_WIDTH = 1.4;

export const LEAF_LENGTH = 17;
// Where commits are packed tightly, their leaves spread out on twigs until each has about this much room,
// measured in leaf lengths squared.
const LEAF_ROOM = 0.35;

export class TreeScene {
  constructor(history, limbs, layout) {
    this.history = history;
    this.limbs = limbs;
    this.layout = layout;
    this.wind = new Wind(layout.trunkLength);
    this.commitPlaces = this.placeCommits();
    this.setVisibleCount(history.commits.length);
  }

  /**
   * The point and leaf direction of each commit. The point never moves while the tree grows.
   * Boughs come after the limbs they grow from, so a commit ends up on the last and smallest one that has it.
   */
  placeCommits() {
    const places = new Array(this.history.commits.length);
    this.layout.shapes.forEach((shape, shapeIndex) => {
      const { limb, commits, points, length } = shape;
      const roomPerCommit = length / Math.max(commits.length, 1);
      const longestTwig = Math.max((LEAF_ROOM * LEAF_LENGTH ** 2) / roomPerCommit - LEAF_LENGTH / 2, 0);
      commits.forEach((commitIndex, position) => {
        const fraction = shapeFraction(shape, position);
        const point = pointAt(points, fraction);
        const side = position % 2 === 0 ? 1 : -1;
        const seed = randomFrom(this.history.commits[commitIndex].hash);
        const isTip = position === commits.length - 1;
        places[commitIndex] = {
          limb,
          shapeIndex,
          fraction,
          side,
          seed,
          twigLength: longestTwig * seed,
          x: point.x,
          y: point.y,
          lean: point.lean,
          leafLean: isTip ? point.lean : point.lean + side * 0.95,
          isMerge: this.history.commits[commitIndex].parents.length > 1,
        };
      });
    });
    return places;
  }

  setVisibleCount(visibleCount) {
    this.visibleCount = visibleCount;
    // Limbs first, each at the index of its id, and then the boughs.
    this.woodViews = this.layout.shapes.map(shape => this.createView(shape));
    this.limbViews = this.woodViews.slice(0, this.limbs.length);
    this.addWeightToParents();
    this.setWidths();
  }

  createView(shape) {
    const { limb, commits } = shape;
    const visibleCommits = countBelow(commits, this.visibleCount);
    const isSprout = commits.length === 0;
    const isVisible = isSprout ? limb.forkCommit < this.visibleCount : visibleCommits > 0;
    const isComplete = visibleCommits === commits.length;
    return {
      shape,
      limb,
      isVisible,
      isComplete,
      endFraction: isComplete ? 1 : shapeFraction(shape, visibleCommits - 1),
      weight: visibleCommits,
      baseWidth: 0,
    };
  }

  addWeightToParents() {
    // Children come after their parents, so going backwards sums whole subtrees. The commits of boughs are
    // already counted in their limbs.
    for (const view of [...this.limbViews].reverse()) {
      if (view.shape.parentId !== null) {
        this.limbViews[view.shape.parentId].weight += view.weight;
      }
    }
  }

  setWidths() {
    for (const view of this.woodViews) {
      view.baseWidth = LIMB_BASE_WIDTH + LIMB_WIDTH_PER_ROOT_COMMIT * Math.sqrt(view.weight);
      if (view.shape.parentId !== null) {
        const parentWidth = this.widthAt(this.woodViews[view.shape.parentId], view.shape.forkFraction);
        view.baseWidth = Math.min(view.baseWidth, Math.max(parentWidth * MAX_WIDTH_OF_PARENT, TIP_WIDTH));
      }
    }
  }

  widthAt(view, fraction) {
    const left = Math.max(1 - fraction / view.endFraction, 0);
    return TIP_WIDTH + Math.max(view.baseWidth - TIP_WIDTH, 0) * left ** 0.8;
  }

  isCommitVisible(commitIndex) {
    return commitIndex < this.visibleCount;
  }

  /** Where a point of the still tree is right now in the wind. */
  sway(point) {
    const offset = this.wind.offsetAt(point);
    return { ...point, x: point.x + offset.x, y: point.y + offset.y };
  }

  limbPoint(view, fraction) {
    return this.sway(pointAt(view.shape.points, fraction));
  }

  /** The point of a commit in the middle of the wood. */
  commitPoint(commitIndex) {
    const { x, y } = this.commitPlaces[commitIndex];
    return this.sway({ x, y });
  }

  /** Where the twig of a commit starts: on the bark, not in the middle of the wood. */
  barkPoint(commitIndex) {
    const place = this.commitPlaces[commitIndex];
    const { x, y } = this.commitPoint(commitIndex);
    const halfWidth = this.widthAt(this.woodViews[place.shapeIndex], place.fraction) / 2;
    return {
      x: x + Math.cos(place.lean) * place.side * halfWidth,
      y: y + Math.sin(place.lean) * place.side * halfWidth,
    };
  }

  /** Where the leaf of a commit is: it starts at the end of its twig, which often has no length at all. */
  leafPlace(commitIndex) {
    const { leafLean, twigLength, seed } = this.commitPlaces[commitIndex];
    const bark = this.barkPoint(commitIndex);
    const base = { x: bark.x + Math.sin(leafLean) * twigLength, y: bark.y - Math.cos(leafLean) * twigLength };
    return { bark, base, lean: leafLean + this.wind.flutterAt(seed) };
  }

  /** The middle of a commit's leaf, or of its knot when it is a merge. */
  commitCenter(commitIndex) {
    if (this.commitPlaces[commitIndex].isMerge) {
      return this.commitPoint(commitIndex);
    }
    const { base, lean } = this.leafPlace(commitIndex);
    return {
      x: base.x + (Math.sin(lean) * LEAF_LENGTH) / 2,
      y: base.y - (Math.cos(lean) * LEAF_LENGTH) / 2,
    };
  }

  /** The visible commit closest to a world point, or null when none is within `maxDistance`. */
  findCommitNear(worldPoint, maxDistance) {
    let nearest = null;
    let nearestDistance = maxDistance;
    for (let commitIndex = 0; commitIndex < this.visibleCount; commitIndex++) {
      const center = this.commitCenter(commitIndex);
      const distance = Math.hypot(center.x - worldPoint.x, center.y - worldPoint.y);
      if (distance < nearestDistance) {
        nearest = commitIndex;
        nearestDistance = distance;
      }
    }
    return nearest;
  }
}

function shapeFraction(shape, position) {
  return shape.isBough
    ? shareAlong(position, shape.commits.length, BOUGH_BARE_PART)
    : commitFraction(shape.limb, position);
}

/** How many numbers in a sorted list are smaller than the limit. */
function countBelow(sortedNumbers, limit) {
  let low = 0;
  let high = sortedNumbers.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (sortedNumbers[middle] < limit) {
      low = middle + 1;
    } else {
      high = middle;
    }
  }
  return low;
}
