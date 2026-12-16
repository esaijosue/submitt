import { MESSAGES } from '../constants/messages.es.js';
import { httpError } from '../http/errors.js';
import { getAuthUser, timingSafeEqualHex } from '../auth/jwt.js';
import { getClientIp } from '../http/rate-limit.js';
import { readJsonBody, sendJson } from '../http/response.js';
import { getTransportMode, sanitizeEmailAddress, stripCrlf, verifyEmailTransport } from '../email/mailer.js';
import { LIFECYCLE_SEQUENCES, LIFECYCLE_STATE_ORDER } from '../marketing/sequences.js';
import { resolveEmailPublicOrigin, resolvePreviewOrigin } from '../marketing/origin.js';
import { renderCustomBroadcastEmail, renderLifecycleTemplate } from '../marketing/templates.js';
import { TRANSPARENT_GIF_BUFFER, verifyTrackingToken } from '../marketing/tracking.js';
import {
  buildUnsubscribeUrls,
  evaluateEligibleCandidates,
  getBroadcastRecipientsList,
  runLifecycleAutomationBatch,
  sendBroadcastCampaign,
  sendBroadcastTestEmail,
  sendManualOrTestEmail
} from '../marketing/engine.js';

function hasValidCronSecret(req, config) {
  const secret = config?.marketing?.cronSecret;
  if (!secret) return false;
  const authHeader = String(req.headers.authorization || '');
  const expected = `Bearer ${secret}`;
  return timingSafeEqualHex(
    Buffer.from(authHeader, 'utf8').toString('hex'),
    Buffer.from(expected, 'utf8').toString('hex')
  );
}

function readRawBodyLimited(req, maxBytes = 16_384) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        req.pause();
        reject(httpError.payloadTooLarge());
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

async function requireAdmin(req, repo, config) {
  const user = await getAuthUser(req, repo, config.jwtSecret);
  if (!user) {
    throw httpError.unauthorized();
  }
  if (user.role !== 'admin') {
    throw httpError.forbidden();
  }
  return user;
}

