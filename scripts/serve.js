'use strict';

const { createReadStream } = require('node:fs');
const { stat } = require('node:fs/promises');
const { createServer } = require('node:http');
const { extname, resolve, sep } = require('node:path');

const root = resolve(__dirname, '../docs');
const appRoutes = new Set(['/overview', '/workbench', '/reports', '/settings', '/ablation', '/statistics', '/not-found']);
const contentTypes = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.ico': 'image/x-icon',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json',
  '.mp3': 'audio/mpeg',
  '.mp4': 'video/mp4',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ttf': 'font/ttf',
  '.webmanifest': 'application/manifest+json',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2'
};

function createStaticServer() {
  return createServer(async (request, response) => {
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      response.writeHead(405, { Allow: 'GET, HEAD' }).end();
      return;
    }

    let pathname;
    try {
      pathname = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
    } catch {
      response.writeHead(400).end();
      return;
    }

    const relative = pathname === '/' || appRoutes.has(pathname) ? 'index.html' : '.' + pathname;
    const file = resolve(root, relative);
    if (!file.startsWith(root + sep)) {
      response.writeHead(404).end();
      return;
    }

    const info = await stat(file).catch(() => null);
    if (!info?.isFile()) {
      response.writeHead(404).end();
      return;
    }

    response.writeHead(200, {
      'Content-Length': info.size,
      'Content-Type': contentTypes[extname(file)] || 'application/octet-stream',
      'Cache-Control': 'no-cache'
    });
    if (request.method === 'HEAD') {
      response.end();
      return;
    }

    const stream = createReadStream(file);
    stream.on('error', error => response.destroy(error));
    response.on('close', () => stream.destroy());
    stream.pipe(response);
  });
}

if (require.main === module) {
  const port = Number(process.env.CUEREPORT_PORT ?? 3004);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    console.error('CUEREPORT_PORT must be an integer from 0 to 65535.');
    process.exit(1);
  }

  const server = createStaticServer();
  const host = '127.0.0.1';
  server.on('error', error => {
    console.error('CueReport could not start:', error.message);
    process.exitCode = 1;
  });
  server.listen(port, host, () => console.log('CueReport: http://' + host + ':' + server.address().port + '/workbench'));
}

module.exports = { createStaticServer };
