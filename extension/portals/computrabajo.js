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

const FORM_CONTAINERS = ['.box_apply', '#applyModal', 'form[action*="postular"]', '[role="dialog"]'];
const SEARCH_HEADING_RE = /^\d[\d.]*\s+ofertas?\s+de\s+trabajo/i;

function findApplyButton(config) {
  const sel = config?.selectors || {};
  const bySelector = queryFirstVisible(sel.applyButton);
  if (bySelector && !bySelector.closest('header, nav')) {
    const txt = cleanText(bySelector.innerText || bySelector.textContent || bySelector.value).toLowerCase();
    if (/(postular|aplicar)/i.test(txt) && txt.length <= 40) {
      return bySelector;
    }
  }

  const candidates = [...document.querySelectorAll('a, button, input[type="submit"], input[type="button"], [role="button"]')];
  return candidates.find((el) => {
    if (!isElementVisible(el) || el.closest('header, nav, article.box_offer')) return false;
    const txt = cleanText(el.innerText || el.textContent || el.value).toLowerCase();
    if (!txt || txt.length > 36) return false;
    return /^postular(me)?$/i.test(txt) || /^aplicar$/i.test(txt) || txt.includes('postularme');
  }) || null;
}

function findRightDetailPane(config, applyBtn = findApplyButton(config)) {
  const sel = config?.selectors || {};
  if (applyBtn) {
    const best = walkUpDetailContainer(applyBtn, {
      cardSelector: 'article.box_offer',
      minLength: 120,
      fallbackSelector: '.box_detail, main, section, div'
    });
    if (best) return best;
  }

  const markers = [...document.querySelectorAll('h2, h3, div, section')].filter((el) => {
    if (!isElementVisible(el) || el.closest('article.box_offer')) return false;
    const txt = cleanText(el.textContent);
    return /^descripci[oó]n de la oferta$/i.test(txt) || /^acerca de /i.test(txt);
  });

  if (markers.length) {
    const best = walkUpDetailContainer(markers[0], {
      cardSelector: 'article.box_offer',
      minLength: 150
    });
    if (best && best.querySelectorAll('article.box_offer').length <= 1) return best;
  }

  const fallback = queryFirstVisible(sel.jobDescription || '.box_detail, [div-link="offer-description"]');
  if (fallback && fallback.querySelectorAll('article.box_offer').length <= 1) return fallback;
  return null;
}

function extractTitleFromDetail(detailRoot, config) {
  const sel = config?.selectors || {};
  const configured = detailRoot ? queryFirstVisible(sel.jobTitle, detailRoot) : null;
  if (configured) {
    const txt = cleanText(configured.innerText || configured.textContent);
    if (txt && txt.length <= 140 && !SEARCH_HEADING_RE.test(txt)) return txt;
  }

  if (detailRoot) {
    const candidates = [...detailRoot.querySelectorAll('h1, h2, p.title_offer, a[class*="title"], [class*="title"], p.fs24, p.fwB')];
    for (const el of candidates) {
      if (!isElementVisible(el)) continue;
      const txt = cleanText(el.innerText || el.textContent);
      if (!txt || txt.length > 140) continue;
      if (SEARCH_HEADING_RE.test(txt)) continue;
      if (/^(resumen|descripci[oó]n de la oferta|requisitos|acerca de )/i.test(txt)) continue;
      return txt;
    }
  }

  const activeCard = document.querySelector('article.box_offer.active a.js-o-link, article.box_offer[class*="sel"] a.js-o-link');
  if (activeCard) return cleanText(activeCard.textContent);

  const firstCard = document.querySelector('article.box_offer a.js-o-link');
  if (firstCard) return cleanText(firstCard.textContent);

  return cleanText(document.title.split('|')[0].split('-')[0]);
}

function extractCompanyFromDetail(detailRoot, config) {
  const sel = config?.selectors || {};
  if (detailRoot) {
    const aboutHeading = [...detailRoot.querySelectorAll('h2, h3, p, strong')].find((el) =>
      /^acerca\s+de\s+/i.test(cleanText(el.textContent))
    );
    if (aboutHeading) {
      return cleanText(aboutHeading.textContent).replace(/^acerca\s+de\s+/i, '');
    }
    const compEl = queryFirstVisible(sel.companyName || 'a[href*="/empresas/"], .fc_aux a, a.dIB.fs16, [data-company]', detailRoot);
    if (compEl) return cleanText(compEl.textContent);
  }
  const activeComp = document.querySelector('article.box_offer.active .fc_aux a, article.box_offer.active p a');
  return cleanText(activeComp?.textContent || '');
}

