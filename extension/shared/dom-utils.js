import { LIMITS } from './constants.js';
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
