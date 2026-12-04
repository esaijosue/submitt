import { LIMITS, PORTALS } from './constants.js';
import { SP_COPY } from './copy.es.js';

export function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function validatePdfFile(file) {
  if (!file) return { ok: false, error: '' };
  if (file.type !== 'application/pdf' && !/\.pdf$/i.test(file.name)) {
    return { ok: false, error: SP_COPY.cv.invalidFormat };
  }
  if (file.size > LIMITS.maxPdfBytes) {
    return { ok: false, error: SP_COPY.cv.tooLarge };
  }
  return { ok: true, error: '' };
}

export function readFileAsBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error(SP_COPY.cv.readError));
    reader.readAsDataURL(file);
  });
}

export function extractMaxOfferedSalaryPen(text) {
  const src = String(text || '');
  const matches = [...src.matchAll(/(?:s\/\.?|pen)\s*(\d[\d.,]*)/gi)];
  const amounts = [];
  for (const m of matches) {
    let rawNum = m[1].replace(/[.,]$/, '');
    rawNum = rawNum.replace(/[.,]\d{2}$/, '');
    const digits = rawNum.replace(/[^\d]/g, '');
    const value = Number(digits);
    if (Number.isFinite(value) && value >= 300 && value <= 100000) {
      amounts.push(value);
    }
  }
  return amounts.length ? Math.max(...amounts) : null;
}

export function evaluateJobLocalFilters(text, prefs = {}) {
  const corpus = String(text || '').toLowerCase();
  const excluded = (prefs.excludedKeywords || []).map((k) => String(k).trim().toLowerCase()).filter(Boolean);
  const hitExcluded = excluded.find((kw) => corpus.includes(kw));
  if (hitExcluded) {
    return { skip: true, reason: 'excluded', matched: hitExcluded };
  }

  const required = (prefs.requiredKeywords || []).map((k) => String(k).trim().toLowerCase()).filter(Boolean);
  if (required.length > 0 && !required.some((kw) => corpus.includes(kw))) {
    return { skip: true, reason: 'missing_required' };
  }

  const offeredPen = extractMaxOfferedSalaryPen(text);
  const targetSalary = Number(prefs.expectedSalaryPen || 0);
  if (targetSalary > 0 && offeredPen !== null && offeredPen < Math.round(targetSalary * 0.8)) {
    return { skip: true, reason: 'low_salary', offeredPen, targetSalary };
  }

  return { skip: false, offeredPen };
}

export function normalizePortalSearchUrl(rawUrl) {
  let parsed;
  try {
    parsed = new URL(String(rawUrl || '').trim());
  } catch {
    return null;
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
  const portalMeta = Object.values(PORTALS).find((p) => p.hostRegex.test(parsed.hostname));
  if (!portalMeta) return null;

  // Quitar fragmentos tipo #77DA... de avisos abiertos en Computrabajo para conservar la lista filtrada
  parsed.hash = '';
  const cleanUrl = parsed.href.slice(0, 420);
  const slug = parsed.pathname
    .replace(/^\/+/, '')
    .replace(/\.html$/i, '')
    .replace(/empleos-busqueda-|trabajo-de-|empleos-en-/gi, '')
    .replace(/[-/]+/g, ' ')
    .trim();
  const shortSlug = slug ? slug.slice(0, 34) : parsed.hostname.replace(/^www\./, '');
  const label = `${portalMeta.label} · ${shortSlug.charAt(0).toUpperCase()}${shortSlug.slice(1)}`;

  return {
    id: `url_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    url: cleanUrl,
    portal: portalMeta.id,
    label,
    enabled: true
  };
}
