import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { readLocalRepository } from '../../src/sources/local-repository.js';
import { folderFromDisk } from '../node-folder.js';
import { createSampleRepository } from '../test-repository.js';

let repository;

before(() => {
  repository = createSampleRepository();
});
after(() => repository.remove());

/** What git itself says about the commits, in the same form as the reader gives them. */
function commitsAccordingToGit() {
  const lines = repository.git('log', '--all', '--format=%H%x09%P%x09%an%x09%ct%x09%s').split('\n');
  return lines.map(line => {
    const [hash, parents, author, time, subject] = line.split('\t');
    return { hash, parents: parents.split(' ').filter(Boolean), author, time: Number(time), subject };
  });
}

const byHash = (a, b) => a.hash.localeCompare(b.hash);

async function checkAgainstGit() {
  const source = await readLocalRepository(folderFromDisk(repository.path));
  assert.deepEqual(source.commits.sort(byHash), commitsAccordingToGit().sort(byHash));
  assert.equal(source.defaultBranch, 'main');
  assert.equal(source.headHash, repository.git('rev-parse', 'HEAD'));
  assert.deepEqual(source.refs, [
    { name: 'main', hash: repository.git('rev-parse', 'main'), kind: 'branch' },
    { name: 'wip', hash: repository.git('rev-parse', 'wip'), kind: 'branch' },
    { name: 'v1.0', hash: repository.git('rev-parse', 'v1.0^{commit}'), kind: 'tag' },
  ]);
  assert.deepEqual(source.directories, [
    { name: 'docs', fileCount: 1 },
    { name: 'src', fileCount: 2 },
  ]);
}

test('reads loose objects and refs', checkAgainstGit);

test('reads packed objects and refs', async () => {
  repository.git('gc', '--quiet', '--aggressive');
  await checkAgainstGit();
});

test('says so when the folder is not a repository', async () => {
  const emptyFolder = mkdtempSync(join(tmpdir(), 'gitree-empty-'));
  await assert.rejects(readLocalRepository(folderFromDisk(emptyFolder)), /no git repository/);
  rmSync(emptyFolder, { recursive: true });
});
