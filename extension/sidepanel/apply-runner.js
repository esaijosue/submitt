import { EXTENSION_REVIEW_URL, LIMITS, MSG_TYPES, STORAGE_KEYS, TIMINGS } from '../shared/constants.js';
import { SP_COPY } from '../shared/copy.es.js';
import { abortableSleep, navigateTabAndWait, runAgentJobLoop } from '../shared/agent-core.js';
import {
  canApplySafely,
  computeStepCooldownMs,
  getSkippedUrlsSet,
  markUrlSkipped,
  recordAppliedEvent,
  triggerCircuitBreaker
} from '../shared/anti-ban.js';
import { escapeHtml, evaluateJobLocalFilters, normalizeOfferUrl } from '../shared/dom-utils.js';
import { agentActOnTab, agentObserveTab, els, sendTabCommand, state } from './state.js';
import {
  appendCwsReviewCard,
  appendFeedCard,
  appendNextPageCard,
  clearFeedCards,
  createAgentProgressCard,
  promptAgentBlocked,
  promptAgentUserInput,
  promptConfirmSubmit
} from './feed-renderer.js';

async function maybePromptCwsReview() {
  if (typeof chrome === 'undefined' || !chrome.storage?.local) return;
  try {
    const saved = await chrome.storage.local.get([
      STORAGE_KEYS.appliedSuccessTotal,
      STORAGE_KEYS.reviewPromptDismissed
    ]);
    const nextTotal = Math.max(Number(saved[STORAGE_KEYS.appliedSuccessTotal] || 0) + 1, Number(state.todayCount || 0));
    await chrome.storage.local.set({ [STORAGE_KEYS.appliedSuccessTotal]: nextTotal });
    if (saved[STORAGE_KEYS.reviewPromptDismissed] || nextTotal < 5) return;
    appendCwsReviewCard({
      onRate: () => {
        chrome.storage.local.set({ [STORAGE_KEYS.reviewPromptDismissed]: true }).catch(() => {});
        chrome.tabs?.create?.({ url: EXTENSION_REVIEW_URL });
      },
      onDismiss: () => {
        chrome.storage.local.set({ [STORAGE_KEYS.reviewPromptDismissed]: true }).catch(() => {});
      }
    });
  } catch {
    // Nunca interrumpir flujo de postulación
  }
}

function checkQuotaBeforeRun() {
  const credits = Number(state.user?.creditsBalance ?? 0);
  if (state.user && credits <= 0) {
    appendFeedCard({
      title: SP_COPY.apply.actionFailedTitle,
      bodyHtml: `<p class="small">${escapeHtml(SP_COPY.apply.noCreditsBody)}</p>`,
      tone: 'warn'
    });
    return false;
  }
  if (state.dailyLimit > 0 && state.todayCount >= state.dailyLimit) {
    appendFeedCard({
      title: SP_COPY.apply.dailyLimitReachedTitle,
      bodyHtml: `<p class="small">${escapeHtml(SP_COPY.apply.dailyLimitReachedBody(state.todayCount, state.dailyLimit))}</p>`,
      tone: 'warn'
    });
    return false;
  }
  return true;
}

function buildDoneSummaryBody(lastJobMeta, doneSummary, answerCount) {
  const parts = [];
  const headline = doneSummary || lastJobMeta.title || SP_COPY.tabState.defaultJobTitle;
  parts.push(`<p class="small">${escapeHtml(headline)}</p>`);
  const kws = Array.isArray(lastJobMeta.matchedKeywords) ? lastJobMeta.matchedKeywords.filter(Boolean) : [];
  if (kws.length) {
    parts.push(`<div class="kw-row">${kws.slice(0, 5).map((k) => `<span class="kw-chip">${escapeHtml(k)}</span>`).join('')}</div>`);
  }
  const missing = Array.isArray(lastJobMeta.missingRequirements) ? lastJobMeta.missingRequirements.filter(Boolean) : [];
  if (missing.length) {
    parts.push(`<p class="small warn-text">${escapeHtml(SP_COPY.apply.missingLabel(missing.slice(0, 3)))}</p>`);
  }
  if (answerCount > 0) {
    parts.push(`<p class="small muted">${escapeHtml(SP_COPY.apply.answersSavedCount(answerCount))}</p>`);
  }
  return parts.join('');
}

