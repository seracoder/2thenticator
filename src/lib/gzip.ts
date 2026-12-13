// gzip via the platform CompressionStream (extension pages, service workers, Node 18+).

async function pump(input: Uint8Array, stream: CompressionStream | DecompressionStream, maxOut: number): Promise<Uint8Array> {
  const reader = new Blob([input as BlobPart]).stream().pipeThrough(stream as unknown as ReadableWritablePair<Uint8Array, Uint8Array>).getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > maxOut) {
      await reader.cancel();
      throw new Error('Decompressed data is larger than allowed');
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let o = 0;
  for (const c of chunks) {
    out.set(c, o);
    o += c.length;
  }
  return out;
}

export function gzip(bytes: Uint8Array): Promise<Uint8Array> {
  return pump(bytes, new CompressionStream('gzip'), Number.MAX_SAFE_INTEGER);
}

/** Decompresses with an output cap, so a tiny hostile payload can't expand to gigabytes. */
export function gunzip(bytes: Uint8Array, maxBytes = 8 * 1024 * 1024): Promise<Uint8Array> {
  return pump(bytes, new DecompressionStream('gzip'), maxBytes);
}
