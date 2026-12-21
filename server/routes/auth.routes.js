import crypto from 'node:crypto';
import { MESSAGES } from '../constants/messages.es.js';
import { httpError } from '../http/errors.js';
import { readJsonBody, sendJson } from '../http/response.js';
import { getClientIp } from '../http/rate-limit.js';
import { newId, makePasswordHash, verifyPassword } from '../auth/password.js';
import { canonicalizeEmail, isDisposableEmail } from '../auth/email-guard.js';
import {
  signToken,
  verifyToken,
  sanitizeUser,
  getAuthUser,
  hashNetworkTag,
  timingSafeEqualHex,
  signPasswordResetToken,
  verifyPasswordResetToken,
  signEmailVerifyToken,
  verifyEmailVerifyToken
} from '../auth/jwt.js';
import { isEmailConfigured } from '../email/mailer.js';
import { resolveEmailPublicOrigin } from '../marketing/origin.js';
import {
  buildGoogleAuthUrl,
  exchangeGoogleCode,
  parseCookies,
  signOAuthState,
  verifyOAuthState
} from '../auth/google-oauth.js';
import { buildDefaultPreferences, normalizeGrowthCode } from '../db/defaults.js';
import { hasUserCvPdf } from '../storage/cv-storage.js';
import { sendTransactionalEmail } from '../marketing/engine.js';

function redirectLocation(res, location, extraHeaders = {}) {
  res.writeHead(302, { Location: location, 'Cache-Control': 'no-store', ...extraHeaders });
  res.end();
}

function normalizeAttributionPayload(raw = {}) {
  return {
    signupSource: String(raw?.source || raw?.utmSource || '').trim().toLowerCase().replace(/[^a-z0-9._:-]/g, '').slice(0, 60),
    signupLandingPath: String(raw?.landingPath || '').trim().slice(0, 120),
    signupReferrer: String(raw?.referrer || '').trim().slice(0, 200)
  };
}

