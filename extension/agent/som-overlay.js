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

function overlapsAnyBox(cx, cy, existingBoxes) {
  return existingBoxes.some((b) =>
    Math.abs(cx - b.x) <= Math.max(14, b.w / 2) &&
    Math.abs(cy - b.y) <= Math.max(14, b.h / 2)
  );
}

/**
 * Finds visible interactive/clickable controls (including styled <span>/<div> CTAs with cursor:pointer
 * such as Computrabajo's `<span data-apply-ac>Postularme</span>` and SVG arrows) missing from AXTree.
 */
export function scanExtraClickableIcons(existingBoxes = [], startRef = 1) {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const seen = new Set();
  const extras = [];
  let nextRef = startRef;

  const explicitSelector = [
    'button',
    'a[href]',
    'input:not([type="hidden"])',
    'textarea',
    'select',
    'label',
    '[role="button"]',
    '[role="link"]',
    '[role="textbox"]',
    '[role="combobox"]',
    '[role="radio"]',
    '[role="checkbox"]',
    '[contenteditable="true"]',
    '[onclick]',
    '[tabindex="0"]',
    'svg'
  ].join(', ');

  const candidates = [...document.querySelectorAll(explicitSelector)];

  // Scan styled cursor:pointer span/div buttons (e.g. primary CTAs without semantic <button>/<a>)
  for (const el of document.querySelectorAll('span, div')) {
    if (el.closest('header, footer')) continue;
    const childCount = el.children.length;
    if (childCount > 3) continue;
    const txt = cleanText(el.innerText || el.textContent);
    if (!txt || txt.length > 60) continue;
    const rect = el.getBoundingClientRect();
    if (rect.width < 20 || rect.height < 20 || rect.width > 420 || rect.height > 96) continue;
    if (rect.bottom < 0 || rect.top > vh || rect.right < 0 || rect.left > vw) continue;
    if (window.getComputedStyle(el).cursor === 'pointer') {
      candidates.push(el);
    }
  }

  for (const raw of candidates) {
    if (extras.length >= 45) break;
    let el = raw;
    const rawTag = raw.tagName.toLowerCase();
    if (rawTag === 'svg') {
      el = raw.closest('button, a, label, [role="button"], span, div') || raw;
    } else if (rawTag === 'span' && raw.parentElement) {
      const lblHost = raw.closest('label');
      if (lblHost && lblHost.getBoundingClientRect().width <= 420 && lblHost.getBoundingClientRect().height <= 96) {
        el = lblHost;
      } else {
        const parentRect = raw.parentElement.getBoundingClientRect();
        if (parentRect.width <= 420 && parentRect.height <= 96 && window.getComputedStyle(raw.parentElement).cursor === 'pointer') {
          el = raw.parentElement;
        }
      }
    }
    if (!el || seen.has(el)) continue;
    seen.add(el);

    if (!isVisible(el) || isDisabled(el)) continue;
    if (el.closest('header, footer')) continue;

    const rect = el.getBoundingClientRect();
    if (rect.width < 14 || rect.height < 14 || rect.width > 560 || rect.height > 140) continue;
    if (rect.bottom < 0 || rect.top > vh || rect.right < 0 || rect.left > vw) continue;

    const style = window.getComputedStyle(el);
    const tag = el.tagName.toLowerCase();
    const roleAttr = (el.getAttribute('role') || '').toLowerCase();
    const controlInput = tag === 'label' ? (el.control || el.querySelector('input[type="radio"], input[type="checkbox"]')) : null;
    const isInteractiveLabel = tag === 'label' && (Boolean(controlInput) || style.cursor === 'pointer');
    const hasInteractiveTag =
      ['button', 'a', 'input', 'textarea', 'select'].includes(tag) ||
      ['button', 'link', 'textbox', 'combobox', 'radio', 'checkbox'].includes(roleAttr) ||
      isInteractiveLabel ||
      el.isContentEditable ||
      style.cursor === 'pointer';
    if (!hasInteractiveTag) continue;

    const cx = Math.round(rect.left + rect.width / 2);
    const cy = Math.round(rect.top + rect.height / 2);
    if (overlapsAnyBox(cx, cy, existingBoxes) || overlapsAnyBox(cx, cy, extras)) continue;

    const hit = document.elementFromPoint(cx, cy);
    if (!hit || (el !== hit && !el.contains(hit) && !hit.contains(el))) continue;

    const hasSvg = tag === 'svg' || Boolean(el.querySelector('svg'));
    const rawLabel = cleanText(
      el.getAttribute('aria-label') ||
      el.getAttribute('title') ||
      el.getAttribute('placeholder') ||
      el.innerText ||
      el.textContent ||
      el.value
    );
    const controlType = (controlInput?.getAttribute?.('type') || '').toLowerCase();
    const roleName = roleAttr || (
      isInteractiveLabel ? (controlType === 'checkbox' ? 'checkbox' : 'radio')
        : tag === 'input' || tag === 'textarea' ? 'textbox'
          : tag === 'a' ? 'link'
            : (hasSvg && !rawLabel ? 'icon_button' : (style.cursor === 'pointer' ? 'button' : tag))
    );
    let nearHint = '';
    if (!rawLabel && hasSvg) {
      const siblingInput = el.parentElement?.querySelector?.('input, textarea');
      nearHint = cleanText(siblingInput?.getAttribute('placeholder') || el.parentElement?.innerText || '').slice(0, 40);
    }
    const labelText = (rawLabel || (nearHint ? `Icono junto a: ${nearHint}` : (hasSvg ? 'Botón icono' : 'control'))).slice(0, 80);

    extras.push({
      ref: nextRef++,
      x: cx,
      y: cy,
      w: Math.round(rect.width),
      h: Math.round(rect.height),
      role: roleName,
      name: labelText,
      placeholder: cleanText(el.getAttribute('placeholder') || '').slice(0, 60),
      value: cleanText(el.value || '').slice(0, 60),
      backendDOMNodeId: null
    });
  }
  return extras;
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

export function getLightweightDigest() {
  const bodyText = cleanText(document.body?.innerText || '');
  const hasCaptcha = Boolean(
    document.querySelector('.cf-turnstile, iframe[src*="challenges.cloudflare.com"], iframe[src*="recaptcha"], #cf-wrapper')
  );
  return {
    url: normalizeOfferUrl(window.location.href),
    fullUrl: window.location.href,
    title: cleanText(document.title).slice(0, 140),
    heading: cleanText(document.querySelector('h1')?.textContent || '').slice(0, 140),
    textLength: bodyText.length,
    textHash: `${fnv1aHash(bodyText)}:${bodyText.length}`,
    textDigest: `${bodyText.slice(0, 700)}\n...\n${bodyText.slice(-1200)}`.slice(0, 1950),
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
  const items = [];
  const currentUrl = normalizeOfferUrl(window.location.href);

  const links = [...document.querySelectorAll('main a[href], article a[href], [role="main"] a[href], #listado-avisos a[href], body a[href]')];
  for (const a of links) {
    if (a.closest('header, nav, footer')) continue;
    if (!isVisible(a)) continue;

    const rawHref = a.href || '';
    if (!rawHref.startsWith('http')) continue;
    const cleanUrl = normalizeOfferUrl(rawHref);
    if (!cleanUrl || cleanUrl === currentUrl || seenUrls.has(cleanUrl)) continue;

    const path = new URL(cleanUrl).pathname.toLowerCase();
    const looksLikeOffer =
      /oferta|empleo|trabajo|job|vacante|position/i.test(path) ||
      Boolean(a.closest('article, [class*="offer"], [class*="job"], [data-id]'));
    if (!looksLikeOffer) continue;
    if (/login|registro|empresas\/|salarios|blog|ayuda|faq|terminos|privacidad/i.test(path)) continue;

    const titleText = cleanText(a.querySelector('h1, h2, h3, strong')?.textContent || a.textContent);
    if (titleText.length < 8 || titleText.length > 150) continue;

    const card = a.closest('article, li, [class*="card"], [class*="offer"], div');
    const cardText = cleanText(card?.innerText || titleText).slice(0, 320);
    if (/ya te postulaste|aviso postulado|postulaci[oó]n enviada|ya postulado/i.test(cardText)) continue;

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
