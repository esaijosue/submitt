import { LIMITS, MSG_TYPES, PORTALS } from '../shared/constants.js';
import { SP_COPY } from '../shared/copy.es.js';
import { ApiError } from '../shared/api.js';
import { escapeHtml } from '../shared/dom-utils.js';
import { els, sendTabCommand, state } from './state.js';
import { applyThemeUI, initSidepanelTheme } from './theme.js';
import { createSessionController } from './auth-cv-view.js';
import { appendFeedCard } from './feed-renderer.js';
import { processSingleJobTab, runBatchFromSearchList } from './apply-runner.js';

function detectPortalMetaFromUrl(url) {
  try {
    const { hostname } = new URL(url);
    return Object.values(PORTALS).find((p) => p.hostRegex.test(hostname)) || null;
  } catch {
    return null;
  }
}

function showContextBanner(label, title, sub = '') {
  els.jobCard.classList.remove('hidden');
  els.contextStateLabel.textContent = label;
  els.contextTitle.textContent = title;
  els.contextSub.textContent = sub;
}

async function getActiveTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab || null;
}

async function refreshActiveTabState() {
  const mySeq = ++state.refreshSeq;
  state.activeTab = await getActiveTab();
  if (mySeq !== state.refreshSeq) return;

  const url = state.activeTab?.url || '';
  const isHttpTab = /^https?:\/\//i.test(url);
  if (!isHttpTab) {
    state.tabInfo = null;
    els.portalBadge.classList.add('hidden');
    els.portalPill.classList.remove('hidden');
    els.portalPill.textContent = SP_COPY.common.noPortal;
    els.portalPill.className = 'pill pill-neutral';
    els.noPortalState.classList.remove('hidden');
    els.jobCard.classList.add('hidden');
    els.batchCard.classList.add('hidden');
    return;
  }

  const portalMeta = detectPortalMetaFromUrl(url);
  els.noPortalState.classList.add('hidden');
  if (portalMeta) {
    els.portalPill.classList.add('hidden');
    els.portalLogoImg.src = portalMeta.iconPath;
    els.portalLogoImg.alt = portalMeta.label;
    els.portalBadge.classList.remove('hidden');
  } else {
    els.portalBadge.classList.add('hidden');
    els.portalPill.classList.remove('hidden');
    try {
      els.portalPill.textContent = new URL(url).hostname.replace(/^www\./, '');
    } catch {
      els.portalPill.textContent = SP_COPY.common.noPortal;
    }
    els.portalPill.className = 'pill pill-neutral';
  }

  try {
    const [snap, offerScan] = await Promise.all([
      sendTabCommand(state.activeTab.id, { type: MSG_TYPES.getPageSnapshot }),
      sendTabCommand(state.activeTab.id, { type: MSG_TYPES.scanOfferLinks })
    ]);
    if (mySeq !== state.refreshSeq) return;

    const digest = snap?.digest || {};
    const searchCount = offerScan?.items?.length || 0;
    state.tabInfo = {
      portalId: portalMeta?.id || 'web',
      digest,
      searchCount
    };

    const heading = digest.heading || digest.title || SP_COPY.tabState.readyTitle;
    showContextBanner(SP_COPY.tabState.selectedJobLabel, heading, digest.url || '');
    els.applyCurrentBtn.textContent = SP_COPY.apply.agentBtn;
    els.applyCurrentBtn.classList.remove('hidden');
    els.matchBadge.classList.add('hidden');

    if (searchCount > 1) {
      els.batchCard.classList.remove('hidden');
      if (!state.isRunning) {
        const batchLimit = Math.min(searchCount, LIMITS.maxBatchJobs);
        els.batchTitle.textContent = SP_COPY.tabState.batchCountTitle(searchCount);
        els.runListBtn.textContent = SP_COPY.apply.agentBatchBtn + ` (${batchLimit})`;
      }
    } else {
      els.batchCard.classList.add('hidden');
    }
  } catch {
    if (mySeq !== state.refreshSeq) return;
    els.batchCard.classList.add('hidden');
    els.applyCurrentBtn.classList.add('hidden');
    showContextBanner(SP_COPY.tabState.reloadLabel, SP_COPY.tabState.reloadTitle, SP_COPY.tabState.reloadSub);
  }
}

async function runAction(mode) {
  if (state.isRunning) return;
  state.isRunning = true;
  state.abortBatch = false;
  els.applyCurrentBtn.disabled = true;
  els.runListBtn.disabled = true;

  try {
    await refreshActiveTabState();
    if (!state.activeTab?.id || !state.tabInfo) return;
    const portalId = state.tabInfo.portalId || 'web';

    if (mode === 'batch') {
      await runBatchFromSearchList(state.activeTab.id, portalId);
    } else {
      await processSingleJobTab(state.activeTab.id, portalId, { strictMatch: false });
    }
  } catch (err) {
    const isNetworkErr = !(err instanceof ApiError) && err instanceof TypeError;
    const message = isNetworkErr ? SP_COPY.offline.body(state.apiBase) : (err?.message || SP_COPY.apply.actionFailedTitle);
    appendFeedCard({
      title: SP_COPY.apply.actionFailedTitle,
      bodyHtml: `<p class="small">${escapeHtml(message)}</p>`,
      tone: 'error'
    });
  } finally {
    state.isRunning = false;
    els.applyCurrentBtn.disabled = false;
    els.runListBtn.disabled = false;
    await refreshActiveTabState().catch(() => {});
  }
}

const sessionCtrl = createSessionController({ onRefreshTabState: refreshActiveTabState });

initSidepanelTheme();
sessionCtrl.bindAuthAndProfileEvents();

els.refreshTabBtn.addEventListener('click', refreshActiveTabState);
els.pauseRunBtn.addEventListener('click', () => {
  state.activeRunController?.togglePause();
});
els.cancelRunBtn.addEventListener('click', () => {
  state.abortBatch = true;
  state.batchAbortController?.abort();
  state.activeRunController?.stop();
});
els.stopRunBtn.addEventListener('click', () => {
  state.abortBatch = true;
  state.batchAbortController?.abort();
  state.activeRunController?.stop();
});
els.applyCurrentBtn.addEventListener('click', () => runAction('single'));
els.runListBtn.addEventListener('click', () => runAction('batch'));

chrome.runtime.onMessage.addListener((msg) => {
  if (msg.type === MSG_TYPES.authUpdated || msg.type === MSG_TYPES.profileUpdated) {
    sessionCtrl.loadSession();
  }
  if (msg.type === MSG_TYPES.themeUpdated) {
    applyThemeUI(msg.theme);
  }
  if (msg.type === MSG_TYPES.portalDomChanged && !state.isRunning && !els.workspaceView.classList.contains('hidden')) {
    refreshActiveTabState();
  }
});

chrome.tabs.onActivated.addListener(() => {
  if (!els.workspaceView.classList.contains('hidden')) refreshActiveTabState();
});

chrome.tabs.onUpdated.addListener((tabId, info) => {
  if (
    info.status === 'complete' &&
    tabId === state.activeTab?.id &&
    !state.isRunning &&
    !els.workspaceView.classList.contains('hidden')
  ) {
    refreshActiveTabState();
  }
});

sessionCtrl.loadSession();
