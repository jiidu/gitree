/** Draws a TreeScene on a canvas. Holds no state of its own besides the canvas. */
import { paintBirds } from './bird-painter.js';
import { paintFruit } from './fruit-painter.js';

import { paintLabels, paintTreeName } from './labels.js';
import { LEAF_LENGTH } from './tree-scene.js';

const LEAF_WIDTH = 8.5;
const TWIG_WIDTH = 0.8;
// Zoomed far out, leaves are drawn larger than life so that the foliage does not vanish.
const MIN_LEAF_SCREEN_LENGTH = 3.2;
// In a forest seen from afar the names of the trees are enough.
const FOREST_BRANCH_NAMES_MIN_SCALE = 0.6;
const DIMMED_ALPHA = 0.13;

// The light on thinner wood than this could not be seen.
const MIN_LIT_SCREEN_WIDTH = 2;

const KNOT_RADIUS = 2.6;
const END_MARK_RADIUS = 4.5;
const MIN_MARK_SCREEN_RADIUS = 2.5;

const ROOT_BASE_WIDTH = 0.5; // as a share of the trunk's width
const TAU = Math.PI * 2;

/**
 * `marks` tells what the user has pointed out:
 *   hoveredCommit, selectedCommit: commit index or null
 *   selectedLimb: limb or null
 *   author: name of the only author whose leaves are shown in full colour, or null
 */
export function paintTree(context, { size, camera, scene, flock, theme, marks, now }) {
  clear(context, size);
  useWorldUnits(context, size, camera);
  paintGround(context, camera, size, theme, 0, Infinity);
  paintScene(context, { size, camera, scene, flock, theme, marks, now });
  useScreenUnits(context, size);
  paintLabels(context, size, camera, scene, theme, marks.selectedLimb);
}

/** Paints many trees standing in rows. See forest.js for what a forest is. */
export function paintForest(context, { size, camera, forest, theme, now }) {
  clear(context, size);
  useWorldUnits(context, size, camera);
  const lastRow = forest.rows.at(-1);
  for (const row of forest.rows) {
    paintGround(context, camera, size, theme, row.y, row === lastRow ? Infinity : row.groundHeight);
  }

  const nothingMarked = { hoveredCommit: null, selectedCommit: null, selectedLimb: null, author: null };
  const treesOnScreen = forest.trees.filter(tree => isTreeOnScreen(tree, camera, size));
  for (const { x, y, scene, flock } of treesOnScreen) {
    const treeCamera = camera.shifted(x, y);
    useWorldUnits(context, size, treeCamera);
    paintScene(context, { size, camera: treeCamera, scene, flock, theme, marks: nothingMarked, now });
  }

  useScreenUnits(context, size);
  for (const tree of treesOnScreen) {
    const treeCamera = camera.shifted(tree.x, tree.y);
    if (camera.scale >= FOREST_BRANCH_NAMES_MIN_SCALE) {
      paintLabels(context, size, treeCamera, tree.scene, theme, null);
    }
    paintTreeName(context, treeCamera, tree, theme);
  }
}

function isTreeOnScreen(tree, camera, size) {
  const topLeft = camera.toWorld(0, 0);
  const bottomRight = camera.toWorld(size.width, size.height);
  const halfWidth = tree.width / 2;
  return (
    tree.x + halfWidth > topLeft.x &&
    tree.x - halfWidth < bottomRight.x &&
    tree.y + tree.groundHeight > topLeft.y &&
    tree.y - tree.height < bottomRight.y
  );
}

function clear(context, size) {
  useScreenUnits(context, size);
  context.clearRect(0, 0, size.width, size.height);
}

function useScreenUnits(context, { pixelRatio }) {
  context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
}

function useWorldUnits(context, { pixelRatio }, camera) {
  const scale = camera.scale * pixelRatio;
  context.setTransform(scale, 0, 0, scale, -camera.x * scale, -camera.y * scale);
  context.lineCap = 'round';
  context.lineJoin = 'round';
}

function paintScene(context, { size, camera, scene, flock, theme, marks, now }) {
  paintRoots(context, scene, theme);
  paintLimbs(context, camera, scene, theme, marks.selectedLimb);
  paintLeaves(context, camera, size, scene, theme, marks.author);
  paintEndMarks(context, camera, scene, theme);
  paintFruit(context, camera, scene, theme);
  paintMergePath(context, camera, scene, theme, marks.selectedLimb);
  paintPointedCommits(context, camera, scene, theme, marks);
  paintBirds(context, camera, scene, flock, theme, now);
}

