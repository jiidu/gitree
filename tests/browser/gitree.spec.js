import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { pathToFileURL } from 'node:url';
import { expect, test } from '@playwright/test';
import { createSampleRepository } from '../test-repository.js';

let repository;
let pageErrors;

test.beforeAll(() => {
  repository = createSampleRepository();
});
test.afterAll(() => repository.remove());

test.beforeEach(({ page }) => {
  pageErrors = [];
  page.on('pageerror', error => pageErrors.push(error.message));
});
test.afterEach(() => expect(pageErrors).toEqual([]));

async function expectSampleRepository(page) {
  await expect(page.locator('#summary')).toContainText('7 commits, 1 author');
  await expect(page.locator('#branches .name')).toHaveText(['main', 'wip', 'feature']);
  await expect(page.locator('#authors .name')).toHaveText(['Äiti Test']);
  await expect(page.locator('#error')).toBeEmpty();
}

/** Plays the part of the GitHub API with a repository of two commits. */
function answerAsGithub(route) {
  const commit = (sha, parents) => ({
    sha,
    parents: parents.map(parent => ({ sha: parent })),
    commit: {
      message: `Commit ${sha}`,
      author: { name: '<b>Ada</b>' },
      committer: { date: '2024-01-02T03:04:05Z' },
    },
  });
  const answers = [
    ['/branches', [{ name: 'main', commit: { sha: 'b' } }]],
    ['/tags', []],
    ['/git/trees', { tree: [] }],
    ['/commits', [commit('b', ['a']), commit('a', [])]],
    ['/repos/', { default_branch: 'main', full_name: 'o/r', html_url: 'https://github.com/o/r' }],
  ];
  const url = route.request().url();
  return route.fulfill({ json: answers.find(([part]) => url.includes(part))[1] });
}

/** Moves the mouse over the tree until some commit answers. Returns the place. */
async function findCommitOnScreen(page) {
  const { width, height } = page.viewportSize();
  for (let y = 60; y < height - 100; y += 12) {
    for (let x = 340; x < width - 60; x += 12) {
      await page.mouse.move(x, y);
      if (await page.locator('#tooltip').isVisible()) {
        return { x, y };
      }
    }
  }
  throw new Error('No commit was found on the screen');
}

test('starts with the example tree and draws it', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('#repository-name')).toHaveText('Example tree');
  const drawnPixels = await page.locator('#tree').evaluate(async canvas => {
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const { data } = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);
    return data.filter((value, index) => index % 4 === 3 && value > 0).length;
  });
  expect(drawnPixels).toBeGreaterThan(10_000);
});

test('tells search engines and visitors who made it', async ({ page }) => {
  await page.goto('/');
  await expect(page).toHaveTitle(/gitree.*JP Hakoluoto/);
  await expect(page.locator('.byline')).toHaveText('by JP Hakoluoto');
  await expect(page.locator('.byline a')).toHaveAttribute('href', 'https://github.com/jiidu');
  await expect(page.locator('footer')).toContainText('gitree by JP Hakoluoto');
  const data = JSON.parse(await page.locator('script[type="application/ld+json"]').textContent());
  const [app, author] = data['@graph'];
  expect(author.name).toBe('JP Hakoluoto');
  expect(app.author['@id']).toBe(author['@id']);
});

test('opens a local repository through the folder input', async ({ page }) => {
  await page.addInitScript(() => delete window.showDirectoryPicker);
  await page.goto('/');
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Open a local repository' }).click();
  await (await chooser).setFiles(repository.path);
  await expectSampleRepository(page);
});

test('works when index.html is opened as a file', async ({ page }) => {
  await page.route('https://api.github.com/**', answerAsGithub);
  await page.goto(pathToFileURL('index.html').href);
  await expect(page.locator('#repository-name')).toHaveText('Example tree');
  expect(await page.evaluate(() => typeof window.showDirectoryPicker)).toBe('function');

  await page.getByLabel('Or from GitHub').fill('o/r');
  await page.getByRole('button', { name: 'Open', exact: true }).click();
  await expect(page.locator('#repository-name')).toHaveText('o/r');
  await expect(page.locator('#error')).toBeEmpty();

  await page.evaluate(() => delete window.showDirectoryPicker);
  await page.locator('#folder-input').setInputFiles(repository.path);
  await expectSampleRepository(page);
});

test('opens a local repository through the directory picker', async ({ page }) => {
  // The system dialog cannot be driven from a test, but the browser's private file system gives real handles.
  const files = readdirSync(repository.path, { recursive: true, withFileTypes: true })
    .filter(entry => entry.isFile())
    .map(entry => join(entry.parentPath, entry.name))
    .map(path => ({
      names: relative(repository.path, path).split('/'),
      content: readFileSync(path).toString('base64'),
    }));
  await page.goto('/');
  await page.evaluate(async files => {
    const root = await navigator.storage.getDirectory();
    for (const { names, content } of files) {
      let folder = root;
      for (const name of names.slice(0, -1)) {
        folder = await folder.getDirectoryHandle(name, { create: true });
      }
      const file = await folder.getFileHandle(names.at(-1), { create: true });
      const writable = await file.createWritable();
      await writable.write(Uint8Array.from(atob(content), character => character.charCodeAt(0)));
      await writable.close();
    }
    window.showDirectoryPicker = async () => root;
  }, files);
  await page.getByRole('button', { name: 'Open a local repository' }).click();
  await expectSampleRepository(page);
});

