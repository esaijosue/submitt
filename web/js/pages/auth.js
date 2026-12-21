import { ENDPOINTS, MSG_TYPES, ROUTES } from '../config.js';
import { WEB_COPY } from '../copy.es.js';
import { ApiError, apiFetch, clearAuthLoopState, clearSessionAndNotifyExtension, consumeHashToken, getToken, setToken } from '../api.js';
import { getStoredAttribution, getStoredRefCode, trackEvent } from '../analytics.js';
import { setNotice, withButtonBusy } from '../dom.js';

const GOOGLE_ERROR_COPY = {
  google_not_configured: () => WEB_COPY.auth.googleNotConfigured,
  google_suspended: () => WEB_COPY.auth.googleSuspended,
  google_failed: () => WEB_COPY.auth.googleFailed,
  register_daily_limit: () => WEB_COPY.auth.registerDailyLimit
};

export function initAuthPage() {
  const loginForm = document.getElementById('loginForm');
  if (!loginForm) return;

  const params = new URLSearchParams(window.location.search);
  const targetPlanParam = String(params.get('plan') || '').replace(/[^a-z0-9_]/gi, '');
  const resolvePostLoginUrl = (user) => {
    if (user?.role === 'admin') return ROUTES.admin;
    if (targetPlanParam) return `${ROUTES.account}?tab=billing&plan=${encodeURIComponent(targetPlanParam)}`;
    return ROUTES.account;
  };
  const isExtAuth = params.get('ext_auth') === '1';
  const extNotice = document.getElementById('extNotice');
  if (isExtAuth) extNotice?.classList.remove('hidden');

  const googleBtn = document.getElementById('googleLoginBtn');
  if (googleBtn) {
    const googleParams = new URLSearchParams();
    if (isExtAuth) googleParams.set('ext_auth', '1');
    const storedRef = getStoredRefCode();
    if (storedRef) googleParams.set('ref', storedRef);
    const attr = getStoredAttribution();
    if (attr?.source) googleParams.set('src', attr.source);
    if (attr?.landingPath) googleParams.set('land', attr.landingPath);
    if (attr?.referrer) googleParams.set('ref_host', attr.referrer);
    const qs = googleParams.toString();
    if (qs) {
      googleBtn.href = `${ENDPOINTS.googleStart}?${qs}`;
    }
  }

  let authMode = 'login';
  const tabLogin = document.getElementById('tabLogin');
  const tabRegister = document.getElementById('tabRegister');
  const authHeading = document.getElementById('authHeading');
  const submitBtn = document.getElementById('authSubmitBtn');
  const msgEl = document.getElementById('authMsg');
  const forgotToggleBtn = document.getElementById('forgotToggleBtn');
  const forgotForm = document.getElementById('forgotForm');
  const forgotBackBtn = document.getElementById('forgotBackBtn');
  const forgotSubmitBtn = document.getElementById('forgotSubmitBtn');
  const resetForm = document.getElementById('resetForm');
  const resetBackBtn = document.getElementById('resetBackBtn');
  const resetSubmitBtn = document.getElementById('resetSubmitBtn');
  const segmentedEl = loginForm.previousElementSibling;
  const dividerEl = segmentedEl?.previousElementSibling;

  const showAuthView = (view) => {
    const isStandard = view === 'login' || view === 'register';
    loginForm.classList.toggle('hidden', !isStandard);
    forgotForm?.classList.toggle('hidden', view !== 'forgot');
    resetForm?.classList.toggle('hidden', view !== 'reset');
    googleBtn?.classList.toggle('hidden', !isStandard);
    dividerEl?.classList.toggle('hidden', !isStandard);
    segmentedEl?.classList.toggle('hidden', !isStandard);
    if (forgotToggleBtn) forgotToggleBtn.classList.toggle('hidden', view !== 'login');
    if (view === 'forgot') {
      authHeading.textContent = WEB_COPY.auth.forgotHeading;
    } else if (view === 'reset') {
      authHeading.textContent = WEB_COPY.auth.resetHeading;
    }
  };

  const setAuthMode = (mode) => {
    authMode = mode;
    showAuthView(mode);
    tabLogin.classList.toggle('active', mode === 'login');
    tabLogin.setAttribute('aria-selected', mode === 'login' ? 'true' : 'false');
    tabRegister.classList.toggle('active', mode === 'register');
    tabRegister.setAttribute('aria-selected', mode === 'register' ? 'true' : 'false');
    authHeading.textContent = mode === 'login' ? WEB_COPY.auth.loginHeading : WEB_COPY.auth.registerHeading;
  };

  tabLogin.addEventListener('click', () => setAuthMode('login'));
  tabRegister.addEventListener('click', () => setAuthMode('register'));
  forgotToggleBtn?.addEventListener('click', () => {
    setNotice(msgEl, '');
    const emailInput = document.getElementById('email');
    const forgotEmailInput = document.getElementById('forgotEmail');
    if (forgotEmailInput && emailInput?.value) forgotEmailInput.value = emailInput.value;
    showAuthView('forgot');
  });
  forgotBackBtn?.addEventListener('click', () => {
    setNotice(msgEl, '');
    setAuthMode('login');
  });
  resetBackBtn?.addEventListener('click', () => {
    setNotice(msgEl, '');
    setAuthMode('login');
  });

  const resetTokenParam = params.get('reset_token') || '';
  const verifyTokenParam = params.get('verify_token') || '';
  if (resetTokenParam && resetForm) {
    showAuthView('reset');
  } else if (params.get('mode') === 'register') {
    setAuthMode('register');
  }

  if (verifyTokenParam) {
    apiFetch(ENDPOINTS.verifyEmail, {
      method: 'POST',
      body: JSON.stringify({ token: verifyTokenParam })
    })
      .then(() => {
        params.delete('verify_token');
        const cleanQuery = params.toString();
        history.replaceState(null, '', `${window.location.pathname}${cleanQuery ? `?${cleanQuery}` : ''}`);
        setAuthMode('login');
        setNotice(msgEl, WEB_COPY.auth.verifyLoginSuccessNotice, 'ok');
      })
      .catch((err) => {
        setNotice(msgEl, err.message || WEB_COPY.common.unexpectedError, 'err');
      });
  }

  forgotForm?.addEventListener('submit', (e) => {
    e.preventDefault();
    const email = document.getElementById('forgotEmail').value.trim();
    withButtonBusy(forgotSubmitBtn, async () => {
      setNotice(msgEl, '');
      try {
        await apiFetch(ENDPOINTS.forgotPassword, {
          method: 'POST',
          body: JSON.stringify({ email })
        });
        setNotice(msgEl, WEB_COPY.auth.forgotSentNotice, 'ok');
      } catch (err) {
        setNotice(msgEl, err.message || WEB_COPY.common.unexpectedError, 'err');
      }
    });
  });

  resetForm?.addEventListener('submit', (e) => {
    e.preventDefault();
    const password = document.getElementById('resetPassword').value;
    const confirmPassword = document.getElementById('resetPasswordConfirm').value;
    if (password !== confirmPassword) {
      setNotice(msgEl, WEB_COPY.auth.passwordMismatch, 'err');
      return;
    }
    withButtonBusy(resetSubmitBtn, async () => {
      setNotice(msgEl, '');
      try {
        await apiFetch(ENDPOINTS.resetPassword, {
          method: 'POST',
          body: JSON.stringify({ token: resetTokenParam, password })
        });
        params.delete('reset_token');
        const cleanQuery = params.toString();
        history.replaceState(null, '', `${window.location.pathname}${cleanQuery ? `?${cleanQuery}` : ''}`);
        setAuthMode('login');
        setNotice(msgEl, WEB_COPY.auth.resetSuccessNotice, 'ok');
      } catch (err) {
        setNotice(msgEl, err.message || WEB_COPY.common.unexpectedError, 'err');
      }
    });
  });

  const authErrorCode = params.get('auth_error');
  const sessionExpired = params.get('session_expired') === '1';
  if (sessionExpired) {
    setNotice(msgEl, WEB_COPY.auth.sessionExpiredNotice, 'err');
    window.postMessage({ type: MSG_TYPES.authLogout }, window.location.origin);
    window.addEventListener('message', (event) => {
      if (event.source !== window || event.origin !== window.location.origin) return;
      if (event.data?.type === 'SUBMITT_EXT_READY') {
        window.postMessage({ type: MSG_TYPES.authLogout }, window.location.origin);
      }
    });
  }
  if (authErrorCode && GOOGLE_ERROR_COPY[authErrorCode]) {
    setNotice(msgEl, GOOGLE_ERROR_COPY[authErrorCode](), 'err');
    params.delete('auth_error');
    const cleanQuery = params.toString();
    history.replaceState(null, '', `${window.location.pathname}${cleanQuery ? `?${cleanQuery}` : ''}`);
  }

  if (window.location.hash.startsWith('#oauth_token=')) {
    const oauthToken = consumeHashToken('#oauth_token=');
    if (oauthToken) {
      clearAuthLoopState();
      setToken(oauthToken);
      trackEvent('login', { method: 'google', ext_auth: isExtAuth });
      if (isExtAuth) {
        setNotice(extNotice, WEB_COPY.auth.extConnectedNotice, 'ok');
      } else {
        apiFetch(ENDPOINTS.me)
          .then((me) => {
            window.location.href = resolvePostLoginUrl(me?.user);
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
          clearAuthLoopState();
          window.location.href = resolvePostLoginUrl(me.user);
        }
      })
      .catch(async (err) => {
        if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
          await clearSessionAndNotifyExtension({ waitForExtensionMs: 350, postSendWaitMs: 160 });
          setNotice(msgEl, WEB_COPY.auth.sessionExpiredNotice, 'err');
        }
      });
  }

  loginForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const endpoint = authMode === 'login' ? ENDPOINTS.login : ENDPOINTS.register;
    const email = document.getElementById('email').value;
    const password = document.getElementById('password').value;

    withButtonBusy(submitBtn, async () => {
      setNotice(msgEl, '');
      try {
        const storedRef = authMode === 'register' ? getStoredRefCode() : '';
        const storedAttr = authMode === 'register' ? getStoredAttribution() : null;
        const data = await apiFetch(endpoint, {
          method: 'POST',
          body: JSON.stringify({
            email,
            password,
            ...(storedRef ? { referralCode: storedRef } : {}),
            ...(storedAttr ? { attribution: storedAttr } : {})
          })
        });
        clearAuthLoopState();
        setToken(data.token);
        trackEvent(authMode === 'login' ? 'login' : 'sign_up', {
          method: 'email',
          ext_auth: isExtAuth
        });
        if (!isExtAuth) {
          window.location.href = resolvePostLoginUrl(data.user);
          return;
        }
        setNotice(extNotice, WEB_COPY.auth.extConnectedNotice, 'ok');
      } catch (err) {
        setNotice(msgEl, err.message || WEB_COPY.common.unexpectedError, 'err');
      }
    });
  });
}
