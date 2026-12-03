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

async function createMercadoPagoPreference({ plan, paymentId, userEmail, config }) {
  const mpRes = await fetch('https://api.mercadopago.com/checkout/preferences', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${config.mercadopago.accessToken}`
    },
    body: JSON.stringify({
      items: [
        {
          id: plan.id,
          title: `${MESSAGES.billing.checkoutTitlePrefix}${plan.name}`,
          quantity: 1,
          currency_id: 'PEN',
          unit_price: plan.pricePen
        }
      ],
      external_reference: paymentId,
      payer: { email: userEmail },
      back_urls: {
        success: `${config.appUrl}/account.html?payment=success`,
        failure: `${config.appUrl}/account.html?payment=failure`,
        pending: `${config.appUrl}/account.html?payment=pending`
      },
      auto_return: 'approved'
    }),
    signal: AbortSignal.timeout(config.externalTimeoutMs)
  });

  const mpData = await mpRes.json().catch(() => ({}));
  if (!mpRes.ok || !mpData.init_point) {
    throw new AppError(502, mpData.message || MESSAGES.billing.checkoutGatewayError, 'BAD_GATEWAY');
  }
  return mpData.init_point;
}

export async function handleBillingRoutes({ req, res, pathname, repo, config, checkoutLimiter }) {
  if (req.method === 'GET' && pathname === '/api/billing/plans') {
    sendJson(req, res, 200, { plans: await repo.getPlans() }, config);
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
    const method = String(body.method || 'mercadopago').slice(0, 40);
    const isLiveMp = Boolean(config.mercadopago.accessToken && method === 'mercadopago');

    const checkoutUrl = isLiveMp
      ? await createMercadoPagoPreference({ plan, paymentId, userEmail: user.email, config })
      : null;

    const payment = await repo.createPayment({
      id: paymentId,
      userId: user.id,
      userEmail: user.email,
      planId: plan.id,
      planName: plan.name,
      method,
      currency: 'PEN',
      amount: plan.pricePen,
      creditsGranted: plan.credits,
      referenceCode: String(body.referenceCode || '').slice(0, 100),
      status: 'pending',
      createdAt: new Date().toISOString()
    });

    if (checkoutUrl) {
      sendJson(req, res, 200, { payment, checkoutUrl, mode: 'mercadopago_live' }, config);
      return true;
    }

    sendJson(req, res, 200, {
      payment,
      mode: 'pending_review',
      message: MESSAGES.billing.pendingReviewMessage
    }, config);
    return true;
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
          Number(mpPay.transaction_amount) >= stored.amount &&
          String(mpPay.currency_id || stored.currency) === stored.currency
        ) {
          await repo.reviewPayment(mpPay.external_reference, 'approve');
        }
      }
    }

    sendJson(req, res, 200, { received: true }, config);
    return true;
  }

  return false;
}
