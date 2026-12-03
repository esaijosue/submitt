import { LIMITS, MSG_TYPES, PAGE_STATES, PORTALS } from '../shared/constants.js';
import { SP_COPY } from '../shared/copy.es.js';
import { ApiError } from '../shared/api.js';
import { escapeHtml } from '../shared/dom-utils.js';
import { els, sendTabCommand, state } from './state.js';
import { applyThemeUI, initSidepanelTheme } from './theme.js';
import { appendFeedCard, clearPendingApprovalCards } from './feed-renderer.js';
import { processSingleJobTab, runBatchFromSearchList } from './apply-runner.js';
import { createSessionController } from './auth-cv-view.js';

const STATIC_STATE_CARDS = {
  [PAGE_STATES.CAPTCHA]: [SP_COPY.tabState.captchaLabel, SP_COPY.tabState.captchaTitle, SP_COPY.tabState.captchaSub],
  [PAGE_STATES.LOGIN_REQUIRED]: [SP_COPY.tabState.loginLabel, SP_COPY.tabState.loginTitle, SP_COPY.tabState.loginSub],
  [PAGE_STATES.JOB_CLOSED]: [SP_COPY.tabState.closedLabel, SP_COPY.tabState.closedTitle, SP_COPY.tabState.closedSub],
  [PAGE_STATES.PORTAL_DISABLED]: [SP_COPY.tabState.disabledLabel, SP_COPY.tabState.disabledTitle, SP_COPY.tabState.disabledSub]
};

function detectPortalMetaFromUrl(url = '') {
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

  const portalMeta = detectPortalMetaFromUrl(state.activeTab?.url || '');
  if (!portalMeta) {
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

  els.noPortalState.classList.add('hidden');
  els.portalPill.classList.add('hidden');
  els.portalLogoImg.src = portalMeta.iconPath;
  els.portalLogoImg.alt = portalMeta.label;
  els.portalBadge.classList.remove('hidden');

  try {
    const info = await sendTabCommand(state.activeTab.id, portalMeta.id, { type: MSG_TYPES.pingPortal });
    if (mySeq !== state.refreshSeq) return;
    state.tabInfo = info;

    els.jobCard.classList.add('hidden');
    els.batchCard.classList.add('hidden');
    els.applyCurrentBtn.classList.add('hidden');
    els.matchBadge.classList.add('hidden');

    if (STATIC_STATE_CARDS[info.pageState]) {
      showContextBanner(...STATIC_STATE_CARDS[info.pageState]);
      return;
    }

    const jobVisibleStates = [
      PAGE_STATES.SPLIT_VIEW,
      PAGE_STATES.JOB_DETAIL,
      PAGE_STATES.APPLY_FORM,
      PAGE_STATES.APPLIED_CONFIRMATION
    ];

    if (info.detail && jobVisibleStates.includes(info.pageState)) {
      const label = info.detail.alreadyApplied
        ? SP_COPY.tabState.alreadyAppliedLabel
        : (info.pageState === PAGE_STATES.APPLY_FORM ? SP_COPY.tabState.applyFormLabel : SP_COPY.tabState.selectedJobLabel);
      showContextBanner(label, info.detail.title || SP_COPY.tabState.defaultJobTitle, info.detail.company || '');

      if (!info.detail.alreadyApplied) {
        const activeApproval = els.feedContainer.querySelector('.step-card[data-active-approval="1"]');
        if (activeApproval && activeApproval.dataset.jobUrl && info.detail.url && activeApproval.dataset.jobUrl !== info.detail.url) {
          clearPendingApprovalCards();
        }
        const stillShowingSameApproval = Boolean(
          els.feedContainer.querySelector('.step-card[data-active-approval="1"]') &&
          info.pageState === PAGE_STATES.APPLY_FORM
        );
        if (!stillShowingSameApproval) {
          els.applyCurrentBtn.textContent = info.pageState === PAGE_STATES.APPLY_FORM
            ? SP_COPY.tabState.fillFormBtn
            : SP_COPY.tabState.applyBtn;
          els.applyCurrentBtn.classList.remove('hidden');
        }
      }
    }

    if ((info.pageState === PAGE_STATES.SPLIT_VIEW || info.pageState === PAGE_STATES.SEARCH_LIST) && info.searchCount > 0) {
      els.batchCard.classList.remove('hidden');
      if (!state.isRunning) {
        const batchLimit = Math.min(info.searchCount, LIMITS.maxBatchJobs);
        els.batchTitle.textContent = SP_COPY.tabState.batchCountTitle(info.searchCount);
        els.runListBtn.textContent = batchLimit === 1
          ? SP_COPY.tabState.batchSingleBtn
          : SP_COPY.tabState.batchMultiBtn(batchLimit);
      }
    }

    if (els.jobCard.classList.contains('hidden') && els.batchCard.classList.contains('hidden')) {
      showContextBanner(SP_COPY.tabState.readyLabel, SP_COPY.tabState.readyTitle);
      if (!els.feedContainer.querySelector('.step-card[data-active-approval="1"]')) {
        els.applyCurrentBtn.textContent = SP_COPY.apply.visionActionBtn;
        els.applyCurrentBtn.classList.remove('hidden');
      }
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
  els.applyCurrentBtn.disabled = true;
  els.runListBtn.disabled = true;

  try {
    await refreshActiveTabState();

    const portalMeta = detectPortalMetaFromUrl(state.activeTab?.url || '');
    if (!portalMeta || !state.tabInfo) return;
    if (state.tabInfo.pageState === PAGE_STATES.PORTAL_DISABLED) return;

    if (mode === 'batch') {
      await runBatchFromSearchList(
        state.activeTab.id,
        portalMeta.id,
        state.tabInfo.pageState === PAGE_STATES.SPLIT_VIEW
      );
    } else {
      await processSingleJobTab(state.activeTab.id, portalMeta.id, {
        autoSubmit: false,
        onApprovalResolved: () => refreshActiveTabState().catch(() => {})
      });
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
els.stopRunBtn.addEventListener('click', () => {
  state.abortBatch = true;
  state.batchAbortController?.abort();
  if (typeof state.batchResolveWaiter === 'function') {
    state.batchResolveWaiter('abort');
    state.batchResolveWaiter = null;
  }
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
