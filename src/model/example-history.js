/** A small made-up repository that shows every feature of the tree before the user opens a real one. */

const START_TIME = Date.UTC(2025, 0, 6) / 1000;
const SECONDS_BETWEEN_COMMITS = 2.5 * 24 * 60 * 60;
const AUTHORS = ['Aino', 'Bertil', 'Carmen', 'Dmitri'];

class ExampleRepository {
  constructor() {
    this.commits = [];
    this.tips = new Map();
    this.tags = [];
  }

  addCommit(branch, subject, parents) {
    const number = this.commits.length;
    const hash = (number + 1).toString(16).padStart(40, '0');
    this.commits.push({
      hash,
      parents,
      author: AUTHORS[(number * 7) % AUTHORS.length],
      time: START_TIME + number * SECONDS_BETWEEN_COMMITS,
      subject,
    });
    this.tips.set(branch, hash);
  }

  commit(branch, count, subject) {
    for (let i = 1; i <= count; i++) {
      const tip = this.tips.get(branch);
      this.addCommit(branch, `${subject}, part ${i}`, tip ? [tip] : []);
    }
  }

  branch(name, from) {
    this.tips.set(name, this.tips.get(from));
  }

  merge(branch, into) {
    this.addCommit(into, `Merge branch '${branch}' into ${into}`, [
      this.tips.get(into),
      this.tips.get(branch),
    ]);
  }

  tag(name, branch) {
    this.tags.push({ name, hash: this.tips.get(branch), kind: 'tag' });
  }

  delete(...branches) {
    branches.forEach(branch => this.tips.delete(branch));
  }
}

export function createExampleSource() {
  const repository = new ExampleRepository();
  repository.commit('main', 5, 'Plant the seed');
  repository.branch('experiment', 'main');
  repository.commit('experiment', 7, 'Try another idea');
  repository.commit('main', 3, 'Strengthen the stem');

  const features = [
    ['login', 6],
    ['search', 11],
    ['dark-mode', 4],
    ['api-v2', 14],
    ['translations', 8],
    ['offline', 9],
    ['faster-start', 5],
    ['new-icons', 3],
  ];
  features.forEach(([name, size], number) => {
    repository.branch(name, 'main');
    repository.commit(name, Math.ceil(size / 2), `Work on ${name}`);
    if (name === 'api-v2') {
      repository.branch('api-tests', name);
      repository.commit('api-tests', 5, 'Test the API');
      repository.merge('api-tests', name);
      repository.delete('api-tests');
    }
    repository.commit('main', 2, 'Small fixes');
    repository.commit(name, Math.floor(size / 2), `Finish ${name}`);
    repository.merge(name, 'main');
    repository.delete(name);
    if (number % 3 === 1) {
      repository.tag(`v${(number + 2) / 3}.0`, 'main');
    }
  });

  repository.branch('payments', 'main');
  repository.commit('payments', 9, 'Take payments');
  repository.branch('payments-refunds', 'payments');
  repository.commit('payments-refunds', 4, 'Refund a payment');
  repository.commit('main', 4, 'Polish');
  repository.branch('redesign', 'main');
  repository.commit('redesign', 6, 'Redesign the front page');
  repository.commit('main', 2, 'Prepare the next release');

  const branches = [...repository.tips].map(([name, hash]) => ({ name, hash, kind: 'branch' }));
  return {
    name: 'Example tree',
    url: null,
    commits: repository.commits,
    refs: [...branches, ...repository.tags],
    defaultBranch: 'main',
    headHash: repository.tips.get('main'),
    directories: [
      { name: 'src', fileCount: 84 },
      { name: 'tests', fileCount: 41 },
      { name: 'docs', fileCount: 17 },
      { name: 'assets', fileCount: 29 },
      { name: 'scripts', fileCount: 6 },
    ],
    notices: [],
  };
}
