import crypto from 'node:crypto';
import { MESSAGES } from '../constants/messages.es.js';
import { AppError, httpError } from '../http/errors.js';
import { readJsonBody, sendJson } from '../http/response.js';
import { newId } from '../auth/password.js';
import { getAuthUser, sanitizeUser, timingSafeEqualHex } from '../auth/jwt.js';
import { normalizeGrowthCode, resolvePlanDurationDays } from '../db/defaults.js';
import { sendTransactionalEmail } from '../marketing/engine.js';

export function verifyMercadoPagoSignature(req, paymentId, config) {
  const secret = config.mercadopago.webhookSecret;
  if (!secret) return !config.isProd;

  const sigHeader = req.headers['x-signature'] || '';
  const reqId = req.headers['x-request-id'] || '';
  const parts = Object.fromEntries(
    String(sigHeader)
      .split(',')
      .map((p) => {
        const idx = p.indexOf('=');
        return idx > 0 ? [p.slice(0, idx).trim(), p.slice(idx + 1).trim()] : ['', ''];
      })
  );
  if (!parts.ts || !parts.v1) return false;
  const tsNum = Number(parts.ts);
  if (!Number.isFinite(tsNum) || tsNum <= 0) return false;
  const tsMs = tsNum > 1e12 ? tsNum : tsNum * 1000;
  if (Math.abs(Date.now() - tsMs) > 600_000) return false;

  const normalizedId = /^[a-z0-9_-]+$/i.test(String(paymentId)) ? String(paymentId).toLowerCase() : String(paymentId);
  const manifest = `id:${normalizedId};request-id:${reqId};ts:${parts.ts};`;
  const computed = crypto.createHmac('sha256', secret).update(manifest).digest('hex');
  return timingSafeEqualHex(computed, parts.v1);
}

