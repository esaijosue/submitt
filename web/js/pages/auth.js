import { ENDPOINTS, ROUTES } from '../config.js';
import { WEB_COPY } from '../copy.es.js';
import { apiFetch, consumeHashToken, getToken, setToken } from '../api.js';
import { trackEvent } from '../analytics.js';
import { setNotice, withButtonBusy } from '../dom.js';

const GOOGLE_ERROR_COPY = {
  google_not_configured: () => WEB_COPY.auth.googleNotConfigured,
  google_suspended: () => WEB_COPY.auth.googleSuspended,
  google_failed: () => WEB_COPY.auth.googleFailed
};

export function initAuthPage() {
  const loginForm = document.getElementById('loginForm');
  if (!loginForm) return;

  const params = new URLSearchParams(window.location.search);
  const isExtAuth = params.get('ext_auth') === '1';
  const extNotice = document.getElementById('extNotice');
  if (isExtAuth) extNotice?.classList.remove('hidden');

  const googleBtn = document.getElementById('googleLoginBtn');
  if (googleBtn && isExtAuth) {
    googleBtn.href = `${ENDPOINTS.googleStart}?ext_auth=1`;
  }

  let authMode = 'login';
  const tabLogin = document.getElementById('tabLogin');
  const tabRegister = document.getElementById('tabRegister');
  const authHeading = document.getElementById('authHeading');
  const submitBtn = document.getElementById('authSubmitBtn');
  const msgEl = document.getElementById('authMsg');

  const setAuthMode = (mode) => {
    authMode = mode;
    tabLogin.classList.toggle('active', mode === 'login');
    tabLogin.setAttribute('aria-selected', mode === 'login' ? 'true' : 'false');
    tabRegister.classList.toggle('active', mode === 'register');
    tabRegister.setAttribute('aria-selected', mode === 'register' ? 'true' : 'false');
    authHeading.textContent = mode === 'login' ? WEB_COPY.auth.loginHeading : WEB_COPY.auth.registerHeading;
  };

  tabLogin.addEventListener('click', () => setAuthMode('login'));
  tabRegister.addEventListener('click', () => setAuthMode('register'));

  if (params.get('mode') === 'register') {
    setAuthMode('register');
  }

  const authErrorCode = params.get('auth_error');
  if (authErrorCode && GOOGLE_ERROR_COPY[authErrorCode]) {
    setNotice(msgEl, GOOGLE_ERROR_COPY[authErrorCode](), 'err');
    params.delete('auth_error');
    const cleanQuery = params.toString();
    history.replaceState(null, '', `${window.location.pathname}${cleanQuery ? `?${cleanQuery}` : ''}`);
  }

  if (window.location.hash.startsWith('#oauth_token=')) {
    const oauthToken = consumeHashToken('#oauth_token=');
    if (oauthToken) {
      setToken(oauthToken);
      trackEvent('login', { method: 'google', ext_auth: isExtAuth });
      if (isExtAuth) {
        setNotice(extNotice, WEB_COPY.auth.extConnectedNotice, 'ok');
      } else {
        apiFetch(ENDPOINTS.me)
          .then((me) => {
            window.location.href = me?.user?.role === 'admin' ? ROUTES.admin : ROUTES.account;
          })
          .catch(() => {
            window.location.href = ROUTES.account;
          });
      }
      return;
    }
  } else if (!isExtAuth && getToken()) {
    apiFetch(ENDPOINTS.me)
      .then((me) => {
        if (me?.user) {
          window.location.href = me.user.role === 'admin' ? ROUTES.admin : ROUTES.account;
        }
      })
      .catch(() => {});
  }

  loginForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const endpoint = authMode === 'login' ? ENDPOINTS.login : ENDPOINTS.register;
    const email = document.getElementById('email').value;
    const password = document.getElementById('password').value;

    withButtonBusy(submitBtn, async () => {
      setNotice(msgEl, '');
      try {
        const data = await apiFetch(endpoint, {
          method: 'POST',
          body: JSON.stringify({ email, password })
        });
        setToken(data.token);
        trackEvent(authMode === 'login' ? 'login' : 'sign_up', {
          method: 'email',
          ext_auth: isExtAuth
        });
        if (!isExtAuth) {
          window.location.href = data.user.role === 'admin' ? ROUTES.admin : ROUTES.account;
          return;
        }
        setNotice(extNotice, WEB_COPY.auth.extConnectedNotice, 'ok');
      } catch (err) {
        setNotice(msgEl, err.message || WEB_COPY.common.unexpectedError, 'err');
      }
    });
  });
}
