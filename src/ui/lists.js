/** The branch and author lists of the side panel. They also give the content of the drawing as plain text. */
import { LimbState } from '../model/limbs.js';
import { limbTitle } from '../view/labels.js';
import { countOf, formatNumber } from './format.js';

const STATE_ORDER = [LimbState.LIVE, LimbState.STALE, LimbState.MERGED];
const STATE_DESCRIPTIONS = {
  [LimbState.LIVE]: 'in progress',
  [LimbState.STALE]: 'not merged, quiet',
  [LimbState.MERGED]: 'merged',
};

function createListItem({ name, count, description, leafState, onClick }) {
  const button = document.createElement('button');
  button.type = 'button';
  button.title = `${name}: ${description}`;
  button.setAttribute('aria-pressed', 'false');
  if (leafState) {
    const leaf = document.createElement('span');
    leaf.className = `leaf ${leafState}`;
    button.append(leaf);
  }
  const nameElement = document.createElement('span');
  nameElement.className = 'name';
  nameElement.textContent = name;
  const countElement = document.createElement('span');
  countElement.className = 'count';
  countElement.textContent = formatNumber(count);
  button.append(nameElement, countElement);
  button.addEventListener('click', onClick);

  const item = document.createElement('li');
  item.append(button);
  return { item, button };
}

/** Fills the list and returns a function that marks one of the keys as chosen. */
function fillList(list, entries) {
  const buttons = new Map();
  list.replaceChildren();
  for (const entry of entries) {
    const { item, button } = createListItem(entry);
    buttons.set(entry.key, button);
    list.append(item);
  }
  return chosenKey => {
    for (const [key, button] of buttons) {
      button.setAttribute('aria-pressed', String(key === chosenKey));
    }
  };
}

export function fillBranchList(list, limbs, onChoose) {
  const newestCommit = limb => limb.commits.at(-1) ?? limb.forkCommit;
  const [trunk, ...others] = limbs;
  others.sort(
    (a, b) =>
      STATE_ORDER.indexOf(a.state) - STATE_ORDER.indexOf(b.state) ||
      b.branchNames.length - a.branchNames.length ||
      newestCommit(b) - newestCommit(a)
  );
  const entries = [trunk, ...others].map(limb => ({
    key: limb,
    name: limbTitle(limb),
    count: limb.commits.length,
    description: `${describeState(limb)}, ${countOf(limb.commits.length, 'own commit')}`,
    leafState: limb.state,
    onClick: () => onChoose(limb),
  }));
  return fillList(list, entries);
}

export function fillRepositoryList(list, trees, onChoose) {
  const entries = trees.map(tree => ({
    key: tree,
    name: tree.name,
    count: tree.scene.history.commits.length,
    description: countOf(tree.scene.history.commits.length, 'commit'),
    leafState: null,
    onClick: () => onChoose(tree),
  }));
  fillList(list, entries);
}

export function describeState(limb) {
  if (limb.id === 0) {
    return 'the trunk';
  }
  const existence = limb.branchNames.length > 0 ? '' : ', deleted';
  return STATE_DESCRIPTIONS[limb.state] + existence;
}

export function countCommitsByAuthor(commits) {
  const counts = new Map();
  for (const { author } of commits) {
    counts.set(author, (counts.get(author) ?? 0) + 1);
  }
  return [...counts].sort((a, b) => b[1] - a[1]);
}

export function fillAuthorList(list, commits, onChoose) {
  const entries = countCommitsByAuthor(commits).map(([author, count]) => ({
    key: author,
    name: author,
    count,
    description: countOf(count, 'commit'),
    leafState: null,
    onClick: () => onChoose(author),
  }));
  return fillList(list, entries);
}
