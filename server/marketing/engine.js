import { newId } from '../auth/password.js';
import { canonicalizeEmail } from '../auth/email-guard.js';
import { isEmailConfigured, sanitizeEmailAddress, sendEmail, stripCrlf } from '../email/mailer.js';
import { resolveEmailPublicOrigin } from './origin.js';
import {
  LIFECYCLE_SEQUENCES,
  LIFECYCLE_STATE_ORDER,
  classifyUserLifecycleState
} from './sequences.js';
import { renderCustomBroadcastEmail, renderLifecycleTemplate } from './templates.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;

let isLifecycleBatchRunning = false;

export function buildUnsubscribeUrls(token, baseUrl) {
  const cleanBase = String(baseUrl || 'https://submittcv.com').replace(/\/+$/, '');
  const enc = encodeURIComponent(token || 'preview-token');
  return {
    pageUrl: `${cleanBase}/desuscribirse?token=${enc}`,
    oneClickApiUrl: `${cleanBase}/api/marketing/unsubscribe?token=${enc}`
  };
}

function getCycleStartMs(state, user) {
  const createdMs = Date.parse(user.createdAt) || Date.now();
  const expiresMs = user.creditsExpiresAt ? Date.parse(user.creditsExpiresAt) : Number.NaN;
  const lastPayMs = user.lastApprovedPaymentAt ? Date.parse(user.lastApprovedPaymentAt) : Number.NaN;
  const lastAppMs = user.lastApplicationAt ? Date.parse(user.lastApplicationAt) : Number.NaN;

  if (state === 'PAID_ACTIVE') {
    if (Number.isFinite(lastPayMs)) return lastPayMs;
    if (Number.isFinite(expiresMs)) return expiresMs - 30 * DAY_MS;
    return createdMs;
  }

  if (state === 'PAID_EXPIRING_SOON' && Number.isFinite(expiresMs)) {
    return expiresMs - 5 * DAY_MS;
  }

  if (state === 'CHURNED_EXPIRED') {
    if (Number.isFinite(expiresMs)) return expiresMs;
    if (Number.isFinite(lastPayMs)) return lastPayMs;
    return createdMs;
  }

  if (state === 'FREE_EXPLORING' || state === 'FREE_EXHAUSTED') {
    return Number.isFinite(lastAppMs) ? lastAppMs : createdMs;
  }

  return createdMs;
}

function sanitizeSendError(err) {
  if (err?.smtpCode) return `SMTP ${err.smtpCode}: ${stripCrlf(err.message).slice(0, 120)}`;
  if (err?.code) return `Error (${stripCrlf(err.code).slice(0, 40)})`;
  return stripCrlf(err?.message || 'Error al enviar correo').slice(0, 180);
}

