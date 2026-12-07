import { SP_COPY } from '../shared/copy.es.js';
import { clipOutlineHeadTail } from '../shared/dom-utils.js';
import { cleanText, getLightweightDigest, isVisible, scanVisibleOfferLinks } from './offer-meta.js';

export { getLightweightDigest, scanVisibleOfferLinks };

const SVG_NS = 'http://www.w3.org/2000/svg';
const SOM_SVG_ID = 'submitt-som-svg';
const SOM_CSS_ID = 'submitt-som-css';

function isDisabled(el) {
  let node = el;
  while (node && node.nodeType === 1) {
    if (node.inert || node.disabled === true || node.getAttribute?.('aria-disabled') === 'true') return true;
    const parent = node.parentNode;
    node = parent instanceof ShadowRoot ? parent.host : parent;
  }
  return false;
}

function ensureOverlayCss() {
  if (document.getElementById(SOM_CSS_ID)) return;
  const link = document.createElement('link');
  link.id = SOM_CSS_ID;
  link.rel = 'stylesheet';
  link.href = chrome.runtime.getURL('agent/som-overlay.css');
  (document.head || document.documentElement).appendChild(link);
}

export function clearSomOverlay() {
  document.getElementById(SOM_SVG_ID)?.remove();
}

export function paintSomBoxes(boxes = []) {
  clearSomOverlay();
  ensureOverlayCss();

  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.id = SOM_SVG_ID;
  svg.setAttribute('class', 'submitt-som-svg');
  svg.setAttribute('viewBox', `0 0 ${window.innerWidth} ${window.innerHeight}`);

  for (const item of boxes) {
    const idx = Number(item.ref);
    const rx = Math.max(0, Math.round(item.x - item.w / 2));
    const ry = Math.max(0, Math.round(item.y - item.h / 2));
    const rw = Math.max(12, Math.round(item.w));
    const rh = Math.max(12, Math.round(item.h));

    const rect = document.createElementNS(SVG_NS, 'rect');
    rect.setAttribute('class', 'submitt-som-rect');
    rect.setAttribute('x', String(rx));
    rect.setAttribute('y', String(ry));
    rect.setAttribute('width', String(rw));
    rect.setAttribute('height', String(rh));
    rect.setAttribute('rx', '4');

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

    svg.appendChild(rect);
    svg.appendChild(pill);
    svg.appendChild(label);
  }

  document.documentElement.appendChild(svg);
  return { count: boxes.length };
}

function overlapsAnyBox(cx, cy, roleName, existingBoxes) {
  return existingBoxes.some((b) => {
    const dx = Math.abs(cx - b.x);
    const dy = Math.abs(cy - b.y);
    if (dx <= 14 && dy <= 14) return true;
    // Allow distinct inner controls (e.g. ↑ send icon inside wide pill wrapper, or textbox inside card container)
    if (roleName && b.role && roleName !== b.role && (dx > 18 || dy > 18)) return false;
    return dx <= Math.min(28, Math.max(12, b.w / 3)) && dy <= Math.min(24, Math.max(12, b.h / 3));
  });
}

function isTopNavChrome(el, rect, scopeTopY) {
  if (el.closest('dialog, [role="dialog"], [aria-modal="true"], form')) return false;
  const tag = el.tagName.toLowerCase();
  const isTextInput = tag === 'input' || tag === 'textarea' || tag === 'select' || el.isContentEditable;
  if (isTextInput) return false;
  if (el.closest('nav, [role="navigation"]')) return true;
  const hdr = el.closest('header, [role="banner"]');
  if (hdr && scopeTopY < 130 && rect.height < 64) return true;
  return false;
}

function isPointAccessible(scope, el, rect, offsetX, offsetY, isField) {
  const vh = window.innerHeight;
  const vw = window.innerWidth;
  const sampleXs = [
    Math.round(rect.left + rect.width / 2),
    Math.round(rect.left + Math.min(24, rect.width * 0.2)),
    Math.round(rect.right - Math.min(24, rect.width * 0.2))
  ];
  const cy = Math.round(rect.top + rect.height / 2);

  for (const lx of sampleXs) {
    const gx = offsetX + lx;
    const gy = offsetY + cy;
    if (gx < 0 || gx > vw || gy < 0 || gy > vh) continue;
    const hit = scope.ownerDoc.elementFromPoint(lx, cy);
    if (!hit) continue;
    if (el === hit || el.contains(hit) || hit.contains(el)) return true;
    // Form fields often have sibling <span class="placeholder"> or <label> overlapping text area
    if (isField && el.parentElement && el.parentElement.contains(hit)) {
      const hitRect = hit.getBoundingClientRect();
      if (hitRect.height <= Math.max(90, rect.height + 24)) return true;
    }
  }
  return false;
}

