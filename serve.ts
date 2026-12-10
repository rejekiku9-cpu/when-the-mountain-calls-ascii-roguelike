// serve.ts is a tiny static server for game/ (Node 22, standard library only).
// Run `node serve.ts` to serve game/ on http://localhost:8080 so an entry can
// be played locally without a build step.
//
// It sends the MIME types a browser game needs, refuses any path outside
// game/, and otherwise does nothing clever: this is a development convenience,
// not a web server for the internet.

import { createReadStream, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

// root is the absolute path to the game/ folder beside this file, resolved from
// import.meta.url so it works from any working directory.
const root = resolve(fileURLToPath(new URL('./game', import.meta.url)));
// args are the CLI arguments after the script name; --port overrides the default port.
const args = process.argv.slice(2);
const portIndex = args.indexOf('--port');
const requested = portIndex === -1 ? 8080 : Number(args[portIndex + 1]);
// port must be a valid TCP port (1..65535); anything else falls back to 8080.
const port = Number.isInteger(requested) && requested > 0 && requested < 65536 ? requested : 8080;

// MIME maps file extensions to the MIME types a browser game needs to serve
// correctly (JavaScript modules, stylesheets, images, fonts, audio, and so on).
const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
  '.bin': 'application/octet-stream',
  '.wasm': 'application/wasm',
  '.wav': 'audio/wav',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.txt': 'text/plain; charset=utf-8',
};

// createServer handles one request per call: decode the URL, resolve the file
// inside game/, enforce the directory boundary, then stream the file back.
createServer((request, response) => {
  // Parse the request URL against a dummy origin; only the pathname matters.
  const url = new URL(request.url ?? '/', 'http://localhost');
  let pathname: string;
  try {
    pathname = decodeURIComponent(url.pathname);
  } catch {
    response.writeHead(400).end('bad request');
    return;
  }
  // A trailing slash means a directory request: serve its index.html.
  if (pathname.endsWith('/')) pathname += 'index.html';
  // Resolve the requested path inside root, normalizing away '..' segments.
  const file = resolve(join(root, normalize(pathname)));
  // Reject anything outside root itself or its children: file must equal root
  // or start with root + separator (a directory traversal attempt is forbidden).
  if (file !== root && !file.startsWith(root + sep)) {
    response.writeHead(403).end('forbidden');
    return;
  }
  // statSync confirms the target is a regular file; anything else (missing,
  // directory, permission error) is a 404.
  let size: number;
  try {
    const stats = statSync(file);
    if (!stats.isFile()) throw new Error('not a file');
    size = stats.size;
  } catch {
    response.writeHead(404).end('not found');
    return;
  }
  // Respond 200 with the right content type (falling back to octet-stream), the
  // exact content length, and cache-control: no-store so browsers never cache.
  response.writeHead(200, {
    'content-type': MIME[extname(file).toLowerCase()] ?? 'application/octet-stream',
    'content-length': size,
    'cache-control': 'no-store',
  });
  // Stream the file contents to the response.
  createReadStream(file).pipe(response);
}).listen(port, '127.0.0.1', () => {
  console.log(`game/ is on http://localhost:${port}`);
});