export async function evaluateEligibleCandidates({
  repo,
  config,
  targetState = 'ALL',
  limit,
  now = new Date()
}) {
  const nowMs = now instanceof Date ? now.getTime() : Number(now);
  const [mktConfig, users, sentLogs, sentLast24h] = await Promise.all([
    repo.getMarketingConfig(),
    repo.listUsersForMarketing(),
    repo.listMarketingSentLogs(),
    repo.countMarketingSentLast24h(nowMs)
  ]);

  const cooldownMs = Math.max(1, Number(mktConfig.cooldownHours || 72)) * HOUR_MS;
  const lastSentByEmail = new Map();
  const stateLogsByUser = new Map();

  for (const log of sentLogs) {
    const emailKey = String(log.recipientEmail || '').toLowerCase();
    const sentMs = Date.parse(log.sentAt);
    if (emailKey && Number.isFinite(sentMs)) {
      const prevMs = lastSentByEmail.get(emailKey);
      if (!prevMs || sentMs > prevMs) {
        lastSentByEmail.set(emailKey, sentMs);
      }
    }
    if (log.userId) {
      const key = `${log.userId}:${log.lifecycleState}`;
      const list = stateLogsByUser.get(key) || [];
      list.push({ step: Number(log.sequenceStep || 0), sentMs });
      stateLogsByUser.set(key, list);
    }
  }

  const stateCounts = Object.fromEntries(LIFECYCLE_STATE_ORDER.map((st) => [st, 0]));
  let unsubscribedCount = 0;
  let bouncedCount = 0;
  const candidates = [];

  for (const user of users) {
    if (!user.email || user.role === 'admin') continue;

    if (!user.marketingOptIn) unsubscribedCount += 1;
    if (user.marketingBounced) bouncedCount += 1;

    const state = classifyUserLifecycleState(user, new Date(nowMs));
    stateCounts[state] = (stateCounts[state] || 0) + 1;

    if (!user.marketingOptIn || user.marketingBounced) continue;
    if (targetState && targetState !== 'ALL' && targetState !== state) continue;

    const emailKey = user.email.toLowerCase();
    const lastSentMs = lastSentByEmail.get(emailKey);
    if (lastSentMs && nowMs - lastSentMs < cooldownMs) continue;

    const seq = LIFECYCLE_SEQUENCES[state];
    if (!seq) continue;

    const cycleStartMs = getCycleStartMs(state, user);
    const allStateLogs = stateLogsByUser.get(`${user.id}:${state}`) || [];
    const cycleLogs =
      state === 'PAID_ACTIVE' || state === 'PAID_EXPIRING_SOON' || state === 'CHURNED_EXPIRED'
        ? allStateLogs.filter((item) => item.sentMs >= cycleStartMs)
        : allStateLogs;

    const maxStep = cycleLogs.reduce((acc, item) => Math.max(acc, item.step), 0);
    const nextStep = maxStep + 1;
    if (nextStep > seq.steps.length) continue;

    const stepDef = seq.steps[nextStep - 1];
    let ready = false;

    if (nextStep === 1) {
      const elapsed = Math.max(0, nowMs - cycleStartMs);
      ready = elapsed >= stepDef.delayDays * DAY_MS;
    } else {
      const prevStepDef = seq.steps[nextStep - 2];
      const prevLog = cycleLogs.find((l) => l.step === nextStep - 1);
      if (prevLog) {
        const waitDays = Math.max(1, stepDef.delayDays - prevStepDef.delayDays);
        ready = nowMs - prevLog.sentMs >= waitDays * DAY_MS;
      }
    }

    if (ready) {
      candidates.push({
        id: user.id,
        email: user.email,
        fullName: user.fullName || '',
        planId: user.planId,
        creditsBalance: user.creditsBalance,
        dailyLimit: user.dailyLimit,
        creditsExpiresAt: user.creditsExpiresAt,
        hasCv: user.hasCv,
        applicationsCount: user.applicationsCount,
        unsubscribeToken: user.unsubscribeToken || '',
        state,
        nextStep,
        totalSteps: seq.steps.length,
        templateKey: stepDef.templateKey,
        reason: stepDef.angle
      });
    }
  }

  const priorityMap = new Map(LIFECYCLE_STATE_ORDER.map((s, idx) => [s, idx]));
  candidates.sort((a, b) => (priorityMap.get(a.state) ?? 99) - (priorityMap.get(b.state) ?? 99));

  const remainingCap = Math.max(0, Number(mktConfig.dailySendCap || 100) - sentLast24h);
  const clampedLimit =
    typeof limit === 'number' && Number.isFinite(limit)
      ? Math.max(0, Math.floor(limit))
      : undefined;
  const maxTake = clampedLimit !== undefined ? Math.min(clampedLimit, remainingCap) : remainingCap;

  return {
    mktConfig,
    candidates: candidates.slice(0, maxTake),
    totalEligibleBeforeCap: candidates.length,
    stateCounts,
    sentLast24h,
    unsubscribedCount,
    bouncedCount
  };
}

