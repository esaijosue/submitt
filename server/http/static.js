import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { MESSAGES, MIME_TYPES } from '../constants/messages.es.js';

function isWithinBaseDir(baseDir, candidatePath) {
  const rel = path.relative(baseDir, candidatePath);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

function resolveMount(reqPath, mounts) {
  for (const mount of mounts) {
    if (mount.prefix === '/') {
      const cleanPath = reqPath === '/' ? '/index.html' : reqPath;
      return { baseDir: mount.dir, fullPath: path.resolve(mount.dir, `.${cleanPath}`) };
    }
    if (reqPath.startsWith(mount.prefix)) {
      const rel = reqPath.slice(mount.prefix.length);
      return { baseDir: mount.dir, fullPath: path.resolve(mount.dir, rel) };
    }
  }
  return null;
}

export async function serveStaticAsset(req, res, pathname, mounts, config) {
  let decodedPath;
  try {
    decodedPath = decodeURIComponent(pathname);
  } catch {
    res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end(MESSAGES.server.notFoundText);
    return;
  }

  const target = resolveMount(decodedPath, mounts);
  if (!target || !isWithinBaseDir(target.baseDir, target.fullPath)) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end(MESSAGES.server.notFoundText);
    return;
  }

  let stat;
  try {
    stat = await fsp.stat(target.fullPath);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end(MESSAGES.server.notFoundText);
    return;
  }

  if (stat.isDirectory()) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end(MESSAGES.server.notFoundText);
    return;
  }

  const ext = path.extname(target.fullPath);
  const isCodeOrDoc = ext === '.html' || ext === '.css' || ext === '.js' || ext === '.mjs';
  const etag = `W/"${stat.size}-${Math.trunc(stat.mtimeMs)}"`;

  if (config?.isProd && req.headers['if-none-match'] === etag) {
    res.writeHead(304, { ETag: etag });
    res.end();
    return;
  }

  const cacheControl = !config?.isProd
    ? 'no-store'
    : (isCodeOrDoc ? 'no-cache' : 'public, max-age=86400');

  res.writeHead(200, {
    'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
    'Cache-Control': cacheControl,
    ETag: etag
  });

  const stream = fs.createReadStream(target.fullPath);
  res.on('close', () => {
    if (!stream.destroyed) stream.destroy();
  });
  stream.on('error', () => {
    if (!res.headersSent) {
      res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
    }
    res.end();
  });
  stream.pipe(res);
}
