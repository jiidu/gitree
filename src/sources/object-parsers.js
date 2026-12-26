import { bytesToHex } from './packfile.js';

const HASH_BYTES = 20;
const FOLDER_MODE = '40000';

const decoder = new TextDecoder();

export function parseCommit(hash, data) {
  const text = decoder.decode(data);
  const headerEnd = text.indexOf('\n\n');
  const headers = headerEnd === -1 ? text : text.slice(0, headerEnd);
  const message = headerEnd === -1 ? '' : text.slice(headerEnd + 2);

  const commit = { hash, parents: [], author: 'Unknown', time: 0, subject: firstLine(message) };
  for (const line of headers.split('\n')) {
    if (line.startsWith('parent ')) {
      commit.parents.push(line.slice('parent '.length));
    } else if (line.startsWith('author ')) {
      commit.author = parseSignature(line).name || commit.author;
    } else if (line.startsWith('committer ')) {
      commit.time = parseSignature(line).time;
    }
  }
  return commit;
}

/** Parses "author Some Name <mail@example.com> 1700000000 +0200". */
function parseSignature(line) {
  const match = line.match(/^\w+ (.*?) ?<.*> (-?\d+)/);
  return match ? { name: match[1], time: Number(match[2]) } : { name: '', time: 0 };
}

export function firstLine(message) {
  return message.trimStart().split('\n', 1)[0];
}

/** The hash an annotated tag points at. */
export function parseTagTarget(data) {
  return decoder.decode(data).match(/^object ([0-9a-f]+)/)[1];
}

export function parseTree(data) {
  const entries = [];
  let position = 0;
  while (position < data.length) {
    // Each entry is "<mode> <name>\0" followed by the hash as raw bytes.
    const nameEnd = data.indexOf(0, position);
    const [mode, ...nameParts] = decoder.decode(data.subarray(position, nameEnd)).split(' ');
    const hashStart = nameEnd + 1;
    entries.push({
      name: nameParts.join(' '),
      isFolder: mode === FOLDER_MODE,
      hash: bytesToHex(data.subarray(hashStart, hashStart + HASH_BYTES)),
    });
    position = hashStart + HASH_BYTES;
  }
  return entries;
}