function collectDocumentScopes(root = document, ownerDoc = document, offsetX = 0, offsetY = 0, out = []) {
  out.push({ root, ownerDoc, offsetX, offsetY });
  for (const el of root.querySelectorAll('*')) {
    if (el.shadowRoot) {
      collectDocumentScopes(el.shadowRoot, ownerDoc, offsetX, offsetY, out);
    }
    if (el.tagName === 'IFRAME') {
      try {
        const doc = el.contentDocument;
        if (doc?.body) {
          const rect = el.getBoundingClientRect();
          if (rect.width >= 40 && rect.height >= 40) {
            collectDocumentScopes(doc, doc, offsetX + rect.left, offsetY + rect.top, out);
          }
        }
      } catch {
        // Iframe cross-origin manejado vía CDP AXTree por frameId
      }
    }
  }
  return out;
}

function getAccessibleFieldLabel(scope, el, tag) {
  const doc = scope.ownerDoc || document;
  const labelledBy = el.getAttribute('aria-labelledby');
  let labelledByTxt = '';
  if (labelledBy) {
    labelledByTxt = labelledBy
      .split(/\s+/)
      .map((id) => cleanText(doc.getElementById(id)?.textContent || ''))
      .filter(Boolean)
      .join(' ');
  }
  const labelForTxt = el.labels?.[0]
    ? cleanText(el.labels[0].textContent || '')
    : (el.id ? cleanText(doc.querySelector(`label[for="${CSS.escape(el.id)}"]`)?.textContent || '') : '');

  return cleanText(
    el.getAttribute('aria-label')
    || labelledByTxt
    || labelForTxt
    || el.getAttribute('title')
    || el.getAttribute('placeholder')
    || el.getAttribute('data-placeholder')
    || (tag === 'select' ? (el.options[el.selectedIndex]?.textContent || '') : '')
    || (tag === 'input' ? (el.value || '') : (el.innerText || el.textContent || ''))
  );
}

function buildDomOutlineText(scopes, refLineMap, maxExtendedY = (typeof window !== 'undefined' ? window.innerHeight : 720) + 60) {
  const lines = [];
  let lastLine = '';
  const pushUnique = (line) => {
    if (!line || line === lastLine) return;
    lastLine = line;
    lines.push(line);
  };
  const headingTags = new Set(['H1', 'H2', 'H3', 'H4']);
  const textTags = new Set(['H1', 'H2', 'H3', 'H4', 'LEGEND', 'LABEL', 'P', 'STRONG', 'DT', 'LI', 'CAPTION']);

  for (const scope of scopes) {
    const doc = scope.ownerDoc || document;
    const rootNode = scope.root === doc ? (doc.body || doc.documentElement) : scope.root;
    if (!rootNode) continue;

    const walker = doc.createTreeWalker(rootNode, NodeFilter.SHOW_ELEMENT);
    let node = walker.currentNode;
    while (node) {
      if (node.nodeType === 1) {
        if (refLineMap.has(node)) {
          pushUnique(refLineMap.get(node));
        } else if (!node.closest?.('nav, [role="navigation"]') && isVisible(node)) {
          const rect = node.getBoundingClientRect();
          const topY = scope.offsetY + rect.top;
          const inFormOrModal = Boolean(scope.isScopedOverlay || node.closest?.('form, dialog, [role="dialog"], [aria-modal="true"]'));
          const yLimit = inFormOrModal ? maxExtendedY : (window.innerHeight + 60);
          if (topY + rect.height >= 0 && topY <= yLimit) {
            const roleAttr = (node.getAttribute('role') || '').toLowerCase();
            const isTextEl = textTags.has(node.tagName) || ['heading', 'alert', 'status'].includes(roleAttr);
            const hasStampedChild = Boolean(node.querySelector?.('[data-submitt-ref]'));
            if (isTextEl && !hasStampedChild && node.children.length <= 4) {
              const txt = cleanText(node.innerText || node.textContent || '').slice(0, 200);
              if (txt.length >= 2) {
                const isH = headingTags.has(node.tagName) || roleAttr === 'heading';
                pushUnique(isH ? `## ${txt}` : txt);
              }
            }
          }
        }
      }
      node = walker.nextNode();
    }
  }
  return clipOutlineHeadTail(lines.join('\n'), 7800);
}

