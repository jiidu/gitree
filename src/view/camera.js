const MIN_SCALE = 0.02;
const MAX_SCALE = 8;

/** Maps world coordinates to screen coordinates. `x` and `y` are the world point at the screen's top left. */
export class Camera {
  constructor() {
    this.x = 0;
    this.y = 0;
    this.scale = 1;
  }

  toWorld(screenX, screenY) {
    return { x: this.x + screenX / this.scale, y: this.y + screenY / this.scale };
  }

  toScreen(worldX, worldY) {
    return { x: (worldX - this.x) * this.scale, y: (worldY - this.y) * this.scale };
  }

  /** The same view for something that has been moved to (x, y) in the world. */
  shifted(x, y) {
    const camera = new Camera();
    camera.x = this.x - x;
    camera.y = this.y - y;
    camera.scale = this.scale;
    return camera;
  }

  panBy(screenDeltaX, screenDeltaY) {
    this.x -= screenDeltaX / this.scale;
    this.y -= screenDeltaY / this.scale;
  }

  /** Zooms so that the world point under the given screen point stays where it is. */
  zoomAt(screenX, screenY, factor) {
    const fixed = this.toWorld(screenX, screenY);
    this.scale = Math.min(Math.max(this.scale * factor, MIN_SCALE), MAX_SCALE);
    this.x = fixed.x - screenX / this.scale;
    this.y = fixed.y - screenY / this.scale;
  }

  /** Shows the whole world area inside the given screen area. */
  fit(bounds, screenArea, maxScale = 1.6) {
    const width = Math.max(bounds.right - bounds.left, 1);
    const height = Math.max(bounds.bottom - bounds.top, 1);
    const scale = Math.min(screenArea.width / width, screenArea.height / height, maxScale);
    this.scale = Math.min(Math.max(scale, MIN_SCALE), MAX_SCALE);
    this.x = (bounds.left + bounds.right) / 2 - (screenArea.x + screenArea.width / 2) / this.scale;
    this.y = (bounds.top + bounds.bottom) / 2 - (screenArea.y + screenArea.height / 2) / this.scale;
  }
}
