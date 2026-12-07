// Long-running web server for both hostnames. Listens on 127.0.0.1 only; Cloudflare Tunnel publishes it.
import { createServer } from 'node:http';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { openDb } from './db.ts';
import { loadMeSafe } from './engine/config.ts';
import { route, type Ctx } from './web/routes.ts';
import { privateRoute } from './web/routes-private.ts';
import { setAssetVersion } from './web/html.ts';
import { createHash } from 'node:crypto';

const PORT = Number(process.env.PORT ?? 3001);
const HOST = process.env.HOST ?? '127.0.0.1';
const TYPES: Record<string, string> = { '.css': 'text/css', '.js': 'text/javascript; charset=utf-8', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.png': 'image/png' };

// Static files are small; load them once.
const statics: Ctx['statics'] = new Map();
for (const dir of ['', 'fonts']) {
  for (const f of readdirSync(join('public', dir), { withFileTypes: true })) {
    if (!f.isFile()) continue;
    const ext = f.name.slice(f.name.lastIndexOf('.'));
    if (TYPES[ext]) statics.set(`/public/${dir ? `${dir}/` : ''}${f.name}`, { type: TYPES[ext], body: readFileSync(join('public', dir, f.name)) });
  }
}

// One version for both, so a deploy cache-busts the stylesheet and the script together.
setAssetVersion(createHash('sha1').update(statics.get('/public/app.css')?.body ?? '').update(statics.get('/public/grid.js')?.body ?? '').digest('hex').slice(0, 8));

const db = openDb();
const me = loadMeSafe();

createServer((req, res) => {
  const chunks: Buffer[] = [];
  let size = 0;
  req.on('data', (c: Buffer) => {
    size += c.length;
    if (size > 16_384) req.destroy(); // forms here are tiny
    else chunks.push(c);
  });
  req.on('end', () => {
    try {
      const host = req.headers.host ?? '';
      const url = new URL(req.url ?? '/', 'http://local');
      const out = route(
        { method: req.method ?? 'GET', host, url, headers: req.headers as Record<string, string | undefined>, body: Buffer.concat(chunks).toString('utf8') },
        { db, now: Date.now(), statics, me },
        privateRoute,
      );
      res.writeHead(out.status, out.headers);
      res.end(req.method === 'HEAD' ? undefined : out.body);
    } catch (e) {
      console.error(e);
      res.writeHead(500, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' });
      res.end('Something went wrong. Try again in a minute.');
    }
  });
}).listen(PORT, HOST, () => console.log(`Grid Dashboard on http://${HOST}:${PORT}`));
