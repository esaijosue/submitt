import { PAGE_STATES, PORTALS } from '../shared/constants.js';
import { SP_COPY } from '../shared/copy.es.js';
import {
  ALREADY_APPLIED_RE,
  cleanText,
  clickElementSafely,
  isElementVisible,
  queryFirstVisible,
  selectJobByUrl,
  submitPortalForm,
  walkUpDetailContainer
} from './dom-helpers.js';
import { extractSemanticFormFields, fillSemanticFormFields } from './generic-form.js';

const FORM_CONTAINERS = ['[role="dialog"]', '#ficha-detalle form', 'form'];

function isSingleJobUrl() {
  return /\/empleos\/.+-\d+\.html/i.test(window.location.pathname);
}

function findApplyButton(config) {
  const sel = config?.selectors || {};
  const direct = queryFirstVisible(sel.applyButton || 'button[data-testid="apply-button"], button#postularme');
  if (direct && !direct.closest('header, nav') && !direct.disabled) {
    const directTxt = cleanText(direct.innerText || direct.textContent).toLowerCase();
    if (/(postular|aplicar)/i.test(directTxt)) return direct;
  }

  const targets = sel.applyButtonTextMatch || ['postularme', 'postular'];
  const buttons = [...document.querySelectorAll('button, a[role="button"]')];
  return buttons.find((b) => {
    if (!isElementVisible(b) || b.disabled || b.closest('header, nav')) return false;
    const txt = cleanText(b.innerText || b.textContent).toLowerCase();
    return txt.length <= 36 && targets.some((t) => txt === t || txt.startsWith(t));
  }) || null;
}

function findDetailContainer(config, applyBtn = null) {
  const sel = config?.selectors || {};
  if (isSingleJobUrl()) {
    return queryFirstVisible(sel.jobDescription || '#ficha-detalle, main') || document.body;
  }
  const btn = applyBtn ?? findApplyButton(config);
  if (btn) {
    const best = walkUpDetailContainer(btn, {
      cardSelector: 'a[href*="/empleos/"]',
      minLength: 120,
      fallbackSelector: '#ficha-detalle, main, section, div'
    });
    if (best) return best;
  }
  return queryFirstVisible(sel.jobDescription || '#ficha-detalle, main') || document.body;
}

function extractTitle(detailRoot, config) {
  const sel = config?.selectors || {};
  const candidates = [
    queryFirstVisible(sel.jobTitle || 'h1', detailRoot),
    queryFirstVisible('h1', detailRoot) || queryFirstVisible('h1'),
    queryFirstVisible('h2', detailRoot)
  ];
  for (const el of candidates) {
    const txt = cleanText(el?.textContent);
    if (txt && txt.length <= 150) return txt;
  }
  return cleanText(document.title.split(' - ')[0].split('|')[0]);
}

function extractCompany(detailRoot, config) {
  const sel = config?.selectors || {};
  const configured = queryFirstVisible(sel.companyName || 'a[href*="/empresas/"]', detailRoot) || queryFirstVisible('a[href*="/empresas/"]');
  if (configured) return cleanText(configured.textContent);

  const candidates = [...(detailRoot || document).querySelectorAll('h2, h3, span, p, a')];
  for (const el of candidates) {
    if (!isElementVisible(el)) continue;
    const txt = cleanText(el.textContent);
    if (!txt || txt.length > 70) continue;
    if (/calificaciones|seguir empresa|detalle del empleo|empleos relacionados|descripci[oó]n/i.test(txt)) continue;
    if (el.closest('header, nav')) continue;
    if (el.tagName === 'H3') return txt;
  }
  return '';
}

export const bumeranModule = {
  id: PORTALS.bumeran.id,
  label: PORTALS.bumeran.label,

  matchesHost(hostname) {
    return PORTALS.bumeran.hostRegex.test(hostname);
  },

  detectPageState(config) {
    if (config?.enabled === false) return PAGE_STATES.PORTAL_DISABLED;
    const sel = config?.selectors || {};
    if (sel.captchaIndicators && queryFirstVisible(sel.captchaIndicators)) {
      return PAGE_STATES.CAPTCHA;
    }
    if (/\/login|ingresar/i.test(window.location.pathname)) {
      return PAGE_STATES.LOGIN_REQUIRED;
    }

    const applyBtn = findApplyButton(config);
    const detailRoot = findDetailContainer(config, applyBtn);
    const detailTxt = cleanText(detailRoot.innerText).slice(0, 1500);
    const singlePage = isSingleJobUrl();

    if (ALREADY_APPLIED_RE.test(detailTxt)) {
      return singlePage ? PAGE_STATES.APPLIED_CONFIRMATION : PAGE_STATES.SPLIT_VIEW;
    }

    const formFields = extractSemanticFormFields(FORM_CONTAINERS, { mutateDom: false });
    if (formFields.length > 0 && (document.querySelector('[role="dialog"]') || /postul/i.test(window.location.href))) {
      return PAGE_STATES.APPLY_FORM;
    }

    const hasApply = Boolean(applyBtn);
    if (singlePage) return PAGE_STATES.JOB_DETAIL;

    const cards = document.querySelectorAll(sel.jobCards || 'a[href*="/empleos/"]');
    if (cards.length > 2 && hasApply) return PAGE_STATES.SPLIT_VIEW;
    if (hasApply) return PAGE_STATES.JOB_DETAIL;
    if (cards.length > 2) return PAGE_STATES.SEARCH_LIST;
    return PAGE_STATES.OTHER;
  },

  extractSearchList(config) {
    if (isSingleJobUrl()) return [];
    const sel = config?.selectors || {};
    const links = [...document.querySelectorAll(sel.jobCardLink || 'a[href*="/empleos/"]')];
    const seen = new Set();
    const items = [];
    for (const link of links) {
      if (!link.href || !/-\d+\.html/i.test(link.href)) continue;
      const url = link.href.split('#')[0];
      if (seen.has(url)) continue;
      seen.add(url);
      const card = link.closest('div[id], article, li') || link;
      items.push({
        jobId: url,
        title: cleanText(link.querySelector('h2, h3')?.textContent || link.textContent),
        company: cleanText(card.querySelector('a[href*="/empresas/"], h3')?.textContent || ''),
        snippet: cleanText(card.innerText).slice(0, 280),
        url
      });
    }
    return items;
  },

  selectJobInList(jobUrl) {
    return selectJobByUrl('a[href*="/empleos/"]', jobUrl);
  },

  extractJobDetail(config) {
    const detailRoot = findDetailContainer(config);
    const title = extractTitle(detailRoot, config);
    const company = extractCompany(detailRoot, config);
    const alreadyApplied = ALREADY_APPLIED_RE.test(cleanText(detailRoot.innerText).slice(0, 1200));

    return {
      portal: PORTALS.bumeran.id,
      url: window.location.href.split('#')[0],
      title,
      company,
      alreadyApplied,
      description: cleanText(detailRoot.innerText).slice(0, 4500)
    };
  },

  clickApply(config) {
    return clickElementSafely(findApplyButton(config), SP_COPY.portals.applyBtnMissing);
  },

  extractFormFields() {
    return extractSemanticFormFields(FORM_CONTAINERS, { mutateDom: true });
  },

  fillFormFields(answers) {
    return fillSemanticFormFields(answers);
  },

  submitForm(config) {
    return submitPortalForm(config?.selectors?.submitButton, /(enviar postulaci[oó]n|postularme|confirmar|enviar)/i);
  }
};