/** Paints the ground from `top` down to the given height, or to the edge of the screen when that comes first. */
function paintGround(context, camera, size, theme, top, height) {
  const screenBottom = camera.y + size.height / camera.scale;
  const visibleHeight = Math.min(height, screenBottom - top);
  if (visibleHeight > 0) {
    context.fillStyle = theme.ground;
    context.fillRect(camera.x, top, size.width / camera.scale, visibleHeight);
  }
}

/** Fills a shape that follows the points and has the given width at each of them. */
function fillTapered(context, points, widths) {
  const offsetPoint = (index, side) => {
    const { x, y, lean } = points[index];
    const distance = (side * widths[index]) / 2;
    return [x + Math.cos(lean) * distance, y + Math.sin(lean) * distance];
  };
  context.beginPath();
  context.moveTo(...offsetPoint(0, -1));
  for (let i = 1; i < points.length; i++) {
    context.lineTo(...offsetPoint(i, -1));
  }
  for (let i = points.length - 1; i >= 0; i--) {
    context.lineTo(...offsetPoint(i, 1));
  }
  context.closePath();
  context.fill();
}

function paintRoots(context, scene, theme) {
  const trunkWidth = scene.limbViews[0].baseWidth;
  context.fillStyle = theme.root;
  for (const root of scene.layout.roots) {
    const baseWidth = trunkWidth * ROOT_BASE_WIDTH * (0.4 + 0.6 * root.share);
    const last = root.points.length - 1;
    fillTapered(
      context,
      root.points,
      root.points.map((_, index) => 1.5 + baseWidth * (1 - index / last))
    );
  }
}

function limbOutline(scene, view) {
  const samples = view.shape.points.length - 1;
  const points = [];
  const widths = [];
  for (let i = 0; i <= samples; i++) {
    const fraction = (i / samples) * view.endFraction;
    points.push(scene.limbPoint(view, fraction));
    widths.push(scene.widthAt(view, fraction));
  }
  return { points, widths };
}

function paintLimbs(context, camera, scene, theme, selectedLimb) {
  // Children first: the parent then covers the joints.
  for (const view of [...scene.woodViews].reverse()) {
    if (!view.isVisible) {
      continue;
    }
    const { points, widths } = limbOutline(scene, view);
    context.fillStyle = view.limb === selectedLimb ? theme.accent : theme.wood;
    fillTapered(context, points, widths);

    const isWideEnoughForLight = view.baseWidth * camera.scale > MIN_LIT_SCREEN_WIDTH;
    if (view.limb !== selectedLimb && isWideEnoughForLight) {
      // A narrow lighter stripe on the left side gives the wood some roundness.
      const litPoints = points.map((point, index) => ({
        ...point,
        x: point.x - Math.cos(point.lean) * widths[index] * 0.2,
        y: point.y - Math.sin(point.lean) * widths[index] * 0.2,
      }));
      context.fillStyle = theme.woodLight;
      fillTapered(
        context,
        litPoints,
        widths.map(width => width * 0.25)
      );
    }
  }
}

function addLeaf(path, base, lean, length) {
  const width = (length / LEAF_LENGTH) * LEAF_WIDTH;
  const alongX = Math.sin(lean);
  const alongY = -Math.cos(lean);
  const tipX = base.x + alongX * length;
  const tipY = base.y + alongY * length;
  const middleX = base.x + alongX * length * 0.45;
  const middleY = base.y + alongY * length * 0.45;
  path.moveTo(base.x, base.y);
  path.quadraticCurveTo(middleX - alongY * width, middleY + alongX * width, tipX, tipY);
  path.quadraticCurveTo(middleX + alongY * width, middleY - alongX * width, base.x, base.y);
}

