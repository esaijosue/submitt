import crypto from 'node:crypto';
import { timingSafeEqualHex } from '../auth/jwt.js';

export const TRANSPARENT_GIF_BUFFER = Buffer.from(
  'R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7',
  'base64'
);

function signPayload(payloadObj, secret) {
  const encoded = Buffer.from(JSON.stringify(payloadObj), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

function verifyPayload(token, secret) {
  try {
    const [encoded, sig] = String(token || '').split('.');
    if (!encoded || !sig) return null;
    const expected = crypto.createHmac('sha256', secret).update(encoded).digest('base64url');
    const a = Buffer.from(sig, 'utf8').toString('hex');
    const b = Buffer.from(expected, 'utf8').toString('hex');
    if (!timingSafeEqualHex(a, b)) return null;
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
    if (!parsed || typeof parsed !== 'object') return null;
    return parsed;
  } catch {
    return null;
  }
}

export function createOpenTrackingUrl({ baseUrl, logId, secret }) {
  const token = signPayload({ k: 'o', l: logId }, secret);
  return `${baseUrl}/api/marketing/t/o?t=${encodeURIComponent(token)}`;
}

export function createClickTrackingUrl({ baseUrl, logId, targetUrl, secret }) {
  let parsed;
  try {
    parsed = new URL(targetUrl);
  } catch {
    return targetUrl;
  }
  if (!['http:', 'https:'].includes(parsed.protocol)) {
    return targetUrl;
  }
  const token = signPayload({ k: 'c', l: logId, u: parsed.href }, secret);
  return `${baseUrl}/api/marketing/t/c?t=${encodeURIComponent(token)}`;
}

export function verifyTrackingToken(token, expectedKind, secret) {
  const payload = verifyPayload(token, secret);
  if (!payload || payload.k !== expectedKind || typeof payload.l !== 'string' || !payload.l) {
    return null;
  }
  if (expectedKind === 'c') {
    if (typeof payload.u !== 'string') return null;
    try {
      const parsed = new URL(payload.u);
      if (!['http:', 'https:'].includes(parsed.protocol)) return null;
      return { logId: payload.l, url: parsed.href };
    } catch {
      return null;
    }
  }
  return { logId: payload.l };
}