export async function runLifecycleAutomationBatch({
  repo,
  config,
  dryRun = false,
  limit,
  targetState = 'ALL',
  baseUrl,
  respectAutomationToggle = false,
  triggeredBy = 'admin',
  now
}) {
  if (!dryRun && isLifecycleBatchRunning) {
    return {
      dryRun: false,
      automationEnabled: true,
      evaluatedCount: 0,
      eligibleCount: 0,
      sentCount: 0,
      failedCount: 0,
      skippedReason: 'BATCH_IN_PROGRESS',
      candidates: [],
      errors: []
    };
  }

  if (!dryRun) isLifecycleBatchRunning = true;

  try {
    const evaluation = await evaluateEligibleCandidates({
      repo,
      config,
      targetState,
      limit,
      now
    });

    if (respectAutomationToggle && !evaluation.mktConfig.automationEnabled && !dryRun) {
      return {
        dryRun: false,
        automationEnabled: false,
        evaluatedCount: evaluation.candidates.length,
        eligibleCount: evaluation.candidates.length,
        sentCount: 0,
        failedCount: 0,
        skippedReason: 'AUTOMATION_PAUSED',
        candidates: evaluation.candidates,
        errors: []
      };
    }

    if (dryRun) {
      return {
        dryRun: true,
        automationEnabled: evaluation.mktConfig.automationEnabled,
        evaluatedCount: evaluation.totalEligibleBeforeCap,
        eligibleCount: evaluation.candidates.length,
        sentCount: 0,
        failedCount: 0,
        candidates: evaluation.candidates,
        errors: []
      };
    }

    if (!isEmailConfigured(config)) {
      return {
        dryRun: false,
        automationEnabled: evaluation.mktConfig.automationEnabled,
        evaluatedCount: evaluation.totalEligibleBeforeCap,
        eligibleCount: evaluation.candidates.length,
        sentCount: 0,
        failedCount: evaluation.candidates.length,
        skippedReason: 'EMAIL_NOT_CONFIGURED',
        candidates: evaluation.candidates,
        errors: [{ email: 'system', error: 'SMTP o RESEND_API_KEY no están configurados.' }]
      };
    }

    const publicBaseUrl = baseUrl || resolveEmailPublicOrigin(config);
    const campaignId = evaluation.candidates.length
      ? newId('cmp')
      : '';

    if (campaignId) {
      await repo.createEmailCampaign({
        id: campaignId,
        kind: 'lifecycle',
        name: `Lote Ciclo de Vida (${targetState})`,
        subject: `Secuencia automática (${evaluation.candidates.length} destinatarios)`,
        segmentFilter: { targetState },
        totalRecipients: evaluation.candidates.length,
        sentCount: 0,
        failedCount: 0,
        createdBy: triggeredBy
      });
    }

    let sentCount = 0;
    let failedCount = 0;
    const errors = [];

    for (const candidate of evaluation.candidates) {
      const logId = newId('mlog');
      try {
        const token = candidate.unsubscribeToken || await repo.ensureUserUnsubscribeToken(candidate.id);
        const { pageUrl, oneClickApiUrl } = buildUnsubscribeUrls(token, publicBaseUrl);
        const rendered = renderLifecycleTemplate(candidate.templateKey, {
          fullName: candidate.fullName,
          email: candidate.email,
          planId: candidate.planId,
          creditsBalance: candidate.creditsBalance,
          dailyLimit: candidate.dailyLimit,
          creditsExpiresAt: candidate.creditsExpiresAt,
          unsubscribeUrl: pageUrl,
          baseUrl: publicBaseUrl,
          config,
          tracking: {
            enabled: Boolean(evaluation.mktConfig.trackingEnabled),
            logId,
            secret: config.jwtSecret
          }
        });

        const delivery = await sendEmail({
          config,
          channel: 'MARKETING',
          senderName: evaluation.mktConfig.senderName,
          to: candidate.email,
          replyTo: evaluation.mktConfig.replyToEmail,
          subject: rendered.subject,
          text: rendered.text,
          html: rendered.html,
          headers: {
            'List-Unsubscribe': `<${oneClickApiUrl}>, <${pageUrl}>`,
            'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click'
          }
        });

        await repo.createMarketingLog({
          id: logId,
          campaignId,
          userId: candidate.id,
          recipientEmail: candidate.email,
          lifecycleState: candidate.state,
          sequenceStep: candidate.nextStep,
          templateKey: candidate.templateKey,
          subject: rendered.subject,
          status: 'SENT',
          provider: delivery?.provider || '',
          messageId: delivery?.messageId || ''
        });
        sentCount += 1;
      } catch (err) {
        const safeErr = sanitizeSendError(err);
        const isBounce = Boolean(err?.isHardBounce);
        failedCount += 1;
        errors.push({ email: candidate.email, error: safeErr });
        if (isBounce) {
          await repo.markEmailBounced(candidate.email).catch(() => {});
        }
        await repo.createMarketingLog({
          id: logId,
          campaignId,
          userId: candidate.id,
          recipientEmail: candidate.email,
          lifecycleState: candidate.state,
          sequenceStep: candidate.nextStep,
          templateKey: candidate.templateKey,
          subject: candidate.templateKey,
          status: isBounce ? 'BOUNCED' : 'FAILED',
          errorMessage: safeErr
        }).catch(() => {});
      }
    }

    if (campaignId) {
      await repo.updateEmailCampaignCounts(campaignId, { sentCount, failedCount }).catch(() => {});
    }

    return {
      dryRun: false,
      campaignId,
      automationEnabled: evaluation.mktConfig.automationEnabled,
      evaluatedCount: evaluation.totalEligibleBeforeCap,
      eligibleCount: evaluation.candidates.length,
      sentCount,
      failedCount,
      candidates: evaluation.candidates,
      errors
    };
  } finally {
    if (!dryRun) {
      isLifecycleBatchRunning = false;
    }
  }
}