export async function handleAuthRoutes({ req, res, pathname, repo, config, authLimiter, registerDailyLimiter }) {
  if (req.method === 'GET' && pathname === '/api/auth/providers') {
    sendJson(req, res, 200, {
      googleEnabled: Boolean(config.google?.clientId && config.google?.clientSecret),
      gaMeasurementId: config.gaMeasurementId || ''
    }, config);
    return true;
  }

  if (req.method === 'GET' && pathname === '/api/auth/google/start') {
    authLimiter.consume(`auth:google:${getClientIp(req, config)}`);
    const reqUrl = new URL(req.url || '/', 'http://localhost');
    const extAuth = reqUrl.searchParams.get('ext_auth') === '1';
    const refCode = normalizeGrowthCode(reqUrl.searchParams.get('ref') || '');
    const attr = normalizeAttributionPayload({
      source: reqUrl.searchParams.get('src') || '',
      landingPath: reqUrl.searchParams.get('land') || '',
      referrer: reqUrl.searchParams.get('ref_host') || ''
    });

    if (!config.google?.clientId || !config.google?.clientSecret) {
      redirectLocation(res, `/login?auth_error=google_not_configured${extAuth ? '&ext_auth=1' : ''}`);
      return true;
    }

    const nonce = crypto.randomBytes(16).toString('hex');
    const state = signOAuthState({
      nonce,
      extAuth,
      ref: refCode,
      src: attr.signupSource,
      land: attr.signupLandingPath,
      refHost: attr.signupReferrer
    }, config.jwtSecret);
    const redirectUri = `${config.appUrl}/api/auth/google/callback`;
    const isSecure = config.appUrl.startsWith('https://');
    const cookie = `submitt_oauth_nonce=${encodeURIComponent(nonce)}; HttpOnly; SameSite=Lax; Path=/api/auth/google/callback; Max-Age=600${isSecure ? '; Secure' : ''}`;

    redirectLocation(res, buildGoogleAuthUrl({
      clientId: config.google.clientId,
      redirectUri,
      state
    }), { 'Set-Cookie': cookie });
    return true;
  }

  if (req.method === 'GET' && pathname === '/api/auth/google/callback') {
    authLimiter.consume(`auth:google:${getClientIp(req, config)}`);
    const clearCookie = 'submitt_oauth_nonce=; HttpOnly; SameSite=Lax; Path=/api/auth/google/callback; Max-Age=0';
    const reqUrl = new URL(req.url || '/', 'http://localhost');
    const code = reqUrl.searchParams.get('code') || '';
    const stateParam = reqUrl.searchParams.get('state') || '';
    const oauthErr = reqUrl.searchParams.get('error') || '';

    const parsedState = verifyOAuthState(stateParam, config.jwtSecret);
    const extQuery = parsedState?.extAuth ? '&ext_auth=1' : '';
    const cookies = parseCookies(req.headers.cookie || '');
    const cookieNonceHex = Buffer.from(String(cookies.submitt_oauth_nonce || ''), 'utf8').toString('hex');
    const stateNonceHex = Buffer.from(String(parsedState?.nonce || ''), 'utf8').toString('hex');

    if (
      oauthErr ||
      !code ||
      !parsedState ||
      !cookies.submitt_oauth_nonce ||
      !timingSafeEqualHex(cookieNonceHex, stateNonceHex)
    ) {
      console.error('[Google OAuth] Callback rechazado:', {
        oauthErr: oauthErr || null,
        hasCode: Boolean(code),
        hasValidState: Boolean(parsedState),
        hasCookieNonce: Boolean(cookies.submitt_oauth_nonce),
        nonceMatch: timingSafeEqualHex(cookieNonceHex, stateNonceHex)
      });
      redirectLocation(res, `/login?auth_error=google_failed${extQuery}`, { 'Set-Cookie': clearCookie });
      return true;
    }

    if (!config.google?.clientId || !config.google?.clientSecret) {
      redirectLocation(res, `/login?auth_error=google_not_configured${extQuery}`, { 'Set-Cookie': clearCookie });
      return true;
    }

    try {
      const redirectUri = `${config.appUrl}/api/auth/google/callback`;
      const googleUser = await exchangeGoogleCode({
        code,
        clientId: config.google.clientId,
        clientSecret: config.google.clientSecret,
        redirectUri,
        timeoutMs: config.externalTimeoutMs
      });

      const clientIp = getClientIp(req, config);
      const signupNetwork = hashNetworkTag(clientIp, config.jwtSecret);
      const alreadyExists = typeof repo.findExistingAuthUser === 'function'
        ? await repo.findExistingAuthUser({ email: googleUser.email, googleSub: googleUser.googleSub })
        : false;
      if (!alreadyExists && registerDailyLimiter) {
        try {
          registerDailyLimiter.consume(`auth:reg24h:${clientIp}`);
        } catch {
          redirectLocation(res, `/login?auth_error=register_daily_limit${extQuery}`, { 'Set-Cookie': clearCookie });
          return true;
        }
      }
      if (!alreadyExists && signupNetwork && typeof repo.countRecentSignupsByNetwork === 'function') {
        const sinceIso = new Date(Date.now() - 86_400_000).toISOString();
        const recentNetCount = await repo.countRecentSignupsByNetwork(signupNetwork, sinceIso);
        if (recentNetCount >= config.rateLimits.registerDailyPerIp) {
          redirectLocation(res, `/login?auth_error=register_daily_limit${extQuery}`, { 'Set-Cookie': clearCookie });
          return true;
        }
      }

      const plans = await repo.getPlans();
      const freePlan = plans.find((p) => p.id === 'free') || { credits: 10, dailyLimit: 10 };
      const randomPasswordHash = await makePasswordHash(crypto.randomBytes(32).toString('hex'));

      const user = await repo.findOrCreateGoogleUser({
        id: newId('usr'),
        email: googleUser.email,
        canonicalEmail: canonicalizeEmail(googleUser.email),
        fullName: googleUser.fullName || googleUser.email.split('@')[0],
        passwordHash: randomPasswordHash,
        freePlan,
        googleSub: googleUser.googleSub,
        referredBy: parsedState?.ref || '',
        signupSource: parsedState?.src || '',
        signupLandingPath: parsedState?.land || '',
        signupReferrer: parsedState?.refHost || '',
        signupNetwork: hashNetworkTag(clientIp, config.jwtSecret)
      });

      if (user.status !== 'active') {
        redirectLocation(res, `/login?auth_error=google_suspended${extQuery}`, { 'Set-Cookie': clearCookie });
        return true;
      }

      if (user._isNewUser) {
        void sendTransactionalEmail({ repo, config, kind: 'welcome', user });
      }

      const token = signToken({ userId: user.id, role: user.role }, config.jwtSecret, config.tokenTtlMs);
      redirectLocation(
        res,
        `/login?oauth=google${extQuery}#oauth_token=${encodeURIComponent(token)}`,
        { 'Set-Cookie': clearCookie }
      );
      return true;
    } catch (err) {
      console.error('[Google OAuth] Error en callback:', err?.message || err);
      redirectLocation(res, `/login?auth_error=google_failed${extQuery}`, { 'Set-Cookie': clearCookie });
      return true;
    }
  }

  if (req.method === 'POST' && pathname === '/api/auth/register') {
    const clientIp = getClientIp(req, config);
    authLimiter.consume(`auth:reg:${clientIp}`);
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
    if (isDisposableEmail(email)) {
      throw httpError.badRequest(MESSAGES.auth.disposableEmailBlocked);
    }
    if (registerDailyLimiter) {
      try {
        registerDailyLimiter.consume(`auth:reg24h:${clientIp}`);
      } catch {
        throw httpError.rateLimited(MESSAGES.auth.registerDailyLimit);
      }
    }
    const signupNetwork = hashNetworkTag(clientIp, config.jwtSecret);
    if (signupNetwork && typeof repo.countRecentSignupsByNetwork === 'function') {
      const sinceIso = new Date(Date.now() - 86_400_000).toISOString();
      const recentNetCount = await repo.countRecentSignupsByNetwork(signupNetwork, sinceIso);
      if (recentNetCount >= config.rateLimits.registerDailyPerIp) {
        throw httpError.rateLimited(MESSAGES.auth.registerDailyLimit);
      }
    }

    const plans = await repo.getPlans();
    const freePlan = plans.find((p) => p.id === 'free') || { credits: 10, dailyLimit: 10 };
    const passwordHash = await makePasswordHash(password);
    const attr = normalizeAttributionPayload(body.attribution || {});
    const requiresEmailVerify = isEmailConfigured(config);

    const user = await repo.createUserWithBootstrap({
      id: newId('usr'),
      email,
      canonicalEmail: canonicalizeEmail(email),
      fullName: fullName || email.split('@')[0],
      passwordHash,
      freePlan,
      referredBy: body.referralCode || '',
      ...attr,
      signupNetwork,
      emailVerified: !requiresEmailVerify
    });

    if (user.emailVerified === false && requiresEmailVerify) {
      const verifyToken = signEmailVerifyToken(user, config.jwtSecret);
      const verifyUrl = `${resolveEmailPublicOrigin(config)}/cuenta?verify_token=${encodeURIComponent(verifyToken)}`;
      void sendTransactionalEmail({ repo, config, kind: 'verify_email', user, verifyUrl });
    } else {
      void sendTransactionalEmail({ repo, config, kind: 'welcome', user });
    }

    const token = signToken({ userId: user.id, role: user.role }, config.jwtSecret, config.tokenTtlMs);
    sendJson(req, res, 201, { token, user: sanitizeUser(user) }, config);
    return true;
  }

  if (req.method === 'POST' && pathname === '/api/auth/verify-email') {
    authLimiter.consume(`auth:verify:${getClientIp(req, config)}`);
    const body = await readJsonBody(req, config.maxJsonBodyBytes);
    const token = String(body.token || '').trim();
    const decoded = verifyToken(token, config.jwtSecret);
    if (!decoded?.verifyUserId || decoded.purpose !== 'email_verify') {
      throw httpError.badRequest(MESSAGES.auth.invalidVerifyToken);
    }
    const target = await repo.findUserById(decoded.verifyUserId);
    if (!target || !verifyEmailVerifyToken(token, target, config.jwtSecret)) {
      throw httpError.badRequest(MESSAGES.auth.invalidVerifyToken);
    }
    const plans = await repo.getPlans();
    const freePlan = plans.find((p) => p.id === 'free') || { credits: 10, dailyLimit: 10 };
    const result = await repo.verifyUserEmail(target.id, freePlan);
    if (!result?.user) {
      throw httpError.badRequest(MESSAGES.auth.invalidVerifyToken);
    }
    if (!result.alreadyVerified) {
      void sendTransactionalEmail({ repo, config, kind: 'welcome', user: result.user });
    }
    sendJson(req, res, 200, {
      ok: true,
      alreadyVerified: result.alreadyVerified,
      creditsGranted: result.creditsGranted,
      user: sanitizeUser(result.user)
    }, config);
    return true;
  }

  if (req.method === 'POST' && pathname === '/api/auth/resend-verification') {
    const user = await getAuthUser(req, repo, config.jwtSecret);
    if (!user) throw httpError.unauthorized();
    authLimiter.consume(`auth:resend-verify:${user.id}:${getClientIp(req, config)}`);
    if (user.emailVerified !== false) {
      sendJson(req, res, 200, { ok: true, alreadyVerified: true }, config);
      return true;
    }
    if (!isEmailConfigured(config)) {
      throw httpError.badRequest(MESSAGES.admin.resetEmailNotConfigured);
    }
    const verifyToken = signEmailVerifyToken(user, config.jwtSecret);
    const verifyUrl = `${resolveEmailPublicOrigin(config)}/cuenta?verify_token=${encodeURIComponent(verifyToken)}`;
    await sendTransactionalEmail({ repo, config, kind: 'verify_email', user, verifyUrl });
    sendJson(req, res, 200, { ok: true, alreadyVerified: false }, config);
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

  if (req.method === 'POST' && pathname === '/api/auth/forgot-password') {
    authLimiter.consume(`auth:forgot:${getClientIp(req, config)}`);
    const body = await readJsonBody(req, config.maxJsonBodyBytes);
    const email = String(body.email || '').trim().toLowerCase();
    if (!email || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw httpError.badRequest(MESSAGES.marketing.invalidEmail);
    }
    const user = await repo.findUserByEmail(email);
    if (user && user.status === 'active' && isEmailConfigured(config)) {
      const resetToken = signPasswordResetToken(user, config.jwtSecret);
      const resetUrl = `${resolveEmailPublicOrigin(config)}/login?reset_token=${encodeURIComponent(resetToken)}`;
      void sendTransactionalEmail({ repo, config, kind: 'password_reset', user, resetUrl });
    }
    sendJson(req, res, 200, { ok: true }, config);
    return true;
  }

  if (req.method === 'POST' && pathname === '/api/auth/reset-password') {
    authLimiter.consume(`auth:reset:${getClientIp(req, config)}`);
    const body = await readJsonBody(req, config.maxJsonBodyBytes);
    const token = String(body.token || '').trim();
    const password = String(body.password || '');
    if (password.length < 6 || password.length > 256) {
      throw httpError.badRequest(MESSAGES.auth.invalidCredentialsInput);
    }
    const decoded = verifyToken(token, config.jwtSecret);
    if (!decoded?.resetUserId || decoded.purpose !== 'password_reset') {
      throw httpError.badRequest(MESSAGES.auth.invalidResetToken);
    }
    const user = await repo.findUserById(decoded.resetUserId);
    if (!user || !verifyPasswordResetToken(token, user, config.jwtSecret)) {
      throw httpError.badRequest(MESSAGES.auth.invalidResetToken);
    }
    const nextHash = await makePasswordHash(password);
    await repo.updateUserPassword(user.id, nextHash);
    sendJson(req, res, 200, { ok: true }, config);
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