export async function processSingleJobTab(tabId, portal, { strictMatch = false, preferences = null, signal = null, onRetry = null } = {}) {
  if (!checkQuotaBeforeRun()) {
    return { status: 'stopped' };
  }
  if (!signal) {
    state.abortBatch = false;
    clearFeedCards();
  }

  let stoppedLocally = false;
  let isPaused = false;
  let resumeWaiter = null;

  const localAbortCtrl = new AbortController();
  const onParentAbort = () => {
    stoppedLocally = true;
    localAbortCtrl.abort();
    resumeWaiter?.();
  };
  signal?.addEventListener('abort', onParentAbort, { once: true });

  const progress = createAgentProgressCard({ onRetry });
  state.activeRunController = {
    togglePause() {
      isPaused = !isPaused;
      if (els.pauseRunBtn) {
        els.pauseRunBtn.textContent = isPaused ? SP_COPY.apply.agentResumeShortBtn : SP_COPY.apply.agentPauseBtn;
      }
      progress.setPausedUi(isPaused);
      if (!isPaused) resumeWaiter?.();
    },
    stop() {
      stoppedLocally = true;
      localAbortCtrl.abort();
      resumeWaiter?.();
    }
  };

  if (els.runControlsRow && els.pauseRunBtn && els.cancelRunBtn) {
    els.pauseRunBtn.textContent = SP_COPY.apply.agentPauseBtn;
    els.pauseRunBtn.disabled = false;
    els.cancelRunBtn.disabled = false;
    els.runControlsRow.classList.remove('hidden');
  }

  const reviewBeforeSubmit = Boolean(els.batchAutoSendCheck?.checked ?? true);

  try {
    return await runAgentJobLoop({
      tabId,
      portal,
      apiBase: state.apiBase,
      token: state.token,
      strictMatch,
      preferences,
      reviewBeforeSubmit,
      interactive: true,
      signal: localAbortCtrl.signal,
      observeTabFn: agentObserveTab,
      actOnTabFn: agentActOnTab,
      callbacks: {
        isAborted: () => stoppedLocally || localAbortCtrl.signal.aborted || Boolean(signal?.aborted || (signal && state.abortBatch)),
        waitWhilePaused: async () => {
          let didPause = false;
          while (isPaused && !stoppedLocally && !signal?.aborted && !state.abortBatch) {
            didPause = true;
            await new Promise((resolve) => { resumeWaiter = resolve; });
            resumeWaiter = null;
          }
          return didPause;
        },
        onProgress: (title, text) => progress.setProgress(title, text),
        onFinish: (title, text, tone, opts) => progress.finish(title, text, tone, opts),
        onPreferencesUpdated: (prefs) => { state.preferences = prefs; },
        onCredits: (balance) => {
          if (state.user) state.user.creditsBalance = balance;
          els.creditsPill.textContent = SP_COPY.common.creditsSuffix(balance);
        },
        onApplied: () => {
          state.todayCount += 1;
          void maybePromptCwsReview();
        },
        onJobMeta: (meta) => {
          if (meta.title) els.contextTitle.textContent = meta.title;
          if (meta.company) els.contextSub.textContent = meta.company;
          if (Number.isFinite(meta.matchScore) && meta.matchScore > 0) {
            els.matchBadge.textContent = `${meta.matchScore}%`;
            els.matchBadge.classList.remove('hidden');
          }
        },
        onDone: (meta, doneSummary, answerCount) => {
          const title = meta.matchScore
            ? SP_COPY.apply.sentWithScoreTitle(meta.matchScore)
            : SP_COPY.apply.sentTitle;
          progress.card?.remove();
          appendFeedCard({
            title,
            bodyHtml: buildDoneSummaryBody(meta, doneSummary, answerCount),
            tone: 'ok'
          });
        },
        onBlocked: async (reason) => {
          progress.setHidden(true);
          const res = await promptAgentBlocked({ reason, signal: localAbortCtrl.signal });
          progress.setHidden(false);
          return res;
        },
        onConfirmSubmit: async (title) => {
          progress.setHidden(true);
          const choice = await promptConfirmSubmit({
            title,
            summary: SP_COPY.apply.confirmSubmitBody,
            signal: localAbortCtrl.signal
          });
          progress.setHidden(false);
          return choice;
        },
        onAskUser: async (questionForUser) => {
          progress.setHidden(true);
          const reply = await promptAgentUserInput({ ...questionForUser, signal: localAbortCtrl.signal });
          progress.setHidden(false);
          return reply;
        }
      }
    });
  } finally {
    signal?.removeEventListener('abort', onParentAbort);
    state.activeRunController = null;
    els.runControlsRow?.classList.add('hidden');
  }
}

