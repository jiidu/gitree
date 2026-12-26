/** Loads the commits of one repository from GitHub, page by page. */
import { PAGE_SIZE } from './github-client.js';
import { firstLine } from './object-parsers.js';

const PARALLEL_REQUESTS = 6;
// The main branch may not use the whole budget, or there would be nothing left for the other branches.
const MAIN_BRANCH_SHARE = 0.7;

export class CommitLoader {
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