function isForegroundAtPoint(doc, rootEl) {
  const rect = rootEl.getBoundingClientRect();
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const pts = [
    [Math.round(rect.left + rect.width / 2), Math.round(rect.top + rect.height / 2)],
    [Math.round(rect.left + rect.width / 2), Math.round(rect.top + Math.min(rect.height * 0.25, 120))],
    [Math.round(rect.left + rect.width / 2), Math.round(rect.bottom - Math.min(rect.height * 0.25, 120))]
  ];
  for (const [x, y] of pts) {
    if (x < 0 || x > vw || y < 0 || y > vh) continue;
    const hit = doc.elementFromPoint(x, y);
    if (hit && (hit === rootEl || rootEl.contains(hit))) return true;
  }
  return false;
}

function findActiveModalRoot(doc = document) {
  const semanticCandidates = [...doc.querySelectorAll('dialog[open], [aria-modal="true"], [role="dialog"]')];
  const fixedOverlayCandidates = [];
  const win = doc.defaultView || window;
  for (const el of doc.querySelectorAll('body > div, body > section, div[class*="modal" i], div[class*="Modal" i]')) {
    if (semanticCandidates.includes(el)) continue;
    const st = win.getComputedStyle(el);
    if (st.position !== 'fixed') continue;
    const z = Number.parseInt(st.zIndex || '0', 10);
    if (!Number.isFinite(z) || z < 20) continue;
    if (el.closest('nav, header, [role="navigation"]')) continue;
    fixedOverlayCandidates.push(el);
  }
  const candidates = [...semanticCandidates, ...fixedOverlayCandidates];
  const valid = [];
  for (const el of candidates) {
    if (!isVisible(el)) continue;
    const st = win.getComputedStyle(el);
    if (parseFloat(st.opacity || '1') <= 0.05) continue;
    const rect = el.getBoundingClientRect();
    if (rect.width < 280 || rect.height < 180) continue;
    if (rect.right <= 0 || rect.bottom <= 0 || rect.left >= window.innerWidth || rect.top >= window.innerHeight) continue;
    if (!isForegroundAtPoint(doc, el)) continue;

    const hasEditable = [...el.querySelectorAll('input:not([type="hidden"]), textarea, select, [contenteditable]:not([contenteditable="false"])')]
      .some((f) => isVisible(f) && !isDisabled(f));
    const clickableCount = [...el.querySelectorAll('button, [role="button"], [role="radio"], [role="checkbox"], a[href]')]
      .filter((c) => isVisible(c) && !isDisabled(c)).length;
    if (!hasEditable && clickableCount < 2) continue;

    const hasModalHint = Boolean(
      el.matches?.('dialog[open], [aria-modal="true"], [role="dialog"], [class*="modal" i], [class*="Modal" i]')
      || [...el.querySelectorAll('button, [role="button"]')].some((b) => /(cerrar modal|finalizar postulaci[oó]n|tienes preguntas sin responder)/i.test(cleanText(b.textContent || '')))
    );
    if (!semanticCandidates.includes(el) && !hasModalHint) continue;

    const isSemantic = semanticCandidates.includes(el);
    const priority = (el.tagName === 'DIALOG' && el.hasAttribute('open')) || el.getAttribute('aria-modal') === 'true' ? 3 : (isSemantic ? 2 : 1);
    valid.push({ el, priority, area: rect.width * rect.height });
  }
  if (!valid.length) return null;
  valid.sort((a, b) => (b.priority - a.priority) || (b.area - a.area));
  return valid[0].el;
}

