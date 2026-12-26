/** Decompresses zlib data with the decompressor built into the browser. */
export async function inflate(compressedBytes) {
  const decompressor = new DecompressionStream('deflate');
  const stream = new Blob([compressedBytes]).stream().pipeThrough(decompressor);
  return new Uint8Array(await new Response(stream).arrayBuffer());
}
