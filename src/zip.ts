// Minimal reader for single-file zips (AEMO NEMWeb). Uses the central directory for sizes, so zips
// written with data descriptors (sizes zero in the local header) work too.
import { createInflateRaw, inflateRawSync } from 'node:zlib';
import { Readable } from 'node:stream';

// The first entry's compression method and compressed bytes. maxBytes guards against a corrupt or unexpectedly
// huge file (AEMO's is about 12 MB unzipped).
function firstEntry(zip: Buffer, maxBytes: number): { method: number; data: Buffer } {
  let eocd = -1;
  for (let i = zip.length - 22; i >= Math.max(0, zip.length - 65_557); i--) {
    if (zip.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('Not a zip (no end of central directory)');
  const cd = zip.readUInt32LE(eocd + 16);
  if (zip.readUInt32LE(cd) !== 0x02014b50) throw new Error('Bad zip central directory');
  const method = zip.readUInt16LE(cd + 10);
  const compSize = zip.readUInt32LE(cd + 20);
  const size = zip.readUInt32LE(cd + 24);
  if (size > maxBytes) throw new Error(`Zip entry is larger than ${maxBytes} bytes`);
  const local = zip.readUInt32LE(cd + 42);
  if (zip.readUInt32LE(local) !== 0x04034b50) throw new Error('Bad zip local header');
  const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
  if (method !== 0 && method !== 8) throw new Error(`Unsupported zip compression method ${method}`);
  return { method, data: zip.subarray(start, start + compSize) };
}

export function unzipSingle(zip: Buffer, maxBytes = 64 * 1024 * 1024): Buffer {
  const { method, data } = firstEntry(zip, maxBytes);
  if (method === 0) return Buffer.from(data);
  if (method === 8) {
    try {
      return inflateRawSync(data, { maxOutputLength: maxBytes });
    } catch (e) {
      if ((e as { code?: string }).code === 'ERR_BUFFER_TOO_LARGE') throw new Error(`Zip entry is larger than ${maxBytes} bytes`);
      throw e;
    }
  }
  throw new Error(`Unsupported zip compression method ${method}`);
}

// The first entry, unzipped a chunk at a time: the Pi never holds the whole 12 MB file in memory.
export async function* unzipStream(zip: Buffer, chunkSize = 64 * 1024, maxBytes = 64 * 1024 * 1024): AsyncGenerator<Buffer> {
  const { method, data } = firstEntry(zip, maxBytes);
  if (method === 0) {
    for (let i = 0; i < data.length; i += chunkSize) yield data.subarray(i, i + chunkSize);
    return;
  }
  let total = 0;
  for await (const chunk of Readable.from([data]).pipe(createInflateRaw({ chunkSize }))) {
    total += (chunk as Buffer).length;
    if (total > maxBytes) throw new Error(`Zip entry is larger than ${maxBytes} bytes`);
    yield chunk as Buffer;
  }
}
