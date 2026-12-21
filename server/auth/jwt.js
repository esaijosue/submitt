import crypto from 'node:crypto';

export function signToken(payload, jwtSecret, tokenTtlMs) {
  const now = Date.now();
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const body = Buffer.from(JSON.stringify({ ...payload, iat: now, exp: now + tokenTtlMs })).toString('base64url');
  const sig = crypto.createHmac('sha256', jwtSecret).update(`${header}.${body}`).digest('base64url');
  return `${header}.${body}.${sig}`;
}

export function verifyToken(token, jwtSecret) {
  try {
    const [header, body, sig] = String(token || '').split('.');
    if (!header || !body || !sig) return null;
    const expected = crypto.createHmac('sha256', jwtSecret).update(`${header}.${body}`).digest('base64url');
    const sigBuf = Buffer.from(sig);
    const expBuf = Buffer.from(expected);
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
      return null;
    }
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    if (!payload.exp || Date.now() > payload.exp) return null;
    return payload;
  } catch {
    return null;
  }
}

export function timingSafeEqualHex(aHex, bHex) {
  const a = Buffer.from(String(aHex || ''), 'utf8');
  const b = Buffer.from(String(bHex || ''), 'utf8');
  return a.length > 0 && a.length === b.length && crypto.timingSafeEqual(a, b);
}

function passwordFingerprint(passwordHash) {
  return crypto.createHash('sha256').update(String(passwordHash || '')).digest('hex').slice(0, 16);
}

export function signPasswordResetToken(user, jwtSecret, ttlMs = 24 * 60 * 60 * 1000) {
  return signToken(
    {
      resetUserId: user.id,
      purpose: 'password_reset',
      pwdSig: passwordFingerprint(user.passwordHash)
    },
    jwtSecret,
    ttlMs
  );
}

export function verifyPasswordResetToken(token, user, jwtSecret) {
  const payload = verifyToken(token, jwtSecret);
  if (!payload || payload.purpose !== 'password_reset' || !user || payload.resetUserId !== user.id) {
    return false;
  }
  return timingSafeEqualHex(payload.pwdSig, passwordFingerprint(user.passwordHash));
}

export function signEmailVerifyToken(user, jwtSecret, ttlMs = 24 * 60 * 60 * 1000) {
  return signToken(
    {
      verifyUserId: user.id,
      email: user.email,
      purpose: 'email_verify'
    },
    jwtSecret,
    ttlMs
  );
}

export function verifyEmailVerifyToken(token, user, jwtSecret) {
  const payload = verifyToken(token, jwtSecret);
  if (!payload || payload.purpose !== 'email_verify' || !user || payload.verifyUserId !== user.id) {
    return false;
  }
  return String(payload.email || '').toLowerCase() === String(user.email || '').toLowerCase();
}

export function sanitizeUser(user) {
  return {
    id: user.id,
    email: user.email,
    fullName: user.fullName,
    role: user.role,
    planId: user.planId,
    creditsBalance: user.creditsBalance,
    dailyLimit: user.dailyLimit,
    creditsExpiresAt: user.creditsExpiresAt || null,
    marketingOptIn: user.marketingOptIn !== false,
    marketingBounced: Boolean(user.marketingBounced),
    referralCode: user.referralCode || '',
    referredBy: user.referredBy || '',
    emailVerified: user.emailVerified !== false,
    status: user.status,
    createdAt: user.createdAt
  };
}

export function sanitizeAdminUser(user) {
  return {
    ...sanitizeUser(user),
    authMethod: user.googleSub ? 'google' : 'email',
    signupSource: user.signupSource || '',
    signupLandingPath: user.signupLandingPath || '',
    signupReferrer: user.signupReferrer || '',
    signupNetwork: user.signupNetwork || '',
    hasProfile: Boolean(user.hasProfile),
    cvFileName: user.cvFileName || '',
    profilePhone: user.profilePhone || '',
    appsCount: Number(user.appsCount || 0),
    lastAppliedAt: user.lastAppliedAt || null
  };
}

export function hashNetworkTag(rawIp, secret) {
  const cleanIp = String(rawIp || '').trim();
  if (!cleanIp || cleanIp === 'unknown') return '';
  return crypto.createHmac('sha256', String(secret || 'submitt-net')).update(cleanIp).digest('hex').slice(0, 8);
}

export async function getAuthUser(req, repo, jwtSecret) {
  const authHeader = req.headers.authorization || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  const payload = verifyToken(token, jwtSecret);
  if (!payload?.userId) return null;
  const user = await repo.findUserById(payload.userId);
  return user && user.status === 'active' ? user : null;
}
