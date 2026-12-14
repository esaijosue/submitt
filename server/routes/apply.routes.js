import crypto from 'node:crypto';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { ALLOWED_APPLICATION_STATUSES, MESSAGES } from '../constants/messages.es.js';
import { httpError } from '../http/errors.js';
import { readJsonBody, sendJson } from '../http/response.js';
import { newId } from '../auth/password.js';
import { getAuthUser } from '../auth/jwt.js';
import { agentStepWithGateway, prepareApplicationWithGateway, visionAssistWithGateway } from '../llm-gateway.js';
import { parseIntegerDigitsPreservingDecimals } from '../llm/heuristics.js';

const inFlightPrepares = new Map();

export function normalizeOfferUrl(rawUrl) {
  const raw = String(rawUrl || '').trim();
  if (!raw) return '';
  const hashIdx = raw.indexOf('#');
  if (hashIdx < 0) return raw.slice(0, 600);
  const hashPart = raw.slice(hashIdx + 1);
  if (/^[A-Za-z0-9_-]{8,}$/.test(hashPart) || hashPart.startsWith('/')) {
    return raw.slice(0, 600);
  }
  return raw.slice(0, hashIdx).slice(0, 600);
}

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

function learnFactIntoPreferences(prefs = {}, learnedFact) {
  if (!learnedFact || typeof learnedFact !== 'object') return null;
  const q = String(learnedFact.question || '').trim().slice(0, 120);
  const ans = String(learnedFact.answer || '').trim().slice(0, 180);
  if (!q || !ans) return null;

  const next = { ...prefs };
  let changed = false;

  if (/(sueldo|salario|pretensi[oó]n|remuneraci[oó]n|expectativa)/i.test(q)) {
    const digits = parseIntegerDigitsPreservingDecimals(ans);
    const num = Number(digits);
    if (Number.isFinite(num) && num >= 300 && num <= 500_000 && next.expectedSalaryPen !== num) {
      next.expectedSalaryPen = num;
      changed = true;
    }
  } else if (/(licencia|brevete|conducir)/i.test(q)) {
    next.driverLicense = ans.slice(0, 40);
    changed = true;
  } else if (/(distrito|ciudad|reside|vives|ubicaci[oó]n)/i.test(q) && !next.district) {
    next.district = ans.slice(0, 120);
    changed = true;
  } else {
    const entry = `${q.replace(/\?+$/, '')}: ${ans}`.slice(0, 180);
    const list = Array.isArray(next.learnedFacts) ? next.learnedFacts.filter((x) => !x.startsWith(q.slice(0, 28))) : [];
    list.push(entry);
    next.learnedFacts = list.slice(-15);
    changed = true;
  }

  return changed ? next : null;
}

const ALLOWED_STEP_OPS = new Set(['c', 't', 's', 'sc', 'w', 'k', 'rs', 'done', 'skip', 'ask', 'block']);

function sanitizeUsage(rawUsage) {
  const src = rawUsage && typeof rawUsage === 'object' ? rawUsage : {};
  const toSafeNonNegInt = (v, cap = 1_000_000) => {
    const n = Number(v);
    return Number.isFinite(n) && n >= 0 ? Math.min(cap, Math.round(n)) : 0;
  };
  const cost = Number(src.costUsd);
  const rawStats = Array.isArray(src.stepStats) ? src.stepStats.slice(0, 12) : [];
  const stepStats = rawStats
    .filter((st) => st && typeof st === 'object')
    .map((st, idx) => ({
      s: toSafeNonNegInt(st.s ?? idx + 1, 50),
      in: toSafeNonNegInt(st.in),
      out: toSafeNonNegInt(st.out),
      r: toSafeNonNegInt(st.r, 200),
      ax: toSafeNonNegInt(st.ax, 50_000),
      ops: Array.isArray(st.ops)
        ? st.ops.map((o) => String(o || '')).filter((o) => ALLOWED_STEP_OPS.has(o)).slice(0, 6)
        : []
    }));
  return {
    provider: typeof src.provider === 'string' ? src.provider.slice(0, 40) : '',
    model: typeof src.model === 'string' ? src.model.slice(0, 80) : '',
    inputTokens: toSafeNonNegInt(src.inputTokens),
    cachedTokens: toSafeNonNegInt(src.cachedTokens),
    outputTokens: toSafeNonNegInt(src.outputTokens),
    costUsd: Number.isFinite(cost) && cost >= 0 ? Math.min(10, Number(cost.toFixed(6))) : 0,
    ...(src.steps !== undefined ? { steps: toSafeNonNegInt(src.steps, 50) } : {}),
    ...(src.localDone !== undefined ? { localDone: Boolean(src.localDone) } : {}),
    ...(stepStats.length ? { stepStats } : {})
  };
}

