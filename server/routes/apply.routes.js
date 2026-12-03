import crypto from 'node:crypto';
import { ALLOWED_APPLICATION_STATUSES, MESSAGES } from '../constants/messages.es.js';
import { httpError } from '../http/errors.js';
import { readJsonBody, sendJson } from '../http/response.js';
import { newId } from '../auth/password.js';
import { getAuthUser } from '../auth/jwt.js';
import { prepareApplicationWithGateway } from '../llm-gateway.js';

const inFlightPrepares = new Map();

export function buildPrepareCacheKey({ userId, jobUrl, fields, extraInstruction, profileUpdatedAt, preferences }) {
  const fieldSignature = (fields || []).map((f) => `${f.id || ''}:${f.label || ''}`);
  return crypto
    .createHash('sha256')
    .update(JSON.stringify({
      userId,
      jobUrl,
      fields: fieldSignature,
      extraInstruction: extraInstruction || '',
      profileUpdatedAt: profileUpdatedAt || '',
      preferences: preferences || {}
    }))
    .digest('hex');
}

function sanitizeUsage(rawUsage) {
  const src = rawUsage && typeof rawUsage === 'object' ? rawUsage : {};
  const toSafeNonNegInt = (v) => {
    const n = Number(v);
    return Number.isFinite(n) && n >= 0 ? Math.min(1_000_000, Math.round(n)) : 0;
  };
  const cost = Number(src.costUsd);
  return {
    provider: typeof src.provider === 'string' ? src.provider.slice(0, 40) : '',
    model: typeof src.model === 'string' ? src.model.slice(0, 80) : '',
    inputTokens: toSafeNonNegInt(src.inputTokens),
    outputTokens: toSafeNonNegInt(src.outputTokens),
    costUsd: Number.isFinite(cost) && cost >= 0 ? Math.min(10, Number(cost.toFixed(6))) : 0
  };
}

