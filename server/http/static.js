import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { MESSAGES, MIME_TYPES } from '../constants/messages.es.js';

function isWithinBaseDir(baseDir, candidatePath) {
  const rel = path.relative(baseDir, candidatePath);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

const CLEAN_HTML_ALIASES = {
  '/cuenta': '/account.html'
};

function resolveMount(reqPath, mounts) {
  for (const mount of mounts) {
    if (mount.prefix === '/') {
      const mapped = CLEAN_HTML_ALIASES[reqPath] || (reqPath === '/' ? '/index.html' : reqPath);
      return {
        baseDir: mount.dir,
        fullPath: path.resolve(mount.dir, `.${mapped}`),
        allowCleanHtml: !path.extname(mapped) && mapped !== '/'
      };
    }
    if (reqPath.startsWith(mount.prefix)) {
      const rel = reqPath.slice(mount.prefix.length);
      return { baseDir: mount.dir, fullPath: path.resolve(mount.dir, rel), allowCleanHtml: false };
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

  let resolvedPath = target.fullPath;
  let stat;
  try {
    stat = await fsp.stat(resolvedPath);
  } catch {
    if (target.allowCleanHtml) {
      const htmlCandidate = `${resolvedPath}.html`;
      if (isWithinBaseDir(target.baseDir, htmlCandidate)) {
        try {
          stat = await fsp.stat(htmlCandidate);
          resolvedPath = htmlCandidate;
        } catch {
          stat = null;
        }
      }
    }
    if (!stat) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end(MESSAGES.server.notFoundText);
      return;
    }
  }

  if (stat.isDirectory()) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end(MESSAGES.server.notFoundText);
    return;
  }

  const ext = path.extname(resolvedPath);
  const isCodeOrDoc = ext === '.html' || ext === '.css' || ext === '.js' || ext === '.mjs';
  const isFont = ext === '.woff2' || ext === '.woff';
  const etag = `W/"${stat.size}-${Math.trunc(stat.mtimeMs)}"`;

  if (config?.isProd && req.headers['if-none-match'] === etag) {
    res.writeHead(304, { ETag: etag });
    res.end();
    return;
  }

  const cacheControl = !config?.isProd
    ? 'no-store'
    : (isCodeOrDoc
      ? 'no-cache'
      : (isFont ? 'public, max-age=31536000, immutable' : 'public, max-age=86400'));

  res.writeHead(200, {
    'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
    'Cache-Control': cacheControl,
    ETag: etag
  });

  const stream = fs.createReadStream(resolvedPath);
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
