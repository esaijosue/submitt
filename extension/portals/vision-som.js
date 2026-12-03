import { cleanText, isDisabledByAncestor, isElementVisible, queryAllDeep } from './dom-helpers.js';
import { fillAriaCombobox, setNativeValue } from './generic-form.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const SOM_SVG_ID = 'submitt-som-svg';
const SOM_CSS_ID = 'submitt-som-css';
const MAX_SOM_ELEMENTS = 45;

const SOM_SELECTOR = [
  'textarea',
  'input:not([type="hidden"])',
  'select',
  'button',
  'a[role="button"]',
  '[role="button"]',
  '[role="submit"]',
  '[role="radio"]',
  '[role="checkbox"]',
  '[role="switch"]',
  '[role="combobox"]',
  '[role="option"]',
  '[contenteditable="true"]',
  '[aria-haspopup="listbox"]',
  '[data-apply-ac]',
  '[data-apply-ac-kq]',
  '[form-apply-kq] svg',
  '[data-offers-grid-apply-container] svg'
].join(', ');

function ensureSomStylesheet() {
  if (document.getElementById(SOM_CSS_ID)) return;
  const link = document.createElement('link');
  link.id = SOM_CSS_ID;
  link.rel = 'stylesheet';
  link.href = chrome.runtime.getURL('portals/vision-som.css');
  (document.head || document.documentElement).appendChild(link);
}

function normalizeCandidateTarget(node) {
  if (node.tagName.toLowerCase() === 'svg') {
    const host = node.closest('button, a, [role="button"], span, div');
    if (host && host.getBoundingClientRect().width <= 180) return host;
  }
  return node;
}

/**
 * Hit-test check modeled on Nanobrowser `hitAccepts`: verifies the element (or a descendant / label)
 * is actually reachable at its visual center so modal backdrops or covered controls do not pollute SoM.
 */
function isHitTestable(el, rect) {
  const cx = Math.min(window.innerWidth - 1, Math.max(0, rect.left + rect.width / 2));
  const cy = Math.min(window.innerHeight - 1, Math.max(0, rect.top + rect.height / 2));
  const hit = document.elementFromPoint(cx, cy);
  if (!hit) return false;
  if (el === hit || el.contains(hit) || hit.contains(el)) return true;
  if (hit.tagName === 'LABEL' && hit.control === el) return true;
  const closestLabel = hit.closest?.('label');
  return Boolean(closestLabel && closestLabel.control === el);
}

function collectInteractiveElements() {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const seen = new Set();
  const list = [];

  for (const raw of queryAllDeep(SOM_SELECTOR, document)) {
    const el = normalizeCandidateTarget(raw);
    if (seen.has(el)) continue;
    seen.add(el);

    if (!isElementVisible(el) || isDisabledByAncestor(el)) continue;
    if (el.closest('header, nav')) continue;
    if (el.matches('[back-show-detail-container-click], [close-popup-apply], .i_close')) continue;

    const rect = el.getBoundingClientRect();
    if (rect.width < 12 || rect.height < 12) continue;
    if (rect.bottom < 0 || rect.top > vh || rect.right < 0 || rect.left > vw) continue;
    if (!isHitTestable(el, rect)) continue;

    list.push({ el, rect });
    if (list.length >= MAX_SOM_ELEMENTS) break;
  }
  return list;
}

export function captureSomPageDigest() {
  const h1 = cleanText(document.querySelector('h1')?.textContent || '').slice(0, 120);
  const bodySnippet = cleanText(document.body?.innerText || '').slice(0, 1000);
  return {
    url: window.location.href,
    title: cleanText(document.title),
    heading: h1,
    bodySnippet
  };
}

export function unmountSomOverlay(clearRefs = false) {
  document.getElementById(SOM_SVG_ID)?.remove();
  if (clearRefs) {
    for (const el of queryAllDeep('[data-submitt-som]', document)) {
      delete el.dataset.submittSom;
    }
  }
}

