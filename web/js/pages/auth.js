import { ENDPOINTS, ROUTES } from '../config.js';
import { WEB_COPY } from '../copy.es.js';
import { apiFetch, setToken } from '../api.js';
import { setNotice, withButtonBusy } from '../dom.js';

export function initAuthPage() {
  const loginForm = document.getElementById('loginForm');
  if (!loginForm) return;

  const isExtAuth = window.location.search.includes('ext_auth=1');
  const extNotice = document.getElementById('extNotice');
  if (isExtAuth) extNotice?.classList.remove('hidden');

  let authMode = 'login';
  const tabLogin = document.getElementById('tabLogin');
  const tabRegister = document.getElementById('tabRegister');
  const authHeading = document.getElementById('authHeading');
  const submitBtn = document.getElementById('authSubmitBtn');
  const msgEl = document.getElementById('authMsg');

  const setAuthMode = (mode) => {
    authMode = mode;
    tabLogin.classList.toggle('active', mode === 'login');
    tabRegister.classList.toggle('active', mode === 'register');
    authHeading.textContent = mode === 'login' ? WEB_COPY.auth.loginHeading : WEB_COPY.auth.registerHeading;
  };

  tabLogin.addEventListener('click', () => setAuthMode('login'));
  tabRegister.addEventListener('click', () => setAuthMode('register'));

  const params = new URLSearchParams(window.location.search);
  if (params.get('mode') === 'register') {
    setAuthMode('register');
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
        if (!isExtAuth) {
          window.location.href = data.user.role === 'admin' ? ROUTES.admin : ROUTES.account;
          return;
        }
        setNotice(extNotice, WEB_COPY.auth.extConnectedNotice, 'ok');
      } catch (err) {
        setNotice(msgEl, err.message, 'err');
      }
    });
  });
}
