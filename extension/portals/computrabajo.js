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
  isDisabledByAncestor,
  isElementVisible,
  queryFirstVisible,
  selectJobByUrl,
  submitPortalForm,
  walkUpDetailContainer
} from './dom-helpers.js';
import { extractSemanticFormFields, fillSemanticFormFields } from './generic-form.js';

const FORM_CONTAINERS = [
  '[data-offers-grid-apply-container]:not(.hide)',
  '[form-apply-kq]',
  '#popup-apply',
  '[popup-apply-overlay]:not(.hide)',
  '.box_apply',
  '#applyModal',
  'form[action*="postular"]',
  '[role="dialog"]'
];
const SEARCH_HEADING_RE = /^\d[\d.]*\s+ofertas?\s+de\s+trabajo/i;

function isLoginOverlayOpen() {
  const overlay = document.querySelector('[data-access-overlay]:not(.hide), [access-popup-container]:not(.hide), #partial-popup-access');
  return Boolean(overlay && isElementVisible(overlay));
}

function isDetailApplied(detailRoot, detailTxt) {
  if (detailTxt && ALREADY_APPLIED_RE.test(detailTxt)) return true;
  if (queryFirstVisible('[offer-detail-applied]:not(.hide), [data-offers-grid-box-detail-show-applied-container]:not(.hide), #tagsave:not(.hide)')) {
    return true;
  }
  const activeAppliedTag = document.querySelector('article.box_offer.sel [applied-offer-tag]:not(.hide)');
  return Boolean(activeAppliedTag && isElementVisible(activeAppliedTag));
}

function findApplyButton(config) {
  const sel = config?.selectors || {};
  const prioritized = queryFirstVisible(
    sel.applyButton || '[data-apply-ac], [offer-detail-button], a#btn_apply, button#btn_apply'
  );
  if (prioritized && !isDisabledByAncestor(prioritized) && !prioritized.closest('header, nav, article.box_offer')) {
    const txt = cleanText(prioritized.innerText || prioritized.textContent || prioritized.value).toLowerCase();
    if (/(postular|aplicar)/i.test(txt) && txt.length <= 40) {
      return prioritized;
    }
  }

  return findAccessibleActionButton(/(^postular(me)?$|^aplicar$|postularme)/i);
}

