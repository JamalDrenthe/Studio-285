// Local playback and recording use a stable, loopback-only browser origin.
// Only expose files present in the compiled application, never the source tree.
import { createServer } from 'node:http';
import { readFileSync, readdirSync } from 'node:fs';
import { join, extname } from 'node:path';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../dist/', import.meta.url));
const port = 5285;
const host = '127.0.0.1';
const url = 'http://' + host + ':' + port + '/';
const types = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css',
  '.js': 'text/javascript',
  '.wasm': 'application/wasm',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.md': 'text/plain; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
};
const files = new Map();
function read(dir = '') {
  for (const entry of readdirSync(join(root, dir), { withFileTypes: true })) {
    const path = dir + '/' + entry.name;
    if (entry.isDirectory() && ['/assets', '/assets/aistudio', '/worklets'].includes(path)) read(path);
    const type = types[extname(path)];
    if (type && entry.isFile()) files.set(path, { type, body: readFileSync(join(root, path)) });
  }
}
read();
if (!files.has('/index.html') || !files.has('/worklets/vocal.js')) throw Error('Incomplete Studio build');
files.set('/', files.get('/index.html'));
const server = createServer((req, res) => {
  const file = files.get(req.url.split('?')[0]);
  if (req.headers.host !== host + ':' + port || !file || !['HEAD', 'GET'].includes(req.method)) {
    res.writeHead(404).end();
    return;
  }
  res.writeHead(200, {
    'Content-Type': file.type,
    'Content-Length': file.body.length,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
  });
  res.end(req.method === 'HEAD' ? undefined : file.body);
});
function ready() {
  console.log('Studio 285  ' + url);
  if (process.platform === 'win32' && process.argv.includes('--open'))
    execFile('cmd.exe', ['/d', '/c', 'start', url], (err) => {
      if (err) console.log('Open ' + url + ' in Chrome of Edge.');
    });
}
server.on('error', async (err) => {
  if (err.code === 'EADDRINUSE') {
    const page = await fetch(url, { signal: AbortSignal.timeout(2000), redirect: 'error' })
      .then((r) => r.text()).catch(() => '');
    if (page === files.get('/').body.toString()) return ready();
    console.error('Poort 5285 is in gebruik. Sluit de vorige server en start Studio opnieuw.');
  } else console.error(err.message);
  process.exitCode = 1;
});
server.listen(port, host, ready);