export async function sendManualOrTestEmail({
  repo,
  config,
  recipientEmail,
  fullName,
  state,
  step = 1,
  userId,
  planId = 'free',
  creditsBalance = 3,
  dailyLimit = 3,
  baseUrl,
  isTestOnly = false
}) {
  const seq = LIFECYCLE_SEQUENCES[state];
  if (!seq) throw new Error('Estado de ciclo de vida inválido.');
  const stepDef = seq.steps.find((s) => s.step === Number(step));
  if (!stepDef) throw new Error('Paso de secuencia inválido.');

  const cleanEmail = sanitizeEmailAddress(recipientEmail);
  if (!cleanEmail) throw new Error('Correo electrónico inválido.');

  const mktConfig = await repo.getMarketingConfig();
  const publicBaseUrl = baseUrl || resolveEmailPublicOrigin(config);

  let token = 'preview-token';
  if (userId && !isTestOnly) {
    token = await repo.ensureUserUnsubscribeToken(userId);
  }
  const { pageUrl, oneClickApiUrl } = buildUnsubscribeUrls(token, publicBaseUrl);
  const logId = isTestOnly ? '' : newId('mlog');

  const rendered = renderLifecycleTemplate(stepDef.templateKey, {
    fullName,
    email: cleanEmail,
    planId,
    creditsBalance,
    dailyLimit,
    unsubscribeUrl: pageUrl,
    baseUrl: publicBaseUrl,
    config,
    tracking: isTestOnly
      ? null
      : { enabled: Boolean(mktConfig.trackingEnabled), logId, secret: config.jwtSecret }
  });

  const finalSubject = isTestOnly ? `[TEST] ${rendered.subject}` : rendered.subject;

  const delivery = await sendEmail({
    config,
    channel: 'MARKETING',
    senderName: mktConfig.senderName,
    to: cleanEmail,
    replyTo: mktConfig.replyToEmail,
    subject: finalSubject,
    text: rendered.text,
    html: rendered.html,
    headers: {
      'List-Unsubscribe': `<${oneClickApiUrl}>, <${pageUrl}>`,
      'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click'
    }
  });

  if (!isTestOnly) {
    await repo.createMarketingLog({
      id: logId,
      userId: userId || null,
      recipientEmail: cleanEmail,
      lifecycleState: state,
      sequenceStep: stepDef.step,
      templateKey: stepDef.templateKey,
      subject: rendered.subject,
      status: 'SENT',
      provider: delivery?.provider || '',
      messageId: delivery?.messageId || ''
    });
  }

  return { subject: rendered.subject, templateKey: stepDef.templateKey };
}

export async function getBroadcastRecipientsList(repo) {
  const [users, leads] = await Promise.all([
    repo.listUsersForMarketing(),
    typeof repo.listCvEvalLeads === 'function' ? repo.listCvEvalLeads(500) : Promise.resolve([])
  ]);
  const out = [];
  const seenCanon = new Set();
  for (const u of users) {
    if (!u.email || u.role === 'admin') continue;
    seenCanon.add(canonicalizeEmail(u.email));
    if (!u.marketingOptIn || u.marketingBounced) continue;
    const lifecycleState = classifyUserLifecycleState(u);
    out.push({
      id: u.id,
      email: u.email,
      fullName: u.fullName || u.email.split('@')[0],
      planId: u.planId,
      creditsBalance: u.creditsBalance,
      dailyLimit: u.dailyLimit,
      hasCv: u.hasCv,
      applicationsCount: u.applicationsCount,
      lifecycleState,
      isLeadOnly: false
    });
  }
  for (const lead of leads) {
    if (!lead.email || !lead.marketingOptIn || lead.marketingBounced) continue;
    const canon = lead.canonicalEmail || canonicalizeEmail(lead.email);
    if (seenCanon.has(canon)) continue;
    seenCanon.add(canon);
    out.push({
      id: lead.id,
      email: lead.email,
      fullName: lead.email.split('@')[0],
      planId: 'cv_eval_lead',
      creditsBalance: 0,
      dailyLimit: 0,
      hasCv: false,
      applicationsCount: 0,
      lifecycleState: 'CV_EVAL_LEAD',
      isLeadOnly: true,
      unsubscribeToken: lead.unsubscribeToken || ''
    });
  }
  return out;
}

