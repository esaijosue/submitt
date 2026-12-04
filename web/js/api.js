import { MSG_TYPES, STORAGE_KEYS } from './config.js';
import { WEB_COPY } from './copy.es.js';

export class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

export function consumeHashToken(prefix) {
  if (!window.location.hash.startsWith(prefix)) return '';
  let value = '';
  try {
    value = decodeURIComponent(window.location.hash.slice(prefix.length));
  } catch {
    value = '';
  }
  history.replaceState(null, '', window.location.pathname + window.location.search);
  return value;
}

export function getToken() {
  const tokenFromHash = consumeHashToken('#ext_token=');
  if (tokenFromHash) {
    localStorage.setItem(STORAGE_KEYS.token, tokenFromHash);
  }
  return localStorage.getItem(STORAGE_KEYS.token);
}

export function setToken(token) {
  localStorage.setItem(STORAGE_KEYS.token, token);
  window.postMessage({ type: MSG_TYPES.authSync, token }, window.location.origin);
}

export function clearToken({ notifyExtension = false } = {}) {
  localStorage.removeItem(STORAGE_KEYS.token);
  if (notifyExtension) {
    window.postMessage({ type: MSG_TYPES.authLogout }, window.location.origin);
  }
}

export async function apiFetch(path, options = {}) {
  const headers = { 'Content-Type': 'application/json', ...(options.headers || {}) };
  const token = getToken();
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch(path, { ...options, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new ApiError(res.status, data.error || WEB_COPY.common.httpError(res.status));
  }
  return data;
}