export function mountSomOverlay() {
  unmountSomOverlay(true);
  ensureSomStylesheet();

  const items = collectInteractiveElements();
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.id = SOM_SVG_ID;
  svg.setAttribute('class', 'submitt-som-svg');
  svg.setAttribute('viewBox', `0 0 ${window.innerWidth} ${window.innerHeight}`);

  const meta = [];
  items.forEach(({ el, rect }, index) => {
    const idx = index + 1;
    el.dataset.submittSom = String(idx);

    const rx = Math.max(0, Math.round(rect.left));
    const ry = Math.max(0, Math.round(rect.top));
    const rw = Math.round(rect.width);
    const rh = Math.round(rect.height);

    const box = document.createElementNS(SVG_NS, 'rect');
    box.setAttribute('class', 'submitt-som-rect');
    box.setAttribute('x', String(rx));
    box.setAttribute('y', String(ry));
    box.setAttribute('width', String(rw));
    box.setAttribute('height', String(rh));
    box.setAttribute('rx', '4');

    const pillW = idx >= 10 ? 22 : 18;
    const pillH = 16;
    const pillX = rx;
    const pillY = Math.max(0, ry - 2);

    const pill = document.createElementNS(SVG_NS, 'rect');
    pill.setAttribute('class', 'submitt-som-pill');
    pill.setAttribute('x', String(pillX));
    pill.setAttribute('y', String(pillY));
    pill.setAttribute('width', String(pillW));
    pill.setAttribute('height', String(pillH));
    pill.setAttribute('rx', '4');

    const label = document.createElementNS(SVG_NS, 'text');
    label.setAttribute('class', 'submitt-som-text');
    label.setAttribute('x', String(pillX + pillW / 2));
    label.setAttribute('y', String(pillY + pillH / 2));
    label.textContent = String(idx);

    svg.appendChild(box);
    svg.appendChild(pill);
    svg.appendChild(label);

    meta.push({
      idx,
      tag: el.tagName.toLowerCase(),
      type: el.getAttribute('type') || '',
      role: el.getAttribute('role') || '',
      text: cleanText(el.innerText || el.textContent || el.getAttribute('aria-label') || '').slice(0, 80),
      placeholder: cleanText(el.getAttribute('placeholder') || '').slice(0, 60),
      value: cleanText(el.value || (el.isContentEditable ? el.textContent : '') || '').slice(0, 60)
    });
  });

  document.documentElement.appendChild(svg);
  return { elements: meta, digest: captureSomPageDigest() };
}

function readBackValue(el) {
  if (el.type === 'checkbox' || el.type === 'radio') return String(Boolean(el.checked));
  if (el.isContentEditable) return cleanText(el.textContent || '');
  if (el.getAttribute('role') === 'combobox' || el.getAttribute('aria-haspopup') === 'listbox') {
    return cleanText(el.getAttribute('data-value') || el.textContent || '');
  }
  return cleanText(el.value || '');
}

export function executeSomActions({ fillActions = [], clickIdx = null } = {}) {
  const beforeDigest = captureSomPageDigest();
  const filled = [];
  const verified = [];

  for (const act of fillActions) {
    if (act?.idx === undefined || act.idx === null || act.value === undefined || act.value === null || act.value === '') {
      continue;
    }
    const el = queryAllDeep(`[data-submitt-som="${CSS.escape(String(act.idx))}"]`, document)[0];
    if (!el || isDisabledByAncestor(el)) continue;
    el.scrollIntoView({ behavior: 'instant', block: 'center', inline: 'nearest' });

    const strVal = String(act.value);
    if (el.getAttribute('role') === 'combobox' || el.getAttribute('aria-haspopup') === 'listbox') {
      if (fillAriaCombobox(el, strVal)) {
        filled.push(act.idx);
        verified.push({ idx: act.idx, readBack: readBackValue(el) });
      }
    } else if (el.type === 'radio' || el.getAttribute('role') === 'radio') {
      el.closest('label')?.click();
      if ('checked' in el) el.checked = true;
      el.click();
      el.dispatchEvent(new Event('change', { bubbles: true, composed: true }));
      filled.push(act.idx);
      verified.push({ idx: act.idx, readBack: 'true' });
    } else if (el.type === 'checkbox' || el.getAttribute('role') === 'switch') {
      const want = act.value === true || strVal.toLowerCase() === 'true' || strVal.toLowerCase() === 'si';
      if (Boolean(el.checked) !== want) el.click();
      filled.push(act.idx);
      verified.push({ idx: act.idx, readBack: String(Boolean(el.checked)) });
    } else if (el.tagName === 'SELECT') {
      const targetStr = strVal.toLowerCase();
      const opt = [...el.options].find((o) => o.value.toLowerCase() === targetStr || cleanText(o.textContent).toLowerCase() === targetStr);
      if (opt) {
        setNativeValue(el, opt.value);
        filled.push(act.idx);
        verified.push({ idx: act.idx, readBack: readBackValue(el) });
      }
    } else if (el.isContentEditable) {
      el.focus?.();
      el.textContent = strVal;
      el.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
      el.dispatchEvent(new Event('change', { bubbles: true, composed: true }));
      filled.push(act.idx);
      verified.push({ idx: act.idx, readBack: readBackValue(el) });
    } else {
      setNativeValue(el, strVal);
      filled.push(act.idx);
      verified.push({ idx: act.idx, readBack: readBackValue(el) });
    }
  }

  let clicked = false;
  let clickedTag = '';
  if (clickIdx !== null && clickIdx !== undefined) {
    const target = queryAllDeep(`[data-submitt-som="${CSS.escape(String(clickIdx))}"]`, document)[0];
    if (target && isElementVisible(target) && !isDisabledByAncestor(target)) {
      target.scrollIntoView({ behavior: 'instant', block: 'center', inline: 'nearest' });
      target.dispatchEvent(new MouseEvent('mouseover', { bubbles: true, composed: true }));
      target.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, composed: true }));
      target.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, composed: true }));
      target.click();
      clicked = true;
      clickedTag = target.tagName.toLowerCase();
    }
  }

  return { filled, verified, clicked, clickedTag, beforeDigest };
}

