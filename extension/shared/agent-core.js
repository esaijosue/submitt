import { ENDPOINTS, TIMINGS } from './constants.js';
import { SP_COPY } from './copy.es.js';
import { apiFetch } from './api.js';
import { evaluateJobLocalFilters } from './dom-utils.js';

export const MAX_AGENT_STEPS = 14;
const GENERIC_BUTTON_LABEL_RE = /^(postular(me)?|enviar(\s+mi\s+cv|\s+postulaci[oó]n)?|siguiente|continuar|usar\s+respuesta|aceptar|cerrar)$/i;

export function abortableSleep(ms, signal) {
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

export async function navigateTabAndWait(tabId, url, signal, extraWaitMs = 900) {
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
  if (!signal?.aborted && extraWaitMs > 0) {
    await abortableSleep(extraWaitMs, signal);
  }
}

const OP_CODE_MAP = { click: 'c', type: 't', select: 's', scroll: 'sc', wait: 'w', key: 'k' };

function extractStepOps(stepPayload = {}) {
  const decision = stepPayload?.result || {};
  if (stepPayload?.alreadyApplied || decision.status === 'skip') return ['skip'];
  if (decision.status === 'done') return ['done'];
  if (decision.status === 'ask_user') return ['ask'];
  if (decision.status === 'blocked') return ['block'];
  const actionOps = (Array.isArray(decision.actions) ? decision.actions : [])
    .map((a) => OP_CODE_MAP[String(a?.op || '').toLowerCase()])
    .filter(Boolean);
  if (decision.status === 'ready_to_submit') {
    return ['rs', ...actionOps].slice(0, 6);
  }
  return actionOps.slice(0, 6);
}

export function accumulateUsage(total, stepUsage, stepMeta = null) {
  if (!stepUsage) return total;
  const nextSteps = (total.steps || 0) + 1;
  const prevStats = Array.isArray(total.stepStats) ? total.stepStats : [];
  const nextStats = stepMeta && prevStats.length < 12
    ? [...prevStats, {
        s: nextSteps,
        in: Number(stepUsage.inputTokens || 0),
        out: Number(stepUsage.outputTokens || 0),
        r: Number(stepMeta.refsCount || 0),
        ax: Number(stepMeta.axChars || 0),
        ops: Array.isArray(stepMeta.ops) ? stepMeta.ops.slice(0, 6) : []
      }]
    : prevStats;
  return {
    provider: stepUsage.provider || total.provider,
    model: stepUsage.model || total.model,
    inputTokens: total.inputTokens + Number(stepUsage.inputTokens || 0),
    cachedTokens: (total.cachedTokens || 0) + Number(stepUsage.cachedTokens || 0),
    outputTokens: total.outputTokens + Number(stepUsage.outputTokens || 0),
    costUsd: Number((total.costUsd + Number(stepUsage.costUsd || 0)).toFixed(6)),
    steps: nextSteps,
    localDone: Boolean(total.localDone),
    stepStats: nextStats
  };
}

export function upsertCapturedAnswer(answers, label, value) {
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

export function captureActionsIntoAnswers(answers, actions = [], refs = {}, receipts = []) {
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

export async function refundUnusedReservation({ apiBase, token, reservationId, portal, jobUrl, issue, onCredits }) {
  if (!reservationId || !apiBase || !token) return;
  try {
    const res = await apiFetch(apiBase, token, ENDPOINTS.applyRefund, {
      method: 'POST',
      body: JSON.stringify({ reservationId, portal, jobUrl, issue })
    });
    if (res.creditsBalance !== undefined) {
      onCredits?.(res.creditsBalance);
    }
  } catch {
    // Crédito ya consumido o reembolsado previamente
  }
}

export async function logApplicationRecord({
  apiBase,
  token,
  portal,
  detail,
  matchScore,
  status,
  usage,
  reservationId = null,
  answers = [],
  onCredits,
  onApplied
}) {
  const res = await apiFetch(apiBase, token, ENDPOINTS.applyLog, {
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
    onCredits?.(res.creditsBalance);
  }
  if (status === 'applied') {
    onApplied?.(res);
  }
  return res;
}

const FINAL_SUBMIT_BTN_RE = /(enviar\s+(?:mi\s+cv|postulaci[oó]n|solicitud)|finalizar\s+postulaci[oó]n|postular(?:me)?|responder)/i;
const CONFIRM_TEXT_RE = /¡?\s*(?:postulaci[oó]n\s+(?:enviada|exitosa)|te\s+has\s+postulado|te\s+postulaste\s+correctamente|ya\s+te\s+has\s+postulado)/i;
const SEARCH_BAR_INPUT_RE = /^(?:cargo|lugar|buscar|qu[eé]\s+empleo|d[oó]nde)/i;

function didClickFinalSubmitButton(actions = [], refs = {}, receipts = []) {
  const okByIdx = new Map((receipts || []).map((r, i) => [i, r.ok !== false]));
  return (actions || []).some((act, idx) => {
    if (!act || act.op !== 'click' || okByIdx.get(idx) === false) return false;
    const refMeta = refs?.[act.ref] || refs?.[String(act.ref)];
    const label = String(refMeta?.name || refMeta?.placeholder || '').trim();
    return FINAL_SUBMIT_BTN_RE.test(label);
  });
}

async function finalizeAppliedSuccess({
  apiBase,
  token,
  portal,
  lastJobMeta,
  capturedAnswers,
  usageTotal,
  reservationId,
  doneSummary,
  signal,
  callbacks
}) {
  let logSaved = true;
  try {
    await logApplicationRecord({
      apiBase,
      token,
      portal,
      detail: lastJobMeta,
      matchScore: lastJobMeta.matchScore || 75,
      status: 'applied',
      usage: usageTotal,
      reservationId,
      answers: capturedAnswers,
      onCredits: callbacks.onCredits,
      onApplied: callbacks.onApplied
    });
  } catch {
    try {
      await abortableSleep(500, signal);
      await logApplicationRecord({
        apiBase,
        token,
        portal,
        detail: lastJobMeta,
        matchScore: lastJobMeta.matchScore || 75,
        status: 'applied',
        usage: usageTotal,
        reservationId,
        answers: capturedAnswers,
        onCredits: callbacks.onCredits,
        onApplied: callbacks.onApplied
      });
    } catch {
      logSaved = false;
    }
  }
  const summary = logSaved
    ? doneSummary
    : `${doneSummary ? `${doneSummary} · ` : ''}${SP_COPY.agent.logSyncWarning}`;
  callbacks.onDone?.(lastJobMeta, summary, capturedAnswers.length);
  return { status: 'applied', jobMeta: lastJobMeta, answerCount: capturedAnswers.length };
}

export async function runAgentJobLoop({
  tabId,
  portal,
  apiBase,
  token,
  strictMatch = false,
  preferences = null,
  reviewBeforeSubmit = false,
  interactive = true,
  signal = null,
  observeTabFn,
  actOnTabFn,
  callbacks = {}
}) {
  let reservationId = null;
  let jobUrl = '';
  let usageTotal = { provider: '', model: '', inputTokens: 0, cachedTokens: 0, outputTokens: 0, costUsd: 0, steps: 0, localDone: false, stepStats: [] };
  let lastJobMeta = { title: '', company: '', matchScore: 0, url: '', matchedKeywords: [], missingRequirements: [] };
  const capturedAnswers = [];
  let cachedJobContext = null;
  const history = [];
  let userResponse = '';
  let pendingLearnedFact = null;
  let userConfirmedSubmit = false;
  let stallCount = 0;
  let lastActionSig = '';
  let lastActionChanged = true;
  let repeatSigCount = 0;
  let lastValidationHints = [];
  let interactiveRetries = 0;
  let emptyRefsWaitCount = 0;
  let clickedSubmitBtn = false;
  let applicationSubmitted = false;
  const maxInteractiveRetries = 6;
  const resolveFailureBody = () => (
    lastValidationHints.length
      ? SP_COPY.apply.agentValidationBlockedBody(lastValidationHints[0])
      : SP_COPY.apply.agentMaxStepsBody
  );

  const isAborted = () => Boolean(signal?.aborted || callbacks.isAborted?.());
  const waitPaused = async () => (callbacks.waitWhilePaused ? callbacks.waitWhilePaused() : false);

  const refundNow = (issue) => refundUnusedReservation({
    apiBase,
    token,
    reservationId,
    portal,
    jobUrl,
    issue,
    onCredits: callbacks.onCredits
  });

  const handleStop = async () => {
    await refundNow('stopped_by_user');
    callbacks.onFinish?.(SP_COPY.apply.agentStoppedTitle, SP_COPY.apply.agentStoppedBody, 'warn');
    return { status: 'stopped', jobMeta: lastJobMeta };
  };

  try {
    for (let step = 1; step <= MAX_AGENT_STEPS; step++) {
      await waitPaused();
      if (isAborted()) return handleStop();

      callbacks.onProgress?.(SP_COPY.apply.agentRunningTitle, SP_COPY.apply.agentStartingBody);
      const obs = await observeTabFn(tabId);
      if (!obs?.ok) {
        throw new Error(obs?.error || SP_COPY.apply.readError);
      }
      if (await waitPaused()) {
        step -= 1;
        continue;
      }
      if (isAborted()) return handleStop();

      if (!jobUrl || (!reservationId && obs.digest?.pageKind === 'job_offer' && obs.digest?.url)) {
        jobUrl = obs.digest?.url || obs.digest?.fullUrl || jobUrl;
      }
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

      const refList = Object.values(obs.refs || {});
      const hasOpenInputs = refList.some(
        (r) => ['textbox', 'combobox', 'spinbutton'].includes(r.role)
          && !SEARCH_BAR_INPUT_RE.test(String(r.name || r.placeholder || '').trim())
      );
      const hasConfirmText = Boolean(
        obs.digest?.alreadyApplied
        || CONFIRM_TEXT_RE.test(obs.digest?.textDigest || '')
      );

      if (clickedSubmitBtn && hasConfirmText && !hasOpenInputs && !obs.digest?.hasCaptcha) {
        applicationSubmitted = true;
        usageTotal = { ...usageTotal, localDone: true };
        return finalizeAppliedSuccess({
          apiBase,
          token,
          portal,
          lastJobMeta,
          capturedAnswers,
          usageTotal,
          reservationId,
          doneSummary: lastJobMeta.title || '',
          signal,
          callbacks
        });
      }

      if (refList.length === 0 && !hasConfirmText && !obs.digest?.hasCaptcha && emptyRefsWaitCount < 2) {
        emptyRefsWaitCount += 1;
        await abortableSleep(900, signal);
        step -= 1;
        continue;
      }
      if (refList.length > 0) {
        emptyRefsWaitCount = 0;
      }

      if (step === 1 && strictMatch && preferences) {
        const detailCorpus = `${obs.digest?.heading || ''} ${obs.digest?.salary || ''} ${obs.digest?.jobSummary || obs.outlineText || ''}`;
        const localFilter = evaluateJobLocalFilters(detailCorpus, preferences, {
          checkMissingSalary: Boolean(preferences.requirePublishedSalary)
        });
        if (localFilter.skip) {
          const skipLabel = localFilter.reason === 'low_salary'
            ? SP_COPY.apply.lowSalaryWarn(localFilter.offeredPen, localFilter.targetSalary)
            : localFilter.reason === 'missing_salary'
              ? SP_COPY.apply.missingSalarySkip
              : localFilter.reason === 'excluded'
                ? SP_COPY.apply.excludedSkipReason(localFilter.matched)
                : SP_COPY.apply.missingRequiredSkip;
          lastJobMeta.title = cachedJobContext?.title || obs.digest?.heading || obs.digest?.title || lastJobMeta.title;
          callbacks.onJobMeta?.(lastJobMeta);
          callbacks.onFinish?.(SP_COPY.apply.agentSkipTitle, skipLabel, 'warn');
          return { status: 'skipped', jobMeta: lastJobMeta, reason: skipLabel };
        }
      }

      const shouldReviewBeforeSubmit = interactive ? Boolean(reviewBeforeSubmit) : false;
      const stepPayload = await apiFetch(apiBase, token, ENDPOINTS.agentStep, {
        method: 'POST',
        signal,
        body: JSON.stringify({
          reservationId,
          jobUrl,
          strictMatch,
          reviewBeforeSubmit: shouldReviewBeforeSubmit,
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
      usageTotal = accumulateUsage(usageTotal, stepPayload.usage, {
        refsCount: refList.length,
        axChars: String(obs.outlineText || '').length,
        ops: extractStepOps(stepPayload)
      });

      if (stepPayload.updatedPreferences) {
        callbacks.onPreferencesUpdated?.(stepPayload.updatedPreferences);
      }
      if (stepPayload.creditsBalance !== undefined) {
        callbacks.onCredits?.(stepPayload.creditsBalance);
      }

      const decision = stepPayload.result || {};
      if (decision.job) {
        const keepPriorMatch = step > 1 && lastJobMeta.matchScore > 0;
        lastJobMeta = {
          url: jobUrl,
          title: decision.job.title || lastJobMeta.title || obs.digest?.heading || obs.digest?.title || '',
          company: decision.job.company || lastJobMeta.company || '',
          matchScore: keepPriorMatch ? lastJobMeta.matchScore : (decision.job.matchScore ?? lastJobMeta.matchScore),
          matchedKeywords: keepPriorMatch
            ? lastJobMeta.matchedKeywords
            : (decision.job.matchedKeywords?.length ? decision.job.matchedKeywords : lastJobMeta.matchedKeywords),
          missingRequirements: keepPriorMatch
            ? lastJobMeta.missingRequirements
            : (decision.job.missingRequirements?.length ? decision.job.missingRequirements : lastJobMeta.missingRequirements)
        };
        callbacks.onJobMeta?.(lastJobMeta);
      }

      const cleanUiLabel = decision.uiStatus || SP_COPY.apply.statusLabelFromActions(decision.actions);
      callbacks.onProgress?.(SP_COPY.apply.agentRunningTitle, cleanUiLabel);

      if (stepPayload.alreadyApplied || decision.status === 'skip') {
        await refundNow(decision.skipReason || 'agent_skipped');
        if (decision.job?.matchScore && !stepPayload.alreadyApplied) {
          await logApplicationRecord({
            apiBase,
            token,
            portal,
            detail: lastJobMeta,
            matchScore: lastJobMeta.matchScore,
            status: 'skipped',
            usage: usageTotal,
            onCredits: callbacks.onCredits
          }).catch(() => {});
        }
        const title = stepPayload.alreadyApplied ? SP_COPY.apply.alreadyAppliedBeforeTitle : SP_COPY.apply.agentSkipTitle;
        callbacks.onFinish?.(title, decision.skipReason || lastJobMeta.title, 'warn');
        return { status: 'skipped', jobMeta: lastJobMeta, reason: decision.skipReason || '' };
      }

      if (decision.status === 'done') {
        applicationSubmitted = true;
        return finalizeAppliedSuccess({
          apiBase,
          token,
          portal,
          lastJobMeta,
          capturedAnswers,
          usageTotal,
          reservationId,
          doneSummary: decision.doneSummary,
          signal,
          callbacks
        });
      }

      if (decision.status === 'blocked') {
        if (!interactive || !callbacks.onBlocked) {
          await refundNow('autopilot_blocked');
          return { status: 'blocked', reason: decision.blockedReason || SP_COPY.apply.loginRequiredBody, jobMeta: lastJobMeta };
        }
        const res = await callbacks.onBlocked(decision.blockedReason || SP_COPY.apply.loginRequiredBody);
        if (res === 'cancel' || isAborted()) {
          await refundNow('blocked_cancelled');
          callbacks.onFinish?.(SP_COPY.apply.agentStoppedTitle, decision.blockedReason || SP_COPY.apply.agentStoppedBody, 'warn');
          return { status: 'blocked', reason: decision.blockedReason || '' };
        }
        history.push({ step, userAction: SP_COPY.agent.resolvedBlockThought });
        continue;
      }

      if (decision.status === 'ready_to_submit') {
        const shouldConfirmNow = shouldReviewBeforeSubmit && !userConfirmedSubmit;
        const pendingSubmitActions = Array.isArray(decision.actions) ? decision.actions : [];
        if (!shouldConfirmNow || !callbacks.onConfirmSubmit) {
          if (pendingSubmitActions.length) {
            callbacks.onProgress?.(SP_COPY.apply.agentRunningTitle, SP_COPY.apply.agentSubmittingBody);
            const submitRes = await actOnTabFn(tabId, pendingSubmitActions, obs.refs);
            captureActionsIntoAnswers(capturedAnswers, pendingSubmitActions, obs.refs, submitRes?.receipts);
            if (didClickFinalSubmitButton(pendingSubmitActions, obs.refs, submitRes?.receipts)) {
              clickedSubmitBtn = true;
            }
            history.push({ step, actions: pendingSubmitActions });
            continue;
          }
          stallCount += 1;
          if (stallCount >= 3) {
            await refundNow('agent_no_actions_stall');
            callbacks.onFinish?.(SP_COPY.apply.agentMaxStepsTitle, SP_COPY.apply.agentMaxStepsBody, 'warn', { canRetry: true });
            return { status: 'stalled', jobMeta: lastJobMeta };
          }
          history.push({ step, note: SP_COPY.agent.noActionsReobservingNote });
          continue;
        }
        const choice = await callbacks.onConfirmSubmit(lastJobMeta.title);
        if (choice === 'cancel' || isAborted()) {
          await refundNow('user_cancelled_confirm');
          callbacks.onFinish?.(SP_COPY.apply.agentStoppedTitle, SP_COPY.apply.agentStoppedBody, 'warn');
          return { status: 'stopped', jobMeta: lastJobMeta };
        }
        callbacks.onProgress?.(SP_COPY.apply.agentRunningTitle, SP_COPY.apply.agentSubmittingBody);
        userConfirmedSubmit = true;
        if (pendingSubmitActions.length) {
          const submitRes = await actOnTabFn(tabId, pendingSubmitActions, obs.refs);
          captureActionsIntoAnswers(capturedAnswers, pendingSubmitActions, obs.refs, submitRes?.receipts);
          if (didClickFinalSubmitButton(pendingSubmitActions, obs.refs, submitRes?.receipts)) {
            clickedSubmitBtn = true;
          }
          history.push({ step, actions: pendingSubmitActions });
          continue;
        }
        if (interactiveRetries < maxInteractiveRetries) {
          interactiveRetries += 1;
          step -= 1;
        }
        continue;
      }

      if (decision.status === 'ask_user' && decision.questionForUser) {
        if (!interactive || !callbacks.onAskUser) {
          const autoAnswer = String(decision.questionForUser.suggestedValue || '').trim();
          if (!autoAnswer) {
            await refundNow('autopilot_missing_data');
            return { status: 'skipped', reason: decision.questionForUser.question || '', jobMeta: lastJobMeta };
          }
          userResponse = autoAnswer;
          upsertCapturedAnswer(capturedAnswers, decision.questionForUser.question, autoAnswer);
          history.push({ step, questionAsked: decision.questionForUser.question, userReply: autoAnswer });
          if (interactiveRetries < maxInteractiveRetries) {
            interactiveRetries += 1;
            step -= 1;
          }
          continue;
        }

        const reply = await callbacks.onAskUser(decision.questionForUser);
        if (isAborted()) return handleStop();
        if (reply.action === 'skip') {
          await refundNow('user_skipped_question');
          callbacks.onFinish?.(SP_COPY.apply.agentSkipTitle, lastJobMeta.title || SP_COPY.apply.agentStoppedBody, 'warn');
          return { status: 'skipped', jobMeta: lastJobMeta };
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
          await refundNow('agent_no_actions_stall');
          callbacks.onFinish?.(SP_COPY.apply.agentMaxStepsTitle, resolveFailureBody(), 'warn', { canRetry: true });
          return { status: 'stalled', jobMeta: lastJobMeta };
        }
        history.push({ step, note: SP_COPY.agent.noActionsReobservingNote });
        continue;
      }

      const actionSig = JSON.stringify(actions);
      const isScrollOnly = actions.every((a) => a.op === 'scroll');
      let dispatchActions = actions;
      if (actionSig === lastActionSig && !(isScrollOnly && lastActionChanged)) {
        repeatSigCount += 1;
        if (repeatSigCount >= 2) {
          await refundNow('agent_repeated_action_loop');
          callbacks.onFinish?.(SP_COPY.apply.agentMaxStepsTitle, resolveFailureBody(), 'warn', { canRetry: true });
          return { status: 'stalled', jobMeta: lastJobMeta };
        }
        dispatchActions = actions.map((a) => (a.op === 'click' ? { ...a, forceJsClick: true } : a));
      } else {
        lastActionSig = actionSig;
        repeatSigCount = 0;
      }

      if (await waitPaused()) {
        step -= 1;
        continue;
      }
      if (isAborted()) return handleStop();

      const actRes = await actOnTabFn(tabId, dispatchActions, obs.refs);
      captureActionsIntoAnswers(capturedAnswers, dispatchActions, obs.refs, actRes?.receipts);
      if (didClickFinalSubmitButton(dispatchActions, obs.refs, actRes?.receipts)) {
        clickedSubmitBtn = true;
      }
      const changed = Boolean(
        actRes?.evidence?.urlChanged
        || actRes?.evidence?.contentChanged
        || actRes?.evidence?.stateChanged
        || actRes?.evidence?.scrollChanged
        || actions.some((a) => a.op === 'type' || a.op === 'select')
      );
      lastActionChanged = changed;
      if (actRes?.evidence?.validationHints?.length) {
        lastValidationHints = actRes.evidence.validationHints;
      }
      stallCount = changed ? 0 : stallCount + 1;

      history.push({
        step,
        actions,
        receipts: (actRes?.receipts || []).map((r) => ({ op: r.op, ref: r.ref, ok: r.ok, readBack: r.readBack })),
        urlChanged: Boolean(actRes?.evidence?.urlChanged),
        contentChanged: Boolean(actRes?.evidence?.contentChanged),
        stateChanged: Boolean(actRes?.evidence?.stateChanged),
        scrollChanged: Boolean(actRes?.evidence?.scrollChanged),
        ...(actRes?.evidence?.validationHints?.length ? { validationHints: actRes.evidence.validationHints } : {}),
        ...(!changed ? { note: SP_COPY.agent.noDomChangeNote } : {})
      });

      if (stallCount >= 3) {
        await refundNow('agent_stalled_no_change');
        const failBody = lastValidationHints.length
          ? SP_COPY.apply.agentValidationBlockedBody(lastValidationHints[0])
          : SP_COPY.apply.agentMaxStepsBody;
        callbacks.onFinish?.(SP_COPY.apply.agentMaxStepsTitle, failBody, 'warn', { canRetry: true });
        return { status: 'stalled', jobMeta: lastJobMeta };
      }
    }

    await refundNow('agent_max_steps');
    callbacks.onFinish?.(SP_COPY.apply.agentMaxStepsTitle, resolveFailureBody(), 'warn', { canRetry: true });
    return { status: 'max_steps', jobMeta: lastJobMeta };
  } catch (err) {
    if (err?.name === 'AbortError' || isAborted()) {
      return handleStop();
    }
    if (!applicationSubmitted) {
      await refundNow(err?.message || 'agent_error');
    }
    callbacks.onFinish?.(SP_COPY.apply.actionFailedTitle, err?.message || SP_COPY.apply.readError, 'error', { canRetry: true });
    throw err;
  }
}
