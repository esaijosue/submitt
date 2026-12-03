import { MESSAGES } from '../constants/messages.es.js';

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
      name: 'Prueba gratuita',
      pricePen: 0,
      priceUsd: 0,
      credits: 5,
      dailyLimit: 5,
      billingType: 'one_time',
      description: '5 postulaciones asistidas para probar con tu CV real.'
    },
    {
      id: 'pack_30',
      name: 'Pack 30 postulaciones',
      pricePen: 15,
      priceUsd: 4,
      credits: 30,
      dailyLimit: 20,
      billingType: 'one_time',
      description: 'Pago único por Yape o tarjeta vía Mercado Pago. No caducan.'
    },
    {
      id: 'pro_150',
      name: 'Plan Activo (150/mes)',
      pricePen: 35,
      priceUsd: 9.5,
      credits: 150,
      dailyLimit: 30,
      billingType: 'monthly',
      description: 'Ideal si postulas a diario en Computrabajo y Bumeran.'
    }
  ];
}

export const DEFAULT_PORTAL_VERSION = 2;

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
        submitButton: 'button[form="form-preguntas"][type="submit"], #form-preguntas button[type="submit"], #section-postular-bar button, button[type="submit"]',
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
