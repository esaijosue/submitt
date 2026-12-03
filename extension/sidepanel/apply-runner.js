import { ENDPOINTS, LIMITS, MSG_TYPES, PAGE_STATES, TIMINGS } from '../shared/constants.js';
import { SP_COPY } from '../shared/copy.es.js';
import { apiFetch } from '../shared/api.js';
import { escapeHtml, evaluateJobLocalFilters } from '../shared/dom-utils.js';
import { captureTabSom, els, sendTabCommand, state } from './state.js';
import {
  appendFeedCard,
  appendNextPageCard,
  clearPendingApprovalCards,
  renderApprovalCard,
  syncOrSubmitAnswers
} from './feed-renderer.js';

const UNREADABLE_LABEL_RE = /^(pregunta(\s*\d+)?|(escribe|ingresa|introduce|completa|digita)(\s+tu)?(\s+respuesta|\s+este\s+dato|\s+texto)?(\s+aqu[ií])?)$/i;

function needsVisualPerception({ fields = [], pageState, forceVision = false }) {
  if (forceVision) return true;
  if (fields.length === 0 && pageState !== PAGE_STATES.JOB_DETAIL && pageState !== PAGE_STATES.SPLIT_VIEW) return true;
  return fields.some((f) => {
    const lbl = String(f?.label || '').trim();
    const ph = String(f?.placeholder || '').trim();
    return !lbl || lbl.length < 3 || UNREADABLE_LABEL_RE.test(lbl) || (ph && lbl.toLowerCase() === ph.toLowerCase());
  });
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
      if (updatedTabId === tabId && info.status === 'complete') {
        cleanup();
      }
    }
    chrome.tabs.onUpdated.addListener(onUpdated);
    signal?.addEventListener('abort', cleanup, { once: true });
  });

  await chrome.tabs.update(tabId, { url });
  await navComplete;
  if (!signal?.aborted) {
    await abortableSleep(450, signal);
  }
}

const sentTelemetryKeys = new Set();

async function reportPortalTelemetry(portal, issue, url) {
  const key = `${portal}|${issue}|${String(url || '').slice(0, 140)}`;
  if (sentTelemetryKeys.has(key)) return;
  sentTelemetryKeys.add(key);
  try {
    await apiFetch(state.apiBase, null, ENDPOINTS.portalsTelemetry, {
      method: 'POST',
      body: JSON.stringify({ portal, issue, url })
    });
  } catch {
    // Telemetría en segundo plano no debe bloquear al usuario
  }
}

async function handleReportOrRefund({ reservationId, portal, jobUrl, issue, card = null }) {
  if (reservationId) {
    try {
      const res = await apiFetch(state.apiBase, state.token, ENDPOINTS.applyRefund, {
        method: 'POST',
        body: JSON.stringify({ reservationId, portal, jobUrl, issue })
      });
      if (res.creditsBalance !== undefined) {
        els.creditsPill.textContent = SP_COPY.common.creditsSuffix(res.creditsBalance);
      }
      if (card) {
        card.className = 'step-card ok';
        card.innerHTML = `<div class="step-head"><span>${SP_COPY.apply.refundedTitle}</span></div><p class="small">${SP_COPY.apply.refundedBody}</p>`;
      }
      return true;
    } catch {
      // Si ya estaba procesado, al menos registra telemetría
    }
  }
  await reportPortalTelemetry(portal, issue, jobUrl);
  if (card) {
    card.className = 'step-card';
    card.innerHTML = `<div class="step-head"><span>${SP_COPY.apply.actionFailedTitle}</span></div><p class="small">${SP_COPY.apply.reportedOnlyBody}</p>`;
  }
  return false;
}

async function logApplication(portal, detail, matchScore, answers, status, usage, reservationId = null) {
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
    els.creditsPill.textContent = SP_COPY.common.creditsSuffix(res.creditsBalance);
  }
}