async function createMercadoPagoDirectPayment({
  plan,
  paymentId,
  idempotencyKey,
  token,
  paymentMethodId,
  issuerId,
  installments,
  payerEmail,
  identificationType,
  identificationNumber,
  config
}) {
  const isYape = paymentMethodId === 'yape';
  const safeInstallments = isYape ? 1 : Math.max(1, Math.min(36, Math.trunc(Number(installments || 1)) || 1));

  const payload = {
    transaction_amount: Number(plan.pricePen),
    token,
    description: `${MESSAGES.billing.checkoutTitlePrefix}${plan.name}`,
    installments: safeInstallments,
    payment_method_id: paymentMethodId,
    external_reference: paymentId,
    statement_descriptor: 'SUBMITT',
    payer: {
      email: payerEmail,
      ...(identificationNumber
        ? {
            identification: {
              type: identificationType || 'DNI',
              number: identificationNumber
            }
          }
        : {})
    }
  };

  if (issuerId && !isYape) {
    const parsedIssuer = Number(issuerId);
    payload.issuer_id = Number.isFinite(parsedIssuer) ? parsedIssuer : String(issuerId);
  }
  if (config.appUrl.startsWith('https://')) {
    payload.notification_url = `${config.appUrl}/api/billing/webhook/mercadopago`;
  }

  const mpRes = await fetch('https://api.mercadopago.com/v1/payments', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${config.mercadopago.accessToken}`,
      'X-Idempotency-Key': idempotencyKey || paymentId
    },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(config.externalTimeoutMs)
  });

  const mpData = await mpRes.json().catch(() => ({}));
  return { ok: mpRes.ok, status: mpRes.status, data: mpData };
}

export async function handleBillingRoutes({ req, res, pathname, repo, config, realtime, checkoutLimiter }) {
  if (req.method === 'GET' && pathname === '/api/billing/plans') {
    sendJson(req, res, 200, {
      plans: await repo.getPlans(),
      mpPublicKey: config.mercadopago.publicKey || '',
      directCheckoutEnabled: Boolean(config.mercadopago.publicKey && config.mercadopago.accessToken)
    }, config);
    return true;
  }

  if (req.method === 'POST' && pathname === '/api/billing/checkout') {
    const user = await getAuthUser(req, repo, config.jwtSecret);
    if (!user) throw httpError.unauthorized();

    checkoutLimiter?.consume(`checkout:${user.id}`);

    const body = await readJsonBody(req, config.maxJsonBodyBytes);
    const plans = await repo.getPlans();
    const plan = plans.find((p) => p.id === body.planId && p.pricePen > 0);
    if (!plan) throw httpError.badRequest(MESSAGES.billing.invalidPlan);

    const paymentId = newId('pay');
    const isLiveMp = Boolean(config.mercadopago.accessToken);
    const cleanToken = String(body.token || '').trim().slice(0, 160);
    const cleanMethodId = String(body.paymentMethodId || '').trim().toLowerCase().slice(0, 40);

    if (isLiveMp && !cleanToken) {
      throw httpError.badRequest(MESSAGES.billing.missingToken);
    }
    if (isLiveMp && !cleanMethodId) {
      throw httpError.badRequest(MESSAGES.billing.missingPaymentMethod);
    }

    const storedMethod = isLiveMp
      ? (cleanMethodId === 'yape' ? 'yape' : `card:${cleanMethodId}`)
      : String(body.method || 'mercadopago').slice(0, 40);

    const candidateAffCode = normalizeGrowthCode(body.affiliateCode || user.referredBy || '');
    let appliedPartner = null;
    if (candidateAffCode) {
      const foundPartner = await repo.getAffiliatePartnerByCode(candidateAffCode);
      if (
        foundPartner &&
        foundPartner.active &&
        (!foundPartner.partnerEmail || foundPartner.partnerEmail.toLowerCase() !== user.email.toLowerCase())
      ) {
        appliedPartner = foundPartner;
      }
    }
    const bonusCredits = appliedPartner ? Number(appliedPartner.buyerBonusCredits || 0) : 0;
    const totalCreditsGranted = Number(plan.credits || 0) + bonusCredits;
    const commissionPen = appliedPartner
      ? Number(((Number(plan.pricePen || 0) * Number(appliedPartner.commissionPct || 0)) / 100).toFixed(2))
      : 0;
    const planDurationDays = resolvePlanDurationDays(plan);

    const payment = await repo.createPayment({
      id: paymentId,
      userId: user.id,
      userEmail: user.email,
      planId: plan.id,
      planName: plan.name,
      method: storedMethod,
      currency: 'PEN',
      amount: plan.pricePen,
      creditsGranted: totalCreditsGranted,
      referenceCode: String(body.referenceCode || '').slice(0, 100),
      affiliateCode: appliedPartner ? appliedPartner.code : '',
      commissionPen,
      durationDays: planDurationDays,
      status: 'pending',
      createdAt: new Date().toISOString()
    });

    if (!isLiveMp) {
      sendJson(req, res, 200, {
        payment,
        mode: 'pending_review',
        message: MESSAGES.billing.pendingReviewMessage
      }, config);
      return true;
    }

    const rawPayerEmail = String(body.payerEmail || user.email).trim().toLowerCase().slice(0, 254);
    const safePayerEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawPayerEmail) ? rawPayerEmail : user.email;
    const identificationType = String(body.identificationType || 'DNI').trim().toUpperCase().slice(0, 16);
    const identificationNumber = String(body.identificationNumber || '').replace(/[^A-Za-z0-9]/g, '').slice(0, 20);

    let mpResult;
    try {
      mpResult = await createMercadoPagoDirectPayment({
        plan,
        paymentId,
        idempotencyKey: paymentId,
        token: cleanToken,
        paymentMethodId: cleanMethodId,
        issuerId: body.issuerId,
        installments: body.installments,
        payerEmail: safePayerEmail,
        identificationType,
        identificationNumber,
        config
      });
    } catch (err) {
      console.error('[MP Checkout Directo red/timeout]', err?.message || err);
      await repo.reviewPayment(paymentId, 'reject').catch(() => {});
      throw new AppError(502, MESSAGES.billing.checkoutGatewayError, 'BAD_GATEWAY');
    }

    const mpData = mpResult.data || {};
    const mpPayId = mpData.id ? String(mpData.id).slice(0, 100) : '';
    if (mpPayId) {
      await repo.updatePaymentReference(paymentId, mpPayId).catch(() => {});
    }

    if (!mpResult.ok) {
      console.error('[MP Checkout Directo error HTTP]', mpResult.status, mpData.message || mpData.cause || mpData);
      await repo.reviewPayment(paymentId, 'reject', { referenceCode: mpPayId }).catch(() => {});
      const rejectedMsg = mpData.status_detail
        ? MESSAGES.billing.paymentRejectedByDetail(mpData.status_detail)
        : MESSAGES.billing.checkoutGatewayError;
      throw new AppError(422, rejectedMsg, 'PAYMENT_REJECTED');
    }

    if (mpData.status === 'approved') {
      const approved = await repo.reviewPayment(paymentId, 'approve', { referenceCode: mpPayId });
      const resolvedPayment = approved.payment || (await repo.findPaymentById(paymentId)) || payment;
      const rawUser = approved.user || (await repo.findUserById(user.id));
      const resolvedUser = sanitizeUser(rawUser);
      if (rawUser) {
        void sendTransactionalEmail({
          repo,
          config,
          kind: 'payment_approved',
          user: rawUser,
          amountLabel: `${resolvedPayment.currency || 'PEN'} ${Number(resolvedPayment.amount || 0).toFixed(2)}`
        });
      }
      realtime?.emitSync(user.id, 'billing');
      sendJson(req, res, 200, {
        payment: resolvedPayment,
        user: resolvedUser,
        approved: true,
        mpPaymentId: mpPayId,
        mpStatus: mpData.status,
        mode: 'mercadopago_direct',
        message: MESSAGES.billing.paymentApproved
      }, config);
      return true;
    }

    if (mpData.status === 'in_process' || mpData.status === 'pending') {
      sendJson(req, res, 200, {
        payment: { ...payment, referenceCode: mpPayId || payment.referenceCode },
        approved: false,
        mpPaymentId: mpPayId,
        mpStatus: mpData.status,
        mpStatusDetail: mpData.status_detail || '',
        mode: 'mercadopago_direct',
        message: MESSAGES.billing.paymentPending
      }, config);
      return true;
    }

    console.error('[MP Checkout Directo rechazado]', mpData.status, mpData.status_detail || '');
    await repo.reviewPayment(paymentId, 'reject', { referenceCode: mpPayId }).catch(() => {});
    throw new AppError(422, MESSAGES.billing.paymentRejectedByDetail(mpData.status_detail), 'PAYMENT_REJECTED');
  }

  if (req.method === 'POST' && pathname === '/api/billing/webhook/mercadopago') {
    const reqUrl = new URL(req.url, 'http://localhost');
    const body = await readJsonBody(req, config.maxJsonBodyBytes);
    const paymentId = reqUrl.searchParams.get('data.id') || body.data?.id;
    if (!paymentId) throw httpError.badRequest(MESSAGES.billing.missingPaymentId);
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(String(paymentId))) {
      throw httpError.badRequest(MESSAGES.billing.invalidPaymentIdFormat);
    }
    if (!verifyMercadoPagoSignature(req, paymentId, config)) {
      throw httpError.unauthorized(MESSAGES.billing.invalidWebhookSignature);
    }

    const mpToken = config.mercadopago.accessToken;
    if (mpToken) {
      const mpRes = await fetch(
        `https://api.mercadopago.com/v1/payments/${encodeURIComponent(String(paymentId))}`,
        {
          headers: { Authorization: `Bearer ${mpToken}` },
          signal: AbortSignal.timeout(config.externalTimeoutMs)
        }
      );
      if (!mpRes.ok) {
        throw new AppError(502, MESSAGES.billing.mpVerificationFailed(mpRes.status), 'BAD_GATEWAY');
      }
      const mpPay = await mpRes.json();
      if (mpPay.external_reference) {
        const stored = await repo.findPaymentById(mpPay.external_reference);
        if (stored) {
          const mpRef = mpPay.id ? String(mpPay.id).slice(0, 100) : String(paymentId);
          if (
            mpPay.status === 'approved' &&
            stored.status !== 'approved' &&
            stored.status !== 'refunded' &&
            Number(mpPay.transaction_amount) >= stored.amount &&
            String(mpPay.currency_id || '') === stored.currency
          ) {
            const reviewed = await repo.reviewPayment(mpPay.external_reference, 'approve', { referenceCode: mpRef });
            if (reviewed.payment) {
              if (reviewed.user) {
                void sendTransactionalEmail({
                  repo,
                  config,
                  kind: 'payment_approved',
                  user: reviewed.user,
                  amountLabel: `${reviewed.payment.currency || 'PEN'} ${Number(reviewed.payment.amount || 0).toFixed(2)}`
                });
              }
              realtime?.emitSync(reviewed.user?.id || stored.userId, 'billing');
            }
          } else if ((mpPay.status === 'rejected' || mpPay.status === 'cancelled') && stored.status === 'pending') {
            await repo.reviewPayment(mpPay.external_reference, 'reject', { referenceCode: mpRef });
            realtime?.emitSync(stored.userId, 'billing');
          } else if ((mpPay.status === 'refunded' || mpPay.status === 'charged_back') && stored.status !== 'refunded') {
            await repo.reviewPayment(mpPay.external_reference, 'refund', { referenceCode: mpRef });
            realtime?.emitSync(stored.userId, 'billing');
          }
        }
      }
    }

    sendJson(req, res, 200, { received: true }, config);
    return true;
  }

  return false;
}
