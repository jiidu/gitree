/** Turns mouse, touch and keyboard input on the canvas into camera movements and pointed places. */

const WHEEL_ZOOM_SPEED = 0.0015;
// Browsers report wheel movement in lines or pages in some settings; these turn it into pixels.
const PIXELS_PER_WHEEL_UNIT = [1, 16, 400];
const KEY_PAN_PIXELS = 60;
export const ZOOM_STEP = 1.35;
// A finger or mouse may wander this far and it still counts as a click.
const CLICK_TOLERANCE_PIXELS = 5;

export function attachPointerControls(canvas, camera, { onCameraChange, onHover, onClick, onFit }) {
  const pointers = new Map();
  let travelled = 0;

  const middleOf = points => ({
    x: points.reduce((sum, point) => sum + point.x, 0) / points.length,
    y: points.reduce((sum, point) => sum + point.y, 0) / points.length,
  });
  const spreadOf = points =>
    points.length < 2 ? 1 : Math.hypot(points[0].x - points[1].x, points[0].y - points[1].y) || 1;

  canvas.addEventListener('pointerdown', event => {
    canvas.setPointerCapture(event.pointerId);
    if (pointers.size === 0) {
      travelled = 0;
    }
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
  });

  canvas.addEventListener('pointermove', event => {
    const position = { x: event.clientX, y: event.clientY };
    if (!pointers.has(event.pointerId)) {
      onHover(position);
      return;
    }
    const before = [...pointers.values()];
    pointers.set(event.pointerId, position);
    const after = [...pointers.values()];

    const from = middleOf(before);
    const to = middleOf(after);
    travelled += Math.hypot(to.x - from.x, to.y - from.y);
    if (travelled < CLICK_TOLERANCE_PIXELS && pointers.size === 1) {
      return;
    }
    canvas.classList.add('dragging');
    camera.panBy(to.x - from.x, to.y - from.y);
    camera.zoomAt(to.x, to.y, spreadOf(after) / spreadOf(before));
    onHover(null);
    onCameraChange();
  });

  const releasePointer = event => {
    const wasDown = pointers.delete(event.pointerId);
    canvas.classList.remove('dragging');
    const isClick = event.type === 'pointerup' && wasDown && travelled < CLICK_TOLERANCE_PIXELS;
    if (isClick && pointers.size === 0) {
      onClick({ x: event.clientX, y: event.clientY });
    }
  };
  canvas.addEventListener('pointerup', releasePointer);
  canvas.addEventListener('pointercancel', releasePointer);
  canvas.addEventListener('pointerleave', () => onHover(null));

  canvas.addEventListener(
    'wheel',
    event => {
      event.preventDefault();
      const pixels = event.deltaY * PIXELS_PER_WHEEL_UNIT[event.deltaMode];
      camera.zoomAt(event.clientX, event.clientY, Math.exp(-pixels * WHEEL_ZOOM_SPEED));
      onHover(null);
      onCameraChange();
    },
    { passive: false }
  );

  const zoomMiddle = factor => camera.zoomAt(canvas.clientWidth / 2, canvas.clientHeight / 2, factor);
  const keyActions = {
    ArrowLeft: () => camera.panBy(KEY_PAN_PIXELS, 0),
    ArrowRight: () => camera.panBy(-KEY_PAN_PIXELS, 0),
    ArrowUp: () => camera.panBy(0, KEY_PAN_PIXELS),
    ArrowDown: () => camera.panBy(0, -KEY_PAN_PIXELS),
    '+': () => zoomMiddle(ZOOM_STEP),
    '-': () => zoomMiddle(1 / ZOOM_STEP),
    0: onFit,
  };
  canvas.addEventListener('keydown', event => {
    const action = keyActions[event.key];
    if (action && !event.ctrlKey && !event.metaKey) {
      event.preventDefault();
      action();
      onCameraChange();
    }
  });
}
