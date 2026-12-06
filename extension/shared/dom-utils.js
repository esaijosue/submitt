import { LIMITS, PORTALS } from './constants.js';
import { SP_COPY } from './copy.es.js';

export function clipOutlineHeadTail(text, maxChars = 7800) {
  const src = String(text || '');
  if (src.length <= maxChars) return src;
  const lines = src.split('\n');
  const headBudget = Math.floor(maxChars * 0.78);
  const tailBudget = Math.max(180, maxChars - headBudget - 48);
  const head = [];
  let headLen = 0;
  for (const line of lines) {
    if (headLen + line.length + 1 > headBudget) break;
    head.push(line);
    headLen += line.length + 1;
  }
  const tail = [];
  let tailLen = 0;
  for (let i = lines.length - 1; i >= head.length; i--) {
    const line = lines[i];
    if (tailLen + line.length + 1 > tailBudget) break;
    tail.unshift(line);
    tailLen += line.length + 1;
  }
  const omitted = Math.max(0, lines.length - head.length - tail.length);
  if (omitted === 0) return src.slice(0, maxChars);
  return [...head, `... (${omitted} líneas intermedias omitidas) ...`, ...tail].join('\n').slice(0, maxChars);
}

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

function parsePenToken(rawToken) {
  let rawNum = String(rawToken || '').replace(/[.,\s]+$/, '');
  rawNum = rawNum.replace(/[.,]\d{2}$/, '');
  const digits = rawNum.replace(/[^\d]/g, '');
  const value = Number(digits);
  return Number.isFinite(value) && value >= 300 && value <= 100000 ? value : null;
}

export function extractMaxOfferedSalaryPen(text) {
  const src = String(text || '');
  const amounts = [];
  const pushVal = (tok) => {
    const v = parsePenToken(tok);
    if (v !== null) amounts.push(v);
  };

  for (const m of src.matchAll(/(?:s\/\.?|pen)\s*(\d[\d.,\s]*)(?:\s*(?:-|–|a|hasta)\s*(?:s\/\.?|pen)?\s*(\d[\d.,\s]*))?/gi)) {
    pushVal(m[1]);
    if (m[2]) pushVal(m[2]);
  }
  for (const m of src.matchAll(/(\d[\d.,]*)\s*soles\b/gi)) {
    pushVal(m[1]);
  }
  return amounts.length ? Math.max(...amounts) : null;
}

export function evaluateJobLocalFilters(text, prefs = {}, { checkMissingSalary = false } = {}) {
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
  if (targetSalary > 0 && offeredPen !== null && offeredPen < targetSalary) {
    return { skip: true, reason: 'low_salary', offeredPen, targetSalary };
  }
  if (checkMissingSalary && targetSalary > 0 && offeredPen === null) {
    return { skip: true, reason: 'missing_salary', offeredPen: null, targetSalary };
  }

  return { skip: false, offeredPen };
}

export function normalizeOfferUrl(rawUrl) {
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