export const computrabajoModule = {
  id: PORTALS.computrabajo.id,
  label: PORTALS.computrabajo.label,

  matchesHost(hostname) {
    return PORTALS.computrabajo.hostRegex.test(hostname);
  },

  detectPageState(config) {
    if (config?.enabled === false) return PAGE_STATES.PORTAL_DISABLED;
    const sel = config?.selectors || {};
    if (sel.captchaIndicators && queryFirstVisible(sel.captchaIndicators)) {
      return PAGE_STATES.CAPTCHA;
    }
    if (/\/login|ingresar|acceso/i.test(window.location.pathname)) {
      return PAGE_STATES.LOGIN_REQUIRED;
    }

    const applyBtn = findApplyButton(config);
    const detailRoot = findRightDetailPane(config, applyBtn);
    const detailTxt = detailRoot ? cleanText(detailRoot.innerText).slice(0, 1500) : '';
    const cards = document.querySelectorAll(sel.jobCards || 'article.box_offer');

    if (detailTxt && ALREADY_APPLIED_RE.test(detailTxt)) {
      return cards.length > 0 ? PAGE_STATES.SPLIT_VIEW : PAGE_STATES.APPLIED_CONFIRMATION;
    }

    const formFields = extractSemanticFormFields(FORM_CONTAINERS, { mutateDom: false });
    if (formFields.length > 0 && (/postular/i.test(window.location.href) || document.querySelector('[role="dialog"], .box_apply, #applyModal'))) {
      return PAGE_STATES.APPLY_FORM;
    }

    const hasApply = Boolean(applyBtn);
    if (cards.length > 0 && (hasApply || detailRoot)) {
      return PAGE_STATES.SPLIT_VIEW;
    }
    if (hasApply || /\/ofertas-de-trabajo\//i.test(window.location.pathname)) {
      return PAGE_STATES.JOB_DETAIL;
    }
    if (cards.length > 0) {
      return PAGE_STATES.SEARCH_LIST;
    }
    return PAGE_STATES.OTHER;
  },

  extractSearchList(config) {
    const sel = config?.selectors || {};
    const cards = [...document.querySelectorAll(sel.jobCards || 'article.box_offer')];
    const items = [];
    for (const card of cards) {
      const link = card.querySelector(sel.jobCardLink || 'a.js-o-link, h2 a');
      if (!link || !link.href) continue;
      items.push({
        jobId: card.getAttribute('data-id') || link.href,
        title: cleanText(link.textContent),
        company: cleanText(card.querySelector('.fc_aux a, p.fs16 a, a[href*="/empresas/"]')?.textContent || ''),
        snippet: cleanText(card.innerText).slice(0, 280),
        url: link.href
      });
    }
    return items;
  },

  selectJobInList(jobUrl) {
    return selectJobByUrl('article.box_offer a.js-o-link, article.box_offer h2 a', jobUrl);
  },

  extractJobDetail(config) {
    const detailRoot = findRightDetailPane(config);
    const title = extractTitleFromDetail(detailRoot, config);
    const company = extractCompanyFromDetail(detailRoot, config);
    const alreadyApplied = detailRoot
      ? ALREADY_APPLIED_RE.test(cleanText(detailRoot.innerText).slice(0, 1200))
      : false;

    const activeLink = document.querySelector('article.box_offer.active a.js-o-link, article.box_offer[class*="sel"] a.js-o-link');
    const url = activeLink?.href || window.location.href.split('#')[0];

    return {
      portal: PORTALS.computrabajo.id,
      url: url.split('#')[0],
      title,
      company,
      alreadyApplied,
      description: cleanText(detailRoot ? detailRoot.innerText : document.body.innerText).slice(0, 4500)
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
    return submitPortalForm(config?.selectors?.submitButton, /(enviar|postular|confirmar|finalizar)/i);
  }
};
