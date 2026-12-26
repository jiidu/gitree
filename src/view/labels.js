/** Text is drawn in screen pixels, and a label that would cover a more important one is left out. */

const FONT_SIZE = 13;
const PADDING = 4;
const DISTANCE = 11;
// A bird may sit on top of the trunk, in world units.
const BIRD_HEIGHT = 19;
// Below this zoom level the names of deleted branches would only be noise.
const MERGED_NAME_MIN_SCALE = 0.7;

const Priority = { SELECTED: 0, EXISTING_BRANCH: 1, TAG: 2, ROOT: 3, DELETED_BRANCH: 4 };

export function paintLabels(context, size, camera, scene, theme, selectedLimb) {
  const labels = [
    ...branchLabels(camera, scene, selectedLimb),
    ...tagLabels(camera, scene),
    ...rootLabels(camera, scene),
  ].sort((a, b) => a.priority - b.priority);

  const taken = [];
  context.textBaseline = 'middle';
  context.lineJoin = 'round';
  for (const label of labels) {
    const isStrong = label.priority <= Priority.EXISTING_BRANCH;
    context.font = `${isStrong ? 600 : 400} ${FONT_SIZE}px ${theme.font}`;
    const box = findBox(label, context.measureText(label.text).width, size.width);
    const isOnScreen = box.right > 0 && box.left < size.width && box.bottom > 0 && box.top < size.height;
    if (!isOnScreen || taken.some(other => overlaps(box, other))) {
      continue;
    }
    taken.push(box);

    const backdrop = label.priority === Priority.ROOT ? theme.ground : theme.sky;
    context.lineWidth = 4;
    context.strokeStyle = backdrop;
    context.strokeText(label.text, box.left + PADDING, label.y);
    context.fillStyle = isStrong ? theme.ink : theme.inkSoft;
    context.fillText(label.text, box.left + PADDING, label.y);
  }
}

/** The name of a tree in a forest is on the ground under it, and is cut when it is wider than the tree's place. */
export function paintTreeName(context, camera, tree, theme) {
  const { x, y } = camera.toScreen(0, 0);
  context.font = `600 ${FONT_SIZE}px ${theme.font}`;
  context.textBaseline = 'middle';
  context.textAlign = 'center';
  context.fillStyle = theme.ink;
  const text = cutToWidth(context, tree.name, tree.width * camera.scale - PADDING);
  context.fillText(text, x, y + DISTANCE + PADDING);
  context.textAlign = 'start';
}

function cutToWidth(context, text, maxWidth) {
  if (context.measureText(text).width <= maxWidth) {
    return text;
  }
  let length = text.length - 1;
  while (length > 1 && context.measureText(`${text.slice(0, length)}…`).width > maxWidth) {
    length--;
  }
  return `${text.slice(0, length)}…`;
}

/**
 * `side` tells which way the text continues from its point: 1 right, -1 left, 0 centred.
 * A text that would be cut by the edge of the screen is moved inside, if its point is on the screen.
 */
function findBox(label, textWidth, screenWidth) {
  const width = textWidth + PADDING * 2;
  const wantedLeft = label.side === 0 ? label.x - width / 2 : label.side > 0 ? label.x : label.x - width;
  const isPointOnScreen = label.x >= 0 && label.x <= screenWidth;
  const left = isPointOnScreen ? Math.max(Math.min(wantedLeft, screenWidth - width), 0) : wantedLeft;
  return {
    left,
    right: left + width,
    top: label.y - FONT_SIZE / 2 - PADDING,
    bottom: label.y + FONT_SIZE / 2 + PADDING,
  };
}

function overlaps(a, b) {
  return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
}

export function limbTitle(limb) {
  return limb.pullRequest === null ? limb.name : `${limb.name} #${limb.pullRequest}`;
}

function branchLabels(camera, scene, selectedLimb) {
  const labels = [];
  for (const view of scene.limbViews) {
    const { limb } = view;
    const exists = limb.branchNames.length > 0;
    const isSelected = limb === selectedLimb;
    const isWanted = exists || isSelected || camera.scale >= MERGED_NAME_MIN_SCALE;
    if (!view.isVisible || !view.isComplete || !isWanted) {
      continue;
    }
    const end = scene.limbPoint(view, 1);
    const point = camera.toScreen(end.x, end.y);
    const isTrunk = limb.id === 0;
    const side = isTrunk ? 0 : Math.sign(end.x - view.shape.points[0].x) || 1;
    const branchPriority = exists ? Priority.EXISTING_BRANCH : Priority.DELETED_BRANCH;
    labels.push({
      text: exists ? limb.name : limbTitle(limb),
      x: point.x + side * DISTANCE,
      y: isTrunk ? point.y - DISTANCE - BIRD_HEIGHT * Math.max(camera.scale, 1) : point.y,
      side,
      priority: isSelected ? Priority.SELECTED : branchPriority,
    });
  }
  return labels;
}

function tagLabels(camera, scene) {
  const labels = [];
  for (const { limb } of scene.limbViews) {
    for (const [commitIndex, names] of limb.tagsByCommit) {
      if (scene.isCommitVisible(commitIndex)) {
        const base = scene.barkPoint(commitIndex);
        const point = camera.toScreen(base.x, base.y);
        const { side } = scene.commitPlaces[commitIndex];
        const y = point.y + DISTANCE * Math.max(camera.scale, 0.5);
        labels.push({
          text: names.join(', '),
          x: point.x + side * DISTANCE,
          y,
          side,
          priority: Priority.TAG,
        });
      }
    }
  }
  // Newest first: when there is no room for all versions, the latest ones matter most.
  return labels.reverse();
}

function rootLabels(camera, scene) {
  return scene.layout.roots
    .map(root => {
      const end = root.points.at(-1);
      const point = camera.toScreen(end.x, end.y);
      const text = `${root.name} (${root.fileCount})`;
      return { text, x: point.x, y: point.y + DISTANCE, side: 0, priority: Priority.ROOT, share: root.share };
    })
    .sort((a, b) => b.share - a.share);
}
