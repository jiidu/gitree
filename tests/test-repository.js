import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

const FIRST_COMMIT_TIME = 1_700_000_000;
const SECONDS_BETWEEN_COMMITS = 3600;

/** A real repository in a temporary folder, made with the git command line. */
export class TestRepository {
  constructor() {
    this.path = mkdtempSync(join(tmpdir(), 'gitree-test-'));
    this.commitCount = 0;
    this.git('init', '--quiet', '--initial-branch=main');
  }

  git(...args) {
    const date = `${FIRST_COMMIT_TIME + this.commitCount * SECONDS_BETWEEN_COMMITS} +0200`;
    // The settings of the person who runs the tests must not affect the result.
    const env = {
      ...process.env,
      GIT_CONFIG_GLOBAL: '/dev/null',
      GIT_CONFIG_SYSTEM: '/dev/null',
      GIT_AUTHOR_NAME: 'Äiti Test',
      GIT_AUTHOR_EMAIL: 'test@example.com',
      GIT_COMMITTER_NAME: 'Äiti Test',
      GIT_COMMITTER_EMAIL: 'test@example.com',
      GIT_AUTHOR_DATE: date,
      GIT_COMMITTER_DATE: date,
    };
    return execFileSync('git', args, { cwd: this.path, env, encoding: 'utf8' }).trim();
  }

  commit(subject, file = 'src/file.txt') {
    this.commitCount++;
    mkdirSync(dirname(join(this.path, file)), { recursive: true });
    writeFileSync(join(this.path, file), `${subject}\n`.repeat(20) + this.commitCount);
    this.git('add', '.');
    this.git('commit', '--quiet', '-m', subject);
  }

  merge(branch) {
    this.commitCount++;
    this.git('merge', '--quiet', '--no-ff', '--no-edit', branch);
  }

  remove() {
    rmSync(this.path, { recursive: true });
  }
}

/** main with a merged and deleted feature, a tag and a branch in progress. */
export function createSampleRepository() {
  const repository = new TestRepository();
  repository.commit('First');
  repository.commit('Second', 'docs/guide.txt');
  repository.git('checkout', '--quiet', '-b', 'feature');
  repository.commit('Feature one', 'src/feature.txt');
  repository.commit('Feature two', 'src/feature.txt');
  repository.git('checkout', '--quiet', 'main');
  repository.commit('Third');
  repository.merge('feature');
  repository.git('branch', '-d', 'feature');
  repository.git('tag', '-a', 'v1.0', '-m', 'Version 1.0');
  repository.git('checkout', '--quiet', '-b', 'wip');
  repository.commit('Unfinished work');
  repository.git('checkout', '--quiet', 'main');
  return repository;
}
