import { MESSAGES } from '../constants/messages.es.js';
import { AppError, httpError } from './errors.js';

export function resolveCorsOrigin(req, config) {
  const origin = String(req?.headers?.origin || '');
  if (!origin) return config.corsOrigins[0] || '*';
  if (config.corsOrigins.includes('*') || config.corsOrigins.includes(origin)) {
    return origin;
  }
  if (origin.startsWith('chrome-extension://')) {
    const extId = origin.slice('chrome-extension://'.length).split('/')[0];
    if (!config.allowedExtensionIds?.length && !config.isProd) {
      return origin;
    }
    if (config.allowedExtensionIds?.includes(extId)) {
      return origin;
    }
  }
  return config.corsOrigins[0] || config.appUrl;
}

export function corsHeadersFor(req, config) {
  return {
    'Access-Control-Allow-Origin': resolveCorsOrigin(req, config),
    'Vary': 'Origin',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS'
  };
}

export function securityHeadersFor(config) {
  const headers = {
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()'
  };
  if (config?.isProd) {
    headers['Strict-Transport-Security'] = 'max-age=31536000; includeSubDomains';
  }
  return headers;
}

export function sendJson(req, res, status, data, config, extraHeaders = {}) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    ...securityHeadersFor(config),
    ...corsHeadersFor(req, config),
    ...extraHeaders
  });
  res.end(JSON.stringify(data));
}

export function handleRouteError(req, res, err, config) {
  if (res.headersSent) return;
  if (err instanceof AppError) {
    const extra = err.status === 413 ? { Connection: 'close' } : {};
    return sendJson(req, res, err.status, { error: err.message }, config, extra);
  }
  console.error('[submitt:error]', req.method, req.url, err);
  const msg = config.isProd ? MESSAGES.server.internalError : (err?.message || MESSAGES.server.internalError);
  return sendJson(req, res, 500, { error: msg }, config);
}

export function readJsonBody(req, maxBytes = 8 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    let settled = false;
    const chunks = [];

    const cleanup = () => {
      req.removeListener('data', onData);
      req.removeListener('end', onEnd);
      req.removeListener('error', onError);
      req.removeListener('close', onClose);
    };

    const fail = (err) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(err);
    };

    const onData = (chunk) => {
      if (settled) return;
      size += chunk.length;
      if (size > maxBytes) {
        req.pause();
        fail(httpError.payloadTooLarge());
        return;
      }
      chunks.push(chunk);
    };

    const onEnd = () => {
      if (settled) return;
      settled = true;
      cleanup();
      if (!chunks.length) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(httpError.badRequest(MESSAGES.server.invalidJson));
      }
    };

    const onError = (err) => fail(err);
    const onClose = () => {
      if (!settled) fail(httpError.badRequest(MESSAGES.server.invalidJson));
    };

    req.on('data', onData);
    req.on('end', onEnd);
    req.on('error', onError);
    req.on('close', onClose);
  });
}
