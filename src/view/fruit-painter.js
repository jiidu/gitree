/** Fruit: a merged branch bears an apple, and every tagged commit a golden pear. */
const APPLE_RADIUS = 6;
const PEAR_RADIUS = 6;
// Large trees bear hundreds of apples and seen from afar those must not hide the tree. Tags are fewer.
const MIN_APPLE_SCREEN_RADIUS = 1.4;
const MIN_PEAR_SCREEN_RADIUS = 2.5;
// The apple hangs a little before the end of the limb, clear of the leaf and the bud at the tip.
const APPLE_PLACE = 0.8;
// Fruit swings on its stalk more than a leaf turns.
const SWING = 1.6;

/** Paints the stalk, turned by the wind, and returns the middle of the fruit that hangs from it. */
function paintStalk(context, from, radius, swing, theme) {
  const length = radius * 1.7;
  const center = { x: from.x + Math.sin(swing) * length, y: from.y + Math.cos(swing) * length };
  context.beginPath();
  context.moveTo(from.x, from.y);
  context.lineTo(center.x, center.y);
  context.lineWidth = radius * 0.25;
  context.strokeStyle = theme.woodLight;
  context.stroke();
  return center;
}

function fillWithEdge(context, radius, fill, theme) {
  context.lineWidth = radius * 0.3;
  context.strokeStyle = theme.sky;
  context.stroke();
  context.fillStyle = fill;
  context.fill();
}

function paintApple(context, from, radius, swing, theme) {
  const { x, y } = paintStalk(context, from, radius, swing, theme);
  context.beginPath();
  const curves = [
    [0.45, -1.15, 1.2, -0.85, 1.05, 0.05],
    [0.95, 0.75, 0.45, 1.1, 0, 0.88],
    [-0.45, 1.1, -0.95, 0.75, -1.05, 0.05],
    [-1.2, -0.85, -0.45, -1.15, 0, -0.6],
  ];
  context.moveTo(x, y - radius * 0.6);
  for (const curve of curves) {
    // The numbers are pairs of x and y in shares of the radius.
    const coordinates = curve.map((value, index) => (index % 2 === 0 ? x : y) + value * radius);
    context.bezierCurveTo(...coordinates);
  }
  fillWithEdge(context, radius, theme.apple, theme);
}

function paintPear(context, from, radius, swing, theme) {
  const { x, y } = paintStalk(context, from, radius, swing, theme);
  context.beginPath();
  context.moveTo(x, y - radius * 1.3);
  context.bezierCurveTo(
    x + radius * 0.9,
    y - radius * 1.2,
    x + radius * 0.4,
    y - radius * 0.4,
    x + radius,
    y
  );
  context.bezierCurveTo(
    x + radius * 1.4,
    y + radius * 1.3,
    x - radius * 1.4,
    y + radius * 1.3,
    x - radius,
    y
  );
  context.bezierCurveTo(
    x - radius * 0.4,
    y - radius * 0.4,
    x - radius * 0.9,
    y - radius * 1.2,
    x,
    y - radius * 1.3
  );
  fillWithEdge(context, radius, theme.tag, theme);
}

export function paintFruit(context, camera, scene, theme) {
  const appleRadius = Math.max(APPLE_RADIUS, MIN_APPLE_SCREEN_RADIUS / camera.scale);
  const pearRadius = Math.max(PEAR_RADIUS, MIN_PEAR_SCREEN_RADIUS / camera.scale);
  const swingOf = commitIndex => scene.wind.flutterAt(scene.commitPlaces[commitIndex].seed) * SWING;
  for (const view of scene.limbViews) {
    const { limb } = view;
    // The apple ripens at the moment of the merge, not when the last commit was made.
    if (limb.mergeCommit !== null && scene.isCommitVisible(limb.mergeCommit)) {
      const place = scene.limbPoint(view, APPLE_PLACE);
      paintApple(context, place, appleRadius, swingOf(limb.mergeCommit), theme);
    }
    for (const commitIndex of limb.tagsByCommit.keys()) {
      if (scene.isCommitVisible(commitIndex)) {
        paintPear(context, scene.barkPoint(commitIndex), pearRadius, swingOf(commitIndex), theme);
      }
    }
  }
}
