import { openAsBlob } from 'node:fs';
import { readdir, stat } from 'node:fs/promises';
import { basename, join } from 'node:path';

/** The folder interface of src/sources/folder.js on top of the Node file system. */
export function folderFromDisk(root) {
  return {
    name: basename(root),
    async readFile(path) {
      const isFile = await stat(join(root, path)).then(
        stats => stats.isFile(),
        () => false
      );
      return isFile ? openAsBlob(join(root, path)) : null;
    },
    async list(path) {
      const entries = await readdir(join(root, path), { withFileTypes: true }).catch(() => []);
      return {
        files: entries.filter(entry => entry.isFile()).map(entry => entry.name),
        folders: entries.filter(entry => entry.isDirectory()).map(entry => entry.name),
      };
    },
  };
}
