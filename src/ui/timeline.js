/** The slider that moves through the history, and the button that plays it from the first commit to the last. */

const GROW_SECONDS = 9;

export class Timeline {
  constructor({ slider, playButton, onChange }) {
    this.slider = slider;
    this.playButton = playButton;
    this.onChange = onChange;
    this.animationFrame = null;

    slider.addEventListener('input', () => {
      this.stop();
      onChange(Number(slider.value));
    });
    playButton.addEventListener('click', () => {
      if (this.animationFrame === null) {
        this.play();
      } else {
        this.stop();
      }
    });
  }

  /** Starts over with a history of the given length, fully grown. */
  reset(commitCount) {
    this.stop();
    this.slider.max = commitCount;
    this.moveTo(commitCount);
  }

  moveTo(visibleCount) {
    this.slider.value = visibleCount;
    this.onChange(visibleCount);
  }

  play() {
    const last = Number(this.slider.max);
    const current = Number(this.slider.value);
    const firstCount = current < last ? current : 1;
    const startedAt = performance.now() - (firstCount / last) * GROW_SECONDS * 1000;
    this.playButton.textContent = 'Pause';

    const step = now => {
      const share = Math.min((now - startedAt) / 1000 / GROW_SECONDS, 1);
      this.moveTo(Math.max(1, Math.round(share * last)));
      if (share < 1) {
        this.animationFrame = requestAnimationFrame(step);
      } else {
        this.stop();
      }
    };
    this.animationFrame = requestAnimationFrame(step);
  }

  stop() {
    cancelAnimationFrame(this.animationFrame);
    this.animationFrame = null;
    this.playButton.textContent = 'Grow';
  }
}
