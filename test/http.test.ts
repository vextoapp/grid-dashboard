import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, type RequestListener } from 'node:http';
import type { AddressInfo } from 'node:net';
import { getJson } from '../src/http.ts';

async function serve(handler: RequestListener): Promise<{ url: string; close: () => void }> {
  const server = createServer(handler);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return { url: `http://127.0.0.1:${port}/`, close: () => { server.closeAllConnections(); server.close(); } };
}

test('getJson returns parsed JSON on 200', async () => {
  const s = await serve((_req, res) => res.end('{"ok":1}'));
  try {
    assert.deepEqual(await getJson(s.url), { ok: 1 });
  } finally {
    s.close();
  }
});

test('getJson rejects on 500 without leaking the URL', async () => {
  const s = await serve((_req, res) => {
    res.statusCode = 500;
    res.end('{}');
  });
  try {
    await assert.rejects(getJson(`${s.url}?key=secret`), (e: Error) => e.message === 'HTTP 500');
  } finally {
    s.close();
  }
});

test('getJson times out', async () => {
  const s = await serve(() => {}); // never responds
  try {
    await assert.rejects(getJson(s.url, {}, 100), /Timed out/);
  } finally {
    s.close();
  }
});

test('postJson sends a JSON body with headers and parses the reply', async () => {
  const { postJson } = await import('../src/http.ts');
  let got = '', auth = '', type = '';
  const s = await serve((req, res) => {
    auth = req.headers.authorization ?? '';
    type = req.headers['content-type'] ?? '';
    req.on('data', (c) => (got += c));
    req.on('end', () => res.end('{"id":"abc"}'));
  });
  try {
    assert.deepEqual(await postJson(s.url, { a: 1 }, { authorization: 'Bearer k' }), { id: 'abc' });
    assert.equal(got, '{"a":1}');
    assert.equal(auth, 'Bearer k');
    assert.equal(type, 'application/json');
  } finally {
    s.close();
  }
});

test('getJson rejects with HttpError carrying the status on 429', async () => {
  const { HttpError } = await import('../src/http.ts');
  const s = await serve((_req, res) => {
    res.statusCode = 429;
    res.end('{}');
  });
  try {
    await assert.rejects(getJson(s.url), (e: unknown) => e instanceof HttpError && e.status === 429);
  } finally {
    s.close();
  }
});

test('getBuffer returns raw bytes', async () => {
  const { getBuffer } = await import('../src/http.ts');
  const s = await serve((_req, res) => res.end(Buffer.from([1, 2, 3])));
  try {
    assert.deepEqual([...(await getBuffer(s.url))], [1, 2, 3]);
  } finally {
    s.close();
  }
});

test('getBuffer aborts a body larger than the size cap', async () => {
  const { getBuffer } = await import('../src/http.ts');
  const s = await serve((_req, res) => {
    res.write(Buffer.alloc(8));
    res.end(Buffer.alloc(8)); // 16 bytes in two chunks, no content-length
  });
  try {
    await assert.rejects(getBuffer(s.url, {}, 60_000, 10), /Response too large/);
    assert.equal((await getBuffer(s.url, {}, 60_000, 16)).length, 16);
  } finally {
    s.close();
  }
});

test('getBuffer refuses up front when content-length is over the cap', async () => {
  const { getBuffer } = await import('../src/http.ts');
  const s = await serve((_req, res) => {
    res.setHeader('content-length', '1000');
    res.end(Buffer.alloc(1000));
  });
  try {
    await assert.rejects(getBuffer(s.url, {}, 60_000, 100), /Response too large/);
  } finally {
    s.close();
  }
});
