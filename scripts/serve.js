/** A minimal static file server for development. Run with "npm start". */
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const DEFAULT_PORT = 4173;
const ROOT = fileURLToPath(new URL('..', import.meta.url));
const CONTENT_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
};

function resolvePath(url) {
  const { pathname } = new URL(url, 'http://localhost');
  const relativePath = normalize(decodeURIComponent(pathname));
  const filePath = join(ROOT, relativePath.endsWith(sep) ? join(relativePath, 'index.html') : relativePath);
  return filePath.startsWith(ROOT) ? filePath : null;
}

async function handleRequest(request, response) {
  try {
    const filePath = resolvePath(request.url);
    const content = await readFile(filePath);
    const contentType = CONTENT_TYPES[extname(filePath)] ?? 'application/octet-stream';
    response.writeHead(200, { 'Content-Type': contentType, 'Cache-Control': 'no-store' });
    response.end(content);
  } catch {
    response.writeHead(404, { 'Content-Type': 'text/plain' });
    response.end('Not found');
  }
}

const port = Number(process.env.PORT) || DEFAULT_PORT;
// Only this computer may connect: the server is for development and has no protection against strangers.
createServer(handleRequest).listen(port, '127.0.0.1', () => {
  console.log(`gitree is running at http://localhost:${port}`);
});
