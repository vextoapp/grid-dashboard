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

export const getJson = (url: string, headers: Record<string, string> = {}, timeoutMs = 60_000) =>
  request('GET', url, undefined, headers, timeoutMs).then(parseJson);

export const getBuffer = (url: string, headers: Record<string, string> = {}, timeoutMs = 60_000) =>
  request('GET', url, undefined, headers, timeoutMs);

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
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => resolve(Buffer.concat(chunks)));
        res.on('error', reject);
      },
    );
    req.on('timeout', () => req.destroy(new Error(`Timed out after ${timeoutMs / 1000}s`)));
    req.on('error', reject);
    req.end(body);
  });
}
