import { ALLOWED_LLM_PROVIDERS, ALLOWED_USER_STATUSES, MESSAGES } from '../constants/messages.es.js';
import { httpError } from '../http/errors.js';
import { readJsonBody, sendJson } from '../http/response.js';
import { getAuthUser, sanitizeAdminUser, sanitizeUser, signPasswordResetToken } from '../auth/jwt.js';
import { deleteUserCvPdf } from '../storage/cv-storage.js';
import { resolveEmailPublicOrigin } from '../marketing/origin.js';
import { sendTransactionalEmail } from '../marketing/engine.js';

const REVIEW_ERRORS = {
  invalid_action: () => httpError.badRequest(MESSAGES.billing.invalidReviewAction),
  not_found: () => httpError.notFound(MESSAGES.billing.paymentNotFound),
  already_approved: () => httpError.badRequest(MESSAGES.billing.paymentAlreadyApproved),
  already_refunded: () => httpError.badRequest(MESSAGES.billing.paymentAlreadyRefunded)
};

function isAllowedExternalUrl(rawUrl, isProd) {
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return false;
  }
  if (!['http:', 'https:'].includes(parsed.protocol)) return false;
  if (!isProd) return true;
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '0.0.0.0' ||
    host === '::1' ||
    host === '::' ||
    host.startsWith('::ffff:127.') ||
    host.startsWith('::ffff:10.') ||
    host.startsWith('::ffff:192.168.') ||
    host.startsWith('::ffff:169.254.') ||
    host.startsWith('169.254.') ||
    host.startsWith('10.') ||
    host.startsWith('192.168.') ||
    /^172\.(1[6-9]|2\d|3[0-1])\./.test(host) ||
    /^::ffff:172\.(1[6-9]|2\d|3[0-1])\./.test(host)
  ) {
    return false;
  }
  return true;
}

function validateSelectorsObject(selectors) {
  if (!selectors || typeof selectors !== 'object' || Array.isArray(selectors)) {
    return null;
  }
  const clean = {};
  for (const [k, v] of Object.entries(selectors)) {
    if (typeof v === 'string') {
      clean[k] = v.slice(0, 600);
    } else if (Array.isArray(v) && v.every((item) => typeof item === 'string')) {
      clean[k] = v.map((item) => item.slice(0, 120)).slice(0, 30);
    } else {
      return null;
    }
  }
  return clean;
}

const ADMIN_OVERVIEW_CACHE_TTL_MS = 20_000;
const overviewCacheByRepo = new WeakMap();

export function invalidateAdminOverviewCache(repo) {
  overviewCacheByRepo.delete(repo);
}

