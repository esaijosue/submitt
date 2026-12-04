import { httpError } from './errors.js';

export function createRateLimiter({ maxRequests, windowMs, maxBuckets = 2000 }) {
  const buckets = new Map();

  function pruneExpired(cutoff) {
    for (const [k, timestamps] of buckets.entries()) {
      const fresh = timestamps.filter((ts) => ts > cutoff);
      if (!fresh.length) {
        buckets.delete(k);
      } else {
        buckets.set(k, fresh);
      }
    }
  }

  return {
    consume(key) {
      const now = Date.now();
      const cutoff = now - windowMs;
      const prev = buckets.get(key) || [];
      const recent = prev.filter((ts) => ts > cutoff);

      if (recent.length >= maxRequests) {
        buckets.set(key, recent);
        throw httpError.rateLimited();
      }

      recent.push(now);
      buckets.set(key, recent);

      if (buckets.size > maxBuckets) {
        pruneExpired(cutoff);
      }
      if (buckets.size > maxBuckets) {
        const oldestKey = buckets.keys().next().value;
        buckets.delete(oldestKey);
      }
    }
  };
}

export function getClientIp(req, config) {
  if (config?.trustProxy) {
    const cfIp = String(req.headers['cf-connecting-ip'] || '').trim();
    if (cfIp) return cfIp;
    const fwd = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
    if (fwd) return fwd;
  }
  return req.socket?.remoteAddress || 'unknown';
}
