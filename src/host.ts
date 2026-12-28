import { readdirSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { serveRooms } from './server';

/** The server on the internet: the built page and the rooms in one process. */
const SITE = join(import.meta.dirname, '../site');
const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.xml': 'application/xml; charset=utf-8',
};

// Held in memory, so no request can reach any other file on the disk.
const files = new Map<string, { type: string; plain: Buffer; packed: Buffer }>();
for (const path of readdirSync(SITE, { recursive: true, encoding: 'utf8' })) {
  const type = TYPES[extname(path)];
  if (!type) continue;
  const plain = readFileSync(join(SITE, path));
  files.set(`/${path}`, { type, plain, packed: gzipSync(plain, { level: 9 }) });
}

const web = createServer((req, res) => {
  const path = req.url!.split('?')[0]!;
  const file = files.get(path.endsWith('/') ? `${path}index.html` : path);
  if (!file && files.has(`${path}/index.html`)) return res.writeHead(301, { location: `${path}/` }).end();
  if (!file) return res.writeHead(404).end('Not found');
  const gzip = /\bgzip\b/.test(String(req.headers['accept-encoding']));
  res.writeHead(200, {
    'content-type': file.type,
    // Asset names change with their content, the page itself does not.
    'cache-control': path.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
    vary: 'accept-encoding',
    'x-content-type-options': 'nosniff',
    ...(gzip && { 'content-encoding': 'gzip' }),
  });
  res.end(req.method === 'HEAD' ? undefined : gzip ? file.packed : file.plain);
});

serveRooms(web);
web.on('upgrade', (req, socket) => {
  if (req.url !== '/ws') socket.destroy();
});
web.listen(Number(process.env.PORT ?? 8080), () => console.log('Geo Race is up', web.address()));
// In a container Node would otherwise ignore the request to stop.
process.on('SIGTERM', () => process.exit(0));
