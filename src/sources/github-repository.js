/** Reads the history of a repository from the GitHub REST API. */
import { GithubClient, PAGE_SIZE } from './github-client.js';
import { CommitLoader } from './github-commits.js';

// GitHub allows 60 requests an hour without a token. One load may use at most this many of them.
const ANONYMOUS_REQUEST_BUDGET = 40;
const TOKEN_REQUEST_BUDGET = 400;
/** Accepts "owner/name", a github.com address or an SSH address. Returns null for anything else. */
export function parseRepositoryAddress(input) {
  const match = input
    .trim()
    .match(
      /^(?:(?:https?:\/\/)?(?:www\.)?github\.com\/|git@github\.com:)?([\w-]+)\/([\w.-]+?)(?:\.git)?(?:[/?#].*)?$/
    );
  return match ? { owner: match[1], name: match[2] } : null;
}

export async function readGithubRepository({ owner, name }, token, onProgress = () => {}) {
  const client = new GithubClient(token, token ? TOKEN_REQUEST_BUDGET : ANONYMOUS_REQUEST_BUDGET);
  const root = `/repos/${owner}/${name}`;

  onProgress('Asking GitHub about the repository…');
  const { data: repository } = await client.get(root);
  const defaultBranch = repository.default_branch;
  const branches = await client.getAllPages(`${root}/branches`);
  const { data: tags } = await client.get(`${root}/tags?per_page=${PAGE_SIZE}`);
  const tree = await client.get(`${root}/git/trees/${encodeURIComponent(defaultBranch)}?recursive=1`);

  const loader = new CommitLoader(client, root, onProgress);
  const isMainComplete = await loader.loadMainBranch(defaultBranch);
  const skippedBranches = await loader.loadOtherBranches(branches, isMainComplete);

  return {
    name: repository.full_name,
    url: repository.html_url,
    commits: [...loader.commits.values()],
    refs: createRefs(branches, tags, loader.commits),
    defaultBranch,
    headHash: findTip(branches, defaultBranch),
    directories: countFilesByDirectory(tree.data.tree),
    notices: describeGaps({ isMainComplete, skippedBranches, hasToken: Boolean(token) }),
  };
}

/** Branches and tags whose commits were loaded. */
export function createRefs(branches, tags, commits) {
  return [
    ...branches.map(branch => ({ name: branch.name, hash: branch.commit.sha, kind: 'branch' })),
    ...tags.map(tag => ({ name: tag.name, hash: tag.commit.sha, kind: 'tag' })),
  ].filter(ref => commits.has(ref.hash));
}

export function findTip(branches, name) {
  return branches.find(branch => branch.name === name)?.commit.sha ?? null;
}

function countFilesByDirectory(treeEntries) {
  const counts = new Map();
  for (const entry of treeEntries) {
    const slash = entry.path.indexOf('/');
    if (entry.type === 'blob' && slash !== -1) {
      const directory = entry.path.slice(0, slash);
      counts.set(directory, (counts.get(directory) ?? 0) + 1);
    }
  }
  return [...counts].map(([name, fileCount]) => ({ name, fileCount }));
}

function describeGaps({ isMainComplete, skippedBranches, hasToken }) {
  const gaps = [];
  if (!isMainComplete) {
    gaps.push('Only the newest part of the history is shown.');
  }
  if (skippedBranches > 0) {
    gaps.push(`${skippedBranches} branches are left out.`);
  }
  if (gaps.length > 0) {
    const advice = hasToken ? 'a local clone' : 'an access token or a local clone';
    gaps.push(`GitHub limits how much can be loaded at once; use ${advice} to see more.`);
  }
  return gaps;
}
