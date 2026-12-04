import { MESSAGES } from '../constants/messages.es.js';
import { httpError } from '../http/errors.js';
import { readJsonBody, sendJson } from '../http/response.js';
import { getClientIp } from '../http/rate-limit.js';
import { newId, makePasswordHash, verifyPassword } from '../auth/password.js';
import { signToken, sanitizeUser, getAuthUser } from '../auth/jwt.js';
import { buildDefaultPreferences } from '../db/defaults.js';
import { hasUserCvPdf } from '../storage/cv-storage.js';

export async function handleAuthRoutes({ req, res, pathname, repo, config, authLimiter }) {
  if (req.method === 'POST' && pathname === '/api/auth/register') {
    authLimiter.consume(`auth:reg:${getClientIp(req, config)}`);
    const body = await readJsonBody(req, config.maxJsonBodyBytes);
    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');
    const fullName = String(body.fullName || '').trim().slice(0, 120);

    if (
      email.length > 254 ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
      password.length < 6 ||
      password.length > 256
    ) {
      throw httpError.badRequest(MESSAGES.auth.invalidCredentialsInput);
    }

    const plans = await repo.getPlans();
    const freePlan = plans.find((p) => p.id === 'free') || { credits: 5, dailyLimit: 5 };
    const passwordHash = await makePasswordHash(password);

    const user = await repo.createUserWithBootstrap({
      id: newId('usr'),
      email,
      fullName: fullName || email.split('@')[0],
      passwordHash,
      freePlan
    });

    const token = signToken({ userId: user.id, role: user.role }, config.jwtSecret, config.tokenTtlMs);
    sendJson(req, res, 201, { token, user: sanitizeUser(user) }, config);
    return true;
  }

  if (req.method === 'POST' && pathname === '/api/auth/login') {
    authLimiter.consume(`auth:login:${getClientIp(req, config)}`);
    const body = await readJsonBody(req, config.maxJsonBodyBytes);
    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');
    if (!email || email.length > 254 || !password || password.length > 256) {
      throw httpError.unauthorized(MESSAGES.auth.wrongCredentials);
    }

    const user = await repo.findUserByEmail(email);
    if (!user || !(await verifyPassword(password, user.passwordHash))) {
      throw httpError.unauthorized(MESSAGES.auth.wrongCredentials);
    }
    if (user.status !== 'active') {
      throw httpError.forbidden(MESSAGES.auth.accountSuspended);
    }

    const token = signToken({ userId: user.id, role: user.role }, config.jwtSecret, config.tokenTtlMs);
    sendJson(req, res, 200, { token, user: sanitizeUser(user) }, config);
    return true;
  }

  if (req.method === 'GET' && pathname === '/api/auth/me') {
    const user = await getAuthUser(req, repo, config.jwtSecret);
    if (!user) throw httpError.unauthorized();

    const [profileEntry, todayCount] = await Promise.all([
      repo.getProfile(user.id),
      repo.countApplicationsToday(user.id)
    ]);
    const hasPdf = profileEntry
      ? await hasUserCvPdf(config.dataDir, user.id, profileEntry.pdfBase64)
      : false;

    sendJson(req, res, 200, {
      user: sanitizeUser(user),
      profile: profileEntry ? profileEntry.structured : null,
      preferences: profileEntry ? profileEntry.preferences : buildDefaultPreferences(config),
      cvFileName: profileEntry ? profileEntry.fileName : null,
      hasPdf,
      cvRawText: profileEntry ? profileEntry.rawText : '',
      cvUpdatedAt: profileEntry ? profileEntry.updatedAt : null,
      todayCount
    }, config);
    return true;
  }

  return false;
}
