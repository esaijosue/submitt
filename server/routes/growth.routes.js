import { MESSAGES } from '../constants/messages.es.js';
import { httpError } from '../http/errors.js';
import { readJsonBody, sendJson } from '../http/response.js';
import { getClientIp } from '../http/rate-limit.js';
import { getAuthUser, sanitizeUser } from '../auth/jwt.js';
import { normalizeGrowthCode, resolvePlanDurationDays } from '../db/defaults.js';
import { resolveEmailPublicOrigin } from '../marketing/origin.js';
import { isEmailConfigured, sendEmail } from '../email/mailer.js';
import { invalidateAdminOverviewCache } from './admin.routes.js';

const VOUCHER_REDEEM_ERRORS = {
  not_found: () => httpError.notFound(MESSAGES.growth.voucherNotFound),
  already_redeemed: () => httpError.conflict(MESSAGES.growth.voucherAlreadyRedeemed),
  batch_duplicate: () => httpError.conflict(MESSAGES.growth.voucherBatchDuplicate)
};

export async function handleGrowthRoutes({ req, res, pathname, repo, config, realtime, authLimiter, checkoutLimiter }) {
  if (req.method === 'GET' && pathname === '/api/growth/code') {
    const reqUrl = new URL(req.url || '/', 'http://localhost');
    const code = normalizeGrowthCode(reqUrl.searchParams.get('code') || '');
    if (!code) {
      sendJson(req, res, 200, { valid: false }, config);
      return true;
    }
    const partner = await repo.getAffiliatePartnerByCode(code);
    if (partner && partner.active) {
      sendJson(req, res, 200, {
        valid: true,
        kind: 'affiliate',
        code: partner.code,
        partnerName: partner.partnerName,
        buyerBonusCredits: Number(partner.buyerBonusCredits || 0)
      }, config);
      return true;
    }
    sendJson(req, res, 200, { valid: false }, config);
    return true;
  }

  if (req.method === 'POST' && pathname === '/api/growth/inquiry') {
    authLimiter?.consume(`growth:inq:${getClientIp(req, config)}`);
    const body = await readJsonBody(req, config.maxJsonBodyBytes);
    const name = String(body.name || '').trim();
    const email = String(body.email || '').trim().toLowerCase();
    if (name.length < 2 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw httpError.badRequest(MESSAGES.growth.invalidInquiryPayload);
    }

    const row = await repo.createPartnerInquiry({
      type: String(body.type || 'b2b'),
      name,
      email,
      phone: body.phone,
      orgName: body.orgName,
      volume: body.volume,
      message: body.message
    });

    if (isEmailConfigured(config) && config.email?.replyTo) {
      const subj = `[Submitt Alianzas · ${row.type}] ${row.orgName || row.name}`;
      const txt = `Tipo: ${row.type}\nNombre: ${row.name}\nOrg: ${row.orgName || '-'}\nCorreo: ${row.email}\nWhatsApp: ${row.phone || '-'}\nVolumen: ${row.volume || '-'}\nMensaje: ${row.message || '-'}`;
      void sendEmail({
        config,
        to: config.email.replyTo,
        subject: subj,
        text: txt,
        html: `<pre>${txt.replace(/[<>&]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' }[c]))}</pre>`
      }).catch(() => {});
    }

    invalidateAdminOverviewCache(repo);
    sendJson(req, res, 201, { ok: true, inquiry: row }, config);
    return true;
  }

  if (req.method === 'GET' && pathname === '/api/growth/referral-summary') {
    const user = await getAuthUser(req, repo, config.jwtSecret);
    if (!user) throw httpError.unauthorized();
    const summary = await repo.getUserReferralSummary(user.id);
    const publicBase = resolveEmailPublicOrigin(config);
    sendJson(req, res, 200, {
      ...summary,
      shareUrl: summary?.referralCode ? `${publicBase}/?ref=${encodeURIComponent(summary.referralCode)}` : publicBase
    }, config);
    return true;
  }

  if (req.method === 'POST' && pathname === '/api/billing/redeem-voucher') {
    const user = await getAuthUser(req, repo, config.jwtSecret);
    if (!user) throw httpError.unauthorized();
    checkoutLimiter?.consume(`voucher:${user.id}`);

    const body = await readJsonBody(req, config.maxJsonBodyBytes);
    const code = normalizeGrowthCode(body.code || '');
    const out = await repo.redeemVoucher({ code, userId: user.id });
    if (out?.error && VOUCHER_REDEEM_ERRORS[out.error]) {
      throw VOUCHER_REDEEM_ERRORS[out.error]();
    }

    invalidateAdminOverviewCache(repo);
    realtime?.emitSync?.(user.id, 'billing');
    sendJson(req, res, 200, {
      ok: true,
      voucher: out.voucher,
      user: sanitizeUser(out.user)
    }, config);
    return true;
  }

  if (!pathname.startsWith('/api/admin/growth')) {
    return false;
  }

  const admin = await getAuthUser(req, repo, config.jwtSecret);
  if (!admin) {
    throw httpError.unauthorized();
  }
  if (admin.role !== 'admin') {
    throw httpError.forbidden();
  }

  if (req.method === 'GET' && pathname === '/api/admin/growth/overview') {
    const [affiliatePartners, voucherBatches, partnerInquiries] = await Promise.all([
      repo.listAffiliatePartnersWithStats(),
      repo.listVoucherBatches(),
      repo.listPartnerInquiries(60)
    ]);
    sendJson(req, res, 200, { affiliatePartners, voucherBatches, partnerInquiries }, config);
    return true;
  }

  if (req.method === 'POST' && pathname === '/api/admin/growth/affiliates') {
    const body = await readJsonBody(req, config.maxJsonBodyBytes);
    const code = normalizeGrowthCode(body.code || '');
    const partnerName = String(body.partnerName || '').trim();
    if (code.length < 3 || partnerName.length < 2) {
      throw httpError.badRequest(MESSAGES.growth.invalidAffiliatePayload);
    }
    const partner = await repo.upsertAffiliatePartner({
      code,
      partnerName,
      partnerEmail: body.partnerEmail,
      partnerPhone: body.partnerPhone,
      commissionPct: Number.isFinite(Number(body.commissionPct)) ? Math.max(0, Math.min(80, Number(body.commissionPct))) : 30,
      buyerBonusCredits: Number.isFinite(Number(body.buyerBonusCredits)) ? Number(body.buyerBonusCredits) : 10,
      active: body.active !== false
    });
    invalidateAdminOverviewCache(repo);
    sendJson(req, res, 200, { partner }, config);
    return true;
  }

  if (req.method === 'POST' && /^\/api\/admin\/growth\/affiliates\/[^/]+\/mark-paid$/.test(pathname)) {
    const rawCode = decodeURIComponent(pathname.split('/')[5] || '');
    const partner = await repo.getAffiliatePartnerByCode(rawCode);
    if (!partner) throw httpError.notFound(MESSAGES.growth.affiliateNotFound);
    const out = await repo.markAffiliateCommissionsPaid(partner.code);
    invalidateAdminOverviewCache(repo);
    sendJson(req, res, 200, out, config);
    return true;
  }

  if (req.method === 'POST' && pathname === '/api/admin/growth/vouchers') {
    const body = await readJsonBody(req, config.maxJsonBodyBytes);
    const batchName = String(body.batchName || '').trim();
    const planId = String(body.planId || 'plus_90').trim();
    const count = Math.trunc(Number(body.count || 0));
    const plans = await repo.getPlans();
    const plan = plans.find((p) => p.id === planId && p.pricePen > 0);
    if (!batchName || !plan || !Number.isFinite(count) || count < 1 || count > 200) {
      throw httpError.badRequest(MESSAGES.growth.invalidVoucherPayload);
    }
    const durationDays = Number.isFinite(Number(body.durationDays))
      ? Math.max(7, Math.min(365, Math.trunc(Number(body.durationDays))))
      : resolvePlanDurationDays(plan);

    const created = await repo.createVoucherBatch({
      batchName,
      partnerOrg: body.partnerOrg || '',
      planId: plan.id,
      creditsAmount: plan.credits,
      dailyLimit: plan.dailyLimit,
      durationDays,
      count,
      codePrefix: body.codePrefix || 'B2B'
    });
    invalidateAdminOverviewCache(repo);
    sendJson(req, res, 201, { batchName, count: created.length, vouchers: created }, config);
    return true;
  }

  if (req.method === 'GET' && /^\/api\/admin\/growth\/vouchers\/[^/]+$/.test(pathname)) {
    const batchName = decodeURIComponent(pathname.slice('/api/admin/growth/vouchers/'.length));
    const vouchers = await repo.listVouchersByBatch(batchName);
    sendJson(req, res, 200, { batchName, vouchers }, config);
    return true;
  }

  return false;
}
