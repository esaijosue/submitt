import crypto from 'node:crypto';
import { MESSAGES } from '../constants/messages.es.js';
import { AppError, httpError } from '../http/errors.js';
import { readJsonBody, sendJson } from '../http/response.js';
import { newId } from '../auth/password.js';
import { getAuthUser, timingSafeEqualHex } from '../auth/jwt.js';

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

  const manifest = `id:${paymentId};request-id:${reqId};ts:${parts.ts};`;
  const computed = crypto.createHmac('sha256', secret).update(manifest).digest('hex');
  return timingSafeEqualHex(computed, parts.v1);
}

async function createMercadoPagoDirectPayment({
  plan,
  paymentId,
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
      'X-Idempotency-Key': paymentId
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

    const payment = await repo.createPayment({
      id: paymentId,
      userId: user.id,
      userEmail: user.email,
      planId: plan.id,
      planName: plan.name,
      method: storedMethod,
      currency: 'PEN',
      amount: plan.pricePen,
      creditsGranted: plan.credits,
      referenceCode: String(body.referenceCode || '').slice(0, 100),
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

    const mpResult = await createMercadoPagoDirectPayment({
      plan,
      paymentId,
      token: cleanToken,
      paymentMethodId: cleanMethodId,
      issuerId: body.issuerId,
      installments: body.installments,
      payerEmail: safePayerEmail,
      identificationType,
      identificationNumber,
      config
    });

    const mpData = mpResult.data || {};
    if (!mpResult.ok) {
      console.error('[MP Checkout Directo error HTTP]', mpResult.status, mpData.message || mpData.cause || mpData);
      await repo.reviewPayment(paymentId, 'reject').catch(() => {});
      const detail = mpData.cause?.[0]?.description || mpData.message || MESSAGES.billing.checkoutGatewayError;
      throw new AppError(422, detail, 'PAYMENT_REJECTED');
    }

    if (mpData.status === 'approved') {
      const approved = await repo.reviewPayment(paymentId, 'approve');
      realtime?.emitSync(user.id, 'billing');
      sendJson(req, res, 200, {
        payment: approved.payment,
        user: approved.user,
        approved: true,
        mpPaymentId: String(mpData.id || ''),
        mpStatus: mpData.status,
        mode: 'mercadopago_direct',
        message: MESSAGES.billing.paymentApproved
      }, config);
      return true;
    }

    if (mpData.status === 'in_process' || mpData.status === 'pending') {
      sendJson(req, res, 200, {
        payment,
        approved: false,
        mpPaymentId: String(mpData.id || ''),
        mpStatus: mpData.status,
        mpStatusDetail: mpData.status_detail || '',
        mode: 'mercadopago_direct',
        message: MESSAGES.billing.paymentPending
      }, config);
      return true;
    }

    console.error('[MP Checkout Directo rechazado]', mpData.status, mpData.status_detail || '');
    await repo.reviewPayment(paymentId, 'reject').catch(() => {});
    throw new AppError(422, MESSAGES.billing.paymentRejectedByDetail(mpData.status_detail), 'PAYMENT_REJECTED');
  }

  if (req.method === 'POST' && pathname === '/api/billing/webhook/mercadopago') {
    const body = await readJsonBody(req, config.maxJsonBodyBytes);
    const paymentId = body.data?.id;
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
      if (mpPay.status === 'approved' && mpPay.external_reference) {
        const stored = await repo.findPaymentById(mpPay.external_reference);
        if (
          stored &&
          stored.status !== 'approved' &&
          Number(mpPay.transaction_amount) >= stored.amount &&
          String(mpPay.currency_id || stored.currency) === stored.currency
        ) {
          const reviewed = await repo.reviewPayment(mpPay.external_reference, 'approve');
          realtime?.emitSync(reviewed.user.id, 'billing');
        }
      }
    }

    sendJson(req, res, 200, { received: true }, config);
    return true;
  }

  return false;
}
