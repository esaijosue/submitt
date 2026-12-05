import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { MESSAGES, MIME_TYPES } from '../constants/messages.es.js';
import { securityHeadersFor } from './response.js';

function isWithinBaseDir(baseDir, candidatePath) {
  const rel = path.relative(baseDir, candidatePath);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

const CLEAN_HTML_ALIASES = {
  '/cuenta': '/account.html',
  '/blog/': '/blog.html'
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

async function sendHtmlStatusPage(res, status, htmlFileName, mounts, config, fallbackText) {
  const webMount = mounts.find((m) => m.prefix === '/');
  if (webMount) {
    const candidate = path.resolve(webMount.dir, htmlFileName);
    if (isWithinBaseDir(webMount.dir, candidate)) {
      try {
        const html = await fsp.readFile(candidate, 'utf8');
        res.writeHead(status, {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'no-store',
          ...securityHeadersFor(config)
        });
        res.end(html);
        return true;
      } catch {
        // Fallback to plain text if error template is missing
      }
    }
  }
  res.writeHead(status, {
    'Content-Type': 'text/plain; charset=utf-8',
    'Cache-Control': 'no-store',
    ...securityHeadersFor(config)
  });
  res.end(fallbackText);
  return false;
}

export async function serveErrorHtml(res, status, mounts, config) {
  return sendHtmlStatusPage(
    res,
    status >= 500 ? status : 500,
    '500.html',
    mounts,
    config,
    MESSAGES.server.internalError
  );
}

export async function serveStaticAsset(req, res, pathname, mounts, config) {
  let decodedPath;
  try {
    decodedPath = decodeURIComponent(pathname);
  } catch {
    res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8', ...securityHeadersFor(config) });
    res.end(MESSAGES.server.notFoundText);
    return;
  }

  const target = resolveMount(decodedPath, mounts);
  if (!target || !isWithinBaseDir(target.baseDir, target.fullPath)) {
    if ((req.method === 'GET' || req.method === 'HEAD') && !path.extname(decodedPath)) {
      await sendHtmlStatusPage(res, 404, '404.html', mounts, config, MESSAGES.server.notFoundText);
      return;
    }
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8', ...securityHeadersFor(config) });
    res.end(MESSAGES.server.notFoundText);
    return;
  }

  let resolvedPath = target.fullPath;
  let stat = await fsp.stat(resolvedPath).catch(() => null);

  if (decodedPath.startsWith('/public/blog/')) {
    const ext = path.extname(resolvedPath);
    const stem = ext ? resolvedPath.slice(0, -ext.length) : resolvedPath;
    let newestStat = stat && stat.isFile() ? stat : null;
    let newestPath = newestStat ? resolvedPath : null;
    for (const candidateExt of ['.webp', '.png', '.jpg', '.jpeg', '.svg']) {
      const altPath = `${stem}${candidateExt}`;
      if (!isWithinBaseDir(target.baseDir, altPath)) continue;
      const altStat = await fsp.stat(altPath).catch(() => null);
      if (altStat && altStat.isFile() && (!newestStat || altStat.mtimeMs > newestStat.mtimeMs)) {
        newestStat = altStat;
        newestPath = altPath;
      }
    }
    if (newestStat && newestPath) {
      stat = newestStat;
      resolvedPath = newestPath;
    }
  }

  if ((!stat || stat.isDirectory()) && target.allowCleanHtml) {
    const htmlCandidate = `${resolvedPath}.html`;
    if (isWithinBaseDir(target.baseDir, htmlCandidate)) {
      const htmlStat = await fsp.stat(htmlCandidate).catch(() => null);
      if (htmlStat && htmlStat.isFile()) {
        stat = htmlStat;
        resolvedPath = htmlCandidate;
      }
    }
  }

  if (!stat || stat.isDirectory()) {
    if ((req.method === 'GET' || req.method === 'HEAD') && !path.extname(decodedPath)) {
      await sendHtmlStatusPage(res, 404, '404.html', mounts, config, MESSAGES.server.notFoundText);
      return;
    }
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8', ...securityHeadersFor(config) });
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
    ETag: etag,
    ...securityHeadersFor(config)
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