export async function runBatchFromSearchList(tabId, portal) {
  state.abortBatch = false;
  clearFeedCards();
  if (!checkQuotaBeforeRun()) return;
  const safety = await canApplySafely();
  if (!safety.ok) {
    const mins = Math.max(1, Math.ceil(safety.waitMs / 60_000));
    appendFeedCard({
      title: SP_COPY.batch.pausedTitle,
      bodyHtml: `<p class="small">${escapeHtml(safety.reason === 'circuit_breaker' ? SP_COPY.batch.circuitBreakerActive : SP_COPY.batch.hourlyCapReached(mins))}</p>`,
      tone: 'warn'
    });
    return;
  }
  state.batchAbortController = new AbortController();
  const signal = state.batchAbortController.signal;
  els.stopRunBtn.classList.remove('hidden');

  try {
    const [listRes, skippedSeenSet] = await Promise.all([
      sendTabCommand(tabId, { type: MSG_TYPES.scanOfferLinks }),
      getSkippedUrlsSet()
    ]);
    const items = listRes?.items || [];

    let skippedKeywords = 0;
    let skippedSalary = 0;
    let skippedSeen = 0;
    const filtered = items.filter((item) => {
      if (skippedSeenSet.has(normalizeOfferUrl(item.url))) {
        skippedSeen += 1;
        return false;
      }
      const check = evaluateJobLocalFilters(`${item.title} ${item.snippet}`, state.preferences);
      if (!check.skip) return true;
      if (check.reason === 'low_salary') skippedSalary += 1;
      else skippedKeywords += 1;
      return false;
    });

    const summaryParts = [];
    if (skippedKeywords) summaryParts.push(SP_COPY.batch.skippedKeywordCount(skippedKeywords));
    if (skippedSalary) summaryParts.push(SP_COPY.batch.skippedSalaryCount(skippedSalary));
    if (skippedSeen) summaryParts.push(SP_COPY.batch.skippedSeenCount(skippedSeen));

    const limit = Math.min(filtered.length, LIMITS.maxBatchJobs);
    appendFeedCard({
      title: SP_COPY.batch.filteredTitle,
      bodyHtml: `<p class="small">${escapeHtml(SP_COPY.batch.filteredBody(filtered.length, items.length, summaryParts.join(', ')))}</p>`
    });

    let batchAppliedCount = 0;
    for (let i = 0; i < limit; i++) {
      if (state.abortBatch || signal.aborted) {
        appendFeedCard({ title: SP_COPY.batch.stoppedTitle, bodyHtml: `<p class="small">${escapeHtml(SP_COPY.batch.stoppedBody)}</p>`, tone: 'warn' });
        break;
      }

      const stepGate = await canApplySafely();
      if (!stepGate.ok) {
        const mins = Math.max(1, Math.ceil(stepGate.waitMs / 60_000));
        appendFeedCard({
          title: SP_COPY.batch.pausedTitle,
          bodyHtml: `<p class="small">${escapeHtml(stepGate.reason === 'circuit_breaker' ? SP_COPY.batch.circuitBreakerActive : SP_COPY.batch.hourlyCapReached(mins))}</p>`,
          tone: 'warn'
        });
        break;
      }

      const jobItem = filtered[i];
      els.batchTitle.textContent = SP_COPY.batch.evaluating(i + 1, limit);
      let didApplyThisItem = false;
      try {
        await navigateTabAndWait(tabId, jobItem.url, signal);
        if (state.abortBatch || signal.aborted) break;

        const out = await processSingleJobTab(tabId, portal, { strictMatch: true, preferences: state.preferences, signal });
        if (out.status === 'applied') {
          batchAppliedCount += 1;
          didApplyThisItem = true;
          await recordAppliedEvent();
        } else if (out.status === 'skipped') {
          await markUrlSkipped(jobItem.url);
        } else if (out.status === 'blocked') {
          await triggerCircuitBreaker();
          break;
        } else if (out.status === 'stopped') {
          break;
        }
      } catch (err) {
        if (state.abortBatch || signal.aborted) break;
        appendFeedCard({ title: SP_COPY.apply.actionFailedTitle, bodyHtml: `<p class="small">${escapeHtml(err?.message || SP_COPY.apply.readError)}</p>`, tone: 'error' });
      }

      if (i < limit - 1 && !state.abortBatch) {
        const { ms, isWaveRest } = computeStepCooldownMs(didApplyThisItem ? batchAppliedCount : 0);
        if (isWaveRest) {
          els.batchTitle.textContent = SP_COPY.batch.waveCooldown(Math.max(1, Math.ceil(ms / 60_000)));
        } else {
          els.batchTitle.textContent = SP_COPY.batch.safeCooldown(i + 2, limit);
        }
        await abortableSleep(ms, signal);
      }
    }

    if (!state.abortBatch && listRes?.nextPageUrl) {
      appendNextPageCard({
        onContinue: async () => {
          try {
            const nextCtrl = new AbortController();
            state.batchAbortController = nextCtrl;
            await navigateTabAndWait(tabId, listRes.nextPageUrl, nextCtrl.signal);
            await runBatchFromSearchList(tabId, portal);
          } catch (err) {
            appendFeedCard({ title: SP_COPY.apply.actionFailedTitle, bodyHtml: `<p class="small">${escapeHtml(err?.message || SP_COPY.apply.readError)}</p>`, tone: 'error' });
          }
        }
      });
    }
  } finally {
    state.batchAbortController = null;
    els.stopRunBtn.classList.add('hidden');
  }
}
