import { inflate } from './inflate.js';
import { PackIndex, Packfile } from './packfile.js';

const PACK_FOLDER = 'objects/pack';

/** Finds git objects by hash, whether they are packed or stored as separate ("loose") files. */
export class ObjectStore {
  constructor(gitFolder, packs) {
    this.gitFolder = gitFolder;
    this.packs = packs;
  }

  static async open(gitFolder) {
    const { files } = await gitFolder.list(PACK_FOLDER);
    const packs = [];
    for (const indexName of files.filter(name => name.endsWith('.idx'))) {
      const packName = indexName.replace(/\.idx$/, '.pack');
      const indexFile = await gitFolder.readFile(`${PACK_FOLDER}/${indexName}`);
      const packFile = await gitFolder.readFile(`${PACK_FOLDER}/${packName}`);
      if (packFile) {
        packs.push(new Packfile(new PackIndex(await indexFile.arrayBuffer()), packFile));
      }
    }
    return new ObjectStore(gitFolder, packs);
  }

  /** Returns { type, data }, or null when the repository does not have the object. */
  async read(hash) {
    for (const pack of this.packs) {
      const offset = pack.findOffset(hash);
      if (offset !== null) {
        return pack.readObject(offset, baseHash => this.read(baseHash));
      }
    }
    return this.readLoose(hash);
  }

  async readLoose(hash) {
    const file = await this.gitFolder.readFile(`objects/${hash.slice(0, 2)}/${hash.slice(2)}`);
    if (!file) {
      return null;
    }
    // A loose object is "<type> <size>\0<data>".
    const bytes = await inflate(new Uint8Array(await file.arrayBuffer()));
    const headerEnd = bytes.indexOf(0);
    const header = new TextDecoder().decode(bytes.subarray(0, headerEnd));
    return { type: header.split(' ')[0], data: bytes.subarray(headerEnd + 1) };
  }
}