function collectActivePopupScopes(doc, modalEl) {
  const popupScopes = [];
  for (const popup of doc.querySelectorAll('[role="listbox"], [role="menu"]')) {
    if (modalEl.contains(popup) || !isVisible(popup)) continue;
    const rect = popup.getBoundingClientRect();
    if (rect.width < 80 || rect.height < 36) continue;
    if (!isForegroundAtPoint(doc, popup)) continue;
    collectDocumentScopes(popup, doc, 0, 0, popupScopes);
  }
  return popupScopes;
}

/**
 * Finds visible interactive/clickable controls across document, open Shadow DOMs, and accessible iframes,
 * stamps `data-submitt-ref` on each target, and builds a reading-order outline for the agent.
 */
export function scanExtraClickableIcons(existingBoxes = [], startRef = 1, allowModal = true) {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const seen = new Set();
  const extras = [];
  const selectOptionsByCenter = [];
  const refLineMap = new WeakMap();
  let nextRef = startRef;
  let linkCount = 0;

  const explicitSelector = [
    'input:not([type="hidden"])',
    'textarea',
    'select',
    '[contenteditable]:not([contenteditable="false"])',
    '[role="textbox"]',
    '[role="combobox"]',
    '[role="spinbutton"]',
    '[role="switch"]',
    'button',
    'a',
    'label',
    '[role="button"]',
    '[role="link"]',
    '[role="radio"]',
    '[role="checkbox"]',
    '[role="tab"]',
    '[role="menuitem"]',
    '[role="option"]',
    '[onclick]',
    '[tabindex="0"]',
    'svg'
  ].join(', ');

  const activeModal = allowModal ? findActiveModalRoot(document) : null;
  const maxExtendedY = Math.min(vh * 2.1, vh + 640);
  const scopes = activeModal
    ? [
        ...collectDocumentScopes(activeModal, document, 0, 0).map((s) => ({ ...s, isScopedOverlay: true })),
        ...collectActivePopupScopes(document, activeModal).map((s) => ({ ...s, isScopedOverlay: true }))
      ]
    : collectDocumentScopes(document, document, 0, 0);
  const candidates = [];

  for (const prev of document.querySelectorAll('[data-submitt-ref]')) {
    prev.removeAttribute('data-submitt-ref');
  }
  for (const scope of scopes) {
    for (const prev of scope.root.querySelectorAll('[data-submitt-ref]')) {
      prev.removeAttribute('data-submitt-ref');
    }
    for (const node of scope.root.querySelectorAll(explicitSelector)) {
      candidates.push({ raw: node, scope });
    }
    for (const el of scope.root.querySelectorAll('span, div, i, p')) {
      if (el.children.length > 3) continue;
      const nonChoiceField = el.querySelector('textarea, select, input:not([type="radio"]):not([type="checkbox"])');
      if (nonChoiceField) continue;
      const choiceInputs = el.querySelectorAll('input[type="radio"], input[type="checkbox"]');
      if (choiceInputs.length > 1) continue;
      if (choiceInputs.length === 1 && isVisible(choiceInputs[0]) && choiceInputs[0].getBoundingClientRect().width >= 14) continue;
      const txt = cleanText(el.innerText || el.textContent);
      if (txt.length > 60) continue;
      const rect = el.getBoundingClientRect();
      const topX = scope.offsetX + rect.left;
      const topY = scope.offsetY + rect.top;
      const isSmallIcon = !txt && rect.width >= 16 && rect.height >= 16 && rect.width <= 72 && rect.height <= 72;
      if (!txt && !isSmallIcon) continue;
      if (rect.width < 16 || rect.height < 16 || rect.width > 420 || rect.height > 96) continue;
      if (topY + rect.height < 0 || topY > vh || topX + rect.width < 0 || topX > vw) continue;
      if (isTopNavChrome(el, rect, topY)) continue;
      const win = scope.ownerDoc.defaultView || window;
      if (win.getComputedStyle(el).cursor === 'pointer') {
        candidates.push({ raw: el, scope });
      }
    }
  }

  for (const { raw, scope } of candidates) {
    if (extras.length >= 80) break;
    const win = scope.ownerDoc.defaultView || window;
    let el = raw;
    const rawTag = raw.tagName.toLowerCase();
    if (rawTag === 'svg') {
      const host = raw.closest('button, a, label, [role="button"], span, div');
      if (host && !host.querySelector('input, textarea, select')) {
        const hRect = host.getBoundingClientRect();
        const isSemanticBtn = ['button', 'a', 'label'].includes(host.tagName.toLowerCase()) || host.getAttribute('role') === 'button';
        if (isSemanticBtn || (hRect.width <= 120 && hRect.height <= 80)) {
          el = host;
        }
      }
    } else if (rawTag === 'span' && raw.parentElement) {
      const lblHost = raw.closest('label');
      if (lblHost && lblHost.getBoundingClientRect().width <= 420 && lblHost.getBoundingClientRect().height <= 96) {
        el = lblHost;
      } else {
        const parentRect = raw.parentElement.getBoundingClientRect();
        if (parentRect.width <= 420 && parentRect.height <= 96 && win.getComputedStyle(raw.parentElement).cursor === 'pointer') {
          el = raw.parentElement;
        }
      }
    }
    if (!el || seen.has(el)) continue;
    seen.add(el);

    if (!isVisible(el) || isDisabled(el)) continue;

    const rect = el.getBoundingClientRect();
    const style = win.getComputedStyle(el);
    const tag = el.tagName.toLowerCase();
    const inputType = tag === 'input' ? (el.getAttribute('type') || 'text').toLowerCase() : '';
    const roleAttr = (el.getAttribute('role') || '').toLowerCase();
    const isField =
      ['input', 'textarea', 'select'].includes(tag) ||
      ['textbox', 'combobox', 'spinbutton'].includes(roleAttr) ||
      el.isContentEditable;
    const isChoiceInput = tag === 'input' && (inputType === 'radio' || inputType === 'checkbox');
    const maxW = isField ? vw : 680;
    const maxH = isField ? 360 : 140;
    const minBox = isChoiceInput ? 10 : 14;
    if (rect.width < minBox || rect.height < minBox || rect.width > maxW || rect.height > maxH) continue;
    const localCx = Math.round(rect.left + rect.width / 2);
    const localCy = Math.round(rect.top + rect.height / 2);
    const cx = Math.round(scope.offsetX + localCx);
    const cy = Math.round(scope.offsetY + localCy);
    const inTrustedFormScope = Boolean(scope.isScopedOverlay || (el.closest('form') && !el.closest('header, nav, [role="search"]')));
    const yCeiling = inTrustedFormScope ? maxExtendedY : vh;
    if (cy < 0 || cy > yCeiling || cx < 0 || cx > vw) continue;
    if (isTopNavChrome(el, rect, scope.offsetY + rect.top)) continue;

    let controlInput = tag === 'label' ? (el.control || el.querySelector('input[type="radio"], input[type="checkbox"]')) : null;
    if (!controlInput && !isField && !roleAttr && rect.height <= 80) {
      const wrappedChoices = el.querySelectorAll?.('input[type="radio"], input[type="checkbox"]') || [];
      if (wrappedChoices.length === 1) controlInput = wrappedChoices[0];
    }
    const controlType = (controlInput?.getAttribute?.('type') || '').toLowerCase();
    const isInteractiveLabel = (tag === 'label' || Boolean(controlInput)) && (controlType === 'radio' || controlType === 'checkbox');
    const isAnchorInteractive = tag === 'a' && (
      el.hasAttribute('href') ||
      el.hasAttribute('onclick') ||
      style.cursor === 'pointer' ||
      [...el.attributes].some((at) => /href|apply|click/i.test(at.name))
    );
    const hasInteractiveTag =
      isField ||
      tag === 'button' ||
      isAnchorInteractive ||
      ['button', 'link', 'radio', 'checkbox', 'switch', 'tab', 'menuitem', 'option'].includes(roleAttr) ||
      isInteractiveLabel ||
      el.hasAttribute('onclick') ||
      el.getAttribute('tabindex') === '0' ||
      style.cursor === 'pointer';
    if (!hasInteractiveTag) continue;

    if (cy <= vh && !isPointAccessible(scope, el, rect, scope.offsetX, scope.offsetY, isField)) continue;

    let options;
    if (tag === 'select') {
      const opts = [...el.options]
        .map((o) => cleanText(o.textContent))
        .filter((t) => t && !/^(selecciona|elige|seleccione|--)/i.test(t))
        .slice(0, 15);
      if (opts.length) {
        options = opts;
        selectOptionsByCenter.push({ x: cx, y: cy, options: opts });
      }
    }

    const hasSvg = tag === 'svg' || Boolean(el.querySelector('svg'));
    const rawLabel = getAccessibleFieldLabel(scope, el, tag);
    const roleName = roleAttr || (
      isInteractiveLabel ? (controlType === 'checkbox' ? 'checkbox' : 'radio')
        : tag === 'input' && inputType === 'radio' ? 'radio'
          : tag === 'input' && inputType === 'checkbox' ? 'checkbox'
            : tag === 'input' && inputType === 'number' ? 'spinbutton'
              : tag === 'input' && ['submit', 'button', 'reset'].includes(inputType) ? 'button'
                : tag === 'input' || tag === 'textarea' || el.isContentEditable ? 'textbox'
                  : tag === 'select' ? 'combobox'
                    : tag === 'a' ? (el.hasAttribute('href') ? 'link' : 'button')
                      : (!rawLabel && (hasSvg || style.cursor === 'pointer') ? 'icon_button' : (style.cursor === 'pointer' ? 'button' : tag))
    );

    if (roleName === 'link' && !el.closest('dialog, [role="dialog"], form')) {
      if (linkCount >= 8) continue;
      linkCount += 1;
    }

    if (overlapsAnyBox(cx, cy, roleName, existingBoxes) || overlapsAnyBox(cx, cy, roleName, extras)) continue;

    let nearHint = '';
    if (!rawLabel && (hasSvg || roleName === 'icon_button')) {
      const siblingInput = el.parentElement?.querySelector?.('input, textarea, [contenteditable]');
      nearHint = cleanText(siblingInput?.getAttribute('placeholder') || el.parentElement?.innerText || '').slice(0, 40);
    }
    const labelText = (rawLabel || (nearHint ? SP_COPY.agent.iconNearHint(nearHint) : (hasSvg ? SP_COPY.agent.iconButtonFallback : SP_COPY.agent.controlFallback))).slice(0, 80);
    const placeholder = cleanText(el.getAttribute('placeholder') || el.getAttribute('data-placeholder') || '').slice(0, 60);
    const value = cleanText(el.value || (el.isContentEditable ? el.textContent : '') || '').slice(0, 60);

    const isCheckRole = ['radio', 'checkbox', 'switch'].includes(roleName);
    const checkSource = isCheckRole
      ? (tag === 'input' ? el : (controlInput || el.querySelector?.('input[type="radio"], input[type="checkbox"]')))
      : null;
    const isChecked = isCheckRole
      ? Boolean(checkSource?.checked || el.getAttribute('aria-checked') === 'true')
      : undefined;

    const refNum = nextRef++;
    el.setAttribute('data-submitt-ref', String(refNum));

    const outlineParts = [`[${refNum}] ${roleName}`];
    if (labelText) outlineParts.push(`"${labelText}"`);
    if (placeholder && placeholder !== labelText) outlineParts.push(`placeholder="${placeholder}"`);
    if (value && !isCheckRole) outlineParts.push(`val="${value}"`);
    if (isCheckRole) outlineParts.push(`checked=${isChecked ? 'true' : 'false'}`);
    if (options?.length) outlineParts.push(`options=${JSON.stringify(options)}`);
    outlineParts.push(`@(${cx},${cy})`);
    refLineMap.set(el, outlineParts.join(' '));

    extras.push({
      ref: refNum,
      x: cx,
      y: cy,
      w: Math.round(rect.width),
      h: Math.round(rect.height),
      role: roleName,
      name: labelText,
      placeholder,
      value,
      ...(isCheckRole ? { checked: isChecked } : {}),
      ...(options ? { options } : {}),
      backendDOMNodeId: null
    });
  }

  if (activeModal && !extras.length) {
    return scanExtraClickableIcons(existingBoxes, startRef, false);
  }
  const outlineText = buildDomOutlineText(scopes, refLineMap, maxExtendedY);
  return { extras, selectOptionsByCenter, outlineText, modalScoped: Boolean(activeModal) };
}
