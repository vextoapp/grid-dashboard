// GET/POST over HTTP(S) with node:http/https (not fetch(), which costs ~50 MB more memory).
// Error messages never include the URL, because API keys travel in the query string.
import http from 'node:http';
import https from 'node:https';

// A non-2xx reply. `status` lets callers back off on 429.
export class HttpError extends Error {
  status: number;
  constructor(status: number) {
    super(`HTTP ${status}`);
    this.status = status;
  }
}

// The largest body kept in memory (AEMO's pre-dispatch zip is about 12 MB); a bigger one aborts the request.
const MAX_BYTES = 32 * 1024 * 1024;

export const getJson = (url: string, headers: Record<string, string> = {}, timeoutMs = 60_000) =>
  request('GET', url, undefined, headers, timeoutMs).then(parseJson);

export const getBuffer = (url: string, headers: Record<string, string> = {}, timeoutMs = 60_000, maxBytes = MAX_BYTES) =>
  request('GET', url, undefined, headers, timeoutMs, maxBytes);

export const getText = (url: string, headers: Record<string, string> = {}, timeoutMs = 60_000) =>
  request('GET', url, undefined, headers, timeoutMs).then((b) => b.toString('utf8'));

function parseJson(b: Buffer): unknown {
  try {
    return JSON.parse(b.toString('utf8'));
  } catch {
    throw new Error('Invalid JSON');
  }
}

export const postJson = (url: string, body: unknown, headers: Record<string, string> = {}, timeoutMs = 60_000) =>
  request('POST', url, JSON.stringify(body), { 'content-type': 'application/json', ...headers }, timeoutMs).then(parseJson);

function request(
  method: 'GET' | 'POST',
  url: string,
  body: string | undefined,
  headers: Record<string, string>,
  timeoutMs: number,
  maxBytes = MAX_BYTES,
): Promise<Buffer> {
  const client = url.startsWith('https:') ? https : http;
  return new Promise((resolve, reject) => {
    const req = client.request(
      url,
      { method, agent: false, timeout: timeoutMs, headers: { 'user-agent': 'GridDashboard/1.0 (+https://grid.wattsweekly.com)', ...headers } },
      (res) => {
        const status = res.statusCode ?? 0;
        if (status < 200 || status >= 300) {
          res.resume();
          return reject(new HttpError(status));
        }
        // Reject first: once the body is in, destroying the request may still let 'end' fire.
        const tooLarge = () => {
          reject(new Error('Response too large'));
          req.destroy();
        };
        if (Number(res.headers['content-length'] ?? 0) > maxBytes) return tooLarge();
        const chunks: Buffer[] = [];
        let size = 0;
        res.on('data', (c: Buffer) => {
          size += c.length;
          if (size > maxBytes) return tooLarge();
          chunks.push(c);
        });
        res.on('end', () => resolve(Buffer.concat(chunks)));
        res.on('error', reject);
      },
    );
    req.on('timeout', () => req.destroy(new Error(`Timed out after ${timeoutMs / 1000}s`)));
    req.on('error', reject);
    req.end(body);
  });
}
