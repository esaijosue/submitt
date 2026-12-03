import { SP_COPY } from '../shared/copy.es.js';

export const ALREADY_APPLIED_RE = /ya te postulaste|postulaci[oó]n enviada|postulaci[oó]n exitosa|ya est[aá]s postulado|ya te has postulado/i;

export function cleanText(text) {
  return String(text || '').replace(/\s+/g, ' ').trim();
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

export function submitPortalForm(submitSelector, textRegex) {
  let btn = queryFirstVisible(submitSelector);
  if (!btn) {
    const candidates = [...document.querySelectorAll('button, input[type="submit"]')];
    btn = candidates.find((el) => {
      if (!isElementVisible(el) || el.closest('header, nav')) return false;
      const txt = cleanText(el.innerText || el.textContent || el.value);
      return textRegex.test(txt);
    });
  }
  if (!btn) return { submitted: false, reason: SP_COPY.portals.submitBtnMissing };
  btn.click();
  return { submitted: true };
}
