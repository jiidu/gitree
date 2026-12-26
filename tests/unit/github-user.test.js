import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { parseUserName, readGithubUser } from '../../src/sources/github-user.js';

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

const listed = (name, extra = {}) => ({
  name,
  full_name: `ada/${name}`,
  html_url: `https://github.com/ada/${name}`,
  default_branch: 'main',
  owner: { login: 'Ada' },
  fork: false,
  size: 1,
  ...extra,
});

/** `respond` gets the path and returns { status, headers, body }. Returns the list of requested paths. */
function fakeGithub(respond) {
  const paths = [];
  globalThis.fetch = async url => {
    const path = url.replace('https://api.github.com', '');
    paths.push(path);
    const { status = 200, headers = {}, body = [] } = respond(path);
    return new Response(JSON.stringify(body), { status, headers });
  };
  return paths;
}

const oneCommit = [
  {
    sha: 'a',
    parents: [],
    commit: { message: 'One', author: { name: 'Ada' }, committer: { date: '2024-01-02' } },
  },
];
const mainBranch = [{ name: 'main', commit: { sha: 'a' } }];

test('understands names and profile addresses, but not repositories', () => {
  for (const input of ['ada', '@ada', ' https://github.com/ada ', 'github.com/ada/']) {
    assert.equal(parseUserName(input), 'ada', input);
  }
  for (const input of ['ada/engine', 'https://example.com/ada', '-ada', '']) {
    assert.equal(parseUserName(input), null, input);
  }
});

test('uses two requests for each repository and skips forks and empty ones', async () => {
  const repositories = [
    listed('b'),
    listed('copy', { fork: true }),
    listed('a'),
    listed('empty', { size: 0 }),
  ];
  const paths = fakeGithub(path => {
    if (path.startsWith('/users/')) {
      return { body: repositories };
    }
    return { body: path.includes('/branches') ? mainBranch : oneCommit };
  });
  const forest = await readGithubUser('ada', '');
  assert.equal(forest.name, 'Ada');
  assert.deepEqual(
    forest.repositories.map(repository => repository.shortName),
    ['b', 'a']
  );
  assert.equal(paths.length, 1 + 2 * 2);
  assert.deepEqual(forest.notices, ['Forks are left out.']);
});

test('stays inside the request limit and says what was left out', async () => {
  const repositories = Array.from({ length: 80 }, (_, i) => listed(`r${i}`));
  const longHistory = { link: '<https://api.github.com/x?page=9>; rel="last"' };
  const paths = fakeGithub(path => {
    if (path.startsWith('/users/')) {
      return { body: repositories };
    }
    return path.includes('/branches') ? { body: mainBranch } : { body: oneCommit, headers: longHistory };
  });
  const forest = await readGithubUser('ada', '');
  assert.ok(paths.length <= 60);
  assert.equal(forest.repositories.length, 27);
  assert.match(forest.notices.join(' '), /^53 of the least recently updated/);
});

test('shows what it got when the limit is reached in the middle', async () => {
  let requestCount = 0;
  fakeGithub(path => {
    requestCount++;
    if (path.startsWith('/users/')) {
      return { body: Array.from({ length: 20 }, (_, i) => listed(`r${i}`)) };
    }
    if (requestCount > 20) {
      return { status: 403, headers: { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': '1700000000' } };
    }
    return { body: path.includes('/branches') ? mainBranch : oneCommit };
  });
  const forest = await readGithubUser('ada', '');
  assert.ok(forest.repositories.length > 0 && forest.repositories.length < 20);
  assert.match(forest.notices.join(' '), /Loading stopped early/);
});
