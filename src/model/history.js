/**
 * Turns the raw data of a source into a history whose commits are sorted from the oldest to the newest.
 * After this, commits are referred to by their index in that order.
 */
export function createHistory(source) {
  const commits = sortParentsFirst(source.commits);
  const indexByHash = new Map(commits.map((commit, index) => [commit.hash, index]));
  const indexedCommits = commits.map(commit => ({
    ...commit,
    // Null marks a parent that was not loaded; its place matters because the first parent is special.
    parentIndexes: commit.parents.map(hash => indexByHash.get(hash) ?? null),
  }));
  const refs = source.refs
    .filter(ref => indexByHash.has(ref.hash))
    .map(ref => ({ ...ref, commitIndex: indexByHash.get(ref.hash) }));

  return { ...source, commits: indexedCommits, refs, headIndex: indexByHash.get(source.headHash) ?? null };
}

/**
 * Sorts by time, but never puts a commit before its parent even when somebody's clock was wrong:
 * such a commit is treated as if it was made at the same moment as its newest ancestor.
 */
function sortParentsFirst(commits) {
  const byHash = new Map(commits.map(commit => [commit.hash, commit]));
  const placed = new Map();

  for (const start of commits) {
    // An explicit stack instead of recursion, because histories can be tens of thousands of commits deep.
    const stack = [start];
    while (stack.length > 0) {
      const commit = stack.at(-1);
      const parents = commit.parents.map(hash => byHash.get(hash)).filter(Boolean);
      const waiting = parents.filter(parent => !placed.has(parent.hash));
      if (placed.has(commit.hash)) {
        stack.pop();
      } else if (waiting.length > 0) {
        stack.push(...waiting);
      } else {
        const parentTimes = parents.map(parent => placed.get(parent.hash).time);
        placed.set(commit.hash, { time: Math.max(commit.time, ...parentTimes), order: placed.size });
        stack.pop();
      }
    }
  }

  return [...commits].sort((a, b) => {
    const placeA = placed.get(a.hash);
    const placeB = placed.get(b.hash);
    return placeA.time - placeB.time || placeA.order - placeB.order;
  });
}
