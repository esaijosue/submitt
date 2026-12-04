import { ENDPOINTS, LIMITS, MSG_TYPES, TIMINGS } from '../shared/constants.js';
import { SP_COPY } from '../shared/copy.es.js';
import { apiFetch } from '../shared/api.js';
import { escapeHtml, evaluateJobLocalFilters } from '../shared/dom-utils.js';
import { agentActOnTab, agentObserveTab, els, sendTabCommand, state } from './state.js';
import {
  appendFeedCard,
  appendNextPageCard,
  clearFeedCards,
  createAgentProgressCard,
  promptAgentBlocked,
  promptAgentUserInput,
  promptConfirmSubmit
} from './feed-renderer.js';

const MAX_AGENT_STEPS = 14;
const GENERIC_BUTTON_LABEL_RE = /^(postular(me)?|enviar(\s+mi\s+cv|\s+postulaci[oó]n)?|siguiente|continuar|usar\s+respuesta|aceptar|cerrar)$/i;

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

function upsertCapturedAnswer(answers, label, value) {
  const cleanLabel = String(label || '').trim().slice(0, 180);
  const cleanValue = String(value ?? '').trim().slice(0, 500);
  if (!cleanLabel || !cleanValue || GENERIC_BUTTON_LABEL_RE.test(cleanLabel)) return;
  const idx = answers.findIndex((a) => a.label.toLowerCase() === cleanLabel.toLowerCase());
  if (idx >= 0) {
    answers[idx] = { label: cleanLabel, value: cleanValue };
  } else if (answers.length < 40) {
    answers.push({ label: cleanLabel, value: cleanValue });
  }
}

