import { defineConfig } from '@playwright/test';

// Not the port of "npm start", so that the tests never use a server someone else has running.
const PORT = 4174;

export default defineConfig({
  testDir: 'tests/browser',
  // Every test has its own page, so they can run side by side.
  fullyParallel: true,
  workers: 3,
  use: {
    baseURL: `http://localhost:${PORT}`,
    // No growing animation, so that the tests see the finished tree at once.
    contextOptions: { reducedMotion: 'reduce' },
  },
  webServer: {
    command: 'node scripts/serve.js',
    env: { PORT: String(PORT) },
    url: `http://localhost:${PORT}`,
  },
});