export async function handleMarketingRoutes({ req, res, pathname, repo, config, authLimiter, telemetryLimiter }) {
  // 1. Tracking open pixel (público, token HMAC firmado)
  if (req.method === 'GET' && pathname === '/api/marketing/t/o') {
    const reqUrl = new URL(req.url || '/', 'http://localhost');
    const token = reqUrl.searchParams.get('t') || '';
    const parsed = verifyTrackingToken(token, 'o', config.jwtSecret);
    if (parsed?.logId) {
      await repo.recordMarketingTrackingEvent(parsed.logId, 'open').catch(() => {});
    }
    res.writeHead(200, {
      'Content-Type': 'image/gif',
      'Content-Length': TRANSPARENT_GIF_BUFFER.length,
      'Cache-Control': 'no-store, no-cache, must-revalidate, private'
    });
    res.end(TRANSPARENT_GIF_BUFFER);
    return true;
  }

  // 2. Tracking click redirect (público, solo URLs firmadas con HMAC)
  if (req.method === 'GET' && pathname === '/api/marketing/t/c') {
    const reqUrl = new URL(req.url || '/', 'http://localhost');
    const token = reqUrl.searchParams.get('t') || '';
    const parsed = verifyTrackingToken(token, 'c', config.jwtSecret);
    if (!parsed) {
      throw httpError.badRequest(MESSAGES.marketing.invalidTrackingToken);
    }
    await repo.recordMarketingTrackingEvent(parsed.logId, 'click').catch(() => {});
    res.writeHead(302, {
      Location: parsed.url,
      'Cache-Control': 'no-store'
    });
    res.end();
    return true;
  }

  // 3. Baja / re-suscripción pública (RFC 8058 One-Click + web)
  if (pathname === '/api/marketing/unsubscribe') {
    const ip = getClientIp(req, config);
    if (req.method === 'GET') {
      telemetryLimiter?.consume(`mkt:unsub-get:${ip}`);
      const reqUrl = new URL(req.url || '/', 'http://localhost');
      const token = reqUrl.searchParams.get('token') || '';
      if (!token || token === 'preview-token') {
        throw httpError.notFound(MESSAGES.marketing.tokenNotFound);
      }
      const found = await repo.findUserByUnsubscribeToken(token);
      if (!found) throw httpError.notFound(MESSAGES.marketing.tokenNotFound);
      sendJson(req, res, 200, {
        ok: true,
        subscribed: found.marketingOptIn,
        email: found.email
      }, config);
      return true;
    }

    if (req.method === 'POST') {
      authLimiter?.consume(`mkt:unsub-post:${ip}`);
      const reqUrl = new URL(req.url || '/', 'http://localhost');
      const queryToken = reqUrl.searchParams.get('token') || '';
      const contentType = String(req.headers['content-type'] || '').toLowerCase();
      let bodyToken = '';
      let action = 'unsubscribe';

      if (contentType.includes('application/json')) {
        const json = await readJsonBody(req, 16_384);
        bodyToken = typeof json.token === 'string' ? json.token : '';
        if (json.action === 'resubscribe') action = 'resubscribe';
      } else {
        const raw = await readRawBodyLimited(req, 16_384);
        const params = new URLSearchParams(raw);
        bodyToken = params.get('token') || '';
        if (params.get('action') === 'resubscribe') action = 'resubscribe';
      }

      const token = queryToken || bodyToken;
      if (!token || token === 'preview-token') {
        throw httpError.notFound(MESSAGES.marketing.tokenNotFound);
      }

      const optIn = action === 'resubscribe';
      const result = await repo.setUserUnsubscribeByToken(token, optIn);
      if (!result.found) throw httpError.notFound(MESSAGES.marketing.tokenNotFound);

      sendJson(req, res, 200, {
        ok: true,
        subscribed: result.subscribed,
        email: result.email
      }, config);
      return true;
    }
  }

  // 4. Cron endpoint (GET: solo CRON_SECRET; POST: CRON_SECRET o Admin)
  if (pathname === '/api/marketing/cron' && (req.method === 'GET' || req.method === 'POST')) {
    const ip = getClientIp(req, config);
    authLimiter?.consume(`mkt:cron:${ip}`);

    let authorized = hasValidCronSecret(req, config);
    if (!authorized && req.method === 'POST') {
      const admin = await getAuthUser(req, repo, config.jwtSecret);
      authorized = Boolean(admin && admin.role === 'admin');
    }
    if (!authorized) {
      throw httpError.unauthorized(MESSAGES.marketing.cronUnauthorized);
    }

    const result = await runLifecycleAutomationBatch({
      repo,
      config,
      dryRun: false,
      respectAutomationToggle: true,
      triggeredBy: 'cron'
    });
    sendJson(req, res, 200, result, config);
    return true;
  }

  // 5. Endpoints Admin CRM (/api/admin/marketing/*)
  if (!pathname.startsWith('/api/admin/marketing')) return false;
  const admin = await requireAdmin(req, repo, config);

  if (req.method === 'GET' && pathname === '/api/admin/marketing/overview') {
    const [evaluation, engagement30d, campaigns, logs] = await Promise.all([
      evaluateEligibleCandidates({ repo, config, targetState: 'ALL' }),
      repo.getMarketingEngagementStats(30),
      repo.listEmailCampaigns(20),
      repo.listMarketingLogs({ limit: 80 })
    ]);

    const sequences = LIFECYCLE_STATE_ORDER.map((key) => LIFECYCLE_SEQUENCES[key]);

    sendJson(req, res, 200, {
      transportMode: getTransportMode(config),
      publicOrigin: resolveEmailPublicOrigin(config),
      config: evaluation.mktConfig,
      stateCounts: evaluation.stateCounts,
      sentLast24h: evaluation.sentLast24h,
      unsubscribedCount: evaluation.unsubscribedCount,
      bouncedCount: evaluation.bouncedCount,
      eligibleCount: evaluation.candidates.length,
      totalEligibleBeforeCap: evaluation.totalEligibleBeforeCap,
      eligibleCandidates: evaluation.candidates,
      engagement30d,
      campaigns,
      logs,
      sequences
    }, config);
    return true;
  }

  if (req.method === 'PUT' && pathname === '/api/admin/marketing/config') {
    const body = await readJsonBody(req, config.maxJsonBodyBytes);
    const patch = {};
    if (typeof body.automationEnabled === 'boolean') patch.automationEnabled = body.automationEnabled;
    if (typeof body.welcomeEmailEnabled === 'boolean') patch.welcomeEmailEnabled = body.welcomeEmailEnabled;
    if (typeof body.paymentEmailEnabled === 'boolean') patch.paymentEmailEnabled = body.paymentEmailEnabled;
    if (typeof body.trackingEnabled === 'boolean') patch.trackingEnabled = body.trackingEnabled;

    if (body.cooldownHours !== undefined) {
      const ch = Number(body.cooldownHours);
      if (!Number.isFinite(ch) || ch < 12 || ch > 336) {
        throw httpError.badRequest(MESSAGES.marketing.invalidConfig);
      }
      patch.cooldownHours = Math.trunc(ch);
    }
    if (body.dailySendCap !== undefined) {
      const cap = Number(body.dailySendCap);
      if (!Number.isFinite(cap) || cap < 1 || cap > 5000) {
        throw httpError.badRequest(MESSAGES.marketing.invalidConfig);
      }
      patch.dailySendCap = Math.trunc(cap);
    }
    if (typeof body.senderName === 'string') {
      const cleanName = stripCrlf(body.senderName).trim();
      if (!cleanName) throw httpError.badRequest(MESSAGES.marketing.invalidConfig);
      patch.senderName = cleanName.slice(0, 80);
    }
    if (body.replyToEmail !== undefined) {
      const rawReply = String(body.replyToEmail || '').trim();
      if (rawReply) {
        const cleanReply = sanitizeEmailAddress(rawReply);
        if (!cleanReply) throw httpError.badRequest(MESSAGES.marketing.invalidEmail);
        patch.replyToEmail = cleanReply;
      } else {
        patch.replyToEmail = '';
      }
    }

    const updated = await repo.updateMarketingConfig(patch);
    sendJson(req, res, 200, { ok: true, config: updated }, config);
    return true;
  }

  if (req.method === 'POST' && pathname === '/api/admin/marketing/verify-transport') {
    const result = await verifyEmailTransport(config);
    sendJson(req, res, 200, result, config);
    return true;
  }

  if (req.method === 'POST' && pathname === '/api/admin/marketing/preview') {
    const body = await readJsonBody(req, config.maxJsonBodyBytes);
    const state = String(body.state || '');
    const step = Number(body.step || 1);
    const seq = LIFECYCLE_SEQUENCES[state];
    if (!seq) throw httpError.badRequest(MESSAGES.marketing.invalidState);
    const stepDef = seq.steps.find((s) => s.step === step) || seq.steps[0];
    const baseUrl = resolvePreviewOrigin(req, config);
    const { pageUrl } = buildUnsubscribeUrls('preview-token', baseUrl);

    const sampleByState = {
      REGISTERED_NO_CV: { fullName: 'Ana Pérez', planId: 'free', creditsBalance: 3, dailyLimit: 3 },
      CV_READY_INACTIVE: { fullName: 'Carlos Medina', planId: 'free', creditsBalance: 3, dailyLimit: 3 },
      FREE_EXPLORING: { fullName: 'Lucía Torres', planId: 'free', creditsBalance: 1, dailyLimit: 3 },
      FREE_EXHAUSTED: { fullName: 'Diego Quispe', planId: 'free', creditsBalance: 0, dailyLimit: 3 },
      PAID_ACTIVE: { fullName: 'Karina Flores', planId: 'plus_90', creditsBalance: 42, dailyLimit: 15 },
      PAID_EXPIRING_SOON: { fullName: 'Karina Flores', planId: 'plus_90', creditsBalance: 9, dailyLimit: 15 },
      CHURNED_EXPIRED: { fullName: 'Marco Paredes', planId: 'free', creditsBalance: 3, dailyLimit: 3 }
    };
    const sample = sampleByState[state] || sampleByState.REGISTERED_NO_CV;

    const rendered = renderLifecycleTemplate(stepDef.templateKey, {
      ...sample,
      email: 'candidato@submittcv.com',
      creditsExpiresAt: new Date(Date.now() + 3 * 24 * 60 * 60 * 1000).toISOString(),
      unsubscribeUrl: pageUrl,
      baseUrl,
      config
    });

    sendJson(req, res, 200, {
      ...rendered,
      step: stepDef.step,
      delayDays: stepDef.delayDays,
      angle: stepDef.angle,
      goal: stepDef.goal
    }, config);
    return true;
  }

  if (req.method === 'POST' && pathname === '/api/admin/marketing/dispatch') {
    const body = await readJsonBody(req, config.maxJsonBodyBytes);
    const mode = String(body.mode || '');

    if (mode === 'dry_run' || mode === 'send_batch') {
      const targetState = String(body.targetState || 'ALL');
      if (targetState !== 'ALL' && !LIFECYCLE_SEQUENCES[targetState]) {
        throw httpError.badRequest(MESSAGES.marketing.invalidState);
      }
      const limit =
        typeof body.limit === 'number' && Number.isFinite(body.limit)
          ? Math.max(0, Math.floor(body.limit))
          : undefined;
      const result = await runLifecycleAutomationBatch({
        repo,
        config,
        dryRun: mode === 'dry_run',
        targetState,
        limit,
        respectAutomationToggle: false,
        triggeredBy: admin.email
      });
      sendJson(req, res, 200, result, config);
      return true;
    }

    if (mode === 'send_test' || mode === 'send_single') {
      const recipientEmail = sanitizeEmailAddress(body.recipientEmail);
      const state = String(body.state || '');
      const step = Number(body.step || 1);
      if (!recipientEmail) throw httpError.badRequest(MESSAGES.marketing.invalidEmail);
      const seq = LIFECYCLE_SEQUENCES[state];
      if (!seq) throw httpError.badRequest(MESSAGES.marketing.invalidState);
      if (!Number.isInteger(step) || !seq.steps.some((s) => s.step === step)) {
        throw httpError.badRequest(MESSAGES.marketing.invalidStep);
      }

      const sent = await sendManualOrTestEmail({
        repo,
        config,
        recipientEmail,
        fullName: typeof body.fullName === 'string' ? body.fullName : admin.fullName,
        state,
        step,
        userId: typeof body.userId === 'string' ? body.userId : undefined,
        planId: typeof body.planId === 'string' ? body.planId : 'plus_90',
        creditsBalance: typeof body.creditsBalance === 'number' ? body.creditsBalance : 42,
        dailyLimit: typeof body.dailyLimit === 'number' ? body.dailyLimit : 15,
        isTestOnly: mode === 'send_test'
      });
      sendJson(req, res, 200, { ok: true, ...sent }, config);
      return true;
    }

    throw httpError.badRequest(MESSAGES.marketing.invalidMode);
  }

  if (req.method === 'GET' && pathname === '/api/admin/marketing/recipients') {
    const recipients = await getBroadcastRecipientsList(repo);
    sendJson(req, res, 200, { recipients }, config);
    return true;
  }

  if (req.method === 'POST' && pathname === '/api/admin/marketing/broadcast') {
    const body = await readJsonBody(req, config.maxJsonBodyBytes);
    const mode = String(body.mode || '');
    const previewOrigin = resolvePreviewOrigin(req, config);

    const payload = {
      subject: typeof body.subject === 'string' ? stripCrlf(body.subject) : '',
      preheader: typeof body.preheader === 'string' ? stripCrlf(body.preheader) : '',
      headline: typeof body.headline === 'string' ? body.headline : '',
      bodyText: typeof body.bodyText === 'string' ? body.bodyText : '',
      highlightBox: typeof body.highlightBox === 'string' ? body.highlightBox : '',
      ctaLabel: typeof body.ctaLabel === 'string' ? body.ctaLabel : 'Ir a Submitt',
      ctaPathOrUrl: typeof body.ctaPathOrUrl === 'string' ? body.ctaPathOrUrl : '/',
      psNote: typeof body.psNote === 'string' ? body.psNote : ''
    };

    if (mode === 'preview') {
      const { pageUrl } = buildUnsubscribeUrls('preview-token', previewOrigin);
      const rendered = renderCustomBroadcastEmail({
        ...payload,
        fullName: typeof body.sampleName === 'string' ? body.sampleName : 'Ana Pérez',
        email: 'ana@submittcv.com',
        planId: typeof body.samplePlanId === 'string' ? body.samplePlanId : 'free',
        creditsBalance: 3,
        dailyLimit: 3,
        baseUrl: previewOrigin,
        unsubscribeUrl: pageUrl,
        tracking: null
      });
      sendJson(req, res, 200, rendered, config);
      return true;
    }

    if (!payload.subject.trim() || !payload.bodyText.trim()) {
      throw httpError.badRequest(MESSAGES.marketing.missingFields);
    }

    if (mode === 'send_test') {
      const testEmail = sanitizeEmailAddress(body.testEmail);
      if (!testEmail) throw httpError.badRequest(MESSAGES.marketing.invalidEmail);
      const sent = await sendBroadcastTestEmail({
        repo,
        config,
        recipientEmail: testEmail,
        ...payload
      });
      sendJson(req, res, 200, { ok: true, ...sent }, config);
      return true;
    }

    if (mode === 'send_campaign') {
      if (!Array.isArray(body.recipientIds) || body.recipientIds.length === 0) {
        throw httpError.badRequest(MESSAGES.marketing.noRecipients);
      }
      const recipientIds = body.recipientIds
        .filter((id) => typeof id === 'string' && id.trim())
        .map((id) => id.trim());
      if (!recipientIds.length) {
        throw httpError.badRequest(MESSAGES.marketing.invalidRecipients);
      }

      const result = await sendBroadcastCampaign({
        repo,
        config,
        recipientIds,
        campaignName: typeof body.campaignName === 'string' ? body.campaignName : payload.subject,
        ...payload,
        createdBy: admin.email
      });
      sendJson(req, res, 200, { ok: true, ...result }, config);
      return true;
    }

    throw httpError.badRequest(MESSAGES.marketing.invalidMode);
  }

  if (req.method === 'GET' && pathname === '/api/admin/marketing/logs') {
    const reqUrl = new URL(req.url || '/', 'http://localhost');
    const status = reqUrl.searchParams.get('status') || 'ALL';
    const search = reqUrl.searchParams.get('search') || '';
    const campaignId = reqUrl.searchParams.get('campaignId') || '';
    const limit = Number(reqUrl.searchParams.get('limit') || 100);
    const logs = await repo.listMarketingLogs({ status, search, campaignId, limit });
    sendJson(req, res, 200, { logs }, config);
    return true;
  }

  return false;
}
