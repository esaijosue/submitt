import {
  DEFAULT_API_BASE,
  ENDPOINTS,
  MSG_TYPES,
  PORTALS,
  STORAGE_KEYS,
  TIMINGS,
  WEB_STORAGE_KEYS
} from './shared/constants.js';
import { SP_COPY } from './shared/copy.es.js';

function isSupportedPortalUrl(url = '') {
  try {
    const { hostname } = new URL(url);
    return Object.values(PORTALS).some((portal) => portal.hostRegex.test(hostname));
  } catch {
    return false;
  }
}

async function getManuallyOpenedTabs() {
  try {
    const res = await chrome.storage.session.get([STORAGE_KEYS.manuallyOpenedTabs]);
    return new Set(res[STORAGE_KEYS.manuallyOpenedTabs] || []);
  } catch {
    return new Set();
  }
}

async function setManualTabState(tabId, opened) {
  const tabs = await getManuallyOpenedTabs();
  const hasTab = tabs.has(tabId);
  if (opened === hasTab) return;
  if (opened) tabs.add(tabId);
  else tabs.delete(tabId);
  await chrome.storage.session.set({ [STORAGE_KEYS.manuallyOpenedTabs]: [...tabs] }).catch(() => {});
}

chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: false }).catch(() => {});
chrome.sidePanel.setOptions({ enabled: false }).catch(() => {});

async function syncSidePanelForTab(tabId, url) {
  if (!tabId || !url) return;
  const manualTabs = await getManuallyOpenedTabs();
  const shouldEnable = isSupportedPortalUrl(url) || manualTabs.has(tabId);
  try {
    await chrome.sidePanel.setOptions({
      tabId,
      ...(shouldEnable ? { path: 'sidepanel/sidepanel.html' } : {}),
      enabled: shouldEnable
    });
  } catch {
    // Ignorar pestañas internas de Chrome (chrome://)
  }
}

async function syncAllOpenTabs() {
  try {
    await chrome.sidePanel.setOptions({ enabled: false }).catch(() => {});
    const tabs = await chrome.tabs.query({});
    await Promise.all(tabs.map((tab) => syncSidePanelForTab(tab.id, tab.url || '')));
  } catch {
    // Ignorar errores al enumerar pestañas
  }
}

chrome.runtime.onInstalled.addListener(() => {
  syncAllOpenTabs();
});

chrome.runtime.onStartup.addListener(() => {
  syncAllOpenTabs();
});

chrome.action.onClicked.addListener((tab) => {
  if (!tab?.id) return;
  // Debe llamarse sin await previo para conservar el user gesture en Chrome MV3
  chrome.sidePanel.setOptions({
    tabId: tab.id,
    path: 'sidepanel/sidepanel.html',
    enabled: true
  }).catch(() => {});
  chrome.sidePanel.open({ tabId: tab.id }).catch(() => {});
  setManualTabState(tab.id, true).catch(() => {});
});

chrome.tabs.onActivated.addListener(async ({ tabId }) => {
  try {
    const tab = await chrome.tabs.get(tabId);
    await syncSidePanelForTab(tabId, tab.url || '');
  } catch {
    // Ignorar
  }
});

chrome.tabs.onUpdated.addListener(async (tabId, info, tab) => {
  if (info.url || info.status === 'complete') {
    if (info.url && !isSupportedPortalUrl(info.url)) {
      await setManualTabState(tabId, false);
    }
    await syncSidePanelForTab(tabId, info.url || tab?.url || '');
  }
});

chrome.tabs.onRemoved.addListener((tabId) => {
  setManualTabState(tabId, false).catch(() => {});
});

async function getApiBase() {
  const stored = await chrome.storage.local.get([STORAGE_KEYS.apiBase]);
  return stored[STORAGE_KEYS.apiBase] || DEFAULT_API_BASE;
}

async function getWebTabPatterns() {
  const apiBase = await getApiBase();
  let parsed;
  try {
    parsed = new URL(apiBase);
  } catch {
    parsed = new URL(DEFAULT_API_BASE);
  }
  const patterns = new Set([`${parsed.origin}/*`]);
  if (parsed.hostname === 'localhost') {
    patterns.add(`${parsed.protocol}//127.0.0.1${parsed.port ? `:${parsed.port}` : ''}/*`);
  } else if (parsed.hostname === '127.0.0.1') {
    patterns.add(`${parsed.protocol}//localhost${parsed.port ? `:${parsed.port}` : ''}/*`);
  }
  return [...patterns];
}

async function fetchPortalConfigs(force = false) {
  const cached = await chrome.storage.local.get([STORAGE_KEYS.portalConfigs, STORAGE_KEYS.portalConfigsFetchedAt]);
  const ageMs = Date.now() - (cached[STORAGE_KEYS.portalConfigsFetchedAt] || 0);
  if (!force && cached[STORAGE_KEYS.portalConfigs] && ageMs < TIMINGS.portalConfigTtlMs) {
    return cached[STORAGE_KEYS.portalConfigs];
  }

  try {
    const apiBase = await getApiBase();
    const res = await fetch(`${apiBase.replace(/\/$/, '')}${ENDPOINTS.portalConfigs}`);
    if (res.ok) {
      const data = await res.json();
      await chrome.storage.local.set({
        [STORAGE_KEYS.portalConfigs]: data.portals,
        [STORAGE_KEYS.portalConfigsFetchedAt]: Date.now()
      });
      return data.portals;
    }
  } catch {
    // Usar caché previo si el servidor local está apagado
  }
  return cached[STORAGE_KEYS.portalConfigs] || {};
}

