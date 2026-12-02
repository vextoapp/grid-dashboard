// Minimal reader for single-file zips (AEMO NEMWeb). Uses the central directory for sizes, so zips
// written with data descriptors (sizes zero in the local header) work too.
import { inflateRawSync } from 'node:zlib';

// maxBytes guards the Pi's memory against a corrupt or unexpectedly huge file (AEMO's is about 12 MB).
export function unzipSingle(zip: Buffer, maxBytes = 64 * 1024 * 1024): Buffer {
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
  const data = zip.subarray(start, start + compSize);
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