test('shows a commit when its leaf is clicked', async ({ page }) => {
  await page.goto('/');
  const place = await findCommitOnScreen(page);
  const subject = await page.locator('#tooltip strong').textContent();
  await page.mouse.click(place.x, place.y);
  await expect(page.locator('#commit-subject')).toHaveText(subject);
  await expect(page.locator('#branches [aria-pressed="true"]')).toHaveCount(1);
  await page.getByRole('button', { name: 'Close' }).click();
  await expect(page.locator('#commit-card')).toBeHidden();
});

test('moves through the history with the slider and the button', async ({ page }) => {
  await page.goto('/');
  const slider = page.getByRole('slider', { name: 'Moment in history' });
  await slider.fill('1');
  await expect(page.locator('#moment-label')).toHaveText('6 Jan 2025, commit 1');
  await page.getByRole('button', { name: 'Grow' }).click();
  await expect(page.getByRole('button', { name: 'Pause' })).toBeVisible();
  await expect.poll(async () => Number(await slider.inputValue())).toBeGreaterThan(5);
  await page.getByRole('button', { name: 'Pause' }).click();
  await expect(page.getByRole('button', { name: 'Grow' })).toBeVisible();
});

test('the wind moves the tree only when it is on', async ({ page }) => {
  await page.goto('/');
  const wind = page.getByRole('button', { name: 'Wind' });
  const picture = () => page.locator('#tree').evaluate(canvas => canvas.toDataURL());
  const moves = async () => {
    const before = await picture();
    await page.waitForTimeout(300);
    return (await picture()) !== before;
  };

  // The tests ask for reduced motion, so the tree starts still.
  await expect(wind).toHaveAttribute('aria-pressed', 'false');
  await expect.poll(moves).toBe(false);
  await wind.click();
  await expect(wind).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(moves).toBe(true);
  await wind.click();
  await expect.poll(moves).toBe(false);
});

test('opens the GitHub repository named in the address', async ({ page }) => {
  await page.route('https://api.github.com/**', answerAsGithub);
  await page.goto('/?repo=o/r');
  await expect(page.locator('#repository-name')).toHaveText('o/r');
  await expect(page.locator('#summary')).toContainText('2 commits');
  // Names from the repository are text, never HTML.
  await expect(page.locator('#authors .name')).toHaveText(['<b>Ada</b>']);
});

test('grows a forest of all repositories of a user', async ({ page }) => {
  const repository = name => ({
    name,
    full_name: `o/${name}`,
    html_url: `https://github.com/o/${name}`,
    default_branch: 'main',
    owner: { login: 'o' },
    fork: name === 'copied',
    size: 1,
  });
  await page.route('https://api.github.com/**', answerAsGithub);
  await page.route('https://api.github.com/users/o/repos**', route =>
    route.fulfill({ json: ['first', 'second', 'copied', 'third'].map(repository) })
  );

  await page.goto('/');
  await page.getByLabel('Or from GitHub').fill('o');
  await page.getByRole('button', { name: 'Open', exact: true }).click();
  await expect(page.locator('#repositories .name')).toHaveText(['first', 'second', 'third']);
  await expect(page.locator('#summary')).toContainText('3 repositories, 6 commits');
  await expect(page.locator('#notice')).toHaveText('Forks are left out.');
  await expect(page.locator('#branches')).toBeHidden();
  await expect(page).toHaveURL(/\?user=o$/);

  // A tree can be opened from the picture, and the way back does not load anything again.
  const { x, y } = await findCommitOnScreen(page);
  const name = await page.locator('#tooltip strong').textContent();
  await page.mouse.click(x, y);
  await expect(page.locator('#repository-name')).toHaveText(`o/${name}`);
  await expect(page.locator('#branches')).toBeVisible();
  await page.unrouteAll();
  await page.getByRole('button', { name: 'Back to the forest' }).click();
  await expect(page.locator('#repository-name')).toHaveText('o');
  await page.getByRole('slider', { name: 'Moment in history' }).fill('1');
  await expect(page.locator('#moment-label')).toHaveText('2 Jan 2024, commit 1');
});

test('tells what is wrong and keeps the old tree', async ({ page }) => {
  await page.route('https://api.github.com/**', route => route.fulfill({ status: 404, json: {} }));
  await page.goto('/');
  await page.getByLabel('Or from GitHub').fill('nobody/nothing');
  await page.getByRole('button', { name: 'Open', exact: true }).click();
  await expect(page.locator('#error')).toContainText('nothing public');
  await expect(page.locator('#repository-name')).toHaveText('Example tree');
});
