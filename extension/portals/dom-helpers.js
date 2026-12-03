import { SP_COPY } from '../shared/copy.es.js';

export const ALREADY_APPLIED_RE = /ya te postulaste|postulaci[oó]n enviada|postulaci[oó]n exitosa|ya est[aá]s postulado|ya te has postulado|te has postulado a la oferta|aviso postulado/i;
export const CLOSED_JOB_RE = /la empresa ya no recibe postulaciones|oferta (ha )?caducad[ao]|aviso finalizado|oferta cerrada|no est[aá] disponible/i;

export function cleanText(text) {
  return String(text || '')
    .replace(/[\uE000-\uF8FF\u200B\uFEFF\u202F]/g, '')
    .replace(/\u00A0/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function isDisabledByAncestor(el) {
  let node = el;
  while (node) {
    if (node.inert) return true;
    if (node.getAttribute?.('aria-disabled') === 'true') return true;
    if (node.tagName === 'FIELDSET' && node !== el && node.disabled) {
      const legend = node.querySelector(':scope > legend');
      if (!legend || !legend.contains(el)) return true;
    } else if (node.disabled === true && 'disabled' in node) {
      return true;
    }
    const parent = node.parentNode;
    node = parent instanceof ShadowRoot ? parent.host : (parent?.nodeType === 1 ? parent : null);
  }
  return false;
}

export function queryAllDeep(selector, root = document) {
  const results = [];
  const visit = (scope) => {
    try {
      results.push(...scope.querySelectorAll(selector));
    } catch {
      return;
    }
    for (const el of scope.querySelectorAll('*')) {
      if (el.shadowRoot) visit(el.shadowRoot);
    }
  };
  visit(root);
  return results;
}

export function findAccessibleActionButton(regex, root = document) {
  const candidates = queryAllDeep('button, a[role="button"], input[type="submit"], input[type="button"], [role="button"]', root);
  return candidates.find((el) => {
    if (!isElementVisible(el) || isDisabledByAncestor(el) || el.closest('header, nav')) return false;
    const label = cleanText(el.getAttribute('aria-label') || el.innerText || el.textContent || el.value);
    return label && label.length <= 48 && regex.test(label);
  }) || null;
}

export function getCookieValue(name) {
  const escaped = String(name || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = document.cookie.match(new RegExp(`(?:^|;\\s*)${escaped}=([^;]*)`));
  return match ? decodeURIComponent(match[1]) : null;
}

export function extractJobPostingJsonLd() {
  for (const script of document.querySelectorAll('script[type="application/ld+json"]')) {
    try {
      const parsed = JSON.parse(script.textContent || '{}');
      const items = Array.isArray(parsed) ? parsed : [parsed];
      const jobNode = items.find((item) => item && item['@type'] === 'JobPosting');
      if (jobNode) return jobNode;
    } catch {
      // Ignorar JSON-LD malformado de terceros
    }
  }
  return null;
}

export function isElementVisible(el) {
  if (!el) return false;
  const style = window.getComputedStyle(el);
  if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') return false;
  const rect = el.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0;
}

export function queryFirstVisible(selectors, root = document) {
  if (!selectors) return null;
  for (const s of String(selectors).split(',')) {
    const sel = s.trim();
    if (!sel) continue;
    try {
      const el = root.querySelector(sel);
      if (el && isElementVisible(el)) return el;
      const deepEl = queryAllDeep(sel, root).find((node) => isElementVisible(node));
      if (deepEl) return deepEl;
    } catch {
      // Ignorar selector remoto malformado sin romper el portal
    }
  }
  return null;
}

export function walkUpDetailContainer(anchorEl, { cardSelector, minLength = 120, fallbackSelector }) {
  if (!anchorEl) return null;
  let node = anchorEl.parentElement;
  let best = anchorEl.closest(fallbackSelector || 'main, section, div');
  while (node && node !== document.body) {
    if (cardSelector && node.querySelectorAll(cardSelector).length > 1) break;
    if (cleanText(node.innerText).length > minLength) best = node;
    node = node.parentElement;
  }
  return best;
}

export function selectJobByUrl(linkSelector, jobUrl) {
  const normalizedTarget = String(jobUrl || '').split('#')[0];
  const links = [...document.querySelectorAll(linkSelector)];
  const target = links.find((a) => a.href.split('#')[0] === normalizedTarget);
  if (!target) return false;
  target.scrollIntoView({ behavior: 'smooth', block: 'center' });
  target.click();
  return true;
}

export function clickElementSafely(btn, missingReason = SP_COPY.portals.applyBtnMissing) {
  if (!btn) return { clicked: false, reason: missingReason };
  btn.scrollIntoView({ behavior: 'smooth', block: 'center' });
  btn.click();
  return { clicked: true };
}

export function findSubmitActionButton(submitSelector, textRegex) {
  if (submitSelector) {
    for (const s of String(submitSelector).split(',')) {
      const sel = s.trim();
      if (!sel) continue;
      try {
        for (const el of queryAllDeep(sel)) {
          if (!isElementVisible(el) || isDisabledByAncestor(el) || el.closest('header, nav')) continue;
          const lbl = cleanText(el.getAttribute('aria-label') || el.innerText || el.textContent || el.value);
          if (el.getAttribute('type') === 'submit' || (textRegex && textRegex.test(lbl)) || !textRegex) {
            return el;
          }
        }
      } catch {
        // Ignorar selector inválido
      }
    }
  }
  return textRegex ? findAccessibleActionButton(textRegex) : null;
}

export function submitPortalForm(submitSelector, textRegex) {
  const btn = findSubmitActionButton(submitSelector, textRegex);
  if (!btn) return { submitted: false, reason: SP_COPY.portals.submitBtnMissing };
  btn.click();
  return { submitted: true };
}
