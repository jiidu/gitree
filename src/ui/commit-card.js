import { limbTitle } from '../view/labels.js';
import { formatDate } from './format.js';
import { describeState } from './lists.js';

const SHORT_HASH_LENGTH = 10;

function hashElement(commit, repositoryUrl) {
  const shortHash = commit.hash.slice(0, SHORT_HASH_LENGTH);
  if (!repositoryUrl) {
    return shortHash;
  }
  const link = document.createElement('a');
  link.href = `${repositoryUrl}/commit/${commit.hash}`;
  link.target = '_blank';
  link.rel = 'noreferrer';
  link.textContent = shortHash;
  return link;
}

export function fillCommitCard({ subjectElement, factsElement }, history, limb, commitIndex) {
  const commit = history.commits[commitIndex];
  const facts = [
    ['Author', commit.author],
    ['Date', formatDate(commit.time)],
    ['Commit', hashElement(commit, history.url)],
    ['Branch', `${limbTitle(limb)} (${describeState(limb)})`],
  ];
  const tags = limb.tagsByCommit.get(commitIndex);
  if (tags) {
    facts.push(['Tags', tags.join(', ')]);
  }
  if (limb.mergeCommit !== null) {
    facts.push(['Merged', formatDate(history.commits[limb.mergeCommit].time)]);
  }

  subjectElement.textContent = commit.subject || '(no message)';
  factsElement.replaceChildren(
    ...facts.flatMap(([term, value]) => {
      const termElement = document.createElement('dt');
      termElement.textContent = term;
      const valueElement = document.createElement('dd');
      valueElement.append(value);
      return [termElement, valueElement];
    })
  );
}