function captureActionsIntoAnswers(answers, actions = [], refs = {}, receipts = []) {
  const okByIdx = new Map((receipts || []).map((r, i) => [i, r.ok !== false]));
  actions.forEach((act, idx) => {
    if (!act || okByIdx.get(idx) === false) return;
    const refMeta = refs?.[act.ref] || refs?.[String(act.ref)];
    if (!refMeta) return;
    if (act.op === 'type') {
      const label = refMeta.placeholder || refMeta.name || SP_COPY.portals.defaultFieldLabel;
      upsertCapturedAnswer(answers, label, act.text);
    } else if (act.op === 'select') {
      const label = refMeta.name || refMeta.placeholder || SP_COPY.portals.defaultFieldLabel;
      upsertCapturedAnswer(answers, label, act.option);
    } else if (act.op === 'click' && ['radio', 'checkbox', 'option'].includes(refMeta.role)) {
      upsertCapturedAnswer(answers, refMeta.name || SP_COPY.portals.defaultFieldLabel, SP_COPY.apply.optionSelectedValue);
    }
  });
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

function abortableSleep(ms, signal) {
  return new Promise((resolve) => {
    if (signal?.aborted) {
      resolve();
      return;
    }
    const timer = setTimeout(cleanupAndResolve, ms);
    function onAbort() {
      clearTimeout(timer);
      cleanupAndResolve();
    }
    function cleanupAndResolve() {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

async function navigateTabAndWait(tabId, url, signal) {
  if (signal?.aborted) return;

  let sawLoading = false;
  const navComplete = new Promise((resolve) => {
    let settled = false;
    const cleanup = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      chrome.tabs.onUpdated.removeListener(onUpdated);
      signal?.removeEventListener('abort', cleanup);
      resolve();
    };
    const timer = setTimeout(cleanup, TIMINGS.tabNavigationTimeoutMs);
    function onUpdated(updatedTabId, info) {
      if (updatedTabId !== tabId) return;
      if (info.status === 'loading') sawLoading = true;
      if (info.status === 'complete' && sawLoading) {
        cleanup();
      }
    }
    chrome.tabs.onUpdated.addListener(onUpdated);
    signal?.addEventListener('abort', cleanup, { once: true });
  });

  await chrome.tabs.update(tabId, { url });
  await navComplete;
  if (!signal?.aborted) {
    await abortableSleep(900, signal);
  }
}

async function refundUnusedReservation({ reservationId, portal, jobUrl, issue }) {
  if (!reservationId) return;
  try {
    const res = await apiFetch(state.apiBase, state.token, ENDPOINTS.applyRefund, {
      method: 'POST',
      body: JSON.stringify({ reservationId, portal, jobUrl, issue })
    });
    if (res.creditsBalance !== undefined) {
      els.creditsPill.textContent = SP_COPY.common.creditsSuffix(res.creditsBalance);
    }
  } catch {
    // Crédito ya consumido o reembolsado previamente
  }
}

async function logApplication(portal, detail, matchScore, status, usage, reservationId = null, answers = []) {
  const res = await apiFetch(state.apiBase, state.token, ENDPOINTS.applyLog, {
    method: 'POST',
    body: JSON.stringify({
      portal,
      jobUrl: detail.url,
      jobTitle: detail.title,
      companyName: detail.company,
      matchScore,
      answers,
      status,
      usage,
      reservationId
    })
  });
  if (res.creditsBalance !== undefined) {
    if (state.user) state.user.creditsBalance = res.creditsBalance;
    els.creditsPill.textContent = SP_COPY.common.creditsSuffix(res.creditsBalance);
  }
  if (status === 'applied') {
    state.todayCount += 1;
  }
}

function accumulateUsage(total, stepUsage) {
  if (!stepUsage) return total;
  return {
    provider: stepUsage.provider || total.provider,
    model: stepUsage.model || total.model,
    inputTokens: total.inputTokens + Number(stepUsage.inputTokens || 0),
    outputTokens: total.outputTokens + Number(stepUsage.outputTokens || 0),
    costUsd: Number((total.costUsd + Number(stepUsage.costUsd || 0)).toFixed(6))
  };
}

export async function processSingleJobTab(tabId, portal, { strictMatch = false, signal = null } = {}) {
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
  let reservationId = null;
  let jobUrl = '';
  let usageTotal = { provider: '', model: '', inputTokens: 0, outputTokens: 0, costUsd: 0 };
  let lastJobMeta = { title: '', company: '', matchScore: 0, url: '', matchedKeywords: [], missingRequirements: [] };
  const capturedAnswers = [];
  let cachedJobContext = null;
  const history = [];
  let userResponse = '';
  let pendingLearnedFact = null;
  let userConfirmedSubmit = false;
  let stallCount = 0;

  const localAbortCtrl = new AbortController();
  const onParentAbort = () => {
    stoppedLocally = true;
    localAbortCtrl.abort();
    resumeWaiter?.();
  };
  signal?.addEventListener('abort', onParentAbort, { once: true });

  const syncPauseUi = (nextPaused) => {
    isPaused = Boolean(nextPaused);
    if (els.pauseRunBtn) {
      els.pauseRunBtn.textContent = isPaused ? SP_COPY.apply.agentResumeShortBtn : SP_COPY.apply.agentPauseBtn;
    }
    if (!isPaused) resumeWaiter?.();
  };

  const progress = createAgentProgressCard();

  state.activeRunController = {
    togglePause() {
      const next = !isPaused;
      syncPauseUi(next);
      progress.setPausedUi(next);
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

  let lastActionSig = '';
  let repeatSigCount = 0;
  let interactiveRetries = 0;
  const maxInteractiveRetries = 6;

  const waitWhilePaused = async () => {
    let didPause = false;
    while (isPaused && !stoppedLocally && !signal?.aborted && !state.abortBatch) {
      didPause = true;
      await new Promise((resolve) => { resumeWaiter = resolve; });
      resumeWaiter = null;
    }
    return didPause;
  };

  const isAborted = () => stoppedLocally || localAbortCtrl.signal.aborted || Boolean(signal?.aborted || (signal && state.abortBatch));

  try {
    for (let step = 1; step <= MAX_AGENT_STEPS; step++) {
      await waitWhilePaused();
      if (isAborted()) {
        await refundUnusedReservation({ reservationId, portal, jobUrl, issue: 'stopped_by_user' });
        progress.finish(SP_COPY.apply.agentStoppedTitle, SP_COPY.apply.agentStoppedBody, 'warn');
        return { status: 'stopped' };
      }

      progress.setProgress(SP_COPY.apply.agentRunningTitle, SP_COPY.apply.agentStartingBody);
      const obs = await agentObserveTab(tabId);
      if (!obs?.ok) {
        throw new Error(obs?.error || SP_COPY.apply.readError);
      }
      if (await waitWhilePaused()) {
        step -= 1;
        continue;
      }
      if (isAborted()) {
        await refundUnusedReservation({ reservationId, portal, jobUrl, issue: 'stopped_by_user' });
        progress.finish(SP_COPY.apply.agentStoppedTitle, SP_COPY.apply.agentStoppedBody, 'warn');
        return { status: 'stopped' };
      }

      jobUrl = jobUrl || obs.digest?.url || obs.digest?.fullUrl || '';
      lastJobMeta.url = jobUrl;
      if (!cachedJobContext && obs.digest?.pageKind === 'job_offer') {
        cachedJobContext = {
          title: obs.digest.heading || obs.digest.title || '',
          company: obs.digest.company || '',
          location: obs.digest.location || '',
          salary: obs.digest.salary || '',
          summary: obs.digest.jobSummary || obs.digest.textDigest || ''
        };
      }

      const reviewBeforeSubmit = Boolean(els.batchAutoSendCheck?.checked ?? true);
      const stepPayload = await apiFetch(state.apiBase, state.token, ENDPOINTS.agentStep, {
        method: 'POST',
        signal: localAbortCtrl.signal,
        body: JSON.stringify({
          reservationId,
          jobUrl,
          strictMatch,
          reviewBeforeSubmit,
          userConfirmedSubmit,
          history,
          userResponse,
          learnedFact: pendingLearnedFact,
          observation: {
            url: obs.digest?.fullUrl || jobUrl,
            title: obs.digest?.title || '',
            outlineText: obs.outlineText,
            refs: obs.refs,
            imageBase64: obs.imageBase64,
            digest: obs.digest,
            jobContext: cachedJobContext
          }
        })
      });
      userResponse = '';
      pendingLearnedFact = null;
      reservationId = stepPayload.reservationId || reservationId;
      usageTotal = accumulateUsage(usageTotal, stepPayload.usage);

      if (stepPayload.updatedPreferences) {
        state.preferences = stepPayload.updatedPreferences;
      }
      if (stepPayload.creditsBalance !== undefined) {
        if (state.user) state.user.creditsBalance = stepPayload.creditsBalance;
        els.creditsPill.textContent = SP_COPY.common.creditsSuffix(stepPayload.creditsBalance);
      }

      const decision = stepPayload.result || {};
      if (decision.job) {
        lastJobMeta = {
          url: jobUrl,
          title: decision.job.title || lastJobMeta.title || obs.digest?.heading || obs.digest?.title || '',
          company: decision.job.company || lastJobMeta.company || '',
          matchScore: decision.job.matchScore ?? lastJobMeta.matchScore,
          matchedKeywords: decision.job.matchedKeywords?.length ? decision.job.matchedKeywords : lastJobMeta.matchedKeywords,
          missingRequirements: decision.job.missingRequirements?.length ? decision.job.missingRequirements : lastJobMeta.missingRequirements
        };
        if (lastJobMeta.title) els.contextTitle.textContent = lastJobMeta.title;
        if (lastJobMeta.company) els.contextSub.textContent = lastJobMeta.company;
        if (Number.isFinite(lastJobMeta.matchScore) && lastJobMeta.matchScore > 0) {
          els.matchBadge.textContent = `${lastJobMeta.matchScore}%`;
          els.matchBadge.classList.remove('hidden');
        }
      }

      const cleanUiLabel = decision.uiStatus || SP_COPY.apply.statusLabelFromActions(decision.actions);
      progress.setProgress(SP_COPY.apply.agentRunningTitle, cleanUiLabel);

      if (stepPayload.alreadyApplied || decision.status === 'skip') {
        await refundUnusedReservation({
          reservationId,
          portal,
          jobUrl,
          issue: decision.skipReason || 'agent_skipped'
        });
        if (decision.job?.matchScore && !stepPayload.alreadyApplied) {
          await logApplication(portal, lastJobMeta, lastJobMeta.matchScore, 'skipped', usageTotal).catch(() => {});
        }
        const title = stepPayload.alreadyApplied ? SP_COPY.apply.alreadyAppliedBeforeTitle : SP_COPY.apply.agentSkipTitle;
        progress.finish(title, decision.skipReason || lastJobMeta.title, 'warn');
        return { status: 'skipped' };
      }

      if (decision.status === 'done') {
        await logApplication(portal, lastJobMeta, lastJobMeta.matchScore || 75, 'applied', usageTotal, reservationId, capturedAnswers);
        const title = lastJobMeta.matchScore
          ? SP_COPY.apply.sentWithScoreTitle(lastJobMeta.matchScore)
          : SP_COPY.apply.sentTitle;
        progress.card?.remove();
        appendFeedCard({
          title,
          bodyHtml: buildDoneSummaryBody(lastJobMeta, decision.doneSummary, capturedAnswers.length),
          tone: 'ok'
        });
        return { status: 'applied' };
      }

      if (decision.status === 'blocked') {
        progress.setHidden(true);
        const res = await promptAgentBlocked({
          reason: decision.blockedReason || SP_COPY.apply.loginRequiredBody,
          signal: localAbortCtrl.signal
        });
        progress.setHidden(false);
        if (res === 'cancel' || stoppedLocally || signal?.aborted || state.abortBatch) {
          await refundUnusedReservation({ reservationId, portal, jobUrl, issue: 'blocked_cancelled' });
          progress.finish(SP_COPY.apply.agentStoppedTitle, decision.blockedReason || SP_COPY.apply.agentStoppedBody, 'warn');
          return { status: 'blocked' };
        }
        history.push({ step, thought: decision.thought, userAction: SP_COPY.agent.resolvedBlockThought });
        continue;
      }

      if (decision.status === 'ready_to_submit') {
        const shouldConfirmNow = Boolean(els.batchAutoSendCheck ? els.batchAutoSendCheck.checked : true) && !userConfirmedSubmit;
        const pendingSubmitActions = Array.isArray(decision.actions) ? decision.actions : [];
        if (!shouldConfirmNow) {
          if (pendingSubmitActions.length) {
            progress.setProgress(SP_COPY.apply.agentRunningTitle, SP_COPY.apply.agentSubmittingBody);
            const submitRes = await agentActOnTab(tabId, pendingSubmitActions, obs.refs);
            captureActionsIntoAnswers(capturedAnswers, pendingSubmitActions, obs.refs, submitRes?.receipts);
            history.push({ step, thought: SP_COPY.agent.directSubmitThought, actions: pendingSubmitActions });
            continue;
          }
          stallCount += 1;
          if (stallCount >= 3) {
            await refundUnusedReservation({ reservationId, portal, jobUrl, issue: 'agent_no_actions_stall' });
            progress.finish(SP_COPY.apply.agentMaxStepsTitle, SP_COPY.apply.agentMaxStepsBody, 'warn');
            return { status: 'stalled' };
          }
          history.push({ step, thought: decision.thought, note: SP_COPY.agent.noActionsReobservingNote });
          continue;
        }
        progress.setHidden(true);
        const choice = await promptConfirmSubmit({
          title: lastJobMeta.title,
          summary: SP_COPY.apply.confirmSubmitBody,
          signal: localAbortCtrl.signal
        });
        progress.setHidden(false);
        if (choice === 'cancel' || isAborted()) {
          await refundUnusedReservation({ reservationId, portal, jobUrl, issue: 'user_cancelled_confirm' });
          progress.finish(SP_COPY.apply.agentStoppedTitle, SP_COPY.apply.agentStoppedBody, 'warn');
          return { status: 'stopped' };
        }
        progress.setProgress(SP_COPY.apply.agentRunningTitle, SP_COPY.apply.agentSubmittingBody);
        userConfirmedSubmit = true;
        if (pendingSubmitActions.length) {
          const submitRes = await agentActOnTab(tabId, pendingSubmitActions, obs.refs);
          captureActionsIntoAnswers(capturedAnswers, pendingSubmitActions, obs.refs, submitRes?.receipts);
          history.push({ step, thought: SP_COPY.agent.confirmedSubmitThought, actions: pendingSubmitActions });
          continue;
        }
        if (interactiveRetries < maxInteractiveRetries) {
          interactiveRetries += 1;
          step -= 1;
        }
        continue;
      }

      if (decision.status === 'ask_user' && decision.questionForUser) {
        progress.setHidden(true);
        const reply = await promptAgentUserInput({
          ...decision.questionForUser,
          signal: localAbortCtrl.signal
        });
        progress.setHidden(false);
        if (isAborted()) {
          await refundUnusedReservation({ reservationId, portal, jobUrl, issue: 'stopped_by_user' });
          progress.finish(SP_COPY.apply.agentStoppedTitle, SP_COPY.apply.agentStoppedBody, 'warn');
          return { status: 'stopped' };
        }
        if (reply.action === 'skip') {
          await refundUnusedReservation({ reservationId, portal, jobUrl, issue: 'user_skipped_question' });
          progress.finish(SP_COPY.apply.agentSkipTitle, lastJobMeta.title || SP_COPY.apply.agentStoppedBody, 'warn');
          return { status: 'skipped' };
        }
        userResponse = reply.value;
        upsertCapturedAnswer(capturedAnswers, decision.questionForUser.question, reply.value);
        pendingLearnedFact = {
          question: decision.questionForUser.question || '',
          answer: reply.value
        };
        history.push({
          step,
          questionAsked: decision.questionForUser.question,
          userReply: reply.value
        });
        if (interactiveRetries < maxInteractiveRetries) {
          interactiveRetries += 1;
          step -= 1;
        }
        continue;
      }

      const actions = Array.isArray(decision.actions) ? decision.actions : [];
      if (!actions.length) {
        stallCount += 1;
        if (stallCount >= 2) {
          await refundUnusedReservation({ reservationId, portal, jobUrl, issue: 'agent_no_actions_stall' });
          progress.finish(SP_COPY.apply.agentMaxStepsTitle, SP_COPY.apply.agentMaxStepsBody, 'warn');
          return { status: 'stalled' };
        }
        history.push({ step, thought: decision.thought, note: SP_COPY.agent.noActionsReobservingNote });
        continue;
      }

      const actionSig = JSON.stringify(actions);
      let dispatchActions = actions;
      if (actionSig === lastActionSig) {
        repeatSigCount += 1;
        if (repeatSigCount >= 2) {
          await refundUnusedReservation({ reservationId, portal, jobUrl, issue: 'agent_repeated_action_loop' });
          progress.finish(SP_COPY.apply.agentMaxStepsTitle, SP_COPY.apply.agentMaxStepsBody, 'warn');
          return { status: 'stalled' };
        }
        dispatchActions = actions.map((a) => (a.op === 'click' ? { ...a, forceJsClick: true } : a));
      } else {
        lastActionSig = actionSig;
        repeatSigCount = 0;
      }

      if (await waitWhilePaused()) {
        step -= 1;
        continue;
      }
      if (isAborted()) {
        await refundUnusedReservation({ reservationId, portal, jobUrl, issue: 'stopped_by_user' });
        progress.finish(SP_COPY.apply.agentStoppedTitle, SP_COPY.apply.agentStoppedBody, 'warn');
        return { status: 'stopped' };
      }

      const actRes = await agentActOnTab(tabId, dispatchActions, obs.refs);
      captureActionsIntoAnswers(capturedAnswers, dispatchActions, obs.refs, actRes?.receipts);
      const changed = actRes?.evidence?.urlChanged || actRes?.evidence?.contentChanged || actions.some((a) => a.op === 'type' || a.op === 'select');
      stallCount = changed ? 0 : stallCount + 1;

      history.push({
        step,
        thought: decision.thought,
        actions,
        receipts: (actRes?.receipts || []).map((r) => ({ op: r.op, ref: r.ref, ok: r.ok, readBack: r.readBack })),
        urlChanged: Boolean(actRes?.evidence?.urlChanged),
        contentChanged: Boolean(actRes?.evidence?.contentChanged),
        ...(!changed ? { note: SP_COPY.agent.noDomChangeNote } : {})
      });

      if (stallCount >= 3) {
        await refundUnusedReservation({ reservationId, portal, jobUrl, issue: 'agent_stalled_no_change' });
        progress.finish(SP_COPY.apply.agentMaxStepsTitle, SP_COPY.apply.agentMaxStepsBody, 'warn');
        return { status: 'stalled' };
      }
    }

    await refundUnusedReservation({ reservationId, portal, jobUrl, issue: 'agent_max_steps' });
    progress.finish(SP_COPY.apply.agentMaxStepsTitle, SP_COPY.apply.agentMaxStepsBody, 'warn');
    return { status: 'max_steps' };
  } catch (err) {
    if (err?.name === 'AbortError' || isAborted()) {
      await refundUnusedReservation({ reservationId, portal, jobUrl, issue: 'stopped_by_user' });
      progress.finish(SP_COPY.apply.agentStoppedTitle, SP_COPY.apply.agentStoppedBody, 'warn');
      return { status: 'stopped' };
    }
    await refundUnusedReservation({ reservationId, portal, jobUrl, issue: err?.message || 'agent_error' });
    progress.finish(SP_COPY.apply.actionFailedTitle, err?.message || SP_COPY.apply.readError, 'error');
    throw err;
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
  state.batchAbortController = new AbortController();
  const signal = state.batchAbortController.signal;
  els.stopRunBtn.classList.remove('hidden');

  try {
    const listRes = await sendTabCommand(tabId, { type: MSG_TYPES.scanOfferLinks });
    const items = listRes?.items || [];

    let skippedKeywords = 0;
    let skippedSalary = 0;
    const filtered = items.filter((item) => {
      const check = evaluateJobLocalFilters(`${item.title} ${item.snippet}`, state.preferences);
      if (!check.skip) return true;
      if (check.reason === 'low_salary') skippedSalary += 1;
      else skippedKeywords += 1;
      return false;
    });

    const summaryParts = [];
    if (skippedKeywords) summaryParts.push(SP_COPY.batch.skippedKeywordCount(skippedKeywords));
    if (skippedSalary) summaryParts.push(SP_COPY.batch.skippedSalaryCount(skippedSalary));

    const limit = Math.min(filtered.length, LIMITS.maxBatchJobs);
    appendFeedCard({
      title: SP_COPY.batch.filteredTitle,
      bodyHtml: `<p class="small">${escapeHtml(SP_COPY.batch.filteredBody(filtered.length, items.length, summaryParts.join(', ')))}</p>`
    });

    for (let i = 0; i < limit; i++) {
      if (state.abortBatch || signal.aborted) {
        appendFeedCard({ title: SP_COPY.batch.stoppedTitle, bodyHtml: `<p class="small">${escapeHtml(SP_COPY.batch.stoppedBody)}</p>`, tone: 'warn' });
        break;
      }

      const jobItem = filtered[i];
      els.batchTitle.textContent = SP_COPY.batch.evaluating(i + 1, limit);
      try {
        await navigateTabAndWait(tabId, jobItem.url, signal);
        if (state.abortBatch || signal.aborted) break;

        const out = await processSingleJobTab(tabId, portal, { strictMatch: true, signal });
        if (out.status === 'blocked' || out.status === 'stopped') {
          break;
        }
      } catch (err) {
        if (state.abortBatch || signal.aborted) break;
        appendFeedCard({ title: SP_COPY.apply.actionFailedTitle, bodyHtml: `<p class="small">${escapeHtml(err?.message || SP_COPY.apply.readError)}</p>`, tone: 'error' });
      }

      if (i < limit - 1 && !state.abortBatch) {
        const waitMs = TIMINGS.batchCooldownBaseMs + Math.floor(Math.random() * TIMINGS.batchCooldownJitterMs);
        els.batchTitle.textContent = SP_COPY.batch.safeCooldown(i + 2, limit);
        await abortableSleep(waitMs, signal);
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
