import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createExampleSource } from '../../src/model/example-history.js';
import { createHistory } from '../../src/model/history.js';
import { buildLimbs } from '../../src/model/limbs.js';
import { parseMergeSubject } from '../../src/model/merge-message.js';

const DAY = 24 * 60 * 60;

/** Each commit is written as [hash, parents, subject]. They are made one day apart. */
function limbsOf(commits, branches, tags = {}) {
  const toRefs = (targets, kind) => Object.entries(targets).map(([name, hash]) => ({ name, hash, kind }));
  const history = createHistory({
    commits: commits.map(([hash, parents, subject = hash], day) => ({
      hash,
      parents: parents.split(' ').filter(Boolean),
      subject,
      author: 'A',
      time: day * DAY,
    })),
    refs: [...toRefs(branches, 'branch'), ...toRefs(tags, 'tag')],
    defaultBranch: 'main',
    headHash: branches.main,
  });
  const describe = limb => ({
    name: limb.name,
    commits: limb.commits.map(index => history.commits[index].hash).join(' '),
    from: limb.forkCommit === null ? null : history.commits[limb.forkCommit].hash,
    state: limb.state,
  });
  return buildLimbs(history).map(describe);
}

test('a merged and deleted branch is a limb of its own', () => {
  const limbs = limbsOf(
    [
      ['a', ''],
      ['x', 'a'],
      ['b', 'a'],
      ['m', 'b x', 'Merge pull request #7 from someone/fix/typo'],
    ],
    { main: 'm' }
  );
  assert.deepEqual(limbs, [
    { name: 'main', commits: 'a b m', from: null, state: 'live' },
    { name: 'fix/typo', commits: 'x', from: 'a', state: 'merged' },
  ]);
});

test('a branch that is merged many times stays one limb', () => {
  const limbs = limbsOf(
    [
      ['a', ''],
      ['x', 'a'],
      ['m1', 'a x', "Merge branch 'dev'"],
      ['y', 'x'],
      ['m2', 'm1 y', "Merge branch 'dev'"],
    ],
    { main: 'm2' }
  );
  assert.deepEqual(limbs, [
    { name: 'main', commits: 'a m1 m2', from: null, state: 'live' },
    { name: 'dev', commits: 'x y', from: 'a', state: 'merged' },
  ]);
});

test('work merged into the trunk is not claimed by an old backup branch', () => {
  const limbs = limbsOf(
    [
      ['a', ''],
      ['x', 'a'],
      ['old', 'x'],
      ['y', 'x'],
      ['m', 'a y', "Merge branch 'feature'"],
    ],
    { main: 'm', backup: 'old' }
  );
  assert.deepEqual(
    limbs.map(({ name, commits, from }) => ({ name, commits, from })),
    [
      { name: 'main', commits: 'a m', from: null },
      { name: 'feature', commits: 'x y', from: 'a' },
      { name: 'backup', commits: 'old', from: 'x' },
    ]
  );
});

test('a branch without commits of its own is a sprout', () => {
  const limbs = limbsOf([['a', '']], { main: 'a', dev: 'a' });
  assert.deepEqual(limbs[1], { name: 'dev', commits: '', from: 'a', state: 'merged' });
});

test('an unmerged branch is stale when the rest of the repository has moved on', () => {
  const oldCommits = [
    ['a', ''],
    ['old', 'a'],
  ];
  const newCommits = Array.from({ length: 100 }, (_, i) => [`n${i}`, i === 0 ? 'a' : `n${i - 1}`]);
  const limbs = limbsOf([...oldCommits, ...newCommits, ['new', 'n99']], {
    main: 'n99',
    forgotten: 'old',
    active: 'new',
  });
  const states = Object.fromEntries(limbs.map(limb => [limb.name, limb.state]));
  assert.deepEqual(states, { main: 'live', forgotten: 'stale', active: 'live' });
});

test('the newest copy of a diverged main branch is the trunk', () => {
  const history = createHistory({
    commits: [
      { hash: 'a', parents: [], time: 1, subject: '' },
      { hash: 'local', parents: ['a'], time: 2, subject: '' },
      { hash: 'remote', parents: ['a'], time: 3, subject: '' },
    ],
    refs: [
      { name: 'main', hash: 'local', kind: 'branch' },
      { name: 'main', hash: 'remote', kind: 'branch' },
    ],
    defaultBranch: 'main',
  });
  const limbs = buildLimbs(history).map(({ name, commits }) => ({ name, commits }));
  assert.deepEqual(limbs, [
    { name: 'main', commits: [0, 2] },
    { name: 'main (diverged copy)', commits: [1] },
  ]);
});

test('commits whose parents were not loaded are still shown', () => {
  const limbs = limbsOf(
    [
      ['x', 'missing'],
      ['b', 'missing'],
      ['m', 'b x', "Merge branch 'fix'"],
    ],
    { main: 'm' }
  );
  assert.deepEqual(
    limbs.map(limb => limb.commits),
    ['b m', 'x']
  );
});

test('every commit of the example is on exactly one limb, and parents come first', () => {
  const history = createHistory(createExampleSource());
  const limbs = buildLimbs(history);
  const placed = limbs.flatMap(limb => limb.commits).sort((a, b) => a - b);
  assert.deepEqual(placed, [...history.commits.keys()]);
  assert.ok(limbs.every(limb => limb.parent === null || limb.parent.id < limb.id));
});

test('a parent is sorted before its child even when the clock was wrong', () => {
  const { commits } = createHistory({
    commits: [
      { hash: 'child', parents: ['parent'], time: 10 },
      { hash: 'parent', parents: [], time: 500 },
    ],
    refs: [],
  });
  assert.deepEqual(
    commits.map(commit => commit.hash),
    ['parent', 'child']
  );
});

test('finds branch names in merge messages', () => {
  const cases = [
    ['Merge pull request #12 from user/feature/bots', 0, 'feature/bots'],
    ["Merge branch 'fix' into 'main'", 0, 'fix'],
    ["Merge remote-tracking branch 'origin/dev' into main", 0, 'dev'],
    ["Merge branches 'one' and 'two'", 1, 'two'],
    ['Combine everything', 0, null],
  ];
  for (const [subject, mergedParentNumber, expected] of cases) {
    assert.equal(parseMergeSubject(subject, mergedParentNumber).name, expected);
  }
});