/** Every ordinary commit is one leaf. Merge commits are knots in the wood. */
function paintLeaves(context, camera, size, scene, theme, author) {
  const leafLength = Math.max(LEAF_LENGTH, MIN_LEAF_SCREEN_LENGTH / camera.scale);
  // Places are those of the still tree, so the margin has room for both a leaf and the wind.
  const margin = (LEAF_LENGTH * 2 + scene.wind.maxOffset) * camera.scale;
  const topLeft = camera.toWorld(-margin, -margin);
  const bottomRight = camera.toWorld(size.width + margin, size.height + margin);

  // Collecting the leaves of one style into one path keeps tens of thousands of them fast to draw.
  const paths = new Map();
  const pathFor = (state, isDimmed) => {
    const key = `${state} ${isDimmed}`;
    if (!paths.has(key)) {
      paths.set(key, { state, isDimmed, path: new Path2D() });
    }
    return paths.get(key).path;
  };
  const knots = new Path2D();
  const twigs = new Path2D();

  for (let commitIndex = 0; commitIndex < scene.visibleCount; commitIndex++) {
    const place = scene.commitPlaces[commitIndex];
    const isOnScreen =
      place.x > topLeft.x && place.x < bottomRight.x && place.y > topLeft.y && place.y < bottomRight.y;
    if (!isOnScreen) {
      continue;
    }
    if (place.isMerge) {
      const { x, y } = scene.commitPoint(commitIndex);
      knots.moveTo(x + KNOT_RADIUS, y);
      knots.arc(x, y, KNOT_RADIUS, 0, TAU);
      continue;
    }
    const isDimmed = author !== null && scene.history.commits[commitIndex].author !== author;
    const { bark, base, lean } = scene.leafPlace(commitIndex);
    if (place.twigLength > 0) {
      twigs.moveTo(bark.x, bark.y);
      twigs.lineTo(base.x, base.y);
    }
    addLeaf(pathFor(place.limb.state, isDimmed), base, lean, leafLength);
  }

  context.lineWidth = TWIG_WIDTH;
  context.strokeStyle = theme.woodLight;
  context.stroke(twigs);
  context.fillStyle = theme.woodLight;
  context.fill(knots);
  for (const { state, isDimmed, path } of paths.values()) {
    context.globalAlpha = isDimmed ? DIMMED_ALPHA : 1;
    context.fillStyle = theme[state];
    context.fill(path);
    // A sky-coloured edge keeps overlapping leaves apart.
    context.lineWidth = 0.7;
    context.strokeStyle = theme.sky;
    context.stroke(path);
  }
  context.globalAlpha = 1;
}

function markRadius(camera, radius) {
  return Math.max(radius, MIN_MARK_SCREEN_RADIUS / camera.scale);
}

function paintDisc(context, center, radius, fill, edge) {
  context.beginPath();
  context.arc(center.x, center.y, radius, 0, TAU);
  context.fillStyle = fill;
  context.fill();
  context.lineWidth = radius * 0.3;
  context.strokeStyle = edge;
  context.stroke();
}

/** Branches that still exist end in a bud. */
function paintEndMarks(context, camera, scene, theme) {
  const radius = markRadius(camera, END_MARK_RADIUS);
  for (const view of scene.limbViews) {
    if (view.isVisible && view.isComplete && view.limb.branchNames.length > 0) {
      paintDisc(context, scene.limbPoint(view, 1), radius, theme[view.limb.state], theme.ink);
    }
  }
}

/** Real branches do not grow back into the trunk, so the way a branch was merged is shown only on request. */
function paintMergePath(context, camera, scene, theme, limb) {
  if (!limb || limb.mergeCommit === null || !scene.isCommitVisible(limb.mergeCommit)) {
    return;
  }
  const from = scene.limbPoint(scene.limbViews[limb.id], 1);
  const to = scene.commitPoint(limb.mergeCommit);
  const distance = Math.hypot(to.x - from.x, to.y - from.y);
  context.beginPath();
  context.moveTo(from.x, from.y);
  context.quadraticCurveTo((from.x + to.x) / 2, Math.min(from.y, to.y) - distance * 0.25, to.x, to.y);
  context.lineWidth = 2 / camera.scale;
  context.setLineDash([7 / camera.scale, 6 / camera.scale]);
  context.strokeStyle = theme.accent;
  context.stroke();
  context.setLineDash([]);
  paintDisc(context, to, markRadius(camera, KNOT_RADIUS * 1.5), theme.accent, theme.sky);
}

function paintPointedCommits(context, camera, scene, theme, marks) {
  for (const commitIndex of [marks.selectedCommit, marks.hoveredCommit]) {
    if (commitIndex === null || !scene.isCommitVisible(commitIndex)) {
      continue;
    }
    const center = scene.commitCenter(commitIndex);
    context.beginPath();
    context.arc(center.x, center.y, Math.max(LEAF_LENGTH * 0.75, 8 / camera.scale), 0, TAU);
    context.lineWidth = 2 / camera.scale;
    context.strokeStyle = theme.accent;
    context.stroke();
  }
}
