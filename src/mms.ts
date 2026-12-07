// Reader for AEMO MMS CSV reports: C (comment) rows, I rows naming a table's columns, D rows of data.
// Walks the buffer line by line and only decodes lines for wanted tables, so a 12 MB report never
// becomes one big string.
import { unzipStream } from './zip.ts';

export type Filter = (row: Record<string, string>) => boolean;
export type Tables = Record<string, Record<string, string>[]>;

function scanner(want: Record<string, Filter>): { line: (csv: Buffer, pos: number, end: number) => void; out: Tables } {
  const out: Tables = {};
  const columns: Record<string, string[]> = {};
  const prefixes = Object.keys(want).map((key) => ({ key, bytes: Buffer.from(`D,${key},`) }));
  for (const key of Object.keys(want)) out[key] = [];

  function line(csv: Buffer, pos: number, end: number): void {
    const first = csv[pos];
    if (first === 0x49 /* I */) {
      const f = splitCsv(lineAt(csv, pos, end));
      const key = `${f[1]},${f[2]}`;
      if (key in want) columns[key] = f.slice(4);
    } else if (first === 0x44 /* D */) {
      const match = prefixes.find((p) => csv.compare(p.bytes, 0, p.bytes.length, pos, pos + p.bytes.length) === 0);
      const cols = match && columns[match.key];
      if (match && cols) {
        const f = splitCsv(lineAt(csv, pos, end)).slice(4);
        const row: Record<string, string> = {};
        cols.forEach((c, i) => (row[c] = f[i] ?? ''));
        if (want[match.key](row)) out[match.key].push(row);
      }
    }
  }
  return { line, out };
}

export function scanMms(csv: Buffer, want: Record<string, Filter>): Tables {
  const s = scanner(want);
  let pos = 0;
  while (pos < csv.length) {
    let end = csv.indexOf(0x0a, pos);
    if (end < 0) end = csv.length;
    s.line(csv, pos, end);
    pos = end + 1;
  }
  return s.out;
}

// The same scan over a zipped report, unzipped and read a chunk at a time.
export async function scanMmsZipStream(zip: Buffer, want: Record<string, Filter>, chunkSize = 64 * 1024): Promise<Tables> {
  const s = scanner(want);
  let carry = Buffer.alloc(0);
  for await (const chunk of unzipStream(zip, chunkSize)) {
    const buf = carry.length ? Buffer.concat([carry, chunk]) : chunk;
    let pos = 0;
    let end: number;
    while ((end = buf.indexOf(0x0a, pos)) >= 0) {
      s.line(buf, pos, end);
      pos = end + 1;
    }
    carry = Buffer.from(buf.subarray(pos)); // copy, so the chunk itself can be freed
  }
  if (carry.length) s.line(carry, 0, carry.length);
  return s.out;
}

function lineAt(csv: Buffer, start: number, end: number): string {
  if (end > start && csv[end - 1] === 0x0d) end--;
  return csv.toString('latin1', start, end);
}

function splitCsv(line: string): string[] {
  const f: string[] = [];
  let cur = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cur += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') { f.push(cur); cur = ''; }
    else cur += ch;
  }
  f.push(cur);
  return f;
}
