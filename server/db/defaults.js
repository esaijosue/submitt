import crypto from 'node:crypto';
import { MESSAGES } from '../constants/messages.es.js';

export function normalizePhoneTail(rawPhone) {
  const digits = String(rawPhone || '').replace(/\D+/g, '');
  return digits.length >= 7 ? digits.slice(-9) : '';
}

export function buildCvFingerprint(rawText) {
  const normalized = String(rawText || '').replace(/\s+/g, ' ').trim().toLowerCase().slice(0, 4000);
  if (normalized.length < 80) return '';
  return crypto.createHash('sha256').update(normalized).digest('hex');
}

export const BOOTSTRAP_ADMIN_LIMITS = {
  fullName: MESSAGES.admin.defaultAdminName,
  role: 'admin',
  planId: 'pro_150',
  creditsBalance: 999,
  dailyLimit: 50
};

export const FIRST_USER_BOOTSTRAP_LIMITS = {
  role: 'admin',
  planId: 'pro_150',
  creditsBalance: 200,
  dailyLimit: 50
};

export const MAX_TELEMETRY_ALERTS = 50;
export const MAX_PREPARE_CACHE_ENTRIES = 500;
export const CREDIT_CYCLE_DAYS = 30;
export const CREDIT_CYCLE_MS = CREDIT_CYCLE_DAYS * 24 * 60 * 60 * 1000;
export const USER_REFERRAL_BONUS_CREDITS = 15;
export const USER_REFERRAL_MAX_PER_MONTH = 3;

export function generateShortCode(prefix = 'SUB', len = 6) {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.randomBytes(len);
  let body = '';
  for (let i = 0; i < len; i++) {
    body += alphabet[bytes[i] % alphabet.length];
  }
  const cleanPrefix = String(prefix || 'SUB').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10) || 'SUB';
  return `${cleanPrefix}-${body}`;
}

