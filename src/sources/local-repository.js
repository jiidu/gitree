/** Reads the history of a repository on the user's own disk straight from its .git folder. */
import { subfolder } from './folder.js';
import { ObjectStore } from './object-store.js';
import { parseCommit, parseTagTarget, parseTree } from './object-parsers.js';

const PARALLEL_READS = 64;
const PROGRESS_INTERVAL = 500;
const COMMON_TRUNK_NAMES = ['main', 'master', 'trunk'];

export async function readLocalRepository(folder, onProgress = () => {}) {
  const gitFolder = await findGitFolder(folder);
  await rejectUnsupportedFormats(gitFolder);

  onProgress('Opening the repository…');
  const store = await ObjectStore.open(gitFolder);
  const { refs, remoteHead } = await readRefs(gitFolder, store);
  const head = await readHead(gitFolder, refs);
  const tips = refs.map(ref => ref.hash);
  if (head.hash) {
    tips.push(head.hash);
  }
  if (tips.length === 0) {
    throw new Error('This repository has no commits yet.');
  }

  const commits = await collectCommits(store, tips, onProgress);
  return {
    name: folder.name,
    url: null,
    commits,
    refs,
    defaultBranch: chooseDefaultBranch(refs, remoteHead, head.branch),
    headHash: head.hash,
    directories: await countFilesByDirectory(store, head.hash),
    notices: [],
  };
}

async function findGitFolder(folder) {
  if (await folder.readFile('.git/HEAD')) {
    return subfolder(folder, '.git');
  }
  // The user may have picked the .git folder itself, or a bare repository.
  if ((await folder.readFile('HEAD')) && (await folder.list('objects')).folders.length > 0) {
    return folder;
  }
  if (await folder.readFile('.git')) {
    throw new Error('This folder is a worktree or a submodule. Pick the main repository folder instead.');
  }
  throw new Error(`There is no git repository in "${folder.name}". Pick the folder that contains .git.`);
}

async function readText(gitFolder, path) {
  const file = await gitFolder.readFile(path);
  return file ? file.text() : '';
}

async function rejectUnsupportedFormats(gitFolder) {
  const config = await readText(gitFolder, 'config');
  if (/objectformat\s*=\s*sha256/i.test(config)) {
    throw new Error('Repositories that use SHA-256 hashes are not supported yet.');
  }
  if (/refstorage\s*=\s*reftable/i.test(config)) {
    throw new Error('Repositories that store refs as reftables are not supported yet.');
  }
}

/** All ref files below refs/, and the refs git has packed into one file. Loose files are the newer ones. */
async function readRawRefs(gitFolder) {
  const rawRefs = new Map();
  for (const line of (await readText(gitFolder, 'packed-refs')).split('\n')) {
    const match = line.match(/^([0-9a-f]{40}) (\S+)/);
    if (match) {
      rawRefs.set(match[2], match[1]);
    }
  }

  async function readLooseRefs(path) {
    const { files, folders } = await gitFolder.list(path);
    for (const name of files) {
      rawRefs.set(`${path}/${name}`, (await readText(gitFolder, `${path}/${name}`)).trim());
    }
    for (const name of folders) {
      await readLooseRefs(`${path}/${name}`);
    }
  }
  for (const path of ['refs/heads', 'refs/remotes', 'refs/tags']) {
    await readLooseRefs(path);
  }
  return rawRefs;
}

async function readRefs(gitFolder, store) {
  const rawRefs = await readRawRefs(gitFolder);
  const refs = [];
  let remoteHead = null;

  // Local branches come first so that they win over their remote copies.
  const kindOrder = ['refs/heads/', 'refs/remotes/', 'refs/tags/'];
  for (const prefix of kindOrder) {
    for (const [path, value] of rawRefs) {
      if (!path.startsWith(prefix)) {
        continue;
      }
      let name = path.slice(prefix.length);
      if (prefix === 'refs/remotes/') {
        name = name.slice(name.indexOf('/') + 1);
        if (name === 'HEAD') {
          remoteHead = value.match(/^ref: refs\/remotes\/[^/]+\/(.+)$/)?.[1] ?? remoteHead;
          continue;
        }
      }
      const hash = await resolveToCommit(store, value);
      const isDuplicate = refs.some(ref => ref.name === name && ref.hash === hash);
      if (hash && !isDuplicate) {
        refs.push({ name, hash, kind: prefix === 'refs/tags/' ? 'tag' : 'branch' });
      }
    }
  }
  return { refs, remoteHead };
}

/** Follows annotated tags to the commit. Null for tags of files or trees and for missing objects. */
async function resolveToCommit(store, hash) {
  let object = /^[0-9a-f]{40}$/.test(hash) ? await store.read(hash) : null;
  while (object?.type === 'tag') {
    hash = parseTagTarget(object.data);
    object = await store.read(hash);
  }
  return object?.type === 'commit' ? hash : null;
}

async function readHead(gitFolder, refs) {
  const content = (await readText(gitFolder, 'HEAD')).trim();
  const branch = content.match(/^ref: refs\/heads\/(.+)$/)?.[1] ?? null;
  if (!branch) {
    return { branch: null, hash: content };
  }
  const ref = refs.find(candidate => candidate.kind === 'branch' && candidate.name === branch);
  return { branch, hash: ref?.hash ?? null };
}

function chooseDefaultBranch(refs, remoteHead, headBranch) {
  const branchNames = refs.filter(ref => ref.kind === 'branch').map(ref => ref.name);
  const candidates = [remoteHead, ...COMMON_TRUNK_NAMES, headBranch];
  return candidates.find(name => branchNames.includes(name)) ?? branchNames[0] ?? null;
}

/** Walks from the tips towards the first commit, many commits at a time. */
async function collectCommits(store, tips, onProgress) {
  const commits = [];
  const seen = new Set(tips);
  const queue = [...seen];

  async function readNext() {
    const hash = queue.pop();
    const object = await store.read(hash);
    // In a shallow clone the oldest commits name parents that were never downloaded.
    if (object?.type !== 'commit') {
      return;
    }
    const commit = parseCommit(hash, object.data);
    commits.push(commit);
    if (commits.length % PROGRESS_INTERVAL === 0) {
      onProgress(`Reading commits: ${commits.length}`);
    }
    for (const parent of commit.parents) {
      if (!seen.has(parent)) {
        seen.add(parent);
        queue.push(parent);
      }
    }
  }

  while (queue.length > 0) {
    const batchSize = Math.min(queue.length, PARALLEL_READS);
    await Promise.all(Array.from({ length: batchSize }, readNext));
  }
  return commits;
}

/** How many files each top-level directory has in the checked out commit. */
async function countFilesByDirectory(store, commitHash) {
  const commit = commitHash && (await store.read(commitHash));
  if (!commit) {
    return [];
  }

  async function readTree(hash) {
    const object = await store.read(hash);
    return object ? parseTree(object.data) : [];
  }

  async function countFiles(hash) {
    const entries = await readTree(hash);
    const counts = await Promise.all(entries.map(entry => (entry.isFolder ? countFiles(entry.hash) : 1)));
    return counts.reduce((sum, count) => sum + count, 0);
  }

  const treeHash = new TextDecoder().decode(commit.data).match(/^tree ([0-9a-f]+)/)[1];
  const folders = (await readTree(treeHash)).filter(entry => entry.isFolder);
  return Promise.all(
    folders.map(async folder => ({ name: folder.name, fileCount: await countFiles(folder.hash) }))
  );
}
