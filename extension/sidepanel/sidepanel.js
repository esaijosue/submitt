import { MSG_TYPES, PORTALS } from '../shared/constants.js';
import { SP_COPY } from '../shared/copy.es.js';
import { ApiError } from '../shared/api.js';
import { escapeHtml } from '../shared/dom-utils.js';
import { els, sendTabCommand, state } from './state.js';
import { applyThemeUI, initSidepanelTheme } from './theme.js';
import { createSessionController } from './auth-cv-view.js';
import { bindAutopilotEvents, refreshAutopilotView } from './autopilot-view.js';
import { appendFeedCard, clearFeedCards } from './feed-renderer.js';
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
  els.contextSub.classList.toggle('hidden', !sub);
}

async function getActiveTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab || null;
}

async function refreshActiveTabState({ allowHydrationRetry = true } = {}) {
  clearTimeout(state.hydrationRetryTimer);
  const mySeq = ++state.refreshSeq;
  state.activeTab = await getActiveTab();
  if (mySeq !== state.refreshSeq) return;

  const url = state.activeTab?.url || '';
  const isHttpTab = /^https?:\/\//i.test(url);
  const portalMeta = isHttpTab ? detectPortalMetaFromUrl(url) : null;
  if (!portalMeta) {
    state.tabInfo = null;
    state.lastContextUrl = '';
    clearFeedCards();
    els.portalBadge.classList.add('hidden');
    els.portalPill.classList.remove('hidden');
    els.portalPill.textContent = SP_COPY.common.noPortal;
    els.portalPill.className = 'pill pill-neutral';
    els.noPortalState.classList.remove('hidden');
    els.jobCard.classList.add('hidden');
    els.batchCard.classList.add('hidden');
    els.reviewCheckRow?.classList.add('hidden');
    els.contextSyncBtn?.classList.add('hidden');
    els.applyCurrentBtn.classList.add('hidden');
    return;
  }

  els.noPortalState.classList.add('hidden');
  els.portalPill.classList.add('hidden');
  els.portalLogoImg.src = portalMeta.iconPath;
  els.portalLogoImg.alt = portalMeta.label;
  els.portalBadge.classList.remove('hidden');

  try {
    const [snap, offerScan] = await Promise.all([
      sendTabCommand(state.activeTab.id, { type: MSG_TYPES.getPageSnapshot }),
      sendTabCommand(state.activeTab.id, { type: MSG_TYPES.scanOfferLinks })
    ]);
    if (mySeq !== state.refreshSeq) return;

    const digest = snap?.digest || {};
    const searchCount = offerScan?.items?.length || 0;
    const contextUrl = digest.url || url;
    if (state.preserveFeedOnce) {
      state.preserveFeedOnce = false;
    } else if (!state.isRunning && state.lastContextUrl && contextUrl && state.lastContextUrl !== contextUrl) {
      clearFeedCards();
      els.workspaceView.scrollTop = 0;
    }
    state.lastContextUrl = contextUrl;
    state.tabInfo = {
      portalId: portalMeta.id,
      digest,
      searchCount
    };

    const pageKind = digest.pageKind || 'portal_browse';
    const heading = digest.heading || '';
    const subParts = [digest.company, digest.location, digest.salary].filter(Boolean);
    const subLabel = subParts.join(' · ');

    if (pageKind === 'candidate_cv') {
      showContextBanner(
        SP_COPY.tabState.portalProfileLabel,
        SP_COPY.tabState.portalProfileTitle(portalMeta.label),
        SP_COPY.tabState.portalProfileSub
      );
      els.reviewCheckRow?.classList.add('hidden');
      els.applyCurrentBtn.classList.add('hidden');
      els.contextSyncBtn?.classList.remove('hidden');
    } else if (pageKind === 'job_offer' && digest.alreadyApplied) {
      showContextBanner(
        SP_COPY.tabState.alreadyAppliedLabel,
        heading || SP_COPY.tabState.defaultJobTitle,
        subLabel || SP_COPY.tabState.alreadyAppliedSub
      );
      els.reviewCheckRow?.classList.add('hidden');
      els.applyCurrentBtn.classList.add('hidden');
      els.contextSyncBtn?.classList.add('hidden');
    } else if (pageKind === 'job_offer' && heading) {
      showContextBanner(SP_COPY.tabState.selectedJobLabel, heading, subLabel);
      els.reviewCheckRow?.classList.remove('hidden');
      els.applyCurrentBtn.textContent = SP_COPY.apply.agentBtn;
      els.applyCurrentBtn.classList.remove('hidden');
      els.contextSyncBtn?.classList.add('hidden');
    } else {
      showContextBanner(
        SP_COPY.tabState.readyLabel,
        SP_COPY.tabState.readyTitle,
        searchCount > 1 ? SP_COPY.tabState.readySearchSub : SP_COPY.tabState.readyBrowseSub
      );
      els.reviewCheckRow?.classList.add('hidden');
      els.applyCurrentBtn.classList.add('hidden');
      els.contextSyncBtn?.classList.add('hidden');
    }
    els.matchBadge.classList.add('hidden');

    if (searchCount > 1) {
      els.batchCard.classList.remove('hidden');
      if (!state.isRunning) {
        els.batchTitle.textContent = SP_COPY.tabState.batchCountTitle(searchCount);
        els.runListBtn.textContent = SP_COPY.apply.agentBatchBtn;
      }
    } else {
      els.batchCard.classList.add('hidden');
    }

    if (
      allowHydrationRetry &&
      !state.isRunning &&
      pageKind === 'portal_browse' &&
      /\/(ofertas?-de-trabajo|empleos\/(?!busqueda\b)[^/?#]+)/i.test(url)
    ) {
      state.hydrationRetryTimer = setTimeout(() => {
        if (mySeq === state.refreshSeq && !state.isRunning) {
          refreshActiveTabState({ allowHydrationRetry: false });
        }
      }, 750);
    }
  } catch {
    if (mySeq !== state.refreshSeq) return;
    els.batchCard.classList.add('hidden');
    els.reviewCheckRow?.classList.add('hidden');
    els.contextSyncBtn?.classList.add('hidden');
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
  let preserveOnFinish = false;

  try {
    await refreshActiveTabState();
    if (!state.activeTab?.id || !state.tabInfo) return;
    const portalId = state.tabInfo.portalId || 'web';
    preserveOnFinish = true;

    if (mode === 'batch') {
      await runBatchFromSearchList(state.activeTab.id, portalId);
    } else {
      await processSingleJobTab(state.activeTab.id, portalId, {
        strictMatch: false,
        onRetry: () => { if (!state.isRunning) runAction('single'); }
      });
    }
  } catch (err) {
    preserveOnFinish = true;
    const isNetworkErr = !(err instanceof ApiError) && err instanceof TypeError;
    const message = isNetworkErr ? SP_COPY.offline.body(state.apiBase) : (err?.message || SP_COPY.apply.actionFailedTitle);
    appendFeedCard({
      title: SP_COPY.apply.actionFailedTitle,
      bodyHtml: `<p class="small">${escapeHtml(message)}</p>`,
      tone: 'error',
      onRetry: () => { if (!state.isRunning) runAction(mode); }
    });
  } finally {
    state.isRunning = false;
    state.preserveFeedOnce = preserveOnFinish;
    els.applyCurrentBtn.disabled = false;
    els.runListBtn.disabled = false;
    await refreshActiveTabState().catch(() => {});
  }
}

const sessionCtrl = createSessionController({ onRefreshTabState: refreshActiveTabState });

initSidepanelTheme();
sessionCtrl.bindAuthAndProfileEvents();
bindAutopilotEvents();

els.refreshTabBtn.addEventListener('click', async () => {
  if (els.refreshTabBtn.disabled) return;
  els.refreshTabBtn.disabled = true;
  try {
    await Promise.all([
      sessionCtrl.loadSession({ skipWebPull: true, preserveView: true }),
      refreshActiveTabState()
    ]);
  } finally {
    els.refreshTabBtn.disabled = false;
  }
});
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
    sessionCtrl.loadSession({ skipWebPull: true, preserveView: true });
    refreshAutopilotView();
  }
  if (msg.type === MSG_TYPES.themeUpdated) {
    applyThemeUI(msg.theme);
  }
  if (msg.type === MSG_TYPES.portalDomChanged && !state.isRunning && !els.workspaceView.classList.contains('hidden')) {
    refreshActiveTabState();
  }
});

let lastFocusSyncAt = 0;
const syncOnResume = () => {
  if (document.visibilityState === 'hidden' || state.isRunning || !state.token) return;
  const now = Date.now();
  if (now - lastFocusSyncAt < 1800) return;
  lastFocusSyncAt = now;
  sessionCtrl.loadSession({ skipWebPull: true, preserveView: true });
};
document.addEventListener('visibilitychange', syncOnResume);
window.addEventListener('focus', syncOnResume);

chrome.tabs.onActivated.addListener(() => {
  if (!state.isRunning && !els.workspaceView.classList.contains('hidden')) refreshActiveTabState();
});

chrome.tabs.onUpdated.addListener((tabId, info) => {
  if (
    (info.status === 'complete' || info.url) &&
    tabId === state.activeTab?.id &&
    !state.isRunning &&
    !els.workspaceView.classList.contains('hidden')
  ) {
    refreshActiveTabState();
  }
});

sessionCtrl.loadSession();