export async function handleAdminRoutes({ req, res, pathname, repo, config, realtime }) {
  if (!pathname.startsWith('/api/admin/')) return false;

  const admin = await getAuthUser(req, repo, config.jwtSecret);
  if (!admin) {
    throw httpError.unauthorized();
  }
  if (admin.role !== 'admin') {
    throw httpError.forbidden();
  }

  if (req.method === 'GET' && pathname === '/api/admin/overview') {
    const now = Date.now();
    const cached = overviewCacheByRepo.get(repo);
    let overview;
    if (cached && cached.expiresAt > now) {
      overview = cached.data;
    } else {
      overview = await repo.getAdminOverview();
      overviewCacheByRepo.set(repo, { data: overview, expiresAt: now + ADMIN_OVERVIEW_CACHE_TTL_MS });
    }
    sendJson(req, res, 200, {
      ...overview,
      users: overview.users.map(sanitizeAdminUser)
    }, config);
    return true;
  }

  if (req.method === 'GET' && /^\/api\/admin\/users\/[^/]+$/.test(pathname)) {
    const userId = decodeURIComponent(pathname.split('/')[4] || '');
    const detail = await repo.getAdminUserDetail(userId);
    if (!detail) throw httpError.notFound(MESSAGES.admin.userNotFound);
    sendJson(req, res, 200, {
      ...detail,
      user: sanitizeAdminUser(detail.user)
    }, config);
    return true;
  }

  if (req.method === 'POST' && /^\/api\/admin\/users\/[^/]+\/status$/.test(pathname)) {
    const userId = decodeURIComponent(pathname.split('/')[4] || '');
    const body = await readJsonBody(req, config.maxJsonBodyBytes);
    const status = String(body.status || '').trim();
    if (!ALLOWED_USER_STATUSES.includes(status)) {
      throw httpError.badRequest(MESSAGES.admin.invalidUserStatus);
    }
    const target = await repo.findUserById(userId);
    if (!target) throw httpError.notFound(MESSAGES.admin.userNotFound);
    if (target.role === 'admin' || target.id === admin.id) {
      throw httpError.badRequest(MESSAGES.admin.cannotDeleteAdmin);
    }
    const updated = await repo.setUserStatus(userId, status);
    invalidateAdminOverviewCache(repo);
    sendJson(req, res, 200, { user: sanitizeAdminUser(updated) }, config);
    return true;
  }

  if (req.method === 'POST' && /^\/api\/admin\/users\/[^/]+\/credits$/.test(pathname)) {
    const userId = pathname.split('/')[4];
    const body = await readJsonBody(req, config.maxJsonBodyBytes);
    const delta = Number(body.delta ?? 0);
    if (!Number.isInteger(delta) || delta < -100_000 || delta > 100_000) {
      throw httpError.badRequest(MESSAGES.admin.invalidDelta);
    }

    let status;
    if (body.status !== undefined) {
      status = String(body.status);
      if (!ALLOWED_USER_STATUSES.includes(status)) {
        throw httpError.badRequest(MESSAGES.admin.invalidUserStatus);
      }
    }

    const updated = await repo.adjustUserCredits(userId, delta, {
      planId: body.planId ? String(body.planId).slice(0, 40) : undefined,
      status
    });
    if (!updated) throw httpError.notFound(MESSAGES.admin.userNotFound);

    invalidateAdminOverviewCache(repo);
    realtime?.emitSync?.(userId, 'profile');
    sendJson(req, res, 200, { user: sanitizeUser(updated) }, config);
    return true;
  }

  if (req.method === 'POST' && /^\/api\/admin\/users\/[^/]+\/plan$/.test(pathname)) {
    const userId = decodeURIComponent(pathname.split('/')[4] || '');
    const body = await readJsonBody(req, config.maxJsonBodyBytes);
    const planId = String(body.planId || '').trim().slice(0, 40);
    if (!planId) throw httpError.badRequest(MESSAGES.billing.invalidPlan);

    const updated = await repo.assignUserPlan(userId, planId);
    if (updated?.error === 'invalid_plan') throw httpError.badRequest(MESSAGES.billing.invalidPlan);
    if (!updated) throw httpError.notFound(MESSAGES.admin.userNotFound);

    invalidateAdminOverviewCache(repo);
    realtime?.emitSync?.(userId, 'profile');
    sendJson(req, res, 200, { user: sanitizeUser(updated) }, config);
    return true;
  }

  if (req.method === 'POST' && /^\/api\/admin\/users\/[^/]+\/password-reset$/.test(pathname)) {
    const userId = decodeURIComponent(pathname.split('/')[4] || '');
    const user = await repo.findUserById(userId);
    if (!user) throw httpError.notFound(MESSAGES.admin.userNotFound);

    const resetToken = signPasswordResetToken(user, config.jwtSecret);
    const publicBase = resolveEmailPublicOrigin(config);
    const resetUrl = `${publicBase}/login?reset_token=${encodeURIComponent(resetToken)}`;
    const txRes = await sendTransactionalEmail({
      repo,
      config,
      kind: 'password_reset',
      user,
      resetUrl
    });

    if (txRes.error) {
      throw httpError.badGateway(txRes.error);
    }

    invalidateAdminOverviewCache(repo);
    sendJson(
      req,
      res,
      200,
      {
        ok: true,
        email: user.email,
        sent: Boolean(txRes.sent),
        skipped: txRes.skipped || null,
        resetUrl: txRes.sent ? null : resetUrl
      },
      config
    );
    return true;
  }

  if (req.method === 'DELETE' && /^\/api\/admin\/users\/[^/]+$/.test(pathname)) {
    const userId = decodeURIComponent(pathname.split('/')[4] || '');
    if (!userId || userId === admin.id) {
      throw httpError.badRequest(MESSAGES.admin.cannotDeleteAdmin);
    }
    const target = await repo.findUserById(userId);
    if (!target) throw httpError.notFound(MESSAGES.admin.userNotFound);
    if (target.role === 'admin') {
      throw httpError.badRequest(MESSAGES.admin.cannotDeleteAdmin);
    }

    await repo.deleteUser(userId);
    await deleteUserCvPdf(config.dataDir, userId).catch(() => {});
    invalidateAdminOverviewCache(repo);
    sendJson(req, res, 200, { ok: true, deletedUserId: userId }, config);
    return true;
  }

  if (req.method === 'DELETE' && /^\/api\/admin\/applications\/[^/]+$/.test(pathname)) {
    const appId = decodeURIComponent(pathname.split('/')[4] || '');
    const ok = await repo.deleteApplicationById(appId);
    if (!ok) throw httpError.notFound(MESSAGES.admin.applicationNotFound);
    invalidateAdminOverviewCache(repo);
    sendJson(req, res, 200, { ok: true, deletedApplicationId: appId }, config);
    return true;
  }

  if (req.method === 'DELETE' && /^\/api\/admin\/payments\/[^/]+$/.test(pathname)) {
    const payId = decodeURIComponent(pathname.split('/')[4] || '');
    const out = await repo.deletePaymentById(payId);
    if (out?.error === 'not_found') throw httpError.notFound(MESSAGES.billing.paymentNotFound);
    if (out?.error === 'already_approved') throw httpError.badRequest(MESSAGES.admin.approvedPaymentDeleteBlocked);
    invalidateAdminOverviewCache(repo);
    sendJson(req, res, 200, { ok: true, deletedPaymentId: payId }, config);
    return true;
  }

  if (req.method === 'DELETE' && /^\/api\/admin\/leads\/[^/]+$/.test(pathname)) {
    const leadId = decodeURIComponent(pathname.split('/')[4] || '');
    const ok = await repo.deleteCvEvalLead(leadId);
    if (!ok) throw httpError.notFound(MESSAGES.admin.leadNotFound);
    invalidateAdminOverviewCache(repo);
    sendJson(req, res, 200, { ok: true, deletedLeadId: leadId }, config);
    return true;
  }

  if (req.method === 'DELETE' && (pathname === '/api/admin/telemetry' || /^\/api\/admin\/telemetry\/[^/]+$/.test(pathname))) {
    const alertId = pathname === '/api/admin/telemetry' ? '' : decodeURIComponent(pathname.split('/')[4] || '');
    const deletedCount = await repo.deleteTelemetryAlert(alertId);
    invalidateAdminOverviewCache(repo);
    sendJson(req, res, 200, { ok: true, deletedCount }, config);
    return true;
  }

  if (req.method === 'POST' && /^\/api\/admin\/payments\/[^/]+\/review$/.test(pathname)) {
    const paymentId = pathname.split('/')[4];
    const body = await readJsonBody(req, config.maxJsonBodyBytes);
    const action = String(body.action || '');
    const out = await repo.reviewPayment(paymentId, action);
    if (out.error && REVIEW_ERRORS[out.error]) {
      throw REVIEW_ERRORS[out.error]();
    }
    if (action === 'approve' && out.user && out.payment) {
      void sendTransactionalEmail({
        repo,
        config,
        kind: 'payment_approved',
        user: out.user,
        amountLabel: `${out.payment.currency || 'PEN'} ${Number(out.payment.amount || 0).toFixed(2)}`
      });
    }
    invalidateAdminOverviewCache(repo);
    sendJson(req, res, 200, { payment: out.payment }, config);
    return true;
  }

  if (req.method === 'PUT' && pathname === '/api/admin/llm') {
    const body = await readJsonBody(req, config.maxJsonBodyBytes);
    const cur = (await repo.getSettings()).llm;

    const nextProvider = String(body.provider || cur.provider);
    if (!ALLOWED_LLM_PROVIDERS.includes(nextProvider)) {
      throw httpError.badRequest(MESSAGES.admin.invalidProvider);
    }

    const nextBaseUrl = String(body.baseUrl ?? cur.baseUrl ?? '').trim();
    if (nextBaseUrl && !isAllowedExternalUrl(nextBaseUrl, config.isProd)) {
      throw httpError.badRequest(MESSAGES.admin.invalidBaseUrl);
    }

    const maxChars = Number(body.maxInputCharsJob || cur.maxInputCharsJob || 3500);
    const clampedMaxChars = Number.isFinite(maxChars) ? Math.max(500, Math.min(16000, Math.round(maxChars))) : 3500;
    const rawUsdToPen = body.usdToPen !== undefined ? Number(body.usdToPen) : undefined;
    const safeUsdToPen = Number.isFinite(rawUsdToPen) && rawUsdToPen > 1 && rawUsdToPen < 20 ? rawUsdToPen : undefined;

    const settingsOut = await repo.updateSettingsConfig({
      llmPatch: {
        provider: nextProvider,
        model: String(body.model || cur.model).trim().slice(0, 120),
        baseUrl: nextBaseUrl,
        maxInputCharsJob: clampedMaxChars
      },
      usdToPen: safeUsdToPen
    });

    invalidateAdminOverviewCache(repo);
    sendJson(req, res, 200, { llm: settingsOut.llm, usdToPen: settingsOut.usdToPen }, config);
    return true;
  }

  if (req.method === 'PUT' && /^\/api\/admin\/portals\/[^/]+$/.test(pathname)) {
    const portal = pathname.split('/').pop();
    const body = await readJsonBody(req, config.maxJsonBodyBytes);
    const cleanSelectors = body.selectors !== undefined ? validateSelectorsObject(body.selectors) : undefined;
    if (body.selectors !== undefined && !cleanSelectors) {
      throw httpError.badRequest(MESSAGES.admin.invalidSelectorsPayload);
    }

    const updated = await repo.updatePortalConfig(portal, {
      selectors: cleanSelectors,
      enabled: body.enabled
    });
    if (!updated) throw httpError.notFound(MESSAGES.admin.portalNotFound);

    invalidateAdminOverviewCache(repo);
    sendJson(req, res, 200, { portalConfig: updated }, config);
    return true;
  }

  return false;
}
