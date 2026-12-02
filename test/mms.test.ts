import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { deflateRawSync } from 'node:zlib';
import { unzipSingle } from '../src/zip.ts';
import { scanMms } from '../src/mms.ts';

const zip = readFileSync(new URL('./fixtures/predispatch-mini.zip', import.meta.url));
const csv = readFileSync(new URL('./fixtures/predispatch-mini.csv', import.meta.url));
const nsw = (r: Record<string, string>) => r.REGIONID === 'NSW1' && r.INTERVENTION === '0';

test('unzipSingle returns the first entry bytes', () => {
  assert.deepEqual(unzipSingle(zip), csv);
});

test('unzipSingle reads sizes from the central directory (data-descriptor zips)', () => {
  // Build a zip whose local header has zero sizes (flag bit 3), like streamed zips.
  const data = Buffer.from('hello, world');
  const comp = deflateRawSync(data);
  const name = Buffer.from('a.csv');
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(8, 6); local.writeUInt16LE(8, 8); local.writeUInt16LE(name.length, 26);
  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(8, 8); central.writeUInt16LE(8, 10);
  central.writeUInt32LE(comp.length, 20); central.writeUInt32LE(data.length, 24); central.writeUInt16LE(name.length, 28);
  central.writeUInt32LE(0, 42);
  const cdStart = 30 + name.length + comp.length;
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(1, 8); end.writeUInt16LE(1, 10);
  end.writeUInt32LE(46 + name.length, 12); end.writeUInt32LE(cdStart, 16);
  const z = Buffer.concat([local, name, comp, central, name, end]);
  assert.equal(unzipSingle(z).toString(), 'hello, world');
});

test('scanMms keeps wanted NSW1 rows of both tables, by column name', () => {
  const out = scanMms(csv, { 'PREDISPATCH,REGION_PRICES': nsw, 'PREDISPATCH,REGION_SOLUTION': nsw });
  assert.equal(out['PREDISPATCH,REGION_PRICES'].length, 3);
  assert.equal(out['PREDISPATCH,REGION_SOLUTION'].length, 3);
  const p = out['PREDISPATCH,REGION_PRICES'][0];
  assert.equal(p.RRP, '124.7');
  assert.equal(p.DATETIME, '2026/12/02 18:00:00');
  const s = out['PREDISPATCH,REGION_SOLUTION'][0];
  assert.equal(s.TOTALDEMAND, '10475.18');
  assert.ok('SS_SOLAR_UIGF' in s && 'SS_WIND_UIGF' in s);
  assert.ok(out['PREDISPATCH,REGION_PRICES'].every((r) => r.REGIONID === 'NSW1'));
});

test('unzipSingle refuses output beyond the size cap', () => {
  assert.throws(() => unzipSingle(zip, 100), /larger than/);
});

test('streaming scan gives the same rows as the in-memory scan, in small chunks', async () => {
  const { scanMmsZipStream } = await import('../src/mms.ts');
  const want = { 'PREDISPATCH,REGION_PRICES': nsw, 'PREDISPATCH,REGION_SOLUTION': nsw };
  const streamed = await scanMmsZipStream(zip, want, 64); // 64-byte chunks split lines mid-way
  assert.deepEqual(streamed, scanMms(csv, want));
});