export async function sendBroadcastCampaign({
  repo,
  config,
  recipientIds,
  campaignName,
  subject,
  preheader,
  headline,
  bodyText,
  highlightBox,
  ctaLabel,
  ctaPathOrUrl,
  psNote,
  baseUrl,
  createdBy = 'admin'
}) {
  const mktConfig = await repo.getMarketingConfig();
  const publicBaseUrl = baseUrl || resolveEmailPublicOrigin(config);
  const idSet = new Set(recipientIds.map((id) => String(id).trim()).filter(Boolean));
  const [allUsers, allLeads] = await Promise.all([
    repo.listUsersForMarketing(),
    typeof repo.listCvEvalLeads === 'function' ? repo.listCvEvalLeads(500) : Promise.resolve([])
  ]);
  const targetUsers = allUsers
    .filter((u) => idSet.has(u.id) && u.email && u.role !== 'admin' && u.marketingOptIn && !u.marketingBounced)
    .map((u) => ({ ...u, isLeadOnly: false }));
  const matchedUserCanon = new Set(targetUsers.map((u) => canonicalizeEmail(u.email)));
  for (const lead of allLeads) {
    if (!idSet.has(lead.id) || !lead.email || !lead.marketingOptIn || lead.marketingBounced) continue;
    const canon = lead.canonicalEmail || canonicalizeEmail(lead.email);
    if (matchedUserCanon.has(canon)) continue;
    matchedUserCanon.add(canon);
    targetUsers.push({
      id: lead.id,
      email: lead.email,
      fullName: lead.email.split('@')[0],
      planId: 'free',
      creditsBalance: 10,
      dailyLimit: 10,
      unsubscribeToken: lead.unsubscribeToken || '',
      isLeadOnly: true
    });
  }

  const skippedCount = Math.max(0, idSet.size - targetUsers.length);
  const campaignId = newId('cmp');
  await repo.createEmailCampaign({
    id: campaignId,
    kind: 'broadcast',
    name: campaignName || subject,
    subject,
    segmentFilter: { selectedCount: idSet.size },
    totalRecipients: targetUsers.length,
    sentCount: 0,
    failedCount: 0,
    createdBy
  });

  let sentCount = 0;
  let failedCount = 0;
  const errors = [];

  for (const u of targetUsers) {
    const logId = newId('mlog');
    try {
      const token = u.unsubscribeToken || (u.isLeadOnly ? '' : await repo.ensureUserUnsubscribeToken(u.id));
      const { pageUrl, oneClickApiUrl } = buildUnsubscribeUrls(token, publicBaseUrl);
      const rendered = renderCustomBroadcastEmail({
        subject,
        preheader,
        headline,
        bodyText,
        highlightBox,
        ctaLabel,
        ctaPathOrUrl,
        psNote,
        fullName: u.fullName,
        email: u.email,
        planId: u.planId,
        creditsBalance: u.creditsBalance,
        dailyLimit: u.dailyLimit,
        unsubscribeUrl: pageUrl,
        baseUrl: publicBaseUrl,
        tracking: {
          enabled: Boolean(mktConfig.trackingEnabled),
          logId,
          secret: config.jwtSecret
        }
      });

      const delivery = await sendEmail({
        config,
        channel: 'MARKETING',
        senderName: mktConfig.senderName,
        to: u.email,
        replyTo: mktConfig.replyToEmail,
        subject: rendered.subject,
        text: rendered.text,
        html: rendered.html,
        headers: {
          'List-Unsubscribe': `<${oneClickApiUrl}>, <${pageUrl}>`,
          'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click'
        }
      });

      await repo.createMarketingLog({
        id: logId,
        campaignId,
        userId: u.isLeadOnly ? null : u.id,
        recipientEmail: u.email,
        lifecycleState: 'MANUAL_CAMPAIGN',
        sequenceStep: 0,
        templateKey: 'manual_broadcast',
        subject: rendered.subject,
        status: 'SENT',
        provider: delivery?.provider || '',
        messageId: delivery?.messageId || ''
      });
      sentCount += 1;
    } catch (err) {
      const safeErr = sanitizeSendError(err);
      const isBounce = Boolean(err?.isHardBounce);
      failedCount += 1;
      errors.push({ email: u.email, error: safeErr });
      if (isBounce) {
        await repo.markEmailBounced(u.email).catch(() => {});
      }
      await repo.createMarketingLog({
        id: logId,
        campaignId,
        userId: u.isLeadOnly ? null : u.id,
        recipientEmail: u.email,
        lifecycleState: 'MANUAL_CAMPAIGN',
        sequenceStep: 0,
        templateKey: 'manual_broadcast',
        subject,
        status: isBounce ? 'BOUNCED' : 'FAILED',
        errorMessage: safeErr
      }).catch(() => {});
    }
  }

  await repo.updateEmailCampaignCounts(campaignId, { sentCount, failedCount }).catch(() => {});
  return { campaignId, sentCount, failedCount, skippedCount, errors };
}

