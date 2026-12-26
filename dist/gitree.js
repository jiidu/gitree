(() => {
  // src/model/example-history.js
  var START_TIME = Date.UTC(2025, 0, 6) / 1e3;
  var SECONDS_BETWEEN_COMMITS = 2.5 * 24 * 60 * 60;
  var AUTHORS = ["Aino", "Bertil", "Carmen", "Dmitri"];
  var ExampleRepository = class {
    constructor() {
      this.commits = [];
      this.tips = /* @__PURE__ */ new Map();
      this.tags = [];
    }
    addCommit(branch, subject, parents) {
      const number = this.commits.length;
      const hash = (number + 1).toString(16).padStart(40, "0");
      this.commits.push({
        hash,
        parents,
        author: AUTHORS[number * 7 % AUTHORS.length],
        time: START_TIME + number * SECONDS_BETWEEN_COMMITS,
        subject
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
        this.tips.get(branch)
      ]);
    }
    tag(name, branch) {
      this.tags.push({ name, hash: this.tips.get(branch), kind: "tag" });
    }
    delete(...branches) {
      branches.forEach((branch) => this.tips.delete(branch));
    }
  };
  function createExampleSource() {
    const repository = new ExampleRepository();
    repository.commit("main", 5, "Plant the seed");
    repository.branch("experiment", "main");
    repository.commit("experiment", 7, "Try another idea");
    repository.commit("main", 3, "Strengthen the stem");
    const features = [
      ["login", 6],
      ["search", 11],
      ["dark-mode", 4],
      ["api-v2", 14],
      ["translations", 8],
      ["offline", 9],
      ["faster-start", 5],
      ["new-icons", 3]
    ];
    features.forEach(([name, size], number) => {
      repository.branch(name, "main");
      repository.commit(name, Math.ceil(size / 2), `Work on ${name}`);
      if (name === "api-v2") {
        repository.branch("api-tests", name);
        repository.commit("api-tests", 5, "Test the API");
        repository.merge("api-tests", name);
        repository.delete("api-tests");
      }
      repository.commit("main", 2, "Small fixes");
      repository.commit(name, Math.floor(size / 2), `Finish ${name}`);
      repository.merge(name, "main");
      repository.delete(name);
      if (number % 3 === 1) {
        repository.tag(`v${(number + 2) / 3}.0`, "main");
      }
    });
    repository.branch("payments", "main");
    repository.commit("payments", 9, "Take payments");
    repository.branch("payments-refunds", "payments");
    repository.commit("payments-refunds", 4, "Refund a payment");
    repository.commit("main", 4, "Polish");
    repository.branch("redesign", "main");
    repository.commit("redesign", 6, "Redesign the front page");
    repository.commit("main", 2, "Prepare the next release");
    const branches = [...repository.tips].map(([name, hash]) => ({ name, hash, kind: "branch" }));
    return {
      name: "Example tree",
      url: null,
      commits: repository.commits,
      refs: [...branches, ...repository.tags],
      defaultBranch: "main",
      headHash: repository.tips.get("main"),
      directories: [
        { name: "src", fileCount: 84 },
        { name: "tests", fileCount: 41 },
        { name: "docs", fileCount: 17 },
        { name: "assets", fileCount: 29 },
        { name: "scripts", fileCount: 6 }
      ],
      notices: []
    };
  }

  // src/sources/folder.js
  var EMPTY_LISTING = { files: [], folders: [] };
  function splitPath(path) {
    return path.split("/").filter(Boolean);
  }
  function isMissingEntry(error) {
    return error.name === "NotFoundError" || error.name === "TypeMismatchError";
  }
  function folderFromHandle(rootHandle) {
    async function openFolder2(names) {
      let handle = rootHandle;
      for (const name of names) {
        handle = await handle.getDirectoryHandle(name);
      }
      return handle;
    }
    return {
      name: rootHandle.name,
      async readFile(path) {
        const names = splitPath(path);
        const fileName = names.pop();
        try {
          const parent = await openFolder2(names);
          const fileHandle = await parent.getFileHandle(fileName);
          return await fileHandle.getFile();
        } catch (error) {
          if (isMissingEntry(error)) {
            return null;
          }
          throw error;
        }
      },
      async list(path) {
        try {
          const handle = await openFolder2(splitPath(path));
          const listing = { files: [], folders: [] };
          for await (const entry of handle.values()) {
            const names = entry.kind === "file" ? listing.files : listing.folders;
            names.push(entry.name);
          }
          return listing;
        } catch (error) {
          if (isMissingEntry(error)) {
            return EMPTY_LISTING;
          }
          throw error;
        }
      }
    };
  }
  function folderFromFileList(fileList) {
    const filesByPath = /* @__PURE__ */ new Map();
    const listings = /* @__PURE__ */ new Map();
    let rootName = "";
    function listingOf(path) {
      if (!listings.has(path)) {
        listings.set(path, { files: /* @__PURE__ */ new Set(), folders: /* @__PURE__ */ new Set() });
      }
      return listings.get(path);
    }
    for (const file of fileList) {
      const [root, ...names] = splitPath(file.webkitRelativePath);
      rootName = root;
      filesByPath.set(names.join("/"), file);
      const fileName = names.pop();
      listingOf(names.join("/")).files.add(fileName);
      while (names.length > 0) {
        const folderName = names.pop();
        listingOf(names.join("/")).folders.add(folderName);
      }
    }
    return {
      name: rootName,
      async readFile(path) {
        return filesByPath.get(splitPath(path).join("/")) ?? null;
      },
      async list(path) {
        const listing = listings.get(splitPath(path).join("/"));
        return listing ? { files: [...listing.files], folders: [...listing.folders] } : EMPTY_LISTING;
      }
    };
  }
  function subfolder(folder, path) {
    return {
      name: folder.name,
      readFile: (child) => folder.readFile(`${path}/${child}`),
      list: (child) => folder.list(`${path}/${child}`)
    };
  }

  // src/sources/github-client.js
  var API_ROOT = "https://api.github.com";
  var PAGE_SIZE = 100;
  var GithubError = class extends Error {
    constructor(response) {
      super(explainFailure(response));
      this.status = response.status;
    }
  };
  var GithubClient = class {
    constructor(token, requestBudget) {
      this.headers = { Accept: "application/vnd.github+json" };
      if (token) {
        this.headers.Authorization = `Bearer ${token}`;
      }
      this.remainingRequests = requestBudget;
    }
    async get(path) {
      this.remainingRequests--;
      let response;
      try {
        response = await fetch(API_ROOT + path, { headers: this.headers });
      } catch {
        throw new Error("Could not reach GitHub. Check the network connection and try again.");
      }
      if (!response.ok) {
        throw new GithubError(response);
      }
      const requestsLeftThisHour = Number(response.headers.get("x-ratelimit-remaining") ?? Infinity);
      this.remainingRequests = Math.min(this.remainingRequests, requestsLeftThisHour);
      return { data: await response.json(), lastPage: parseLastPage(response.headers.get("link")) };
    }
    async getAllPages(path) {
      const pagePath = (page) => `${path}?per_page=${PAGE_SIZE}&page=${page}`;
      const first = await this.get(pagePath(1));
      const items = [...first.data];
      for (let page = 2; page <= first.lastPage && this.remainingRequests > 0; page++) {
        items.push(...(await this.get(pagePath(page))).data);
      }
      return items;
    }
  };
  function explainFailure(response) {
    if (response.status === 401) {
      return "GitHub did not accept the access token.";
    }
    if (response.status === 404) {
      return "GitHub has nothing public with that name. A private repository needs an access token.";
    }
    if (response.status === 409) {
      return "This repository has no commits yet.";
    }
    if (response.headers.get("x-ratelimit-remaining") === "0") {
      const resetTime = new Date(Number(response.headers.get("x-ratelimit-reset")) * 1e3);
      const clock = resetTime.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
      return `GitHub's hourly request limit is used up. Try again after ${clock}, or add an access token.`;
    }
    return `GitHub answered with an error (${response.status}). Try again in a moment.`;
  }
  function parseLastPage(linkHeader) {
    const match = linkHeader?.match(/[?&]page=(\d+)[^>]*>; rel="last"/);
    return match ? Number(match[1]) : 1;
  }

  // src/sources/inflate.js
  async function inflate(compressedBytes) {
    const decompressor = new DecompressionStream("deflate");
    const stream = new Blob([compressedBytes]).stream().pipeThrough(decompressor);
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }

  // src/sources/packfile.js
  var HASH_BYTES = 20;
  var INDEX_MAGIC = 4285812579;
  var INDEX_VERSION = 2;
  var INDEX_HEADER_BYTES = 8;
  var FANOUT_ENTRIES = 256;
  var LARGE_OFFSET_FLAG = 2147483648;
  var TYPE_NAMES = { 1: "commit", 2: "tree", 3: "blob", 4: "tag" };
  var TYPE_OFFSET_DELTA = 6;
  var TYPE_REFERENCE_DELTA = 7;
  var MAX_OBJECT_HEADER_BYTES = 32;
  var CHUNK_BYTES = 1024 * 1024;
  var MAX_CACHED_CHUNKS = 48;
  var PackIndex = class {
    constructor(buffer) {
      this.view = new DataView(buffer);
      this.bytes = new Uint8Array(buffer);
      if (this.view.getUint32(0) !== INDEX_MAGIC || this.view.getUint32(4) !== INDEX_VERSION) {
        throw new Error('This repository uses an old pack index format. Run "git gc" in it and try again.');
      }
      this.objectCount = this.readFanout(FANOUT_ENTRIES - 1);
      this.hashesStart = INDEX_HEADER_BYTES + FANOUT_ENTRIES * 4;
      const checksumsStart = this.hashesStart + this.objectCount * HASH_BYTES;
      this.offsetsStart = checksumsStart + this.objectCount * 4;
      this.largeOffsetsStart = this.offsetsStart + this.objectCount * 4;
      this.sortedOffsets = new Float64Array(this.objectCount);
      for (let position = 0; position < this.objectCount; position++) {
        this.sortedOffsets[position] = this.readOffset(position);
      }
      this.sortedOffsets.sort();
    }
    readFanout(firstByte) {
      return this.view.getUint32(INDEX_HEADER_BYTES + firstByte * 4);
    }
    readOffset(position) {
      const offset = this.view.getUint32(this.offsetsStart + position * 4);
      if (offset < LARGE_OFFSET_FLAG) {
        return offset;
      }
      const largePosition = offset - LARGE_OFFSET_FLAG;
      return Number(this.view.getBigUint64(this.largeOffsetsStart + largePosition * 8));
    }
    compareHashAt(position, hashBytes) {
      const start2 = this.hashesStart + position * HASH_BYTES;
      for (let i = 0; i < HASH_BYTES; i++) {
        const difference = this.bytes[start2 + i] - hashBytes[i];
        if (difference !== 0) {
          return difference;
        }
      }
      return 0;
    }
    /** Where the object starts in the pack, or null when it is not in this pack. */
    findOffset(hash) {
      const hashBytes = hexToBytes(hash);
      const firstByte = hashBytes[0];
      let low = firstByte === 0 ? 0 : this.readFanout(firstByte - 1);
      let high = this.readFanout(firstByte) - 1;
      while (low <= high) {
        const middle = low + high >> 1;
        const comparison = this.compareHashAt(middle, hashBytes);
        if (comparison === 0) {
          return this.readOffset(middle);
        }
        if (comparison < 0) {
          low = middle + 1;
        } else {
          high = middle - 1;
        }
      }
      return null;
    }
    /** Where the next object starts, which is where this one ends. Null for the last object. */
    findNextOffset(offset) {
      let low = 0;
      let high = this.objectCount;
      while (low < high) {
        const middle = low + high >> 1;
        if (this.sortedOffsets[middle] <= offset) {
          low = middle + 1;
        } else {
          high = middle;
        }
      }
      return low < this.objectCount ? this.sortedOffsets[low] : null;
    }
  };
  var Packfile = class {
    constructor(index, packBlob) {
      this.index = index;
      this.blob = packBlob;
      this.chunks = /* @__PURE__ */ new Map();
    }
    findOffset(hash) {
      return this.index.findOffset(hash);
    }
    readChunk(chunkNumber) {
      let chunk = this.chunks.get(chunkNumber);
      if (chunk) {
        this.chunks.delete(chunkNumber);
      } else {
        const start2 = chunkNumber * CHUNK_BYTES;
        chunk = this.blob.slice(start2, start2 + CHUNK_BYTES).arrayBuffer().then((buffer) => new Uint8Array(buffer));
      }
      this.chunks.set(chunkNumber, chunk);
      if (this.chunks.size > MAX_CACHED_CHUNKS) {
        this.chunks.delete(this.chunks.keys().next().value);
      }
      return chunk;
    }
    async readRange(start2, end) {
      const chunkNumber = Math.floor(start2 / CHUNK_BYTES);
      const chunkStart = chunkNumber * CHUNK_BYTES;
      if (end <= chunkStart + CHUNK_BYTES) {
        const chunk = await this.readChunk(chunkNumber);
        return chunk.subarray(start2 - chunkStart, end - chunkStart);
      }
      return new Uint8Array(await this.blob.slice(start2, end).arrayBuffer());
    }
    /**
     * Reads and unpacks the object at the given offset.
     * `readByHash` finds the base of a delta that refers to its base by hash.
     */
    async readObject(offset, readByHash) {
      const end = this.index.findNextOffset(offset) ?? this.blob.size - HASH_BYTES;
      const bytes = await this.readRange(offset, end);
      const header = parseObjectHeader(bytes.subarray(0, MAX_OBJECT_HEADER_BYTES));
      const data = await inflate(bytes.subarray(header.length));
      if (header.type === TYPE_OFFSET_DELTA) {
        const base = await this.readObject(offset - header.baseDistance, readByHash);
        return { type: base.type, data: applyDelta(base.data, data) };
      }
      if (header.type === TYPE_REFERENCE_DELTA) {
        const base = await readByHash(header.baseHash);
        return { type: base.type, data: applyDelta(base.data, data) };
      }
      return { type: TYPE_NAMES[header.type], data };
    }
  };
  function parseObjectHeader(bytes) {
    let position = 0;
    const type = bytes[0] >> 4 & 7;
    while (bytes[position++] & 128) ;
    if (type === TYPE_OFFSET_DELTA) {
      let byte = bytes[position++];
      let baseDistance = byte & 127;
      while (byte & 128) {
        byte = bytes[position++];
        baseDistance = (baseDistance + 1) * 128 + (byte & 127);
      }
      return { type, baseDistance, length: position };
    }
    if (type === TYPE_REFERENCE_DELTA) {
      const baseHash = bytesToHex(bytes.subarray(position, position + HASH_BYTES));
      return { type, baseHash, length: position + HASH_BYTES };
    }
    return { type, length: position };
  }
  function applyDelta(base, delta) {
    let position = 0;
    function readSize() {
      let size = 0;
      let factor = 1;
      let byte;
      do {
        byte = delta[position++];
        size += (byte & 127) * factor;
        factor *= 128;
      } while (byte & 128);
      return size;
    }
    function readSparseNumber(flags, byteCount) {
      let number = 0;
      for (let i = 0; i < byteCount; i++) {
        if (flags & 1 << i) {
          number += delta[position++] * 256 ** i;
        }
      }
      return number;
    }
    const baseSize = readSize();
    if (baseSize !== base.length) {
      throw new Error("A packed object does not match its base. The repository may be damaged.");
    }
    const result = new Uint8Array(readSize());
    const defaultCopySize = 65536;
    let written = 0;
    while (position < delta.length) {
      const instruction = delta[position++];
      if (instruction & 128) {
        const copyStart = readSparseNumber(instruction, 4);
        const copySize = readSparseNumber(instruction >> 4, 3) || defaultCopySize;
        result.set(base.subarray(copyStart, copyStart + copySize), written);
        written += copySize;
      } else {
        result.set(delta.subarray(position, position + instruction), written);
        position += instruction;
        written += instruction;
      }
    }
    return result;
  }
  function bytesToHex(bytes) {
    let hex = "";
    for (const byte of bytes) {
      hex += byte.toString(16).padStart(2, "0");
    }
    return hex;
  }
  function hexToBytes(hex) {
    const bytes = new Uint8Array(hex.length / 2);
    for (let i = 0; i < bytes.length; i++) {
      bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
    }
    return bytes;
  }

  // src/sources/object-parsers.js
  var HASH_BYTES2 = 20;
  var FOLDER_MODE = "40000";
  var decoder = new TextDecoder();
  function parseCommit(hash, data) {
    const text = decoder.decode(data);
    const headerEnd = text.indexOf("\n\n");
    const headers = headerEnd === -1 ? text : text.slice(0, headerEnd);
    const message = headerEnd === -1 ? "" : text.slice(headerEnd + 2);
    const commit = { hash, parents: [], author: "Unknown", time: 0, subject: firstLine(message) };
    for (const line of headers.split("\n")) {
      if (line.startsWith("parent ")) {
        commit.parents.push(line.slice("parent ".length));
      } else if (line.startsWith("author ")) {
        commit.author = parseSignature(line).name || commit.author;
      } else if (line.startsWith("committer ")) {
        commit.time = parseSignature(line).time;
      }
    }
    return commit;
  }
  function parseSignature(line) {
    const match = line.match(/^\w+ (.*?) ?<.*> (-?\d+)/);
    return match ? { name: match[1], time: Number(match[2]) } : { name: "", time: 0 };
  }
  function firstLine(message) {
    return message.trimStart().split("\n", 1)[0];
  }
  function parseTagTarget(data) {
    return decoder.decode(data).match(/^object ([0-9a-f]+)/)[1];
  }
  function parseTree(data) {
    const entries = [];
    let position = 0;
    while (position < data.length) {
      const nameEnd = data.indexOf(0, position);
      const [mode, ...nameParts] = decoder.decode(data.subarray(position, nameEnd)).split(" ");
      const hashStart = nameEnd + 1;
      entries.push({
        name: nameParts.join(" "),
        isFolder: mode === FOLDER_MODE,
        hash: bytesToHex(data.subarray(hashStart, hashStart + HASH_BYTES2))
      });
      position = hashStart + HASH_BYTES2;
    }
    return entries;
  }

  // src/sources/github-commits.js
  var PARALLEL_REQUESTS = 6;
  var MAIN_BRANCH_SHARE = 0.7;
  var CommitLoader = class {
    constructor(client, root, onProgress) {
      this.client = client;
      this.root = root;
      this.onProgress = onProgress;
      this.commits = /* @__PURE__ */ new Map();
    }
    async loadPage(branch, page) {
      const query = `sha=${encodeURIComponent(branch)}&per_page=${PAGE_SIZE}&page=${page}`;
      const { data, lastPage } = await this.client.get(`${this.root}/commits?${query}`);
      const commits = data.map(toCommit);
      for (const commit of commits) {
        this.commits.set(commit.hash, commit);
      }
      this.onProgress(`Reading commits: ${this.commits.size}`);
      return { commits, lastPage };
    }
    /** Returns false when the history was too long to load whole. */
    async loadMainBranch(branch) {
      const pageBudget = Math.max(1, Math.floor(this.client.remainingRequests * MAIN_BRANCH_SHARE));
      const { lastPage } = await this.loadPage(branch, 1);
      const pagesToLoad = Math.min(lastPage, pageBudget);
      let nextPage = 2;
      const loadRemaining = async () => {
        while (nextPage <= pagesToLoad) {
          await this.loadPage(branch, nextPage++);
        }
      };
      await Promise.all(Array.from({ length: PARALLEL_REQUESTS }, loadRemaining));
      return pagesToLoad === lastPage;
    }
    /** Returns the number of branches that did not fit into the request budget. */
    async loadOtherBranches(branches, isMainComplete) {
      let skipped = 0;
      for (const branch of branches) {
        if (this.commits.has(branch.commit.sha)) {
          continue;
        }
        if (this.client.remainingRequests <= 0) {
          skipped++;
          continue;
        }
        await this.loadBranch(branch.name, isMainComplete);
      }
      return skipped;
    }
    async loadBranch(branch, isMainComplete) {
      let page = 1;
      let hasMore = true;
      while (hasMore && this.client.remainingRequests > 0) {
        const { commits, lastPage } = await this.loadPage(branch, page);
        const reachesKnownHistory = commits.every(
          (commit) => commit.parents.every((parent) => this.commits.has(parent))
        );
        hasMore = isMainComplete && !reachesKnownHistory && page < lastPage;
        page++;
      }
    }
  };
  function toCommit(item) {
    return {
      hash: item.sha,
      parents: item.parents.map((parent) => parent.sha),
      author: item.commit.author?.name || "Unknown",
      time: Date.parse(item.commit.committer?.date ?? item.commit.author?.date) / 1e3 || 0,
      subject: firstLine(item.commit.message)
    };
  }

  // src/sources/github-repository.js
  var ANONYMOUS_REQUEST_BUDGET = 40;
  var TOKEN_REQUEST_BUDGET = 400;
  function parseRepositoryAddress(input) {
    const match = input.trim().match(
      /^(?:(?:https?:\/\/)?(?:www\.)?github\.com\/|git@github\.com:)?([\w-]+)\/([\w.-]+?)(?:\.git)?(?:[/?#].*)?$/
    );
    return match ? { owner: match[1], name: match[2] } : null;
  }
  async function readGithubRepository({ owner, name }, token, onProgress = () => {
  }) {
    const client = new GithubClient(token, token ? TOKEN_REQUEST_BUDGET : ANONYMOUS_REQUEST_BUDGET);
    const root = `/repos/${owner}/${name}`;
    onProgress("Asking GitHub about the repository…");
    const { data: repository } = await client.get(root);
    const defaultBranch = repository.default_branch;
    const branches = await client.getAllPages(`${root}/branches`);
    const { data: tags } = await client.get(`${root}/tags?per_page=${PAGE_SIZE}`);
    const tree = await client.get(`${root}/git/trees/${encodeURIComponent(defaultBranch)}?recursive=1`);
    const loader = new CommitLoader(client, root, onProgress);
    const isMainComplete = await loader.loadMainBranch(defaultBranch);
    const skippedBranches = await loader.loadOtherBranches(branches, isMainComplete);
    return {
      name: repository.full_name,
      url: repository.html_url,
      commits: [...loader.commits.values()],
      refs: createRefs(branches, tags, loader.commits),
      defaultBranch,
      headHash: findTip(branches, defaultBranch),
      directories: countFilesByDirectory(tree.data.tree),
      notices: describeGaps({ isMainComplete, skippedBranches, hasToken: Boolean(token) })
    };
  }
  function createRefs(branches, tags, commits) {
    return [
      ...branches.map((branch) => ({ name: branch.name, hash: branch.commit.sha, kind: "branch" })),
      ...tags.map((tag) => ({ name: tag.name, hash: tag.commit.sha, kind: "tag" }))
    ].filter((ref) => commits.has(ref.hash));
  }
  function findTip(branches, name) {
    return branches.find((branch) => branch.name === name)?.commit.sha ?? null;
  }
  function countFilesByDirectory(treeEntries) {
    const counts = /* @__PURE__ */ new Map();
    for (const entry of treeEntries) {
      const slash = entry.path.indexOf("/");
      if (entry.type === "blob" && slash !== -1) {
        const directory = entry.path.slice(0, slash);
        counts.set(directory, (counts.get(directory) ?? 0) + 1);
      }
    }
    return [...counts].map(([name, fileCount]) => ({ name, fileCount }));
  }
  function describeGaps({ isMainComplete, skippedBranches, hasToken }) {
    const gaps = [];
    if (!isMainComplete) {
      gaps.push("Only the newest part of the history is shown.");
    }
    if (skippedBranches > 0) {
      gaps.push(`${skippedBranches} branches are left out.`);
    }
    if (gaps.length > 0) {
      const advice = hasToken ? "a local clone" : "an access token or a local clone";
      gaps.push(`GitHub limits how much can be loaded at once; use ${advice} to see more.`);
    }
    return gaps;
  }

  // src/sources/github-user.js
  var ANONYMOUS_REQUEST_BUDGET2 = 55;
  var TOKEN_REQUEST_BUDGET2 = 600;
  var REQUESTS_PER_REPOSITORY = 2;
  var REQUESTS_TO_KEEP = 8;
  var EXTRA_BRANCHES_PER_REPOSITORY = 2;
  var PARALLEL_REPOSITORIES = 6;
  var STATUS_EMPTY_REPOSITORY = 409;
  function parseUserName(input) {
    const match = input.trim().match(/^(?:(?:https?:\/\/)?(?:www\.)?github\.com\/|@)?([a-z\d](?:[a-z\d-]*[a-z\d])?)\/?$/i);
    return match ? match[1] : null;
  }
  async function readGithubUser(userName, token, onProgress = () => {
  }) {
    const client = new GithubClient(token, token ? TOKEN_REQUEST_BUDGET2 : ANONYMOUS_REQUEST_BUDGET2);
    onProgress("Asking GitHub about the repositories…");
    const { data: listed } = await client.get(`/users/${userName}/repos?per_page=${PAGE_SIZE}&sort=pushed`);
    const own = listed.filter((repository) => !repository.fork && repository.size > 0);
    if (own.length === 0) {
      throw new Error(`${userName} has no public repositories of their own with commits.`);
    }
    const affordable = Math.max(1, Math.floor(client.remainingRequests / REQUESTS_PER_REPOSITORY));
    const chosen = own.slice(0, affordable);
    const { plots, failure } = await loadNewestCommits(client, chosen, onProgress);
    if (plots.length === 0) {
      throw failure ?? new Error(`The repositories of ${userName} have no commits yet.`);
    }
    if (!failure) {
      await loadMoreHistory(client, plots, onProgress);
    }
    return {
      name: listed[0].owner.login,
      repositories: plots.map(toSource),
      notices: describeGaps2({
        forkCount: listed.filter((repository) => repository.fork).length,
        leftOutCount: own.length - chosen.length,
        isCut: plots.some((plot) => plot.loadedPages < plot.lastPage),
        failure
      })
    };
  }
  async function forEachInParallel(items, task) {
    let next = 0;
    const work = async () => {
      while (next < items.length) {
        await task(items[next++]);
      }
    };
    await Promise.all(Array.from({ length: PARALLEL_REPOSITORIES }, work));
  }
  async function loadNewestCommits(client, repositories, onProgress) {
    const plots = [];
    let failure = null;
    let finished = 0;
    await forEachInParallel(repositories, async (repository) => {
      if (failure) {
        return;
      }
      try {
        const root = `/repos/${repository.full_name}`;
        const loader = new CommitLoader(client, root, () => {
        });
        const { lastPage } = await loader.loadPage(repository.default_branch, 1);
        const { data: branches } = await client.get(`${root}/branches?per_page=${PAGE_SIZE}`);
        plots.push({ repository, loader, branches, lastPage, loadedPages: 1 });
      } catch (error) {
        if (error.status !== STATUS_EMPTY_REPOSITORY) {
          failure = error;
        }
      }
      finished++;
      onProgress(`Planting trees: ${finished} of ${repositories.length}`);
    });
    plots.sort((a, b) => repositories.indexOf(a.repository) - repositories.indexOf(b.repository));
    return { plots, failure };
  }
  async function loadMoreHistory(client, plots, onProgress) {
    const canContinue = () => client.remainingRequests > REQUESTS_TO_KEEP;
    try {
      await forEachInParallel(plots, async ({ loader, branches }) => {
        const missing = branches.filter((branch) => !loader.commits.has(branch.commit.sha));
        for (const branch of missing.slice(0, EXTRA_BRANCHES_PER_REPOSITORY)) {
          if (canContinue()) {
            await loader.loadPage(branch.name, 1);
          }
        }
      });
      let unfinished = plots.filter((plot) => plot.loadedPages < plot.lastPage);
      while (unfinished.length > 0 && canContinue()) {
        onProgress("Reading older commits…");
        await forEachInParallel(unfinished, async (plot) => {
          if (canContinue()) {
            await plot.loader.loadPage(plot.repository.default_branch, plot.loadedPages + 1);
            plot.loadedPages++;
          }
        });
        unfinished = unfinished.filter((plot) => plot.loadedPages < plot.lastPage);
      }
    } catch (error) {
      console.warn("Older history was not loaded:", error);
    }
  }
  function toSource({ repository, loader, branches, loadedPages, lastPage }) {
    const isCut = loadedPages < lastPage;
    return {
      name: repository.full_name,
      shortName: repository.name,
      url: repository.html_url,
      commits: [...loader.commits.values()],
      refs: createRefs(branches, [], loader.commits),
      defaultBranch: repository.default_branch,
      headHash: findTip(branches, repository.default_branch),
      directories: [],
      notices: [
        isCut ? "Only the newest commits are here, without tags and directories." : "Tags and directories are not loaded in a forest."
      ]
    };
  }
  function describeGaps2({ forkCount, leftOutCount, isCut, failure }) {
    const gaps = [];
    if (forkCount > 0) {
      gaps.push("Forks are left out.");
    }
    if (leftOutCount > 0) {
      gaps.push(`${leftOutCount} of the least recently updated repositories did not fit into GitHub's limits.`);
    }
    if (isCut) {
      gaps.push("Long histories show only their newest commits.");
    }
    if (failure) {
      gaps.push(`Loading stopped early. ${failure.message}`);
    }
    return gaps;
  }

  // src/sources/object-store.js
  var PACK_FOLDER = "objects/pack";
  var ObjectStore = class _ObjectStore {
    constructor(gitFolder, packs) {
      this.gitFolder = gitFolder;
      this.packs = packs;
    }
    static async open(gitFolder) {
      const { files } = await gitFolder.list(PACK_FOLDER);
      const packs = [];
      for (const indexName of files.filter((name) => name.endsWith(".idx"))) {
        const packName = indexName.replace(/\.idx$/, ".pack");
        const indexFile = await gitFolder.readFile(`${PACK_FOLDER}/${indexName}`);
        const packFile = await gitFolder.readFile(`${PACK_FOLDER}/${packName}`);
        if (packFile) {
          packs.push(new Packfile(new PackIndex(await indexFile.arrayBuffer()), packFile));
        }
      }
      return new _ObjectStore(gitFolder, packs);
    }
    /** Returns { type, data }, or null when the repository does not have the object. */
    async read(hash) {
      for (const pack of this.packs) {
        const offset = pack.findOffset(hash);
        if (offset !== null) {
          return pack.readObject(offset, (baseHash) => this.read(baseHash));
        }
      }
      return this.readLoose(hash);
    }
    async readLoose(hash) {
      const file = await this.gitFolder.readFile(`objects/${hash.slice(0, 2)}/${hash.slice(2)}`);
      if (!file) {
        return null;
      }
      const bytes = await inflate(new Uint8Array(await file.arrayBuffer()));
      const headerEnd = bytes.indexOf(0);
      const header = new TextDecoder().decode(bytes.subarray(0, headerEnd));
      return { type: header.split(" ")[0], data: bytes.subarray(headerEnd + 1) };
    }
  };

  // src/sources/local-repository.js
  var PARALLEL_READS = 64;
  var PROGRESS_INTERVAL = 500;
  var COMMON_TRUNK_NAMES = ["main", "master", "trunk"];
  async function readLocalRepository(folder, onProgress = () => {
  }) {
    const gitFolder = await findGitFolder(folder);
    await rejectUnsupportedFormats(gitFolder);
    onProgress("Opening the repository…");
    const store = await ObjectStore.open(gitFolder);
    const { refs, remoteHead } = await readRefs(gitFolder, store);
    const head = await readHead(gitFolder, refs);
    const tips = refs.map((ref) => ref.hash);
    if (head.hash) {
      tips.push(head.hash);
    }
    if (tips.length === 0) {
      throw new Error("This repository has no commits yet.");
    }
    const commits = await collectCommits(store, tips, onProgress);
    return {
      name: folder.name,
      url: null,
      commits,
      refs,
      defaultBranch: chooseDefaultBranch(refs, remoteHead, head.branch),
      headHash: head.hash,
      directories: await countFilesByDirectory2(store, head.hash),
      notices: []
    };
  }
  async function findGitFolder(folder) {
    if (await folder.readFile(".git/HEAD")) {
      return subfolder(folder, ".git");
    }
    if (await folder.readFile("HEAD") && (await folder.list("objects")).folders.length > 0) {
      return folder;
    }
    if (await folder.readFile(".git")) {
      throw new Error("This folder is a worktree or a submodule. Pick the main repository folder instead.");
    }
    throw new Error(`There is no git repository in "${folder.name}". Pick the folder that contains .git.`);
  }
  async function readText(gitFolder, path) {
    const file = await gitFolder.readFile(path);
    return file ? file.text() : "";
  }
  async function rejectUnsupportedFormats(gitFolder) {
    const config = await readText(gitFolder, "config");
    if (/objectformat\s*=\s*sha256/i.test(config)) {
      throw new Error("Repositories that use SHA-256 hashes are not supported yet.");
    }
    if (/refstorage\s*=\s*reftable/i.test(config)) {
      throw new Error("Repositories that store refs as reftables are not supported yet.");
    }
  }
  async function readRawRefs(gitFolder) {
    const rawRefs = /* @__PURE__ */ new Map();
    for (const line of (await readText(gitFolder, "packed-refs")).split("\n")) {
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
    for (const path of ["refs/heads", "refs/remotes", "refs/tags"]) {
      await readLooseRefs(path);
    }
    return rawRefs;
  }
  async function readRefs(gitFolder, store) {
    const rawRefs = await readRawRefs(gitFolder);
    const refs = [];
    let remoteHead = null;
    const kindOrder = ["refs/heads/", "refs/remotes/", "refs/tags/"];
    for (const prefix of kindOrder) {
      for (const [path, value] of rawRefs) {
        if (!path.startsWith(prefix)) {
          continue;
        }
        let name = path.slice(prefix.length);
        if (prefix === "refs/remotes/") {
          name = name.slice(name.indexOf("/") + 1);
          if (name === "HEAD") {
            remoteHead = value.match(/^ref: refs\/remotes\/[^/]+\/(.+)$/)?.[1] ?? remoteHead;
            continue;
          }
        }
        const hash = await resolveToCommit(store, value);
        const isDuplicate = refs.some((ref) => ref.name === name && ref.hash === hash);
        if (hash && !isDuplicate) {
          refs.push({ name, hash, kind: prefix === "refs/tags/" ? "tag" : "branch" });
        }
      }
    }
    return { refs, remoteHead };
  }
  async function resolveToCommit(store, hash) {
    let object = /^[0-9a-f]{40}$/.test(hash) ? await store.read(hash) : null;
    while (object?.type === "tag") {
      hash = parseTagTarget(object.data);
      object = await store.read(hash);
    }
    return object?.type === "commit" ? hash : null;
  }
  async function readHead(gitFolder, refs) {
    const content = (await readText(gitFolder, "HEAD")).trim();
    const branch = content.match(/^ref: refs\/heads\/(.+)$/)?.[1] ?? null;
    if (!branch) {
      return { branch: null, hash: content };
    }
    const ref = refs.find((candidate) => candidate.kind === "branch" && candidate.name === branch);
    return { branch, hash: ref?.hash ?? null };
  }
  function chooseDefaultBranch(refs, remoteHead, headBranch) {
    const branchNames = refs.filter((ref) => ref.kind === "branch").map((ref) => ref.name);
    const candidates = [remoteHead, ...COMMON_TRUNK_NAMES, headBranch];
    return candidates.find((name) => branchNames.includes(name)) ?? branchNames[0] ?? null;
  }
  async function collectCommits(store, tips, onProgress) {
    const commits = [];
    const seen = new Set(tips);
    const queue = [...seen];
    async function readNext() {
      const hash = queue.pop();
      const object = await store.read(hash);
      if (object?.type !== "commit") {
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
  async function countFilesByDirectory2(store, commitHash) {
    const commit = commitHash && await store.read(commitHash);
    if (!commit) {
      return [];
    }
    async function readTree(hash) {
      const object = await store.read(hash);
      return object ? parseTree(object.data) : [];
    }
    async function countFiles(hash) {
      const entries = await readTree(hash);
      const counts = await Promise.all(entries.map((entry) => entry.isFolder ? countFiles(entry.hash) : 1));
      return counts.reduce((sum, count) => sum + count, 0);
    }
    const treeHash = new TextDecoder().decode(commit.data).match(/^tree ([0-9a-f]+)/)[1];
    const folders = (await readTree(treeHash)).filter((entry) => entry.isFolder);
    return Promise.all(
      folders.map(async (folder) => ({ name: folder.name, fileCount: await countFiles(folder.hash) }))
    );
  }

  // src/view/labels.js
  var FONT_SIZE = 13;
  var PADDING = 4;
  var DISTANCE = 11;
  var BIRD_HEIGHT = 19;
  var MERGED_NAME_MIN_SCALE = 0.7;
  var Priority = { SELECTED: 0, EXISTING_BRANCH: 1, TAG: 2, ROOT: 3, DELETED_BRANCH: 4 };
  function paintLabels(context2, size, camera2, scene2, theme2, selectedLimb) {
    const labels = [
      ...branchLabels(camera2, scene2, selectedLimb),
      ...tagLabels(camera2, scene2),
      ...rootLabels(camera2, scene2)
    ].sort((a, b) => a.priority - b.priority);
    const taken = [];
    context2.textBaseline = "middle";
    context2.lineJoin = "round";
    for (const label of labels) {
      const isStrong = label.priority <= Priority.EXISTING_BRANCH;
      context2.font = `${isStrong ? 600 : 400} ${FONT_SIZE}px ${theme2.font}`;
      const box = findBox(label, context2.measureText(label.text).width, size.width);
      const isOnScreen = box.right > 0 && box.left < size.width && box.bottom > 0 && box.top < size.height;
      if (!isOnScreen || taken.some((other) => overlaps(box, other))) {
        continue;
      }
      taken.push(box);
      const backdrop = label.priority === Priority.ROOT ? theme2.ground : theme2.sky;
      context2.lineWidth = 4;
      context2.strokeStyle = backdrop;
      context2.strokeText(label.text, box.left + PADDING, label.y);
      context2.fillStyle = isStrong ? theme2.ink : theme2.inkSoft;
      context2.fillText(label.text, box.left + PADDING, label.y);
    }
  }
  function paintTreeName(context2, camera2, tree, theme2) {
    const { x, y } = camera2.toScreen(0, 0);
    context2.font = `600 ${FONT_SIZE}px ${theme2.font}`;
    context2.textBaseline = "middle";
    context2.textAlign = "center";
    context2.fillStyle = theme2.ink;
    const text = cutToWidth(context2, tree.name, tree.width * camera2.scale - PADDING);
    context2.fillText(text, x, y + DISTANCE + PADDING);
    context2.textAlign = "start";
  }
  function cutToWidth(context2, text, maxWidth) {
    if (context2.measureText(text).width <= maxWidth) {
      return text;
    }
    let length = text.length - 1;
    while (length > 1 && context2.measureText(`${text.slice(0, length)}…`).width > maxWidth) {
      length--;
    }
    return `${text.slice(0, length)}…`;
  }
  function findBox(label, textWidth, screenWidth) {
    const width = textWidth + PADDING * 2;
    const wantedLeft = label.side === 0 ? label.x - width / 2 : label.side > 0 ? label.x : label.x - width;
    const isPointOnScreen = label.x >= 0 && label.x <= screenWidth;
    const left = isPointOnScreen ? Math.max(Math.min(wantedLeft, screenWidth - width), 0) : wantedLeft;
    return {
      left,
      right: left + width,
      top: label.y - FONT_SIZE / 2 - PADDING,
      bottom: label.y + FONT_SIZE / 2 + PADDING
    };
  }
  function overlaps(a, b) {
    return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
  }
  function limbTitle(limb) {
    return limb.pullRequest === null ? limb.name : `${limb.name} #${limb.pullRequest}`;
  }
  function branchLabels(camera2, scene2, selectedLimb) {
    const labels = [];
    for (const view of scene2.limbViews) {
      const { limb } = view;
      const exists = limb.branchNames.length > 0;
      const isSelected = limb === selectedLimb;
      const isWanted = exists || isSelected || camera2.scale >= MERGED_NAME_MIN_SCALE;
      if (!view.isVisible || !view.isComplete || !isWanted) {
        continue;
      }
      const end = scene2.limbPoint(view, 1);
      const point = camera2.toScreen(end.x, end.y);
      const isTrunk = limb.id === 0;
      const side = isTrunk ? 0 : Math.sign(end.x - view.shape.points[0].x) || 1;
      const branchPriority = exists ? Priority.EXISTING_BRANCH : Priority.DELETED_BRANCH;
      labels.push({
        text: exists ? limb.name : limbTitle(limb),
        x: point.x + side * DISTANCE,
        y: isTrunk ? point.y - DISTANCE - BIRD_HEIGHT * Math.max(camera2.scale, 1) : point.y,
        side,
        priority: isSelected ? Priority.SELECTED : branchPriority
      });
    }
    return labels;
  }
  function tagLabels(camera2, scene2) {
    const labels = [];
    for (const { limb } of scene2.limbViews) {
      for (const [commitIndex, names] of limb.tagsByCommit) {
        if (scene2.isCommitVisible(commitIndex)) {
          const base = scene2.barkPoint(commitIndex);
          const point = camera2.toScreen(base.x, base.y);
          const { side } = scene2.commitPlaces[commitIndex];
          const y = point.y + DISTANCE * Math.max(camera2.scale, 0.5);
          labels.push({
            text: names.join(", "),
            x: point.x + side * DISTANCE,
            y,
            side,
            priority: Priority.TAG
          });
        }
      }
    }
    return labels.reverse();
  }
  function rootLabels(camera2, scene2) {
    return scene2.layout.roots.map((root) => {
      const end = root.points.at(-1);
      const point = camera2.toScreen(end.x, end.y);
      const text = `${root.name} (${root.fileCount})`;
      return { text, x: point.x, y: point.y + DISTANCE, side: 0, priority: Priority.ROOT, share: root.share };
    }).sort((a, b) => b.share - a.share);
  }

  // src/ui/format.js
  var dateFormat = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric" });
  var numberFormat = new Intl.NumberFormat("en-GB");
  function formatDate(unixSeconds) {
    return dateFormat.format(new Date(unixSeconds * 1e3));
  }
  function formatNumber(number) {
    return numberFormat.format(number);
  }
  function countOf(number, singular, plural = `${singular}s`) {
    return `${formatNumber(number)} ${number === 1 ? singular : plural}`;
  }

  // src/model/merge-message.js
  var PULL_REQUEST = /^Merge pull request #(\d+) from [^/\s]+\/(\S+)/;
  var QUOTED_NAMES = /'([^']+)'/g;
  function parseMergeSubject(subject, mergedParentNumber = 0) {
    const pullRequest = subject.match(PULL_REQUEST);
    if (pullRequest) {
      return { name: pullRequest[2], pullRequest: Number(pullRequest[1]) };
    }
    if (subject.startsWith("Merge ")) {
      const sourcePart = subject.replace(/ into .*$/, "");
      const names = [...sourcePart.matchAll(QUOTED_NAMES)].map((match) => match[1]);
      const name = names[mergedParentNumber];
      if (name) {
        const isRemote = subject.startsWith("Merge remote-tracking");
        return { name: isRemote ? name.slice(name.indexOf("/") + 1) : name, pullRequest: null };
      }
    }
    return { name: null, pullRequest: null };
  }

  // src/model/limbs.js
  var LimbState = Object.freeze({
    LIVE: "live",
    MERGED: "merged",
    STALE: "stale"
  });
  var STALE_AFTER_DAYS = 90;
  var SECONDS_PER_DAY = 24 * 60 * 60;
  var LONG_LIVED_NAMES = ["dev", "develop", "development", "next", "staging"];
  var UNNAMED_BRANCH = "unnamed branch";
  function buildLimbs(history) {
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
  var LimbBuilder = class {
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
        tagsByCommit: /* @__PURE__ */ new Map(),
        mergeCommit: null,
        pullRequest: null,
        state: LimbState.LIVE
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
      const branches = refs.filter((ref) => ref.kind === "branch").sort((a, b) => a.commitIndex - b.commitIndex);
      const isTrunk = (ref) => ref.name === defaultBranch;
      const isLongLived = (ref) => LONG_LIVED_NAMES.includes(ref.name);
      const claimAll = (chosenRefs) => chosenRefs.forEach((ref) => this.claimCommits(ref.name, ref.commitIndex));
      claimAll(branches.filter(isTrunk).reverse());
      claimAll(branches.filter(isLongLived));
      this.growFromMerges();
      claimAll(branches);
      if (headIndex !== null) {
        this.claimCommits("HEAD", headIndex);
      }
    }
    /** Branches that were merged and deleted live on as the second parents of merge commits. */
    growFromMerges() {
      const queue = this.limbs.flatMap((limb) => limb.commits);
      for (const mergeCommit of queue) {
        const { parentIndexes, subject } = this.commits[mergeCommit];
        parentIndexes.slice(1).forEach((tip, mergedParentNumber) => {
          if (tip === null || this.limbOfCommit[tip] !== null) {
            return;
          }
          const name = parseMergeSubject(subject, mergedParentNumber).name ?? this.findBranchNameAt(tip);
          queue.push(...this.claimCommits(name ?? UNNAMED_BRANCH, tip));
        });
      }
    }
    findBranchNameAt(commitIndex) {
      const ref = this.history.refs.find(
        (candidate) => candidate.kind === "branch" && candidate.commitIndex === commitIndex
      );
      return ref?.name ?? null;
    }
    growFromTags() {
      for (const ref of this.history.refs) {
        if (ref.kind === "tag" && this.limbOfCommit[ref.commitIndex] === null) {
          this.claimCommits(ref.name, ref.commitIndex);
          this.growFromMerges();
        }
      }
    }
    attachRefs() {
      for (const ref of this.history.refs) {
        const limb = this.limbOfCommit[ref.commitIndex];
        if (ref.kind === "tag") {
          const names = limb.tagsByCommit.get(ref.commitIndex) ?? [];
          limb.tagsByCommit.set(ref.commitIndex, [...names, ref.name]);
        } else if (limb.name === ref.name) {
          limb.branchNames = [ref.name];
        } else {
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
  };

  // src/ui/lists.js
  var STATE_ORDER = [LimbState.LIVE, LimbState.STALE, LimbState.MERGED];
  var STATE_DESCRIPTIONS = {
    [LimbState.LIVE]: "in progress",
    [LimbState.STALE]: "not merged, quiet",
    [LimbState.MERGED]: "merged"
  };
  function createListItem({ name, count, description, leafState, onClick }) {
    const button = document.createElement("button");
    button.type = "button";
    button.title = `${name}: ${description}`;
    button.setAttribute("aria-pressed", "false");
    if (leafState) {
      const leaf = document.createElement("span");
      leaf.className = `leaf ${leafState}`;
      button.append(leaf);
    }
    const nameElement = document.createElement("span");
    nameElement.className = "name";
    nameElement.textContent = name;
    const countElement = document.createElement("span");
    countElement.className = "count";
    countElement.textContent = formatNumber(count);
    button.append(nameElement, countElement);
    button.addEventListener("click", onClick);
    const item = document.createElement("li");
    item.append(button);
    return { item, button };
  }
  function fillList(list, entries) {
    const buttons = /* @__PURE__ */ new Map();
    list.replaceChildren();
    for (const entry of entries) {
      const { item, button } = createListItem(entry);
      buttons.set(entry.key, button);
      list.append(item);
    }
    return (chosenKey) => {
      for (const [key, button] of buttons) {
        button.setAttribute("aria-pressed", String(key === chosenKey));
      }
    };
  }
  function fillBranchList(list, limbs, onChoose) {
    const newestCommit = (limb) => limb.commits.at(-1) ?? limb.forkCommit;
    const [trunk, ...others] = limbs;
    others.sort(
      (a, b) => STATE_ORDER.indexOf(a.state) - STATE_ORDER.indexOf(b.state) || b.branchNames.length - a.branchNames.length || newestCommit(b) - newestCommit(a)
    );
    const entries = [trunk, ...others].map((limb) => ({
      key: limb,
      name: limbTitle(limb),
      count: limb.commits.length,
      description: `${describeState(limb)}, ${countOf(limb.commits.length, "own commit")}`,
      leafState: limb.state,
      onClick: () => onChoose(limb)
    }));
    return fillList(list, entries);
  }
  function fillRepositoryList(list, trees, onChoose) {
    const entries = trees.map((tree) => ({
      key: tree,
      name: tree.name,
      count: tree.scene.history.commits.length,
      description: countOf(tree.scene.history.commits.length, "commit"),
      leafState: null,
      onClick: () => onChoose(tree)
    }));
    fillList(list, entries);
  }
  function describeState(limb) {
    if (limb.id === 0) {
      return "the trunk";
    }
    const existence = limb.branchNames.length > 0 ? "" : ", deleted";
    return STATE_DESCRIPTIONS[limb.state] + existence;
  }
  function countCommitsByAuthor(commits) {
    const counts = /* @__PURE__ */ new Map();
    for (const { author } of commits) {
      counts.set(author, (counts.get(author) ?? 0) + 1);
    }
    return [...counts].sort((a, b) => b[1] - a[1]);
  }
  function fillAuthorList(list, commits, onChoose) {
    const entries = countCommitsByAuthor(commits).map(([author, count]) => ({
      key: author,
      name: author,
      count,
      description: countOf(count, "commit"),
      leafState: null,
      onClick: () => onChoose(author)
    }));
    return fillList(list, entries);
  }

  // src/ui/commit-card.js
  var SHORT_HASH_LENGTH = 10;
  function hashElement(commit, repositoryUrl) {
    const shortHash = commit.hash.slice(0, SHORT_HASH_LENGTH);
    if (!repositoryUrl) {
      return shortHash;
    }
    const link = document.createElement("a");
    link.href = `${repositoryUrl}/commit/${commit.hash}`;
    link.target = "_blank";
    link.rel = "noreferrer";
    link.textContent = shortHash;
    return link;
  }
  function fillCommitCard({ subjectElement, factsElement }, history, limb, commitIndex) {
    const commit = history.commits[commitIndex];
    const facts = [
      ["Author", commit.author],
      ["Date", formatDate(commit.time)],
      ["Commit", hashElement(commit, history.url)],
      ["Branch", `${limbTitle(limb)} (${describeState(limb)})`]
    ];
    const tags = limb.tagsByCommit.get(commitIndex);
    if (tags) {
      facts.push(["Tags", tags.join(", ")]);
    }
    if (limb.mergeCommit !== null) {
      facts.push(["Merged", formatDate(history.commits[limb.mergeCommit].time)]);
    }
    subjectElement.textContent = commit.subject || "(no message)";
    factsElement.replaceChildren(
      ...facts.flatMap(([term, value]) => {
        const termElement = document.createElement("dt");
        termElement.textContent = term;
        const valueElement = document.createElement("dd");
        valueElement.append(value);
        return [termElement, valueElement];
      })
    );
  }

  // src/ui/pointer-controls.js
  var WHEEL_ZOOM_SPEED = 15e-4;
  var PIXELS_PER_WHEEL_UNIT = [1, 16, 400];
  var KEY_PAN_PIXELS = 60;
  var ZOOM_STEP = 1.35;
  var CLICK_TOLERANCE_PIXELS = 5;
  function attachPointerControls(canvas2, camera2, { onCameraChange, onHover, onClick, onFit }) {
    const pointers = /* @__PURE__ */ new Map();
    let travelled = 0;
    const middleOf = (points) => ({
      x: points.reduce((sum, point) => sum + point.x, 0) / points.length,
      y: points.reduce((sum, point) => sum + point.y, 0) / points.length
    });
    const spreadOf = (points) => points.length < 2 ? 1 : Math.hypot(points[0].x - points[1].x, points[0].y - points[1].y) || 1;
    canvas2.addEventListener("pointerdown", (event) => {
      canvas2.setPointerCapture(event.pointerId);
      if (pointers.size === 0) {
        travelled = 0;
      }
      pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    });
    canvas2.addEventListener("pointermove", (event) => {
      const position = { x: event.clientX, y: event.clientY };
      if (!pointers.has(event.pointerId)) {
        onHover(position);
        return;
      }
      const before = [...pointers.values()];
      pointers.set(event.pointerId, position);
      const after = [...pointers.values()];
      const from = middleOf(before);
      const to = middleOf(after);
      travelled += Math.hypot(to.x - from.x, to.y - from.y);
      if (travelled < CLICK_TOLERANCE_PIXELS && pointers.size === 1) {
        return;
      }
      canvas2.classList.add("dragging");
      camera2.panBy(to.x - from.x, to.y - from.y);
      camera2.zoomAt(to.x, to.y, spreadOf(after) / spreadOf(before));
      onHover(null);
      onCameraChange();
    });
    const releasePointer = (event) => {
      const wasDown = pointers.delete(event.pointerId);
      canvas2.classList.remove("dragging");
      const isClick = event.type === "pointerup" && wasDown && travelled < CLICK_TOLERANCE_PIXELS;
      if (isClick && pointers.size === 0) {
        onClick({ x: event.clientX, y: event.clientY });
      }
    };
    canvas2.addEventListener("pointerup", releasePointer);
    canvas2.addEventListener("pointercancel", releasePointer);
    canvas2.addEventListener("pointerleave", () => onHover(null));
    canvas2.addEventListener(
      "wheel",
      (event) => {
        event.preventDefault();
        const pixels = event.deltaY * PIXELS_PER_WHEEL_UNIT[event.deltaMode];
        camera2.zoomAt(event.clientX, event.clientY, Math.exp(-pixels * WHEEL_ZOOM_SPEED));
        onHover(null);
        onCameraChange();
      },
      { passive: false }
    );
    const zoomMiddle2 = (factor) => camera2.zoomAt(canvas2.clientWidth / 2, canvas2.clientHeight / 2, factor);
    const keyActions = {
      ArrowLeft: () => camera2.panBy(KEY_PAN_PIXELS, 0),
      ArrowRight: () => camera2.panBy(-KEY_PAN_PIXELS, 0),
      ArrowUp: () => camera2.panBy(0, KEY_PAN_PIXELS),
      ArrowDown: () => camera2.panBy(0, -KEY_PAN_PIXELS),
      "+": () => zoomMiddle2(ZOOM_STEP),
      "-": () => zoomMiddle2(1 / ZOOM_STEP),
      0: onFit
    };
    canvas2.addEventListener("keydown", (event) => {
      const action = keyActions[event.key];
      if (action && !event.ctrlKey && !event.metaKey) {
        event.preventDefault();
        action();
        onCameraChange();
      }
    });
  }

  // src/ui/timeline.js
  var GROW_SECONDS = 9;
  var Timeline = class {
    constructor({ slider, playButton, onChange }) {
      this.slider = slider;
      this.playButton = playButton;
      this.onChange = onChange;
      this.animationFrame = null;
      slider.addEventListener("input", () => {
        this.stop();
        onChange(Number(slider.value));
      });
      playButton.addEventListener("click", () => {
        if (this.animationFrame === null) {
          this.play();
        } else {
          this.stop();
        }
      });
    }
    /** Starts over with a history of the given length, fully grown. */
    reset(commitCount) {
      this.stop();
      this.slider.max = commitCount;
      this.moveTo(commitCount);
    }
    moveTo(visibleCount) {
      this.slider.value = visibleCount;
      this.onChange(visibleCount);
    }
    play() {
      const last = Number(this.slider.max);
      const current = Number(this.slider.value);
      const firstCount = current < last ? current : 1;
      const startedAt = performance.now() - firstCount / last * GROW_SECONDS * 1e3;
      this.playButton.textContent = "Pause";
      const step = (now) => {
        const share = Math.min((now - startedAt) / 1e3 / GROW_SECONDS, 1);
        this.moveTo(Math.max(1, Math.round(share * last)));
        if (share < 1) {
          this.animationFrame = requestAnimationFrame(step);
        } else {
          this.stop();
        }
      };
      this.animationFrame = requestAnimationFrame(step);
    }
    stop() {
      cancelAnimationFrame(this.animationFrame);
      this.animationFrame = null;
      this.playButton.textContent = "Grow";
    }
  };

  // src/view/bird-painter.js
  var MIN_SCREEN_SCALE = 0.85;
  var WING_BEATS_PER_SECOND = 5;
  var TAU = Math.PI * 2;
  var BIRD_CENTER_HEIGHT = 9;
  function birdScale(camera2) {
    return Math.max(1, MIN_SCREEN_SCALE / camera2.scale);
  }
  function paintBirds(context2, camera2, scene2, flock2, theme2, now) {
    const scale = birdScale(camera2);
    for (const bird of flock2.birds) {
      context2.save();
      const { x, y } = scene2.sway({ x: bird.x, y: bird.y });
      context2.translate(x, y);
      context2.scale(scale * bird.facing, scale);
      paintBird(context2, theme2, bird.isFlying ? wingPosition(now) : null);
      context2.restore();
    }
  }
  function wingPosition(now) {
    return Math.sin(now / 1e3 * WING_BEATS_PER_SECOND * TAU);
  }
  function fillEllipse(context2, x, y, radiusX, radiusY, rotation, color) {
    context2.beginPath();
    context2.ellipse(x, y, radiusX, radiusY, rotation, 0, TAU);
    context2.fillStyle = color;
    context2.fill();
  }
  function fillPolygon(context2, points, color) {
    context2.beginPath();
    points.forEach(([x, y]) => context2.lineTo(x, y));
    context2.closePath();
    context2.fillStyle = color;
    context2.fill();
  }
  function paintBird(context2, theme2, wing) {
    const isSitting = wing === null;
    if (isSitting) {
      context2.beginPath();
      context2.moveTo(-1, -4);
      context2.lineTo(-1, 0);
      context2.moveTo(2, -4);
      context2.lineTo(2, 0);
      context2.lineWidth = 0.9;
      context2.strokeStyle = theme2.tag;
      context2.stroke();
    }
    const tail = [
      [-5, -9],
      [-15, -6],
      [-14, -3.5],
      [-4, -5]
    ];
    fillPolygon(context2, tail, theme2.bird);
    fillEllipse(context2, 0, -8, 7.5, 5, -0.35, theme2.bird);
    fillEllipse(context2, 3, -7, 4.4, 3.6, -0.6, theme2.birdBreast);
    fillEllipse(context2, 6, -13, 3.8, 3.6, 0, theme2.bird);
    const beak = [
      [9.2, -14.2],
      [13, -12.6],
      [9.2, -11.6]
    ];
    fillPolygon(context2, beak, theme2.tag);
    fillEllipse(context2, 7.2, -13.8, 0.9, 0.9, 0, theme2.sky);
    if (isSitting) {
      fillEllipse(context2, -3, -8.5, 6, 2.8, -0.15, theme2.birdWing);
    } else {
      const raisedWing = [
        [3, -10],
        [-2, -10 - 14 * wing],
        [-8, -10 - 11 * wing],
        [-5, -8]
      ];
      fillPolygon(context2, raisedWing, theme2.birdWing);
    }
  }

  // src/view/camera.js
  var MIN_SCALE = 0.02;
  var MAX_SCALE = 8;
  var Camera = class _Camera {
    constructor() {
      this.x = 0;
      this.y = 0;
      this.scale = 1;
    }
    toWorld(screenX, screenY) {
      return { x: this.x + screenX / this.scale, y: this.y + screenY / this.scale };
    }
    toScreen(worldX, worldY) {
      return { x: (worldX - this.x) * this.scale, y: (worldY - this.y) * this.scale };
    }
    /** The same view for something that has been moved to (x, y) in the world. */
    shifted(x, y) {
      const camera2 = new _Camera();
      camera2.x = this.x - x;
      camera2.y = this.y - y;
      camera2.scale = this.scale;
      return camera2;
    }
    panBy(screenDeltaX, screenDeltaY) {
      this.x -= screenDeltaX / this.scale;
      this.y -= screenDeltaY / this.scale;
    }
    /** Zooms so that the world point under the given screen point stays where it is. */
    zoomAt(screenX, screenY, factor) {
      const fixed = this.toWorld(screenX, screenY);
      this.scale = Math.min(Math.max(this.scale * factor, MIN_SCALE), MAX_SCALE);
      this.x = fixed.x - screenX / this.scale;
      this.y = fixed.y - screenY / this.scale;
    }
    /** Shows the whole world area inside the given screen area. */
    fit(bounds, screenArea, maxScale = 1.6) {
      const width = Math.max(bounds.right - bounds.left, 1);
      const height = Math.max(bounds.bottom - bounds.top, 1);
      const scale = Math.min(screenArea.width / width, screenArea.height / height, maxScale);
      this.scale = Math.min(Math.max(scale, MIN_SCALE), MAX_SCALE);
      this.x = (bounds.left + bounds.right) / 2 - (screenArea.x + screenArea.width / 2) / this.scale;
      this.y = (bounds.top + bounds.bottom) / 2 - (screenArea.y + screenArea.height / 2) / this.scale;
    }
  };

  // src/view/curves.js
  var DEGREE = Math.PI / 180;
  var LIMB_SAMPLES = 36;
  var FORK_ANGLE = 58 * DEGREE;
  var FORK_ANGLE_VARIATION = 9 * DEGREE;
  var FAN_STEP = 14 * DEGREE;
  var MIN_FORK_ANGLE = 14 * DEGREE;
  var MAX_LEAN = 86 * DEGREE;
  var LEAN_LEFT_AT_END = 0.4;
  var BENDS_PER_LIMB = 5;
  var SLIGHT_BEND = 6 * DEGREE;
  var STRONG_BEND = 18 * DEGREE;
  var STRONG_BEND_SHARE = 0.25;
  var FULL_BEND_LENGTH = 220;
  function randomFrom(text) {
    let hash = 2166136261;
    for (let i = 0; i < text.length; i++) {
      hash = Math.imul(hash ^ text.charCodeAt(i), 16777619);
    }
    hash = Math.imul(hash ^ hash >>> 15, 2246822507);
    return ((hash ^ hash >>> 13) >>> 0) / 2 ** 32;
  }
  function createBends(name, length) {
    const isStrong = randomFrom(`${name} strength`) < STRONG_BEND_SHARE;
    const size = (isStrong ? STRONG_BEND : SLIGHT_BEND) * Math.min(length / FULL_BEND_LENGTH, 1);
    const firstSide = randomFrom(`${name} side`) < 0.5 ? -1 : 1;
    const turns = [0];
    for (let bend = 1; bend <= BENDS_PER_LIMB; bend++) {
      const side = bend % 2 === 0 ? -firstSide : firstSide;
      turns.push(side * size * (0.3 + 0.7 * randomFrom(`${name} bend ${bend}`)));
    }
    return (share) => {
      const position = share * BENDS_PER_LIMB;
      const index = Math.min(Math.floor(position), BENDS_PER_LIMB - 1);
      const progress = position - index;
      const eased = progress * progress * (3 - 2 * progress);
      return turns[index] + (turns[index + 1] - turns[index]) * eased;
    };
  }
  function growCurve(start2, length, samples, leanAt) {
    const points = [];
    let { x, y } = start2;
    const step = length / samples;
    for (let i = 0; i <= samples; i++) {
      const lean = leanAt(i / samples);
      points.push({ x, y, lean });
      x += Math.sin(lean) * step;
      y -= Math.cos(lean) * step;
    }
    return points;
  }
  function pointAt(points, fraction) {
    const position = Math.min(Math.max(fraction, 0), 1) * (points.length - 1);
    const index = Math.min(Math.floor(position), points.length - 2);
    const share = position - index;
    const from = points[index];
    const to = points[index + 1];
    return {
      x: from.x + (to.x - from.x) * share,
      y: from.y + (to.y - from.y) * share,
      lean: from.lean + (to.lean - from.lean) * share
    };
  }
  function growLimb(start2, length, fork, seed, bendAt, samples = LIMB_SAMPLES) {
    const angle = FORK_ANGLE - fork.fanPosition * FAN_STEP + (seed - 0.5) * 2 * FORK_ANGLE_VARIATION;
    const wantedLean = start2.lean + fork.side * Math.max(angle, MIN_FORK_ANGLE);
    const lean = Math.min(Math.max(wantedLean, -MAX_LEAN), MAX_LEAN);
    return growCurve(
      start2,
      length,
      samples,
      (share) => lean * (1 - (1 - LEAN_LEFT_AT_END) * share) + bendAt(share)
    );
  }
  function shareAlong(position, count, barePart) {
    return barePart + (1 - barePart) * ((position + 1) / count);
  }

  // src/view/flock.js
  var DEFAULT_MAX_BIRDS = 5;
  var PERCH_SPACING = 0.045;
  var MIN_SPEED = 0.12;
  var APPROACH_RATE = 1.6;
  var OUTING_DISTANCE = 0.22;
  var START_DISTANCE = 0.7;
  var MAX_STEP_SECONDS = 0.05;
  var STEEP_LEAN = 0.4;
  var SLIDE_STEP = 0.04;
  var Flock = class {
    constructor(scene2, { maxBirds = DEFAULT_MAX_BIRDS, random = Math.random } = {}) {
      this.maxBirds = maxBirds;
      this.scene = scene2;
      this.random = random;
      this.size = scene2.layout.trunkLength;
      this.birds = [];
      this.lastStepAt = null;
      this.chooseTargets();
    }
    /** Call this whenever the visible moment of the history changes. */
    chooseTargets() {
      const newestCommits = this.findNewestCommits();
      const takenPerches = [];
      const birds = [];
      for (const [author, commitIndex] of newestCommits) {
        const bird = this.birds.find((candidate) => candidate.author === author) ?? this.createBird(author);
        bird.commitIndex = commitIndex;
        bird.perch = this.findFreePerch(commitIndex, takenPerches);
        takenPerches.push(bird.perch);
        birds.push(bird);
      }
      this.birds = birds;
    }
    /** The latest commit of each of the authors who committed last, newest first. */
    findNewestCommits() {
      const newestCommits = /* @__PURE__ */ new Map();
      for (let index = this.scene.visibleCount - 1; index >= 0 && newestCommits.size < this.maxBirds; index--) {
        const { author } = this.scene.history.commits[index];
        if (!newestCommits.has(author)) {
          newestCommits.set(author, index);
        }
      }
      return newestCommits;
    }
    /** New birds arrive from the sky on either side. */
    createBird(author) {
      const side = this.random() < 0.5 ? -1 : 1;
      return {
        author,
        x: side * this.size * START_DISTANCE,
        y: -this.size * (0.6 + 0.5 * this.random()),
        facing: -side,
        isFlying: true,
        outing: null
      };
    }
    /** Slides down along the limb until there is room beside the other birds. */
    findFreePerch(commitIndex, takenPerches) {
      const { shapeIndex, fraction } = this.scene.commitPlaces[commitIndex];
      const spacing = this.size * PERCH_SPACING;
      let perch = this.perchAt(shapeIndex, fraction);
      for (let place = fraction - SLIDE_STEP; place > 0; place -= SLIDE_STEP) {
        const isFree = takenPerches.every((other) => Math.hypot(other.x - perch.x, other.y - perch.y) >= spacing);
        if (isFree) {
          break;
        }
        perch = this.perchAt(shapeIndex, place);
      }
      return perch;
    }
    perchAt(shapeIndex, fraction) {
      const view = this.scene.woodViews[shapeIndex];
      const { x, y, lean } = pointAt(view.shape.points, fraction);
      const halfWidth = this.scene.widthAt(view, fraction) / 2;
      if (Math.abs(lean) < STEEP_LEAN) {
        return { x: x + halfWidth, y };
      }
      const upperSide = lean > 0 ? -1 : 1;
      return { x: x + Math.cos(lean) * halfWidth * upperSide, y: y + Math.sin(lean) * halfWidth * upperSide };
    }
    get isMoving() {
      return this.birds.some((bird) => bird.isFlying);
    }
    /** Moves every bird towards its place. `now` is in milliseconds. */
    step(now) {
      const elapsed = this.lastStepAt === null ? 0 : (now - this.lastStepAt) / 1e3;
      const seconds = Math.min(elapsed, MAX_STEP_SECONDS);
      this.lastStepAt = now;
      this.birds.forEach((bird) => this.moveBird(bird, seconds));
    }
    moveBird(bird, seconds) {
      const target = bird.outing ?? bird.perch;
      const deltaX = target.x - bird.x;
      const deltaY = target.y - bird.y;
      const distance = Math.hypot(deltaX, deltaY);
      const reach = Math.max(distance * APPROACH_RATE, this.size * MIN_SPEED) * seconds;
      if (distance > reach) {
        bird.x += deltaX / distance * reach;
        bird.y += deltaY / distance * reach;
        bird.facing = Math.sign(deltaX) || bird.facing;
        bird.isFlying = true;
        return;
      }
      bird.x = target.x;
      bird.y = target.y;
      bird.isFlying = bird.outing !== null;
      bird.outing = null;
    }
    /** Puts all birds in their places at once, for those who do not want animations. */
    land() {
      for (const bird of this.birds) {
        Object.assign(bird, { x: bird.perch.x, y: bird.perch.y, isFlying: false, outing: null });
      }
    }
    /** Sends one resting bird for a short flight, after which it comes back. */
    startOuting() {
      const resting = this.birds.filter((bird2) => !bird2.isFlying);
      if (resting.length === 0) {
        return;
      }
      const bird = resting[Math.floor(this.random() * resting.length)];
      const direction = (this.random() - 0.5) * Math.PI;
      const distance = this.size * OUTING_DISTANCE;
      bird.outing = {
        x: bird.x + Math.sin(direction) * distance,
        y: bird.y - Math.cos(direction) * distance
      };
      bird.isFlying = true;
    }
    findBirdNear(worldPoint, maxDistance) {
      const distanceTo = (bird) => {
        const { x, y } = this.scene.sway({ x: bird.x, y: bird.y });
        return Math.hypot(x - worldPoint.x, y - worldPoint.y);
      };
      return this.birds.find((bird) => distanceTo(bird) < maxDistance) ?? null;
    }
  };

  // src/model/history.js
  function createHistory(source) {
    const commits = sortParentsFirst(source.commits);
    const indexByHash = new Map(commits.map((commit, index) => [commit.hash, index]));
    const indexedCommits = commits.map((commit) => ({
      ...commit,
      // Null marks a parent that was not loaded; its place matters because the first parent is special.
      parentIndexes: commit.parents.map((hash) => indexByHash.get(hash) ?? null)
    }));
    const refs = source.refs.filter((ref) => indexByHash.has(ref.hash)).map((ref) => ({ ...ref, commitIndex: indexByHash.get(ref.hash) }));
    return { ...source, commits: indexedCommits, refs, headIndex: indexByHash.get(source.headHash) ?? null };
  }
  function sortParentsFirst(commits) {
    const byHash = new Map(commits.map((commit) => [commit.hash, commit]));
    const placed = /* @__PURE__ */ new Map();
    for (const start2 of commits) {
      const stack = [start2];
      while (stack.length > 0) {
        const commit = stack.at(-1);
        const parents = commit.parents.map((hash) => byHash.get(hash)).filter(Boolean);
        const waiting = parents.filter((parent) => !placed.has(parent.hash));
        if (placed.has(commit.hash)) {
          stack.pop();
        } else if (waiting.length > 0) {
          stack.push(...waiting);
        } else {
          const parentTimes = parents.map((parent) => placed.get(parent.hash).time);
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

  // src/model/sorted-numbers.js
  function countBelow(sortedNumbers, limit) {
    let low = 0;
    let high = sortedNumbers.length;
    while (low < high) {
      const middle = low + high >> 1;
      if (sortedNumbers[middle] < limit) {
        low = middle + 1;
      } else {
        high = middle;
      }
    }
    return low;
  }

  // src/view/boughs.js
  var BOUGH_BARE_PART = 0.15;
  var MIN_COMMIT_SPACING = 7;
  var MIN_COMMITS_TO_DIVIDE = 40;
  var MAX_LEVELS = 3;
  var COMMITS_PER_SMALL_BOUGH = 12;
  var MIN_BOUGH_SPACING = 40;
  var BOUGH_SPACING_SHARE = 0.02;
  var BOUGH_BASE_LENGTH = 45;
  var BOUGH_LENGTH_PER_COMMIT = 17;
  var BOUGH_SAMPLES = 14;
  var MAX_LENGTH_OF_PARENT = 0.44;
  var LOWEST_FAN_POSITION = -1.3;
  var HIGHEST_FAN_POSITION = 2;
  var LOWEST_SHARE = 0.18;
  var SMALLEST_PROFILE = 0.22;
  function needsBoughs(commitCount, length) {
    return commitCount >= MIN_COMMITS_TO_DIVIDE && length / commitCount < MIN_COMMIT_SPACING;
  }
  function crownProfile(height) {
    const angle = Math.PI * (LOWEST_SHARE + (1 - LOWEST_SHARE) * height);
    return Math.max(Math.sin(angle) ** 0.7, SMALLEST_PROFILE);
  }
  function growBoughs(shapes, parentId, commits, level = 1) {
    const parent = shapes[parentId];
    if (level > MAX_LEVELS || !needsBoughs(commits.length, parent.length)) {
      return;
    }
    const spacing = Math.max(MIN_BOUGH_SPACING, parent.length * BOUGH_SPACING_SHARE);
    const boughCount = Math.min(
      Math.floor(parent.length / spacing),
      Math.ceil(commits.length / COMMITS_PER_SMALL_BOUGH)
    );
    for (let number = 0; number < boughCount; number++) {
      const start2 = Math.round(number * commits.length / boughCount);
      const end = Math.round((number + 1) * commits.length / boughCount);
      const stretch = commits.slice(start2, end);
      const bough = createBough(parent, parentId, stretch, number);
      const boughId = shapes.push(bough) - 1;
      const placesOnBough = stretch.map(({ commitIndex }, position) => ({
        commitIndex,
        fraction: shareAlong(position, stretch.length, BOUGH_BARE_PART)
      }));
      growBoughs(shapes, boughId, placesOnBough, level + 1);
    }
  }
  function createBough(parent, parentId, commits, number) {
    const forkFraction = commits[0].fraction;
    const name = `${parent.limb.name}:${parentId}:${number}`;
    const seed = randomFrom(name);
    const maxLength = parent.length * MAX_LENGTH_OF_PARENT * crownProfile(forkFraction);
    const wantedLength = BOUGH_BASE_LENGTH + BOUGH_LENGTH_PER_COMMIT * commits.length;
    const length = Math.min(wantedLength, maxLength) * (0.8 + 0.35 * seed);
    const fork = {
      side: number % 2 === 0 ? 1 : -1,
      fanPosition: LOWEST_FAN_POSITION + (HIGHEST_FAN_POSITION - LOWEST_FAN_POSITION) * forkFraction
    };
    return {
      level: parent.level + 1,
      limb: parent.limb,
      commits: commits.map(({ commitIndex }) => commitIndex),
      isBough: true,
      points: growLimb(
        pointAt(parent.points, forkFraction),
        length,
        fork,
        seed,
        createBends(name, length),
        BOUGH_SAMPLES
      ),
      length,
      forkFraction,
      parentId
    };
  }

  // src/view/layout.js
  var DEGREE2 = Math.PI / 180;
  var TRUNK_BASE_LENGTH = 300;
  var TRUNK_LENGTH_PER_COMMIT = 55;
  var TRUNK_LENGTH_EXPONENT = 0.42;
  var TRUNK_SAMPLES = 80;
  var TRUNK_BARE_PART = 0.14;
  var LIMB_BASE_LENGTH = 60;
  var LIMB_LENGTH_PER_COMMIT = 32;
  var LIMB_LENGTH_EXPONENT = 0.75;
  var LIMB_BARE_PART = 0.2;
  var SPROUT_LENGTH = 34;
  var MAX_LENGTH_OF_TRUNK = 0.6;
  var LENGTH_LEFT_PER_LEVEL = 0.8;
  var SAPLING_DISTANCE = 220;
  var MAX_ROOTS = 8;
  var ROOT_LENGTH = 90;
  var ROOT_LENGTH_SHARE = 0.17;
  var ROOT_SPREAD = 74 * DEGREE2;
  var ROOT_SAMPLES = 14;
  function createLayout(history, limbs) {
    const trunkLength = TRUNK_BASE_LENGTH + TRUNK_LENGTH_PER_COMMIT * history.commits.length ** TRUNK_LENGTH_EXPONENT;
    const forks = assignForks(limbs);
    const hasCrown = needsBoughs(limbs[0].commits.length, trunkLength);
    const shapes = [];
    let saplingCount = 0;
    for (const limb of limbs) {
      const fork = forks.get(limb);
      const seed = randomFrom(`${limb.name}:${limb.id}`);
      let points;
      let length;
      let level = 0;
      if (limb.id === 0) {
        length = trunkLength;
        points = growCurve({ x: 0, y: 0 }, length, TRUNK_SAMPLES, trunkLean);
      } else if (fork.parent === null) {
        saplingCount++;
        const side = saplingCount % 2 === 0 ? -1 : 1;
        const start2 = { x: side * SAPLING_DISTANCE * Math.ceil(saplingCount / 2) * (1 + seed / 4), y: 0 };
        length = limbLength(limb, seed, trunkLength * MAX_LENGTH_OF_TRUNK);
        points = growCurve(start2, length, LIMB_SAMPLES, (share) => side * 0.12 * Math.sin(share * 3));
      } else {
        const parentShape = shapes[fork.parent.id];
        const start2 = pointAt(parentShape.points, fork.fraction);
        level = parentShape.level + 1;
        const levelShare = LENGTH_LEFT_PER_LEVEL ** (level - 1);
        const crownShare = hasCrown && level === 1 ? crownProfile(fork.fraction) : 1;
        const maxLength = trunkLength * MAX_LENGTH_OF_TRUNK * levelShare * crownShare;
        length = limbLength(limb, seed, maxLength);
        points = growLimb(start2, length, fork, seed, createBends(`${limb.name}:${limb.id}`, length));
      }
      shapes.push({
        level,
        limb,
        commits: limb.commits,
        isBough: false,
        points,
        length,
        forkFraction: fork.fraction,
        parentId: fork.parent?.id ?? null
      });
    }
    for (const { limb } of [...shapes]) {
      growBoughs(shapes, limb.id, ordinaryCommits(history, limb));
    }
    const roots = growRoots(history.directories, trunkLength);
    return { shapes, roots, trunkLength, bounds: findBounds(shapes, roots) };
  }
  function ordinaryCommits(history, limb) {
    return limb.commits.map((commitIndex, position) => ({ commitIndex, fraction: commitFraction(limb, position) })).filter(({ commitIndex }) => history.commits[commitIndex].parents.length <= 1);
  }
  function trunkLean(share) {
    return 0.07 * Math.sin(share * 5.2) + 0.03 * Math.sin(share * 13);
  }
  function limbLength(limb, seed, maxLength) {
    if (limb.commits.length === 0) {
      return SPROUT_LENGTH;
    }
    const length = LIMB_BASE_LENGTH + LIMB_LENGTH_PER_COMMIT * limb.commits.length ** LIMB_LENGTH_EXPONENT;
    return Math.min(length, maxLength) * (0.88 + 0.24 * seed);
  }
  function assignForks(limbs) {
    const trunk = limbs[0];
    const forks = /* @__PURE__ */ new Map();
    const childrenByParent = /* @__PURE__ */ new Map();
    for (const limb of limbs) {
      const isTrunk = limb === trunk;
      const isCut = !isTrunk && limb.parent === null && limb.startsFromMissingParent;
      const parent = isCut ? trunk : limb.parent;
      let fraction = 0;
      if (isCut) {
        fraction = TRUNK_BARE_PART / 2;
      } else if (parent) {
        fraction = commitFraction(parent, parent.commits.indexOf(limb.forkCommit));
      }
      const fork = { parent, fraction, side: 1, fanPosition: 0 };
      forks.set(limb, fork);
      if (parent) {
        childrenByParent.set(parent, [...childrenByParent.get(parent) ?? [], fork]);
      }
    }
    for (const [parent, children] of childrenByParent) {
      children.sort((a, b) => a.fraction - b.fraction);
      let side = randomFrom(parent.name) < 0.5 ? -1 : 1;
      let positionInGroup = 0;
      children.forEach((fork, index) => {
        const isSameGroup = index > 0 && children[index - 1].fraction === fork.fraction;
        positionInGroup = isSameGroup ? positionInGroup + 1 : 0;
        fork.side = side;
        fork.fanPosition = Math.floor(positionInGroup / 2);
        side = -side;
      });
    }
    return forks;
  }
  function commitFraction(limb, position) {
    const barePart = limb.id === 0 ? TRUNK_BARE_PART : LIMB_BARE_PART;
    return shareAlong(position, limb.commits.length, barePart);
  }
  function growRoots(directories, trunkLength) {
    const sorted = [...directories].sort((a, b) => b.fileCount - a.fileCount);
    const shown = sorted.slice(0, MAX_ROOTS);
    const others = sorted.slice(MAX_ROOTS);
    if (others.length > 0) {
      const fileCount = others.reduce((sum, directory) => sum + directory.fileCount, 0);
      shown.push({ name: `${others.length} other directories`, fileCount });
    }
    if (shown.length === 0) {
      return [];
    }
    const largest = Math.max(...shown.map((directory) => directory.fileCount));
    const ordered = [];
    shown.forEach(
      (directory, index) => index % 2 === 0 ? ordered.push(directory) : ordered.unshift(directory)
    );
    return ordered.map((directory, index) => {
      const share = Math.sqrt(directory.fileCount / largest);
      const side = ordered.length === 1 ? 0 : index / (ordered.length - 1) * 2 - 1;
      const length = (ROOT_LENGTH + trunkLength * ROOT_LENGTH_SHARE) * (0.55 + 0.45 * share);
      const downwards = Math.PI - side * ROOT_SPREAD;
      const seed = randomFrom(directory.name);
      const points = growCurve(
        { x: 0, y: 0 },
        length,
        ROOT_SAMPLES,
        (along) => downwards + 0.35 * Math.sin(along * 7 + seed * 6) * along
      );
      return { ...directory, share, points };
    });
  }
  function findBounds(shapes, roots) {
    const bounds = { left: 0, right: 0, top: 0, bottom: 0 };
    for (const { points } of [...shapes, ...roots]) {
      for (const { x, y } of points) {
        bounds.left = Math.min(bounds.left, x);
        bounds.right = Math.max(bounds.right, x);
        bounds.top = Math.min(bounds.top, y);
        bounds.bottom = Math.max(bounds.bottom, y);
      }
    }
    return bounds;
  }

  // src/view/wind.js
  var TRUNK_SWAY = 0.011;
  var LIMB_SWAY = 6e-3;
  var LIMB_BOB = 0.022;
  var FULL_BOB_HEIGHT = 0.25;
  var LEAF_FLUTTER = 0.24;
  var LEAF_SHIVER = 0.08;
  var SECONDS_TO_RISE = 1.5;
  var MAX_STEP_SECONDS2 = 0.1;
  var TAU2 = Math.PI * 2;
  var STILL = Object.freeze({ x: 0, y: 0 });
  var Wind = class {
    constructor(treeSize) {
      this.treeSize = treeSize;
      this.isOn = false;
      this.strength = 0;
      this.seconds = 0;
      this.lastStepAt = null;
    }
    /** The tree still moves for a moment after the wind is turned off. */
    get isMoving() {
      return this.isOn || this.strength > 0;
    }
    /** No point ever moves further than this. */
    get maxOffset() {
      return this.treeSize * (TRUNK_SWAY * 2 + LIMB_SWAY + LIMB_BOB) * this.strength;
    }
    /** `now` is in milliseconds. */
    step(now) {
      const elapsed = this.lastStepAt === null ? 0 : (now - this.lastStepAt) / 1e3;
      const seconds = Math.min(elapsed, MAX_STEP_SECONDS2);
      this.lastStepAt = now;
      this.seconds += seconds;
      const change = (this.isOn ? 1 : -1) * (seconds / SECONDS_TO_RISE);
      this.strength = Math.min(Math.max(this.strength + change, 0), 1);
    }
    /** The wind comes in gusts: between 0.3 and 1. */
    get gust() {
      return 0.65 + 0.2 * Math.sin(this.seconds * 0.43) + 0.15 * Math.sin(this.seconds * 0.97);
    }
    offsetAt({ x, y }) {
      if (this.strength === 0 || y >= 0) {
        return STILL;
      }
      const height = Math.min(-y / this.treeSize, 1.5);
      const distance = x / this.treeSize;
      const force = this.treeSize * this.strength * this.gust;
      const time = this.seconds;
      const trunkSway = TRUNK_SWAY * height ** 1.5 * (0.4 + Math.sin(time * 1.1 - height * 1.5)) * 0.75;
      const limbSway = LIMB_SWAY * height * Math.sin(time * 1.9 + distance * 7 + height * 5) * 0.65;
      const bobHeight = Math.min(height / FULL_BOB_HEIGHT, 1);
      const reach = Math.min(Math.abs(distance), 1);
      const limbBob = LIMB_BOB * bobHeight * reach * Math.sin(time * 1.4 + distance * 5 + height * 3);
      return { x: force * (trunkSway + limbSway), y: force * limbBob };
    }
    /** How much a leaf or a fruit turns. The seed (0–1) gives each one its own rhythm. */
    flutterAt(seed) {
      if (this.strength === 0) {
        return 0;
      }
      const slow = LEAF_FLUTTER * Math.sin(this.seconds * (2.4 + seed) + seed * TAU2);
      const fast = LEAF_SHIVER * Math.sin(this.seconds * 7 + seed * 40);
      return this.strength * this.gust * (slow + fast);
    }
  };

  // src/view/tree-scene.js
  var LIMB_BASE_WIDTH = 2;
  var LIMB_WIDTH_PER_ROOT_COMMIT = 2.1;
  var MAX_WIDTH_OF_PARENT = 0.75;
  var TIP_WIDTH = 1.4;
  var LEAF_LENGTH = 17;
  var LEAF_ROOM = 0.35;
  var TreeScene = class {
    constructor(history, limbs, layout) {
      this.history = history;
      this.limbs = limbs;
      this.layout = layout;
      this.wind = new Wind(layout.trunkLength);
      this.commitPlaces = this.placeCommits();
      this.setVisibleCount(history.commits.length);
    }
    /**
     * The point and leaf direction of each commit. The point never moves while the tree grows.
     * Boughs come after the limbs they grow from, so a commit ends up on the last and smallest one that has it.
     */
    placeCommits() {
      const places = new Array(this.history.commits.length);
      this.layout.shapes.forEach((shape, shapeIndex) => {
        const { limb, commits, points, length } = shape;
        const roomPerCommit = length / Math.max(commits.length, 1);
        const longestTwig = Math.max(LEAF_ROOM * LEAF_LENGTH ** 2 / roomPerCommit - LEAF_LENGTH / 2, 0);
        commits.forEach((commitIndex, position) => {
          const fraction = shapeFraction(shape, position);
          const point = pointAt(points, fraction);
          const side = position % 2 === 0 ? 1 : -1;
          const seed = randomFrom(this.history.commits[commitIndex].hash);
          const isTip = position === commits.length - 1;
          places[commitIndex] = {
            limb,
            shapeIndex,
            fraction,
            side,
            seed,
            twigLength: longestTwig * seed,
            x: point.x,
            y: point.y,
            lean: point.lean,
            leafLean: isTip ? point.lean : point.lean + side * 0.95,
            isMerge: this.history.commits[commitIndex].parents.length > 1
          };
        });
      });
      return places;
    }
    setVisibleCount(visibleCount) {
      this.visibleCount = visibleCount;
      this.woodViews = this.layout.shapes.map((shape) => this.createView(shape));
      this.limbViews = this.woodViews.slice(0, this.limbs.length);
      this.addWeightToParents();
      this.setWidths();
    }
    createView(shape) {
      const { limb, commits } = shape;
      const visibleCommits = countBelow(commits, this.visibleCount);
      const isSprout = commits.length === 0;
      const isVisible = isSprout ? limb.forkCommit < this.visibleCount : visibleCommits > 0;
      const isComplete = visibleCommits === commits.length;
      return {
        shape,
        limb,
        isVisible,
        isComplete,
        endFraction: isComplete ? 1 : shapeFraction(shape, visibleCommits - 1),
        weight: visibleCommits,
        baseWidth: 0
      };
    }
    addWeightToParents() {
      for (const view of [...this.limbViews].reverse()) {
        if (view.shape.parentId !== null) {
          this.limbViews[view.shape.parentId].weight += view.weight;
        }
      }
    }
    setWidths() {
      for (const view of this.woodViews) {
        view.baseWidth = LIMB_BASE_WIDTH + LIMB_WIDTH_PER_ROOT_COMMIT * Math.sqrt(view.weight);
        if (view.shape.parentId !== null) {
          const parentWidth = this.widthAt(this.woodViews[view.shape.parentId], view.shape.forkFraction);
          view.baseWidth = Math.min(view.baseWidth, Math.max(parentWidth * MAX_WIDTH_OF_PARENT, TIP_WIDTH));
        }
      }
    }
    widthAt(view, fraction) {
      const left = Math.max(1 - fraction / view.endFraction, 0);
      return TIP_WIDTH + Math.max(view.baseWidth - TIP_WIDTH, 0) * left ** 0.8;
    }
    isCommitVisible(commitIndex) {
      return commitIndex < this.visibleCount;
    }
    /** Where a point of the still tree is right now in the wind. */
    sway(point) {
      const offset = this.wind.offsetAt(point);
      return { ...point, x: point.x + offset.x, y: point.y + offset.y };
    }
    limbPoint(view, fraction) {
      return this.sway(pointAt(view.shape.points, fraction));
    }
    /** The point of a commit in the middle of the wood. */
    commitPoint(commitIndex) {
      const { x, y } = this.commitPlaces[commitIndex];
      return this.sway({ x, y });
    }
    /** Where the twig of a commit starts: on the bark, not in the middle of the wood. */
    barkPoint(commitIndex) {
      const place = this.commitPlaces[commitIndex];
      const { x, y } = this.commitPoint(commitIndex);
      const halfWidth = this.widthAt(this.woodViews[place.shapeIndex], place.fraction) / 2;
      return {
        x: x + Math.cos(place.lean) * place.side * halfWidth,
        y: y + Math.sin(place.lean) * place.side * halfWidth
      };
    }
    /** Where the leaf of a commit is: it starts at the end of its twig, which often has no length at all. */
    leafPlace(commitIndex) {
      const { leafLean, twigLength, seed } = this.commitPlaces[commitIndex];
      const bark = this.barkPoint(commitIndex);
      const base = { x: bark.x + Math.sin(leafLean) * twigLength, y: bark.y - Math.cos(leafLean) * twigLength };
      return { bark, base, lean: leafLean + this.wind.flutterAt(seed) };
    }
    /** The middle of a commit's leaf, or of its knot when it is a merge. */
    commitCenter(commitIndex) {
      if (this.commitPlaces[commitIndex].isMerge) {
        return this.commitPoint(commitIndex);
      }
      const { base, lean } = this.leafPlace(commitIndex);
      return {
        x: base.x + Math.sin(lean) * LEAF_LENGTH / 2,
        y: base.y - Math.cos(lean) * LEAF_LENGTH / 2
      };
    }
    /** The visible commit closest to a world point, or null when none is within `maxDistance`. */
    findCommitNear(worldPoint, maxDistance) {
      let nearest = null;
      let nearestDistance = maxDistance;
      for (let commitIndex = 0; commitIndex < this.visibleCount; commitIndex++) {
        const center = this.commitCenter(commitIndex);
        const distance = Math.hypot(center.x - worldPoint.x, center.y - worldPoint.y);
        if (distance < nearestDistance) {
          nearest = commitIndex;
          nearestDistance = distance;
        }
      }
      return nearest;
    }
  };
  function shapeFraction(shape, position) {
    return shape.isBough ? shareAlong(position, shape.commits.length, BOUGH_BARE_PART) : commitFraction(shape.limb, position);
  }

  // src/view/forest.js
  var GAP = 90;
  var MIN_TREE_WIDTH = 460;
  var GROUND_SHARE = 0.16;
  var SKY_SHARE = 0.08;
  var BIRDS_PER_TREE = 1;
  function createScene(source) {
    const history = createHistory(source);
    const limbs = buildLimbs(history);
    return new TreeScene(history, limbs, createLayout(history, limbs));
  }
  function plantForest(sources, screenArea) {
    const trees = sources.map(createTree);
    const { rows, bounds } = chooseRows(trees, screenArea);
    for (const row of rows) {
      placeRow(row);
    }
    const times = Float64Array.from(trees.flatMap((tree) => [...tree.times])).sort();
    return { trees, rows, bounds, times };
  }
  function createTree(source) {
    const scene2 = createScene(source);
    const { left, right, top } = scene2.layout.bounds;
    return {
      source,
      name: source.shortName,
      scene: scene2,
      flock: new Flock(scene2, { maxBirds: BIRDS_PER_TREE }),
      times: createRisingTimes(scene2.history.commits),
      // The trunk is in the middle of the tree's place even when the crown leans to one side.
      width: Math.max(2 * Math.max(-left, right) + GAP, MIN_TREE_WIDTH),
      height: -top,
      x: 0,
      y: 0,
      groundHeight: 0
    };
  }
  function createRisingTimes(commits) {
    const times = new Float64Array(commits.length);
    let latest = -Infinity;
    commits.forEach((commit, index) => {
      latest = Math.max(latest, commit.time);
      times[index] = latest;
    });
    return times;
  }
  function chooseRows(trees, screenArea) {
    let best = null;
    for (let rowCount = 1; rowCount <= trees.length; rowCount++) {
      const candidate = arrangeInRows(trees, rowCount);
      const { left, right, top, bottom } = candidate.bounds;
      const scale = Math.min(screenArea.width / (right - left), screenArea.height / (bottom - top));
      if (best === null || scale > best.scale) {
        best = { ...candidate, scale };
      }
    }
    return best;
  }
  function arrangeInRows(trees, rowCount) {
    const totalWidth = trees.reduce((sum, tree) => sum + tree.width, 0);
    const wantedWidth = totalWidth / rowCount;
    const rows = [];
    let passedWidth = 0;
    for (const tree of trees) {
      const rowIndex = Math.min(Math.floor((passedWidth + tree.width / 2) / wantedWidth), rowCount - 1);
      rows[rowIndex] ??= { trees: [], width: 0, height: 0, groundHeight: 0, y: 0 };
      const row = rows[rowIndex];
      row.trees.push(tree);
      row.width += tree.width;
      row.height = Math.max(row.height, tree.height);
      passedWidth += tree.width;
    }
    const filledRows = rows.filter(Boolean);
    let y = 0;
    for (const row of filledRows) {
      row.groundHeight = row.height * GROUND_SHARE;
      y += row.height * (1 + SKY_SHARE);
      row.y = y;
      y += row.groundHeight;
    }
    const halfWidth = Math.max(...filledRows.map((row) => row.width)) / 2;
    return { rows: filledRows, bounds: { left: -halfWidth, right: halfWidth, top: 0, bottom: y } };
  }
  function placeRow(row) {
    let left = -row.width / 2;
    for (const tree of row.trees) {
      tree.x = left + tree.width / 2;
      tree.y = row.y;
      tree.groundHeight = row.groundHeight;
      left += tree.width;
    }
  }
  function setForestMoment(forest2, commitCount) {
    const time = forest2.times[commitCount - 1];
    for (const { times, scene: scene2, flock: flock2 } of forest2.trees) {
      const visibleCount = countBelow(times, time + 0.5);
      if (visibleCount !== scene2.visibleCount) {
        scene2.setVisibleCount(visibleCount);
        flock2.chooseTargets();
      }
    }
    return time;
  }
  function findTreeAt(forest2, { x, y }) {
    const isInside = (tree) => Math.abs(x - tree.x) < tree.width / 2 && y > tree.y - tree.height && y < tree.y + tree.groundHeight;
    return forest2.trees.find(isInside) ?? null;
  }

  // src/view/fruit-painter.js
  var APPLE_RADIUS = 6;
  var PEAR_RADIUS = 6;
  var MIN_APPLE_SCREEN_RADIUS = 1.4;
  var MIN_PEAR_SCREEN_RADIUS = 2.5;
  var APPLE_PLACE = 0.8;
  var SWING = 1.6;
  function paintStalk(context2, from, radius, swing, theme2) {
    const length = radius * 1.7;
    const center = { x: from.x + Math.sin(swing) * length, y: from.y + Math.cos(swing) * length };
    context2.beginPath();
    context2.moveTo(from.x, from.y);
    context2.lineTo(center.x, center.y);
    context2.lineWidth = radius * 0.25;
    context2.strokeStyle = theme2.woodLight;
    context2.stroke();
    return center;
  }
  function fillWithEdge(context2, radius, fill, theme2) {
    context2.lineWidth = radius * 0.3;
    context2.strokeStyle = theme2.sky;
    context2.stroke();
    context2.fillStyle = fill;
    context2.fill();
  }
  function paintApple(context2, from, radius, swing, theme2) {
    const { x, y } = paintStalk(context2, from, radius, swing, theme2);
    context2.beginPath();
    const curves = [
      [0.45, -1.15, 1.2, -0.85, 1.05, 0.05],
      [0.95, 0.75, 0.45, 1.1, 0, 0.88],
      [-0.45, 1.1, -0.95, 0.75, -1.05, 0.05],
      [-1.2, -0.85, -0.45, -1.15, 0, -0.6]
    ];
    context2.moveTo(x, y - radius * 0.6);
    for (const curve of curves) {
      const coordinates = curve.map((value, index) => (index % 2 === 0 ? x : y) + value * radius);
      context2.bezierCurveTo(...coordinates);
    }
    fillWithEdge(context2, radius, theme2.apple, theme2);
  }
  function paintPear(context2, from, radius, swing, theme2) {
    const { x, y } = paintStalk(context2, from, radius, swing, theme2);
    context2.beginPath();
    context2.moveTo(x, y - radius * 1.3);
    context2.bezierCurveTo(
      x + radius * 0.9,
      y - radius * 1.2,
      x + radius * 0.4,
      y - radius * 0.4,
      x + radius,
      y
    );
    context2.bezierCurveTo(
      x + radius * 1.4,
      y + radius * 1.3,
      x - radius * 1.4,
      y + radius * 1.3,
      x - radius,
      y
    );
    context2.bezierCurveTo(
      x - radius * 0.4,
      y - radius * 0.4,
      x - radius * 0.9,
      y - radius * 1.2,
      x,
      y - radius * 1.3
    );
    fillWithEdge(context2, radius, theme2.tag, theme2);
  }
  function paintFruit(context2, camera2, scene2, theme2) {
    const appleRadius = Math.max(APPLE_RADIUS, MIN_APPLE_SCREEN_RADIUS / camera2.scale);
    const pearRadius = Math.max(PEAR_RADIUS, MIN_PEAR_SCREEN_RADIUS / camera2.scale);
    const swingOf = (commitIndex) => scene2.wind.flutterAt(scene2.commitPlaces[commitIndex].seed) * SWING;
    for (const view of scene2.limbViews) {
      const { limb } = view;
      if (limb.mergeCommit !== null && scene2.isCommitVisible(limb.mergeCommit)) {
        const place = scene2.limbPoint(view, APPLE_PLACE);
        paintApple(context2, place, appleRadius, swingOf(limb.mergeCommit), theme2);
      }
      for (const commitIndex of limb.tagsByCommit.keys()) {
        if (scene2.isCommitVisible(commitIndex)) {
          paintPear(context2, scene2.barkPoint(commitIndex), pearRadius, swingOf(commitIndex), theme2);
        }
      }
    }
  }

  // src/view/painter.js
  var LEAF_WIDTH = 8.5;
  var TWIG_WIDTH = 0.8;
  var MIN_LEAF_SCREEN_LENGTH = 3.2;
  var FOREST_BRANCH_NAMES_MIN_SCALE = 0.6;
  var DIMMED_ALPHA = 0.13;
  var MIN_LIT_SCREEN_WIDTH = 2;
  var KNOT_RADIUS = 2.6;
  var END_MARK_RADIUS = 4.5;
  var MIN_MARK_SCREEN_RADIUS = 2.5;
  var ROOT_BASE_WIDTH = 0.5;
  var TAU3 = Math.PI * 2;
  function paintTree(context2, { size, camera: camera2, scene: scene2, flock: flock2, theme: theme2, marks: marks2, now }) {
    clear(context2, size);
    useWorldUnits(context2, size, camera2);
    paintGround(context2, camera2, size, theme2, 0, Infinity);
    paintScene(context2, { size, camera: camera2, scene: scene2, flock: flock2, theme: theme2, marks: marks2, now });
    useScreenUnits(context2, size);
    paintLabels(context2, size, camera2, scene2, theme2, marks2.selectedLimb);
  }
  function paintForest(context2, { size, camera: camera2, forest: forest2, theme: theme2, now }) {
    clear(context2, size);
    useWorldUnits(context2, size, camera2);
    const lastRow = forest2.rows.at(-1);
    for (const row of forest2.rows) {
      paintGround(context2, camera2, size, theme2, row.y, row === lastRow ? Infinity : row.groundHeight);
    }
    const nothingMarked = { hoveredCommit: null, selectedCommit: null, selectedLimb: null, author: null };
    const treesOnScreen = forest2.trees.filter((tree) => isTreeOnScreen(tree, camera2, size));
    for (const { x, y, scene: scene2, flock: flock2 } of treesOnScreen) {
      const treeCamera = camera2.shifted(x, y);
      useWorldUnits(context2, size, treeCamera);
      paintScene(context2, { size, camera: treeCamera, scene: scene2, flock: flock2, theme: theme2, marks: nothingMarked, now });
    }
    useScreenUnits(context2, size);
    for (const tree of treesOnScreen) {
      const treeCamera = camera2.shifted(tree.x, tree.y);
      if (camera2.scale >= FOREST_BRANCH_NAMES_MIN_SCALE) {
        paintLabels(context2, size, treeCamera, tree.scene, theme2, null);
      }
      paintTreeName(context2, treeCamera, tree, theme2);
    }
  }
  function isTreeOnScreen(tree, camera2, size) {
    const topLeft = camera2.toWorld(0, 0);
    const bottomRight = camera2.toWorld(size.width, size.height);
    const halfWidth = tree.width / 2;
    return tree.x + halfWidth > topLeft.x && tree.x - halfWidth < bottomRight.x && tree.y + tree.groundHeight > topLeft.y && tree.y - tree.height < bottomRight.y;
  }
  function clear(context2, size) {
    useScreenUnits(context2, size);
    context2.clearRect(0, 0, size.width, size.height);
  }
  function useScreenUnits(context2, { pixelRatio }) {
    context2.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
  }
  function useWorldUnits(context2, { pixelRatio }, camera2) {
    const scale = camera2.scale * pixelRatio;
    context2.setTransform(scale, 0, 0, scale, -camera2.x * scale, -camera2.y * scale);
    context2.lineCap = "round";
    context2.lineJoin = "round";
  }
  function paintScene(context2, { size, camera: camera2, scene: scene2, flock: flock2, theme: theme2, marks: marks2, now }) {
    paintRoots(context2, scene2, theme2);
    paintLimbs(context2, camera2, scene2, theme2, marks2.selectedLimb);
    paintLeaves(context2, camera2, size, scene2, theme2, marks2.author);
    paintEndMarks(context2, camera2, scene2, theme2);
    paintFruit(context2, camera2, scene2, theme2);
    paintMergePath(context2, camera2, scene2, theme2, marks2.selectedLimb);
    paintPointedCommits(context2, camera2, scene2, theme2, marks2);
    paintBirds(context2, camera2, scene2, flock2, theme2, now);
  }
  function paintGround(context2, camera2, size, theme2, top, height) {
    const screenBottom = camera2.y + size.height / camera2.scale;
    const visibleHeight = Math.min(height, screenBottom - top);
    if (visibleHeight > 0) {
      context2.fillStyle = theme2.ground;
      context2.fillRect(camera2.x, top, size.width / camera2.scale, visibleHeight);
    }
  }
  function fillTapered(context2, points, widths) {
    const offsetPoint = (index, side) => {
      const { x, y, lean } = points[index];
      const distance = side * widths[index] / 2;
      return [x + Math.cos(lean) * distance, y + Math.sin(lean) * distance];
    };
    context2.beginPath();
    context2.moveTo(...offsetPoint(0, -1));
    for (let i = 1; i < points.length; i++) {
      context2.lineTo(...offsetPoint(i, -1));
    }
    for (let i = points.length - 1; i >= 0; i--) {
      context2.lineTo(...offsetPoint(i, 1));
    }
    context2.closePath();
    context2.fill();
  }
  function paintRoots(context2, scene2, theme2) {
    const trunkWidth = scene2.limbViews[0].baseWidth;
    context2.fillStyle = theme2.root;
    for (const root of scene2.layout.roots) {
      const baseWidth = trunkWidth * ROOT_BASE_WIDTH * (0.4 + 0.6 * root.share);
      const last = root.points.length - 1;
      fillTapered(
        context2,
        root.points,
        root.points.map((_, index) => 1.5 + baseWidth * (1 - index / last))
      );
    }
  }
  function limbOutline(scene2, view) {
    const samples = view.shape.points.length - 1;
    const points = [];
    const widths = [];
    for (let i = 0; i <= samples; i++) {
      const fraction = i / samples * view.endFraction;
      points.push(scene2.limbPoint(view, fraction));
      widths.push(scene2.widthAt(view, fraction));
    }
    return { points, widths };
  }
  function paintLimbs(context2, camera2, scene2, theme2, selectedLimb) {
    for (const view of [...scene2.woodViews].reverse()) {
      if (!view.isVisible) {
        continue;
      }
      const { points, widths } = limbOutline(scene2, view);
      context2.fillStyle = view.limb === selectedLimb ? theme2.accent : theme2.wood;
      fillTapered(context2, points, widths);
      const isWideEnoughForLight = view.baseWidth * camera2.scale > MIN_LIT_SCREEN_WIDTH;
      if (view.limb !== selectedLimb && isWideEnoughForLight) {
        const litPoints = points.map((point, index) => ({
          ...point,
          x: point.x - Math.cos(point.lean) * widths[index] * 0.2,
          y: point.y - Math.sin(point.lean) * widths[index] * 0.2
        }));
        context2.fillStyle = theme2.woodLight;
        fillTapered(
          context2,
          litPoints,
          widths.map((width) => width * 0.25)
        );
      }
    }
  }
  function addLeaf(path, base, lean, length) {
    const width = length / LEAF_LENGTH * LEAF_WIDTH;
    const alongX = Math.sin(lean);
    const alongY = -Math.cos(lean);
    const tipX = base.x + alongX * length;
    const tipY = base.y + alongY * length;
    const middleX = base.x + alongX * length * 0.45;
    const middleY = base.y + alongY * length * 0.45;
    path.moveTo(base.x, base.y);
    path.quadraticCurveTo(middleX - alongY * width, middleY + alongX * width, tipX, tipY);
    path.quadraticCurveTo(middleX + alongY * width, middleY - alongX * width, base.x, base.y);
  }
  function paintLeaves(context2, camera2, size, scene2, theme2, author) {
    const leafLength = Math.max(LEAF_LENGTH, MIN_LEAF_SCREEN_LENGTH / camera2.scale);
    const margin = (LEAF_LENGTH * 2 + scene2.wind.maxOffset) * camera2.scale;
    const topLeft = camera2.toWorld(-margin, -margin);
    const bottomRight = camera2.toWorld(size.width + margin, size.height + margin);
    const paths = /* @__PURE__ */ new Map();
    const pathFor = (state, isDimmed) => {
      const key = `${state} ${isDimmed}`;
      if (!paths.has(key)) {
        paths.set(key, { state, isDimmed, path: new Path2D() });
      }
      return paths.get(key).path;
    };
    const knots = new Path2D();
    const twigs = new Path2D();
    for (let commitIndex = 0; commitIndex < scene2.visibleCount; commitIndex++) {
      const place = scene2.commitPlaces[commitIndex];
      const isOnScreen = place.x > topLeft.x && place.x < bottomRight.x && place.y > topLeft.y && place.y < bottomRight.y;
      if (!isOnScreen) {
        continue;
      }
      if (place.isMerge) {
        const { x, y } = scene2.commitPoint(commitIndex);
        knots.moveTo(x + KNOT_RADIUS, y);
        knots.arc(x, y, KNOT_RADIUS, 0, TAU3);
        continue;
      }
      const isDimmed = author !== null && scene2.history.commits[commitIndex].author !== author;
      const { bark, base, lean } = scene2.leafPlace(commitIndex);
      if (place.twigLength > 0) {
        twigs.moveTo(bark.x, bark.y);
        twigs.lineTo(base.x, base.y);
      }
      addLeaf(pathFor(place.limb.state, isDimmed), base, lean, leafLength);
    }
    context2.lineWidth = TWIG_WIDTH;
    context2.strokeStyle = theme2.woodLight;
    context2.stroke(twigs);
    context2.fillStyle = theme2.woodLight;
    context2.fill(knots);
    for (const { state, isDimmed, path } of paths.values()) {
      context2.globalAlpha = isDimmed ? DIMMED_ALPHA : 1;
      context2.fillStyle = theme2[state];
      context2.fill(path);
      context2.lineWidth = 0.7;
      context2.strokeStyle = theme2.sky;
      context2.stroke(path);
    }
    context2.globalAlpha = 1;
  }
  function markRadius(camera2, radius) {
    return Math.max(radius, MIN_MARK_SCREEN_RADIUS / camera2.scale);
  }
  function paintDisc(context2, center, radius, fill, edge) {
    context2.beginPath();
    context2.arc(center.x, center.y, radius, 0, TAU3);
    context2.fillStyle = fill;
    context2.fill();
    context2.lineWidth = radius * 0.3;
    context2.strokeStyle = edge;
    context2.stroke();
  }
  function paintEndMarks(context2, camera2, scene2, theme2) {
    const radius = markRadius(camera2, END_MARK_RADIUS);
    for (const view of scene2.limbViews) {
      if (view.isVisible && view.isComplete && view.limb.branchNames.length > 0) {
        paintDisc(context2, scene2.limbPoint(view, 1), radius, theme2[view.limb.state], theme2.ink);
      }
    }
  }
  function paintMergePath(context2, camera2, scene2, theme2, limb) {
    if (!limb || limb.mergeCommit === null || !scene2.isCommitVisible(limb.mergeCommit)) {
      return;
    }
    const from = scene2.limbPoint(scene2.limbViews[limb.id], 1);
    const to = scene2.commitPoint(limb.mergeCommit);
    const distance = Math.hypot(to.x - from.x, to.y - from.y);
    context2.beginPath();
    context2.moveTo(from.x, from.y);
    context2.quadraticCurveTo((from.x + to.x) / 2, Math.min(from.y, to.y) - distance * 0.25, to.x, to.y);
    context2.lineWidth = 2 / camera2.scale;
    context2.setLineDash([7 / camera2.scale, 6 / camera2.scale]);
    context2.strokeStyle = theme2.accent;
    context2.stroke();
    context2.setLineDash([]);
    paintDisc(context2, to, markRadius(camera2, KNOT_RADIUS * 1.5), theme2.accent, theme2.sky);
  }
  function paintPointedCommits(context2, camera2, scene2, theme2, marks2) {
    for (const commitIndex of [marks2.selectedCommit, marks2.hoveredCommit]) {
      if (commitIndex === null || !scene2.isCommitVisible(commitIndex)) {
        continue;
      }
      const center = scene2.commitCenter(commitIndex);
      context2.beginPath();
      context2.arc(center.x, center.y, Math.max(LEAF_LENGTH * 0.75, 8 / camera2.scale), 0, TAU3);
      context2.lineWidth = 2 / camera2.scale;
      context2.strokeStyle = theme2.accent;
      context2.stroke();
    }
  }

  // src/view/theme.js
  var VARIABLES = {
    sky: "--sky",
    ground: "--ground",
    wood: "--wood",
    woodLight: "--wood-light",
    root: "--root",
    ink: "--ink",
    inkSoft: "--ink-soft",
    tag: "--tag",
    apple: "--apple",
    bird: "--bird",
    birdWing: "--bird-wing",
    birdBreast: "--bird-breast",
    accent: "--accent",
    live: "--leaf-live",
    merged: "--leaf-merged",
    stale: "--leaf-stale"
  };
  function readTheme() {
    const styles = getComputedStyle(document.documentElement);
    const entries = Object.entries(VARIABLES).map(([name, variable]) => [
      name,
      styles.getPropertyValue(variable).trim()
    ]);
    return { ...Object.fromEntries(entries), font: styles.fontFamily };
  }

  // src/app.js
  var HOVER_DISTANCE_PIXELS = 14;
  var FIT_MARGIN_PIXELS = 50;
  var TOOLTIP_OFFSET_PIXELS = 14;
  var NARROW_SCREEN = window.matchMedia("(max-width: 760px)");
  var REDUCED_MOTION = window.matchMedia("(prefers-reduced-motion: reduce)");
  var REPOSITORY_PARAMETER = "repo";
  var USER_PARAMETER = "user";
  var BIRD_HOVER_PIXELS = 12;
  var BIRD_OUTING_INTERVAL_MS = 8e3;
  var WIND_FRAME_MS = 33;
  var WIND_MAX_COMMITS = 4e3;
  var element = (id) => document.getElementById(id);
  var canvas = element("tree");
  var context = canvas.getContext("2d");
  var panel = element("panel");
  var tooltip = element("tooltip");
  var camera = new Camera();
  var marks = { hoveredCommit: null, selectedCommit: null, selectedLimb: null, author: null };
  var theme = readTheme();
  var scene = null;
  var flock = null;
  var forest = null;
  var isPaintScheduled = false;
  var isWindWanted = !REDUCED_MOTION.matches;
  var windTimer = null;
  var markChosenBranch = () => {
  };
  var markChosenAuthor = () => {
  };
  var timeline = new Timeline({
    slider: element("moment"),
    playButton: element("play"),
    onChange: showMoment
  });
  function requestPaint() {
    if (isPaintScheduled) {
      return;
    }
    isPaintScheduled = true;
    requestAnimationFrame((now) => {
      isPaintScheduled = false;
      if (shownTrees().length > 0) {
        const size = {
          width: canvas.clientWidth,
          height: canvas.clientHeight,
          pixelRatio: window.devicePixelRatio
        };
        moveBirds(now);
        blowWind(now);
        if (scene) {
          paintTree(context, { size, camera, scene, flock, theme, marks, now });
        } else {
          paintForest(context, { size, camera, forest, theme, now });
        }
      }
    });
  }
  function shownTrees() {
    if (scene) {
      return [{ scene, flock }];
    }
    return forest ? forest.trees : [];
  }
  function moveBirds(now) {
    const flocks = shownTrees().map((tree) => tree.flock);
    if (REDUCED_MOTION.matches) {
      flocks.forEach((each) => each.land());
      return;
    }
    flocks.forEach((each) => each.step(now));
    if (flocks.some((each) => each.isMoving)) {
      requestPaint();
    }
  }
  function blowWind(now) {
    const winds = shownTrees().map((tree) => tree.scene.wind);
    winds.forEach((wind) => wind.step(now));
    if (winds.some((wind) => wind.isMoving) && windTimer === null) {
      windTimer = setTimeout(() => {
        windTimer = null;
        requestPaint();
      }, WIND_FRAME_MS);
    }
  }
  function updateWind() {
    const button = element("wind");
    const scenes = shownTrees().map((tree) => tree.scene);
    const commitCount = scenes.reduce((sum, each) => sum + each.history.commits.length, 0);
    const isTooLarge = commitCount > WIND_MAX_COMMITS;
    const isOn = isWindWanted && !isTooLarge;
    for (const { wind } of scenes) {
      wind.isOn = isOn;
    }
    button.disabled = isTooLarge;
    button.title = isTooLarge ? "There are too many leaves to move smoothly" : "";
    button.setAttribute("aria-pressed", String(isOn));
    requestPaint();
  }
  function sendBirdOut() {
    if (!REDUCED_MOTION.matches && !document.hidden) {
      const trees = shownTrees();
      trees[Math.floor(Math.random() * trees.length)].flock.startOuting();
      requestPaint();
    }
  }
  function resizeCanvas() {
    canvas.width = Math.round(canvas.clientWidth * window.devicePixelRatio);
    canvas.height = Math.round(canvas.clientHeight * window.devicePixelRatio);
    requestPaint();
  }
  function freeScreenArea() {
    const isPanelBeside = !NARROW_SCREEN.matches && !panel.classList.contains("collapsed");
    const left = (isPanelBeside ? panel.getBoundingClientRect().right : 0) + FIT_MARGIN_PIXELS;
    const headerBottom = panel.getBoundingClientRect().top + panel.querySelector("header").offsetHeight;
    const top = (NARROW_SCREEN.matches ? headerBottom : 0) + FIT_MARGIN_PIXELS;
    const right = canvas.clientWidth - FIT_MARGIN_PIXELS;
    const bottom = document.querySelector(".timeline").getBoundingClientRect().top - FIT_MARGIN_PIXELS / 2;
    return { x: left, y: top, width: Math.max(right - left, 1), height: Math.max(bottom - top, 1) };
  }
  function fitTree() {
    camera.fit(scene ? scene.layout.bounds : forest.bounds, freeScreenArea());
    requestPaint();
  }
  function showMoment(visibleCount) {
    if (!scene) {
      const time = setForestMoment(forest, visibleCount);
      element("moment-label").textContent = `${formatDate(time)}, commit ${formatNumber(visibleCount)}`;
      requestPaint();
      return;
    }
    scene.setVisibleCount(visibleCount);
    flock.chooseTargets();
    const { commits } = scene.history;
    const date = formatDate(commits[visibleCount - 1].time);
    element("moment-label").textContent = `${date}, commit ${formatNumber(visibleCount)}`;
    requestPaint();
  }
  function chooseCommit(commitIndex) {
    marks.selectedCommit = commitIndex;
    element("commit-card").hidden = commitIndex === null;
    if (commitIndex !== null) {
      const { limb } = scene.commitPlaces[commitIndex];
      const elements = { subjectElement: element("commit-subject"), factsElement: element("commit-facts") };
      fillCommitCard(elements, scene.history, limb, commitIndex);
    }
    requestPaint();
  }
  function chooseLimb(limb) {
    marks.selectedLimb = limb;
    markChosenBranch(limb);
    requestPaint();
  }
  function chooseBranchFromList(limb) {
    if (marks.selectedLimb === limb) {
      chooseLimb(null);
      return;
    }
    chooseLimb(limb);
    chooseCommit(null);
    if (limb.id === 0) {
      fitTree();
      return;
    }
    const { points } = scene.layout.shapes[limb.id];
    const xs = points.map((point) => point.x);
    const ys = points.map((point) => point.y);
    const bounds = {
      left: Math.min(...xs),
      right: Math.max(...xs),
      top: Math.min(...ys),
      bottom: Math.max(...ys)
    };
    camera.fit(bounds, freeScreenArea());
    requestPaint();
  }
  function chooseAuthor(author) {
    marks.author = marks.author === author ? null : author;
    markChosenAuthor(marks.author);
    requestPaint();
  }
  function findCommitAt(position) {
    const worldPoint = camera.toWorld(position.x, position.y);
    return scene.findCommitNear(worldPoint, HOVER_DISTANCE_PIXELS / Math.min(camera.scale, 1));
  }
  function findBirdAt(position) {
    const scale = birdScale(camera);
    const worldPoint = camera.toWorld(position.x, position.y);
    const feetPoint = { x: worldPoint.x, y: worldPoint.y + BIRD_CENTER_HEIGHT * scale };
    return flock.findBirdNear(feetPoint, BIRD_HOVER_PIXELS * scale);
  }
  function hover(position) {
    if (!scene) {
      hoverForest(position);
      return;
    }
    const bird = position && findBirdAt(position);
    const commitIndex = bird ? bird.commitIndex : position && findCommitAt(position);
    canvas.classList.toggle("pointing", commitIndex !== null);
    if (marks.hoveredCommit !== commitIndex) {
      marks.hoveredCommit = commitIndex;
      requestPaint();
    }
    tooltip.hidden = commitIndex === null;
    if (commitIndex !== null) {
      fillTooltip(commitIndex);
      placeTooltip(position);
    }
  }
  function hoverForest(position) {
    const tree = position && findTreeAt(forest, camera.toWorld(position.x, position.y));
    canvas.classList.toggle("pointing", tree !== null);
    tooltip.hidden = tree === null;
    if (tree !== null) {
      const { commits } = tree.scene.history;
      const name = document.createElement("strong");
      name.textContent = tree.name;
      tooltip.replaceChildren(
        name,
        `${countOf(commits.length, "commit")}, latest ${formatDate(commits.at(-1).time)}`
      );
      placeTooltip(position);
    }
  }
  function fillTooltip(commitIndex) {
    const commit = scene.history.commits[commitIndex];
    const subject = document.createElement("strong");
    subject.textContent = commit.subject;
    const branch = limbTitle(scene.commitPlaces[commitIndex].limb);
    tooltip.replaceChildren(subject, `${commit.author}, ${formatDate(commit.time)}, ${branch}`);
  }
  function placeTooltip({ x, y }) {
    const { width, height } = tooltip.getBoundingClientRect();
    const fitsRight = x + TOOLTIP_OFFSET_PIXELS + width < window.innerWidth;
    const fitsBelow = y + TOOLTIP_OFFSET_PIXELS + height < window.innerHeight;
    tooltip.style.left = `${fitsRight ? x + TOOLTIP_OFFSET_PIXELS : Math.max(x - TOOLTIP_OFFSET_PIXELS - width, 0)}px`;
    tooltip.style.top = `${fitsBelow ? y + TOOLTIP_OFFSET_PIXELS : y - TOOLTIP_OFFSET_PIXELS - height}px`;
  }
  function click(position) {
    if (!scene) {
      const tree = findTreeAt(forest, camera.toWorld(position.x, position.y));
      if (tree) {
        showTreeOfForest(tree);
      }
      return;
    }
    const commitIndex = findBirdAt(position)?.commitIndex ?? findCommitAt(position);
    chooseCommit(commitIndex);
    chooseLimb(commitIndex === null ? null : scene.commitPlaces[commitIndex].limb);
  }
  function showSource(source) {
    scene = createScene(source);
    flock = new Flock(scene);
    const { history, limbs } = scene;
    prepareView();
    markChosenBranch = fillBranchList(element("branches"), limbs, chooseBranchFromList);
    markChosenAuthor = fillAuthorList(element("authors"), history.commits, chooseAuthor);
    describeRepository(history, limbs);
    timeline.reset(history.commits.length);
    fitTree();
  }
  function prepareView() {
    Object.assign(marks, { hoveredCommit: null, selectedCommit: null, selectedLimb: null, author: null });
    element("commit-card").hidden = true;
    tooltip.hidden = true;
    document.body.dataset.view = scene ? "tree" : "forest";
    element("back-to-forest").hidden = !scene || !forest;
    element("load-whole").hidden = true;
    updateWind();
  }
  function showForest() {
    scene = null;
    flock = null;
    prepareView();
    const { trees, times } = forest;
    fillRepositoryList(element("repositories"), trees, showTreeOfForest);
    element("repository-name").textContent = forest.name;
    element("summary").textContent = [
      countOf(trees.length, "repository", "repositories"),
      countOf(times.length, "commit"),
      `${formatDate(times[0])} – ${formatDate(times.at(-1))}`
    ].join(", ");
    element("notice").textContent = forest.notices.join(" ");
    canvas.setAttribute(
      "aria-label",
      `The repositories of ${forest.name} drawn as a forest. The repository list tells the same as text.`
    );
    timeline.reset(times.length);
    fitTree();
  }
  function showTreeOfForest(tree) {
    showSource(tree.source);
    element("load-whole").hidden = false;
  }
  function describeRepository(history, limbs) {
    const { commits } = history;
    const existing = limbs.filter((limb) => limb.branchNames.length > 0).length;
    const authors = countCommitsByAuthor(commits).length;
    element("repository-name").textContent = history.name;
    element("summary").textContent = [
      countOf(commits.length, "commit"),
      countOf(authors, "author"),
      `${countOf(existing, "branch", "branches")} now, ${formatNumber(limbs.length - existing)} from the past`,
      `${formatDate(commits[0].time)} – ${formatDate(commits.at(-1).time)}`
    ].join(", ");
    element("notice").textContent = history.notices.join(" ");
    canvas.setAttribute(
      "aria-label",
      `${history.name} drawn as a tree. The branch and author lists tell the same as text.`
    );
  }
  function setBusy(isBusy) {
    element("open-folder").disabled = isBusy;
    element("github-form").querySelector("button").disabled = isBusy;
  }
  async function open(load, show) {
    setBusy(true);
    element("error").textContent = "";
    try {
      show(await load((message) => element("status").textContent = message));
      startGrowing();
      return true;
    } catch (error) {
      console.error(error);
      element("error").textContent = error.message;
      return false;
    } finally {
      element("status").textContent = "";
      setBusy(false);
    }
  }
  function startGrowing() {
    if (!REDUCED_MOTION.matches) {
      timeline.play();
    }
  }
  async function openLocalFolder() {
    if (!window.showDirectoryPicker) {
      element("folder-input").click();
      return;
    }
    let handle;
    try {
      handle = await window.showDirectoryPicker({ id: "repository" });
    } catch (error) {
      if (error.name !== "AbortError") {
        element("error").textContent = error.message;
      }
      return;
    }
    await openFolder(folderFromHandle(handle));
  }
  function showOnlyTree(source) {
    forest = null;
    showSource(source);
  }
  async function openFolder(folder) {
    const load = (onProgress) => readLocalRepository(folder, onProgress);
    if (await open(load, showOnlyTree)) {
      setAddressParameter(null);
    }
  }
  function readToken() {
    return element("github-token").value.trim();
  }
  async function openGithub(input) {
    const address = parseRepositoryAddress(input);
    const userName = parseUserName(input);
    if (address) {
      await openGithubRepository(address, showOnlyTree);
    } else if (userName) {
      await openGithubUser(userName);
    } else {
      element("error").textContent = "Write a name for all its repositories, or owner/name for one of them.";
    }
  }
  async function openGithubRepository(address, show) {
    const load = (onProgress) => readGithubRepository(address, readToken(), onProgress);
    if (await open(load, show)) {
      setAddressParameter(REPOSITORY_PARAMETER, `${address.owner}/${address.name}`);
    }
  }
  async function openGithubUser(userName) {
    const load = (onProgress) => readGithubUser(userName, readToken(), onProgress);
    const show = ({ name, repositories, notices }) => {
      forest = { name, notices, ...plantForest(repositories, freeScreenArea()) };
      showForest();
    };
    if (await open(load, show)) {
      setAddressParameter(USER_PARAMETER, userName);
    }
  }
  function returnToForest() {
    showForest();
    setAddressParameter(USER_PARAMETER, forest.name);
  }
  function setAddressParameter(parameter, value) {
    const url = new URL(window.location.href);
    url.search = parameter ? `?${parameter}=${value}` : "";
    window.history.replaceState(null, "", url);
  }
  function zoomMiddle(factor) {
    camera.zoomAt(canvas.clientWidth / 2, canvas.clientHeight / 2, factor);
    requestPaint();
  }
  function togglePanel() {
    const isCollapsed = panel.classList.toggle("collapsed");
    element("panel-body").hidden = isCollapsed;
    element("toggle-panel").textContent = isCollapsed ? "Menu" : "Hide";
    element("toggle-panel").setAttribute("aria-expanded", String(!isCollapsed));
  }
  function attachControls() {
    attachPointerControls(canvas, camera, {
      onCameraChange: requestPaint,
      onHover: hover,
      onClick: click,
      onFit: fitTree
    });
    element("zoom-in").addEventListener("click", () => zoomMiddle(ZOOM_STEP));
    element("zoom-out").addEventListener("click", () => zoomMiddle(1 / ZOOM_STEP));
    element("zoom-fit").addEventListener("click", fitTree);
    element("wind").addEventListener("click", () => {
      isWindWanted = !isWindWanted;
      updateWind();
    });
    element("toggle-panel").addEventListener("click", togglePanel);
    element("close-card").addEventListener("click", () => {
      chooseCommit(null);
      chooseLimb(null);
    });
    element("open-folder").addEventListener("click", openLocalFolder);
    element("folder-input").addEventListener("change", (event) => {
      const { files } = event.target;
      if (files.length > 0) {
        openFolder(folderFromFileList(files));
      }
    });
    element("github-form").addEventListener("submit", (event) => {
      event.preventDefault();
      openGithub(element("github-address").value);
    });
    element("back-to-forest").addEventListener("click", returnToForest);
    element("load-whole").addEventListener("click", () => {
      openGithubRepository(parseRepositoryAddress(scene.history.name), showSource);
    });
    setInterval(sendBirdOut, BIRD_OUTING_INTERVAL_MS);
    new ResizeObserver(resizeCanvas).observe(canvas);
    window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => {
      theme = readTheme();
      requestPaint();
    });
  }
  function start() {
    attachControls();
    if (NARROW_SCREEN.matches) {
      togglePanel();
    }
    showSource(createExampleSource());
    const parameters = new URLSearchParams(window.location.search);
    const requested = parameters.get(REPOSITORY_PARAMETER) ?? parameters.get(USER_PARAMETER);
    if (requested) {
      element("github-address").value = requested;
      openGithub(requested);
    }
  }
  start();
})();
/*!
 * gitree - Copyright (C) 2026 JP Hakoluoto
 * Original project: https://github.com/jiidu/gitree
 *
 * Free software under the GNU General Public License version 3, with additional terms under its section 7:
 * the attribution above must be kept. See LICENSE and ADDITIONAL-TERMS.txt. There is no warranty.
 */
