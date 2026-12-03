(() => {
  if (window.__submittContentInitialized) return;
  window.__submittContentInitialized = true;

  let depsPromise = null;
  let cachedPortalConfig = {};

  function getDeps() {
    if (!depsPromise) {
      depsPromise = Promise.all([
        import(chrome.runtime.getURL('shared/constants.js')),
        import(chrome.runtime.getURL('shared/copy.es.js')),
        import(chrome.runtime.getURL('portals/registry.js')),
        import(chrome.runtime.getURL('portals/vision-som.js'))
      ]).then(([constants, copy, registry, visionSom]) => ({
        ...constants,
        ...copy,
        resolvePortalModule: registry.resolvePortalModule,
        visionSom
      }));
    }
    return depsPromise;
  }

  function matchesLocalWebOrigin(origin, apiUrl) {
    if (origin === apiUrl.origin) return true;
    const isLoopbackCurrent = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin);
    const isLoopbackApi = apiUrl.hostname === 'localhost' || apiUrl.hostname === '127.0.0.1';
    if (!isLoopbackCurrent || !isLoopbackApi) return false;
    const currentUrl = new URL(origin);
    return currentUrl.protocol === apiUrl.protocol && currentUrl.port === apiUrl.port;
  }

  async function waitForDomSettlement(fn, timeoutMs = 1500) {
    const start = Date.now();
    let last = fn();
    if (last) return last;
    while (Date.now() - start < timeoutMs) {
      await new Promise((r) => setTimeout(r, 180));
      last = fn();
      if (last) return last;
    }
    return last;
  }

  // Registro síncrono de mensajes para evitar carreras al inyectar script
  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    (async () => {
      const {
        BRIDGE_EVENTS,
        MSG_TYPES,
        PAGE_STATES,
        SP_COPY,
        WEB_STORAGE_KEYS,
        resolvePortalModule,
        visionSom
      } = await getDeps();

      if (msg.type === MSG_TYPES.webRefreshProfile) {
        window.postMessage({ type: BRIDGE_EVENTS.webRefresh }, window.location.origin);
        sendResponse({ ok: true });
        return;
      }

      if (msg.type === MSG_TYPES.webClearAuth) {
        window.localStorage.removeItem(WEB_STORAGE_KEYS.token);
        sendResponse({ ok: true });
        return;
      }

      if (msg.type === MSG_TYPES.webApplyTheme) {
        window.localStorage.setItem(WEB_STORAGE_KEYS.theme, msg.theme);
        window.postMessage({ type: BRIDGE_EVENTS.themeApplied, theme: msg.theme }, window.location.origin);
        sendResponse({ ok: true });
        return;
      }

      const mod = resolvePortalModule(window.location.hostname);
      if (!mod) {
        sendResponse({ ok: false, portal: null, pageState: 'UNSUPPORTED' });
        return;
      }

      const config = msg.portalConfig || cachedPortalConfig || {};
      if (msg.portalConfig) cachedPortalConfig = msg.portalConfig;

      if (msg.type === MSG_TYPES.pingPortal) {
        const pageState = mod.detectPageState(config);
        const isJobVisible = [
          PAGE_STATES.SPLIT_VIEW,
          PAGE_STATES.JOB_DETAIL,
          PAGE_STATES.APPLY_FORM,
          PAGE_STATES.APPLIED_CONFIRMATION
        ].includes(pageState);
        const detail = isJobVisible ? mod.extractJobDetail(config) : null;
        const fields = pageState === PAGE_STATES.APPLY_FORM ? mod.extractFormFields(config) : [];
        const searchCount = (pageState === PAGE_STATES.SEARCH_LIST || pageState === PAGE_STATES.SPLIT_VIEW)
          ? mod.extractSearchList(config).length
          : 0;
        const nextPageUrl = mod.getNextPageUrl ? mod.getNextPageUrl(config) : null;
        sendResponse({ ok: true, portal: mod.id, portalLabel: mod.label, pageState, detail, fields, searchCount, nextPageUrl });
        return;
      }

      if (msg.type === MSG_TYPES.extractSearchList) {
        const nextPageUrl = mod.getNextPageUrl ? mod.getNextPageUrl(config) : null;
        sendResponse({ ok: true, portal: mod.id, items: mod.extractSearchList(config), nextPageUrl });
        return;
      }

      if (msg.type === MSG_TYPES.selectJobInList) {
        const prevTitle = mod.extractJobDetail(config).title;
        const selected = mod.selectJobInList ? mod.selectJobInList(msg.jobUrl) : false;
        if (selected) {
          await waitForDomSettlement(() => {
            if (mod.isLoadingDetail?.()) return false;
            const cur = mod.extractJobDetail(config);
            return cur.title && cur.title !== prevTitle;
          }, 1800);
        }
        const pageState = mod.detectPageState(config);
        const detail = mod.extractJobDetail(config);
        sendResponse({ ok: selected, pageState, detail });
        return;
      }

      if (msg.type === MSG_TYPES.extractJobAndForm) {
        const pageState = mod.detectPageState(config);
        const detail = mod.extractJobDetail(config);
        const fields = mod.extractFormFields(config);
        sendResponse({ ok: true, portal: mod.id, pageState, detail, fields });
        return;
      }

      if (msg.type === MSG_TYPES.clickApply) {
        const res = mod.clickApply(config);
        if (res.clicked) {
          await waitForDomSettlement(() => {
            const st = mod.detectPageState(config);
            return [
              PAGE_STATES.APPLY_FORM,
              PAGE_STATES.APPLIED_CONFIRMATION,
              PAGE_STATES.LOGIN_REQUIRED,
              PAGE_STATES.CAPTCHA
            ].includes(st);
          }, 2200);
        }
        const pageState = mod.detectPageState(config);
        const fields = mod.extractFormFields(config);
        sendResponse({ ok: res.clicked, ...res, pageState, fields });
        return;
      }

      if (msg.type === MSG_TYPES.fillForm) {
        const filledIds = mod.fillFormFields(msg.answers || []);
        sendResponse({ ok: true, filledIds });
        return;
      }

      if (msg.type === MSG_TYPES.submitForm) {
        const prevSig = mod.extractFormFields(config).map((f) => f.label).join('|');
        const res = mod.submitForm(config);
        if (res.submitted) {
          await waitForDomSettlement(() => {
            const st = mod.detectPageState(config);
            if ([PAGE_STATES.APPLIED_CONFIRMATION, PAGE_STATES.LOGIN_REQUIRED, PAGE_STATES.CAPTCHA].includes(st)) {
              return true;
            }
            if (st === PAGE_STATES.APPLY_FORM) {
              const curSig = mod.extractFormFields(config).map((f) => f.label).join('|');
              return Boolean(curSig && curSig !== prevSig);
            }
            return st === PAGE_STATES.SPLIT_VIEW || st === PAGE_STATES.JOB_DETAIL;
          }, 1800);
        }
        const pageState = mod.detectPageState(config);
        const fields = pageState === PAGE_STATES.APPLY_FORM ? mod.extractFormFields(config) : [];
        sendResponse({ ok: res.submitted, ...res, pageState, fields });
        return;
      }

      if (msg.type === MSG_TYPES.mountSom) {
        const mounted = visionSom.mountSomOverlay();
        sendResponse({ ok: true, ...mounted });
        return;
      }

      if (msg.type === MSG_TYPES.unmountSom) {
        visionSom.unmountSomOverlay(Boolean(msg.clearRefs));
        sendResponse({ ok: true });
        return;
      }

      if (msg.type === MSG_TYPES.executeSom) {
        const res = visionSom.executeSomActions({
          fillActions: msg.fillActions || [],
          clickIdx: msg.clickIdx ?? null
        });
        visionSom.unmountSomOverlay(true);
        if (res.clicked) {
          await waitForDomSettlement(() => {
            const st = mod.detectPageState(config);
            if ([PAGE_STATES.APPLIED_CONFIRMATION, PAGE_STATES.LOGIN_REQUIRED, PAGE_STATES.CAPTCHA].includes(st)) {
              return true;
            }
            const cur = visionSom.captureSomPageDigest();
            return cur.url !== res.beforeDigest.url || cur.bodySnippet !== res.beforeDigest.bodySnippet;
          }, 2200);
        }
        const afterDigest = visionSom.captureSomPageDigest();
        const pageState = mod.detectPageState(config);
        const detail = mod.extractJobDetail(config);
        const fields = pageState === PAGE_STATES.APPLY_FORM ? mod.extractFormFields(config) : [];
        sendResponse({
          ok: res.filled.length > 0 || res.clicked,
          ...res,
          evidence: {
            urlChanged: afterDigest.url !== res.beforeDigest.url,
            contentChanged: afterDigest.bodySnippet !== res.beforeDigest.bodySnippet
          },
          afterDigest,
          pageState,
          detail,
          fields
        });
        return;
      }

      if (msg.type === MSG_TYPES.resolveActionTargets) {
        let clickElement = null;
        if (msg.clickType === 'submit') {
          clickElement = mod.findSubmitTarget ? mod.findSubmitTarget(config) : null;
        } else if (msg.clickType === 'apply') {
          clickElement = mod.findApplyTarget ? mod.findApplyTarget(config) : null;
        }
        const resolved = await visionSom.resolveCdpTargets({
          answers: msg.answers || [],
          somClickIdx: msg.somClickIdx ?? null,
          clickElement
        });
        sendResponse({ ok: true, ...resolved });
        return;
      }

      if (msg.type === MSG_TYPES.waitSettleEvidence) {
        visionSom.unmountSomOverlay(true);
        const beforeDigest = msg.beforeDigest || visionSom.captureSomPageDigest();
        if (msg.clicked) {
          await waitForDomSettlement(() => {
            const st = mod.detectPageState(config);
            if ([PAGE_STATES.APPLIED_CONFIRMATION, PAGE_STATES.LOGIN_REQUIRED, PAGE_STATES.CAPTCHA].includes(st)) {
              return true;
            }
            const cur = visionSom.captureSomPageDigest();
            return cur.url !== beforeDigest.url || cur.bodySnippet !== beforeDigest.bodySnippet;
          }, 2200);
        }
        const afterDigest = visionSom.captureSomPageDigest();
        const pageState = mod.detectPageState(config);
        const detail = mod.extractJobDetail(config);
        const fields = pageState === PAGE_STATES.APPLY_FORM ? mod.extractFormFields(config) : [];
        sendResponse({
          ok: true,
          clicked: Boolean(msg.clicked),
          submitted: Boolean(msg.clicked),
          evidence: {
            urlChanged: afterDigest.url !== beforeDigest.url,
            contentChanged: afterDigest.bodySnippet !== beforeDigest.bodySnippet
          },
          afterDigest,
          pageState,
          detail,
          fields
        });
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
      WEB_ROUTES,
      WEB_STORAGE_KEYS,
      resolvePortalModule
    } = await getDeps();

    const storedCfg = await chrome.storage.local.get([STORAGE_KEYS.apiBase]);
    let apiUrl;
    try {
      apiUrl = new URL(storedCfg[STORAGE_KEYS.apiBase] || DEFAULT_API_BASE);
    } catch {
      apiUrl = new URL(DEFAULT_API_BASE);
    }

    if (matchesLocalWebOrigin(window.location.origin, apiUrl)) {
      const syncWebToExt = () => {
        const token = window.localStorage.getItem(WEB_STORAGE_KEYS.token);
        if (token) {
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
        if (extToken && !webToken) {
          window.localStorage.setItem(WEB_STORAGE_KEYS.token, extToken);
          if (window.location.pathname === WEB_ROUTES.home || window.location.pathname === WEB_ROUTES.index) {
            window.location.href = WEB_ROUTES.account;
          } else {
            window.location.reload();
          }
          return;
        }
        syncWebToExt();
      });

      chrome.storage.local.get([STORAGE_KEYS.theme], (res) => {
        const webTheme = window.localStorage.getItem(WEB_STORAGE_KEYS.theme);
        const extTheme = res[STORAGE_KEYS.theme];
        if (extTheme && extTheme !== webTheme) {
          window.localStorage.setItem(WEB_STORAGE_KEYS.theme, extTheme);
          window.postMessage({ type: BRIDGE_EVENTS.themeApplied, theme: extTheme }, window.location.origin);
        } else if (webTheme) {
          chrome.runtime.sendMessage({ type: MSG_TYPES.syncTheme, theme: webTheme }).catch(() => {});
        }
      });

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
      return;
    }

    const activeMod = resolvePortalModule(window.location.hostname);
    if (activeMod && document.body) {
      let lastSignature = '';
      let notifyTimer = null;
      const emitChange = () => {
        clearTimeout(notifyTimer);
        notifyTimer = setTimeout(() => {
          const detail = activeMod.extractJobDetail(cachedPortalConfig);
          const sig = `${detail.title}|${detail.company}|${detail.alreadyApplied}`;
          if (sig !== lastSignature) {
            lastSignature = sig;
            chrome.runtime.sendMessage({ type: MSG_TYPES.portalDomChanged }).catch(() => {});
          }
        }, 350);
      };
      const observer = new MutationObserver(emitChange);
      observer.observe(document.body, { childList: true, subtree: true });
      document.addEventListener('click', emitChange, true);
      window.addEventListener('pagehide', () => {
        clearTimeout(notifyTimer);
        observer.disconnect();
        document.removeEventListener('click', emitChange, true);
      }, { once: true });
    }
  })();
})();
