import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { parseRepositoryAddress, readGithubRepository } from '../../src/sources/github-repository.js';

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

const apiCommit = (sha, parents, message) => ({
  sha,
  parents: parents.map(parent => ({ sha: parent })),
  commit: {
    message,
    author: { name: 'Ada' },
    committer: { date: '2024-01-02T03:04:05Z' },
  },
});

/** Answers with the first response whose key is found in the address. */
function fakeGithub(responses) {
  const requests = [];
  globalThis.fetch = async (url, options) => {
    requests.push({ url, options });
    const [, response] = Object.entries(responses).find(([part]) => url.includes(part));
    const { status = 200, headers = {}, body = {} } = response;
    return new Response(JSON.stringify(body), { status, headers });
  };
  return requests;
}

test('understands the usual ways to write an address', () => {
  const expected = { owner: 'some-one', name: 'my.repo' };
  for (const input of [
    'some-one/my.repo',
    ' https://github.com/some-one/my.repo ',
    'https://github.com/some-one/my.repo.git',
    'github.com/some-one/my.repo/tree/main/src',
    'git@github.com:some-one/my.repo.git',
  ]) {
    assert.deepEqual(parseRepositoryAddress(input), expected, input);
  }
  assert.equal(parseRepositoryAddress('just-a-name'), null);
  assert.equal(parseRepositoryAddress('https://example.com/a/b'), null);
});

test('collects all pages and the branches outside main', async () => {
  const lastPageLink = { link: '<https://api.github.com/x?per_page=100&page=2>; rel="last"' };
  const requests = fakeGithub({
    '/branches': {
      body: [
        { name: 'main', commit: { sha: 'b' } },
        { name: 'wip', commit: { sha: 'x' } },
      ],
    },
    '/tags': { body: [{ name: 'v1', commit: { sha: 'a' } }] },
    '/git/trees': {
      body: {
        tree: [
          { path: 'README.md', type: 'blob' },
          { path: 'src', type: 'tree' },
          { path: 'src/a.js', type: 'blob' },
        ],
      },
    },
    'sha=main&per_page=100&page=1': { headers: lastPageLink, body: [apiCommit('b', ['a'], 'Two\n\nbody')] },
    'sha=main&per_page=100&page=2': { body: [apiCommit('a', [], 'One')] },
    'sha=wip': { body: [apiCommit('x', ['b'], 'Three'), apiCommit('b', ['a'], 'Two')] },
    '/repos/o/r': { body: { default_branch: 'main', full_name: 'o/r', html_url: 'https://github.com/o/r' } },
  });

  const source = await readGithubRepository({ owner: 'o', name: 'r' }, 'secret');
  assert.deepEqual(source.commits.map(commit => commit.hash).sort(), ['a', 'b', 'x']);
  assert.equal(source.commits.find(commit => commit.hash === 'b').subject, 'Two');
  assert.deepEqual(source.directories, [{ name: 'src', fileCount: 1 }]);
  assert.deepEqual(source.notices, []);
  assert.ok(
    requests.every(({ url }) => url.startsWith('https://api.github.com/') && !url.includes('secret'))
  );
  assert.equal(requests[0].options.headers.Authorization, 'Bearer secret');
});

test('explains the request limit', async () => {
  const headers = { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': '1700000000' };
  fakeGithub({ '/repos': { status: 403, headers } });
  await assert.rejects(readGithubRepository({ owner: 'o', name: 'r' }, ''), /request limit is used up/);
});
