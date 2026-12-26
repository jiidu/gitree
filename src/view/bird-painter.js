/** Draws the birds. The shapes are in a bird's own units: it looks right and its feet are at (0, 0). */

// One unit is one world unit, but never less than this many pixels: a bird has to be recognisable from afar.
const MIN_SCREEN_SCALE = 0.85;
const WING_BEATS_PER_SECOND = 5;
const TAU = Math.PI * 2;

/** The middle of the bird is this much above its feet. */
export const BIRD_CENTER_HEIGHT = 9;

export function birdScale(camera) {
  return Math.max(1, MIN_SCREEN_SCALE / camera.scale);
}

export function paintBirds(context, camera, scene, flock, theme, now) {
  const scale = birdScale(camera);
  for (const bird of flock.birds) {
    context.save();
    const { x, y } = scene.sway({ x: bird.x, y: bird.y });
    context.translate(x, y);
    context.scale(scale * bird.facing, scale);
    paintBird(context, theme, bird.isFlying ? wingPosition(now) : null);
    context.restore();
  }
}

/** From -1 (down) to 1 (up). */
function wingPosition(now) {
  return Math.sin((now / 1000) * WING_BEATS_PER_SECOND * TAU);
}

function fillEllipse(context, x, y, radiusX, radiusY, rotation, color) {
  context.beginPath();
  context.ellipse(x, y, radiusX, radiusY, rotation, 0, TAU);
  context.fillStyle = color;
  context.fill();
}

function fillPolygon(context, points, color) {
  context.beginPath();
  points.forEach(([x, y]) => context.lineTo(x, y));
  context.closePath();
  context.fillStyle = color;
  context.fill();
}

/** `wing` is null for a sitting bird, whose wing is folded. */
function paintBird(context, theme, wing) {
  const isSitting = wing === null;
  if (isSitting) {
    context.beginPath();
    context.moveTo(-1, -4);
    context.lineTo(-1, 0);
    context.moveTo(2, -4);
    context.lineTo(2, 0);
    context.lineWidth = 0.9;
    context.strokeStyle = theme.tag;
    context.stroke();
  }

  const tail = [
    [-5, -9],
    [-15, -6],
    [-14, -3.5],
    [-4, -5],
  ];
  fillPolygon(context, tail, theme.bird);
  fillEllipse(context, 0, -8, 7.5, 5, -0.35, theme.bird);
  fillEllipse(context, 3, -7, 4.4, 3.6, -0.6, theme.birdBreast);
  fillEllipse(context, 6, -13, 3.8, 3.6, 0, theme.bird);
  const beak = [
    [9.2, -14.2],
    [13, -12.6],
    [9.2, -11.6],
  ];
  fillPolygon(context, beak, theme.tag);
  fillEllipse(context, 7.2, -13.8, 0.9, 0.9, 0, theme.sky);

  if (isSitting) {
    fillEllipse(context, -3, -8.5, 6, 2.8, -0.15, theme.birdWing);
  } else {
    const raisedWing = [
      [3, -10],
      [-2, -10 - 14 * wing],
      [-8, -10 - 11 * wing],
      [-5, -8],
    ];
    fillPolygon(context, raisedWing, theme.birdWing);
  }
}