function findRightDetailPane(config, applyBtn = findApplyButton(config)) {
  const sel = config?.selectors || {};
  const visibleGridDetail = queryFirstVisible('[data-offers-grid-detail-container]:not(.hide)');
  if (visibleGridDetail && cleanText(visibleGridDetail.innerText).length > 80) {
    return visibleGridDetail;
  }

  if (applyBtn) {
    const best = walkUpDetailContainer(applyBtn, {
      cardSelector: 'article.box_offer',
      minLength: 120,
      fallbackSelector: '[data-offers-grid-detail-container], .box_detail, main, section, div'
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
  const activeComp = document.querySelector('article.box_offer.sel .fc_aux a, article.box_offer.sel p a, article.box_offer.active .fc_aux a');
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
    if (/\/login|ingresar|acceso/i.test(window.location.pathname) || isLoginOverlayOpen()) {
      return PAGE_STATES.LOGIN_REQUIRED;
    }

    const applyBtn = findApplyButton(config);
    const detailRoot = findRightDetailPane(config, applyBtn);
    const detailTxt = detailRoot ? cleanText(detailRoot.innerText).slice(0, 1500) : '';
    const cards = document.querySelectorAll(sel.jobCards || 'article.box_offer');

    if (detailTxt && CLOSED_JOB_RE.test(detailTxt) && !applyBtn) {
      return PAGE_STATES.JOB_CLOSED;
    }

    if (isDetailApplied(detailRoot, detailTxt)) {
      return cards.length > 0 ? PAGE_STATES.SPLIT_VIEW : PAGE_STATES.APPLIED_CONFIRMATION;
    }

    const formFields = extractSemanticFormFields(FORM_CONTAINERS, { mutateDom: false });
    const kqVisible = Boolean(queryFirstVisible('[data-offers-grid-apply-container]:not(.hide), [form-apply-kq], #popup-apply, [role="dialog"], .box_apply, #applyModal'));
    if (formFields.length > 0 && (/postular/i.test(window.location.href) || kqVisible)) {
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

  isLoadingDetail() {
    const loader = document.querySelector('[data-offers-grid-loading-container]');
    return Boolean(loader && !loader.classList.contains('hide') && isElementVisible(loader));
  },

  getNextPageUrl() {
    const nextAnchor = queryFirstVisible('.pag_numeric a.b_next, a[rel="next"]');
    if (nextAnchor?.href) return nextAnchor.href;
    const nextSpan = document.querySelector('.pag_numeric [data-path][title="Siguiente"], span.buildLink[data-path][title="Siguiente"]');
    const dataPath = nextSpan?.getAttribute('data-path');
    return dataPath ? new URL(dataPath, window.location.origin).href : null;
  },

  extractSearchList(config) {
    const sel = config?.selectors || {};
    const cards = [...document.querySelectorAll(sel.jobCards || 'article.box_offer')];
    const items = [];
    for (const card of cards) {
      const link = card.querySelector(sel.jobCardLink || 'a.js-o-link, h2 a');
      if (!link || !link.href) continue;
      const appliedTag = card.querySelector('[applied-offer-tag]');
      if (appliedTag && !appliedTag.classList.contains('hide')) continue;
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
    const hiddenDetailBox = document.querySelector('[data-offers-grid-detail-container]');
    const detailRoot = findRightDetailPane(config) || hiddenDetailBox;
    const jsonLd = extractJobPostingJsonLd();
    const activeCardTitle = document.querySelector('article.box_offer.sel a.js-o-link, article.box_offer.active a.js-o-link')?.textContent;
    const title = cleanText(activeCardTitle || '') || extractTitleFromDetail(detailRoot, config) || cleanText(jsonLd?.title || '');
    const company = extractCompanyFromDetail(detailRoot, config) || cleanText(jsonLd?.hiringOrganization?.name || '');
    const rawDetailText = hiddenDetailBox && hiddenDetailBox.classList.contains('hide')
      ? cleanText(hiddenDetailBox.textContent)
      : cleanText(detailRoot?.innerText || detailRoot?.textContent || '');
    const alreadyApplied = isDetailApplied(detailRoot, rawDetailText.slice(0, 1200));

    const activeLink = document.querySelector('article.box_offer.sel a.js-o-link, article.box_offer.active a.js-o-link');
    const url = activeLink?.href || window.location.href.split('#')[0];

    return {
      portal: PORTALS.computrabajo.id,
      url: url.split('#')[0],
      title,
      company,
      alreadyApplied,
      description: cleanText(rawDetailText || jsonLd?.description || document.body.innerText).slice(0, 4500)
    };
  },

  findApplyTarget(config) {
    return findApplyButton(config);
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

  findSubmitTarget(config) {
    const kqFinalBtn = queryFirstVisible('[data-apply-ac-kq], [form-apply-kq] [type="submit"], #popup-apply [type="submit"]');
    if (kqFinalBtn && !isDisabledByAncestor(kqFinalBtn)) return kqFinalBtn;

    const applyBox = queryFirstVisible('[data-offers-grid-apply-container]:not(.hide), [form-apply-kq]');
    if (applyBox) {
      const visibleInput = [...applyBox.querySelectorAll('textarea, input[type="text"], input:not([type])')]
        .find((inp) => isElementVisible(inp) && !isDisabledByAncestor(inp));
      if (visibleInput) {
        let cur = visibleInput.parentElement;
        while (cur && cur !== applyBox.parentElement) {
          const chatSubmit = [...cur.querySelectorAll('button, a, [role="button"], span[class*="btn"], span[class*="send"], svg')]
            .map((node) => (node.tagName.toLowerCase() === 'svg' ? (node.closest('button, a, [role="button"], span, div') || node) : node))
            .find((btn) => {
              if (!isElementVisible(btn) || isDisabledByAncestor(btn)) return false;
              if (btn.matches('[back-show-detail-container-click], [close-popup-apply], .i_close')) return false;
              if (btn.contains(visibleInput) || visibleInput.contains(btn)) return false;
              const rect = btn.getBoundingClientRect();
              return rect.width > 16 && rect.height > 16 && rect.width <= 180;
            });
          if (chatSubmit) return chatSubmit;
          cur = cur.parentElement;
        }
      }
    }

    return findSubmitActionButton(
      config?.selectors?.submitButton || '[data-apply-ac-kq], [form-apply-kq] [type="submit"], #popup-apply [type="submit"]',
      /(enviar|postular|confirmar|finalizar|siguiente|continuar)/i
    );
  },

  submitForm(config) {
    const target = this.findSubmitTarget(config);
    if (!target) return { submitted: false, reason: SP_COPY.portals.submitBtnMissing };
    target.click();
    return { submitted: true };
  }
};