/**
 * Shared atomic credit-reservation & cached job-spec runner for both deterministic prepare and Vision steps.
 */
async function runWithReservedCredit({ repo, user, jobUrl, incomingReservationId, execute }) {
  const [todayCount, attemptsToday, settings] = await Promise.all([
    repo.countApplicationsToday(user.id),
    repo.countReservationAttemptsToday(user.id),
    repo.getSettings()
  ]);

  if (todayCount >= user.dailyLimit) {
    throw httpError.rateLimited(MESSAGES.apply.dailyLimitReached(user.dailyLimit));
  }

  const trimmedResId = incomingReservationId ? String(incomingReservationId).trim() : '';
  const reuseExistingCredit = trimmedResId
    ? await repo.hasActiveReservation(trimmedResId, user.id, jobUrl)
    : false;

  const extraAttemptsAllowed = user.planId === 'free' ? 3 : 8;
  if (!reuseExistingCredit && attemptsToday >= user.dailyLimit + extraAttemptsAllowed) {
    throw httpError.rateLimited(MESSAGES.apply.dailyLimitReached(user.dailyLimit));
  }

  const nextBalance = reuseExistingCredit
    ? user.creditsBalance
    : await repo.deductOneCredit(user.id);
  if (nextBalance === null) {
    throw httpError.paymentRequired();
  }

  const urlHash = jobUrl ? crypto.createHash('sha256').update(jobUrl).digest('hex') : '';
  const cachedJobSpec = urlHash ? await repo.getJobSpecCache(urlHash) : null;

  try {
    const { result, jobSpec, usage } = await execute({ settings, cachedJobSpec });

    const reservationId = reuseExistingCredit
      ? trimmedResId
      : (await repo.createCreditReservation({
          id: newId('rsv'),
          userId: user.id,
          jobUrl
        })).id;

    if (urlHash && !cachedJobSpec && jobSpec) {
      await repo.setJobSpecCache(urlHash, jobSpec);
    }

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
}

export async function handleApplyRoutes({ req, res, pathname, repo, config, realtime, applyLimiter }) {
  if (req.method === 'POST' && pathname === '/api/apply/prepare') {
    const user = await getAuthUser(req, repo, config.jwtSecret);
    if (!user) throw httpError.unauthorized();
    applyLimiter?.consume(`apply:${user.id}`);

    const profileEntry = await repo.getProfileSummary(user.id);
    if (!profileEntry?.structured) {
      throw httpError.badRequest(MESSAGES.apply.uploadCvFirst);
    }

    const body = await readJsonBody(req, config.maxJsonBodyBytes);
    const job = body.job && typeof body.job === 'object' ? body.job : {};
    const fields = Array.isArray(body.fields) ? body.fields : [];
    const jobUrl = normalizeOfferUrl(job.url || '');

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
      sendJson(req, res, 200, {
        cached: true,
        result: sharedPayload.result,
        creditsBalance: user.creditsBalance
      }, config);
      return true;
    }

    const workPromise = runWithReservedCredit({
      repo,
      user,
      jobUrl,
      incomingReservationId: body.reservationId,
      execute: async ({ settings, cachedJobSpec }) => {
        const out = await prepareApplicationWithGateway({
          profile: profileEntry.structured,
          prefs: profileEntry.preferences,
          job,
          cachedJobSpec,
          fields,
          extraInstruction: body.extraInstruction,
          llmConfig: settings.llm,
          runtimeConfig: config
        });
        await repo.setPrepareCache(cacheKey, out.result);
        return out;
      }
    });

    inFlightPrepares.set(cacheKey, workPromise);
    try {
      const payload = await workPromise;
      sendJson(req, res, 200, payload, config);
      return true;
    } finally {
      inFlightPrepares.delete(cacheKey);
    }
  }

  if (req.method === 'POST' && pathname === '/api/apply/vision-step') {
    const user = await getAuthUser(req, repo, config.jwtSecret);
    if (!user) throw httpError.unauthorized();
    applyLimiter?.consume(`apply:${user.id}`);

    const profileEntry = await repo.getProfileSummary(user.id);
    if (!profileEntry?.structured) {
      throw httpError.badRequest(MESSAGES.apply.uploadCvFirst);
    }

    const body = await readJsonBody(req, config.maxJsonBodyBytes);
    const imageBase64 = typeof body.imageBase64 === 'string' ? body.imageBase64.trim() : '';
    if (!imageBase64 || imageBase64.length > 3_200_000) {
      throw httpError.badRequest(MESSAGES.apply.missingScreenshot);
    }

    const job = body.job && typeof body.job === 'object' ? body.job : {};
    const jobUrl = normalizeOfferUrl(job.url || body.digest?.url || '');
    if (jobUrl) {
      const alreadyApplied = await repo.findAppliedByUrl(user.id, jobUrl);
      if (alreadyApplied) {
        sendJson(req, res, 200, {
          alreadyApplied: true,
          result: {
            matchScore: alreadyApplied.matchScore,
            missingRequirements: [],
            pageAction: 'already_applied',
            fillActions: [],
            clickIdx: null
          },
          creditsBalance: user.creditsBalance
        }, config);
        return true;
      }
    }

    const elements = Array.isArray(body.elements) ? body.elements.slice(0, 45) : [];
    const payload = await runWithReservedCredit({
      repo,
      user,
      jobUrl,
      incomingReservationId: body.reservationId,
      execute: ({ settings, cachedJobSpec }) =>
        visionAssistWithGateway({
          profile: profileEntry.structured,
          prefs: profileEntry.preferences,
          job,
          cachedJobSpec,
          elements,
          digest: body.digest || null,
          imageBase64,
          extraInstruction: body.extraInstruction || '',
          llmConfig: settings.llm,
          runtimeConfig: config
        })
    });

    sendJson(req, res, 200, payload, config);
    return true;
  }

  if (req.method === 'POST' && pathname === '/api/agent/step') {
    const user = await getAuthUser(req, repo, config.jwtSecret);
    if (!user) throw httpError.unauthorized();
    applyLimiter?.consume(`apply:${user.id}`);

    const profileEntry = await repo.getProfileSummary(user.id);
    if (!profileEntry?.structured) {
      throw httpError.badRequest(MESSAGES.apply.uploadCvFirst);
    }

    const body = await readJsonBody(req, config.maxJsonBodyBytes);
    const observation = body.observation && typeof body.observation === 'object' ? body.observation : {};
    const imageBase64 = typeof observation.imageBase64 === 'string' ? observation.imageBase64.trim() : '';
    if ((!imageBase64 && !observation.outlineText) || imageBase64.length > 3_200_000) {
      throw httpError.badRequest(MESSAGES.apply.missingScreenshot);
    }

    const jobUrl = normalizeOfferUrl(body.jobUrl || observation.url || observation.digest?.url || '');
    if (jobUrl && !body.reservationId) {
      const alreadyApplied = await repo.findAppliedByUrl(user.id, jobUrl);
      if (alreadyApplied) {
        sendJson(req, res, 200, {
          alreadyApplied: true,
          result: {
            status: 'skip',
            job: { title: alreadyApplied.jobTitle, company: alreadyApplied.companyName, matchScore: alreadyApplied.matchScore, matchedKeywords: [], missingRequirements: [] },
            thought: MESSAGES.apply.alreadyAppliedBefore,
            actions: [],
            skipReason: MESSAGES.apply.alreadyAppliedBefore
          },
          creditsBalance: user.creditsBalance
        }, config);
        return true;
      }
    }

    const payload = await runWithReservedCredit({
      repo,
      user,
      jobUrl,
      incomingReservationId: body.reservationId,
      execute: ({ settings }) =>
        agentStepWithGateway({
          profile: {
            ...(profileEntry.structured || {}),
            email: profileEntry.structured?.email || user.email || ''
          },
          prefs: profileEntry.preferences,
          observation,
          history: Array.isArray(body.history) ? body.history.slice(-6) : [],
          userResponse: String(body.userResponse || '').slice(0, 500),
          strictMatch: Boolean(body.strictMatch),
          reviewBeforeSubmit: Boolean(body.reviewBeforeSubmit),
          userConfirmedSubmit: Boolean(body.userConfirmedSubmit),
          llmConfig: settings.llm,
          runtimeConfig: config
        })
    });

    if (body.learnedFact) {
      const updatedPrefs = learnFactIntoPreferences(profileEntry.preferences, body.learnedFact);
      if (updatedPrefs) {
        profileEntry.preferences = updatedPrefs;
        await repo.updateProfilePreferences(user.id, updatedPrefs);
        realtime?.emitSync(user.id, 'profile');
        payload.updatedPreferences = updatedPrefs;
      }
      const qLearned = String(body.learnedFact.question || '');
      const aLearned = String(body.learnedFact.answer || '').trim();
      if (/(tel[eé]fono|celular|whatsapp|m[oó]vil)/i.test(qLearned) && /\d{7,}/.test(aLearned) && !profileEntry.structured?.phone) {
        const fullProfile = await repo.getProfile(user.id);
        if (fullProfile) {
          await repo.upsertProfile(user.id, {
            ...fullProfile,
            structured: { ...(fullProfile.structured || {}), phone: aLearned.slice(0, 40) }
          });
          realtime?.emitSync(user.id, 'profile');
        }
      }
    }

    if (!config.isProd && config.enableAgentTrace) {
      const tracePath = path.join(config.dataDir, 'agent-trace.jsonl');
      const line = JSON.stringify({
        ts: new Date().toISOString(),
        jobUrl,
        step: (Array.isArray(body.history) ? body.history.length : 0) + 1,
        refsCount: Object.keys(observation.refs || {}).length,
        refsSample: Object.values(observation.refs || {})
          .filter((r) => ['textbox', 'combobox', 'button', 'radio', 'checkbox', 'icon_button', 'link'].includes(r.role))
          .slice(0, 18)
          .map((r) => `${r.ref}:${r.role}:${(r.placeholder || r.name || '').slice(0, 35)}`),
        status: payload.result?.status,
        thought: payload.result?.thought,
        actions: payload.result?.actions
      }) + '\n';
      fsp.appendFile(tracePath, line).catch(() => {});
    }

    sendJson(req, res, 200, payload, config);
    return true;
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
      jobUrl: normalizeOfferUrl(body.jobUrl || ''),
      jobTitle: String(body.jobTitle || MESSAGES.apply.untitledJob).slice(0, 200),
      companyName: String(body.companyName || '').slice(0, 160),
      matchScore,
      answers: Array.isArray(body.answers)
        ? body.answers
            .filter((a) => a && typeof a === 'object')
            .slice(0, 80)
            .map((a) => ({
              label: String(a.label || '').trim().slice(0, 180),
              value: String(a.value ?? '').trim().slice(0, 500)
            }))
            .filter((a) => a.label && a.value)
        : [],
      status,
      usage: sanitizeUsage(body.usage),
      appliedAt: new Date().toISOString()
    });

    if (status === 'applied' && body.reservationId) {
      await repo.consumeCreditReservation(String(body.reservationId), user.id);
    }
    if (status === 'applied') {
      const refRes = await repo.grantReferralRewardIfEligible({ inviteeUserId: user.id }).catch(() => null);
      if (refRes?.rewarded && refRes.inviterId) {
        realtime?.emitSync?.(refRes.inviterId, 'billing');
      }
    }

    const freshUser = await repo.findUserById(user.id);
    realtime?.emitSync(user.id, 'application');
    sendJson(req, res, 201, {
      application: appRecord,
      creditsBalance: freshUser?.creditsBalance ?? user.creditsBalance
    }, config);
    return true;
  }

  if (req.method === 'POST' && pathname === '/api/apply/refund') {
    const user = await getAuthUser(req, repo, config.jwtSecret);
    if (!user) throw httpError.unauthorized();

    const maxRefundsToday = user.planId === 'free'
      ? 3
      : Math.min(10, Math.max(4, Math.ceil((user.dailyLimit || 10) * 0.4)));
    const refundsToday = await repo.countRefundsToday(user.id);
    if (refundsToday >= maxRefundsToday) {
      throw httpError.rateLimited(MESSAGES.apply.refundDailyLimitReached);
    }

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

    realtime?.emitSync(user.id, 'billing');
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
