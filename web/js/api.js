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

const REJECTED_TOKEN_KEY = 'submitt_rejected_token';
const AUTH_REDIRECT_COUNT_KEY = 'submitt_auth_redirect_count';
const AUTH_REDIRECT_TS_KEY = 'submitt_auth_redirect_ts';
const AUTH_LOOP_WINDOW_MS = 25_000;

export function clearAuthLoopState() {
  try {
    sessionStorage.removeItem(REJECTED_TOKEN_KEY);
    sessionStorage.removeItem(AUTH_REDIRECT_COUNT_KEY);
    sessionStorage.removeItem(AUTH_REDIRECT_TS_KEY);
  } catch {
    // Ignorar en navegación privada restringida
  }
}

export function clearToken({ notifyExtension = false } = {}) {
  localStorage.removeItem(STORAGE_KEYS.token);
  if (notifyExtension) {
    window.postMessage({ type: MSG_TYPES.authLogout }, window.location.origin);
  }
}

export async function clearSessionAndNotifyExtension({ waitForExtensionMs = 350, postSendWaitMs = 160 } = {}) {
  localStorage.removeItem(STORAGE_KEYS.token);

  const sendLogoutSignal = () => {
    window.postMessage({ type: MSG_TYPES.authLogout }, window.location.origin);
  };

  sendLogoutSignal();

  const extReady = document.documentElement?.dataset?.submittExtInstalled === '1';
  if (!extReady && waitForExtensionMs > 0) {
    await new Promise((resolve) => {
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        window.removeEventListener('message', onExtReady);
        clearTimeout(timer);
        resolve();
      };
      const onExtReady = (event) => {
        if (event.source !== window || event.origin !== window.location.origin) return;
        if (event.data?.type === 'SUBMITT_EXT_READY') {
          sendLogoutSignal();
          finish();
        }
      };
      const timer = setTimeout(finish, waitForExtensionMs);
      window.addEventListener('message', onExtReady);
    });
  }

  if (postSendWaitMs > 0) {
    await new Promise((resolve) => setTimeout(resolve, postSendWaitMs));
  }
}

export async function handleInvalidSession(rejectedToken, loginRoute = '/login') {
  const token = String(rejectedToken || '').trim();
  let prevToken = '';
  let prevCount = 0;
  let prevTs = 0;
  try {
    prevToken = sessionStorage.getItem(REJECTED_TOKEN_KEY) || '';
    prevTs = Number(sessionStorage.getItem(AUTH_REDIRECT_TS_KEY) || 0);
    if (prevTs && Date.now() - prevTs <= AUTH_LOOP_WINDOW_MS) {
      prevCount = Number(sessionStorage.getItem(AUTH_REDIRECT_COUNT_KEY) || 0);
    }
  } catch {
    prevCount = 0;
  }

  const loopDetected = Boolean((token && prevToken === token && prevCount >= 1) || prevCount >= 2);
  await clearSessionAndNotifyExtension({
    waitForExtensionMs: loopDetected ? 0 : 400,
    postSendWaitMs: loopDetected ? 0 : 180
  });

  if (loopDetected) {
    // Mantiene limpia la sesión de extensión mientras queda en pantalla sin rebotar
    const onReady = (event) => {
      if (event.source !== window || event.origin !== window.location.origin) return;
      if (event.data?.type === 'SUBMITT_EXT_READY') {
        window.postMessage({ type: MSG_TYPES.authLogout }, window.location.origin);
      }
    };
    window.addEventListener('message', onReady);
    return { loopDetected: true };
  }

  try {
    if (token) sessionStorage.setItem(REJECTED_TOKEN_KEY, token);
    sessionStorage.setItem(AUTH_REDIRECT_COUNT_KEY, String(prevCount + 1));
    sessionStorage.setItem(AUTH_REDIRECT_TS_KEY, String(Date.now()));
  } catch {
    // Ignorar
  }

  const sep = loginRoute.includes('?') ? '&' : '?';
  window.location.href = `${loginRoute}${sep}session_expired=1`;
  return { loopDetected: false };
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
