// Runs the site on this computer: npm run dev
import { createServer } from 'node:http';
import { existsSync, readFileSync } from 'node:fs';
import { scryptSync } from 'node:crypto';
import { dirname, extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(fileURLToPath(import.meta.url)), pub = join(root, 'public'), PASSWORD = 'vishal2027';
process.env.LOCAL_DATA = join(root, '.local-data');
process.env.APP_PASSWORD = 'local:' + scryptSync(PASSWORD, 'local', 32).toString('hex');
process.env.SESSION_SECRET = 'only-for-this-computer';
const { GET } = await import('./api/app.js');
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml', '.jpg': 'image/jpeg', '.webmanifest': 'application/manifest+json' };

const server = createServer(async (req, res) => {
  try {
    const path = decodeURIComponent(req.url.split('?')[0]);
    if (path === '/api/app') {
      const parts = []; for await (const p of req) parts.push(p);
      const r = await GET(new Request('http://localhost' + req.url, { method: req.method, headers: req.headers, body: parts.length ? Buffer.concat(parts) : undefined }));
      res.writeHead(r.status, Object.fromEntries(r.headers)); return res.end(await r.text());
    }
    const f = normalize(join(pub, path === '/' ? 'index.html' : path));
    if (!f.startsWith(pub + sep) || !existsSync(f) || !extname(f)) { res.writeHead(404); return res.end('Not found'); }
    res.writeHead(200, { 'content-type': types[extname(f)] || 'text/plain', 'cache-control': 'no-store' }); res.end(readFileSync(f));
  } catch (e) { console.error(e.message); if (!res.headersSent) res.writeHead(500); res.end('Something went wrong'); }
});
let port = +process.env.PORT || 3000;
server.on('error', e => { if (e.code === 'EADDRINUSE' && port < 3020) server.listen(++port, '127.0.0.1'); else { console.error(e.message); process.exit(1); } });
server.on('listening', () => console.log(`\n  Vishal 2027 is running\n\n  Open:      http://localhost:${port}\n  No password needed on this computer.\n\n  Press Ctrl+C to stop.\n`));
server.listen(port, '127.0.0.1');
