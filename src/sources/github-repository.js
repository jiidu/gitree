/** Reads the history of a repository from the GitHub REST API. */
import { firstLine } from './object-parsers.js';

const API_ROOT = 'https://api.github.com';
const PAGE_SIZE = 100;
const PARALLEL_REQUESTS = 6;

// GitHub allows 60 requests an hour without a token. One load may use at most this many of them.
const ANONYMOUS_REQUEST_BUDGET = 40;
const TOKEN_REQUEST_BUDGET = 400;
// The main branch may not use the whole budget, or there would be nothing left for the other branches.
const MAIN_BRANCH_SHARE = 0.7;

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
  const client = new GithubClient(token);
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

  const refs = [
    ...branches.map(branch => ({ name: branch.name, hash: branch.commit.sha, kind: 'branch' })),
    ...tags.map(tag => ({ name: tag.name, hash: tag.commit.sha, kind: 'tag' })),
  ].filter(ref => loader.commits.has(ref.hash));

  return {
    name: repository.full_name,
    url: repository.html_url,
    commits: [...loader.commits.values()],
    refs,
    defaultBranch,
    headHash: branches.find(branch => branch.name === defaultBranch)?.commit.sha ?? null,
    directories: countFilesByDirectory(tree.data.tree),
    notices: describeGaps({ isMainComplete, skippedBranches, hasToken: Boolean(token) }),
  };
}

class GithubClient {
  constructor(token) {
    this.headers = { Accept: 'application/vnd.github+json' };
    if (token) {
      this.headers.Authorization = `Bearer ${token}`;
    }
    this.remainingRequests = token ? TOKEN_REQUEST_BUDGET : ANONYMOUS_REQUEST_BUDGET;
  }

  async get(path) {
    this.remainingRequests--;
    let response;
    try {
      response = await fetch(API_ROOT + path, { headers: this.headers });
    } catch {
      throw new Error('Could not reach GitHub. Check the network connection and try again.');
    }
    if (!response.ok) {
      throw new Error(explainFailure(response));
    }

    const requestsLeftThisHour = Number(response.headers.get('x-ratelimit-remaining') ?? Infinity);
    this.remainingRequests = Math.min(this.remainingRequests, requestsLeftThisHour);
    return { data: await response.json(), lastPage: parseLastPage(response.headers.get('link')) };
  }

  async getAllPages(path) {
    const pagePath = page => `${path}?per_page=${PAGE_SIZE}&page=${page}`;
    const first = await this.get(pagePath(1));
    const items = [...first.data];
    for (let page = 2; page <= first.lastPage && this.remainingRequests > 0; page++) {
      items.push(...(await this.get(pagePath(page))).data);
    }
    return items;
  }
}

function explainFailure(response) {
  if (response.status === 401) {
    return 'GitHub did not accept the access token.';
  }
  if (response.status === 404) {
    return 'GitHub has no public repository with that name. A private one needs an access token.';
  }
  if (response.status === 409) {
    return 'This repository has no commits yet.';
  }
  if (response.headers.get('x-ratelimit-remaining') === '0') {
    const resetTime = new Date(Number(response.headers.get('x-ratelimit-reset')) * 1000);
    const clock = resetTime.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    return `GitHub's hourly request limit is used up. Try again after ${clock}, or add an access token.`;
  }
  return `GitHub answered with an error (${response.status}). Try again in a moment.`;
}

/** The Link header tells how many pages there are: <...&page=7>; rel="last" */
function parseLastPage(linkHeader) {
  const match = linkHeader?.match(/[?&]page=(\d+)[^>]*>; rel="last"/);
  return match ? Number(match[1]) : 1;
}

class CommitLoader {
  constructor(client, root, onProgress) {
    this.client = client;
    this.root = root;
    this.onProgress = onProgress;
    this.commits = new Map();
  }

  async loadPage(branch, page) {
    const query = `sha=${encodeURIComponent(branch)}&per_page=${PAGE_SIZE}&page=${page}`;
    const { data, lastPage } = await this.client.get(`${this.root}/commits?${query}`);
    const commits = data.map(toCommit);
    for (const commit of commits) {
      this.commits.set(commit.hash, commit);
    }
    this.onProgress(`Reading commits: ${this.commits.size}`);
    return { commits, lastPage };
  }

  /** Returns false when the history was too long to load whole. */
  async loadMainBranch(branch) {
    const pageBudget = Math.max(1, Math.floor(this.client.remainingRequests * MAIN_BRANCH_SHARE));
    const { lastPage } = await this.loadPage(branch, 1);
    const pagesToLoad = Math.min(lastPage, pageBudget);

    let nextPage = 2;
    const loadRemaining = async () => {
      while (nextPage <= pagesToLoad) {
        await this.loadPage(branch, nextPage++);
      }
    };
    await Promise.all(Array.from({ length: PARALLEL_REQUESTS }, loadRemaining));
    return pagesToLoad === lastPage;
  }

  /** Returns the number of branches that did not fit into the request budget. */
  async loadOtherBranches(branches, isMainComplete) {
    let skipped = 0;
    for (const branch of branches) {
      if (this.commits.has(branch.commit.sha)) {
        continue;
      }
      if (this.client.remainingRequests <= 0) {
        skipped++;
        continue;
      }
      await this.loadBranch(branch.name, isMainComplete);
    }
    return skipped;
  }

  async loadBranch(branch, isMainComplete) {
    let page = 1;
    let hasMore = true;
    while (hasMore && this.client.remainingRequests > 0) {
      const { commits, lastPage } = await this.loadPage(branch, page);
      const reachesKnownHistory = commits.every(commit =>
        commit.parents.every(parent => this.commits.has(parent))
      );
      // With a cut main branch some parents can never be found, so one page has to do.
      hasMore = isMainComplete && !reachesKnownHistory && page < lastPage;
      page++;
    }
  }
}

function toCommit(item) {
  return {
    hash: item.sha,
    parents: item.parents.map(parent => parent.sha),
    author: item.commit.author?.name || 'Unknown',
    time: Date.parse(item.commit.committer?.date ?? item.commit.author?.date) / 1000 || 0,
    subject: firstLine(item.commit.message),
  };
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