export async function handleApplyRoutes({ req, res, pathname, repo, config }) {
  if (req.method === 'POST' && pathname === '/api/apply/prepare') {
    const user = await getAuthUser(req, repo, config.jwtSecret);
    if (!user) throw httpError.unauthorized();

    const profileEntry = await repo.getProfile(user.id);
    if (!profileEntry?.structured) {
      throw httpError.badRequest(MESSAGES.apply.uploadCvFirst);
    }

    const body = await readJsonBody(req, config.maxJsonBodyBytes);
    const job = body.job && typeof body.job === 'object' ? body.job : {};
    const fields = Array.isArray(body.fields) ? body.fields : [];
    const jobUrl = String(job.url || '').split('#')[0].trim();

    if (jobUrl) {
      const alreadyApplied = await repo.findAppliedByUrl(user.id, jobUrl);
      if (alreadyApplied) {
        sendJson(req, res, 200, {
          alreadyApplied: true,
          result: { matchScore: alreadyApplied.matchScore, missingRequirements: [], answers: [] },
          creditsBalance: user.creditsBalance
        }, config);
        return true;
      }
    }

    const cacheKey = buildPrepareCacheKey({
      userId: user.id,
      jobUrl,
      fields,
      extraInstruction: body.extraInstruction,
      profileUpdatedAt: profileEntry.updatedAt,
      preferences: profileEntry.preferences
    });

    const cached = await repo.getPrepareCache(cacheKey);
    if (cached) {
      sendJson(req, res, 200, {
        cached: true,
        result: cached,
        creditsBalance: user.creditsBalance
      }, config);
      return true;
    }

    if (inFlightPrepares.has(cacheKey)) {
      const sharedPayload = await inFlightPrepares.get(cacheKey);
      sendJson(req, res, 200, { ...sharedPayload, cached: true }, config);
      return true;
    }

    const workPromise = (async () => {
      const [todayCount, settings] = await Promise.all([
        repo.countApplicationsToday(user.id),
        repo.getSettings()
      ]);

      if (todayCount >= user.dailyLimit) {
        throw httpError.rateLimited(MESSAGES.apply.dailyLimitReached(user.dailyLimit));
      }

      const incomingReservationId = body.reservationId ? String(body.reservationId).trim() : '';
      const reuseExistingCredit = incomingReservationId
        ? await repo.hasActiveReservation(incomingReservationId, user.id, jobUrl)
        : false;

      const nextBalance = reuseExistingCredit
        ? user.creditsBalance
        : await repo.deductOneCredit(user.id);
      if (nextBalance === null) {
        throw httpError.paymentRequired();
      }

      const urlHash = jobUrl ? crypto.createHash('sha256').update(jobUrl).digest('hex') : '';
      const cachedJobSpec = urlHash ? await repo.getJobSpecCache(urlHash) : null;

      try {
        const { result, jobSpec, usage } = await prepareApplicationWithGateway({
          profile: profileEntry.structured,
          prefs: profileEntry.preferences,
          job,
          cachedJobSpec,
          fields,
          extraInstruction: body.extraInstruction,
          llmConfig: settings.llm,
          runtimeConfig: config
        });

        const reservationId = reuseExistingCredit
          ? incomingReservationId
          : (await repo.createCreditReservation({
            id: newId('rsv'),
            userId: user.id,
            jobUrl
          })).id;

        if (urlHash && !cachedJobSpec && jobSpec) {
          await repo.setJobSpecCache(urlHash, jobSpec);
        }

        await repo.setPrepareCache(cacheKey, result);
        return {
          result,
          usage,
          reservationId,
          creditsBalance: nextBalance,
          todayCount
        };
      } catch (err) {
        if (!reuseExistingCredit) {
          await repo.adjustUserCredits(user.id, 1);
        }
        throw err;
      }
    })();

    inFlightPrepares.set(cacheKey, workPromise);
    try {
      const payload = await workPromise;
      sendJson(req, res, 200, payload, config);
      return true;
    } finally {
      inFlightPrepares.delete(cacheKey);
    }
  }

  if (req.method === 'POST' && pathname === '/api/apply/log') {
    const user = await getAuthUser(req, repo, config.jwtSecret);
    if (!user) throw httpError.unauthorized();

    const body = await readJsonBody(req, config.maxJsonBodyBytes);
    const status = String(body.status || 'applied');
    if (!ALLOWED_APPLICATION_STATUSES.includes(status)) {
      throw httpError.badRequest(MESSAGES.apply.invalidStatus);
    }

    const rawScore = Number(body.matchScore ?? 0);
    const matchScore = Number.isFinite(rawScore) ? Math.max(0, Math.min(100, Math.round(rawScore))) : 0;

    const appRecord = await repo.createApplication({
      id: newId('app'),
      userId: user.id,
      portal: String(body.portal || 'computrabajo').slice(0, 40),
      jobUrl: String(body.jobUrl || '').split('#')[0].slice(0, 600),
      jobTitle: String(body.jobTitle || MESSAGES.apply.untitledJob).slice(0, 200),
      companyName: String(body.companyName || '').slice(0, 160),
      matchScore,
      answers: Array.isArray(body.answers) ? body.answers.slice(0, 80) : [],
      status,
      usage: sanitizeUsage(body.usage),
      appliedAt: new Date().toISOString()
    });

    if (status === 'applied' && body.reservationId) {
      await repo.consumeCreditReservation(String(body.reservationId), user.id);
    }

    const freshUser = await repo.findUserById(user.id);
    sendJson(req, res, 201, {
      application: appRecord,
      creditsBalance: freshUser?.creditsBalance ?? user.creditsBalance
    }, config);
    return true;
  }

  if (req.method === 'POST' && pathname === '/api/apply/refund') {
    const user = await getAuthUser(req, repo, config.jwtSecret);
    if (!user) throw httpError.unauthorized();

    const body = await readJsonBody(req, config.maxJsonBodyBytes);
    const reservationId = String(body.reservationId || '').trim();
    const out = await repo.refundCreditReservation(reservationId, user.id);

    if (out.error === 'not_found') {
      throw httpError.notFound(MESSAGES.apply.refundNotFound);
    }
    if (out.error === 'already_processed') {
      throw httpError.conflict(MESSAGES.apply.refundAlreadyProcessed);
    }

    if (body.portal && body.issue) {
      await repo.addTelemetryAlert({
        id: newId('alrt'),
        portal: String(body.portal).slice(0, 60),
        issue: String(body.issue).slice(0, 120),
        url: String(body.jobUrl || '').slice(0, 500),
        createdAt: new Date().toISOString()
      });
    }

    sendJson(req, res, 200, { ok: true, refunded: 1, creditsBalance: out.creditsBalance }, config);
    return true;
  }

  if (req.method === 'GET' && pathname === '/api/applications') {
    const user = await getAuthUser(req, repo, config.jwtSecret);
    if (!user) throw httpError.unauthorized();
    sendJson(req, res, 200, { applications: await repo.listApplications(user.id) }, config);
    return true;
  }

  if (req.method === 'PATCH' && pathname.startsWith('/api/applications/')) {
    const user = await getAuthUser(req, repo, config.jwtSecret);
    if (!user) throw httpError.unauthorized();

    const id = pathname.split('/').pop();
    const body = await readJsonBody(req, config.maxJsonBodyBytes);
    const status = String(body.status || '');
    if (!ALLOWED_APPLICATION_STATUSES.includes(status)) {
      throw httpError.badRequest(MESSAGES.apply.invalidStatus);
    }

    const updated = await repo.updateApplicationStatus(id, user.id, status);
    if (!updated) throw httpError.notFound(MESSAGES.apply.applicationNotFound);

    sendJson(req, res, 200, { application: updated }, config);
    return true;
  }

  return false;
}