async function sendToTabSafe(tabId, payload) {
  try {
    return await chrome.tabs.sendMessage(tabId, payload);
  } catch {
    await chrome.scripting.executeScript({
      target: { tabId },
      files: ['content.js']
    });
    return chrome.tabs.sendMessage(tabId, payload);
  }
}

async function pullTokenFromOpenWebTabs() {
  const patterns = await getWebTabPatterns();
  const tabs = await chrome.tabs.query({ url: patterns });
  const key = WEB_STORAGE_KEYS.token;
  for (const tab of tabs) {
    if (!tab.id) continue;
    try {
      const [{ result }] = await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        func: (storageKey) => window.localStorage.getItem(storageKey),
        args: [key]
      });
      if (result) {
        await chrome.storage.local.set({ [STORAGE_KEYS.authToken]: result });
        return result;
      }
    } catch {
      // Ignorar pestañas protegidas
    }
  }
  return null;
}

async function notifyOpenWebTabs(payload) {
  const patterns = await getWebTabPatterns();
  const tabs = await chrome.tabs.query({ url: patterns });
  for (const tab of tabs) {
    if (tab.id) {
      chrome.tabs.sendMessage(tab.id, payload).catch(() => {});
    }
  }
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  (async () => {
    if (msg.type === MSG_TYPES.syncAuth) {
      await chrome.storage.local.set({ [STORAGE_KEYS.authToken]: msg.token });
      chrome.runtime.sendMessage({ type: MSG_TYPES.authUpdated }).catch(() => {});
      if (msg.closeAuthTab && sender.tab?.id) {
        setTimeout(() => {
          chrome.tabs.remove(sender.tab.id).catch(() => {});
        }, 350);
      }
      sendResponse({ ok: true });
      return;
    }

    if (msg.type === MSG_TYPES.clearAuth) {
      await chrome.storage.local.remove([STORAGE_KEYS.authToken]);
      if (msg.propagateWeb) {
        await notifyOpenWebTabs({ type: MSG_TYPES.webClearAuth });
      }
      chrome.runtime.sendMessage({ type: MSG_TYPES.authUpdated }).catch(() => {});
      sendResponse({ ok: true });
      return;
    }

    if (msg.type === MSG_TYPES.pullWebAuth) {
      const token = await pullTokenFromOpenWebTabs();
      sendResponse({ ok: Boolean(token), token });
      return;
    }

    if (msg.type === MSG_TYPES.profileUpdated) {
      chrome.runtime.sendMessage({ type: MSG_TYPES.profileUpdated }).catch(() => {});
      sendResponse({ ok: true });
      return;
    }

    if (msg.type === MSG_TYPES.notifyWebProfileUpdated) {
      await notifyOpenWebTabs({ type: MSG_TYPES.webRefreshProfile });
      sendResponse({ ok: true });
      return;
    }

    if (msg.type === MSG_TYPES.syncTheme) {
      await chrome.storage.local.set({ [STORAGE_KEYS.theme]: msg.theme });
      chrome.runtime.sendMessage({ type: MSG_TYPES.themeUpdated, theme: msg.theme }).catch(() => {});
      sendResponse({ ok: true });
      return;
    }

    if (msg.type === MSG_TYPES.notifyWebThemeUpdated) {
      await notifyOpenWebTabs({ type: MSG_TYPES.webApplyTheme, theme: msg.theme });
      sendResponse({ ok: true });
      return;
    }

    if (msg.type === MSG_TYPES.getPortalConfigs) {
      const configs = await fetchPortalConfigs(Boolean(msg.force));
      sendResponse({ ok: true, configs });
      return;
    }

    if (msg.type === MSG_TYPES.captureTabSom) {
      const tab = await chrome.tabs.get(msg.tabId);
      if (!tab.active) {
        await chrome.tabs.update(tab.id, { active: true });
      }
      const mounted = await sendToTabSafe(msg.tabId, { type: MSG_TYPES.mountSom });
      if (!mounted?.ok) {
        sendResponse({ ok: false, error: mounted?.error || SP_COPY.background.contentScriptError });
        return;
      }
      await new Promise((r) => setTimeout(r, 90));
      let dataUrl = '';
      try {
        dataUrl = await chrome.tabs.captureVisibleTab(tab.windowId, {
          format: 'jpeg',
          quality: 80
        });
      } finally {
        await sendToTabSafe(msg.tabId, { type: MSG_TYPES.unmountSom, clearRefs: false }).catch(() => {});
      }
      const imageBase64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : '';
      sendResponse({
        ok: Boolean(imageBase64),
        imageBase64,
        elements: mounted.elements || [],
        digest: mounted.digest || null
      });
      return;
    }

    if (msg.type === MSG_TYPES.cdpExecuteActions) {
      const configs = await fetchPortalConfigs(false);
      const portalConfig = msg.portal ? configs[msg.portal] : configs;
      const resolved = await sendToTabSafe(msg.tabId, {
        type: MSG_TYPES.resolveActionTargets,
        portalConfig,
        answers: msg.answers || [],
        somClickIdx: msg.somClickIdx ?? null,
        clickType: msg.clickType || null
      });

      if (!resolved?.ok) {
        sendResponse({ ok: false, error: resolved?.error || SP_COPY.background.contentScriptError });
        return;
      }

      if ((msg.clickType === 'submit' || msg.clickType === 'apply') && !resolved.clickTarget && msg.somClickIdx == null) {
        sendResponse({
          ok: false,
          submitted: false,
          clicked: false,
          reason: msg.clickType === 'apply' ? SP_COPY.portals.applyBtnMissing : SP_COPY.portals.submitBtnMissing
        });
        return;
      }

      const sleepMs = (ms) => new Promise((r) => setTimeout(r, ms));
      const clickAt = async (cdp, x, y, clickCount = 1) => {
        await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
        await cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount });
        await cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount });
      };

      const debuggee = { tabId: msg.tabId };
      let cdpWorked = false;
      try {
        await chrome.debugger.detach(debuggee).catch(() => {});
        await chrome.debugger.attach(debuggee, '1.3');
        const cdp = (method, params = {}) => chrome.debugger.sendCommand(debuggee, method, params);

        try {
          for (const t of resolved.fillTargets || []) {
            if (t.handledByDom) continue;
            if (t.isCheckboxOrRadio) {
              const want = t.type === 'radio' || t.role === 'radio' ||
                t.value === true || String(t.value).toLowerCase() === 'true' || String(t.value).toLowerCase() === 'si';
              if (t.type === 'radio' || t.role === 'radio' || Boolean(t.currentChecked) !== want) {
                await clickAt(cdp, t.x, t.y, 1);
                await sleepMs(45);
              }
              continue;
            }
            if (t.isTextEntry) {
              await clickAt(cdp, t.x, t.y, 1);
              await sleepMs(35);
              await clickAt(cdp, t.x, t.y, 3);
              await cdp('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'a', code: 'KeyA', windowsVirtualKeyCode: 65, modifiers: 2 });
              await cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: 'a', code: 'KeyA', windowsVirtualKeyCode: 65, modifiers: 2 });
              await cdp('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8 });
              await cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8 });
              await sleepMs(25);
              await cdp('Input.insertText', { text: String(t.value) });
              await sleepMs(55);
            }
          }

          if (resolved.clickTarget && resolved.clickTarget.x > 0 && resolved.clickTarget.y > 0) {
            await sleepMs(45);
            await clickAt(cdp, resolved.clickTarget.x, resolved.clickTarget.y, 1);
          }
          cdpWorked = true;
        } finally {
          await chrome.debugger.detach(debuggee).catch(() => {});
        }
      } catch {
        cdpWorked = false;
      }

      if (!cdpWorked) {
        if (msg.somClickIdx !== null && msg.somClickIdx !== undefined || (msg.answers || []).some((a) => a.somIdx != null)) {
          const fillActions = (msg.answers || []).filter((a) => a.somIdx != null).map((a) => ({ idx: Number(a.somIdx), value: a.value }));
          const domRes = await sendToTabSafe(msg.tabId, {
            type: MSG_TYPES.executeSom,
            portalConfig,
            fillActions,
            clickIdx: msg.somClickIdx ?? null
          });
          sendResponse(domRes);
          return;
        }
        await sendToTabSafe(msg.tabId, { type: MSG_TYPES.fillForm, portalConfig, answers: msg.answers || [] });
        if (msg.clickType === 'apply') {
          sendResponse(await sendToTabSafe(msg.tabId, { type: MSG_TYPES.clickApply, portalConfig }));
          return;
        }
        if (msg.clickType === 'submit') {
          sendResponse(await sendToTabSafe(msg.tabId, { type: MSG_TYPES.submitForm, portalConfig }));
          return;
        }
      }

      const settled = await sendToTabSafe(msg.tabId, {
        type: MSG_TYPES.waitSettleEvidence,
        portalConfig,
        beforeDigest: resolved.beforeDigest,
        clicked: Boolean(resolved.clickTarget)
      });
      sendResponse(settled);
      return;
    }

    if (msg.type === MSG_TYPES.tabCommand) {
      const configs = await fetchPortalConfigs(false);
      const portalConfig = msg.portal ? configs[msg.portal] : configs;
      const result = await sendToTabSafe(msg.tabId, {
        ...msg.payload,
        portalConfig
      });
      sendResponse(result);
      return;
    }

    sendResponse({ ok: false, error: SP_COPY.background.unsupportedAction });
  })().catch((err) => {
    sendResponse({ ok: false, error: err?.message || SP_COPY.background.genericError });
  });

  return true;
});
