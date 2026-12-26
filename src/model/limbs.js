/**
 * Divides the commits of a history into limbs: the trunk is the main branch, and every other branch, also a
 * merged and deleted one, is a limb that grows from the commit it was started from.
 *
 * Every commit belongs to exactly one limb. A limb always comes after its parent in the returned list.
 */
import { parseMergeSubject } from './merge-message.js';

export const LimbState = Object.freeze({
  LIVE: 'live',
  MERGED: 'merged',
  STALE: 'stale',
});

const STALE_AFTER_DAYS = 90;
const SECONDS_PER_DAY = 24 * 60 * 60;

// Long-lived branches claim the commits they share with short-lived ones.
const LONG_LIVED_NAMES = ['dev', 'develop', 'development', 'next', 'staging'];

const UNNAMED_BRANCH = 'unnamed branch';

export function buildLimbs(history) {
  const builder = new LimbBuilder(history);
  builder.growFromRefs();
  builder.growFromMerges();
  builder.growFromTags();
  builder.attachRefs();
  builder.recordMerges();
  builder.setStates();
  builder.renameTrunkCopies();
  return builder.limbs;
}

class LimbBuilder {
  constructor(history) {
    this.history = history;
    this.commits = history.commits;
    this.limbs = [];
    this.limbOfCommit = new Array(this.commits.length).fill(null);
  }

  createLimb(name, forkCommit, commits) {
    const parent = forkCommit === null ? null : this.limbOfCommit[forkCommit];
    const limb = {
      id: this.limbs.length,
      name,
      parent,
      forkCommit,
      startsFromMissingParent: false,
      commits,
      branchNames: [],
      tagsByCommit: new Map(),
      mergeCommit: null,
      pullRequest: null,
      state: LimbState.LIVE,
    };
    this.limbs.push(limb);
    return limb;
  }

  /**
   * Follows first parents from the tip until a commit that already belongs to some limb.
   * Returns the commits that got a limb now.
   */
  claimCommits(name, tip) {
    const claimed = [];
    let commit = tip;
    while (commit !== null && this.limbOfCommit[commit] === null) {
      claimed.push(commit);
      commit = this.commits[commit].parentIndexes[0] ?? null;
    }
    if (claimed.length === 0) {
      return claimed;
    }
    claimed.reverse();

    // Work that continues from the very tip of a branch with the same name is still the same limb.
    const parent = commit === null ? null : this.limbOfCommit[commit];
    const continuesParent = parent?.name === name && parent.commits.at(-1) === commit;
    const limb = continuesParent ? parent : this.createLimb(name, commit, []);
    if (!continuesParent) {
      limb.startsFromMissingParent = commit === null && this.commits[claimed[0]].parents.length > 0;
    }
    for (const claimedCommit of claimed) {
      limb.commits.push(claimedCommit);
      this.limbOfCommit[claimedCommit] = limb;
    }
    return claimed;
  }

  /**
   * The order decides which limb gets the commits that several branches share: first the trunk, then the
   * long-lived branches, then everything that was merged into those, and only then the other branches.
   */
  growFromRefs() {
    const { refs, defaultBranch, headIndex } = this.history;
    const branches = refs.filter(ref => ref.kind === 'branch').sort((a, b) => a.commitIndex - b.commitIndex);
    const isTrunk = ref => ref.name === defaultBranch;
    const isLongLived = ref => LONG_LIVED_NAMES.includes(ref.name);
    const claimAll = chosenRefs => chosenRefs.forEach(ref => this.claimCommits(ref.name, ref.commitIndex));

    // A local main branch can be older than its remote copy or have diverged from it: the newest is the trunk.
    claimAll(branches.filter(isTrunk).reverse());
    claimAll(branches.filter(isLongLived));
    this.growFromMerges();
    claimAll(branches);
    if (headIndex !== null) {
      this.claimCommits('HEAD', headIndex);
    }
  }

  /** Branches that were merged and deleted live on as the second parents of merge commits. */
  growFromMerges() {
    const queue = this.limbs.flatMap(limb => limb.commits);
    for (const mergeCommit of queue) {
      const { parentIndexes, subject } = this.commits[mergeCommit];
      parentIndexes.slice(1).forEach((tip, mergedParentNumber) => {
        if (tip === null || this.limbOfCommit[tip] !== null) {
          return;
        }
        const name = parseMergeSubject(subject, mergedParentNumber).name ?? this.findBranchNameAt(tip);
        // The loop also visits what is added here, so merges inside merged branches are found too.
        queue.push(...this.claimCommits(name ?? UNNAMED_BRANCH, tip));
      });
    }
  }

  findBranchNameAt(commitIndex) {
    const ref = this.history.refs.find(
      candidate => candidate.kind === 'branch' && candidate.commitIndex === commitIndex
    );
    return ref?.name ?? null;
  }

  growFromTags() {
    for (const ref of this.history.refs) {
      if (ref.kind === 'tag' && this.limbOfCommit[ref.commitIndex] === null) {
        this.claimCommits(ref.name, ref.commitIndex);
        this.growFromMerges();
      }
    }
  }

  attachRefs() {
    for (const ref of this.history.refs) {
      const limb = this.limbOfCommit[ref.commitIndex];
      if (ref.kind === 'tag') {
        const names = limb.tagsByCommit.get(ref.commitIndex) ?? [];
        limb.tagsByCommit.set(ref.commitIndex, [...names, ref.name]);
      } else if (limb.name === ref.name) {
        limb.branchNames = [ref.name];
      } else {
        // The branch has no commits of its own, so it is only a sprout on another limb.
        const sprout = this.createLimb(ref.name, ref.commitIndex, []);
        sprout.branchNames = [ref.name];
      }
    }
  }

  recordMerges() {
    this.commits.forEach((commit, commitIndex) => {
      commit.parentIndexes.slice(1).forEach((tip, mergedParentNumber) => {
        const limb = tip === null ? null : this.limbOfCommit[tip];
        const isTip = limb?.commits.at(-1) === tip;
        if (limb?.id > 0 && isTip && limb.mergeCommit === null) {
          limb.mergeCommit = commitIndex;
          limb.pullRequest = parseMergeSubject(commit.subject, mergedParentNumber).pullRequest;
        }
      });
    });
  }

  setStates() {
    const newestTime = this.commits.at(-1).time;
    for (const limb of this.limbs) {
      const isTrunk = limb.id === 0;
      const isSprout = limb.commits.length === 0;
      const lastTime = isSprout ? newestTime : this.commits[limb.commits.at(-1)].time;
      const ageInDays = (newestTime - lastTime) / SECONDS_PER_DAY;
      if (isTrunk) {
        limb.state = LimbState.LIVE;
      } else if (isSprout || limb.mergeCommit !== null) {
        limb.state = LimbState.MERGED;
      } else {
        limb.state = ageInDays > STALE_AFTER_DAYS ? LimbState.STALE : LimbState.LIVE;
      }
    }
  }

  /** After a rewritten history the local and the remote main can both exist with different commits. */
  renameTrunkCopies() {
    const [trunk, ...others] = this.limbs;
    for (const limb of others) {
      if (limb.name === trunk.name && limb.branchNames.length > 0) {
        limb.name = `${limb.name} (diverged copy)`;
      }
    }
  }
}
