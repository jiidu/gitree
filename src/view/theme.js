/**
 * Colours come from the CSS variables, so that light and dark mode are defined in one place.
 * The three leaf colours were checked to stay apart also for colour-blind viewers.
 */
const VARIABLES = {
  sky: '--sky',
  ground: '--ground',
  wood: '--wood',
  woodLight: '--wood-light',
  root: '--root',
  ink: '--ink',
  inkSoft: '--ink-soft',
  tag: '--tag',
  apple: '--apple',
  bird: '--bird',
  birdWing: '--bird-wing',
  birdBreast: '--bird-breast',
  accent: '--accent',
  live: '--leaf-live',
  merged: '--leaf-merged',
  stale: '--leaf-stale',
};

export function readTheme() {
  const styles = getComputedStyle(document.documentElement);
  const entries = Object.entries(VARIABLES).map(([name, variable]) => [
    name,
    styles.getPropertyValue(variable).trim(),
  ]);
  return { ...Object.fromEntries(entries), font: styles.fontFamily };
}
