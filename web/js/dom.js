import { PDF_LIMITS } from './config.js';
import { WEB_COPY } from './copy.es.js';

export function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function sanitizeUrl(rawUrl) {
  const value = String(rawUrl || '').trim();
  if (!value) return '#';
  try {
    const parsed = new URL(value, window.location.origin);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.href;
    }
  } catch {
    // URL inválida
  }
  return '#';
}

export function formatDatePe(isoString) {
  return new Date(isoString).toLocaleDateString('es-PE');
}

export function setNotice(el, message = '', tone = '') {
  if (!el) return;
  if (!message) {
    el.classList.add('hidden');
    return;
  }
  el.textContent = message;
  el.classList.remove('hidden', 'ok', 'err');
  if (tone === 'ok' || tone === 'err') {
    el.classList.add(tone);
  }
}

export async function withButtonBusy(btn, fn) {
  if (!btn || btn.disabled) return;
  btn.disabled = true;
  try {
    return await fn();
  } finally {
    btn.disabled = false;
  }
}

export function validatePdfFile(file) {
  if (!file) return { ok: false, error: '' };
  if (file.type !== 'application/pdf' && !/\.pdf$/i.test(file.name)) {
    return { ok: false, error: WEB_COPY.cv.invalidFormat };
  }
  if (file.size > PDF_LIMITS.maxBytes) {
    return { ok: false, error: WEB_COPY.cv.tooLarge };
  }
  return { ok: true, error: '' };
}

export function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error(WEB_COPY.cv.readError));
    reader.readAsDataURL(file);
  });
}
