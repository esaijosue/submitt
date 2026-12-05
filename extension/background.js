import {
  DEFAULT_API_BASE,
  ENDPOINTS,
  MSG_TYPES,
  PORTALS,
  STORAGE_KEYS,
  THEMES,
  TIMINGS,
  WEB_STORAGE_KEYS,
  WEB_TAB_URL_PATTERNS
} from './shared/constants.js';
import { SP_COPY } from './shared/copy.es.js';
import { executeAgentActions, observeTab } from './background/cdp-agent.js';
import {
  AUTOPILOT_ALARM,
  checkCatchUpAutopilotOnStartup,
  getAutopilotSnapshot,
  runAutopilotCycle,
  saveAutopilotConfig,
  stopAutopilotRun,
  syncAutopilotAlarm
} from './background/autopilot.js';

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
  syncAutopilotAlarm().catch(() => {});
});

chrome.runtime.onStartup.addListener(() => {
  syncAllOpenTabs();
  checkCatchUpAutopilotOnStartup().catch(() => {});
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm?.name !== AUTOPILOT_ALARM) return;
  runAutopilotCycle({
    trigger: 'alarm',
    sendToTabSafe,
    observeTabFn: (tid) => observeTab(tid, sendToTabSafe),
    actOnTabFn: (tid, actions, refs) => executeAgentActions(tid, actions, refs, sendToTabSafe)
  }).catch(() => {});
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
  const patterns = new Set([...WEB_TAB_URL_PATTERNS, `${parsed.origin}/*`]);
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

async function notifyOpenWebTabs(payload, excludeTabId = null) {
  const patterns = await getWebTabPatterns();
  const tabs = await chrome.tabs.query({ url: patterns });
  await Promise.all(
    tabs
      .filter((tab) => tab.id && tab.id !== excludeTabId)
      .map((tab) => sendToTabSafe(tab.id, payload).catch(() => {}))
  );
}

async function persistAndBroadcastTheme(theme, sourceTabId = null) {
  const validTheme = THEMES.includes(theme) ? theme : 'system';
  await chrome.storage.local.set({ [STORAGE_KEYS.theme]: validTheme });
  chrome.runtime.sendMessage({ type: MSG_TYPES.themeUpdated, theme: validTheme }).catch(() => {});
  await notifyOpenWebTabs({ type: MSG_TYPES.webApplyTheme, theme: validTheme }, sourceTabId);
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  (async () => {
    if (msg.type === MSG_TYPES.syncAuth) {
      if (typeof msg.token !== 'string' || msg.token.trim().length < 10) {
        sendResponse({ ok: false });
        return;
      }
      await chrome.storage.local.set({ [STORAGE_KEYS.authToken]: msg.token.trim() });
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
      await persistAndBroadcastTheme(msg.theme, sender?.tab?.id ?? null);
      sendResponse({ ok: true });
      return;
    }

    if (msg.type === MSG_TYPES.notifyWebThemeUpdated) {
      await persistAndBroadcastTheme(msg.theme);
      sendResponse({ ok: true });
      return;
    }

    if (msg.type === MSG_TYPES.getPortalConfigs) {
      const configs = await fetchPortalConfigs(Boolean(msg.force));
      sendResponse({ ok: true, configs });
      return;
    }

    if (msg.type === MSG_TYPES.agentObserve) {
      const obs = await observeTab(msg.tabId, sendToTabSafe);
      sendResponse(obs);
      return;
    }

    if (msg.type === MSG_TYPES.agentAct) {
      const actRes = await executeAgentActions(msg.tabId, msg.actions || [], msg.refs || {}, sendToTabSafe);
      sendResponse(actRes);
      return;
    }

    if (msg.type === MSG_TYPES.tabCommand) {
      const result = await sendToTabSafe(msg.tabId, msg.payload);
      sendResponse(result);
      return;
    }

    if (msg.type === MSG_TYPES.autopilotGetState) {
      const snapshot = await getAutopilotSnapshot();
      sendResponse({ ok: true, ...snapshot });
      return;
    }

    if (msg.type === MSG_TYPES.autopilotSaveConfig) {
      const updated = await saveAutopilotConfig(msg.config);
      sendResponse({ ok: true, ...updated });
      return;
    }

    if (msg.type === MSG_TYPES.autopilotRunNow) {
      runAutopilotCycle({
        trigger: 'manual',
        sendToTabSafe,
        observeTabFn: (tid) => observeTab(tid, sendToTabSafe),
        actOnTabFn: (tid, actions, refs) => executeAgentActions(tid, actions, refs, sendToTabSafe)
      }).catch(() => {});
      sendResponse({ ok: true });
      return;
    }

    if (msg.type === MSG_TYPES.autopilotStop) {
      const stopped = await stopAutopilotRun();
      sendResponse({ ok: true, ...stopped });
      return;
    }

    sendResponse({ ok: false, error: SP_COPY.background.unsupportedAction });
  })().catch((err) => {
    sendResponse({ ok: false, error: err?.message || SP_COPY.background.genericError });
  });

  return true;
});
