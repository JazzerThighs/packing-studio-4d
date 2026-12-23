import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';

const dist = fileURLToPath(new URL('../dist/', import.meta.url));
const mime = {
  '.html': 'text/html',
  '.mjs': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.txt': 'text/plain',
};
export function server(prefix = '/') {
  return createServer(async (req, res) => {
    try {
      const url = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
      if (!url.startsWith(prefix)) throw Error();
      const file = path.resolve(dist, url.slice(prefix.length) || 'index.html');
      if (!file.startsWith(dist) || !Object.hasOwn(mime, path.extname(file))) throw Error();
      const data = await readFile(file);
      res.writeHead(200, {
        'Content-Type': mime[path.extname(file)] + '; charset=utf-8',
        'Cache-Control': 'no-store',
      });
      res.end(data);
    } catch {
      res.writeHead(404);
      res.end('Not found');
    }
  });
}
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const port = Number(process.env.PORT || 4174);
  server().listen(port, '127.0.0.1', () => console.log('Packing Studio 4D at http://127.0.0.1:' + port + '/'));
}
