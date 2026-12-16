(() => {
  if (window.__submittContentInitialized) return;
  window.__submittContentInitialized = true;

  let depsPromise = null;

  function getDeps() {
    if (!depsPromise) {
      depsPromise = Promise.all([
        import(chrome.runtime.getURL('shared/constants.js')),
        import(chrome.runtime.getURL('shared/copy.es.js')),
        import(chrome.runtime.getURL('agent/som-overlay.js'))
      ]).then(([constants, copy, somOverlay]) => ({
        ...constants,
        ...copy,
        somOverlay
      }));
    }
    return depsPromise;
  }

  function matchesLocalWebOrigin(origin, apiUrl, webAppOrigins = []) {
    if (webAppOrigins.includes(origin) || origin === apiUrl.origin) return true;
    const isLoopbackCurrent = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin);
    const isLoopbackApi = apiUrl.hostname === 'localhost' || apiUrl.hostname === '127.0.0.1';
    if (!isLoopbackCurrent || !isLoopbackApi) return false;
    const currentUrl = new URL(origin);
    return currentUrl.protocol === apiUrl.protocol && currentUrl.port === apiUrl.port;
  }

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    (async () => {
      const {
        BRIDGE_EVENTS,
        MSG_TYPES,
        SP_COPY,
        WEB_STORAGE_KEYS,
        somOverlay
      } = await getDeps();

      if (msg.type === MSG_TYPES.webRefreshProfile) {
        window.postMessage({ type: BRIDGE_EVENTS.webRefresh }, window.location.origin);
        sendResponse({ ok: true });
        return;
      }

      if (msg.type === MSG_TYPES.webClearAuth) {
        window.localStorage.removeItem(WEB_STORAGE_KEYS.token);
        window.location.reload();
        sendResponse({ ok: true });
        return;
      }

      if (msg.type === MSG_TYPES.webApplyTheme) {
        window.localStorage.setItem(WEB_STORAGE_KEYS.theme, msg.theme);
        window.postMessage({ type: BRIDGE_EVENTS.themeApplied, theme: msg.theme }, window.location.origin);
        sendResponse({ ok: true });
        return;
      }

      if (msg.type === MSG_TYPES.getPageSnapshot) {
        sendResponse({
          ok: true,
          innerWidth: window.innerWidth,
          innerHeight: window.innerHeight,
          digest: somOverlay.getLightweightDigest({ includeFullText: Boolean(msg.includeFullText) })
        });
        return;
      }

      if (msg.type === MSG_TYPES.paintSom) {
        const baseBoxes = Array.isArray(msg.boxes) ? msg.boxes : [];
        let extras = [];
        let selectOptionsByCenter = [];
        let outlineText = '';
        let modalScoped = false;
        if (msg.scanExtras) {
          const scanned = somOverlay.scanExtraClickableIcons(baseBoxes, msg.nextRef || (baseBoxes.length + 1));
          extras = scanned?.extras || [];
          selectOptionsByCenter = scanned?.selectOptionsByCenter || [];
          outlineText = scanned?.outlineText || '';
          modalScoped = Boolean(scanned?.modalScoped);
        }
        if (msg.paint !== false) {
          somOverlay.paintSomBoxes([...baseBoxes, ...extras]);
        }
        sendResponse({ ok: true, extras, selectOptionsByCenter, outlineText, modalScoped });
        return;
      }

      if (msg.type === MSG_TYPES.clearSom) {
        somOverlay.clearSomOverlay();
        sendResponse({ ok: true });
        return;
      }

      if (msg.type === MSG_TYPES.scanOfferLinks) {
        const res = somOverlay.scanVisibleOfferLinks();
        sendResponse({ ok: true, ...res });
        return;
      }

      sendResponse({ ok: false, error: SP_COPY.background.unknownMessage });
    })().catch(async (err) => {
      const deps = await getDeps().catch(() => null);
      const fallbackMsg = deps?.SP_COPY?.background?.contentScriptError || 'Content error';
      sendResponse({ ok: false, error: err?.message || fallbackMsg });
    });

    return true;
  });

  (async () => {
    const {
      BRIDGE_EVENTS,
      DEFAULT_API_BASE,
      MSG_TYPES,
      STORAGE_KEYS,
      THEMES,
      WEB_APP_ORIGINS,
      WEB_ROUTES,
      WEB_STORAGE_KEYS
    } = await getDeps();

    const storedCfg = await chrome.storage.local.get([STORAGE_KEYS.apiBase]);
    let apiUrl;
    try {
      apiUrl = new URL(storedCfg[STORAGE_KEYS.apiBase] || DEFAULT_API_BASE);
    } catch {
      apiUrl = new URL(DEFAULT_API_BASE);
    }

    if (matchesLocalWebOrigin(window.location.origin, apiUrl, WEB_APP_ORIGINS)) {
      document.documentElement.dataset.submittExtInstalled = '1';
      window.postMessage({ type: 'SUBMITT_EXT_READY' }, window.location.origin);
      window.addEventListener('message', (event) => {
        if (event.source !== window || event.origin !== window.location.origin) return;
        if (event.data?.type === BRIDGE_EVENTS.authSync) {
          chrome.runtime.sendMessage({
            type: MSG_TYPES.syncAuth,
            token: event.data.token,
            closeAuthTab: window.location.search.includes(WEB_ROUTES.extAuthQuery)
          }).catch(() => {});
        }
        if (event.data?.type === BRIDGE_EVENTS.authLogout) {
          chrome.runtime.sendMessage({ type: MSG_TYPES.clearAuth }).catch(() => {});
        }
        if (event.data?.type === BRIDGE_EVENTS.profileUpdated) {
          chrome.runtime.sendMessage({ type: MSG_TYPES.profileUpdated }).catch(() => {});
        }
        if (event.data?.type === BRIDGE_EVENTS.themeSync) {
          chrome.runtime.sendMessage({ type: MSG_TYPES.syncTheme, theme: event.data.theme }).catch(() => {});
        }
      });

      const parseJwtPayload = (rawToken) => {
        try {
          const part = String(rawToken || '').split('.')[1];
          if (!part) return null;
          const b64 = part.replace(/-/g, '+').replace(/_/g, '/');
          const pad = '='.repeat((4 - (b64.length % 4)) % 4);
          return JSON.parse(atob(b64 + pad));
        } catch {
          return null;
        }
      };

      const isJwtExpired = (rawToken) => {
        const payload = parseJwtPayload(rawToken);
        if (!payload?.userId || !payload?.exp) return true;
        return Date.now() >= Number(payload.exp) - 5000;
      };

      const syncWebToExt = () => {
        const token = window.localStorage.getItem(WEB_STORAGE_KEYS.token);
        if (token && !isJwtExpired(token)) {
          chrome.runtime.sendMessage({
            type: MSG_TYPES.syncAuth,
            token,
            closeAuthTab: window.location.search.includes(WEB_ROUTES.extAuthQuery)
          }).catch(() => {});
        }
      };

      chrome.storage.local.get([STORAGE_KEYS.authToken], (res) => {
        const webToken = window.localStorage.getItem(WEB_STORAGE_KEYS.token);
        const extToken = res[STORAGE_KEYS.authToken];
        if (extToken && isJwtExpired(extToken)) {
          chrome.runtime.sendMessage({ type: MSG_TYPES.clearAuth }).catch(() => {});
          if (webToken && isJwtExpired(webToken)) {
            window.localStorage.removeItem(WEB_STORAGE_KEYS.token);
          }
          return;
        }

        const { pathname, search } = window.location;
        const isLoginPath = pathname === WEB_ROUTES.login || pathname === WEB_ROUTES.loginAlt;
        if (isLoginPath && (search.includes('session_expired=1') || search.includes('auth_error='))) {
          return;
        }

        if (extToken && !webToken) {
          window.localStorage.setItem(WEB_STORAGE_KEYS.token, extToken);
          if (isLoginPath) {
            const payload = parseJwtPayload(extToken);
            window.location.href = payload?.role === 'admin' ? WEB_ROUTES.admin : WEB_ROUTES.account;
          } else if (
            pathname === WEB_ROUTES.account ||
            pathname === WEB_ROUTES.accountAlt ||
            pathname === WEB_ROUTES.admin ||
            pathname === WEB_ROUTES.adminAlt
          ) {
            window.location.reload();
          } else {
            window.postMessage({ type: BRIDGE_EVENTS.webRefresh }, window.location.origin);
          }
          return;
        }
        syncWebToExt();
      });

      chrome.storage.local.get([STORAGE_KEYS.theme], (res) => {
        const webTheme = window.localStorage.getItem(WEB_STORAGE_KEYS.theme);
        const extTheme = res[STORAGE_KEYS.theme];
        if (THEMES.includes(extTheme) && extTheme !== webTheme) {
          window.localStorage.setItem(WEB_STORAGE_KEYS.theme, extTheme);
          window.postMessage({ type: BRIDGE_EVENTS.themeApplied, theme: extTheme }, window.location.origin);
        } else if (!extTheme && THEMES.includes(webTheme)) {
          chrome.runtime.sendMessage({ type: MSG_TYPES.syncTheme, theme: webTheme }).catch(() => {});
        }
      });
      return;
    }

    if (document.body) {
      let lastSig = '';
      let notifyTimer = null;
      const emitChange = () => {
        clearTimeout(notifyTimer);
        notifyTimer = setTimeout(() => {
          const headingEl = document.querySelector('h1') || document.querySelector('.box_detail h2');
          const h1 = (headingEl?.textContent || '').trim().slice(0, 80);
          const sig = `${window.location.href}|${h1}`;
          if (sig !== lastSig) {
            lastSig = sig;
            chrome.runtime.sendMessage({ type: MSG_TYPES.portalDomChanged }).catch(() => {});
          }
        }, 450);
      };
      const observer = new MutationObserver(emitChange);
      observer.observe(document.body, { childList: true, subtree: true });
      window.addEventListener('hashchange', emitChange);
      window.addEventListener('pagehide', () => {
        clearTimeout(notifyTimer);
        window.removeEventListener('hashchange', emitChange);
        observer.disconnect();
      }, { once: true });
    }
  })();
})();