export async function processSingleJobTab(
  tabId,
  portal,
  { autoSubmit = false, onApprovalResolved = null, depth = 0, parentReservationId = null, applyBatchFilters = false, forceVision = false } = {}
) {
  if (depth === 0 && !forceVision) {
    clearPendingApprovalCards();
  }
  const ping = await sendTabCommand(tabId, portal, { type: MSG_TYPES.extractJobAndForm });
  if (!ping.ok) throw new Error(ping.error || SP_COPY.apply.readError);

  if (ping.pageState === PAGE_STATES.CAPTCHA) {
    appendFeedCard({
      title: SP_COPY.apply.captchaTitle,
      bodyHtml: `<p class="small">${SP_COPY.apply.captchaBody}</p>`,
      tone: 'warn'
    });
    return { status: 'captcha' };
  }

  if (ping.pageState === PAGE_STATES.LOGIN_REQUIRED) {
    appendFeedCard({
      title: SP_COPY.apply.loginRequiredTitle,
      bodyHtml: `<p class="small">${SP_COPY.apply.loginRequiredBody}</p>`,
      tone: 'warn'
    });
    return { status: 'login_required' };
  }

  if (ping.pageState === PAGE_STATES.JOB_CLOSED) {
    appendFeedCard({
      title: SP_COPY.apply.jobClosedTitle,
      bodyHtml: `<p class="small">${escapeHtml(ping.detail?.title || SP_COPY.apply.jobClosedBody)}</p>`,
      tone: 'warn'
    });
    return { status: 'closed' };
  }

  let fields = ping.fields || [];
  let effectivePageState = ping.pageState;
  const detail = ping.detail;

  if (detail?.alreadyApplied) {
    appendFeedCard({
      title: SP_COPY.apply.alreadyAppliedTitle,
      bodyHtml: `<p class="small">${escapeHtml(detail.title)}</p>`,
      tone: 'warn'
    });
    return { status: 'duplicate' };
  }

  let lowSalaryWarning = null;
  if (depth === 0 && !forceVision && detail) {
    const localCheck = evaluateJobLocalFilters(`${detail.title || ''} ${detail.description || ''}`, state.preferences);
    if (localCheck.skip) {
      if (applyBatchFilters) {
        const skipTitle = localCheck.reason === 'low_salary'
          ? SP_COPY.apply.lowSalarySkipTitle(localCheck.offeredPen)
          : SP_COPY.apply.excludedSkipTitle;
        appendFeedCard({ title: skipTitle, bodyHtml: `<p class="small">${escapeHtml(detail.title)}</p>`, tone: 'warn' });
        return { status: `skipped_${localCheck.reason}` };
      }
      if (localCheck.reason === 'low_salary') {
        lowSalaryWarning = SP_COPY.apply.lowSalaryWarn(localCheck.offeredPen, localCheck.targetSalary);
      }
    }
  }

  let triggerVision = forceVision;
  if (!triggerVision && fields.length === 0 && (ping.pageState === PAGE_STATES.JOB_DETAIL || ping.pageState === PAGE_STATES.SPLIT_VIEW)) {
    const clickRes = await sendTabCommand(tabId, portal, { type: MSG_TYPES.clickApply });
    if (!clickRes.ok) {
      await reportPortalTelemetry(portal, clickRes.reason || 'click_apply_failed', detail?.url);
      triggerVision = true;
    } else {
      if (clickRes.pageState === PAGE_STATES.CAPTCHA) {
        appendFeedCard({
          title: SP_COPY.apply.captchaTitle,
          bodyHtml: `<p class="small">${SP_COPY.apply.captchaBody}</p>`,
          tone: 'warn'
        });
        return { status: 'captcha' };
      }
      if (clickRes.pageState === PAGE_STATES.LOGIN_REQUIRED) {
        appendFeedCard({
          title: SP_COPY.apply.loginRequiredTitle,
          bodyHtml: `<p class="small">${SP_COPY.apply.loginRequiredBody}</p>`,
          tone: 'warn'
        });
        return { status: 'login_required' };
      }
      fields = clickRes.fields || [];
      effectivePageState = clickRes.pageState;
      if (clickRes.pageState === PAGE_STATES.APPLIED_CONFIRMATION) {
        await logApplication(portal, detail, 100, [], 'applied', { inputTokens: 0, outputTokens: 0, costUsd: 0 });
        appendFeedCard({
          title: SP_COPY.apply.sentTitle,
          bodyHtml: `<p class="small">${escapeHtml(detail.title)}</p>`,
          tone: 'ok'
        });
        return { status: 'applied' };
      }
    }
  }

  let activeReservationId = parentReservationId || null;
  let matchScore = 70;
  let matchedKeywords = [];
  let missingRequirements = [];
  let salaryTip = null;
  let answers = [];
  let somClickIdx = null;
  let usage = { inputTokens: 0, outputTokens: 0, costUsd: 0 };

  if (triggerVision || needsVisualPerception({ fields, pageState: effectivePageState })) {
    const obsCard = appendFeedCard({
      title: SP_COPY.apply.visionObservingTitle,
      bodyHtml: `<p class="small">${SP_COPY.apply.visionObservingBody}</p>`,
      transient: true
    });
    try {
      const cap = await captureTabSom(tabId);
      if (!cap?.ok || !cap.imageBase64) {
        throw new Error(cap?.error || SP_COPY.apply.readError);
      }
      const vis = await apiFetch(state.apiBase, state.token, ENDPOINTS.applyVisionStep, {
        method: 'POST',
        body: JSON.stringify({
          job: detail,
          elements: cap.elements,
          digest: cap.digest,
          imageBase64: cap.imageBase64,
          reservationId: activeReservationId
        })
      });
      activeReservationId = vis.reservationId || activeReservationId;
      usage = vis.usage || usage;
      if (vis.creditsBalance !== undefined) {
        els.creditsPill.textContent = SP_COPY.common.creditsSuffix(vis.creditsBalance);
      }
      if (vis.alreadyApplied || vis.result?.pageAction === 'already_applied') {
        appendFeedCard({
          title: SP_COPY.apply.alreadyAppliedBeforeTitle,
          bodyHtml: `<p class="small">${escapeHtml(detail.title)}</p>`,
          tone: 'warn'
        });
        return { status: 'duplicate' };
      }
      if (vis.result?.pageAction === 'closed') {
        appendFeedCard({
          title: SP_COPY.apply.jobClosedTitle,
          bodyHtml: `<p class="small">${escapeHtml(detail.title)}</p>`,
          tone: 'warn'
        });
        return { status: 'closed' };
      }

      const vRes = vis.result || {};
      if ((vRes.pageAction === 'click_apply' || vRes.pageAction === 'click_next') &&
          (!vRes.fillActions || vRes.fillActions.length === 0) &&
          vRes.clickIdx !== null && depth < 6) {
        await sendTabCommand(tabId, portal, {
          type: MSG_TYPES.executeSom,
          fillActions: [],
          clickIdx: vRes.clickIdx
        });
        return processSingleJobTab(tabId, portal, {
          autoSubmit,
          onApprovalResolved,
          depth: depth + 1,
          parentReservationId: activeReservationId,
          applyBatchFilters
        });
      }

      matchScore = vRes.matchScore ?? 70;
      matchedKeywords = vRes.matchedKeywords || [];
      missingRequirements = vRes.missingRequirements || [];
      somClickIdx = vRes.clickIdx ?? null;
      answers = (vRes.fillActions || []).map((a) => ({
        fieldId: `som_${a.idx}`,
        somIdx: a.idx,
        label: a.question || vRes.questionSummary || SP_COPY.apply.visionQuestionFallback,
        value: a.value,
        needsUserInput: Boolean(a.needsUserInput),
        reason: a.reason || vRes.notes || ''
      }));
    } finally {
      obsCard.remove();
    }
  } else {
    const prep = await apiFetch(state.apiBase, state.token, ENDPOINTS.applyPrepare, {
      method: 'POST',
      body: JSON.stringify({ job: detail, fields, reservationId: activeReservationId })
    });
    activeReservationId = prep.reservationId || activeReservationId;
    usage = prep.usage || usage;

    if (prep.creditsBalance !== undefined) {
      els.creditsPill.textContent = SP_COPY.common.creditsSuffix(prep.creditsBalance);
    }

    if (prep.alreadyApplied) {
      appendFeedCard({
        title: SP_COPY.apply.alreadyAppliedBeforeTitle,
        bodyHtml: `<p class="small">${escapeHtml(detail.title)}</p>`,
        tone: 'warn'
      });
      return { status: 'duplicate' };
    }

    ({
      matchScore,
      matchedKeywords = [],
      missingRequirements = [],
      salaryTip = null,
      answers = []
    } = prep.result);
  }

  els.matchBadge.textContent = `${matchScore}%`;
  els.matchBadge.classList.remove('hidden');

  const minMatch = Number(state.preferences?.minMatchScore ?? 55);
  if (autoSubmit && matchScore < minMatch) {
    await logApplication(portal, detail, matchScore, answers, 'skipped', usage);
    appendFeedCard({
      title: SP_COPY.apply.skippedLowMatchTitle(matchScore),
      bodyHtml: `<p class="small">${escapeHtml(detail.title)}</p>`,
      tone: 'warn'
    });
    return { status: 'skipped_low_match' };
  }

  if (answers.length > 0) {
    await syncOrSubmitAnswers({ tabId, portal, answers, submit: false });
  }

  const hasMissing = answers.some((a) => a.needsUserInput || a.value === null || a.value === '');

  if (autoSubmit && !hasMissing) {
    const subRes = await syncOrSubmitAnswers({ tabId, portal, answers, somClickIdx, submit: true });
    if (subRes.pageState === PAGE_STATES.LOGIN_REQUIRED) {
      await handleReportOrRefund({
        reservationId: activeReservationId,
        portal,
        jobUrl: detail?.url,
        issue: 'login_required_after_submit'
      });
      appendFeedCard({
        title: SP_COPY.apply.loginRequiredTitle,
        bodyHtml: `<p class="small">${SP_COPY.apply.loginRequiredBody}</p>`,
        tone: 'warn'
      });
      return { status: 'login_required' };
    }
    if (subRes.ok && subRes.pageState === PAGE_STATES.APPLY_FORM && depth < 6) {
      return processSingleJobTab(tabId, portal, {
        autoSubmit,
        onApprovalResolved,
        depth: depth + 1,
        parentReservationId: activeReservationId,
        applyBatchFilters
      });
    }
    const movedForward = subRes.ok && (
      subRes.pageState === PAGE_STATES.APPLIED_CONFIRMATION ||
      subRes.evidence?.urlChanged ||
      subRes.evidence?.contentChanged ||
      subRes.submitted
    );
    if (movedForward) {
      await logApplication(portal, detail, matchScore, answers, 'applied', usage, activeReservationId);
      appendFeedCard({
        title: SP_COPY.apply.sentWithScoreTitle(matchScore),
        bodyHtml: `<p class="small">${escapeHtml(detail.title)}</p>`,
        tone: 'ok'
      });
      return { status: 'applied' };
    }

    const card = appendFeedCard({ title: SP_COPY.apply.actionFailedTitle, bodyHtml: '', tone: 'warn' });
    await handleReportOrRefund({
      reservationId: activeReservationId,
      portal,
      jobUrl: detail?.url,
      issue: subRes.reason || 'auto_submit_failed',
      card
    });
    return { status: 'error_refunded' };
  }

  const cardEl = renderApprovalCard({
    tabId,
    portal,
    detail,
    matchScore,
    matchedKeywords,
    missingRequirements,
    lowSalaryWarning,
    salaryTip,
    answers,
    somClickIdx,
    usage,
    reservationId: activeReservationId,
    onLogApplication: logApplication,
    onReportOrRefund: handleReportOrRefund,
    onNextStepForm: depth < 6
      ? () => processSingleJobTab(tabId, portal, {
        autoSubmit,
        onApprovalResolved,
        depth: depth + 1,
        parentReservationId: activeReservationId,
        applyBatchFilters
      })
      : null,
    onRetryWithVision: () => processSingleJobTab(tabId, portal, {
      autoSubmit,
      onApprovalResolved,
      depth,
      parentReservationId: activeReservationId,
      applyBatchFilters,
      forceVision: true
    }),
    onResolved: onApprovalResolved
  });
  return { status: hasMissing ? 'needs_input' : 'awaiting_confirm', cardEl };
}

