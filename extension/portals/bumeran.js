import { PAGE_STATES, PORTALS } from '../shared/constants.js';
import { SP_COPY } from '../shared/copy.es.js';
import {
  ALREADY_APPLIED_RE,
  CLOSED_JOB_RE,
  cleanText,
  clickElementSafely,
  extractJobPostingJsonLd,
  findAccessibleActionButton,
  findSubmitActionButton,
  getCookieValue,
  isDisabledByAncestor,
  isElementVisible,
  queryFirstVisible,
  selectJobByUrl,
  walkUpDetailContainer
} from './dom-helpers.js';
import { extractSemanticFormFields, fillSemanticFormFields } from './generic-form.js';

const MODAL_FORM_CONTAINERS = ['#form-preguntas', '#modal form', '[role="dialog"] form', '[role="dialog"]'];
const PRE_APPLY_CONTAINERS = ['#section-postular-bar', '#pre-postular-bar'];

function isSingleJobUrl() {
  return /\/empleos\/.+-\d+\.html/i.test(window.location.pathname);
}

function isBumeranLoggedOut() {
  if (/\/login|ingresar/i.test(window.location.pathname)) return true;
  const postularBar = document.querySelector('#section-postular-bar');
  if (postularBar && /para postularte vas a ingresar/i.test(cleanText(postularBar.innerText))) {
    return true;
  }
  const hasTokenCookie = Boolean(getCookieValue('token_auth_postulante'));
  if (!hasTokenCookie && !document.querySelector('#section-postular-bar button') && /iniciar sesi[oó]n|ingresar/i.test(cleanText(document.querySelector('header')?.innerText))) {
    return false;
  }
  return false;
}

function excludeBumeranNoiseInputs(el) {
  if (el.id === 'check-id') return true;
  const labelEl = el.id ? document.querySelector(`label[for="${CSS.escape(el.id)}"]`) : el.closest('label');
  const txt = cleanText(labelEl?.textContent || el.parentElement?.innerText || '');
  return /actualizar sueldo en mi cv/i.test(txt);
}

function findApplyButton(config) {
  const sel = config?.selectors || {};
  const direct = queryFirstVisible(sel.applyButton || '#section-postular-bar button, #pre-postular-bar button, button[data-testid="apply-button"], button#postularme');
  if (direct && !direct.closest('header, nav') && !isDisabledByAncestor(direct)) {
    const directTxt = cleanText(direct.innerText || direct.textContent).toLowerCase();
    if (/(postular|aplicar)/i.test(directTxt)) return direct;
  }

  const targets = sel.applyButtonTextMatch || ['postularme', 'postular'];
  const escaped = targets.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
  return findAccessibleActionButton(new RegExp(`^(?:${escaped})`, 'i'));
}

function findDetailContainer(config, applyBtn = null) {
  const sel = config?.selectors || {};
  if (isSingleJobUrl()) {
    return queryFirstVisible(sel.jobDescription || '#ficha-detalle, #section-detalle, main') || document.body;
  }
  const btn = applyBtn ?? findApplyButton(config);
  if (btn) {
    const best = walkUpDetailContainer(btn, {
      cardSelector: 'a[href*="/empleos/"]',
      minLength: 120,
      fallbackSelector: '#ficha-detalle, #section-detalle, main, section, div'
    });
    if (best) return best;
  }
  return queryFirstVisible(sel.jobDescription || '#ficha-detalle, #section-detalle, main') || document.body;
}

