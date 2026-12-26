const PULL_REQUEST = /^Merge pull request #(\d+) from [^/\s]+\/(\S+)/;
const QUOTED_NAMES = /'([^']+)'/g;

/**
 * Git does not store which branch a merge came from, but the default merge messages tell it.
 * `mergedParentNumber` is 0 for the first merged branch, 1 for the second one, and so on.
 */
export function parseMergeSubject(subject, mergedParentNumber = 0) {
  const pullRequest = subject.match(PULL_REQUEST);
  if (pullRequest) {
    return { name: pullRequest[2], pullRequest: Number(pullRequest[1]) };
  }
  if (subject.startsWith('Merge ')) {
    const sourcePart = subject.replace(/ into .*$/, '');
    const names = [...sourcePart.matchAll(QUOTED_NAMES)].map(match => match[1]);
    const name = names[mergedParentNumber];
    if (name) {
      const isRemote = subject.startsWith('Merge remote-tracking');
      return { name: isRemote ? name.slice(name.indexOf('/') + 1) : name, pullRequest: null };
    }
  }
  return { name: null, pullRequest: null };
}