export function normalizeGrowthCode(raw) {
  return String(raw || '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 32);
}

export function resolvePlanDurationDays(plan) {
  if (!plan) return CREDIT_CYCLE_DAYS;
  if (Number.isFinite(Number(plan.durationDays)) && Number(plan.durationDays) > 0) {
    return Math.trunc(Number(plan.durationDays));
  }
  return plan.id === 'accelerator_250' ? 60 : CREDIT_CYCLE_DAYS;
}

export function computeCycleExpiryIso(fromMs = Date.now(), durationDays = CREDIT_CYCLE_DAYS) {
  const safeDays = Math.max(1, Math.min(365, Math.trunc(Number(durationDays) || CREDIT_CYCLE_DAYS)));
  return new Date(fromMs + safeDays * 24 * 60 * 60 * 1000).toISOString();
}

export function resolveExpiredCycle(user, freePlan, nowMs = Date.now()) {
  if (!user || user.role === 'admin' || !user.creditsExpiresAt) return null;
  const expiresMs = Date.parse(user.creditsExpiresAt);
  if (!Number.isFinite(expiresMs) || nowMs < expiresMs) return null;
  const dailyLimit = Number(freePlan?.dailyLimit ?? 10);
  return {
    planId: 'free',
    creditsBalance: 0,
    dailyLimit,
    creditsExpiresAt: computeCycleExpiryIso(nowMs)
  };
}

export function buildDefaultPreferences(config) {
  return {
    ...config.defaultPreferences,
    excludedKeywords: [...config.defaultPreferences.excludedKeywords]
  };
}

export function defaultPlans() {
  return [
    {
      id: 'free',
      name: 'Free',
      pricePen: 0,
      priceUsd: 0,
      credits: 10,
      dailyLimit: 10,
      billingType: 'once',
      description: 'Prueba de bienvenida única al crear tu cuenta.'
    },
    {
      id: 'pack_30',
      name: 'Starter',
      pricePen: 15,
      priceUsd: 4,
      credits: 60,
      dailyLimit: 15,
      billingType: 'monthly',
      description: 'Para postular a tu ritmo.'
    },
    {
      id: 'plus_90',
      name: 'Plus',
      pricePen: 25,
      priceUsd: 6.7,
      credits: 120,
      dailyLimit: 20,
      billingType: 'monthly',
      description: 'El equilibrio para buscar empleo.'
    },
    {
      id: 'pro_150',
      name: 'Pro',
      pricePen: 35,
      priceUsd: 9.3,
      credits: 180,
      dailyLimit: 30,
      durationDays: 30,
      billingType: 'monthly',
      description: 'Para búsqueda intensiva diaria.'
    },
    {
      id: 'accelerator_250',
      name: 'Pack Acelerador',
      pricePen: 79,
      priceUsd: 21,
      credits: 250,
      dailyLimit: 25,
      durationDays: 60,
      billingType: 'once',
      description: '250 postulaciones por 60 días + generador de CV formato ATS descargable.'
    }
  ];
}

export const DEFAULT_PORTAL_VERSION = 3;

export function defaultPortalConfigs(now = new Date().toISOString()) {
  return {
    computrabajo: {
      portal: 'computrabajo',
      label: 'Computrabajo',
      enabled: true,
      version: DEFAULT_PORTAL_VERSION,
      updatedAt: now,
      selectors: {
        jobCards: 'article.box_offer[data-offers-grid-offer-item-container], article.box_offer, article[data-id], .box_offer',
        jobCardLink: 'a.js-o-link, h2 a, a[href*="/ofertas-de-trabajo/"]',
        jobTitle: 'h1, [data-offers-grid-detail-container] p.title_offer, .title_offer, h1.fwB',
        companyName: '.fc_aux a, a.dIB.fs16, [data-company], .info_company a',
        jobDescription: '[data-offers-grid-detail-container], .box_detail, .bWord, div[div-link="offer-description"]',
        applyButton: '[data-apply-ac], [offer-detail-button], a#btn_apply, button#btn_apply, a.b_primary[href*="postular"], button.b_primary, [data-testid="apply-button"], a[onclick*="postular"]',
        submitButton: '[data-apply-ac-kq], [form-apply-kq] [type="submit"], button[type="submit"], input[type="submit"], button.b_primary',
        captchaIndicators: '.cf-turnstile, iframe[src*="challenges.cloudflare.com"], iframe[src*="recaptcha"], #cf-wrapper'
      }
    },
    bumeran: {
      portal: 'bumeran',
      label: 'Bumeran',
      enabled: true,
      version: DEFAULT_PORTAL_VERSION,
      updatedAt: now,
      selectors: {
        jobCards: '#listado-avisos a[href*="/empleos/"], [data-testid="job-card"], a[href*="/empleos/"]',
        jobCardLink: '#listado-avisos a[href*="/empleos/"], a[href*="/empleos/"]',
        jobTitle: '#ficha-detalle h1, #section-detalle h1, h1',
        companyName: '#ficha-detalle a[href*="/empresas/"], a[href*="/empresas/"], h2, [data-testid="company-name"]',
        jobDescription: '#ficha-detalle, #section-detalle, #descripcion-aviso, [data-testid="job-description"]',
        applyButton: '#section-postular-bar button, #pre-postular-bar button, button[data-testid="apply-button"], button#postularme',
        applyButtonTextMatch: ['postularme', 'postular', 'enviar postulación'],
        submitButton: 'button[form="form-preguntas"][type="submit"], #form-preguntas button[type="submit"], [role="dialog"] button[type="submit"]',
        captchaIndicators: '.cf-turnstile, iframe[src*="challenges.cloudflare.com"], iframe[src*="recaptcha"]'
      }
    }
  };
}

export function mergePortalConfigDefaults(existingMap = {}) {
  const fresh = defaultPortalConfigs();
  const merged = { ...(existingMap || {}) };
  let changed = false;

  for (const [key, defCfg] of Object.entries(fresh)) {
    const cur = merged[key];
    if (!cur) {
      merged[key] = defCfg;
      changed = true;
      continue;
    }
    if (Number(cur.version || 1) < DEFAULT_PORTAL_VERSION) {
      merged[key] = {
        ...cur,
        selectors: { ...cur.selectors, ...defCfg.selectors },
        version: DEFAULT_PORTAL_VERSION,
        updatedAt: new Date().toISOString()
      };
      changed = true;
    }
  }
  return { merged, changed };
}

export function defaultSettings(config) {
  return {
    usdToPen: config.usdToPen,
    llm: { ...config.llmDefaults }
  };
}

export function defaultMarketingConfig(config) {
  const rawFromMkt = String(config?.email?.fromMarketing || '').trim();
  const matchName = rawFromMkt.match(/^"?([^"<]+?)"?\s*<[^>]+>$/);
  const defaultSender = matchName?.[1]?.trim() || 'Submitt';
  return {
    id: 'default',
    automationEnabled: false,
    welcomeEmailEnabled: true,
    paymentEmailEnabled: true,
    trackingEnabled: true,
    cooldownHours: 72,
    dailySendCap: 100,
    senderName: defaultSender,
    replyToEmail: config?.email?.replyTo || 'hola@submittcv.com',
    updatedAt: new Date().toISOString()
  };
}

export function computeMetricsSummary(usageStats, paymentRevenuePen, totalUsers, usdToPen) {
  const totalCostUsd = Number(usageStats.totalCostUsd || 0);
  return {
    totalUsers: Number(totalUsers || 0),
    totalApplications: Number(usageStats.totalApplications || 0),
    totalInputTokens: Number(usageStats.totalInputTokens || 0),
    totalOutputTokens: Number(usageStats.totalOutputTokens || 0),
    totalCostUsd: Number(totalCostUsd.toFixed(6)),
    totalCostPen: Number((totalCostUsd * usdToPen).toFixed(4)),
    revenuePen: Number(paymentRevenuePen || 0)
  };
}
