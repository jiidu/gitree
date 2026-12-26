/**
 * Reads all repositories of a GitHub user or organisation, for a forest with one tree for each.
 *
 * GitHub allows so few requests without a token that every repository first gets only two: its newest commits and
 * its branches. What is left of the budget goes to unfinished branches and to the older commits.
 */
import { GithubClient, PAGE_SIZE } from './github-client.js';
import { CommitLoader } from './github-commits.js';
import { createRefs, findTip } from './github-repository.js';

const ANONYMOUS_REQUEST_BUDGET = 55;
const TOKEN_REQUEST_BUDGET = 600;
const REQUESTS_PER_REPOSITORY = 2;
// Extra history is not worth using up everything: the user may want to open one of the repositories next.
const REQUESTS_TO_KEEP = 8;
const EXTRA_BRANCHES_PER_REPOSITORY = 2;
const PARALLEL_REPOSITORIES = 6;

const STATUS_EMPTY_REPOSITORY = 409;

/** Accepts "name", "@name" or the address of a profile. Returns null for anything else. */
export function parseUserName(input) {
  const match = input
    .trim()
    .match(/^(?:(?:https?:\/\/)?(?:www\.)?github\.com\/|@)?([a-z\d](?:[a-z\d-]*[a-z\d])?)\/?$/i);
  return match ? match[1] : null;
}

export async function readGithubUser(userName, token, onProgress = () => {}) {
  const client = new GithubClient(token, token ? TOKEN_REQUEST_BUDGET : ANONYMOUS_REQUEST_BUDGET);
  onProgress('Asking GitHub about the repositories…');
  const { data: listed } = await client.get(`/users/${userName}/repos?per_page=${PAGE_SIZE}&sort=pushed`);
  const own = listed.filter(repository => !repository.fork && repository.size > 0);
  if (own.length === 0) {
    throw new Error(`${userName} has no public repositories of their own with commits.`);
  }

  const affordable = Math.max(1, Math.floor(client.remainingRequests / REQUESTS_PER_REPOSITORY));
  const chosen = own.slice(0, affordable);
  const { plots, failure } = await loadNewestCommits(client, chosen, onProgress);
  if (plots.length === 0) {
    throw failure ?? new Error(`The repositories of ${userName} have no commits yet.`);
  }
  if (!failure) {
    await loadMoreHistory(client, plots, onProgress);
  }

  return {
    name: listed[0].owner.login,
    repositories: plots.map(toSource),
    notices: describeGaps({
      forkCount: listed.filter(repository => repository.fork).length,
      leftOutCount: own.length - chosen.length,
      isCut: plots.some(plot => plot.loadedPages < plot.lastPage),
      failure,
    }),
  };
}

/** Runs the task for every item, a few at a time. */
async function forEachInParallel(items, task) {
  let next = 0;
  const work = async () => {
    while (next < items.length) {
      await task(items[next++]);
    }
  };
  await Promise.all(Array.from({ length: PARALLEL_REPOSITORIES }, work));
}

/** A failure in the middle, such as reaching the request limit, does not waste what was already loaded. */
async function loadNewestCommits(client, repositories, onProgress) {
  const plots = [];
  let failure = null;
  let finished = 0;
  await forEachInParallel(repositories, async repository => {
    if (failure) {
      return;
    }
    try {
      const root = `/repos/${repository.full_name}`;
      const loader = new CommitLoader(client, root, () => {});
      const { lastPage } = await loader.loadPage(repository.default_branch, 1);
      const { data: branches } = await client.get(`${root}/branches?per_page=${PAGE_SIZE}`);
      plots.push({ repository, loader, branches, lastPage, loadedPages: 1 });
    } catch (error) {
      if (error.status !== STATUS_EMPTY_REPOSITORY) {
        failure = error;
      }
    }
    finished++;
    onProgress(`Planting trees: ${finished} of ${repositories.length}`);
  });
  // Requests finish in any order, but the forest is always in the same one.
  plots.sort((a, b) => repositories.indexOf(a.repository) - repositories.indexOf(b.repository));
  return { plots, failure };
}

async function loadMoreHistory(client, plots, onProgress) {
  const canContinue = () => client.remainingRequests > REQUESTS_TO_KEEP;
  try {
    await forEachInParallel(plots, async ({ loader, branches }) => {
      const missing = branches.filter(branch => !loader.commits.has(branch.commit.sha));
      for (const branch of missing.slice(0, EXTRA_BRANCHES_PER_REPOSITORY)) {
        if (canContinue()) {
          await loader.loadPage(branch.name, 1);
        }
      }
    });

    // One page for each in turn, so that one huge repository does not take everything.
    let unfinished = plots.filter(plot => plot.loadedPages < plot.lastPage);
    while (unfinished.length > 0 && canContinue()) {
      onProgress('Reading older commits…');
      await forEachInParallel(unfinished, async plot => {
        if (canContinue()) {
          await plot.loader.loadPage(plot.repository.default_branch, plot.loadedPages + 1);
          plot.loadedPages++;
        }
      });
      unfinished = unfinished.filter(plot => plot.loadedPages < plot.lastPage);
    }
  } catch (error) {
    // Every tree already has its newest commits, so the forest can be shown without the rest.
    console.warn('Older history was not loaded:', error);
  }
}

function toSource({ repository, loader, branches, loadedPages, lastPage }) {
  const isCut = loadedPages < lastPage;
  return {
    name: repository.full_name,
    shortName: repository.name,
    url: repository.html_url,
    commits: [...loader.commits.values()],
    refs: createRefs(branches, [], loader.commits),
    defaultBranch: repository.default_branch,
    headHash: findTip(branches, repository.default_branch),
    directories: [],
    notices: [
      isCut
        ? 'Only the newest commits are here, without tags and directories.'
        : 'Tags and directories are not loaded in a forest.',
    ],
  };
}

function describeGaps({ forkCount, leftOutCount, isCut, failure }) {
  const gaps = [];
  if (forkCount > 0) {
    gaps.push('Forks are left out.');
  }
  if (leftOutCount > 0) {
    gaps.push(`${leftOutCount} of the least recently updated repositories did not fit into GitHub's limits.`);
  }
  if (isCut) {
    gaps.push('Long histories show only their newest commits.');
  }
  if (failure) {
    gaps.push(`Loading stopped early. ${failure.message}`);
  }
  return gaps;
}