function buildStructuredDescription(detailRoot) {
  const sections = ['#encabezado-descripcion', '#descripcion-aviso', '#beneficios-aviso']
    .map((sel) => cleanText(document.querySelector(sel)?.innerText || ''))
    .filter(Boolean);
  if (sections.length) return sections.join('\n');
  return cleanText(detailRoot.innerText);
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
    if (isBumeranLoggedOut()) {
      return PAGE_STATES.LOGIN_REQUIRED;
    }

    const applyBtn = findApplyButton(config);
    const detailRoot = findDetailContainer(config, applyBtn);
    const detailTxt = cleanText(detailRoot.innerText).slice(0, 1500);
    const postularTxt = cleanText(document.querySelector('#section-postular-bar')?.innerText || '');
    const singlePage = isSingleJobUrl();

    if (queryFirstVisible('#moda-avisos-sugeridos') || CLOSED_JOB_RE.test(postularTxt) || (!applyBtn && singlePage && CLOSED_JOB_RE.test(detailTxt))) {
      return PAGE_STATES.JOB_CLOSED;
    }

    if (document.querySelector('[aria-label="Aviso postulado"]') || ALREADY_APPLIED_RE.test(postularTxt) || ALREADY_APPLIED_RE.test(detailTxt)) {
      return singlePage ? PAGE_STATES.APPLIED_CONFIRMATION : PAGE_STATES.SPLIT_VIEW;
    }

    const modalForm = queryFirstVisible('#form-preguntas, [role="dialog"] form');
    const modalFields = modalForm ? extractSemanticFormFields(MODAL_FORM_CONTAINERS, { mutateDom: false }) : [];
    if (modalFields.length > 0) {
      return PAGE_STATES.APPLY_FORM;
    }

    const hasApply = Boolean(applyBtn);
    if (singlePage) return PAGE_STATES.JOB_DETAIL;

    const cards = document.querySelectorAll(sel.jobCards || '#listado-avisos a[href*="/empleos/"], a[href*="/empleos/"]');
    if (cards.length > 2 && hasApply) return PAGE_STATES.SPLIT_VIEW;
    if (hasApply) return PAGE_STATES.JOB_DETAIL;
    if (cards.length > 2) return PAGE_STATES.SEARCH_LIST;
    return PAGE_STATES.OTHER;
  },

  getNextPageUrl() {
    const linkRel = document.querySelector('link[rel="next"], a[rel="next"]');
    if (linkRel?.href) return linkRel.href;
    const nextBtn = queryFirstVisible('#listado-avisos a[href*="page="][aria-label*="Siguiente"], a[aria-label="Siguiente"]');
    return nextBtn?.href || null;
  },

  extractSearchList(config) {
    if (isSingleJobUrl()) return [];
    const sel = config?.selectors || {};
    const links = [...document.querySelectorAll(sel.jobCardLink || '#listado-avisos a[href*="/empleos/"], a[href*="/empleos/"]')];
    const seen = new Set();
    const items = [];
    for (const link of links) {
      if (!link.href || !/-\d+\.html/i.test(link.href)) continue;
      const url = link.href.split('#')[0];
      if (seen.has(url)) continue;
      seen.add(url);
      const card = link.closest('div[id], article, li') || link;
      if (card.querySelector('[aria-label="Aviso postulado"]')) continue;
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
    const jsonLd = extractJobPostingJsonLd();
    const title = extractTitle(detailRoot, config) || cleanText(jsonLd?.title || '');
    const company = extractCompany(detailRoot, config) || cleanText(jsonLd?.hiringOrganization?.name || '');
    const postularTxt = cleanText(document.querySelector('#section-postular-bar')?.innerText || '');
    const alreadyApplied = Boolean(
      document.querySelector('[aria-label="Aviso postulado"]') ||
      ALREADY_APPLIED_RE.test(postularTxt) ||
      ALREADY_APPLIED_RE.test(cleanText(detailRoot.innerText).slice(0, 1200))
    );

    return {
      portal: PORTALS.bumeran.id,
      url: window.location.href.split('#')[0],
      title,
      company,
      alreadyApplied,
      description: cleanText(buildStructuredDescription(detailRoot) || jsonLd?.description || '').slice(0, 4500)
    };
  },

  findApplyTarget(config) {
    return findApplyButton(config);
  },

  clickApply(config) {
    return clickElementSafely(findApplyButton(config), SP_COPY.portals.applyBtnMissing);
  },

  extractFormFields() {
    const modalForm = queryFirstVisible('#form-preguntas, #modal form, [role="dialog"] form');
    if (modalForm) {
      return extractSemanticFormFields(MODAL_FORM_CONTAINERS, {
        mutateDom: true,
        excludeElement: excludeBumeranNoiseInputs
      });
    }

    const preApplyBar = queryFirstVisible('#section-postular-bar, #pre-postular-bar');
    if (!preApplyBar) return [];
    const preFields = extractSemanticFormFields(PRE_APPLY_CONTAINERS, {
      mutateDom: true,
      excludeElement: excludeBumeranNoiseInputs,
      markPreApply: true
    });
    return preFields.map((f) => ({
      ...f,
      type: /(sueldo|salario|bruto|num)/i.test(`${f.label} ${f.placeholder} ${preApplyBar.innerText}`) ? 'number' : f.type,
      label: (!f.label || f.label === SP_COPY.portals.defaultFieldLabel) ? SP_COPY.portals.bumeranSalaryLabel : f.label
    }));
  },

  fillFormFields(answers) {
    return fillSemanticFormFields(answers);
  },

  findSubmitTarget(config) {
    const modalSubmit = queryFirstVisible('button[form="form-preguntas"][type="submit"], #form-preguntas button[type="submit"], [role="dialog"] button[type="submit"]');
    if (modalSubmit && !isDisabledByAncestor(modalSubmit)) return modalSubmit;
    return findSubmitActionButton(config?.selectors?.submitButton, /(enviar postulaci[oó]n|responder|postularme|confirmar|enviar)/i);
  },

  submitForm(config) {
    const target = this.findSubmitTarget(config);
    if (!target) return { submitted: false, reason: SP_COPY.portals.submitBtnMissing };
    target.click();
    return { submitted: true };
  }
};
