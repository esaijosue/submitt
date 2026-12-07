import { normalizeOfferUrl } from '../shared/dom-utils.js';

export { normalizeOfferUrl };

export function cleanText(text) {
  return String(text || '')
    .replace(/[\uE000-\uF8FF\u200B\uFEFF\u202F]/g, '')
    .replace(/\u00A0/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function isVisible(el) {
  if (!el) return false;
  const win = el.ownerDocument?.defaultView || window;
  const st = win.getComputedStyle(el);
  if (st.display === 'none' || st.visibility === 'hidden' || st.opacity === '0') return false;
  const rect = el.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0;
}

export function fnv1aHash(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16);
}

export function extractSelectedOfferMeta() {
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
  const isNodeRendered = (el) => {
    if (!el) return false;
    if (el.offsetParent === undefined || el.offsetParent !== null) return true;
    const style = typeof window.getComputedStyle === 'function' ? window.getComputedStyle(el) : null;
    return Boolean(style && style.display !== 'none' && style.visibility !== 'hidden' && style.position === 'fixed');
  };

  const hashId = (window.location.hash || '').replace(/^#/, '').trim();
  const isOfferHash = /^(?:[0-9a-f]{16,}|[A-Za-z0-9_-]*\d[A-Za-z0-9_-]{7,})$/i.test(hashId);
  const activeCard = isOfferHash
    ? document.querySelector(`[data-id="${CSS.escape(hashId)}"], [id="${CSS.escape(hashId)}"]`)
    : document.querySelector('article.box_offer.sel, .box_offer.sel');

  const detailRoot = document.querySelector(
    '.box_detail, [data-offers-grid-detail-container], [class*="offer-detail"], [class*="OfferDetail"], #ficha-detalle, #section-detalle, #descripcion-aviso'
  );

  let heading = '';
  const cardTitle = activeCard?.querySelector('a.js-o-link, h2 a, h1 a, h2');
  const cardHeadingTxt = stripTrailingBadges(cleanText(cardTitle?.textContent || '')).slice(0, 140);
  if (!isIgnoredHeading(cardHeadingTxt)) heading = cardHeadingTxt;

  if (!heading) {
    const detailSelectors = [
      '.box_detail h1',
      '.box_detail h2',
      '.box_detail .title_offer',
      '#ficha-detalle h1',
      '#section-detalle h1',
      '[data-offers-grid-detail-container] h1',
      '[data-offers-grid-detail-container] h2',
      '[class*="offer-detail"] h1',
      '[class*="OfferDetail"] h1',
      '[class*="detalle"] h1',
      'main h1',
      'h1'
    ];
    for (const sel of detailSelectors) {
      const matched = Array.from(document.querySelectorAll(sel) || []);
      if (!matched.length) {
        const single = document.querySelector(sel);
        if (single) matched.push(single);
      }
      for (const el of matched) {
        if (!isNodeRendered(el)) continue;
        const txt = stripTrailingBadges(cleanText(el.textContent || '')).slice(0, 140);
        if (!isIgnoredHeading(txt)) {
          heading = txt;
          break;
        }
      }
      if (heading) break;
    }
  }

  const hasBumeranPostularCta = /\/empleos\/[^/?#]+/i.test(pathname)
    && Array.from(document.querySelectorAll('button, a[role="button"], #section-postular-bar a, #pre-postular-bar a') || [])
      .some((el) => isNodeRendered(el) && /^(?:postular(?:me)?(?:\s+ahora)?|enviar\s+postulaci[oó]n)$/i.test(cleanText(el.textContent || '')));

  const isStandaloneBumeranPath = /\/empleos\/(?!busqueda\b)[^/?#]{8,}/i.test(pathname)
    && !document.querySelector('#listado-avisos');

  const isOfferUrl = isOfferHash
    || /\/(ofertas?-de-trabajo|oferta-de-trabajo|empleos\/[^/?#]+-\d+)/i.test(`${pathname}${window.location.search}`)
    || isStandaloneBumeranPath
    || Boolean(detailRoot && cleanText(detailRoot.innerText || '').length > 60)
    || hasBumeranPostularCta;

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

  const effectiveDetailRoot = detailRoot || (!isOfferHash ? (document.querySelector('main') || document.body) : null);

  let company = '';
  const companySelectors = 'a[href*="/empresas/"], a[href*="empresa"], a[data-company], [class*="company"] a, [class*="company"], p.fs16 a, .fc_base a';
  const companyCandidates = [
    ...(effectiveDetailRoot ? [effectiveDetailRoot.querySelector(companySelectors)] : []),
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
    ...(effectiveDetailRoot?.querySelectorAll?.('[class*="location"], [data-location], p.fs13, span.fs13, p:not(:has(a))') || []),
    ...(activeCard?.querySelectorAll?.('[class*="location"], p.fs13, span.fs13') || [])
  ];
  for (const locEl of locCandidates) {
    const locTxt = cleanText(locEl?.textContent || '');
    if (!isTimeOrBadge(locTxt) && locTxt.length <= 60) {
      location = locTxt;
      break;
    }
  }

  const rawDetailText = cleanText(effectiveDetailRoot?.innerText || '').split(/ofertas similares/i)[0] || '';
  const topDetailText = rawDetailText.slice(0, 650).replace(/S\/\.?\s*\d[\d.,]*\s*Es un aproximado a tu sueldo neto/gi, '');
  const salaryRe = /(?:S\/\.?|US?\$|\$|MXN|COP|CLP|ARS|PEN)\s*\d[\d.,]*(?:\s*-\s*(?:S\/\.?|US?\$|\$|MXN|COP|CLP|ARS|PEN)?\s*\d[\d.,]*)?/i;
  const salaryMatch = topDetailText.match(salaryRe)
    || cleanText(activeCard?.innerText || '').match(salaryRe);
  const salary = salaryMatch ? salaryMatch[0].replace(/\s+/g, ' ').trim() : '';

  const visibleAppliedBadge = Array.from(activeCard?.querySelectorAll?.('.postulado, [class*="applied"], [class*="postulad"]') || [])
    .some((el) => isNodeRendered(el) && /\bpostulad[oa]\b/i.test(cleanText(el.textContent || '')));

  const alreadyApplied = Boolean(
    visibleAppliedBadge
    || /(¡?\s*te postulaste correctamente|ya te has postulado|ya te postulaste|ya postulaste a esta|¡?\s*postulaci[oó]n exitosa)/i.test(rawDetailText.slice(0, 2500))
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
  const digestText = bodyText.length <= 1900
    ? bodyText
    : `${bodyText.slice(0, 700)}\n...\n${bodyText.slice(-1200)}`.slice(0, 1950);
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
    textDigest: digestText,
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
  const bumeranStandaloneOffer = /bumeran\./i.test(window.location.hostname || window.location.href || '')
    && /\/empleos\/(?!busqueda\b)[^/?#]+/i.test(window.location.pathname || '')
    && !document.querySelector('#listado-avisos');
  if (bumeranStandaloneOffer) {
    return { items: [], nextPageUrl: null };
  }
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
  const links = rawLinks.sort((a, b) => {
    const ah = a.querySelector('h1, h2, h3') ? 1 : 0;
    const bh = b.querySelector('h1, h2, h3') ? 1 : 0;
    return bh - ah;
  });

  for (const a of links) {
    if (a.closest('header, nav, footer, [class*="related" i], [class*="similar" i], [id*="relacionad" i], [class*="relacionad" i]')) continue;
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
    if (!['https:', 'http:'].includes(parsed.protocol) || parsed.origin !== window.location.origin) continue;
    const path = parsed.pathname.replace(/\/+$/, '').toLowerCase() || '/';
    if (path === currentPath && !cleanUrl.includes('#')) continue;
    if (/(?:^|\/)(?:login|registro|empresas?|salarios|blog|ayuda|faq|terminos|privacidad|busqueda)(?:\/|$)/i.test(path)) continue;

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

  const isAllowedPortalNav = (candidate) => {
    if (!candidate) return null;
    try {
      const parsed = new URL(candidate, window.location.origin);
      if (!['https:', 'http:'].includes(parsed.protocol)) return null;
      if (parsed.origin !== window.location.origin) return null;
      return parsed.href;
    } catch {
      return null;
    }
  };

  let nextPageUrl = isAllowedPortalNav(
    document.querySelector(
      'link[rel="next"], a[rel="next"], a[aria-label*="Siguiente" i], a[href*="page="][aria-label*="Siguiente" i], li.active + li a[href*="page="], a[aria-current="page"] + a[href]'
    )?.getAttribute?.('href') || ''
  );
  if (!nextPageUrl) {
    const nextEl = document.querySelector('[data-path][title="Siguiente"], a.b_next');
    const dataPath = nextEl?.getAttribute?.('data-path');
    if (dataPath) {
      nextPageUrl = isAllowedPortalNav(dataPath);
    }
  }

  return { items, nextPageUrl };
}
