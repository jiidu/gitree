/**
 * The birds of the tree. Each one is an author who has been active lately, and it sits by that author's newest
 * commit. When time moves on or the author commits elsewhere, the bird flies to the new place.
 */
import { pointAt } from './curves.js';

const DEFAULT_MAX_BIRDS = 5;

// Distances and speeds are shares of the trunk's length, so that birds behave alike in trees of all sizes.
const PERCH_SPACING = 0.045;
const MIN_SPEED = 0.12; // per second
const APPROACH_RATE = 1.6; // the share of the remaining way flown in a second, which slows the bird down for landing
const OUTING_DISTANCE = 0.22;
const START_DISTANCE = 0.7;

// A pause in drawing, such as a hidden tab, must not make the birds jump.
const MAX_STEP_SECONDS = 0.05;
// Limbs steeper than this are held from the side, because there is no top to sit on.
const STEEP_LEAN = 0.4;
const SLIDE_STEP = 0.04;

export class Flock {
  constructor(scene, { maxBirds = DEFAULT_MAX_BIRDS, random = Math.random } = {}) {
    this.maxBirds = maxBirds;
    this.scene = scene;
    this.random = random;
    this.size = scene.layout.trunkLength;
    this.birds = [];
    this.lastStepAt = null;
    this.chooseTargets();
  }

  /** Call this whenever the visible moment of the history changes. */
  chooseTargets() {
    const newestCommits = this.findNewestCommits();
    const takenPerches = [];
    const birds = [];
    for (const [author, commitIndex] of newestCommits) {
      const bird = this.birds.find(candidate => candidate.author === author) ?? this.createBird(author);
      bird.commitIndex = commitIndex;
      bird.perch = this.findFreePerch(commitIndex, takenPerches);
      takenPerches.push(bird.perch);
      birds.push(bird);
    }
    this.birds = birds;
  }

  /** The latest commit of each of the authors who committed last, newest first. */
  findNewestCommits() {
    const newestCommits = new Map();
    for (let index = this.scene.visibleCount - 1; index >= 0 && newestCommits.size < this.maxBirds; index--) {
      const { author } = this.scene.history.commits[index];
      if (!newestCommits.has(author)) {
        newestCommits.set(author, index);
      }
    }
    return newestCommits;
  }

  /** New birds arrive from the sky on either side. */
  createBird(author) {
    const side = this.random() < 0.5 ? -1 : 1;
    return {
      author,
      x: side * this.size * START_DISTANCE,
      y: -this.size * (0.6 + 0.5 * this.random()),
      facing: -side,
      isFlying: true,
      outing: null,
    };
  }

  /** Slides down along the limb until there is room beside the other birds. */
  findFreePerch(commitIndex, takenPerches) {
    const { shapeIndex, fraction } = this.scene.commitPlaces[commitIndex];
    const spacing = this.size * PERCH_SPACING;
    let perch = this.perchAt(shapeIndex, fraction);
    for (let place = fraction - SLIDE_STEP; place > 0; place -= SLIDE_STEP) {
      const isFree = takenPerches.every(other => Math.hypot(other.x - perch.x, other.y - perch.y) >= spacing);
      if (isFree) {
        break;
      }
      perch = this.perchAt(shapeIndex, place);
    }
    return perch;
  }

  perchAt(shapeIndex, fraction) {
    const view = this.scene.woodViews[shapeIndex];
    const { x, y, lean } = pointAt(view.shape.points, fraction);
    const halfWidth = this.scene.widthAt(view, fraction) / 2;
    if (Math.abs(lean) < STEEP_LEAN) {
      return { x: x + halfWidth, y };
    }
    // The upper side of the limb is on its left when it leans right, and the other way round.
    const upperSide = lean > 0 ? -1 : 1;
    return { x: x + Math.cos(lean) * halfWidth * upperSide, y: y + Math.sin(lean) * halfWidth * upperSide };
  }

  get isMoving() {
    return this.birds.some(bird => bird.isFlying);
  }

  /** Moves every bird towards its place. `now` is in milliseconds. */
  step(now) {
    const elapsed = this.lastStepAt === null ? 0 : (now - this.lastStepAt) / 1000;
    const seconds = Math.min(elapsed, MAX_STEP_SECONDS);
    this.lastStepAt = now;
    this.birds.forEach(bird => this.moveBird(bird, seconds));
  }

  moveBird(bird, seconds) {
    const target = bird.outing ?? bird.perch;
    const deltaX = target.x - bird.x;
    const deltaY = target.y - bird.y;
    const distance = Math.hypot(deltaX, deltaY);
    const reach = Math.max(distance * APPROACH_RATE, this.size * MIN_SPEED) * seconds;

    if (distance > reach) {
      bird.x += (deltaX / distance) * reach;
      bird.y += (deltaY / distance) * reach;
      bird.facing = Math.sign(deltaX) || bird.facing;
      bird.isFlying = true;
      return;
    }
    bird.x = target.x;
    bird.y = target.y;
    bird.isFlying = bird.outing !== null;
    bird.outing = null;
  }

  /** Puts all birds in their places at once, for those who do not want animations. */
  land() {
    for (const bird of this.birds) {
      Object.assign(bird, { x: bird.perch.x, y: bird.perch.y, isFlying: false, outing: null });
    }
  }

  /** Sends one resting bird for a short flight, after which it comes back. */
  startOuting() {
    const resting = this.birds.filter(bird => !bird.isFlying);
    if (resting.length === 0) {
      return;
    }
    const bird = resting[Math.floor(this.random() * resting.length)];
    const direction = (this.random() - 0.5) * Math.PI;
    const distance = this.size * OUTING_DISTANCE;
    bird.outing = {
      x: bird.x + Math.sin(direction) * distance,
      y: bird.y - Math.cos(direction) * distance,
    };
    bird.isFlying = true;
  }

  findBirdNear(worldPoint, maxDistance) {
    const distanceTo = bird => {
      const { x, y } = this.scene.sway({ x: bird.x, y: bird.y });
      return Math.hypot(x - worldPoint.x, y - worldPoint.y);
    };
    return this.birds.find(bird => distanceTo(bird) < maxDistance) ?? null;
  }
}
