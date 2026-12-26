/**
 * A folder is the only thing the git reader needs to know about the outside world:
 *
 *   readFile(path) -> Promise<Blob | null>           null when the file does not exist
 *   list(path)     -> Promise<{ files, folders }>    names only, empty when the folder does not exist
 *
 * Paths are relative and use "/" as the separator. The browser hands us folders in two different shapes, so
 * there is one adapter for each.
 */

const EMPTY_LISTING = { files: [], folders: [] };

function splitPath(path) {
  return path.split('/').filter(Boolean);
}

/** The browser reports a missing entry, or a file where a folder was expected, as one of these errors. */
function isMissingEntry(error) {
  return error.name === 'NotFoundError' || error.name === 'TypeMismatchError';
}

/** Folder from the File System Access API (Chrome, Edge and other Chromium browsers). */
export function folderFromHandle(rootHandle) {
  async function openFolder(names) {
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
        const parent = await openFolder(names);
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
        const handle = await openFolder(splitPath(path));
        const listing = { files: [], folders: [] };
        for await (const entry of handle.values()) {
          const names = entry.kind === 'file' ? listing.files : listing.folders;
          names.push(entry.name);
        }
        return listing;
      } catch (error) {
        if (isMissingEntry(error)) {
          return EMPTY_LISTING;
        }
        throw error;
      }
    },
  };
}

/** Folder from <input type="file" webkitdirectory>, which every browser supports. */
export function folderFromFileList(fileList) {
  const filesByPath = new Map();
  const listings = new Map();
  let rootName = '';

  function listingOf(path) {
    if (!listings.has(path)) {
      listings.set(path, { files: new Set(), folders: new Set() });
    }
    return listings.get(path);
  }

  for (const file of fileList) {
    const [root, ...names] = splitPath(file.webkitRelativePath);
    rootName = root;
    filesByPath.set(names.join('/'), file);

    const fileName = names.pop();
    listingOf(names.join('/')).files.add(fileName);
    while (names.length > 0) {
      const folderName = names.pop();
      listingOf(names.join('/')).folders.add(folderName);
    }
  }

  return {
    name: rootName,

    async readFile(path) {
      return filesByPath.get(splitPath(path).join('/')) ?? null;
    },

    async list(path) {
      const listing = listings.get(splitPath(path).join('/'));
      return listing ? { files: [...listing.files], folders: [...listing.folders] } : EMPTY_LISTING;
    },
  };
}

/** The same folder seen from one of its subfolders. */
export function subfolder(folder, path) {
  return {
    name: folder.name,
    readFile: child => folder.readFile(`${path}/${child}`),
    list: child => folder.list(`${path}/${child}`),
  };
}