function resolveFieldElement(ans) {
  if (ans?.somIdx !== undefined && ans.somIdx !== null) {
    const el = queryAllDeep(`[data-submitt-som="${CSS.escape(String(ans.somIdx))}"]`, document)[0];
    if (el) return el;
  }
  if (ans?.fieldId) {
    const radioGroup = queryAllDeep(`[data-submitt-group="${CSS.escape(String(ans.fieldId))}"]`, document);
    if (radioGroup.length) {
      const targetStr = cleanText(ans.value).toLowerCase();
      const matchedRadio = radioGroup.find((r) => {
        const lbl = cleanText(
          (r.id ? document.querySelector(`label[for="${CSS.escape(r.id)}"]`)?.textContent : '') ||
          r.closest('label')?.textContent ||
          r.getAttribute('aria-label') ||
          r.value
        ).toLowerCase();
        return String(r.value || '').toLowerCase() === targetStr || lbl === targetStr;
      });
      if (matchedRadio) return matchedRadio.closest('label') || matchedRadio;
    }
    const el = queryAllDeep(`[data-submitt-id="${CSS.escape(String(ans.fieldId))}"]`, document)[0];
    if (el) return el;
  }
  return null;
}

function buildPointSpec(el, extra = {}) {
  const rect = el.getBoundingClientRect();
  if (rect.width < 4 || rect.height < 4) return null;
  const tag = el.tagName.toLowerCase();
  const type = (el.getAttribute('type') || '').toLowerCase();
  const role = (el.getAttribute('role') || '').toLowerCase();
  const isCheckboxOrRadio = type === 'checkbox' || type === 'radio' || role === 'radio' || role === 'checkbox' || role === 'switch';
  const isDropdown = tag === 'select' || role === 'combobox' || el.getAttribute('aria-haspopup') === 'listbox';
  const isTextEntry = !isCheckboxOrRadio && !isDropdown && (tag === 'input' || tag === 'textarea' || el.isContentEditable);

  return {
    ...extra,
    tag,
    type,
    role,
    isCheckboxOrRadio,
    isDropdown,
    isTextEntry,
    x: Math.round(rect.left + rect.width / 2),
    y: Math.round(rect.top + rect.height / 2),
    currentChecked: isCheckboxOrRadio ? Boolean(el.checked) : undefined
  };
}

export async function resolveCdpTargets({ answers = [], somClickIdx = null, clickElement = null } = {}) {
  const beforeDigest = captureSomPageDigest();
  const rawTargets = [];

  for (const ans of answers || []) {
    if (ans?.value === null || ans?.value === undefined || ans.value === '') continue;
    const el = resolveFieldElement(ans);
    if (!el || !isElementVisible(el) || isDisabledByAncestor(el)) continue;
    el.scrollIntoView({ behavior: 'instant', block: 'center', inline: 'nearest' });
    rawTargets.push({ el, ans });
  }

  let clickEl = clickElement || null;
  if (!clickEl && somClickIdx !== null && somClickIdx !== undefined) {
    clickEl = queryAllDeep(`[data-submitt-som="${CSS.escape(String(somClickIdx))}"]`, document)[0] || null;
  }
  if (clickEl && isElementVisible(clickEl) && !isDisabledByAncestor(clickEl)) {
    clickEl.scrollIntoView({ behavior: 'instant', block: 'center', inline: 'nearest' });
  } else {
    clickEl = null;
  }

  await new Promise((r) => window.requestAnimationFrame(() => setTimeout(r, 40)));

  const fillTargets = [];
  for (const { el, ans } of rawTargets) {
    const spec = buildPointSpec(el, {
      fieldId: ans.fieldId || null,
      somIdx: ans.somIdx ?? null,
      value: ans.value
    });
    if (!spec) continue;
    if (spec.isDropdown) {
      if (spec.tag === 'select') {
        const targetStr = String(ans.value).toLowerCase();
        const opt = [...el.options].find((o) => o.value.toLowerCase() === targetStr || cleanText(o.textContent).toLowerCase() === targetStr);
        if (opt) setNativeValue(el, opt.value);
      } else {
        fillAriaCombobox(el, String(ans.value));
      }
      spec.handledByDom = true;
    }
    fillTargets.push(spec);
  }

  const clickTarget = clickEl
    ? buildPointSpec(clickEl, {
        somIdx: somClickIdx,
        text: cleanText(clickEl.innerText || clickEl.textContent || clickEl.getAttribute('aria-label') || '').slice(0, 60)
      })
    : null;

  return { fillTargets, clickTarget, beforeDigest };
}
