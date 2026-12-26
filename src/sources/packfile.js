/**
 * Reads single objects out of a git packfile.
 * Format: https://git-scm.com/docs/pack-format
 */
import { inflate } from './inflate.js';

const HASH_BYTES = 20;

const INDEX_MAGIC = 0xff744f63; // "\377tOc", starts every version 2 index
const INDEX_VERSION = 2;
const INDEX_HEADER_BYTES = 8;
const FANOUT_ENTRIES = 256;
const LARGE_OFFSET_FLAG = 0x80000000;

const TYPE_NAMES = { 1: 'commit', 2: 'tree', 3: 'blob', 4: 'tag' };
const TYPE_OFFSET_DELTA = 6;
const TYPE_REFERENCE_DELTA = 7;

// An object header is a size (at most 10 bytes) and, for deltas, a base offset or hash (at most 20 bytes).
const MAX_OBJECT_HEADER_BYTES = 32;

// Commits lie next to each other in a pack, so reading in chunks saves most of the file accesses.
const CHUNK_BYTES = 1024 * 1024;
const MAX_CACHED_CHUNKS = 48;

export class PackIndex {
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
    const start = this.hashesStart + position * HASH_BYTES;
    for (let i = 0; i < HASH_BYTES; i++) {
      const difference = this.bytes[start + i] - hashBytes[i];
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
      const middle = (low + high) >> 1;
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
      const middle = (low + high) >> 1;
      if (this.sortedOffsets[middle] <= offset) {
        low = middle + 1;
      } else {
        high = middle;
      }
    }
    return low < this.objectCount ? this.sortedOffsets[low] : null;
  }
}

export class Packfile {
  constructor(index, packBlob) {
    this.index = index;
    this.blob = packBlob;
    this.chunks = new Map();
  }

  findOffset(hash) {
    return this.index.findOffset(hash);
  }

  readChunk(chunkNumber) {
    let chunk = this.chunks.get(chunkNumber);
    if (chunk) {
      // Re-inserting keeps the map ordered from the least to the most recently used chunk.
      this.chunks.delete(chunkNumber);
    } else {
      const start = chunkNumber * CHUNK_BYTES;
      chunk = this.blob
        .slice(start, start + CHUNK_BYTES)
        .arrayBuffer()
        .then(buffer => new Uint8Array(buffer));
    }
    this.chunks.set(chunkNumber, chunk);
    if (this.chunks.size > MAX_CACHED_CHUNKS) {
      this.chunks.delete(this.chunks.keys().next().value);
    }
    return chunk;
  }

  async readRange(start, end) {
    const chunkNumber = Math.floor(start / CHUNK_BYTES);
    const chunkStart = chunkNumber * CHUNK_BYTES;
    if (end <= chunkStart + CHUNK_BYTES) {
      const chunk = await this.readChunk(chunkNumber);
      return chunk.subarray(start - chunkStart, end - chunkStart);
    }
    return new Uint8Array(await this.blob.slice(start, end).arrayBuffer());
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
}

function parseObjectHeader(bytes) {
  let position = 0;
  const type = (bytes[0] >> 4) & 0b111;
  // The rest of these bytes hold the unpacked size, which the decompressor finds out by itself.
  while (bytes[position++] & 0x80);

  if (type === TYPE_OFFSET_DELTA) {
    let byte = bytes[position++];
    let baseDistance = byte & 0x7f;
    while (byte & 0x80) {
      byte = bytes[position++];
      baseDistance = (baseDistance + 1) * 128 + (byte & 0x7f);
    }
    return { type, baseDistance, length: position };
  }
  if (type === TYPE_REFERENCE_DELTA) {
    const baseHash = bytesToHex(bytes.subarray(position, position + HASH_BYTES));
    return { type, baseHash, length: position + HASH_BYTES };
  }
  return { type, length: position };
}

/** Builds an object from its base and a list of "copy from base" and "insert these bytes" instructions. */
export function applyDelta(base, delta) {
  let position = 0;

  function readSize() {
    let size = 0;
    let factor = 1;
    let byte;
    do {
      byte = delta[position++];
      size += (byte & 0x7f) * factor;
      factor *= 128;
    } while (byte & 0x80);
    return size;
  }

  /** Reads a little-endian number of which only the bytes flagged in `flags` are present. */
  function readSparseNumber(flags, byteCount) {
    let number = 0;
    for (let i = 0; i < byteCount; i++) {
      if (flags & (1 << i)) {
        number += delta[position++] * 256 ** i;
      }
    }
    return number;
  }

  const baseSize = readSize();
  if (baseSize !== base.length) {
    throw new Error('A packed object does not match its base. The repository may be damaged.');
  }
  const result = new Uint8Array(readSize());
  const defaultCopySize = 0x10000;
  let written = 0;

  while (position < delta.length) {
    const instruction = delta[position++];
    if (instruction & 0x80) {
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

export function bytesToHex(bytes) {
  let hex = '';
  for (const byte of bytes) {
    hex += byte.toString(16).padStart(2, '0');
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
