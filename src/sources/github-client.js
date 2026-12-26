/** Requests to the GitHub REST API. */

const API_ROOT = 'https://api.github.com';
export const PAGE_SIZE = 100;

/** The answer of GitHub was an error. `status` is its HTTP status. */
export class GithubError extends Error {
  constructor(response) {
    super(explainFailure(response));
    this.status = response.status;
  }
}

/** Counts its requests, because GitHub allows only a limited number of them in an hour. */
export class GithubClient {
  constructor(token, requestBudget) {
    this.headers = { Accept: 'application/vnd.github+json' };
    if (token) {
      this.headers.Authorization = `Bearer ${token}`;
    }
    this.remainingRequests = requestBudget;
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
      throw new GithubError(response);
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
    return 'GitHub has nothing public with that name. A private repository needs an access token.';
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