export async function sendBroadcastTestEmail({
  repo,
  config,
  recipientEmail,
  subject,
  preheader,
  headline,
  bodyText,
  highlightBox,
  ctaLabel,
  ctaPathOrUrl,
  psNote,
  baseUrl
}) {
  const cleanEmail = sanitizeEmailAddress(recipientEmail);
  if (!cleanEmail) throw new Error('Ingresa un correo de prueba válido.');
  const mktConfig = await repo.getMarketingConfig();
  const publicBaseUrl = baseUrl || resolveEmailPublicOrigin(config);
  const { pageUrl } = buildUnsubscribeUrls('preview-token', publicBaseUrl);

  const rendered = renderCustomBroadcastEmail({
    subject,
    preheader,
    headline,
    bodyText,
    highlightBox,
    ctaLabel,
    ctaPathOrUrl,
    psNote,
    fullName: 'Ana Pérez',
    email: cleanEmail,
    planId: 'plus_90',
    creditsBalance: 50,
    dailyLimit: 15,
    unsubscribeUrl: pageUrl,
    baseUrl: publicBaseUrl,
    tracking: null
  });

  await sendEmail({
    config,
    channel: 'MARKETING',
    senderName: mktConfig.senderName,
    to: cleanEmail,
    replyTo: mktConfig.replyToEmail,
    subject: `[TEST] ${rendered.subject}`,
    text: rendered.text,
    html: rendered.html
  });

  return { subject: rendered.subject };
}

/**
 * Envío transaccional seguro (bienvenida o confirmación de pago).
 * Nunca lanza excepciones para no afectar registro ni webhooks de pago.
 */
export async function sendTransactionalEmail({
  repo,
  config,
  kind,
  user,
  amountLabel = '',
  resetUrl = '',
  verifyUrl = ''
}) {
  try {
    if (!user?.email || !isEmailConfigured(config)) return { sent: false, skipped: 'not_configured' };
    const mktConfig = await repo.getMarketingConfig();
    if (kind === 'welcome' && !mktConfig.welcomeEmailEnabled) {
      return { sent: false, skipped: 'disabled' };
    }
    if (kind === 'payment_approved' && !mktConfig.paymentEmailEnabled) {
      return { sent: false, skipped: 'disabled' };
    }

    const templateKey = kind === 'payment_approved'
      ? 'tx_payment_approved'
      : (kind === 'password_reset'
        ? 'tx_password_reset'
        : (kind === 'verify_email' ? 'tx_verify_email' : 'tx_welcome'));
    const publicBaseUrl = resolveEmailPublicOrigin(config);
    const rendered = renderLifecycleTemplate(templateKey, {
      fullName: user.fullName,
      email: user.email,
      planId: user.planId,
      creditsBalance: user.creditsBalance,
      dailyLimit: user.dailyLimit,
      creditsExpiresAt: user.creditsExpiresAt,
      amountLabel,
      resetUrl,
      verifyUrl,
      baseUrl: publicBaseUrl,
      config
    });

    const delivery = await sendEmail({
      config,
      channel: 'TRANSACTIONAL',
      senderName: 'Equipo Submitt',
      to: user.email,
      replyTo: mktConfig.replyToEmail,
      subject: rendered.subject,
      text: rendered.text,
      html: rendered.html
    });

    await repo.createMarketingLog({
      id: newId('mlog'),
      userId: user.id || null,
      recipientEmail: user.email,
      lifecycleState: 'TRANSACTIONAL',
      sequenceStep: 0,
      templateKey,
      subject: rendered.subject,
      status: 'SENT',
      provider: delivery?.provider || '',
      messageId: delivery?.messageId || ''
    }).catch(() => {});

    return { sent: true, subject: rendered.subject };
  } catch (err) {
    console.error(`[submitt:tx-email:${kind}]`, err?.message || err);
    return { sent: false, error: err?.message || 'error' };
  }
}
