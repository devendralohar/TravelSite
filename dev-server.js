/* Tiny local dev server (no npm packages, no downloads).
 *   node --use-system-ca dev-server.js        then open http://localhost:8888/trains.html
 * - serves the static site
 * - routes /api/trains to netlify/functions/trains.js, reading the key from ".env"
 * "--use-system-ca" makes Node trust the Windows certificate store (needed behind a corporate proxy).
 */
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = __dirname;
const PORT = Number(process.env.PORT) || 8888;

// Load .env (KEY=VALUE lines) without overriding real environment variables.
try {
  for (const line of fs.readFileSync(path.join(ROOT, '.env'), 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (m && !line.trim().startsWith('#') && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/, '');
  }
} catch { /* no .env: the page will show demo data */ }

const { handler } = require('./netlify/functions/trains.js');

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml', '.xml': 'application/xml', '.txt': 'text/plain; charset=utf-8', '.json': 'application/json',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon',
};
// Never serve secrets or server code.
const BLOCKED = /^(\.|netlify[\\/]|dev-server\.js$|netlify\.toml$)/i;

http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');

  if (url.pathname === '/api/trains') {
    const r = await handler({ httpMethod: req.method, queryStringParameters: Object.fromEntries(url.searchParams) });
    res.writeHead(r.statusCode, r.headers); return res.end(r.body);
  }

  let rel = decodeURIComponent(url.pathname).replace(/^\/+/, '') || 'index.html';
  const file = path.resolve(ROOT, rel);
  if (!file.startsWith(ROOT + path.sep) || BLOCKED.test(path.relative(ROOT, file))) { res.writeHead(404); return res.end('Not found'); }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404, { 'Content-Type': 'text/plain' }); return res.end('Not found'); }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream' });
    res.end(data);
  });
}).listen(PORT, () => {
  console.log(`Local site:  http://localhost:${PORT}/        Train tools: http://localhost:${PORT}/trains.html`);
  console.log(process.env.TRAIN_API_KEY ? 'API key loaded from .env' : 'No TRAIN_API_KEY found: train tools will show DEMO data');
});