export async function runBatchFromSearchList(tabId, portal, isSplitView) {
  state.abortBatch = false;
  state.batchAbortController = new AbortController();
  const signal = state.batchAbortController.signal;
  els.stopRunBtn.classList.remove('hidden');

  try {
    const listRes = await sendTabCommand(tabId, portal, { type: MSG_TYPES.extractSearchList });
    const items = listRes.items || [];
    const autoSend = Boolean(els.batchAutoSendCheck.checked);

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
      bodyHtml: `<p class="small">${SP_COPY.batch.filteredBody(filtered.length, items.length, summaryParts.join(', '))}</p>`
    });

    for (let i = 0; i < limit; i++) {
      if (state.abortBatch) {
        appendFeedCard({ title: SP_COPY.batch.stoppedTitle, bodyHtml: `<p class="small">${SP_COPY.batch.stoppedBody}</p>`, tone: 'warn' });
        break;
      }

      const jobItem = filtered[i];
      els.batchTitle.textContent = SP_COPY.batch.evaluating(i + 1, limit);

      let navigated = false;
      if (isSplitView) {
        const selRes = await sendTabCommand(tabId, portal, { type: MSG_TYPES.selectJobInList, jobUrl: jobItem.url });
        navigated = Boolean(selRes.ok);
      }
      if (!navigated) {
        await navigateTabAndWait(tabId, jobItem.url, signal);
      }
      if (state.abortBatch) break;

      let resolveCard = null;
      const cardWait = new Promise((resolve) => { resolveCard = resolve; });
      state.batchResolveWaiter = resolveCard;

      const out = await processSingleJobTab(tabId, portal, {
        autoSubmit: autoSend,
        applyBatchFilters: true,
        onApprovalResolved: (action) => resolveCard?.(action)
      });

      if (out.status === 'captcha') {
        appendFeedCard({
          title: SP_COPY.batch.pausedTitle,
          bodyHtml: `<p class="small">${SP_COPY.batch.pausedCaptchaBody}</p>`,
          tone: 'warn'
        });
        break;
      }

      if (out.status === 'login_required') {
        appendFeedCard({
          title: SP_COPY.batch.pausedTitle,
          bodyHtml: `<p class="small">${SP_COPY.batch.pausedLoginBody}</p>`,
          tone: 'warn'
        });
        break;
      }

      if (out.status === 'needs_input' || out.status === 'awaiting_confirm') {
        els.batchTitle.textContent = SP_COPY.batch.waitingConfirm(i + 1, limit);
        const decision = await cardWait;
        if (decision === 'abort' || state.abortBatch) {
          out.cardEl?.remove();
          appendFeedCard({ title: SP_COPY.batch.stoppedTitle, bodyHtml: `<p class="small">${SP_COPY.batch.stoppedBody}</p>`, tone: 'warn' });
          break;
        }
      }

      state.batchResolveWaiter = null;

      if (i < limit - 1 && !state.abortBatch) {
        const waitMs = TIMINGS.batchCooldownBaseMs + Math.floor(Math.random() * TIMINGS.batchCooldownJitterMs);
        els.batchTitle.textContent = SP_COPY.batch.safeCooldown(i + 2, limit);
        await abortableSleep(waitMs, signal);
      }
    }

    if (!state.abortBatch && listRes.nextPageUrl) {
      appendNextPageCard({
        onContinue: async () => {
          await navigateTabAndWait(tabId, listRes.nextPageUrl, undefined);
          await runBatchFromSearchList(tabId, portal, isSplitView);
        }
      });
    }
  } finally {
    state.batchResolveWaiter = null;
    state.batchAbortController = null;
    els.stopRunBtn.classList.add('hidden');
  }
}
