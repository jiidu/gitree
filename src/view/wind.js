/**
 * Moves the tree in the wind. The wind is a field: how far a point moves depends only on where it is. Everything
 * that touches in the still tree therefore keeps touching while it sways, without knowing about each other.
 */

// Distances are shares of the trunk's length.
const TRUNK_SWAY = 0.011;
const LIMB_SWAY = 0.006;
const LIMB_BOB = 0.022;
// Below this height even wide limbs move less, and at the ground nothing moves.
const FULL_BOB_HEIGHT = 0.25;

// Radians.
const LEAF_FLUTTER = 0.24;
const LEAF_SHIVER = 0.08;

const SECONDS_TO_RISE = 1.5;
const MAX_STEP_SECONDS = 0.1;
const TAU = Math.PI * 2;

const STILL = Object.freeze({ x: 0, y: 0 });

export class Wind {
  constructor(treeSize) {
    this.treeSize = treeSize;
    this.isOn = false;
    this.strength = 0;
    this.seconds = 0;
    this.lastStepAt = null;
  }

  /** The tree still moves for a moment after the wind is turned off. */
  get isMoving() {
    return this.isOn || this.strength > 0;
  }

  /** No point ever moves further than this. */
  get maxOffset() {
    return this.treeSize * (TRUNK_SWAY * 2 + LIMB_SWAY + LIMB_BOB) * this.strength;
  }

  /** `now` is in milliseconds. */
  step(now) {
    const elapsed = this.lastStepAt === null ? 0 : (now - this.lastStepAt) / 1000;
    const seconds = Math.min(elapsed, MAX_STEP_SECONDS);
    this.lastStepAt = now;
    this.seconds += seconds;
    const change = (this.isOn ? 1 : -1) * (seconds / SECONDS_TO_RISE);
    this.strength = Math.min(Math.max(this.strength + change, 0), 1);
  }

  /** The wind comes in gusts: between 0.3 and 1. */
  get gust() {
    return 0.65 + 0.2 * Math.sin(this.seconds * 0.43) + 0.15 * Math.sin(this.seconds * 0.97);
  }

  offsetAt({ x, y }) {
    if (this.strength === 0 || y >= 0) {
      return STILL;
    }
    const height = Math.min(-y / this.treeSize, 1.5);
    const distance = x / this.treeSize;
    const force = this.treeSize * this.strength * this.gust;
    const time = this.seconds;

    // The trunk leans with the wind and swings around that, the top more than the bottom.
    const trunkSway = TRUNK_SWAY * height ** 1.5 * (0.4 + Math.sin(time * 1.1 - height * 1.5)) * 0.75;
    // The phase changes from place to place, so that limbs do not all move together.
    const limbSway = LIMB_SWAY * height * Math.sin(time * 1.9 + distance * 7 + height * 5) * 0.65;
    const bobHeight = Math.min(height / FULL_BOB_HEIGHT, 1);
    const reach = Math.min(Math.abs(distance), 1);
    const limbBob = LIMB_BOB * bobHeight * reach * Math.sin(time * 1.4 + distance * 5 + height * 3);
    return { x: force * (trunkSway + limbSway), y: force * limbBob };
  }

  /** How much a leaf or a fruit turns. The seed (0–1) gives each one its own rhythm. */
  flutterAt(seed) {
    if (this.strength === 0) {
      return 0;
    }
    const slow = LEAF_FLUTTER * Math.sin(this.seconds * (2.4 + seed) + seed * TAU);
    const fast = LEAF_SHIVER * Math.sin(this.seconds * 7 + seed * 40);
    return this.strength * this.gust * (slow + fast);
  }
}
