import crypto from 'node:crypto';
import { timingSafeEqualHex } from './jwt.js';

const OAUTH_STATE_TTL_MS = 10 * 60 * 1000;

export function parseCookies(cookieHeader = '') {
  const out = {};
  for (const part of String(cookieHeader || '').split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (!key) continue;
    try {
      out[key] = decodeURIComponent(val);
    } catch {
      out[key] = val;
    }
  }
  return out;
}

export function signOAuthState(payload, secret) {
  const encoded = Buffer.from(JSON.stringify({ ...payload, ts: Date.now() })).toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifyOAuthState(stateToken, secret) {
  if (!stateToken || !String(stateToken).includes('.')) return null;
  const [encoded, sig] = String(stateToken).split('.');
  if (!encoded || !sig) return null;
  const expected = crypto.createHmac('sha256', secret).update(encoded).digest('base64url');
  const sigHex = Buffer.from(sig, 'utf8').toString('hex');
  const expHex = Buffer.from(expected, 'utf8').toString('hex');
  if (!timingSafeEqualHex(sigHex, expHex)) return null;
  try {
    const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
    if (!payload || !payload.nonce || !Number.isFinite(payload.ts)) return null;
    if (Date.now() - payload.ts > OAUTH_STATE_TTL_MS) return null;
    return payload;
  } catch {
    return null;
  }
}

export function buildGoogleAuthUrl({ clientId, redirectUri, state }) {
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: 'openid email profile',
    state,
    prompt: 'select_account'
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
}

export async function exchangeGoogleCode({ code, clientId, clientSecret, redirectUri, timeoutMs = 15_000 }) {
  const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code,
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: redirectUri,
      grant_type: 'authorization_code'
    }).toString(),
    signal: AbortSignal.timeout(timeoutMs)
  });

  const tokenData = await tokenRes.json().catch(() => ({}));
  if (!tokenRes.ok || !tokenData.access_token) {
    throw new Error(tokenData.error_description || tokenData.error || 'google_token_error');
  }

  const profileRes = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
    headers: { Authorization: `Bearer ${tokenData.access_token}` },
    signal: AbortSignal.timeout(timeoutMs)
  });
  const profile = await profileRes.json().catch(() => ({}));
  if (!profileRes.ok || !profile.sub || !profile.email || !profile.email_verified) {
    throw new Error('google_unverified_profile');
  }

  return {
    googleSub: String(profile.sub),
    email: String(profile.email).trim().toLowerCase(),
    fullName: String(profile.name || '').trim().slice(0, 120)
  };
}
