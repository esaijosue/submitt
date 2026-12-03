const SVG_NS = 'http://www.w3.org/2000/svg';
const SOM_SVG_ID = 'submitt-som-svg';
const SOM_CSS_ID = 'submitt-som-css';

function cleanText(text) {
  return String(text || '')
    .replace(/[\uE000-\uF8FF\u200B\uFEFF\u202F]/g, '')
    .replace(/\u00A0/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function isVisible(el) {
  if (!el) return false;
  const st = window.getComputedStyle(el);
  if (st.display === 'none' || st.visibility === 'hidden' || st.opacity === '0') return false;
  const rect = el.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0;
}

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

function buildDomOutlineText(scopes, refLineMap) {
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
          if (topY + rect.height >= 0 && topY <= window.innerHeight + 60) {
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
  return lines.join('\n').slice(0, 7800);
}

/**
 * Finds visible interactive/clickable controls across document, open Shadow DOMs, and accessible iframes,
 * stamps `data-submitt-ref` on each target, and builds a reading-order outline for the agent.
 */
export function scanExtraClickableIcons(existingBoxes = [], startRef = 1) {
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

  const scopes = collectDocumentScopes(document, document, 0, 0);
  const candidates = [];

  for (const scope of scopes) {
    for (const prev of scope.root.querySelectorAll('[data-submitt-ref]')) {
      prev.removeAttribute('data-submitt-ref');
    }
    for (const node of scope.root.querySelectorAll(explicitSelector)) {
      candidates.push({ raw: node, scope });
    }
    for (const el of scope.root.querySelectorAll('span, div, i')) {
      if (el.children.length > 3) continue;
      if (el.querySelector('input, textarea, select')) continue;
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
    const maxW = isField ? vw : 680;
    const maxH = isField ? 360 : 140;
    if (rect.width < 14 || rect.height < 14 || rect.width > maxW || rect.height > maxH) continue;
    const localCx = Math.round(rect.left + rect.width / 2);
    const localCy = Math.round(rect.top + rect.height / 2);
    const cx = Math.round(scope.offsetX + localCx);
    const cy = Math.round(scope.offsetY + localCy);
    if (cy < 0 || cy > vh || cx < 0 || cx > vw) continue;
    if (isTopNavChrome(el, rect, scope.offsetY + rect.top)) continue;

    const controlInput = tag === 'label' ? (el.control || el.querySelector('input[type="radio"], input[type="checkbox"]')) : null;
    const controlType = (controlInput?.getAttribute?.('type') || '').toLowerCase();
    const isInteractiveLabel = tag === 'label' && (controlType === 'radio' || controlType === 'checkbox');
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

    if (!isPointAccessible(scope, el, rect, scope.offsetX, scope.offsetY, isField)) continue;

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
    const labelText = (rawLabel || (nearHint ? `Icono junto a: ${nearHint}` : (hasSvg ? 'Botón icono' : 'control'))).slice(0, 80);
    const placeholder = cleanText(el.getAttribute('placeholder') || el.getAttribute('data-placeholder') || '').slice(0, 60);
    const value = cleanText(el.value || (el.isContentEditable ? el.textContent : '') || '').slice(0, 60);

    const refNum = nextRef++;
    el.setAttribute('data-submitt-ref', String(refNum));

    const outlineParts = [`[${refNum}] ${roleName}`];
    if (labelText) outlineParts.push(`"${labelText}"`);
    if (placeholder && placeholder !== labelText) outlineParts.push(`placeholder="${placeholder}"`);
    if (value) outlineParts.push(`val="${value}"`);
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
      ...(options ? { options } : {}),
      backendDOMNodeId: null
    });
  }

  const outlineText = buildDomOutlineText(scopes, refLineMap);
  return { extras, selectOptionsByCenter, outlineText };
}

function fnv1aHash(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16);
}

function normalizeOfferUrl(rawUrl) {
  const raw = String(rawUrl || '').trim();
  if (!raw) return '';
  const hashIdx = raw.indexOf('#');
  if (hashIdx < 0) return raw.slice(0, 600);
  const hashPart = raw.slice(hashIdx + 1);
  if (/^[A-Za-z0-9_-]{8,}$/.test(hashPart) || hashPart.startsWith('/')) {
    return raw.slice(0, 600);
  }
  return raw.slice(0, hashIdx).slice(0, 600);
}

function extractSelectedOfferMeta() {
  const pathname = window.location.pathname || '';
  const hostname = window.location.hostname || '';
  const rawH1 = cleanText(document.querySelector('h1')?.textContent || '');
  const isCandidateHost = /^candidato\./i.test(hostname);
  const isCvPath = /\/(candidate\/cv|curriculum|mi-cv|postulantes\/curriculum|perfil|profile)(\/|$)/i.test(pathname)
    || /^mi\s+curr[ií]culum$/i.test(rawH1);
  const isNonOfferPortalArea = isCandidateHost
    || /\/(candidate|mi-area|mis-postulaciones|mis-alertas|favoritos|notificaciones|evaluaciones|test|postulantes|cuenta)(\/|$)/i.test(pathname)
    || /^(mi\s+[áa]rea|mis\s+postulaciones|mis\s+alertas|mis\s+favoritos|test\s+y\s+evaluaciones)$/i.test(rawH1);

  if (isCvPath) {
    return {
      pageKind: 'candidate_cv',
      heading: '',
      company: '',
      location: '',
      salary: '',
      alreadyApplied: false
    };
  }

  if (isNonOfferPortalArea && !/\/(ofertas?-de-trabajo|empleos)\//i.test(pathname)) {
    return {
      pageKind: 'portal_dashboard',
      heading: '',
      company: '',
      location: '',
      salary: '',
      alreadyApplied: false
    };
  }

  const isIgnoredHeading = (txt) => (
    !txt
    || /^\d+\s+(ofertas?|empleos?|vacantes?|avisos?|resultados?)\b/i.test(txt)
    || /^(empleos?|ofertas)\s+de\b/i.test(txt)
    || /^(preguntas de selecci[oó]n|ofertas similares|¡?te postulaste|mi\s+curr[ií]culum|mi\s+[áa]rea|mis\s+postulaciones)/i.test(txt)
  );
  const stripTrailingBadges = (txt) => (
    txt.replace(/(?:\s+(?:Postulado|Vista|Nuevo|Empleo destacado))+\s*$/gi, '').trim()
  );
  const isVisible = (el) => Boolean(el && (el.offsetParent === undefined || el.offsetParent !== null));

  const hashId = (window.location.hash || '').replace(/^#/, '').trim();
  const activeCard = /^[0-9a-f]{16,}$/i.test(hashId)
    ? document.querySelector(`[data-id="${hashId}"], [id="${hashId}"]`)
    : document.querySelector('article.box_offer.sel, .box_offer.sel');

  const detailRoot = document.querySelector('.box_detail, [data-offers-grid-detail-container], [class*="offer-detail"], [class*="OfferDetail"]');

  let heading = '';
  const cardTitle = activeCard?.querySelector('a.js-o-link, h2 a, h1 a, h2');
  const cardHeadingTxt = stripTrailingBadges(cleanText(cardTitle?.textContent || '')).slice(0, 140);
  if (!isIgnoredHeading(cardHeadingTxt)) heading = cardHeadingTxt;

  if (!heading) {
    const detailSelectors = [
      '.box_detail h1',
      '.box_detail h2',
      '.box_detail .title_offer',
      '[data-offers-grid-detail-container] h1',
      '[data-offers-grid-detail-container] h2',
      '[class*="offer-detail"] h1',
      '[class*="OfferDetail"] h1',
      '[class*="detalle"] h1',
      'main h1',
      'h1'
    ];
    for (const sel of detailSelectors) {
      const txt = stripTrailingBadges(cleanText(document.querySelector(sel)?.textContent || '')).slice(0, 140);
      if (!isIgnoredHeading(txt)) {
        heading = txt;
        break;
      }
    }
  }

  const isOfferUrl = /^[0-9a-f]{16,}$/i.test(hashId)
    || /\/(ofertas?-de-trabajo|oferta-de-trabajo|empleos\/[a-z0-9-]+\d)/i.test(`${pathname}${window.location.search}`)
    || Boolean(detailRoot && cleanText(detailRoot.innerText || '').length > 60);

  if (!heading || !isOfferUrl) {
    return {
      pageKind: 'portal_browse',
      heading: '',
      company: '',
      location: '',
      salary: '',
      alreadyApplied: false
    };
  }

  let company = '';
  const companySelectors = 'a[href*="/empresas/"], a[href*="empresa"], a[data-company], [class*="company"] a, [class*="company"], p.fs16 a, .fc_base a';
  const companyCandidates = [
    ...(detailRoot ? [detailRoot.querySelector(companySelectors)] : []),
    ...(activeCard ? [activeCard.querySelector(companySelectors)] : [])
  ].filter(Boolean);
  for (const el of companyCandidates) {
    const txt = cleanText(el.textContent || '').replace(/^\d+[.,]\d+\s*/, '').slice(0, 80);
    if (txt && !/^(empresa verificada|postularme|seguir)$/i.test(txt)) {
      company = txt;
      break;
    }
  }

  let location = '';
  const isTimeOrBadge = (txt) => (
    !txt
    || /^(?:hace\s+|hoy\b|ayer\b|reciente|vista\b|postulad|nuevo\b|empresa verificada|\d+[.,]\d+\s*$)/i.test(txt)
    || /^s\/\./i.test(txt)
  );
  const locCandidates = [
    ...(detailRoot?.querySelectorAll?.('[class*="location"], [data-location], p.fs13, span.fs13, p:not(:has(a))') || []),
    ...(activeCard?.querySelectorAll?.('[class*="location"], p.fs13, span.fs13') || [])
  ];
  for (const locEl of locCandidates) {
    const locTxt = cleanText(locEl?.textContent || '');
    if (!isTimeOrBadge(locTxt) && locTxt.length <= 60) {
      location = locTxt;
      break;
    }
  }

  const rawDetailText = cleanText(detailRoot?.innerText || '').split(/ofertas similares/i)[0] || '';
  const topDetailText = rawDetailText.slice(0, 650);
  const salaryMatch = topDetailText.match(/S\/\.?\s*\d[\d.,]*(?:\s*-\s*S\/\.?\s*\d[\d.,]*)?/i)
    || cleanText(activeCard?.innerText || '').match(/S\/\.?\s*\d[\d.,]*(?:\s*-\s*S\/\.?\s*\d[\d.,]*)?/i);
  const salary = salaryMatch ? salaryMatch[0].replace(/\s+/g, ' ').trim() : '';

  const visibleAppliedBadge = Array.from(activeCard?.querySelectorAll?.('.postulado, [class*="applied"], [class*="postulad"]') || [])
    .some((el) => isVisible(el) && /\bpostulad[oa]\b/i.test(cleanText(el.textContent || '')));

  const alreadyApplied = Boolean(
    visibleAppliedBadge
    || /(¡?\s*te postulaste correctamente|ya te has postulado|ya postulaste a esta)/i.test(rawDetailText)
  );

  return {
    pageKind: 'job_offer',
    heading,
    company,
    location,
    salary,
    alreadyApplied,
    jobSummary: rawDetailText.slice(0, 1600)
  };
}

export function getLightweightDigest({ includeFullText = false } = {}) {
  let bodyText = cleanText(document.body?.innerText || '');
  for (const iframe of document.querySelectorAll('iframe')) {
    try {
      const docText = cleanText(iframe.contentDocument?.body?.innerText || '');
      if (docText) bodyText += ` ${docText}`;
    } catch {
      // Ignorar iframe cross-origin
    }
  }
  const hasCaptcha = Boolean(
    document.querySelector('.cf-turnstile, iframe[src*="challenges.cloudflare.com"], iframe[src*="recaptcha"], #cf-wrapper')
  );
  const selectedMeta = extractSelectedOfferMeta();
  return {
    url: normalizeOfferUrl(window.location.href),
    fullUrl: window.location.href,
    title: cleanText(document.title).slice(0, 140),
    pageKind: selectedMeta.pageKind || 'portal_browse',
    heading: selectedMeta.heading,
    company: selectedMeta.company,
    location: selectedMeta.location,
    salary: selectedMeta.salary,
    alreadyApplied: selectedMeta.alreadyApplied,
    jobSummary: selectedMeta.jobSummary || '',
    textLength: bodyText.length,
    textHash: `${fnv1aHash(bodyText)}:${bodyText.length}`,
    textDigest: `${bodyText.slice(0, 700)}\n...\n${bodyText.slice(-1200)}`.slice(0, 1950),
    ...(includeFullText ? { fullText: bodyText.slice(0, 7500) } : {}),
    scrollY: Math.round(window.scrollY),
    innerHeight: Math.round(window.innerHeight),
    scrollHeight: Math.round(document.documentElement?.scrollHeight || document.body?.scrollHeight || 0),
    hasCaptcha
  };
}

/**
 * Portal-agnostic discovery of repeating job listing links + pagination on search pages.
 */
export function scanVisibleOfferLinks() {
  const seenUrls = new Set();
  const seenCards = new WeakSet();
  const items = [];
  const currentUrl = normalizeOfferUrl(window.location.href);
  let currentPath = '/';
  try {
    currentPath = new URL(window.location.href).pathname.replace(/\/+$/, '').toLowerCase() || '/';
  } catch {
    currentPath = '/';
  }

  const rawLinks = [...document.querySelectorAll('main a[href], article a[href], [role="main"] a[href], #listado-avisos a[href], body a[href]')];
  // Prefer links that explicitly contain headings (primary card CTA) before secondary card links
  const links = rawLinks.sort((a, b) => {
    const ah = a.querySelector('h1, h2, h3') ? 1 : 0;
    const bh = b.querySelector('h1, h2, h3') ? 1 : 0;
    return bh - ah;
  });

  for (const a of links) {
    if (a.closest('header, nav, footer')) continue;
    if (!isVisible(a)) continue;

    const rawHref = a.href || '';
    if (!rawHref.startsWith('http')) continue;
    const cleanUrl = normalizeOfferUrl(rawHref);
    if (!cleanUrl || cleanUrl === currentUrl || seenUrls.has(cleanUrl)) continue;

    let parsed;
    try {
      parsed = new URL(cleanUrl);
    } catch {
      continue;
    }
    const path = parsed.pathname.replace(/\/+$/, '').toLowerCase() || '/';
    // Skip same-pathname sort/filter tabs (e.g. ?relevantes=true, ?recientes=true, ?orden=...)
    if (path === currentPath && !cleanUrl.includes('#')) continue;
    if (/login|registro|empresas\/|empresa\/|salarios|blog|ayuda|faq|terminos|privacidad|busqueda/i.test(path)) continue;

    const hasHeadingInside = Boolean(a.querySelector('h1, h2, h3'));
    const hasOfferSlug = /\/(ofertas-de-trabajo\/|empleos\/[^/]+-\d+|trabajo-|job\/|vacante|position|aviso)/i.test(path);
    if (!hasOfferSlug && !hasHeadingInside) continue;

    const card = a.closest('article, [class*="offer"], [class*="job"], [data-id], li');
    if (card && seenCards.has(card)) continue;

    const headingEl = a.querySelector('h1') || a.querySelector('h2') || a.querySelector('h3, strong');
    let headingText = cleanText(headingEl?.textContent || '');
    if (/^(actualizado|publicado|nuevo)\b/i.test(headingText) && a.querySelector('h2')) {
      headingText = cleanText(a.querySelector('h2').textContent);
    }
    const titleText = (headingText || cleanText(a.textContent)).slice(0, 150);
    if (titleText.length < 6) continue;

    const cardText = cleanText(card?.innerText || a.innerText || titleText).slice(0, 320);
    if (/ya te postulaste|aviso postulado|postulaci[oó]n enviada|ya postulado|\bpostulado\b/i.test(cardText)) continue;

    if (card) seenCards.add(card);
    seenUrls.add(cleanUrl);
    items.push({
      url: cleanUrl,
      title: titleText,
      snippet: cardText
    });
    if (items.length >= 25) break;
  }

  let nextPageUrl = document.querySelector('link[rel="next"], a[rel="next"], a[aria-label*="Siguiente" i]')?.href || null;
  if (!nextPageUrl) {
    const nextEl = document.querySelector('[data-path][title="Siguiente"], a.b_next');
    const dataPath = nextEl?.getAttribute?.('data-path');
    if (dataPath) {
      nextPageUrl = new URL(dataPath, window.location.origin).href;
    }
  }

  return { items, nextPageUrl };
}
